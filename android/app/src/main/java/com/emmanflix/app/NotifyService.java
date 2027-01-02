package com.emmanflix.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.UUID;

/**
 * Serviço em primeiro plano que mantém o celular conectado ao servidor para
 * receber avisos do EmmanFlix sem depender de FCM/Google Play Services:
 * consulta GET /api/notify?device=...&after=... a cada 30 s (e na hora ao
 * abrir o app) e, quando há aviso novo, dispara uma notificação de prioridade
 * máxima (canal IMPORTANCE_HIGH com som, vibração, heads-up e fullScreenIntent).
 */
public final class NotifyService extends Service {
    static final String ACTION_START = "com.emmanflix.app.notify.START";
    static final String ACTION_CHECK = "com.emmanflix.app.notify.CHECK";
    private static final long POLL_MS = 30_000L;
    private static final String PREFS = "emman_notify";
    private static final String KEY_DEVICE = "device_id";
    private static final String KEY_LAST_SEEN = "last_seen_id";
    private static final int MAX_BODY_BYTES = 128 * 1024;

    private final Object lock = new Object();
    private volatile boolean running = false;
    private volatile boolean immediate = false;
    private Thread worker;

    static boolean permissionGranted(Context ctx) {
        if (Build.VERSION.SDK_INT < 33) return true;
        try {
            return ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable t) {
            return true;
        }
    }

    /** Garante o serviço rodando (silencioso se a permissão de notificações não foi dada). */
    static void ensureRunning(Context ctx) {
        if (ctx == null || !permissionGranted(ctx)) return;
        try {
            Intent i = new Intent(ctx, NotifyService.class);
            i.setAction(ACTION_START);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Throwable t) {
            Diag.log("notify", "não foi possível iniciar o serviço de avisos: " + t);
        }
    }

    /** Pede uma consulta imediata ao servidor (usado ao abrir/retomar o app). */
    static void checkNow(Context ctx) {
        if (ctx == null || !permissionGranted(ctx)) return;
        try {
            Intent i = new Intent(ctx, NotifyService.class);
            i.setAction(ACTION_CHECK);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Throwable t) {
            Diag.log("notify", "não foi possível consultar avisos agora: " + t);
        }
    }

    private String deviceId() {
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        String id = p.getString(KEY_DEVICE, "");
        if (id != null && id.matches("[A-Za-z0-9._-]{8,64}")) return id;
        id = "and-" + UUID.randomUUID().toString().replace("-", "");
        p.edit().putString(KEY_DEVICE, id).apply();
        return id;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            startForegroundCompat(Notifications.buildNotifyStatus(this));
        } catch (Throwable t) {
            Diag.log("notify", "falha no startForeground: " + t);
            try { stopSelf(); } catch (Throwable ignore) { }
            return START_NOT_STICKY;
        }
        boolean check = intent != null && ACTION_CHECK.equals(intent.getAction());
        startWorker(check);
        return START_STICKY;
    }

    private void startForegroundCompat(android.app.Notification n) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(Notifications.ID_NOTIFY_STATUS, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(Notifications.ID_NOTIFY_STATUS, n);
        }
    }

    private void startWorker(boolean pollNow) {
        synchronized (lock) {
            if (running) {
                immediate = true;
                lock.notifyAll();
                return;
            }
            running = true;
            immediate = pollNow;
            worker = new Thread(this::loop, "emman-notify-poll");
            worker.setDaemon(true);
            worker.start();
        }
    }

    private void loop() {
        while (running) {
            try {
                pollOnce();
            } catch (Throwable t) {
                Diag.log("notify", "falha ao consultar avisos: " + t);
            }
            synchronized (lock) {
                if (!running) break;
                if (immediate) {
                    immediate = false;
                    continue;
                }
                try {
                    lock.wait(POLL_MS);
                } catch (InterruptedException e) {
                    if (!running) break;
                }
                immediate = false;
            }
        }
    }

    private void pollOnce() throws Exception {
        String base = UpdateManager.serverBase(this);
        if (!base.startsWith("http://") && !base.startsWith("https://")) return;
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        long after = prefs.getLong(KEY_LAST_SEEN, 0L);
        String device = deviceId();
        String qs = "device=" + URLEncoder.encode(device, "UTF-8")
                + "&after=" + after
                + "&app=" + URLEncoder.encode(UpdateManager.VERSION_NAME, "UTF-8")
                + "&model=" + URLEncoder.encode(Build.MODEL == null ? "" : Build.MODEL, "UTF-8");
        HttpURLConnection conn = null;
        try {
            URL url = new URL(base + "/api/notify?" + qs);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "EmmanFlixAndroid/" + UpdateManager.VERSION_NAME);
            int code = conn.getResponseCode();
            if (code != 200) throw new Exception("HTTP " + code);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] b = new byte[4096];
                int n;
                while ((n = in.read(b)) > 0) {
                    buf.write(b, 0, n);
                    if (buf.size() > MAX_BODY_BYTES) break;
                }
            }
            JSONObject root = new JSONObject(new String(buf.toByteArray(), "UTF-8"));
            JSONArray pending = root.optJSONArray("pending");
            if (pending == null || pending.length() == 0) return;
            long newest = after;
            JSONObject lastShown = null;
            long lastShownId = 0;
            for (int i = 0; i < pending.length(); i++) {
                JSONObject item = pending.optJSONObject(i);
                if (item == null) continue;
                long id = item.optLong("id", 0);
                if (id > after) {
                    if (id > newest) newest = id;
                    if (id >= lastShownId) {
                        lastShownId = id;
                        lastShown = item;
                    }
                }
            }
            if (lastShown == null) return;
            Notifications.showAnnouncement(this, lastShownId,
                    lastShown.optString("title", "EmmanFlix"),
                    lastShown.optString("body", ""));
            prefs.edit().putLong(KEY_LAST_SEEN, newest).apply();
            Diag.log("notify", "aviso " + lastShownId + " recebido e notificado");
            postAck(base, device, newest);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void postAck(String base, String device, long id) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(base + "/api/notify/ack");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("User-Agent", "EmmanFlixAndroid/" + UpdateManager.VERSION_NAME);
            byte[] payload = new JSONObject().put("device", device).put("id", id).toString().getBytes("UTF-8");
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(payload);
            }
            conn.getResponseCode();
        } catch (Throwable ignore) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        synchronized (lock) {
            lock.notifyAll();
        }
        if (worker != null) {
            try { worker.interrupt(); } catch (Throwable ignore) { }
        }
        super.onDestroy();
    }
}
