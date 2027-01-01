package com.emmanflix.app;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Biblioteca de vídeos baixados para assistir offline (viagens, sem internet).
 *
 * Cada download vira uma entrada em {@code <filesDir>/offline/index.json} e uma pasta
 * {@code offline/<id>/} com o arquivo do torrent em {@code files/}, o pôster em
 * {@code poster.jpg} e as legendas em {@code sub_<n>.srt|vtt}. O download em si é
 * feito pelo {@link TorrentEngine} (libtorrent4j) e os arquivos ficam no armazenamento
 * interno privado do app — não são apagados ao fechar o player nem ao reiniciar o app.
 */
final class OfflineManager implements TorrentEngine.OfflineListener {
    private static final String TAG = "EmmanFlixOffline";
    static final String VERSION = "offline-1";
    private static final int MAX_POSTER_BYTES = 3 * 1024 * 1024;
    private static final int MAX_SUB_BYTES = 8 * 1024 * 1024;

    /** Arquivo de legenda baixado junto com o vídeo. */
    static final class SubFile {
        final File file;
        final boolean isVtt;

        SubFile(File file, boolean isVtt) {
            this.file = file;
            this.isVtt = isVtt;
        }
    }

    private final Context appCtx;
    private final TorrentEngine engine; // pode ser null (modo sem motor nativo)
    private final File root;
    private final File indexFile;
    private final Object lock = new Object();
    private final LinkedHashMap<String, JSONObject> entries = new LinkedHashMap<>();
    private final ExecutorService io;

