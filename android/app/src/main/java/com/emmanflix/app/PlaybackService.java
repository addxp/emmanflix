package com.emmanflix.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.session.MediaSession;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * Serviço em primeiro plano de reprodução (tipo mediaPlayback) do player nativo:
 * mantém o áudio tocando com a tela apagada / em outro app, mostra a notificação
 * com controles (play/pause, ±15/30 s, parar) e a sessão de mídia para fone de
 * ouvido / tela de bloqueio. Também cobre o modo Picture-in-Picture.
 */
public final class PlaybackService extends Service {
    interface Controller {
        void onTogglePlay();
        void onSeekBy(long deltaMs);
        void onStopPlayback();
    }

    static final String ACTION_TOGGLE = "com.emmanflix.app.playback.TOGGLE";
    static final String ACTION_REWIND = "com.emmanflix.app.playback.REWIND";
    static final String ACTION_FORWARD = "com.emmanflix.app.playback.FORWARD";
    static final String ACTION_STOP = "com.emmanflix.app.playback.STOP";

    private static volatile Controller sController;
    private static volatile String sTitle = "";
    private static volatile String sSubtitle = "";
    private static volatile boolean sPlaying = false;
    private static volatile long sPosMs = 0;
    private static volatile long sDurMs = 0;
    private static volatile boolean sBuffering = false;
    private static volatile MediaSession.Token sToken = null;
    private static volatile PlaybackService sInstance = null;

    private final Handler handler = new Handler(Looper.getMainLooper());

    static void show(Context context, Controller controller, String title, String subtitle,
                     boolean playing, long posMs, long durMs, boolean buffering, MediaSession.Token token) {
        sController = controller;
        sTitle = title == null ? "" : title;
        sSubtitle = subtitle == null ? "" : subtitle;
        sPlaying = playing;
        sPosMs = Math.max(0, posMs);
        sDurMs = Math.max(0, durMs);
        sBuffering = buffering;
        if (token != null) sToken = token;
        PlaybackService inst = sInstance;
        if (inst != null) {
            inst.postUpdate();
        } else {
            try {
                Intent i = new Intent(context.getApplicationContext(), PlaybackService.class);
                if (Build.VERSION.SDK_INT >= 26) context.getApplicationContext().startForegroundService(i);
                else context.getApplicationContext().startService(i);
            } catch (Throwable t) {
                Diag.log("playback-svc", "não foi possível iniciar o serviço de reprodução: " + t);
            }
        }
    }

    static void hide(Context context) {
        sController = null;
        sToken = null;
        PlaybackService inst = sInstance;
        if (inst != null) {
            inst.stopPlaybackService();
        } else if (context != null) {
            try { context.getApplicationContext().stopService(new Intent(context.getApplicationContext(), PlaybackService.class)); } catch (Throwable ignore) { }
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        sInstance = this;
        Notifications.ensureChannels(this);
        try {
            startForegroundCompat(buildNotification());
        } catch (Throwable t) {
            Diag.log("playback-svc", "falha no startForeground: " + t);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        Controller c = sController;
        if (action != null && c != null) {
            try {
                if (ACTION_TOGGLE.equals(action)) c.onTogglePlay();
                else if (ACTION_REWIND.equals(action)) c.onSeekBy(-15000);
                else if (ACTION_FORWARD.equals(action)) c.onSeekBy(30000);
                else if (ACTION_STOP.equals(action)) c.onStopPlayback();
            } catch (Throwable t) {
                Diag.log("playback-svc", "ação " + action + " falhou: " + t);
            }
        }
        if (c == null && !ACTION_STOP.equals(action)) {
            // atividade do player sumiu: encerra o serviço
            stopPlaybackService();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (sInstance == this) sInstance = null;
        sController = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void postUpdate() {
        handler.post(() -> {
            if (sInstance != this) return;
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(Notifications.ID_PLAYBACK, buildNotification());
            } catch (Throwable ignore) { }
        });
    }

    private void stopPlaybackService() {
        handler.removeCallbacksAndMessages(null);
        try { stopForeground(true); } catch (Throwable ignore) { }
        stopSelf();
    }

    private void startForegroundCompat(Notification n) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(Notifications.ID_PLAYBACK, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(Notifications.ID_PLAYBACK, n);
        }
    }

    private PendingIntent serviceAction(String action, int requestCode) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        int flags = Build.VERSION.SDK_INT >= 23
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getService(this, requestCode, i, flags);
    }

    private Notification buildNotification() {
        String title = sTitle.isEmpty() ? "EmmanFlix" : sTitle;
        String sub = sSubtitle;
        String state = sBuffering ? "Carregando…" : (sPlaying ? "Reproduzindo" : "Pausado");
        long dur = sDurMs;
        long pos = Math.min(sPosMs, dur > 0 ? dur : sPosMs);
        if (dur > 0) {
            state += " · " + fmtTime(pos) + " / " + fmtTime(dur);
        }
        String text = sub.isEmpty() ? state : sub + " · " + state;

        Intent open = new Intent(this, NativePlayerActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        int piFlags = Build.VERSION.SDK_INT >= 23
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent content = PendingIntent.getActivity(this, Notifications.ID_PLAYBACK, open, piFlags);

        PendingIntent toggle = serviceAction(ACTION_TOGGLE, 4302);
        PendingIntent rew = serviceAction(ACTION_REWIND, 4303);
        PendingIntent fwd = serviceAction(ACTION_FORWARD, 4304);
        PendingIntent stop = serviceAction(ACTION_STOP, 4305);

        Notification.Action aRew = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_rew), "-15 s", rew).build();
        Notification.Action aToggle = new Notification.Action.Builder(
                Icon.createWithResource(this, sPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play),
                sPlaying ? "Pausar" : "Reproduzir", toggle).build();
        Notification.Action aFwd = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_ff), "+30 s", fwd).build();
        Notification.Action aStop = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel), "Parar", stop).build();

        Notification.Builder b = Notifications.builder(this, Notifications.CH_PLAYBACK)
                .setSmallIcon(R.drawable.ic_tab_film)
                .setContentTitle(title)
                .setContentText(text)
                .setSubText(state)
                .setContentIntent(content)
                .setDeleteIntent(stop)
                .setOngoing(sPlaying)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(aRew)
                .addAction(aToggle)
                .addAction(aFwd)
                .addAction(aStop);
        if (sToken != null) {
            try {
                b.setStyle(new Notification.MediaStyle()
                        .setMediaSession(sToken)
                        .setShowActionsInCompactView(0, 1, 2));
            } catch (Throwable ignore) { }
        }
        if (dur > 0 && sPlaying) {
            b.setProgress(1000, (int) Math.max(0, Math.min(1000, Math.round((double) pos / dur * 1000))), false);
        }
        return b.build();
    }

    private static String fmtTime(long ms) {
        long totalSec = Math.max(0, ms / 1000);
        long h = totalSec / 3600;
        long m = (totalSec % 3600) / 60;
        long s = totalSec % 60;
        if (h > 0) return String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, s);
        return String.format(java.util.Locale.US, "%d:%02d", m, s);
    }
}
