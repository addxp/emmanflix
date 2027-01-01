package com.emmanflix.app;

import android.app.ActivityManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.libtorrent4j.AlertListener;
import org.libtorrent4j.ErrorCode;
import org.libtorrent4j.FileStorage;
import org.libtorrent4j.Priority;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.Sha1Hash;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;
import org.libtorrent4j.alerts.Alert;
import org.libtorrent4j.alerts.AlertType;
import org.libtorrent4j.alerts.CacheFlushedAlert;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Motor de torrent embutido no app (libtorrent4j). O celular baixa o arquivo
 * escolhido direto dos peers, em ordem, com uma janela limitada de download
 * à frente da posição que está sendo assistida, e grava em uma pasta privada do
 * app que é apagada quando o player fecha.
 */
final class TorrentEngine {
    private static final String TAG = "EmmanFlixTorrent";

    static final String[] DEFAULT_TRACKERS = new String[]{
            "udp://tracker.opentrackr.org:1337/announce",
            "udp://open.stealth.si:80/announce",
            "udp://tracker.torrent.eu.org:451/announce",
            "udp://exodus.desync.com:6969/announce",
            "udp://open.demonii.com:1337/announce",
            "udp://tracker.qu.ax:6969/announce",
            "udp://tracker.theoks.net:6969/announce",
            "udp://tracker.tiny-vps.com:6969/announce",
            "udp://explodie.org:6969/announce",
            "udp://tracker.dler.org:6969/announce",
            "http://tracker.openbittorrent.com:80/announce",
            "http://tracker.opentrackr.org:1337/announce"
    };

    private static final Set<String> VIDEO_EXTS = new HashSet<>(Arrays.asList(
            "mp4", "m4v", "webm", "mkv", "avi", "mov", "ts", "m2ts", "wmv", "flv", "mpg", "mpeg", "ogv", "3gp"));

    private static final int UPLOAD_LIMIT_BYTES_PER_SEC = 64 * 1024;
    private static final long LOOKAHEAD_WIFI_BYTES = 96L * 1024 * 1024;
    private static final long LOOKAHEAD_MOBILE_BYTES = 48L * 1024 * 1024;
    private static final long SPACE_RESERVE_BYTES = 48L * 1024 * 1024;

    /** Retorno do motor para o gerenciador de downloads offline (OfflineManager). */
    interface OfflineListener {
        void onOfflineResolved(String id, JSONObject info);
        void onOfflineCompleted(String id, JSONArray subs);
        void onOfflineError(String id, String message);
    }

    private final Context appCtx;
    private final Map<String, TorrentJob> jobs = new HashMap<>();
    /** Downloads offline ativos, por id da entrada (offline/<id>). Separado dos jobs de streaming. */
    private final Map<String, TorrentJob> offlineJobs = new HashMap<>();
    private final ExecutorService worker;
    private final ScheduledExecutorService ticker;
    private final CountDownLatch startLatch = new CountDownLatch(1);

    private volatile SessionManager manager;
    private volatile boolean sessionStarted;
    private volatile boolean foreground = true;
    private volatile boolean shutdown;
    private volatile String initError;
    private volatile File rootDir;
    private volatile boolean lowRam;
    private volatile OfflineListener offlineListener;

    void setOfflineListener(OfflineListener listener) {
        this.offlineListener = listener;
    }

    TorrentEngine(Context context) {
        this.appCtx = context.getApplicationContext();
        this.worker = Executors.newSingleThreadExecutor(daemonFactory("emman-torrent-worker"));
        this.ticker = Executors.newSingleThreadScheduledExecutor(daemonFactory("emman-torrent-tick"));
    }

    private static ThreadFactory daemonFactory(final String name) {
        final AtomicInteger seq = new AtomicInteger(1);
        return r -> {
            Thread t = new Thread(r, name + "-" + seq.getAndIncrement());
            t.setDaemon(true);
            return t;
        };
    }

    // ------------------------------------------------------------------
    // Ciclo de vida
    // ------------------------------------------------------------------

    void startAsync() {
        worker.execute(() -> {
            try {
                initSession();
            } catch (Throwable t) {
                initError = "Motor torrent indisponível neste aparelho (" + t.getClass().getSimpleName() + ").";
                Log.e(TAG, "Falha ao iniciar o libtorrent", t);
                Diag.log("engine", "falha ao iniciar libtorrent: " + t);
            } finally {
                startLatch.countDown();
            }
            if (sessionStarted) {
                try {
                    ticker.scheduleWithFixedDelay(this::tick, 400, 400, TimeUnit.MILLISECONDS);
                } catch (Throwable ignore) { /* encerrando */ }
            }
        });
    }

    private void initSession() throws Exception {
        File base = appCtx.getExternalFilesDir(null);
        if (base == null) base = appCtx.getFilesDir();
        File dir = new File(base, "torrents");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("Não foi possível criar a pasta de torrents");
        }
        // Ao abrir o app, nada de sessões antigas é retomado: limpa sobras.
        deleteChildren(dir);
        rootDir = dir;

        boolean low = false;
        try {
            ActivityManager am = (ActivityManager) appCtx.getSystemService(Context.ACTIVITY_SERVICE);
            low = am != null && (am.isLowRamDevice() || am.getMemoryClass() <= 192);
        } catch (Throwable ignore) { }
        lowRam = low;

        SettingsPack sp = new SettingsPack();
        sp.uploadRateLimit(UPLOAD_LIMIT_BYTES_PER_SEC);
        sp.downloadRateLimit(0);
        // Até 4 downloads simultâneos (a fila do OfflineManager controla o limite real;
        // o padrão é 2, configurável na aba Baixados). Em aparelhos com pouca RAM, 2.
        sp.activeDownloads(low ? 2 : 4);
        sp.activeSeeds(1);
        sp.activeLimit(low ? 3 : 5);
        sp.connectionsLimit(low ? 50 : 80);
        sp.maxPeerlistSize(low ? 150 : 250);
        sp.setMaxMetadataSize(8 * 1024 * 1024);

