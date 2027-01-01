package com.emmanflix.app;

import android.content.Context;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Ponte JavaScript &lt;-&gt; motor torrent nativo, exposta à página do EmmanFlix
 * como {@code window.EmmanNative}. Quando ela existe, o player web passa a
 * pedir o torrent ao celular em vez do servidor. Também expõe os downloads
 * para assistir offline (aba "Baixados" do app), a fila "Preparar viagem",
 * o player nativo (ExoPlayer) e a atualização dentro do app.
 */
public final class NativeBridge {
    static final String VERSION = "native-torrent-1";
    static final String PLAYER_VERSION = "native-player-1";

    private final Context appCtx;
    private final TorrentEngine engine; // null no modo sem motor nativo
    private final OfflineManager offline;
    private final LocalStreamServer server;

    NativeBridge(Context context, TorrentEngine engine, OfflineManager offline, LocalStreamServer server) {
        this.appCtx = context.getApplicationContext();
        this.engine = engine;
        this.offline = offline;
        this.server = server;
    }

    @JavascriptInterface
    public String version() {
        if (engine == null) return "";
        return engine.isAvailable() ? VERSION : "";
    }

    @JavascriptInterface
    public String config() {
        try {
            JSONObject o = new JSONObject();
            o.put("version", VERSION);
            o.put("appVersion", UpdateManager.VERSION_NAME);
            o.put("network", engine != null ? engine.networkType() : "unknown");
            o.put("port", server.port());
            o.put("uploadLimitKbps", 64);
            o.put("lookaheadWifiMb", 96);
            o.put("lookaheadMobileMb", 48);
            o.put("offline", offline != null && engine != null);
            o.put("nativePlayer", true);
            o.put("autoUpdate", true);
            return o.toString();
        } catch (Throwable t) {
            return "{}";
        }
    }

    @JavascriptInterface
    public String addTorrent(String bodyJson) {
        if (engine == null) {
            return "{\"ready\":false,\"error\":\"Motor torrent nativo desativado nesta execução.\",\"engine\":\"native\"}";
        }
        try {
            JSONObject body = new JSONObject(bodyJson == null || bodyJson.isEmpty() ? "{}" : bodyJson);
            Diag.log("bridge", "addTorrent " + body.optString("infoHash", "").substring(0, Math.min(8, body.optString("infoHash", "").length())));
            return engine.addTorrent(body).toString();
        } catch (Throwable t) {
            Diag.log("bridge", "addTorrent falhou: " + t);
            try {
                JSONObject err = new JSONObject();
                err.put("ready", false);
                err.put("error", "Não foi possível iniciar o torrent no celular: " + safeMessage(t));
                err.put("streamError", JSONObject.NULL);
                err.put("engine", "native");
                return err.toString();
            } catch (Throwable ignored) {
                return "{\"ready\":false,\"error\":\"Falha no motor torrent do celular\"}";
            }
        }
    }

    @JavascriptInterface
    public String torrentStatus(String infoHash) {
        if (engine == null) {
            return "{\"ready\":false,\"error\":\"Motor torrent nativo desativado nesta execução.\",\"engine\":\"native\"}";
        }
        try {
            String hash = infoHash == null ? "" : infoHash.trim().toLowerCase(Locale.US);
            TorrentJob job = engine.getJob(hash);
            if (job == null) return "{\"missing\":true}";
            return engine.statusJson(job);
        } catch (Throwable t) {
            try {
                JSONObject err = new JSONObject();
                err.put("ready", false);
                err.put("error", "Falha ao consultar o torrent: " + safeMessage(t));
                return err.toString();
            } catch (Throwable ignored) {
                return "{\"ready\":false,\"error\":\"Falha ao consultar o torrent\"}";
            }
        }
    }

    @JavascriptInterface
    public void removeTorrent(String infoHash) {
        if (engine == null) return;
        try {
            engine.remove(infoHash);
        } catch (Throwable ignore) { /* ignora */ }
    }

    @JavascriptInterface
    public String streamBase(String infoHash) {
        if (engine == null) return "";
        String h = infoHash == null ? "" : infoHash.trim().toLowerCase(Locale.US);
        if (!h.matches("[a-f0-9]{40}")) return "";
        return server.baseUrl(h);
    }

    // ------------------------------------------------------------------
    // Downloads para assistir offline + fila "Preparar viagem"
    // ------------------------------------------------------------------

    /** "offline-1" quando o app sabe baixar para assistir offline; "" caso contrário. */
    @JavascriptInterface
    public String offlineVersion() {
        return (offline != null && engine != null) ? OfflineManager.VERSION : "";
    }

    @JavascriptInterface
    public String offlineAdd(String bodyJson) {
        try {
            JSONObject body = new JSONObject(bodyJson == null || bodyJson.isEmpty() ? "{}" : bodyJson);
            String hash = body.optString("infoHash", "");
            Diag.log("bridge", "offlineAdd " + hash.substring(0, Math.min(8, hash.length()))
                    + " fileIdx=" + body.optInt("fileIdx", -1));
            if (offline == null) return offlineError("Downloads indisponíveis neste aparelho.");
            return offline.add(body).toString();
        } catch (Throwable t) {
            Diag.log("bridge", "offlineAdd falhou: " + t);
            return offlineError("Não foi possível baixar: " + safeMessage(t));
        }
    }

