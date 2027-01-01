package com.emmanflix.app;

import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Ponte JavaScript &lt;-&gt; motor torrent nativo, exposta à página do EmmanFlix
 * como {@code window.EmmanNative}. Quando ela existe, o player web passa a
 * pedir o torrent ao celular em vez do servidor.
 */
public final class NativeBridge {
    static final String VERSION = "native-torrent-1";

    private final TorrentEngine engine;
    private final LocalStreamServer server;

    NativeBridge(TorrentEngine engine, LocalStreamServer server) {
        this.engine = engine;
        this.server = server;
    }

    @JavascriptInterface
    public String version() {
        return engine.isAvailable() ? VERSION : "";
    }

    @JavascriptInterface
    public String config() {
        try {
            JSONObject o = new JSONObject();
            o.put("version", VERSION);
            o.put("network", engine.networkType());
            o.put("port", server.port());
            o.put("uploadLimitKbps", 64);
            o.put("lookaheadWifiMb", 96);
            o.put("lookaheadMobileMb", 48);
            return o.toString();
        } catch (Throwable t) {
            return "{}";
        }
    }

    @JavascriptInterface
    public String addTorrent(String bodyJson) {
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
        try {
            engine.remove(infoHash);
        } catch (Throwable ignore) { /* ignora */ }
    }

    @JavascriptInterface
    public String streamBase(String infoHash) {
        String h = infoHash == null ? "" : infoHash.trim().toLowerCase(Locale.US);
        if (!h.matches("[a-f0-9]{40}")) return "";
        return server.baseUrl(h);
    }

    private static String safeMessage(Throwable t) {
        String m = t.getMessage();
        return m == null || m.isEmpty() ? t.getClass().getSimpleName() : m;
    }
}