        SessionParams params = new SessionParams(sp);
        // O backend padrão do libtorrent usa mmap (arquivo mapeado em memória). No
        // Android 15 o armazenamento do app fica atrás do FUSE do MediaProvider e o
        // mmap provoca um aborto nativo do processo (SIGABRT/SIGBUS) logo que o
        // download/leitura de peças começa. O backend POSIX (read/write comuns) é o
        // recomendado para Android e evita esse fechamento sem aviso.
        boolean posixDisk = false;
        try {
            params.setPosixDiskIO();
            posixDisk = true;
        } catch (Throwable t) {
            Log.w(TAG, "setPosixDiskIO indisponível", t);
        }
        SessionManager m = new SessionManager();
        m.start(params);
        m.addListener(new AlertListener() {
            @Override
            public int[] types() {
                return new int[]{AlertType.CACHE_FLUSHED.swig()};
            }

            @Override
            public void alert(Alert<?> alert) {
                if (alert == null || alert.type() != AlertType.CACHE_FLUSHED) return;
                try {
                    CacheFlushedAlert a = (CacheFlushedAlert) alert;
                    String hex = a.handle().infoHash().toHex().toLowerCase(Locale.US);
                    TorrentJob job = findJob(hex);
                    if (job == null) {
                        // Torrents híbridos (v1+v2) podem expor outro hash no handle:
                        // compara pelo mesmo método infoHash() usado nos jobs.
                        List<TorrentJob> list = new ArrayList<>();
                        synchronized (jobs) {
                            list.addAll(jobs.values());
                        }
                        synchronized (offlineJobs) {
                            list.addAll(offlineJobs.values());
                        }
                        for (TorrentJob j : list) {
                            TorrentHandle jh = j.handle;
                            if (jh == null || !jh.isValid()) continue;
                            try {
                                if (jh.infoHash().toHex().equalsIgnoreCase(hex)) {
                                    job = j;
                                    break;
                                }
                            } catch (Throwable ignore) { }
                        }
                    }
                    if (job != null) job.onCacheFlushed();
                } catch (Throwable t) {
                    Log.w(TAG, "Falha ao tratar alerta de flush", t);
                }
            }
        });
        manager = m;
        sessionStarted = true;
        if (!foreground) {
            try { m.pause(); } catch (Throwable ignore) { }
        }
        Log.i(TAG, "libtorrent iniciado; pasta=" + dir.getAbsolutePath());
        Diag.log("engine", "libtorrent iniciado; lowRam=" + low + "; diskIO=" + (posixDisk ? "posix" : "mmap/padrao")
                + "; heapMax=" + (Runtime.getRuntime().maxMemory() / (1024 * 1024)) + "MB; pasta=" + dir.getAbsolutePath());
    }

    /**
     * Usado pela ponte JS (version()): espera curta pelo início da sessão e
     * responde se o motor nativo está mesmo disponível. Se a biblioteca não
     * carregar, a página cai no WebTorrent do servidor automaticamente.
     */
    boolean isAvailable() {
        if (startLatch.getCount() > 0) {
            try {
                startLatch.await(1200, TimeUnit.MILLISECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        return sessionStarted && manager != null;
    }

    private boolean awaitStart(long timeoutMs) {
        try {
            if (!startLatch.await(timeoutMs, TimeUnit.MILLISECONDS)) return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        return sessionStarted && manager != null;
    }

    /** "mobile", "wifi", "other" ou "none". */
    String networkType() {
        try {
            ConnectivityManager cm = (ConnectivityManager) appCtx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return "unknown";
            Network net = cm.getActiveNetwork();
            if (net == null) return "none";
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null) return "unknown";
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) return "wifi";
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "mobile";
            return "other";
        } catch (Throwable t) {
            return "unknown";
        }
    }

    /** Pausa a sessão quando o app vai para segundo plano (economiza bateria e dados). */
    void setForeground(boolean fg) {
        foreground = fg;
        SessionManager m = manager;
        if (m == null || !sessionStarted) return;
        try {
            if (fg) m.resume(); else m.pause();
        } catch (Throwable t) {
            Log.w(TAG, "pause/resume", t);
        }
    }

    void shutdown() {
        shutdown = true;
        ticker.shutdownNow();
        List<TorrentJob> list;
        synchronized (jobs) {
            list = new ArrayList<>(jobs.values());
            jobs.clear();
        }
        for (TorrentJob j : list) {
            j.removed = true;
            j.clearCache();
            j.onCacheFlushed();
        }
        // Downloads offline: só para o motor; os arquivos ficam salvos em offline/<id>/files
        // e o download continua na próxima vez que o app abrir.
        List<TorrentJob> offlineList;
        synchronized (offlineJobs) {
            offlineList = new ArrayList<>(offlineJobs.values());
            offlineJobs.clear();
        }
        for (TorrentJob j : offlineList) {
            j.removed = true;
            j.clearCache();
            j.onCacheFlushed();
        }
        final File dir = rootDir;
        try {
            worker.execute(() -> {
                SessionManager m = manager;
                try {
                    if (m != null) m.stop();
                } catch (Throwable t) {
                    Log.w(TAG, "stop", t);
                }
                manager = null;
                sessionStarted = false;
                if (dir != null) deleteChildren(dir);
            });
        } catch (Throwable ignore) { /* worker já encerrado */ }
        worker.shutdown();
        try {
            worker.awaitTermination(1800, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignore) {
            Thread.currentThread().interrupt();
        }
    }

    // ------------------------------------------------------------------
    // Gestão de torrents
    // ------------------------------------------------------------------

    TorrentJob findJob(String infoHash) {
        if (infoHash == null) return null;
        synchronized (jobs) {
            return jobs.get(infoHash.toLowerCase(Locale.US));
        }
    }

    TorrentJob getJob(String infoHash) {
        return findJob(infoHash);
    }

    JSONObject addTorrent(JSONObject body) throws JSONException {
        String hash = body.optString("infoHash", "").trim().toLowerCase(Locale.US);
        if (!hash.matches("[a-f0-9]{40}")) {
            return errorJson(hash, "infoHash inválido");
        }
        if (!awaitStart(3500)) {
            return errorJson(hash, initError != null ? initError
                    : "O motor torrent ainda está iniciando. Tente novamente em instantes.");
        }
        int requested = -1;
        if (body.has("fileIdx") && !body.isNull("fileIdx")) {
            requested = body.optInt("fileIdx", -1);
        }
        if (requested < 0) requested = -1;

        List<String> trackers = new ArrayList<>();
        JSONArray arr = body.optJSONArray("trackers");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String s = arr.optString(i, "").trim();
                if (s.startsWith("tracker:")) s = s.substring(8).trim();
                if (!s.isEmpty()) trackers.add(s);
            }
        }
        String name = body.optString("name", "").replace("\r", " ").replace("\n", " ").trim();
        if (name.length() > 200) name = name.substring(0, 200);

        // O libtorrent não aceita o mesmo torrent duas vezes na sessão: se este
        // título está sendo baixado para assistir offline, avisa em vez de falhar.
        synchronized (offlineJobs) {
            for (TorrentJob oj : offlineJobs.values()) {
                if (oj != null && !oj.removed && hash.equals(oj.infoHash)) {
                    return errorJson(hash, "Este título está sendo baixado no celular. Acompanhe o download na aba “Baixados” — quando terminar, você pode assistir offline ou escolher outra fonte.");
                }
            }
        }

        TorrentJob job;
        boolean created = false;
        synchronized (jobs) {
            TorrentJob existing = jobs.get(hash);
            if (existing != null) {
                existing.requestedIdx = requested;
                existing.streamError = null;
                existing.lastAccess = System.currentTimeMillis();
                job = existing;
            } else {
                StringBuilder magnet = new StringBuilder("magnet:?xt=urn:btih:").append(hash);
                Set<String> seen = new HashSet<>();
                for (String t : trackers) {
                    if (seen.add(t)) magnet.append("&tr=").append(percentEncode(t));
                }
                for (String t : DEFAULT_TRACKERS) {
                    if (seen.add(t)) magnet.append("&tr=").append(percentEncode(t));
                }
                if (!name.isEmpty()) magnet.append("&dn=").append(percentEncode(name));
                File dir = new File(rootDir, hash);
                if (!dir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                }
                job = new TorrentJob(hash, magnet.toString(), dir);
                job.cacheLimitBytes = lowRam ? 8L * 1024 * 1024 : TorrentJob.DEFAULT_CACHE_BYTES;
                job.name = name.isEmpty() ? null : name;
                job.requestedIdx = requested;
                jobs.put(hash, job);
                created = true;
            }
        }
        final TorrentJob started = job;
        if (created) {
            worker.execute(() -> startJob(started));
        }
        return new JSONObject(statusJson(job));
    }

    private JSONObject errorJson(String hash, String message) throws JSONException {
        JSONObject o = new JSONObject();
        o.put("infoHash", hash);
        o.put("ready", false);
        o.put("error", message);
        o.put("streamError", JSONObject.NULL);
        o.put("engine", "native");
        o.put("ffmpeg", new JSONObject().put("available", false));
        return o;
    }

    private void startJob(TorrentJob job) {
        if (job.removed) return;
        if (!awaitStart(4000)) {
            job.error = initError != null ? initError : "O motor torrent ainda está iniciando.";
            return;
        }
        SessionManager m = manager;
        if (m == null) {
            job.error = "Motor torrent indisponível.";
            return;
        }
        try {
            m.download(job.magnet, job.dir, TorrentFlags.SEQUENTIAL_DOWNLOAD);
            Diag.log("engine", "download iniciado " + job.infoHash.substring(0, 8));
        } catch (Throwable t) {
            job.error = "Não foi possível iniciar o torrent: " + safeMessage(t);
            Log.w(TAG, "download", t);
            Diag.log("engine", "download falhou: " + t);
        }
    }

    void remove(String infoHash) {
        if (infoHash == null) return;
        final TorrentJob job;
        synchronized (jobs) {
            job = jobs.remove(infoHash.toLowerCase(Locale.US));
        }
        if (job == null) return;
        job.removed = true;
        job.clearCache();
        job.onCacheFlushed();
        try {
            worker.execute(() -> {
                // Espera os leitores HTTP em andamento (até 1,5 s) antes de soltar o handle:
                // evita usar o handle nativo enquanto outra thread ainda lê peças.
                long deadline = System.currentTimeMillis() + 1500;
                while (job.activeReaders.get() > 0 && System.currentTimeMillis() < deadline) {
                    try {
                        Thread.sleep(50);
                    } catch (InterruptedException ignore) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
                TorrentHandle h = job.handle;
                SessionManager m = manager;
                try {
                    if (m != null && h != null && h.isValid()) m.remove(h);
                } catch (Throwable t) {
                    Log.w(TAG, "remove", t);
                }
                try { Thread.sleep(250); } catch (InterruptedException ignore) { Thread.currentThread().interrupt(); }
                deleteRecursive(job.dir);
            });
        } catch (Throwable ignore) { /* encerrando */ }
    }

    void removeAll() {
        List<String> keys;
        synchronized (jobs) {
            keys = new ArrayList<>(jobs.keySet());
        }
        for (String k : keys) remove(k);
    }

    // ------------------------------------------------------------------
    // Downloads offline (persistentes em offline/<id>/files)
    // ------------------------------------------------------------------

    /**
     * Inicia ou retoma um download offline. Devolve null em caso de sucesso ou a
     * mensagem de erro. O torrent só sai da sessão quando todas as peças do arquivo
     * escolhido (e das legendas) estiverem gravadas; os arquivos ficam salvos.
     */
    String offlineResume(final String id, final String infoHash, final int fileIdx, final List<String> trackers,
                          final String name, final File saveDir, final File entryDir) {
        if (shutdown) return "O app está encerrando.";
        String hash = infoHash == null ? "" : infoHash.trim().toLowerCase(Locale.US);
        if (!hash.matches("[a-f0-9]{40}")) return "Torrent inválido.";
        if (id == null || !id.matches("[a-z0-9-]{1,40}")) return "Identificador inválido.";
        TorrentJob existing;
        synchronized (offlineJobs) {
            existing = offlineJobs.get(id);
            if (existing != null && existing.removed) existing = null;
            if (existing == null) {
                // Mesmo torrent (outro arquivo/episódio) já baixando em outro item:
                // o libtorrent só mantém um handle por infoHash na sessão.
                for (TorrentJob oj : offlineJobs.values()) {
                    if (oj != null && !oj.removed && hash.equals(oj.infoHash)) {
                        return "Este torrent já está sendo baixado em outro item da aba “Baixados”. Aguarde terminar ou exclua o outro download.";
                    }
                }
            }
        }
        if (existing != null) {
            existing.offlinePaused = false;
            existing.offlineState = existing.ready ? "downloading" : "queued";
            existing.error = null;
            existing.offlineErrorReported = false;
            final TorrentHandle h = existing.handle;
            try {
                worker.execute(() -> {
                    try { if (h != null && h.isValid()) h.resume(); } catch (Throwable ignore) { }
                });
            } catch (Throwable ignore) { }
            return null;
        }
        // Mesmo torrent sendo assistido no streaming: o libtorrent não aceita duas
        // cópias do mesmo ímã na sessão; pede para fechar o player antes.
        TorrentJob streaming = findJob(hash);
        if (streaming != null && !streaming.removed) {
            return "Este torrent está sendo assistido agora. Feche o player antes de baixá-lo.";
        }
        if (saveDir == null || entryDir == null) return "Pasta do download indisponível.";
        if (!saveDir.exists() && !saveDir.mkdirs()) return "Não foi possível criar a pasta do download.";
        final TorrentJob job = new TorrentJob(hash, buildMagnet(hash, trackers, name), saveDir);
        job.offline = true;
        job.offlineId = id;
        job.requestedIdx = fileIdx < 0 ? -1 : fileIdx;
        job.offlineBaseDir = entryDir;
        job.offlineState = "queued";
        String cleanName = name == null ? "" : name.replace("\r", " ").replace("\n", " ").trim();
        if (cleanName.length() > 200) cleanName = cleanName.substring(0, 200);
        job.name = cleanName.isEmpty() ? null : cleanName;
        synchronized (offlineJobs) { offlineJobs.put(id, job); }
        try {
            worker.execute(() -> startOfflineJob(job));
        } catch (Throwable t) {
            synchronized (offlineJobs) { offlineJobs.remove(id); }
            return "O app está encerrando.";
        }
        return null;
    }

    private void startOfflineJob(final TorrentJob job) {
        if (job.removed) return;
        if (!awaitStart(6000)) {
            String msg = initError != null ? initError : "O motor torrent ainda está iniciando.";
            job.error = msg;
            reportOfflineError(job, msg);
            return;
        }
        SessionManager m = manager;
        if (m == null) {
            job.error = "Motor torrent indisponível.";
            reportOfflineError(job, job.error);
            return;
        }
        try {
            // DEFAULT_DONT_DOWNLOAD: nada é baixado até o resolve() definir as peças
            // do arquivo escolhido (e das legendas) como únicas desejadas.
            m.download(job.magnet, job.dir, TorrentFlags.DEFAULT_DONT_DOWNLOAD);
            Diag.log("offline", "download iniciado " + job.offlineId + " (" + job.infoHash.substring(0, 8) + ")");
        } catch (Throwable t) {
            String msg = "Não foi possível iniciar o download: " + safeMessage(t);
            Log.w(TAG, "download offline", t);
            job.error = msg;
            reportOfflineError(job, msg);
        }
    }

    void offlinePause(String id) {
        if (id == null) return;
        TorrentJob job;
        synchronized (offlineJobs) { job = offlineJobs.get(id); }
        if (job == null || job.removed) return;
        job.offlinePaused = true;
        job.offlineState = "paused";
        final TorrentHandle h = job.handle;
        try {
            worker.execute(() -> {
                try { if (h != null && h.isValid()) h.pause(); } catch (Throwable ignore) { }
            });
        } catch (Throwable ignore) { }
    }

    /** Cancela um download offline (opcionalmente apagando a pasta de arquivos dele). */
    void offlineCancel(final String id, final File dirToDelete) {
        if (id == null) return;
        final TorrentJob job;
        synchronized (offlineJobs) { job = offlineJobs.remove(id); }
        if (job != null) {
            job.removed = true;
            job.clearCache();
            job.onCacheFlushed();
        }
        Runnable task = () -> {
            TorrentHandle h = job != null ? job.handle : null;
            SessionManager m = manager;
            try {
                if (m != null && h != null && h.isValid()) m.remove(h);
            } catch (Throwable t) {
                Log.w(TAG, "offlineCancel", t);
            }
            if (job != null && h != null) {
                try { Thread.sleep(250); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            if (dirToDelete != null) deleteRecursive(dirToDelete);
        };
        try {
            worker.execute(task);
        } catch (Throwable t) {
            task.run();
        }
    }

    /** Estado atual de um download offline ativo (ou null se não estiver no motor). */
    JSONObject offlineStatus(String id) {
        if (id == null) return null;
        TorrentJob job;
        synchronized (offlineJobs) { job = offlineJobs.get(id); }
        if (job == null || job.removed) return null;
        try {
            JSONObject o = new JSONObject();
            o.put("present", true);
            String state = job.error != null ? "error" : (job.offlinePaused ? "paused" : job.offlineState);
            o.put("state", state);
            o.put("error", job.error == null ? JSONObject.NULL : job.error);
            o.put("numPeers", job.offlinePeers);
            o.put("downloadSpeed", job.offlineSpeed);
            if (job.ready) {
                long done = job.offlineDone;
                long size = job.selectedLength;
                o.put("downloaded", done);
                o.put("size", size);
                o.put("progress", size > 0 ? Math.min(1.0, (double) done / (double) size) : 0.0);
            }
            return o;
        } catch (Throwable t) {
            return null;
        }
    }

    /** Roda no worker: grava as legendas, encerra o torrent (sem apagar os arquivos) e avisa o gerenciador. */
    private void finalizeOfflineJob(final TorrentJob job) {
        if (job.removed) return;
        TorrentHandle h = job.handle;
        try {
            if (h == null || !h.isValid()) {
                job.offlineFinalizing = false;
                return;
            }
            flushAndWait(job, h, 15000);
            if (job.removed) return;
            JSONArray subs = new JSONArray();
            for (int k = 0; k < job.offlineSubIdx.length; k++) {
                int idx = job.offlineSubIdx[k];
                String ext = job.fileExts[idx];
                String rel = "sub_" + k + "." + (ext.isEmpty() ? "srt" : ext);
                byte[] data = null;
                try {
                    File src = new File(job.fileAbsPaths[idx]);
                    if (src.isFile() && src.length() <= 8L * 1024 * 1024) data = readFileBytesFromDisk(src);
                } catch (Throwable t) {
                    Log.w(TAG, "legenda offline", t);
                }
                if (data != null) {
                    File dst = new File(job.offlineBaseDir, rel);
                    try (java.io.FileOutputStream fos = new java.io.FileOutputStream(dst)) {
                        fos.write(data);
                    }
                    String[] ll = subLang(job.fileNames[idx]);
                    JSONObject s = new JSONObject();
                    s.put("index", idx);
                    s.put("name", job.fileNames[idx]);
                    s.put("lang", ll[0]);
                    s.put("label", ll[1]);
                    s.put("file", rel);
                    subs.put(s);
                }
            }
            try { h.pause(); } catch (Throwable ignore) { }
            SessionManager m = manager;
            if (m != null) {
                try { m.remove(h); } catch (Throwable t) { Log.w(TAG, "offline finish remove", t); }
            }
            try { Thread.sleep(250); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            if (job.removed) return;
            synchronized (offlineJobs) { offlineJobs.remove(job.offlineId); }
            job.offlineState = "completed";
            Diag.log("offline", "download concluído " + job.offlineId + " (" + fmtBytes(job.selectedLength) + ")");
            OfflineListener l = offlineListener;
            if (l != null) l.onOfflineCompleted(job.offlineId, subs);
        } catch (Throwable t) {
            Log.w(TAG, "finalizeOfflineJob", t);
            job.offlineFinalizing = false;
            job.error = "Falha ao finalizar o download: " + safeMessage(t);
            reportOfflineError(job, job.error);
        }
    }

    private static byte[] readFileBytesFromDisk(File file) throws IOException {
        long len = file.length();
        if (len <= 0 || len > 16L * 1024 * 1024) return null;
        byte[] data = new byte[(int) len];
        try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
            int off = 0;
            while (off < data.length) {
                int n = in.read(data, off, data.length - off);
                if (n < 0) break;
                off += n;
            }
            return data;
        }
    }

    private static String buildMagnet(String hash, List<String> trackers, String name) {
        StringBuilder magnet = new StringBuilder("magnet:?xt=urn:btih:").append(hash);
        Set<String> seen = new HashSet<>();
        if (trackers != null) {
            for (String t : trackers) {
                if (t == null) continue;
                String s = t.trim();
                if (s.startsWith("tracker:")) s = s.substring(8).trim();
                if (!s.isEmpty() && seen.add(s)) magnet.append("&tr=").append(percentEncode(s));
            }
        }
        for (String t : DEFAULT_TRACKERS) {
            if (seen.add(t)) magnet.append("&tr=").append(percentEncode(t));
        }
        if (name != null && !name.isEmpty()) magnet.append("&dn=").append(percentEncode(name));
        return magnet.toString();
    }

    // ------------------------------------------------------------------
    // Resolução de metadados / seleção de arquivo
    // ------------------------------------------------------------------

    private void tick() {
        if (shutdown) return;
        List<TorrentJob> list;
        synchronized (jobs) {
            list = new ArrayList<>(jobs.values());
        }
        long now = System.currentTimeMillis();
        for (TorrentJob job : list) {
            if (job.removed) continue;
            if (job.ready) {
                // Jobs órfãos (página recarregou sem fechar o player) são limpos.
                if (now - job.lastAccess > 10 * 60 * 1000L) remove(job.infoHash);
                continue;
            }
            try {
                resolve(job);
            } catch (Throwable t) {
                Log.w(TAG, "tick", t);
            }
        }
        tickOffline();
    }

    /** Progresso dos downloads offline: atualiza bytes/velocidade e dispara a finalização. */
    private void tickOffline() {
        List<TorrentJob> offlineList;
        synchronized (offlineJobs) {
            if (offlineJobs.isEmpty()) return;
            offlineList = new ArrayList<>(offlineJobs.values());
        }
        for (TorrentJob job : offlineList) {
            if (job.removed) continue;
            try {
                if (job.error != null) {
                    reportOfflineError(job, job.error);
                    continue;
                }
                if (!job.ready) {
                    resolve(job);
                    if (job.error != null) {
                        reportOfflineError(job, job.error);
                        continue;
                    }
                }
                if (!job.ready) continue;
                if (job.offlinePaused) {
                    job.offlineState = "paused";
                    continue;
                }
                if (job.offlineFinalizing) continue;
                TorrentHandle h = job.handle;
                if (h == null || !h.isValid()) continue;
                updateOfflineProgress(job, h);
            } catch (Throwable t) {
                Log.w(TAG, "tickOffline", t);
            }
        }
    }

    private void updateOfflineProgress(final TorrentJob job, TorrentHandle h) {
        TorrentStatus st = null;
        try { st = h.status(); } catch (Throwable ignore) { }
        if (st != null) {
            job.offlineSpeed = st.downloadRate();
            job.offlinePeers = st.numPeers();
            ErrorCode ec = st.errorCode();
            if (ec != null && ec.isError()) {
                job.error = ec.getMessage();
                reportOfflineError(job, job.error);
                return;
            }
        }
        int first = job.selectedFirstPiece;
        int last = job.selectedLastPiece;
        long pieceLen = Math.max(1, job.pieceLength);
        long fOff = job.selectedOffset;
        long fLen = Math.max(0L, job.selectedLength);
        long done = 0;
        boolean all = true;
        for (int p = first; p <= last; p++) {
            boolean have;
            try { have = h.havePiece(p); } catch (Throwable t) { have = false; }
            if (!have) { all = false; continue; }
            long a = Math.max(fOff, (long) p * pieceLen);
            long b = Math.min(fOff + fLen, (long) (p + 1) * pieceLen);
            if (b > a) done += (b - a);
        }
        if (done > fLen) done = fLen;
        if (all) {
            synchronized (job.extraWanted) {
                for (Integer p : job.extraWanted) {
                    if (p == null || p < 0 || p >= job.numPieces) continue;
                    if (p >= first && p <= last) continue;
                    boolean have;
                    try { have = h.havePiece(p); } catch (Throwable t) { have = false; }
                    if (!have) { all = false; break; }
                }
            }
        }
        job.offlineDone = done;
        job.offlineState = all ? "finishing" : "downloading";
        if (all) {
            job.offlineFinalizing = true;
            try {
                worker.execute(() -> finalizeOfflineJob(job));
            } catch (Throwable t) {
                job.offlineFinalizing = false;
            }
        }
    }

    private void resolve(TorrentJob job) {
        if (job.removed || job.ready) return;
        synchronized (job.metaLock) {
            if (job.removed || job.ready) return;
            SessionManager m = manager;
            if (m == null) return;
            TorrentHandle h = job.handle;
            if (h == null || !h.isValid()) {
                try {
                    h = m.find(Sha1Hash.parseHex(job.infoHash));
                } catch (Throwable t) {
                    h = null;
                }
                if (h == null || !h.isValid()) return;
                job.handle = h;
            }
            TorrentStatus st;
            try {
                st = h.status();
            } catch (Throwable t) {
                return;
            }
            job.numPeers = st.numPeers();
            job.downloadSpeed = st.downloadRate();
            job.uploadSpeed = st.uploadRate();
            ErrorCode ec = st.errorCode();
            if (ec != null && ec.isError()) {
                job.error = ec.getMessage();
            }
            if (!st.hasMetadata()) return;

            TorrentInfo info;
            try {
                info = h.torrentFile();
            } catch (Throwable t) {
                return;
            }
            if (info == null || !info.isValid()) return;

            FileStorage fs = info.files();
            int n = fs.numFiles();
            if (n <= 0) {
                job.error = "Este torrent não tem arquivos.";
                return;
            }
            String[] names = new String[n];
            long[] lens = new long[n];
            long[] offs = new long[n];
            String[] exts = new String[n];
            String[] paths = new String[n];
            String absDir = job.dir.getAbsolutePath();
            for (int i = 0; i < n; i++) {
                names[i] = fs.filePath(i);
                lens[i] = fs.fileSize(i);
                offs[i] = fs.fileOffset(i);
                exts[i] = extOf(names[i]);
                paths[i] = fs.filePath(i, absDir);
            }
            int selected = job.requestedIdx;
            if (selected < 0 || selected >= n || lens[selected] <= 0) {
                selected = -1;
                long best = -1;
                for (int i = 0; i < n; i++) {
                    if (VIDEO_EXTS.contains(exts[i]) && lens[i] > best) {
                        selected = i;
                        best = lens[i];
                    }
                }
                if (selected < 0) {
                    best = -1;
                    for (int i = 0; i < n; i++) {
                        if (lens[i] > best) {
                            selected = i;
                            best = lens[i];
                        }
                    }
                }
            }
            if (selected < 0) {
                job.error = "Nenhum arquivo reproduzível foi encontrado neste torrent.";
                return;
            }
            int pieceLen = Math.max(1, info.pieceLength());
            int numPieces = Math.max(1, info.numPieces());
            long fOff = offs[selected];
            long fLen = Math.max(1L, lens[selected]);
            int firstPiece = (int) Math.min(numPieces - 1, Math.max(0L, fOff / pieceLen));
            int lastPiece = (int) Math.min(numPieces - 1, Math.max(0L, (fOff + fLen - 1) / pieceLen));

            job.fileNames = names;
            job.fileLengths = lens;
            job.fileOffsets = offs;
            job.fileExts = exts;
            job.fileAbsPaths = paths;
            job.pieceLength = pieceLen;
            job.numPieces = numPieces;
            job.totalSize = info.totalSize();
            job.selectedIdx = selected;
            job.selectedName = names[selected];
            job.selectedExt = exts[selected];
            job.selectedLength = lens[selected];
            job.selectedOffset = fOff;
            job.selectedFirstPiece = firstPiece;
            job.selectedLastPiece = lastPiece;
            if (job.name == null || job.name.isEmpty()) job.name = info.name();

            // Download offline: além do vídeo escolhido, baixa as legendas .srt/.vtt
            // (até 6, priorizando português/inglês) para o player local.
            if (job.offline) {
                pickOfflineSubtitles(job);
            }

            boolean spaceError = false;
            long usable = job.dir.getUsableSpace();
            if (usable > 0 && job.selectedLength + SPACE_RESERVE_BYTES > usable) {
                job.error = "Espaço insuficiente no celular para este arquivo (" + fmtBytes(job.selectedLength)
                        + "). Libere espaço ou escolha uma fonte menor.";
                spaceError = true;
                Diag.log("engine", "sem espaço: precisa " + fmtBytes(job.selectedLength) + ", livre " + fmtBytes(usable));
            }
            if (!spaceError && job.error != null && job.error.startsWith("Espaço insuficiente")) {
                job.error = null;
            }
            synchronized (job.windowLock) {
                rebuildWindowLocked(job, h, firstPiece);
            }
            try {
                if (spaceError || job.offlinePaused) h.pause(); else h.resume();
            } catch (Throwable ignore) { }
            if (spaceError) return;
            job.ready = true;
            if (job.offline) {
                job.offlineState = job.offlinePaused ? "paused" : "downloading";
            }
            Diag.log("engine", "pronto " + job.infoHash.substring(0, Math.min(8, job.infoHash.length()))
                    + " arquivo=" + names[selected] + " tam=" + fmtBytes(lens[selected])
                    + (job.offline ? " (offline " + job.offlineId + ", legendas=" + job.offlineSubIdx.length + ")" : ""));
            if (job.offline) reportOfflineResolved(job);
        }
    }

    /** Escolhe até 6 arquivos de legenda (.srt/.vtt) do torrent e marca as peças deles. */
    private void pickOfflineSubtitles(TorrentJob job) {
        int n = job.fileNames.length;
        List<Integer> candidates = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            if (i == job.selectedIdx) continue;
            String ext = job.fileExts[i];
            long len = job.fileLengths[i];
            if (("srt".equals(ext) || "vtt".equals(ext)) && len > 0 && len <= 4L * 1024 * 1024) {
                candidates.add(i);
            }
        }
        // Ordena por prioridade de idioma (pt-BR/pt > en > es > restantes) e depois pelo nome.
        Collections.sort(candidates, (a, b) -> {
            int la = subLangPriority(subLang(job.fileNames[a])[0]);
            int lb = subLangPriority(subLang(job.fileNames[b])[0]);
            if (la != lb) return la - lb;
            return job.fileNames[a].compareToIgnoreCase(job.fileNames[b]);
        });
        int take = Math.min(6, candidates.size());
        int[] picked = new int[take];
        synchronized (job.extraWanted) {
            job.extraWanted.clear();
            for (int k = 0; k < take; k++) {
                int idx = candidates.get(k);
                picked[k] = idx;
                long fOff = job.fileOffsets[idx];
                long fLen = Math.max(1L, job.fileLengths[idx]);
                int first = (int) Math.min(job.numPieces - 1, Math.max(0L, fOff / job.pieceLength));
                int last = (int) Math.min(job.numPieces - 1, Math.max(0L, (fOff + fLen - 1) / job.pieceLength));
                for (int p = first; p <= last; p++) job.extraWanted.add(p);
            }
        }
        job.offlineSubIdx = picked;
    }

    private static int subLangPriority(String lang) {
        if ("pt-BR".equals(lang)) return 0;
        if ("pt".equals(lang)) return 1;
        if ("en".equals(lang)) return 2;
        if ("es".equals(lang)) return 3;
        if ("fr".equals(lang)) return 4;
        if ("de".equals(lang)) return 5;
        return 9;
    }

    /** {lang, label} a partir do nome do arquivo de legenda. */
    static String[] subLang(String fileName) {
        String base = fileName == null ? "" : fileName;
        int slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
        if (slash >= 0) base = base.substring(slash + 1);
        String lower = base.toLowerCase(Locale.US);
        if (java.util.regex.Pattern.compile("(^|[.\\s_-])(pt[-_]?br|pob|ptbr)([.\\s_-]|$)|portugu[eê]s|brazil|dublado").matcher(lower).find()) {
            return new String[]{"pt-BR", "Português (BR)"};
        }
        if (java.util.regex.Pattern.compile("(^|[.\\s_-])(pt|por)([.\\s_-]|$)|portuguese").matcher(lower).find()) {
            return new String[]{"pt", "Português"};
        }
        if (java.util.regex.Pattern.compile("(^|[.\\s_-])(en|eng)([.\\s_-]|$)|english").matcher(lower).find()) {
            return new String[]{"en", "English"};
        }
        if (java.util.regex.Pattern.compile("(^|[.\\s_-])(es|spa|esp)([.\\s_-]|$)|spanish|español").matcher(lower).find()) {
            return new String[]{"es", "Español"};
        }
        if (java.util.regex.Pattern.compile("(^|[.\\s_-])(fr|fre|fra)([.\\s_-]|$)|french").matcher(lower).find()) {
            return new String[]{"fr", "Français"};
        }
        if (java.util.regex.Pattern.compile("(^|[.\\s_-])(de|ger|deu)([.\\s_-]|$)|german").matcher(lower).find()) {
            return new String[]{"de", "Deutsch"};
        }
        return new String[]{"und", base};
    }

    private void reportOfflineResolved(TorrentJob job) {
        if (job.offlineResolvedReported) return;
        job.offlineResolvedReported = true;
        OfflineListener l = offlineListener;
        if (l == null) return;
        try {
            JSONObject info = new JSONObject();
            info.put("selectedIdx", job.selectedIdx);
            info.put("fileName", job.selectedName);
            info.put("ext", job.selectedExt);
            info.put("length", job.selectedLength);
            info.put("paused", job.offlinePaused);
            JSONArray subs = new JSONArray();
            for (int idx : job.offlineSubIdx) {
                String[] ll = subLang(job.fileNames[idx]);
                JSONObject s = new JSONObject();
                s.put("index", idx);
                s.put("name", job.fileNames[idx]);
                s.put("lang", ll[0]);
                s.put("label", ll[1]);
                subs.put(s);
            }
            info.put("subs", subs);
            l.onOfflineResolved(job.offlineId, info);
        } catch (Throwable t) {
            Log.w(TAG, "reportOfflineResolved", t);
        }
    }

    private void reportOfflineError(TorrentJob job, String message) {
        if (job == null || job.offlineErrorReported) return;
        job.offlineErrorReported = true;
        job.offlineState = "error";
        OfflineListener l = offlineListener;
        if (l != null) {
            try { l.onOfflineError(job.offlineId, message); } catch (Throwable t) { Log.w(TAG, "reportOfflineError", t); }
        }
    }

    boolean awaitReady(TorrentJob job, long timeoutMs) {
        if (job == null) return false;
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (!job.ready) {
            if (job.removed) return false;
            try {
                resolve(job);
            } catch (Throwable t) {
                Log.w(TAG, "resolve", t);
            }
            if (job.ready) return true;
            if (job.error != null) return false;
            if (System.currentTimeMillis() >= deadline) return false;
            sleepQuiet(150);
        }
        return true;
    }

    // ------------------------------------------------------------------
    // Janela de download sequencial
    // ------------------------------------------------------------------

    private int lookaheadPieces(int pieceLen) {
        boolean mobile = "mobile".equals(networkType());
        long budget;
        if (lowRam) {
            budget = mobile ? 32L * 1024 * 1024 : 64L * 1024 * 1024;
        } else {
            budget = mobile ? LOOKAHEAD_MOBILE_BYTES : LOOKAHEAD_WIFI_BYTES;
        }
        int len = Math.max(1, pieceLen);
        int pieces = (int) (budget / len);
        return Math.max(4, Math.min(160, pieces));
    }

    /**
     * Define as peças queridas: da peça atual até N peças à frente (janela),
     * mantendo também as peças de arquivos extras (legendas). O restante fica
     * IGNORE para o celular não baixar o arquivo inteiro de uma vez.
     */
    private void rebuildWindowLocked(TorrentJob job, TorrentHandle h, int fromPiece) {
        int numPieces = job.numPieces;
        if (numPieces <= 0) return;
        if (job.offline) {
            // Download offline: peças do arquivo escolhido + legendas; todo o resto IGNORE.
            int f = Math.max(0, Math.min(numPieces - 1, job.selectedFirstPiece));
            int l = Math.max(f, Math.min(numPieces - 1, job.selectedLastPiece));
            Priority[] prios = new Priority[numPieces];
            Arrays.fill(prios, Priority.IGNORE);
            for (int p = f; p <= l; p++) prios[p] = Priority.DEFAULT;
            synchronized (job.extraWanted) {
                for (Integer p : job.extraWanted) {
                    if (p != null && p >= 0 && p < numPieces) prios[p] = Priority.DEFAULT;
                }
            }
            try {
                h.prioritizePieces(prios);
            } catch (Throwable t) {
                Log.w(TAG, "Falha ao priorizar peças (offline)", t);
            }
            job.winStart = f;
            job.winEnd = l;
            return;
        }
        int start = Math.max(0, Math.min(numPieces - 1, fromPiece));
        int ahead = lookaheadPieces(job.pieceLength);
        int end = (int) Math.min((long) numPieces - 1, (long) start + ahead);
        Priority[] prios = new Priority[numPieces];
        Arrays.fill(prios, Priority.IGNORE);
        for (int p = start; p <= end; p++) prios[p] = Priority.DEFAULT;
        synchronized (job.extraWanted) {
            for (Integer p : job.extraWanted) {
                if (p != null && p >= 0 && p < numPieces) prios[p] = Priority.DEFAULT;
            }
        }
        try {
            h.prioritizePieces(prios);
            h.setSequentialRange(start);
        } catch (Throwable t) {
            Log.w(TAG, "Falha ao priorizar peças", t);
        }
        job.winStart = start;
        job.winEnd = end;
    }

    private void ensureWindowFor(TorrentJob job, TorrentHandle h, int piece) {
        synchronized (job.windowLock) {
            if (job.winStart < 0 || piece < job.winStart || piece > job.winEnd - 4) {
                rebuildWindowLocked(job, h, piece);
            }
        }
    }

    private void requestFileWanted(TorrentJob job, TorrentHandle h, int fileIdx) {
        if (fileIdx < 0 || fileIdx >= job.fileLengths.length) return;
        long fOff = job.fileOffsets[fileIdx];
        long fLen = job.fileLengths[fileIdx];
        int first = (int) Math.min(job.numPieces - 1, Math.max(0L, fOff / job.pieceLength));
        int last = (int) Math.min(job.numPieces - 1, Math.max(0L, (fOff + Math.max(1L, fLen) - 1) / job.pieceLength));
        synchronized (job.windowLock) {
            synchronized (job.extraWanted) {
                for (int p = first; p <= last; p++) job.extraWanted.add(p);
            }
            for (int p = first; p <= last; p++) {
                try {
                    h.piecePriority(p, Priority.DEFAULT);
                } catch (Throwable ignore) { }
            }
        }
    }

    // ------------------------------------------------------------------
    // Leitura das peças (para o servidor HTTP local)
    // ------------------------------------------------------------------

    /**
     * Garante que a peça está baixada, que o cache de disco foi gravado e
     * devolve a fatia da peça que pertence ao arquivo {@code fileIdx}.
     * Retorna null em caso de timeout/erro.
     */
    byte[] readPiece(TorrentJob job, int fileIdx, int piece, long timeoutMs) throws IOException {
        if (job == null) return null;
        job.activeReaders.incrementAndGet();
        try {
            return readPieceInner(job, fileIdx, piece, timeoutMs);
        } finally {
            job.activeReaders.decrementAndGet();
        }
    }

    private byte[] readPieceInner(TorrentJob job, int fileIdx, int piece, long timeoutMs) throws IOException {
        if (job.removed) return null;
        if (!awaitReady(job, timeoutMs)) return null;
        TorrentHandle h = job.handle;
        if (h == null || !h.isValid()) return null;
        if (piece < 0 || piece >= job.numPieces) return null;
        long key = TorrentJob.cacheKey(fileIdx, piece);
        byte[] cached = job.cacheGet(key);
        if (cached != null) return cached;

        long deadline = System.currentTimeMillis() + timeoutMs;
        // 1) espera a peça ficar disponível, mantendo a janela de download em
        //    volta da peça pedida (inclusive quando o player pula para outro trecho)
        while (true) {
            if (job.removed || job.error != null) return null;
            h = job.handle;
            if (h == null || !h.isValid()) return null;
            if (fileIdx == job.selectedIdx) ensureWindowFor(job, h, piece);
            boolean have;
            try {
                have = h.havePiece(piece);
            } catch (Throwable t) {
                have = false;
            }
            if (have) break;
            if (System.currentTimeMillis() >= deadline) return null;
            sleepQuiet(120);
        }

        // 2) barreira: garante que o libtorrent gravou o cache de disco no arquivo
        long leftBefore = deadline - System.currentTimeMillis();
        long flushBudget = Math.min(8000L, Math.max(1200L, leftBefore));
        flushAndWait(job, h, flushBudget);

        // 4) lê a fatia do arquivo correspondente à peça
        long pieceStartT = (long) piece * job.pieceLength;
        long fOff = job.fileOffsets[fileIdx];
        long fLen = job.fileLengths[fileIdx];
        long s0 = Math.max(0L, pieceStartT - fOff);
        long s1 = Math.min(fLen, (long) (piece + 1) * job.pieceLength - fOff);
        if (s1 <= s0) return new byte[0];
        int size = (int) (s1 - s0);
        if (size <= 0) return new byte[0];
        String path = job.fileAbsPaths[fileIdx];

        IOException lastError = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            RandomAccessFile raf = null;
            try {
                byte[] data = new byte[size];
                raf = new RandomAccessFile(path, "r");
                raf.seek(s0);
                raf.readFully(data);
                job.cachePut(key, data);
                return data;
            } catch (IOException e) {
                lastError = e;
                sleepQuiet(180);
            } finally {
                if (raf != null) {
                    try { raf.close(); } catch (IOException ignore) { }
                }
            }
        }
        throw new IOException("Falha ao ler o arquivo do torrent" + (lastError != null ? ": " + lastError.getMessage() : ""), lastError);
    }

    /** Lê um arquivo pequeno inteiro (legendas) pelas peças do torrent. */
    byte[] readFileBytes(TorrentJob job, int fileIdx, long timeoutMs) throws IOException {
        if (job == null || job.removed) return null;
        if (!awaitReady(job, timeoutMs)) return null;
        TorrentHandle h = job.handle;
        if (h == null || !h.isValid()) return null;
        if (fileIdx < 0 || fileIdx >= job.fileLengths.length) return null;
        long len = job.fileLengths[fileIdx];
        if (len <= 0 || len > 16L * 1024 * 1024) return null;
        requestFileWanted(job, h, fileIdx);
        long deadline = System.currentTimeMillis() + timeoutMs;
        long fOff = job.fileOffsets[fileIdx];
        int first = (int) Math.min(job.numPieces - 1, Math.max(0L, fOff / job.pieceLength));
        int last = (int) Math.min(job.numPieces - 1, Math.max(0L, (fOff + len - 1) / job.pieceLength));
        ByteArrayOutputStream out = new ByteArrayOutputStream((int) len);
        for (int p = first; p <= last; p++) {
            long left = deadline - System.currentTimeMillis();
            if (left <= 0) return null;
            byte[] slice = readPiece(job, fileIdx, p, left);
            if (slice == null) return null;
            out.write(slice, 0, slice.length);
        }
        return out.toByteArray();
    }

    private void flushAndWait(TorrentJob job, TorrentHandle h, long timeoutMs) {
        long deadline = System.currentTimeMillis() + Math.max(500L, timeoutMs);
        synchronized (job.flushLock) {
            while (job.flushInFlight) {
                long left = deadline - System.currentTimeMillis();
                if (left <= 0) return;
                try {
                    job.flushLock.wait(left);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
            job.flushInFlight = true;
            try {
                h.flushCache();
            } catch (Throwable t) {
                job.flushInFlight = false;
                job.flushLock.notifyAll();
                return;
            }
            while (job.flushInFlight) {
                long left = deadline - System.currentTimeMillis();
                if (left <= 0) {
                    // sem alerta a tempo: segue para a leitura (o arquivo pode já estar gravado)
                    job.flushInFlight = false;
                    job.flushLock.notifyAll();
                    return;
                }
                try {
                    job.flushLock.wait(left);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    job.flushInFlight = false;
                    job.flushLock.notifyAll();
                    return;
                }
            }
        }
    }

    void markStreamError(TorrentJob job, String message) {
        if (job != null) job.streamError = message;
    }

    void clearStreamError(TorrentJob job) {
        if (job != null) job.streamError = null;
    }

    // ------------------------------------------------------------------
    // Status em JSON (mesmo formato do servidor WebTorrent)
    // ------------------------------------------------------------------

    String statusJson(TorrentJob job) {
        if (job == null) return "{\"missing\":true}";
        job.lastAccess = System.currentTimeMillis();
        JSONObject o = new JSONObject();
        try {
            o.put("infoHash", job.infoHash);
            o.put("engine", "native");
            o.put("ffmpeg", new JSONObject().put("available", false));
            o.put("network", networkType());
            if (!job.ready) {
                try { resolve(job); } catch (Throwable ignore) { }
            }
            o.put("error", job.error == null ? JSONObject.NULL : job.error);
            o.put("streamError", job.streamError == null ? JSONObject.NULL : job.streamError);
            if (!job.ready) {
                o.put("ready", false);
                o.put("name", job.name == null ? JSONObject.NULL : job.name);
                o.put("numPeers", job.numPeers);
                o.put("downloadSpeed", job.downloadSpeed);
                o.put("downloaded", 0);
                o.put("progress", 0);
                return o.toString();
            }
            TorrentHandle h = job.handle;
            TorrentStatus st = null;
            long[] fileProg = null;
            if (h != null && h.isValid()) {
                try { st = h.status(); } catch (Throwable ignore) { }
                try { fileProg = h.fileProgress(); } catch (Throwable ignore) { }
            }
            long done = 0;
            if (fileProg != null && job.selectedIdx >= 0 && job.selectedIdx < fileProg.length) {
                done = fileProg[job.selectedIdx];
            }
            if (done < 0) done = 0;
            if (done > job.selectedLength) done = job.selectedLength;
            double progress = job.selectedLength > 0
                    ? Math.min(1.0, (double) done / (double) job.selectedLength) : 1.0;

            o.put("ready", true);
            o.put("name", job.name == null ? JSONObject.NULL : job.name);
            o.put("length", job.selectedLength);
            o.put("downloaded", done);
            o.put("uploaded", st != null ? st.totalUpload() : 0);
            o.put("downloadSpeed", st != null ? st.downloadRate() : 0);
            o.put("uploadSpeed", st != null ? st.uploadRate() : 0);
            o.put("numPeers", st != null ? st.numPeers() : 0);
            o.put("progress", progress);
            o.put("bufferedBytes", done);
            o.put("streams", 0);
            o.put("selectedFileIdx", job.selectedIdx);
            JSONArray files = new JSONArray();
            JSONObject selectedFile = null;
            String[] names = job.fileNames;
            for (int i = 0; i < names.length; i++) {
                JSONObject f = new JSONObject();
                f.put("index", i);
                f.put("name", names[i]);
                f.put("length", job.fileLengths[i]);
                f.put("ext", job.fileExts[i]);
                files.put(f);
                if (i == job.selectedIdx) selectedFile = f;
            }
            o.put("files", files);
            o.put("selectedFile", selectedFile == null ? JSONObject.NULL : selectedFile);
        } catch (JSONException e) {
            Log.w(TAG, "statusJson", e);
        }
        return o.toString();
    }

    // ------------------------------------------------------------------
    // Utilidades
    // ------------------------------------------------------------------

    static String extOf(String name) {
        if (name == null) return "";
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        String base = slash >= 0 ? name.substring(slash + 1) : name;
        int dot = base.lastIndexOf('.');
        if (dot <= 0 || dot == base.length() - 1) return "";
        return base.substring(dot + 1).toLowerCase(Locale.US);
    }

    static String fmtBytes(long bytes) {
        if (bytes < 1024) return bytes + " B";
        double kb = bytes / 1024.0;
        if (kb < 1024) return String.format(Locale.US, "%.0f KB", kb);
        double mb = kb / 1024.0;
        if (mb < 1024) return String.format(Locale.US, "%.0f MB", mb);
        return String.format(Locale.US, "%.2f GB", mb / 1024.0);
    }

    private static String percentEncode(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8").replace("+", "%20");
        } catch (Exception e) {
            return value;
        }
    }

    private static String safeMessage(Throwable t) {
        String m = t.getMessage();
        return m == null || m.isEmpty() ? t.getClass().getSimpleName() : m;
    }

    private static void sleepQuiet(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static void deleteChildren(File dir) {
        if (dir == null || !dir.isDirectory()) return;
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File k : kids) deleteRecursive(k);
    }

    private static void deleteRecursive(File f) {
        if (f == null) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                for (File k : kids) deleteRecursive(k);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
