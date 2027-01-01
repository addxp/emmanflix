package com.emmanflix.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.IBinder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Serviço em primeiro plano (dataSync) que baixa o APK da atualização com
 * notificação de progresso, confere tamanho e SHA-256 e entrega o arquivo ao
 * instalador (ou deixa a notificação "Toque para instalar").
 */
public final class UpdateService extends Service {
    static final String ACTION_START = "com.emmanflix.app.update.START";
    static final String EXTRA_URL = "url";
    static final String EXTRA_SHA256 = "sha256";
    static final String EXTRA_SIZE = "size";
    static final String EXTRA_VERSION = "version";
    static final String EXTRA_VERSION_CODE = "version_code";

    private static final int ID = Notifications.ID_UPDATE;
    private volatile boolean downloading = false;
    private volatile int progress = 0;
    private volatile String stateText = "Preparando o download…";
    private volatile boolean indeterminate = true;
    private Thread worker;

    @Override
    public void onCreate() {
        super.onCreate();
        Notifications.ensureChannels(this);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            startForegroundCompat(buildNotification("Baixando atualização", "Preparando o download…", 0, true, false));
        } catch (Throwable t) {
            Diag.log("update-svc", "falha no startForeground: " + t);
        }
        if (intent == null || !ACTION_START.equals(intent.getAction())) {
            if (!downloading) stopSelf();
            return START_NOT_STICKY;
        }
        if (downloading) return START_NOT_STICKY;
        final String url = intent.getStringExtra(EXTRA_URL);
        final String sha = intent.getStringExtra(EXTRA_SHA256);
        final long size = intent.getLongExtra(EXTRA_SIZE, 0L);
        final String version = intent.getStringExtra(EXTRA_VERSION);
        final int versionCode = intent.getIntExtra(EXTRA_VERSION_CODE, 0);
        downloading = true;
        worker = new Thread(() -> runDownload(url, sha, size, version, versionCode), "emman-update-dl");
        worker.start();
        return START_NOT_STICKY;
    }

    private void startForegroundCompat(Notification n) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(ID, n);
        }
    }

    private void updateNotification(String title, String text, int pct, boolean indeterminate) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID, buildNotification(title, text, pct, indeterminate, false));
        } catch (Throwable ignore) { }
    }

    private Notification buildNotification(String title, String text, int pct, boolean indeterminate, boolean done) {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = Build.VERSION.SDK_INT >= 23
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent content = PendingIntent.getActivity(this, ID, open, piFlags);
        Notification.Builder b = Notifications.builder(this, Notifications.CH_UPDATES)
                .setSmallIcon(R.drawable.ic_tab_download)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(content)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setOngoing(!done)
                .setAutoCancel(done);
        if (done) {
            b.setStyle(new Notification.BigTextStyle().bigText(text));
        } else if (indeterminate) {
            b.setProgress(0, 0, true);
        } else {
            b.setProgress(100, pct, false);
        }
        return b.build();
    }

    private void runDownload(String urlStr, String expectedSha, long expectedSize, String version, int versionCode) {
        File tmp = null;
        HttpURLConnection conn = null;
        boolean ok = false;
        String error = null;
        File dir = new File(getFilesDir(), "updates");
        File dst = UpdateManager.apkFile(this, versionCode);
        try {
            if (urlStr == null || !(urlStr.startsWith("http://") || urlStr.startsWith("https://"))) {
                throw new Exception("Endereço de download inválido.");
            }
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("Não foi possível criar a pasta de atualizações.");
            cleanOldFiles(dir, versionCode);
            tmp = new File(dir, "EmmanFlix-" + versionCode + ".apk.part");
            if (tmp.exists() && !tmp.delete()) {
                tmp = new File(dir, "EmmanFlix-" + versionCode + "-" + System.currentTimeMillis() + ".part");
            }
            URL u = new URL(urlStr);
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", "EmmanFlixAndroid/" + UpdateManager.VERSION_NAME);
            int code = conn.getResponseCode();
            if (code != 200) throw new Exception("O servidor respondeu HTTP " + code + ".");
            long contentLength = conn.getContentLengthLong();
            long total = expectedSize > 0 ? expectedSize : contentLength;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long done = 0;
            long lastNotify = 0L;
            byte[] buf = new byte[32 * 1024];
            try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    digest.update(buf, 0, n);
                    done += n;
                    long now = System.currentTimeMillis();
                    if (now - lastNotify >= 350) {
                        lastNotify = now;
                        int pct = total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
                        progress = pct;
                        indeterminate = total <= 0;
                        stateText = TorrentEngine.fmtBytes(done) + (total > 0 ? " de " + TorrentEngine.fmtBytes(total) : "");
                        updateNotification("Baixando atualização " + (version == null ? "" : version),
                                stateText + " · " + pct + "%", pct, indeterminate);
                    }
                }
                out.getFD().sync();
            }
            if (expectedSize > 0 && done != expectedSize) {
                throw new Exception("O arquivo baixado tem " + done + " bytes, mas o esperado era " + expectedSize + ".");
            }
            String sha = hex(digest.digest());
            if (expectedSha != null && !expectedSha.trim().isEmpty()
                    && !expectedSha.trim().toLowerCase(Locale.US).equals(sha)) {
                throw new Exception("A verificação SHA-256 falhou (download corrompido ou incompleto).");
            }
            if (dst.exists() && !dst.delete()) throw new Exception("Não foi possível substituir o APK antigo.");
            if (!tmp.renameTo(dst)) throw new Exception("Não foi possível salvar o APK atualizado.");
            tmp = null;
            UpdateManager.markDownloaded(this, versionCode, sha);
            Diag.log("update", "APK " + version + " baixado e verificado (" + done + " bytes, sha256 " + sha + ")");
            ok = true;
            final UriHolder holder = new UriHolder(UpdateFileProvider.uriForFile(dst));
            final String doneText = "EmmanFlix " + (version == null ? "" : version) + " baixado e verificado (" + TorrentEngine.fmtBytes(done) + "). Toque para instalar.";
            Notification.Builder doneB = Notifications.builder(this, Notifications.CH_UPDATES)
                    .setSmallIcon(R.drawable.ic_tab_download)
                    .setContentTitle("Atualização pronta para instalar")
                    .setContentText(doneText)
                    .setStyle(new Notification.BigTextStyle().bigText(doneText))
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(false);
            Intent install = new Intent(this, InstallActivity.class);
            install.setData(holder.uri);
            install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            int piFlags = Build.VERSION.SDK_INT >= 23
                    ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent installPi = PendingIntent.getActivity(this, ID + 1, install, piFlags);
            doneB.setContentIntent(installPi);
            doneB.addAction(new Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.stat_sys_download_done), "Instalar", installPi).build());
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID, doneB.build());
            // Tenta abrir o instalador na hora (se o app estiver em primeiro plano);
            // se o sistema bloquear, a notificação acima continua disponível.
            try {
                startActivity(new Intent(this, InstallActivity.class)
                        .setData(holder.uri)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (Throwable t) {
                Diag.log("update-svc", "instalador automático bloqueado; usando a notificação: " + t);
            }
        } catch (Throwable t) {
            error = t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage();
            Diag.log("update-svc", "falha no download da atualização: " + error);
        } finally {
            if (conn != null) conn.disconnect();
            if (tmp != null && tmp.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        }
        downloading = false;
        if (!ok) {
            final String msg = error == null ? "Tente novamente." : error;
            updateNotification("Falha ao baixar a atualização", msg, 0, false);
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(ID, buildNotification("Falha ao baixar a atualização", msg, 0, false, true));
            } catch (Throwable ignore) { }
        }
        // Mantém a notificação final (ou de erro) visível e solta o serviço em primeiro plano.
        try {
            stopForeground(STOP_FOREGROUND_DETACH);
        } catch (Throwable ignore) { }
        stopSelf();
    }

    private static final class UriHolder {
        final android.net.Uri uri;

        UriHolder(android.net.Uri uri) {
            this.uri = uri;
        }
    }

    private static void cleanOldFiles(File dir, int keepVersionCode) {
        try {
            File[] files = dir.listFiles();
            if (files == null) return;
            String keep = "EmmanFlix-" + keepVersionCode + ".apk";
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                String n = f.getName();
                if (n.equals(keep)) continue;
                if (n.endsWith(".apk") || n.endsWith(".part")) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Throwable ignore) { }
    }

    private static String hex(byte[] data) {
        StringBuilder sb = new StringBuilder(data.length * 2);
        for (byte b : data) sb.append(Character.forDigit((b >> 4) & 0xF, 16)).append(Character.forDigit(b & 0xF, 16));
        return sb.toString();
    }
}