    OfflineManager(Context context, TorrentEngine engine) {
        this.appCtx = context.getApplicationContext();
        this.engine = engine;
        this.root = new File(appCtx.getFilesDir(), "offline");
        this.indexFile = new File(root, "index.json");
        this.io = Executors.newSingleThreadExecutor(new ThreadFactory() {
            private final AtomicInteger seq = new AtomicInteger(1);

            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "emman-offline-io-" + seq.getAndIncrement());
                t.setDaemon(true);
                return t;
            }
        });
        //noinspection ResultOfMethodCallIgnored
        root.mkdirs();
        load();
        if (engine != null) engine.setOfflineListener(this);
    }

    private static JSONObject error(String message) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", false);
            o.put("error", message == null ? "Falha no download." : message);
        } catch (Throwable ignore) { }
        return o;
    }

    private static String trim(String s, int max) {
        String v = s == null ? "" : s.replace("\r", " ").replace("\n", " ").trim();
        return v.length() > max ? v.substring(0, max) : v;
    }

    static String idFor(String infoHash, int fileIdx) {
        return infoHash.substring(0, 12) + (fileIdx >= 0 ? "-" + fileIdx : "");
    }

    private File entryDir(String id) {
        return new File(root, id);
    }

    private File filesDir(String id) {
        return new File(entryDir(id), "files");
    }

    // ------------------------------------------------------------------
    // Persistência
    // ------------------------------------------------------------------

    private void load() {
        synchronized (lock) {
            entries.clear();
            if (!indexFile.isFile()) return;
            try {
                byte[] raw = readSmallFile(indexFile, 2 * 1024 * 1024);
                if (raw == null) return;
                JSONArray arr = new JSONArray(new String(raw, StandardCharsets.UTF_8));
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject e = arr.optJSONObject(i);
                    if (e == null) continue;
                    String id = e.optString("id", "");
                    if (id.isEmpty()) continue;
                    if ("completed".equals(e.optString("status", ""))) {
                        File vf = new File(filesDir(id), e.optString("fileName", ""));
                        if (!vf.isFile()) {
                            e.put("status", "error");
                            e.put("error", "O arquivo baixado não foi encontrado.");
                        }
                    }
                    entries.put(id, e);
                }
            } catch (Throwable t) {
                Log.w(TAG, "índice corrompido; começando vazio", t);
            }
        }
    }

    /** Chamado depois que o motor nativo foi criado: retoma downloads que ficaram pela metade. */
    void loadAndResume() {
        if (engine == null) return;
        List<JSONObject> snapshot;
        synchronized (lock) {
            snapshot = new ArrayList<>(entries.values());
        }
        for (JSONObject e : snapshot) {
            String status = e.optString("status", "");
            if ("downloading".equals(status) || "queued".equals(status)) {
                String err = startInEngine(e);
                if (err != null) markError(e.optString("id", ""), err);
            }
        }
    }

    private void persistLocked() {
        try {
            JSONArray arr = new JSONArray();
            for (JSONObject e : entries.values()) arr.put(e);
            File tmp = new File(root, "index.json.tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(arr.toString().getBytes(StandardCharsets.UTF_8));
                fos.getFD().sync();
            }
            if (!tmp.renameTo(indexFile)) {
                //noinspection ResultOfMethodCallIgnored
                indexFile.delete();
                //noinspection ResultOfMethodCallIgnored
                tmp.renameTo(indexFile);
            }
        } catch (Throwable t) {
            Log.w(TAG, "falha ao salvar índice", t);
        }
    }

    // ------------------------------------------------------------------
    // Operações (chamadas pela ponte JS e pela aba "Baixados")
    // ------------------------------------------------------------------

    private String startInEngine(JSONObject e) {
        if (engine == null) return "O motor de torrent está desativado nesta execução.";
        try {
            String id = e.getString("id");
            String hash = e.getString("infoHash");
            int fileIdx = e.optInt("fileIdx", -1);
            List<String> trackers = new ArrayList<>();
            JSONArray tr = e.optJSONArray("trackers");
            if (tr != null) {
                for (int i = 0; i < tr.length(); i++) {
                    String s = tr.optString(i, "").trim();
                    if (s.startsWith("tracker:")) s = s.substring(8).trim();
                    if (!s.isEmpty()) trackers.add(s);
                }
            }
            File saveDir = filesDir(id);
            if (!saveDir.exists() && !saveDir.mkdirs()) return "Não foi possível criar a pasta do download.";
            if (!root.exists()) root.mkdirs();
            String err = engine.offlineResume(id, hash, fileIdx, trackers, e.optString("name", ""), saveDir, entryDir(id));
            if (err == null) {
                synchronized (lock) {
                    String cur = e.optString("status", "");
                    // Se o motor já resolveu e avisou "downloading" enquanto isso, não volta para "queued".
                    if (!"downloading".equals(cur) && !"completed".equals(cur)) e.put("status", "queued");
                    e.put("error", JSONObject.NULL);
                    persistLocked();
                }
            }
            return err;
        } catch (Throwable t) {
            return "Falha ao iniciar o download: " + t.getMessage();
        }
    }

    JSONObject add(JSONObject req) {
        try {
            if (engine == null) {
                return error("O motor de torrent está desativado nesta execução. Abra o app normalmente para baixar.");
            }
            String hash = req.optString("infoHash", "").trim().toLowerCase(Locale.US);
            if (!hash.matches("[a-f0-9]{40}")) return error("Torrent inválido.");
            int fileIdx = req.has("fileIdx") && !req.isNull("fileIdx") ? req.optInt("fileIdx", -1) : -1;
            if (fileIdx < -1) fileIdx = -1;
            String id = idFor(hash, fileIdx);

            JSONObject existing;
            synchronized (lock) { existing = entries.get(id); }
            if (existing != null) {
                String st = existing.optString("status", "");
                if ("completed".equals(st)) {
                    JSONObject res = new JSONObject();
                    res.put("ok", true);
                    res.put("already", true);
                    res.put("id", id);
                    res.put("item", copyForList(existing));
                    return res;
                }
                if ("paused".equals(st) || "error".equals(st)) {
                    JSONObject resumed = resume(id);
                    if (resumed.optBoolean("ok")) {
                        JSONObject res = new JSONObject();
                        res.put("ok", true);
                        res.put("already", true);
                        res.put("id", id);
                        res.put("item", resumed.opt("item"));
                        return res;
                    }
                    return resumed;
                }
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("already", true);
                res.put("id", id);
                res.put("item", copyForList(existing));
                return res;
            }

            JSONObject e = new JSONObject();
            e.put("id", id);
            e.put("infoHash", hash);
            e.put("fileIdx", fileIdx);
            e.put("trackers", req.optJSONArray("trackers") != null ? req.optJSONArray("trackers") : new JSONArray());
            e.put("name", trim(req.optString("name", ""), 200));
            String title = trim(req.optString("title", ""), 160);
            e.put("title", title.isEmpty() ? "Vídeo" : title);
            e.put("subtitle", trim(req.optString("subtitle", ""), 160));
            e.put("type", req.optString("type", "movie"));
            e.put("mediaId", req.optString("mediaId", ""));
            e.put("season", req.has("season") && !req.isNull("season") ? req.optInt("season", 0) : JSONObject.NULL);
            e.put("episode", req.has("episode") && !req.isNull("episode") ? req.optInt("episode", 0) : JSONObject.NULL);
            e.put("posterUrl", req.optString("posterUrl", ""));
            e.put("addonName", trim(req.optString("addonName", ""), 80));
            e.put("quality", trim(req.optString("quality", ""), 40));
            e.put("ext", req.optString("ext", "").toLowerCase(Locale.US));
            e.put("status", "queued");
            e.put("error", JSONObject.NULL);
            e.put("createdAt", System.currentTimeMillis());
            e.put("completedAt", 0);
            e.put("selectedIdx", -1);
            e.put("fileName", "");
            e.put("size", 0);
            e.put("downloaded", 0);
            e.put("progress", 0.0);
            e.put("subs", new JSONArray());
            e.put("posterFile", "");
            e.put("posSec", 0.0);
            e.put("durSec", 0.0);
            e.put("finished", false);

            File fdir = filesDir(id);
            if (!fdir.exists() && !fdir.mkdirs()) return error("Não foi possível criar a pasta do download.");
            synchronized (lock) {
                entries.put(id, e);
                persistLocked();
            }
            String err = startInEngine(e);
            if (err != null) {
                markError(id, err);
                return error(err);
            }
            final String posterUrl = e.optString("posterUrl", "");
            if (posterUrl.startsWith("http://") || posterUrl.startsWith("https://")) {
                try {
                    io.execute(() -> downloadPoster(id, posterUrl));
                } catch (Throwable ignore) { }
            }
            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("id", id);
            res.put("item", copyForList(e));
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "add", t);
            return error("Não foi possível adicionar o download: " + t.getMessage());
        }
    }

    JSONObject resume(String id) {
        try {
            if (engine == null) return error("O motor de torrent está desativado nesta execução.");
            JSONObject e;
            synchronized (lock) { e = entries.get(id); }
            if (e == null) return error("Download não encontrado.");
            String st = e.optString("status", "");
            if ("completed".equals(st)) {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("item", copyForList(e));
                return res;
            }
            if ("error".equals(st)) {
                // recomeça limpo no motor, mantendo os pedaços já baixados na pasta
                engine.offlineCancel(id, null);
            }
            try { e.put("error", JSONObject.NULL); } catch (Exception ignore) { }
            String err = startInEngine(e);
            if (err != null) {
                markError(id, err);
                return error(err);
            }
            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("item", copyForList(e));
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "resume", t);
            return error("Não foi possível retomar o download: " + t.getMessage());
        }
    }

    JSONObject pause(String id) {
        try {
            JSONObject e;
            synchronized (lock) { e = entries.get(id); }
            if (e == null) return error("Download não encontrado.");
            String st = e.optString("status", "");
            if (!"downloading".equals(st) && !"queued".equals(st)) {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                return res;
            }
            if (engine != null) engine.offlinePause(id);
            synchronized (lock) {
                e.put("status", "paused");
                persistLocked();
            }
            JSONObject res = new JSONObject();
            res.put("ok", true);
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "pause", t);
            return error("Não foi possível pausar o download: " + t.getMessage());
        }
    }

    JSONObject remove(final String id) {
        try {
            JSONObject e;
            synchronized (lock) {
                e = entries.remove(id);
                if (e != null) persistLocked();
            }
            final File dir = entryDir(id);
            if (engine != null) {
                engine.offlineCancel(id, dir);
            } else {
                try {
                    io.execute(() -> deleteRecursive(dir));
                } catch (Throwable t) {
                    deleteRecursive(dir);
                }
            }
            JSONObject res = new JSONObject();
            res.put("ok", true);
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "remove", t);
            return error("Não foi possível excluir: " + t.getMessage());
        }
    }

    // ------------------------------------------------------------------
    // Consulta (lista, servidor local, player)
    // ------------------------------------------------------------------

    private JSONObject copyForList(JSONObject e) throws Exception {
        JSONObject o = new JSONObject();
        synchronized (lock) {
            Iterator<String> it = e.keys();
            while (it.hasNext()) {
                String k = it.next();
                o.put(k, e.opt(k));
            }
            String status = e.optString("status", "queued");
            String err = e.isNull("error") ? "" : e.optString("error", "");
            double progress = e.optDouble("progress", 0.0);
            if (Double.isNaN(progress)) progress = 0.0;
            long downloaded = e.optLong("downloaded", 0);
            long size = e.optLong("size", 0);
            long speed = 0;
            int peers = 0;
            boolean everSelected = e.optInt("selectedIdx", -1) >= 0;
            if ("downloading".equals(status) || "queued".equals(status) || "paused".equals(status)) {
                if (engine == null) {
                    if ("downloading".equals(status) || "queued".equals(status)) status = "paused";
                } else {
                    JSONObject st = engine.offlineStatus(e.optString("id", ""));
                    if (st != null) {
                        String engState = st.optString("state", "");
                        if ("error".equals(engState)) {
                            status = "error";
                            err = st.isNull("error") ? "Falha no download." : st.optString("error", "Falha no download.");
                        } else if ("paused".equals(engState)) {
                            status = "paused";
                        } else if ("downloading".equals(engState) || "finishing".equals(engState)) {
                            status = "downloading";
                        } else if ("queued".equals(engState) && !everSelected) {
                            status = "queued";
                        }
                        speed = st.optLong("downloadSpeed", 0);
                        peers = st.optInt("numPeers", 0);
                        if (st.has("downloaded")) downloaded = st.optLong("downloaded", downloaded);
                        if (st.has("size") && st.optLong("size", 0) > 0) size = st.optLong("size", size);
                        if (size > 0) progress = Math.max(0.0, Math.min(1.0, (double) downloaded / (double) size));
                    }
                }
            }
            if (size > 0) progress = Math.max(0.0, Math.min(1.0, (double) downloaded / (double) size));
            o.put("status", status);
            o.put("error", err);
            o.put("progress", progress);
            o.put("downloaded", downloaded);
            o.put("size", size);
            o.put("downloadSpeed", speed);
            o.put("numPeers", peers);
            o.put("engineAvailable", engine != null);
        }
        return o;
    }

    JSONObject listJson() {
        JSONObject out = new JSONObject();
        try {
            List<JSONObject> snapshot;
            synchronized (lock) {
                snapshot = new ArrayList<>(entries.values());
            }
            List<JSONObject> built = new ArrayList<>();
            for (JSONObject e : snapshot) {
                try {
                    built.add(copyForList(e));
                } catch (Throwable ignore) { }
            }
            Collections.sort(built, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject a, JSONObject b) {
                    int ra = statusRank(a.optString("status", ""));
                    int rb = statusRank(b.optString("status", ""));
                    if (ra != rb) return ra - rb;
                    long ta = a.optLong("createdAt", 0);
                    long tb = b.optLong("createdAt", 0);
                    return Long.compare(tb, ta);
                }
            });
            JSONArray items = new JSONArray();
            for (JSONObject o : built) items.put(o);
            out.put("items", items);
            out.put("freeBytes", root.getUsableSpace());
            out.put("engine", engine != null);
        } catch (Throwable t) {
            Log.w(TAG, "listJson", t);
        }
        return out;
    }

    private static int statusRank(String status) {
        if ("downloading".equals(status) || "queued".equals(status)) return 0;
        if ("paused".equals(status)) return 1;
        if ("error".equals(status)) return 2;
        return 3; // completed
    }

    /** Arquivo de vídeo de uma entrada concluída (ou null). */
    File videoFile(String id) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null || !"completed".equals(e.optString("status", ""))) return null;
            File f = new File(filesDir(id), e.optString("fileName", ""));
            return f.isFile() ? f : null;
        }
    }

    String videoExt(String id) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            return e == null ? "" : e.optString("ext", "");
        }
    }

    /** Legenda baixada (arquivo e se já está em WebVTT). */
    SubFile subtitleFile(String id, int subIndex) {
        File f;
        String name;
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null || !"completed".equals(e.optString("status", ""))) return null;
            JSONArray subs = e.optJSONArray("subs");
            if (subs == null || subIndex < 0 || subIndex >= subs.length()) return null;
            JSONObject s = subs.optJSONObject(subIndex);
            if (s == null) return null;
            name = s.optString("file", "");
            if (name.isEmpty()) return null;
            f = new File(entryDir(id), name);
        }
        if (!f.isFile()) return null;
        return new SubFile(f, name.toLowerCase(Locale.US).endsWith(".vtt"));
    }

    File posterFile(String id) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null || e.optString("posterFile", "").isEmpty()) return null;
            File f = new File(entryDir(id), e.optString("posterFile", ""));
            return f.isFile() ? f : null;
        }
    }

    /** Dados para a página local do player offline (player.html). */
    JSONObject playerItem(String id, String baseUrl) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null || !"completed".equals(e.optString("status", ""))) return null;
            File vf = new File(filesDir(id), e.optString("fileName", ""));
            if (!vf.isFile()) return null;
            try {
                JSONObject o = new JSONObject();
                o.put("id", id);
                o.put("title", e.optString("title", "Vídeo"));
                o.put("subtitle", e.optString("subtitle", ""));
                o.put("ext", e.optString("ext", ""));
                o.put("streamUrl", baseUrl + "/offline/" + id + "/stream");
                JSONArray subs = new JSONArray();
                JSONArray raw = e.optJSONArray("subs");
                if (raw != null) {
                    for (int i = 0; i < raw.length(); i++) {
                        JSONObject s = raw.optJSONObject(i);
                        if (s == null || s.optString("file", "").isEmpty()) continue;
                        JSONObject t = new JSONObject();
                        t.put("label", s.optString("label", "Legenda"));
                        t.put("lang", s.optString("lang", "und"));
                        t.put("url", baseUrl + "/offline/" + id + "/subs/" + i + ".vtt");
                        subs.put(t);
                    }
                }
                o.put("subs", subs);
                o.put("posSec", e.optDouble("posSec", 0.0));
                o.put("durSec", e.optDouble("durSec", 0.0));
                o.put("finished", e.optBoolean("finished", false));
                return o;
            } catch (Throwable t) {
                return null;
            }
        }
    }

    void saveProgress(JSONObject data) {
        try {
            String id = data.optString("id", "");
            double pos = data.optDouble("pos", 0.0);
            double dur = data.optDouble("dur", 0.0);
            boolean finished = data.optBoolean("finished", false);
            if (Double.isNaN(pos) || pos < 0) pos = 0;
            if (Double.isNaN(dur) || dur < 0) dur = 0;
            synchronized (lock) {
                JSONObject e = entries.get(id);
                if (e == null || !"completed".equals(e.optString("status", ""))) return;
                e.put("posSec", pos);
                e.put("durSec", dur);
                e.put("finished", finished);
                persistLocked();
            }
        } catch (Throwable t) {
            Log.w(TAG, "saveProgress", t);
        }
    }

    // ------------------------------------------------------------------
    // Pôster (baixado em segundo plano para a lista ficar bonita sem internet)
    // ------------------------------------------------------------------

    private void downloadPoster(String id, String url) {
        HttpURLConnection conn = null;
        File tmp = new File(entryDir(id), "poster.tmp");
        File dst = new File(entryDir(id), "poster.jpg");
        try {
            URL u = new URL(url);
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", "EmmanFlixAndroid/1.4.0");
            if (conn.getResponseCode() != 200) return;
            String ct = conn.getContentType();
            if (ct != null && !ct.toLowerCase(Locale.US).startsWith("image/")) return;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] b = new byte[16 * 1024];
                int n;
                while ((n = in.read(b)) > 0) {
                    buf.write(b, 0, n);
                    if (buf.size() > MAX_POSTER_BYTES) return;
                }
            }
            if (buf.size() < 200) return;
            synchronized (lock) {
                if (!entries.containsKey(id)) return;
            }
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(buf.toByteArray());
            }
            if (!tmp.renameTo(dst)) {
                //noinspection ResultOfMethodCallIgnored
                dst.delete();
                //noinspection ResultOfMethodCallIgnored
                tmp.renameTo(dst);
            }
            if (!dst.isFile()) return;
            synchronized (lock) {
                JSONObject e = entries.get(id);
                if (e == null) {
                    // download excluído enquanto o pôster chegava
                    deleteRecursive(entryDir(id));
                    return;
                }
                e.put("posterFile", "poster.jpg");
                persistLocked();
            }
        } catch (Throwable ignore) {
            // pôster é opcional
        } finally {
            if (conn != null) conn.disconnect();
            if (tmp.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        }
    }

    // ------------------------------------------------------------------
    // Callbacks do motor (TorrentEngine.OfflineListener)
    // ------------------------------------------------------------------

    @Override
    public void onOfflineResolved(String id, JSONObject info) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null) return;
            try {
                e.put("selectedIdx", info.optInt("selectedIdx", -1));
                e.put("fileName", info.optString("fileName", ""));
                e.put("ext", info.optString("ext", ""));
                e.put("size", info.optLong("length", 0));
                JSONArray subs = info.optJSONArray("subs");
                e.put("subs", subs != null ? subs : new JSONArray());
                e.put("status", info.optBoolean("paused", false) ? "paused" : "downloading");
                e.put("error", JSONObject.NULL);
                persistLocked();
                Diag.log("offline", "metadados " + id + ": " + info.optString("fileName", "") + " ("
                        + TorrentEngine.fmtBytes(info.optLong("length", 0)) + ", " + (subs != null ? subs.length() : 0) + " legenda(s))");
            } catch (Throwable t) {
                Log.w(TAG, "onOfflineResolved", t);
            }
        }
    }

    @Override
    public void onOfflineCompleted(String id, JSONArray subs) {
        JSONObject missing = null;
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null) {
                missing = new JSONObject();
            } else {
                try {
                    e.put("status", "completed");
                    e.put("error", JSONObject.NULL);
                    e.put("completedAt", System.currentTimeMillis());
                    e.put("subs", subs != null ? subs : new JSONArray());
                    long size = e.optLong("size", 0);
                    e.put("downloaded", size);
                    e.put("progress", 1.0);
                    persistLocked();
                    Diag.log("offline", "download concluído " + id + " (" + e.optString("title", "") + ", " + TorrentEngine.fmtBytes(size) + ")");
                } catch (Throwable t) {
                    Log.w(TAG, "onOfflineCompleted", t);
                }
            }
        }
        if (missing != null) {
            // usuário excluiu o download enquanto ele terminava
            if (engine != null) engine.offlineCancel(id, entryDir(id));
            else io.execute(() -> deleteRecursive(entryDir(id)));
        }
    }

    @Override
    public void onOfflineError(String id, String message) {
        markError(id, message);
    }

    private void markError(String id, String message) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null) return;
            try {
                if ("completed".equals(e.optString("status", ""))) return;
                e.put("status", "error");
                e.put("error", message == null || message.isEmpty() ? "Falha no download." : message);
                e.put("progress", 0.0);
                e.put("downloaded", 0);
                persistLocked();
                Diag.log("offline", "erro " + id + ": " + message);
            } catch (Throwable t) {
                Log.w(TAG, "markError", t);
            }
        }
    }

    // ------------------------------------------------------------------
    // Utilidades
    // ------------------------------------------------------------------

    private static byte[] readSmallFile(File f, int max) {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) {
                buf.write(b, 0, n);
                if (buf.size() > max) return null;
            }
            return buf.toByteArray();
        } catch (Throwable t) {
            return null;
        }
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