    /** Adiciona vários episódios de uma vez (botão "Baixar temporada" / "Preparar viagem"). */
    @JavascriptInterface
    public String offlineAddBatch(String itemsJson) {
        try {
            if (offline == null) return offlineError("Downloads indisponíveis neste aparelho.");
            JSONArray arr = new JSONArray(itemsJson == null || itemsJson.isEmpty() ? "[]" : itemsJson);
            return offline.addBatch(arr).toString();
        } catch (Throwable t) {
            Diag.log("bridge", "offlineAddBatch falhou: " + t);
            return offlineError("Não foi possível adicionar os downloads: " + safeMessage(t));
        }
    }

    @JavascriptInterface
    public String offlineSettings() {
        try {
            if (offline == null) return offlineError("Downloads indisponíveis neste aparelho.");
            return offline.settingsJson().toString();
        } catch (Throwable t) {
            return offlineError("Falha ao ler as configurações: " + safeMessage(t));
        }
    }

    @JavascriptInterface
    public String offlineConfigure(String patchJson) {
        try {
            if (offline == null) return offlineError("Downloads indisponíveis neste aparelho.");
            JSONObject patch = new JSONObject(patchJson == null || patchJson.isEmpty() ? "{}" : patchJson);
            return offline.updateSettings(patch).toString();
        } catch (Throwable t) {
            return offlineError("Falha ao salvar as configurações: " + safeMessage(t));
        }
    }

    @JavascriptInterface
    public String offlinePauseAll() {
        try {
            if (offline == null) return offlineError("Downloads indisponíveis neste aparelho.");
            return offline.pauseAll().toString();
        } catch (Throwable t) {
            return offlineError("Falha ao pausar os downloads: " + safeMessage(t));
        }
    }

    @JavascriptInterface
    public String offlineList() {
        try {
            if (offline == null) {
                JSONObject o = new JSONObject();
                o.put("items", new JSONArray());
                o.put("freeBytes", 0);
                o.put("engine", false);
                return o.toString();
            }
            return offline.listJson().toString();
        } catch (Throwable t) {
            return "{\"items\":[],\"freeBytes\":0,\"engine\":false}";
        }
    }

    @JavascriptInterface
    public String offlinePause(String id) {
        try {
            return offline != null ? offline.pause(sanitizeId(id)).toString() : offlineError("Downloads indisponíveis.");
        } catch (Throwable t) {
            return offlineError("Falha ao pausar: " + safeMessage(t));
        }
    }

    @JavascriptInterface
    public String offlineResume(String id) {
        try {
            return offline != null ? offline.resume(sanitizeId(id)).toString() : offlineError("Downloads indisponíveis.");
        } catch (Throwable t) {
            return offlineError("Falha ao retomar: " + safeMessage(t));
        }
    }

    @JavascriptInterface
    public String offlineRemove(String id) {
        try {
            return offline != null ? offline.remove(sanitizeId(id)).toString() : offlineError("Downloads indisponíveis.");
        } catch (Throwable t) {
            return offlineError("Falha ao excluir: " + safeMessage(t));
        }
    }

    // ------------------------------------------------------------------
    // Player nativo (ExoPlayer): MKV/HEVC, faixas de áudio, legendas, velocidade, PiP
    // ------------------------------------------------------------------

    /** "native-player-1" quando o app tem o player nativo; "" caso contrário. */
    @JavascriptInterface
    public String nativePlayerVersion() {
        try {
            Class.forName("com.google.android.exoplayer2.ExoPlayer");
            return PLAYER_VERSION;
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * Abre o player nativo para um stream. Recebe JSON:
     * { url, title, subtitle, pos (segundos), subs: [{label, lang, url, mime}] }.
     */
    @JavascriptInterface
    public String openNativeStream(String json) {
        try {
            JSONObject o = new JSONObject(json == null || json.isEmpty() ? "{}" : json);
            String url = o.optString("url", "");
            if (!(url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://"))) {
                return offlineError("Endereço de vídeo inválido para o player nativo.");
            }
            MainActivity activity = EngineHolder.activity();
            if (activity == null) return offlineError("Abra o app para usar o player nativo.");
            final String payload = o.toString();
            activity.runOnUiThread(() -> {
                try {
                    NativePlayerActivity.openStream(activity, payload);
                } catch (Throwable t) {
                    Diag.log("bridge", "openNativeStream falhou: " + t);
                }
            });
            JSONObject res = new JSONObject();
            res.put("ok", true);
            return res.toString();
        } catch (Throwable t) {
            Diag.log("bridge", "openNativeStream falhou: " + t);
            return offlineError("Não foi possível abrir o player nativo: " + safeMessage(t));
        }
    }

    // ------------------------------------------------------------------
    // Atualização dentro do app
    // ------------------------------------------------------------------

    @JavascriptInterface
    public String appVersion() {
        return UpdateManager.VERSION_NAME;
    }

    @JavascriptInterface
    public String updateStatus() {
        return UpdateManager.status(appCtx).toString();
    }

    /** Consulta o servidor (bloqueante; o WebView chama fora da thread de UI). */
    @JavascriptInterface
    public String checkUpdate() {
        return UpdateManager.check(appCtx).toString();
    }

    /** Inicia o download/instalação da atualização pendente. */
    @JavascriptInterface
    public String startUpdate() {
        return UpdateManager.startUpdateFromContext(appCtx).toString();
    }

    private static String sanitizeId(String id) {
        String v = id == null ? "" : id.trim().toLowerCase(Locale.US);
        return v.matches("[a-z0-9-]{1,40}") ? v : "";
    }

    private static String offlineError(String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", message);
            return o.toString();
        } catch (Throwable ignored) {
            return "{\"ok\":false,\"error\":\"Falha nos downloads\"}";
        }
    }

    private static String safeMessage(Throwable t) {
        String m = t.getMessage();
        return m == null || m.isEmpty() ? t.getClass().getSimpleName() : m;
    }
}
