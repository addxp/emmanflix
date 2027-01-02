package com.emmanflix.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;

/**
 * Canais e notificações do app: downloads offline (progresso/concluído),
 * reprodução em andamento (áudio em segundo plano/PiP) e atualização do APK.
 */
final class Notifications {
    static final String CH_DOWNLOADS = "emman_downloads";
    static final String CH_PLAYBACK = "emman_playback";
    static final String CH_UPDATES = "emman_updates";
    // Avisos enviados pelo servidor (prioridade máxima) e notificação
    // silenciosa que mantém o serviço de avisos em primeiro plano.
    static final String CH_ANNOUNCE = "emman_announcements";
    static final String CH_NOTIFY_STATUS = "emman_notify_status";
    static final int ID_DOWNLOAD_PROGRESS = 4101;
    static final int ID_DOWNLOAD_DONE_BASE = 4200;
    static final int ID_PLAYBACK = 4301;
    static final int ID_UPDATE = 4401;
    static final int ID_ANNOUNCE = 4410;
    static final int ID_NOTIFY_STATUS = 4501;

    private Notifications() { }

    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel dl = new NotificationChannel(CH_DOWNLOADS, "Downloads offline", NotificationManager.IMPORTANCE_LOW);
        dl.setDescription("Progresso dos downloads para assistir sem internet e avisos de download concluído.");
        dl.setShowBadge(false);
        nm.createNotificationChannel(dl);
        NotificationChannel pb = new NotificationChannel(CH_PLAYBACK, "Reprodução", NotificationManager.IMPORTANCE_LOW);
        pb.setDescription("Controles do player nativo em segundo plano (PiP e áudio).");
        pb.setShowBadge(false);
        pb.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(pb);
        NotificationChannel up = new NotificationChannel(CH_UPDATES, "Atualizações do app", NotificationManager.IMPORTANCE_LOW);
        up.setDescription("Download e instalação de novas versões do EmmanFlix.");
        up.setShowBadge(false);
        nm.createNotificationChannel(up);
        NotificationChannel an = new NotificationChannel(CH_ANNOUNCE, "Avisos importantes", NotificationManager.IMPORTANCE_HIGH);
        an.setDescription("Avisos e novidades do EmmanFlix enviados pelo servidor, com prioridade máxima (som, vibração e pop-up na tela).");
        an.enableVibration(true);
        an.setVibrationPattern(new long[]{0, 600, 250, 600});
        an.enableLights(true);
        an.setLightColor(0xFFE50914);
        an.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        an.setShowBadge(true);
        nm.createNotificationChannel(an);
        NotificationChannel st = new NotificationChannel(CH_NOTIFY_STATUS, "Avisos ativos", NotificationManager.IMPORTANCE_LOW);
        st.setDescription("Notificação silenciosa que mantém o EmmanFlix conectado para receber avisos importantes.");
        st.setShowBadge(false);
        st.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
        nm.createNotificationChannel(st);
    }

    @SuppressWarnings("deprecation")
    static Notification.Builder builder(Context context, String channelId) {
        ensureChannels(context);
        if (Build.VERSION.SDK_INT >= 26) return new Notification.Builder(context, channelId);
        Notification.Builder b = new Notification.Builder(context);
        if (CH_ANNOUNCE.equals(channelId)) b.setPriority(Notification.PRIORITY_MAX);
        else if (CH_NOTIFY_STATUS.equals(channelId)) b.setPriority(Notification.PRIORITY_MIN);
        else b.setPriority(Notification.PRIORITY_LOW);
        return b;
    }

    /** Notificação persistente (silenciosa) do serviço de avisos em primeiro plano. */
    static Notification buildNotifyStatus(Context context) {
        PendingIntent pi = openMain(context, ID_NOTIFY_STATUS, null, null, "open_announcements");
        String text = "Conectado para receber avisos importantes do EmmanFlix.";
        return builder(context, CH_NOTIFY_STATUS)
                .setSmallIcon(R.drawable.ic_tab_film)
                .setContentTitle("EmmanFlix — avisos ativos")
                .setContentText(text)
                .setContentIntent(pi)
                .setOngoing(true)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_SECRET)
                .build();
    }

    /** Notificação de prioridade máxima para um aviso vindo do servidor. */
    @SuppressWarnings("deprecation")
    static void showAnnouncement(Context context, long id, String title, String body) {
        try {
            String safeTitle = title == null || title.trim().isEmpty() ? "EmmanFlix" : title.trim();
            String safeBody = body == null ? "" : body.trim();
            Context app = context.getApplicationContext();
            Intent open = new Intent(app, MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            open.setAction("com.emmanflix.app.announce." + id);
            open.putExtra(MainActivity.EXTRA_ANNOUNCE_TITLE, safeTitle);
            open.putExtra(MainActivity.EXTRA_ANNOUNCE_BODY, safeBody);
            int req = (int) (4500 + (id % 500));
            PendingIntent content = PendingIntent.getActivity(app, req, open, piFlags());
            Notification.Builder b = builder(context, CH_ANNOUNCE)
                    .setSmallIcon(R.drawable.ic_tab_film)
                    .setContentTitle(safeTitle)
                    .setContentText(safeBody)
                    .setStyle(new Notification.BigTextStyle().bigText(safeBody))
                    .setContentIntent(content)
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(false)
                    .setCategory(Notification.CATEGORY_EVENT)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setWhen(System.currentTimeMillis())
                    .setShowWhen(true)
                    .setDefaults(Notification.DEFAULT_ALL)
                    .addAction(new Notification.Action.Builder(
                            Icon.createWithResource(context, android.R.drawable.ic_menu_view),
                            "Abrir", content).build());
            if (Build.VERSION.SDK_INT < 26) {
                b.setPriority(Notification.PRIORITY_MAX);
                b.setVibrate(new long[]{0, 600, 250, 600});
            }
            try {
                b.setFullScreenIntent(content, true);
            } catch (Throwable ignore) { }
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID_ANNOUNCE, b.build());
        } catch (Throwable t) {
            Diag.log("notify", "falha ao exibir aviso: " + t);
        }
    }

    private static int piFlags() {
        return Build.VERSION.SDK_INT >= 23
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
    }

    static PendingIntent openMain(Context context, int requestCode, String extraKey, String extraValue, String action) {
        Intent i = new Intent(context, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (extraKey != null) i.putExtra(extraKey, extraValue == null ? "" : extraValue);
        if (action != null) i.setAction(action);
        return PendingIntent.getActivity(context, requestCode, i, piFlags());
    }

    static void showDownloadCompleted(Context context, String id, String title, long size) {
        try {
            String safeTitle = title == null || title.trim().isEmpty() ? "Seu vídeo" : title.trim();
            String text = safeTitle + (size > 0 ? " · " + TorrentEngine.fmtBytes(size) : "")
                    + " — pronto para assistir sem internet.";
            PendingIntent pi = openMain(context, ID_DOWNLOAD_DONE_BASE + (id.hashCode() & 0x0fff),
                    MainActivity.EXTRA_OPEN_OFFLINE, id, "open_offline_" + id);
            Notification.Builder b = builder(context, CH_DOWNLOADS)
                    .setSmallIcon(R.drawable.ic_tab_download)
                    .setContentTitle("Download concluído")
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text))
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(false)
                    .addAction(new Notification.Action.Builder(
                            Icon.createWithResource(context, android.R.drawable.ic_media_play),
                            "Assistir", pi).build());
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID_DOWNLOAD_DONE_BASE + (id.hashCode() & 0x0fff), b.build());
        } catch (Throwable ignore) { }
    }
}
