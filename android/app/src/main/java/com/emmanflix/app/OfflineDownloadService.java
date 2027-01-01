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
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONObject;

/**
 * Serviço em primeiro plano dos downloads offline (tipo dataSync):
 * mantém o motor de torrent ativo com o app em segundo plano / tela apagada,
 * aplica a fila e as opções ("só no Wi-Fi", "só carregando", limite de downloads
 * simultâneos), atualiza a notificação persistente com progresso e oferece
 * "Pausar tudo". Quando o último download termina ou é pausado, o serviço para.
 */
public final class OfflineDownloadService extends Service {
    static final String ACTION_PAUSE_ALL = "com.emmanflix.app.action.PAUSE_ALL_DOWNLOADS";
    private static final long TICK_MS = 700L;

    private static volatile boolean running = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean ticking = false;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            ticking = false;
            tick();
        }
    };

    /** Chamado pelo gerenciador quando o estado dos downloads muda. */
    static void sync(Context context) {
        if (context == null) return;
        Context app = context.getApplicationContext();
        OfflineManager om = EngineHolder.offline;
        TorrentEngine eng = EngineHolder.engine;
        try {
            if (om == null || eng == null || !om.hasActiveWork()) {
                if (running) app.stopService(new Intent(app, OfflineDownloadService.class));
                return;
            }
            if (running) return;
            Intent i = new Intent(app, OfflineDownloadService.class);
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(i);
            else app.startService(i);
        } catch (Throwable t) {
            Diag.log("offline-svc", "não foi possível iniciar/parar o serviço: " + t);
        }
    }

    static void stop(Context context) {
        if (context == null) return;
        try {
            context.getApplicationContext().stopService(new Intent(context.getApplicationContext(), OfflineDownloadService.class));
        } catch (Throwable ignore) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        Notifications.ensureChannels(this);
        try {
            startForegroundCompat(buildPlaceholder());
        } catch (Throwable t) {
            Diag.log("offline-svc", "falha no startForeground: " + t);
        }
        // Com a fila ativa o motor precisa ficar em execução mesmo com o app em segundo plano.
        TorrentEngine eng = EngineHolder.engine;
        if (eng != null) {
            try { eng.setForeground(true); } catch (Throwable ignore) { }
        }
        scheduleNext();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_PAUSE_ALL.equals(intent.getAction())) {
            OfflineManager om = EngineHolder.offline;
            if (om != null) {
                Diag.log("offline-svc", "pausar tudo (notificação)");
                om.pauseAll();
            }
        }
        if (!ticking) scheduleNext();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacks(ticker);
        ticking = false;
        OfflineManager om = EngineHolder.offline;
        TorrentEngine eng = EngineHolder.engine;
        // Se um download entrou na fila bem na hora em que o serviço se encerrava,
        // sobe o serviço de novo em vez de deixar a fila parada.
        if (om != null && eng != null && om.hasActiveWork()) {
            try { eng.setForeground(true); } catch (Throwable ignore) { }
            handler.post(() -> sync(getApplicationContext()));
            super.onDestroy();
            return;
        }
        boolean wasVisible = EngineHolder.appVisible || EngineHolder.playerActive;
        if (!wasVisible && eng != null) {
            try { eng.setForeground(false); } catch (Throwable ignore) { }
        }
        // Sem interface aberta e sem fila: encerra motor e servidor local.
        try { EngineHolder.shutdownIfDetached(); } catch (Throwable ignore) { }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void scheduleNext() {
        ticking = true;
        handler.removeCallbacks(ticker);
        handler.postDelayed(ticker, TICK_MS);
    }

    private void tick() {
        OfflineManager om = EngineHolder.offline;
        TorrentEngine eng = EngineHolder.engine;
        if (om == null || eng == null) {
            stopSelf();
            return;
        }
        try {
            om.reconcile();
        } catch (Throwable t) {
            Diag.log("offline-svc", "reconcile falhou: " + t);
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(Notifications.ID_DOWNLOAD_PROGRESS, buildNotification(om));
        } catch (Throwable ignore) { }
        if (!om.hasActiveWork()) {
            try { stopForeground(true); } catch (Throwable ignore) { }
            stopSelf();
            return;
        }
        scheduleNext();
    }

    private void startForegroundCompat(Notification n) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(Notifications.ID_DOWNLOAD_PROGRESS, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(Notifications.ID_DOWNLOAD_PROGRESS, n);
        }
    }

    private Notification buildPlaceholder() {
        PendingIntent pi = Notifications.openMain(this, Notifications.ID_DOWNLOAD_PROGRESS,
                MainActivity.EXTRA_OPEN_DOWNLOADS, "1", "open_downloads");
        return Notifications.builder(this, Notifications.CH_DOWNLOADS)
                .setSmallIcon(R.drawable.ic_tab_download)
                .setContentTitle("Preparando os downloads…")
                .setContentText("Abrindo a fila de downloads offline")
                .setContentIntent(pi)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .build();
    }

    private Notification buildNotification(OfflineManager om) {
        JSONObject info = om.notificationInfo();
        String blocked = info.optString("blocked", "");
        int running = info.optInt("running", 0);
        int waiting = info.optInt("waiting", 0);
        int percent = info.optInt("percent", 0);
        long speed = info.optLong("speed", 0);
        String first = info.optString("title", "");
        String firstSub = info.optString("subtitle", "");
        String title;
        String text;
        if ("wifi".equals(blocked)) {
            int n = Math.max(1, running + waiting);
            title = "Aguardando Wi-Fi";
            text = n + (n == 1 ? " download aguardando" : " downloads aguardando")
                    + " a rede Wi-Fi (opção “Só no Wi-Fi” ativa). Toque para abrir a aba Baixados.";
        } else if ("charging".equals(blocked)) {
            int n = Math.max(1, running + waiting);
            title = "Aguardando o carregador";
            text = n + (n == 1 ? " download aguardando" : " downloads aguardando")
                    + " o aparelho carregar (opção “Só carregando” ativa).";
        } else if (running > 0) {
            title = running == 1 ? "Baixando 1 vídeo · " + percent + "%" : "Baixando " + running + " vídeos · " + percent + "%";
            StringBuilder sb = new StringBuilder();
            if (!first.isEmpty()) sb.append(first);
            if (!firstSub.isEmpty() && !firstSub.equals(first)) sb.append(" · ").append(firstSub);
            if (speed > 0) sb.append(sb.length() > 0 ? " · " : "").append(TorrentEngine.fmtBytes(speed)).append("/s");
            if (waiting > 0) sb.append(sb.length() > 0 ? " · " : "").append("+").append(waiting).append(" na fila");
            text = sb.length() > 0 ? sb.toString() : "Baixando para assistir offline…";
        } else {
            int n = Math.max(1, waiting);
            title = n == 1 ? "1 download na fila" : n + " downloads na fila";
            String wt = info.optString("waitingTitle", "");
            text = wt.isEmpty() ? "Aguardando a vez para baixar…" : "Próximo: " + wt;
        }
        PendingIntent pi = Notifications.openMain(this, Notifications.ID_DOWNLOAD_PROGRESS,
                MainActivity.EXTRA_OPEN_DOWNLOADS, "1", "open_downloads");
        int piFlags = Build.VERSION.SDK_INT >= 23
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pausePi = PendingIntent.getService(this, Notifications.ID_DOWNLOAD_PROGRESS + 1,
                new Intent(this, OfflineDownloadService.class).setAction(ACTION_PAUSE_ALL), piFlags);
        Notification.Builder b = Notifications.builder(this, Notifications.CH_DOWNLOADS)
                .setSmallIcon(R.drawable.ic_tab_download)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(pi)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        if (running > 0 && percent >= 0 && percent <= 100) {
            b.setProgress(100, percent, false);
        } else {
            b.setProgress(0, 0, false);
        }
        b.addAction(new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_pause), "Pausar tudo", pausePi).build());
        return b.build();
    }
}
