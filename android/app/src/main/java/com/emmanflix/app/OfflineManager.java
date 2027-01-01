package com.emmanflix.app;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.BatteryManager;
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
import java.util.HashMap;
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
 * Biblioteca de vídeos baixados para assistir offline (viagens, sem internet) e
 * fila de downloads ("Preparar viagem").
 *
 * Cada download vira uma entrada em {@code <filesDir>/offline/index.json} e uma pasta
 * {@code offline/<id>/} com o arquivo do torrent em {@code files/}, o pôster em
 * {@code poster.jpg} e as legendas em {@code sub_<n>.srt|vtt}. O download em si é
 * feito pelo {@link TorrentEngine} (libtorrent4j) e os arquivos ficam no armazenamento
 * interno privado do app — não são apagados ao fechar o player nem ao reiniciar o app.
 *
 * A fila respeita no máximo N downloads simultâneos (padrão 2, configurável), as
 * opções "só no Wi-Fi" e "só carregando" e é reconciliada pelo serviço em primeiro
 * plano {@link OfflineDownloadService} (download em segundo plano).
 */
final class OfflineManager implements TorrentEngine.OfflineListener {
    private static final String TAG = "EmmanFlixOffline";
    static final String VERSION = "offline-1";
    private static final String PREFS = "emman_offline_settings";
    private static final String KEY_WIFI_ONLY = "wifi_only";
    private static final String KEY_CHARGING_ONLY = "charging_only";
    private static final String KEY_MAX_ACTIVE = "max_active";
    private static final int MAX_POSTER_BYTES = 3 * 1024 * 1024;
    private static final long ENGINE_GRACE_MS = 8000L;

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
    private final SharedPreferences prefs;
    private final Object lock = new Object();
    private final LinkedHashMap<String, JSONObject> entries = new LinkedHashMap<>();
    private final ExecutorService io;
    /** Última vez que o motor foi visto com um job ativo para o id (evita reiniciar durante a finalização). */
    private final Map<String, Long> lastEngineSeen = new HashMap<>();
    private long queueSeq = 0L;

    OfflineManager(Context context, TorrentEngine engine) {
        this.appCtx = context.getApplicationContext();
        this.engine = engine;
        this.root = new File(appCtx.getFilesDir(), "offline");
        this.indexFile = new File(root, "index.json");
        this.prefs = appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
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
    // Configurações (Wi-Fi, carregador, downloads simultâneos)
    // ------------------------------------------------------------------

    boolean isWifiOnly() {
        return prefs.getBoolean(KEY_WIFI_ONLY, false);
    }

    boolean isChargingOnly() {
        return prefs.getBoolean(KEY_CHARGING_ONLY, false);
    }

    int maxActive() {
        int v = prefs.getInt(KEY_MAX_ACTIVE, 2);
        return Math.max(1, Math.min(4, v));
    }

    boolean isCharging() {
        try {
            BatteryManager bm = (BatteryManager) appCtx.getSystemService(Context.BATTERY_SERVICE);
            if (bm != null) return bm.isCharging();
        } catch (Throwable ignore) { }
        try {
            Intent battery = appCtx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (battery != null) {
                int plugged = battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                if (plugged != 0) return true;
                int status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                return status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
            }
        } catch (Throwable ignore) { }
        return false;
    }

    /** "wifi" (opção só Wi-Fi bloqueando), "charging" (só carregando) ou null (liberado). */
    String constraintBlock() {
        if (engine == null) return null;
        if (isWifiOnly()) {
            String net = engine.networkType();
            if ("mobile".equals(net) || "other".equals(net) || "none".equals(net)) return "wifi";
        }
        if (isChargingOnly() && !isCharging()) return "charging";
        return null;
    }

    JSONObject settingsJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("wifiOnly", isWifiOnly());
            o.put("chargingOnly", isChargingOnly());
            o.put("maxActive", maxActive());
            o.put("engine", engine != null);
            o.put("blocked", constraintBlock() == null ? "" : constraintBlock());
            o.put("network", engine != null ? engine.networkType() : "unknown");
            o.put("charging", isCharging());
            return o;
        } catch (Throwable t) {
            return error("Falha ao ler as configurações.");
        }
    }

    JSONObject updateSettings(JSONObject patch) {
        try {
            SharedPreferences.Editor ed = prefs.edit();
            if (patch != null && patch.has("wifiOnly") && !patch.isNull("wifiOnly")) {
                ed.putBoolean(KEY_WIFI_ONLY, patch.optBoolean("wifiOnly", false));
            }
            if (patch != null && patch.has("chargingOnly") && !patch.isNull("chargingOnly")) {
                ed.putBoolean(KEY_CHARGING_ONLY, patch.optBoolean("chargingOnly", false));
            }
            if (patch != null && patch.has("maxActive") && !patch.isNull("maxActive")) {
                int v = patch.optInt("maxActive", 2);
                ed.putInt(KEY_MAX_ACTIVE, Math.max(1, Math.min(4, v)));
            }
            ed.apply();
            reconcile();
            OfflineDownloadService.sync(appCtx);
            JSONObject res = settingsJson();
            res.put("ok", true);
            return res;
        } catch (Throwable t) {
            return error("Não foi possível salvar as configurações: " + t.getMessage());
        }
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
                long maxOrder = 0;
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
                    if (!e.has("userPaused")) e.put("userPaused", "paused".equals(e.optString("status", "")));
                    if (!e.has("queueOrder")) e.put("queueOrder", 0L);
                    maxOrder = Math.max(maxOrder, e.optLong("queueOrder", 0L));
                    entries.put(id, e);
                }
                for (JSONObject e : entries.values()) {
                    if (e.optLong("queueOrder", 0L) <= 0) e.put("queueOrder", ++maxOrder);
                }
                queueSeq = maxOrder;
            } catch (Throwable t) {
                Log.w(TAG, "índice corrompido; começando vazio", t);
            }
        }
    }

    /**
     * Chamado depois que o motor nativo foi criado: normaliza o que ficou
     * interrompido para a fila e começa a baixar respeitando limites e restrições.
     */
    void loadAndResume() {
        if (engine == null) return;
        synchronized (lock) {
            lastEngineSeen.clear();
            for (JSONObject e : entries.values()) {
                try {
                    String status = e.optString("status", "");
                    if ("downloading".equals(status) || "queued".equals(status) || "waiting".equals(status)) {
                        e.put("status", "waiting");
                    }
                } catch (Throwable ignore) { }
            }
            persistLocked();
        }
        reconcile();
        OfflineDownloadService.sync(appCtx);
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
    // Fila e restrições (chamado pelo serviço em primeiro plano e pelas ações)
    // ------------------------------------------------------------------

    private void captureEngineProgress(JSONObject e, JSONObject st) {
        if (e == null || st == null) return;
        try {
            if (st.has("downloaded")) e.put("downloaded", st.optLong("downloaded", e.optLong("downloaded", 0)));
            if (st.has("size")) e.put("size", st.optLong("size", e.optLong("size", 0)));
            long size = e.optLong("size", 0);
            long done = e.optLong("downloaded", 0);
            if (size > 0) e.put("progress", Math.max(0.0, Math.min(1.0, (double) done / (double) size)));
        } catch (Throwable ignore) { }
    }

    private boolean matchesHash(JSONObject e, String hash) {
        return hash != null && !hash.isEmpty() && hash.equalsIgnoreCase(e.optString("infoHash", ""));
    }

    /**
     * Coloca a fila em dia: aplica "só Wi-Fi"/"só carregando", mantém no máximo
     * maxActive downloads no motor (sem repetir infoHash) e inicia os próximos.
     */
    void reconcile() {
        TorrentEngine eng = engine;
        if (eng == null) return;
        final String block = constraintBlock();
        List<JSONObject> snap;
        synchronized (lock) {
            snap = new ArrayList<>(entries.values());
        }
        long now = System.currentTimeMillis();
        boolean changed = false;

        // 1) Descobre quem está de fato no motor (ou finalizando) e aplica bloqueio.
        List<JSONObject> live = new ArrayList<>();       // entradas ativas (waiting/queued/downloading)
        Map<String, JSONObject> engineState = new HashMap<>();
        Map<String, Boolean> wasInEngine = new HashMap<>();
        for (JSONObject e : snap) {
            String id;
            String st;
            String hash;
            synchronized (lock) {
                if (entries.get(idOf(e)) != e) continue;
                id = e.optString("id", "");
                st = e.optString("status", "");
                hash = e.optString("infoHash", "");
            }
            if (!("waiting".equals(st) || "queued".equals(st) || "downloading".equals(st))) continue;
            JSONObject es = eng.offlineStatus(id);
            boolean present = es != null;
            if (present) {
                lastEngineSeen.put(id, now);
                engineState.put(id, es);
                String esState = es.optString("state", "");
                if ("error".equals(esState)) {
                    String msg = es.isNull("error") ? "Falha no download." : es.optString("error", "Falha no download.");
                    markError(id, msg);
                    changed = true;
                    continue;
                }
                if (block != null) {
                    // Restrição ativa: guarda o progresso, tira do motor e devolve para a fila.
                    if (!"finishing".equals(esState)) {
                        final String cancelId = id;
                        synchronized (lock) {
                            JSONObject cur = entries.get(cancelId);
                            if (cur == e) {
                                try {
                                    captureEngineProgress(cur, es);
                                    cur.put("status", "waiting");
                                    cur.put("error", JSONObject.NULL);
                                } catch (Throwable ignore) { }
                            }
                        }
                        eng.offlineCancel(cancelId, null);
                        lastEngineSeen.remove(cancelId);
                        changed = true;
                        continue;
                    }
                }
                live.add(e);
                wasInEngine.put(id, Boolean.TRUE);
            } else {
                Long seen = lastEngineSeen.get(id);
                boolean grace = seen != null && now - seen < ENGINE_GRACE_MS
                        && ("queued".equals(st) || "downloading".equals(st));
                if (grace) {
                    live.add(e);
                    wasInEngine.put(id, Boolean.TRUE);
                } else {
                    lastEngineSeen.remove(id);
                    live.add(e);
                    wasInEngine.put(id, Boolean.FALSE);
                }
            }
        }
        if (block != null) {
            synchronized (lock) { if (changed) persistLocked(); }
            return;
        }

        // 2) Ordena a fila e limita os downloads simultâneos.
        Collections.sort(live, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Long.compare(a.optLong("queueOrder", 0), b.optLong("queueOrder", 0));
            }
        });
        int max = maxActive();
        int running = 0;
        for (JSONObject e : live) {
            if (Boolean.TRUE.equals(wasInEngine.get(e.optString("id", "")))) running++;
        }
        java.util.Set<String> canceledHashes = new java.util.HashSet<>();
        if (running > max) {
            for (int i = live.size() - 1; i >= 0 && running > max; i--) {
                JSONObject e = live.get(i);
                String id = e.optString("id", "");
                if (!Boolean.TRUE.equals(wasInEngine.get(id))) continue;
                JSONObject es = engineState.get(id);
                if (es != null && "finishing".equals(es.optString("state", ""))) continue;
                if (es != null) {
                    synchronized (lock) {
                        JSONObject cur = entries.get(id);
                        if (cur == e) {
                            try {
                                captureEngineProgress(cur, es);
                                cur.put("status", "waiting");
                            } catch (Throwable ignore) { }
                        }
                    }
                }
                canceledHashes.add(e.optString("infoHash", "").toLowerCase(Locale.US));
                eng.offlineCancel(id, null);
                lastEngineSeen.remove(id);
                wasInEngine.put(id, Boolean.FALSE);
                running--;
                changed = true;
            }
        }

        // 3) Inicia os próximos da fila (respeitando infoHash único na sessão).
        int slots = Math.max(0, max - running);
        if (slots > 0) {
            List<String> runningHashes = new ArrayList<>();
            for (JSONObject e : live) {
                if (Boolean.TRUE.equals(wasInEngine.get(e.optString("id", "")))) {
                    runningHashes.add(e.optString("infoHash", "").toLowerCase(Locale.US));
                }
            }
            for (JSONObject e : live) {
                if (slots <= 0) break;
                String id = e.optString("id", "");
                if (Boolean.TRUE.equals(wasInEngine.get(id))) continue;
                String hash = e.optString("infoHash", "").toLowerCase(Locale.US);
                if (hash.isEmpty()) continue;
                if (runningHashes.contains(hash)) continue; // mesmo torrent em outro episódio: espera
                if (canceledHashes.contains(hash)) continue; // aguarda o motor soltar o torrent cancelado agora
                TorrentJob streaming = eng.findJob(hash);
                if (streaming != null && !streaming.removed) continue; // está sendo assistido agora
                String err = startInEngine(e);
                if (err == null) {
                    slots--;
                    runningHashes.add(hash);
                    lastEngineSeen.put(id, now);
                    changed = true;
                } else if (!"O app está encerrando.".equals(err)) {
                    markError(id, err);
                    changed = true;
                }
            }
        }
        synchronized (lock) { if (changed) persistLocked(); }
    }

    private static String idOf(JSONObject e) {
        return e == null ? "" : e.optString("id", "");
    }

    private String startInEngine(JSONObject e) {
        if (engine == null) return "O motor de torrent está desativado nesta execução.";
        try {
            String id;
            String hash;
            int fileIdx;
            List<String> trackers = new ArrayList<>();
            String name;
            synchronized (lock) {
                if (entries.get(e.optString("id", "")) != e) return "O download foi removido.";
                id = e.getString("id");
                hash = e.getString("infoHash");
                fileIdx = e.optInt("fileIdx", -1);
                JSONArray tr = e.optJSONArray("trackers");
                if (tr != null) {
                    for (int i = 0; i < tr.length(); i++) {
                        String s = tr.optString(i, "").trim();
                        if (s.startsWith("tracker:")) s = s.substring(8).trim();
                        if (!s.isEmpty()) trackers.add(s);
                    }
                }
                name = e.optString("name", "");
            }
            File saveDir = filesDir(id);
            if (!saveDir.exists() && !saveDir.mkdirs()) return "Não foi possível criar a pasta do download.";
            if (!root.exists()) root.mkdirs();
            String err = engine.offlineResume(id, hash, fileIdx, trackers, name, saveDir, entryDir(id));
            if (err == null) {
                synchronized (lock) {
                    JSONObject cur = entries.get(id);
                    if (cur == null) {
                        // removido enquanto entrava no motor
                        engine.offlineCancel(id, null);
                        return null;
                    }
                    String st = cur.optString("status", "");
                    if (!"completed".equals(st) && !"downloading".equals(st)) cur.put("status", "queued");
                    cur.put("error", JSONObject.NULL);
                    cur.put("userPaused", false);
                    lastEngineSeen.put(id, System.currentTimeMillis());
                    persistLocked();
                }
            }
            return err;
        } catch (Throwable t) {
            return "Falha ao iniciar o download: " + t.getMessage();
        }
    }

    // ------------------------------------------------------------------
    // Operações (chamadas pela ponte JS, pela aba "Baixados" e pelo serviço)
    // ------------------------------------------------------------------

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
            e.put("batch", trim(req.optString("batch", ""), 120));
            e.put("status", "waiting");
            e.put("error", JSONObject.NULL);
            e.put("userPaused", false);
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
            synchronized (lock) {
                e.put("queueOrder", ++queueSeq);
                entries.put(id, e);
                persistLocked();
            }

            File fdir = filesDir(id);
            if (!fdir.exists() && !fdir.mkdirs()) {
                synchronized (lock) { entries.remove(id); persistLocked(); }
                return error("Não foi possível criar a pasta do download.");
            }
            reconcile();
            OfflineDownloadService.sync(appCtx);
            final String posterUrl = e.optString("posterUrl", "");
            if (posterUrl.startsWith("http://") || posterUrl.startsWith("https://")) {
                try {
                    io.execute(() -> downloadPoster(id, posterUrl));
                } catch (Throwable ignore) { }
            }
            JSONObject cur;
            synchronized (lock) { cur = entries.get(id); }
            JSONObject item = cur != null ? copyForList(cur) : copyForList(e);
            if ("error".equals(item.optString("status", ""))) {
                JSONObject errRes = error(item.optString("error", "Não foi possível iniciar o download."));
                errRes.put("id", id);
                errRes.put("item", item);
                return errRes;
            }
            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("id", id);
            res.put("item", item);
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "add", t);
            return error("Não foi possível adicionar o download: " + t.getMessage());
        }
    }

    JSONObject addBatch(JSONArray items) {
        JSONObject out = new JSONObject();
        try {
            int added = 0;
            int already = 0;
            JSONArray failures = new JSONArray();
            JSONArray ids = new JSONArray();
            if (items != null) {
                for (int i = 0; i < items.length() && i < 200; i++) {
                    JSONObject req = items.optJSONObject(i);
                    if (req == null) continue;
                    JSONObject res = add(req);
                    if (res.optBoolean("ok", false)) {
                        if (res.optBoolean("already", false)) already++; else added++;
                        String id = res.optString("id", "");
                        if (!id.isEmpty()) ids.put(id);
                    } else {
                        JSONObject f = new JSONObject();
                        f.put("title", trim(req.optString("title", "Episódio"), 80));
                        f.put("subtitle", trim(req.optString("subtitle", ""), 80));
                        f.put("error", res.optString("error", "Falha ao adicionar."));
                        failures.put(f);
                    }
                }
            }
            out.put("ok", true);
            out.put("added", added);
            out.put("already", already);
            out.put("failed", failures);
            out.put("ids", ids);
            out.put("freeBytes", root.getUsableSpace());
            return out;
        } catch (Throwable t) {
            return error("Não foi possível adicionar os downloads: " + t.getMessage());
        }
    }

    JSONObject resume(String id) {
        try {
            if (engine == null) return error("O motor de torrent está desativado nesta execução.");
            JSONObject e;
            synchronized (lock) { e = entries.get(id); }
            if (e == null) return error("Download não encontrado.");
            String st;
            synchronized (lock) { st = e.optString("status", ""); }
            if ("completed".equals(st)) {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("item", copyForList(e));
                return res;
            }
            if ("waiting".equals(st) || "queued".equals(st) || "downloading".equals(st)) {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("item", copyForList(e));
                return res;
            }
            if ("error".equals(st) || "paused".equals(st)) {
                // recomeça limpo no motor, mantendo os pedaços já baixados na pasta
                engine.offlineCancel(id, null);
                lastEngineSeen.remove(id);
            }
            synchronized (lock) {
                JSONObject cur = entries.get(id);
                if (cur == null) return error("Download não encontrado.");
                cur.put("status", "waiting");
                cur.put("error", JSONObject.NULL);
                cur.put("userPaused", false);
                cur.put("queueOrder", ++queueSeq);
                persistLocked();
            }
            reconcile();
            OfflineDownloadService.sync(appCtx);
            JSONObject res = new JSONObject();
            res.put("ok", true);
            synchronized (lock) { e = entries.get(id); }
            if (e != null) res.put("item", copyForList(e));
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
            String st;
            synchronized (lock) { st = e.optString("status", ""); }
            if ("completed".equals(st) || "paused".equals(st) || "error".equals(st)) {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                return res;
            }
            JSONObject es = engine != null ? engine.offlineStatus(id) : null;
            synchronized (lock) {
                JSONObject cur = entries.get(id);
                if (cur == null) return error("Download não encontrado.");
                captureEngineProgress(cur, es);
                cur.put("status", "paused");
                cur.put("userPaused", true);
                cur.put("error", JSONObject.NULL);
                persistLocked();
            }
            lastEngineSeen.remove(id);
            if (engine != null) engine.offlineCancel(id, null);
            reconcile();
            OfflineDownloadService.sync(appCtx);
            JSONObject res = new JSONObject();
            res.put("ok", true);
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "pause", t);
            return error("Não foi possível pausar o download: " + t.getMessage());
        }
    }

    /** Pausa todos os downloads ativos (ação da notificação). */
    JSONObject pauseAll() {
        int count = 0;
        try {
            List<String> ids = new ArrayList<>();
            synchronized (lock) {
                for (JSONObject e : entries.values()) {
                    String st = e.optString("status", "");
                    if ("waiting".equals(st) || "queued".equals(st) || "downloading".equals(st)) {
                        ids.add(e.optString("id", ""));
                    }
                }
            }
            for (String id : ids) {
                JSONObject res = pause(id);
                if (res.optBoolean("ok", false)) count++;
            }
            return settingsJson();
        } catch (Throwable t) {
            return error("Não foi possível pausar os downloads: " + t.getMessage());
        }
    }

    JSONObject remove(final String id) {
        try {
            JSONObject e;
            synchronized (lock) {
                e = entries.remove(id);
                if (e != null) persistLocked();
            }
            lastEngineSeen.remove(id);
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
            reconcile();
            OfflineDownloadService.sync(appCtx);
            JSONObject res = new JSONObject();
            res.put("ok", true);
            return res;
        } catch (Throwable t) {
            Log.w(TAG, "remove", t);
            return error("Não foi possível excluir: " + t.getMessage());
        }
    }

    /** Existe algum download ativo ou aguardando na fila (o serviço deve continuar ligado)? */
    boolean hasActiveWork() {
        synchronized (lock) {
            for (JSONObject e : entries.values()) {
                String st = e.optString("status", "");
                if ("waiting".equals(st) || "queued".equals(st) || "downloading".equals(st)) return true;
            }
        }
        return false;
    }

    // ------------------------------------------------------------------
    // Consulta (lista, notificações, servidor local, player)
    // ------------------------------------------------------------------

    private JSONObject copyForList(JSONObject e) throws Exception {
        JSONObject raw = new JSONObject();
        synchronized (lock) {
            Iterator<String> it = e.keys();
            while (it.hasNext()) {
                String k = it.next();
                raw.put(k, e.opt(k));
            }
        }
        return buildListEntry(raw);
    }

    private JSONObject buildListEntry(JSONObject o) throws Exception {
        String id = o.optString("id", "");
        String status = o.optString("status", "waiting");
        String err = o.isNull("error") ? "" : o.optString("error", "");
        double progress = o.optDouble("progress", 0.0);
        if (Double.isNaN(progress)) progress = 0.0;
        long downloaded = o.optLong("downloaded", 0);
        long size = o.optLong("size", 0);
        long speed = 0;
        int peers = 0;
        boolean engineAvailable = engine != null;
        boolean selected = o.optInt("selectedIdx", -1) >= 0;
        String block = constraintBlock();

        if ("waiting".equals(status) || "queued".equals(status) || "downloading".equals(status)) {
            if (engineAvailable && block != null) {
                status = "wifi".equals(block) ? "waiting_wifi" : "waiting_charging";
                speed = 0;
                peers = 0;
            } else if (engine == null) {
                status = "paused"; // modo sem motor: mostra o que já foi baixado
            } else {
                JSONObject st = engine.offlineStatus(id);
                if (st != null) {
                    lastEngineSeen.put(id, System.currentTimeMillis());
                    String engState = st.optString("state", "");
                    if ("error".equals(engState)) {
                        status = "error";
                        err = st.isNull("error") ? "Falha no download." : st.optString("error", "Falha no download.");
                    } else if ("paused".equals(engState)) {
                        status = "paused";
                    } else if ("downloading".equals(engState) || "finishing".equals(engState)) {
                        status = "downloading";
                    } else if ("queued".equals(engState)) {
                        status = "queued";
                    }
                    speed = st.optLong("downloadSpeed", 0);
                    peers = st.optInt("numPeers", 0);
                    if (st.has("downloaded")) downloaded = st.optLong("downloaded", downloaded);
                    if (st.has("size") && st.optLong("size", 0) > 0) size = st.optLong("size", size);
                } else {
                    // job recém-finalizado (some do motor antes do callback): mantém o estado salvo
                    Long seen = lastEngineSeen.get(id);
                    boolean grace = seen != null && System.currentTimeMillis() - seen < ENGINE_GRACE_MS
                            && ("queued".equals(status) || "downloading".equals(status));
                    if (!grace) status = "waiting";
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
        o.put("engineAvailable", engineAvailable);
        o.put("selected", selected);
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
                    if (ra == 4) {
                        return Long.compare(b.optLong("completedAt", 0), a.optLong("completedAt", 0));
                    }
                    int c = Long.compare(a.optLong("queueOrder", 0), b.optLong("queueOrder", 0));
                    if (c != 0) return c;
                    return Long.compare(b.optLong("createdAt", 0), a.optLong("createdAt", 0));
                }
            });
            JSONArray items = new JSONArray();
            int completed = 0, running = 0, waiting = 0, paused = 0, errors = 0;
            long knownPending = 0;
            for (JSONObject o : built) {
                items.put(o);
                String st = o.optString("status", "");
                if ("completed".equals(st)) completed++;
                else if ("downloading".equals(st) || "queued".equals(st) || "finishing".equals(st)) {
                    running++;
                    knownPending += Math.max(0, o.optLong("size", 0) - o.optLong("downloaded", 0));
                } else if ("waiting".equals(st) || "waiting_wifi".equals(st) || "waiting_charging".equals(st)) {
                    waiting++;
                    knownPending += o.optLong("size", 0);
                } else if ("paused".equals(st)) {
                    paused++;
                    knownPending += Math.max(0, o.optLong("size", 0) - o.optLong("downloaded", 0));
                } else if ("error".equals(st)) errors++;
            }
            out.put("items", items);
            out.put("freeBytes", root.getUsableSpace());
            out.put("engine", engine != null);
            out.put("knownPendingBytes", knownPending);
            JSONObject counts = new JSONObject();
            counts.put("completed", completed);
            counts.put("running", running);
            counts.put("waiting", waiting);
            counts.put("paused", paused);
            counts.put("error", errors);
            counts.put("total", built.size());
            out.put("counts", counts);
            out.put("settings", settingsJson());
            JSONObject constraints = new JSONObject();
            String block = constraintBlock();
            constraints.put("blocked", block == null ? "" : block);
            constraints.put("network", engine != null ? engine.networkType() : "unknown");
            constraints.put("charging", isCharging());
            out.put("constraints", constraints);
        } catch (Throwable t) {
            Log.w(TAG, "listJson", t);
        }
        return out;
    }

    /** Resumo para a notificação do serviço de downloads em primeiro plano. */
    JSONObject notificationInfo() {
        JSONObject info = new JSONObject();
        try {
            JSONObject data = listJson();
            JSONArray items = data.optJSONArray("items");
            int running = 0, waiting = 0, paused = 0, completed = 0;
            double sumProgress = 0;
            long totalSpeed = 0;
            String firstRunning = "";
            String firstWaiting = "";
            String firstRunningSub = "";
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null) continue;
                    String st = it.optString("status", "");
                    if ("downloading".equals(st) || "finishing".equals(st)) {
                        running++;
                        sumProgress += Math.max(0, Math.min(1, it.optDouble("progress", 0)));
                        totalSpeed += it.optLong("downloadSpeed", 0);
                        if (firstRunning.isEmpty()) {
                            firstRunning = it.optString("title", "Vídeo");
                            firstRunningSub = it.optString("subtitle", "");
                        }
                    } else if ("queued".equals(st)) {
                        running++;
                        if (firstRunning.isEmpty()) {
                            firstRunning = it.optString("title", "Vídeo");
                            firstRunningSub = "buscando metadados…";
                        }
                    } else if ("waiting".equals(st) || "waiting_wifi".equals(st) || "waiting_charging".equals(st)) {
                        waiting++;
                        if (firstWaiting.isEmpty()) firstWaiting = it.optString("title", "Vídeo");
                    } else if ("paused".equals(st)) paused++;
                    else if ("completed".equals(st)) completed++;
                }
            }
            String block = constraintBlock();
            info.put("running", running);
            info.put("waiting", waiting);
            info.put("paused", paused);
            info.put("completed", completed);
            info.put("percent", running > 0 ? Math.round(sumProgress / running * 100.0) : 0);
            info.put("speed", totalSpeed);
            info.put("title", firstRunning);
            info.put("subtitle", firstRunningSub);
            info.put("waitingTitle", firstWaiting);
            info.put("blocked", block == null ? "" : block);
            info.put("active", running + waiting > 0);
        } catch (Throwable t) {
            Log.w(TAG, "notificationInfo", t);
        }
        return info;
    }

    private static int statusRank(String status) {
        if ("downloading".equals(status) || "queued".equals(status) || "finishing".equals(status)) return 0;
        if ("waiting".equals(status) || "waiting_wifi".equals(status) || "waiting_charging".equals(status)) return 1;
        if ("paused".equals(status)) return 2;
        if ("error".equals(status)) return 3;
        return 4; // completed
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

    /** Dados para a página local do player offline (player.html legado). */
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

    /**
     * Dados para o player nativo (ExoPlayer): arquivo local, título, progresso e
     * legendas baixadas (caminho + MIME). Devolve null se o item não estiver pronto.
     */
    JSONObject nativePlayItem(String id) {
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
                o.put("file", vf.getAbsolutePath());
                o.put("posSec", e.optDouble("posSec", 0.0));
                o.put("durSec", e.optDouble("durSec", 0.0));
                o.put("finished", e.optBoolean("finished", false));
                JSONArray subs = new JSONArray();
                JSONArray raw = e.optJSONArray("subs");
                if (raw != null) {
                    for (int i = 0; i < raw.length(); i++) {
                        JSONObject s = raw.optJSONObject(i);
                        if (s == null) continue;
                        String file = s.optString("file", "");
                        if (file.isEmpty()) continue;
                        File sf = new File(entryDir(id), file);
                        if (!sf.isFile()) continue;
                        boolean vtt = file.toLowerCase(Locale.US).endsWith(".vtt");
                        JSONObject t = new JSONObject();
                        t.put("label", s.optString("label", "Legenda"));
                        t.put("lang", s.optString("lang", "und"));
                        t.put("path", sf.getAbsolutePath());
                        t.put("mime", vtt ? "text/vtt" : "application/x-subrip");
                        subs.put(t);
                    }
                }
                o.put("subs", subs);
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
            conn.setRequestProperty("User-Agent", "EmmanFlixAndroid/" + UpdateManager.VERSION_NAME);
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
                if (!"paused".equals(e.optString("status", ""))) {
                    e.put("status", info.optBoolean("paused", false) ? "paused" : "downloading");
                }
                e.put("error", JSONObject.NULL);
                lastEngineSeen.put(id, System.currentTimeMillis());
                persistLocked();
                Diag.log("offline", "metadados " + id + ": " + info.optString("fileName", "") + " ("
                        + TorrentEngine.fmtBytes(info.optLong("length", 0)) + ", " + (subs != null ? subs.length() : 0) + " legenda(s))");
            } catch (Throwable t) {
                Log.w(TAG, "onOfflineResolved", t);
            }
        }
        OfflineDownloadService.sync(appCtx);
    }

    @Override
    public void onOfflineCompleted(String id, JSONArray subs) {
        JSONObject missing = null;
        String title = "";
        long size = 0;
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null) {
                missing = new JSONObject();
            } else {
                try {
                    e.put("status", "completed");
                    e.put("error", JSONObject.NULL);
                    e.put("userPaused", false);
                    e.put("completedAt", System.currentTimeMillis());
                    e.put("subs", subs != null ? subs : new JSONArray());
                    size = e.optLong("size", 0);
                    title = e.optString("title", "");
                    e.put("downloaded", size);
                    e.put("progress", 1.0);
                    persistLocked();
                    lastEngineSeen.remove(id);
                    Diag.log("offline", "download concluído " + id + " (" + title + ", " + TorrentEngine.fmtBytes(size) + ")");
                } catch (Throwable t) {
                    Log.w(TAG, "onOfflineCompleted", t);
                }
            }
        }
        if (missing != null) {
            // usuário excluiu o download enquanto ele terminava
            if (engine != null) engine.offlineCancel(id, entryDir(id));
            else io.execute(() -> deleteRecursive(entryDir(id)));
            return;
        }
        Notifications.showDownloadCompleted(appCtx, id, title, size);
        OfflineDownloadService.sync(appCtx);
    }

    @Override
    public void onOfflineError(String id, String message) {
        markError(id, message);
        OfflineDownloadService.sync(appCtx);
    }

    private void markError(String id, String message) {
        synchronized (lock) {
            JSONObject e = entries.get(id);
            if (e == null) return;
            try {
                String cur = e.optString("status", "");
                if ("completed".equals(cur)) return;
                e.put("status", "error");
                e.put("userPaused", false);
                e.put("error", message == null || message.isEmpty() ? "Falha no download." : message);
                lastEngineSeen.remove(id);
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
