package com.emmanflix.app;

import android.content.Context;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Servidor HTTP local (somente 127.0.0.1) que entrega ao player o arquivo do
 * torrent com suporte a Range, as legendas convertidas para WebVTT e os vídeos
 * baixados para assistir offline (pasta offline/), além da página local do
 * player offline. O tráfego de vídeo fica todo dentro do aparelho; nada sobe
 * para o servidor do EmmanFlix.
 */
final class LocalStreamServer {
    private static final String TAG = "EmmanFlixStream";
    private static final Pattern PATH = Pattern.compile("^/torrent/([a-f0-9]{40})/(stream|subs)/(\\d+)(?:\\.vtt)?$");
    private static final Pattern OFFLINE_STREAM = Pattern.compile("^/offline/([a-z0-9-]{1,40})/stream$");
    private static final Pattern OFFLINE_SUBS = Pattern.compile("^/offline/([a-z0-9-]{1,40})/subs/(\\d+)\\.vtt$");
    private static final int READY_TIMEOUT_MS = 20000;
    private static final int PIECE_TIMEOUT_MS = 45000;

    private static final String CORS_HEADERS =
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Headers: Range, Content-Type\r\n" +
            "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n";

    private final TorrentEngine engine; // pode ser null (modo sem motor nativo)
    private final OfflineManager offline;
    private final byte[] playerHtml;
    private final ServerSocket serverSocket;
    private final ExecutorService pool;
    private final Thread acceptThread;
    private volatile boolean running = true;

    LocalStreamServer(Context context, TorrentEngine engine, OfflineManager offline) throws IOException {
        this.engine = engine;
        this.offline = offline;
        this.playerHtml = loadAsset(context, "offline-player.html");
        this.serverSocket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        this.pool = Executors.newCachedThreadPool(new ThreadFactory() {
            private final AtomicInteger seq = new AtomicInteger(1);

            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "emman-stream-" + seq.getAndIncrement());
                t.setDaemon(true);
                return t;
            }
        });
        this.acceptThread = new Thread(this::acceptLoop, "emman-stream-accept");
        this.acceptThread.setDaemon(true);
    }

    private static byte[] loadAsset(Context context, String name) {
        try (InputStream in = context.getApplicationContext().getAssets().open(name)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            return buf.toByteArray();
        } catch (Throwable t) {
            Log.w(TAG, "asset ausente: " + name, t);
            return null;
        }
    }

    void start() {
        acceptThread.start();
    }

    int port() {
        return serverSocket.getLocalPort();
    }

    String baseUrl() {
        return "http://127.0.0.1:" + port();
    }

    String baseUrl(String infoHash) {
        return "http://127.0.0.1:" + port() + "/torrent/" + infoHash;
    }

    void stop() {
        running = false;
        try { serverSocket.close(); } catch (IOException ignore) { }
        pool.shutdownNow();
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket socket = serverSocket.accept();
                pool.execute(() -> handleConnection(socket));
            } catch (IOException e) {
                if (running) Log.w(TAG, "accept", e);
            } catch (Throwable t) {
                Log.w(TAG, "accept loop", t);
            }
        }
    }

    private void handleConnection(Socket socket) {
        try {
            socket.setSoTimeout(15000);
            socket.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            String requestLine = readLine(in, 4096);
            if (requestLine == null) return;
            String range = null;
            int headerCount = 0;
            while (headerCount++ < 80) {
                String line = readLine(in, 8192);
                if (line == null || line.isEmpty()) break;
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String k = line.substring(0, colon).trim().toLowerCase(Locale.US);
                    if ("range".equals(k)) range = line.substring(colon + 1).trim();
                }
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendSimple(out, 400, "Bad Request", "bad request", "text/plain; charset=utf-8");
                return;
            }
            String method = parts[0].toUpperCase(Locale.US);
            String target = parts[1];
            int q = target.indexOf('?');
            if (q >= 0) target = target.substring(0, q);
            boolean isHead = "HEAD".equals(method);
            if (!"OPTIONS".equals(method)) {
                Diag.log("stream", method + " " + target + (range != null ? " [" + range + "]" : ""));
            }

            if ("OPTIONS".equals(method)) {
                String headers = "HTTP/1.1 204 No Content\r\n" +
                        "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n" +
                        CORS_HEADERS +
                        "Access-Control-Max-Age: 600\r\n" +
                        "Content-Length: 0\r\n" +
                        "Connection: close\r\n\r\n";
                out.write(headers.getBytes(StandardCharsets.US_ASCII));
                out.flush();
                return;
            }
            if (!"GET".equals(method) && !isHead) {
                sendSimple(out, 405, "Method Not Allowed", "method not allowed", "text/plain; charset=utf-8");
                return;
            }
            if ("/health".equals(target)) {
                sendSimple(out, 200, "OK", "ok", "text/plain; charset=utf-8");
                return;
            }
            if ("/offline/player.html".equals(target)) {
                servePlayerHtml(out, isHead);
                return;
            }
            Matcher om = OFFLINE_STREAM.matcher(target);
            if (om.matches()) {
                handleOfflineStream(out, om.group(1), range, isHead);
                return;
            }
            Matcher os = OFFLINE_SUBS.matcher(target);
            if (os.matches()) {
                int subIdx;
                try { subIdx = Integer.parseInt(os.group(2)); } catch (NumberFormatException e) { subIdx = -1; }
                handleOfflineSubs(out, os.group(1), subIdx, isHead);
                return;
            }
            Matcher m = PATH.matcher(target);
            if (!m.matches()) {
                sendSimple(out, 404, "Not Found", "not found", "text/plain; charset=utf-8");
                return;
            }
            if (engine == null) {
                sendSimple(out, 503, "Service Unavailable", "motor nativo desativado", "text/plain; charset=utf-8");
                return;
            }
            String hash = m.group(1);
            String kind = m.group(2);
            int idx;
            try {
                idx = Integer.parseInt(m.group(3));
            } catch (NumberFormatException e) {
                idx = -1;
            }
            TorrentJob job = engine.getJob(hash);
            if (job == null) {
                sendSimple(out, 404, "Not Found", "torrent not found", "text/plain; charset=utf-8");
                return;
            }
            if ("subs".equals(kind)) handleSubs(out, job, idx, isHead);
            else handleStream(out, job, idx, range, isHead);
        } catch (Throwable t) {
            // cliente fechou a conexão ou timeout: normal durante o streaming
            Log.d(TAG, "conexão encerrada: " + t.getMessage());
            Diag.log("stream", "conexão encerrada: " + t.getClass().getSimpleName()
                    + (t.getMessage() != null ? " (" + t.getMessage() + ")" : ""));
        } finally {
            try { socket.close(); } catch (IOException ignore) { }
        }
    }

    private void handleStream(OutputStream out, TorrentJob job, int fileIdx, String rangeHeader, boolean isHead)
            throws IOException {
        if (!engine.awaitReady(job, READY_TIMEOUT_MS)) {
            sendSimple(out, 503, "Service Unavailable", "torrent not ready", "text/plain; charset=utf-8");
            return;
        }
        if (fileIdx != job.selectedIdx) {
            sendSimple(out, 404, "Not Found", "file not selected", "text/plain; charset=utf-8");
            return;
        }
        long len = job.selectedLength;
        ByteRange br = parseRange(rangeHeader, len);
        if (br == null) {
            sendRangeNotSatisfiable(out, len);
            return;
        }
        long start = br.start;
        long end = br.end;
        boolean hasRange = br.hasRange;
        long contentLength = end - start + 1;
        engine.clearStreamError(job);
        StringBuilder h = new StringBuilder();
        h.append(hasRange ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        h.append("Content-Type: ").append(mimeOf(job.selectedExt)).append("\r\n");
        h.append("Accept-Ranges: bytes\r\n");
        h.append("Content-Length: ").append(contentLength).append("\r\n");
        if (hasRange) {
            h.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(len).append("\r\n");
        }
        h.append(CORS_HEADERS);
        h.append("Cache-Control: no-store\r\n");
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes(StandardCharsets.US_ASCII));
        out.flush();
        if (isHead) return;
        Diag.log("stream", "resposta " + (hasRange ? "206" : "200") + " " + start + "-" + end + "/" + len
                + " tipo=" + mimeOf(job.selectedExt));

        int pieceLen = Math.max(1, job.pieceLength);
        long fileBase = job.selectedOffset;
        long pos = start;
        long sent = 0;
        boolean firstSlice = true;
        while (pos <= end) {
            if (job.removed) {
                Diag.log("stream", "torrent removido; envio interrompido em " + sent + " bytes");
                break;
            }
            int piece = (int) ((fileBase + pos) / pieceLen);
            byte[] slice = engine.readPiece(job, fileIdx, piece, PIECE_TIMEOUT_MS);
            if (slice == null) {
                engine.markStreamError(job,
                        "Os peers não enviaram dados suficientes a tempo. O torrent pode estar sem seeds.");
                Diag.log("stream", "peça " + piece + " indisponível (timeout/erro) após " + sent + " bytes");
                break;
            }
            long sliceStart = job.sliceStart(fileIdx, piece);
            long offL = pos - sliceStart;
            if (offL < 0 || offL >= slice.length) {
                engine.markStreamError(job, "Falha ao ler os dados do torrent.");
                Diag.log("stream", "fatia inválida da peça " + piece + " (offset " + offL + ", tamanho " + slice.length + ")");
                break;
            }
            int off = (int) offL;
            int n = (int) Math.min((long) (slice.length - off), end - pos + 1);
            if (n <= 0) break;
            if (firstSlice) {
                Diag.log("stream", "1ª leitura do torrent ok (" + n + " bytes; peça " + piece + ", tamanho " + slice.length + ")");
                firstSlice = false;
            }
            out.write(slice, off, n);
            out.flush();
            sent += n;
            pos += n;
        }
        Diag.log("stream", "envio encerrado; " + sent + " bytes entregues");
    }

    // ------------------------------------------------------------------
    // Conteúdo offline (baixado para assistir sem internet)
    // ------------------------------------------------------------------

    private static final class ByteRange {
        final long start;
        final long end;
        final boolean hasRange;

        ByteRange(long start, long end, boolean hasRange) {
            this.start = start;
            this.end = end;
            this.hasRange = hasRange;
        }
    }

    /** Interpreta o cabeçalho Range. Devolve null se inválido/insatisfazível. */
    private static ByteRange parseRange(String rangeHeader, long len) {
        if (len <= 0) return null;
        long start = 0;
        long end = len - 1;
        boolean hasRange = false;
        if (rangeHeader != null && rangeHeader.toLowerCase(Locale.US).startsWith("bytes=")) {
            String spec = rangeHeader.substring(6).trim();
            int comma = spec.indexOf(',');
            if (comma >= 0) spec = spec.substring(0, comma).trim();
            int dash = spec.indexOf('-');
            if (dash < 0) return null;
            String a = spec.substring(0, dash).trim();
            String b = spec.substring(dash + 1).trim();
            try {
                if (a.isEmpty()) {
                    if (b.isEmpty()) return null;
                    long n = Long.parseLong(b);
                    if (n <= 0) return null;
                    start = Math.max(0, len - n);
                    end = len - 1;
                    hasRange = true;
                } else {
                    start = Long.parseLong(a);
                    end = b.isEmpty() ? len - 1 : Long.parseLong(b);
                    if (end >= len) end = len - 1;
                    hasRange = true;
                }
            } catch (NumberFormatException e) {
                return null;
            }
        }
        if (start < 0 || start >= len || start > end) return null;
        return new ByteRange(start, end, hasRange);
    }

    private static void sendRangeNotSatisfiable(OutputStream out, long len) throws IOException {
        String headers = "HTTP/1.1 416 Range Not Satisfiable\r\n" +
                "Content-Range: bytes */" + Math.max(0, len) + "\r\n" +
                "Content-Length: 0\r\n" +
                CORS_HEADERS +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private void servePlayerHtml(OutputStream out, boolean isHead) throws IOException {
        if (playerHtml == null) {
            sendSimple(out, 404, "Not Found", "player not found", "text/plain; charset=utf-8");
            return;
        }
        String headers = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: text/html; charset=utf-8\r\n" +
                "Content-Length: " + playerHtml.length + "\r\n" +
                CORS_HEADERS +
                "Cache-Control: no-store\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (!isHead) out.write(playerHtml);
        out.flush();
    }

    private void handleOfflineStream(OutputStream out, String id, String rangeHeader, boolean isHead) throws IOException {
        File file = offline != null ? offline.videoFile(id) : null;
        if (file == null) {
            sendSimple(out, 404, "Not Found", "download not found", "text/plain; charset=utf-8");
            return;
        }
        long len = file.length();
        ByteRange br = parseRange(rangeHeader, len);
        if (br == null) {
            sendRangeNotSatisfiable(out, len);
            return;
        }
        long start = br.start;
        long end = br.end;
        long contentLength = end - start + 1;
        String mime = mimeOf(offline.videoExt(id));
        StringBuilder h = new StringBuilder();
        h.append(br.hasRange ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        h.append("Content-Type: ").append(mime).append("\r\n");
        h.append("Accept-Ranges: bytes\r\n");
        h.append("Content-Length: ").append(contentLength).append("\r\n");
        if (br.hasRange) {
            h.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(len).append("\r\n");
        }
        h.append(CORS_HEADERS);
        h.append("Cache-Control: no-store\r\n");
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes(StandardCharsets.US_ASCII));
        out.flush();
        if (isHead) return;

        RandomAccessFile raf = null;
        long sent = 0;
        try {
            raf = new RandomAccessFile(file, "r");
            raf.seek(start);
            byte[] buf = new byte[64 * 1024];
            long left = contentLength;
            while (left > 0) {
                int n = raf.read(buf, 0, (int) Math.min(buf.length, left));
                if (n <= 0) break;
                out.write(buf, 0, n);
                sent += n;
                left -= n;
            }
            out.flush();
        } catch (IOException e) {
            // player fechou/pulou a posição: normal
            Log.d(TAG, "offline stream encerrado: " + e.getMessage());
        } finally {
            if (raf != null) {
                try { raf.close(); } catch (IOException ignore) { }
            }
        }
        if (start == 0 || contentLength >= 1024 * 1024) {
            Diag.log("offline", "vídeo entregue " + id + ": " + sent + " de " + contentLength
                    + " bytes (" + start + "-" + end + ")");
        }
    }

    private void handleOfflineSubs(OutputStream out, String id, int subIdx, boolean isHead) throws IOException {
        OfflineManager.SubFile sub = offline != null ? offline.subtitleFile(id, subIdx) : null;
        if (sub == null) {
            sendSimple(out, 404, "Not Found", "subtitle not found", "text/plain; charset=utf-8");
            return;
        }
        byte[] raw = null;
        try (FileInputStream in = new FileInputStream(sub.file)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) {
                buf.write(b, 0, n);
                if (buf.size() > 8 * 1024 * 1024) { buf = null; break; }
            }
            if (buf != null) raw = buf.toByteArray();
        } catch (Throwable t) {
            raw = null;
        }
        if (raw == null) {
            sendSimple(out, 404, "Not Found", "subtitle not found", "text/plain; charset=utf-8");
            return;
        }
        byte[] body = sub.isVtt ? raw : srtToVtt(raw);
        String headers = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: text/vtt; charset=utf-8\r\n" +
                "Content-Length: " + body.length + "\r\n" +
                CORS_HEADERS +
                "Cache-Control: no-store\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (!isHead) out.write(body);
        out.flush();
    }

    private void handleSubs(OutputStream out, TorrentJob job, int fileIdx, boolean isHead) throws IOException {
        if (!engine.awaitReady(job, READY_TIMEOUT_MS)) {
            sendSimple(out, 503, "Service Unavailable", "torrent not ready", "text/plain; charset=utf-8");
            return;
        }
        if (fileIdx < 0 || fileIdx >= job.fileLengths.length) {
            sendSimple(out, 404, "Not Found", "subtitle not found", "text/plain; charset=utf-8");
            return;
        }
        String ext = job.fileExts[fileIdx];
        if (!"srt".equals(ext) && !"vtt".equals(ext)) {
            sendSimple(out, 415, "Unsupported Media Type", "unsupported subtitle", "text/plain; charset=utf-8");
            return;
        }
        byte[] raw = engine.readFileBytes(job, fileIdx, PIECE_TIMEOUT_MS);
        if (raw == null) {
            sendSimple(out, 504, "Gateway Timeout", "subtitle not available", "text/plain; charset=utf-8");
            return;
        }
        byte[] body = "vtt".equals(ext) ? raw : srtToVtt(raw);
        String headers = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: text/vtt; charset=utf-8\r\n" +
                "Content-Length: " + body.length + "\r\n" +
                CORS_HEADERS +
                "Cache-Control: no-store\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (!isHead) out.write(body);
        out.flush();
    }

    private static void sendSimple(OutputStream out, int code, String reason, String body, String contentType)
            throws IOException {
        byte[] bytes = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
        String headers = "HTTP/1.1 " + code + " " + reason + "\r\n" +
                "Content-Type: " + contentType + "\r\n" +
                "Content-Length: " + bytes.length + "\r\n" +
                CORS_HEADERS +
                "Cache-Control: no-store\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (bytes.length > 0) out.write(bytes);
        out.flush();
    }

    private static String readLine(InputStream in, int max) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int c;
        boolean any = false;
        while ((c = in.read()) != -1) {
            any = true;
            if (c == '\n') break;
            if (c != '\r') {
                if (buf.size() < max) buf.write(c);
            }
        }
        if (!any && buf.size() == 0) return null;
        return new String(buf.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String mimeOf(String ext) {
        if (ext == null) return "application/octet-stream";
        switch (ext.toLowerCase(Locale.US)) {
            case "mp4":
            case "m4v":
                return "video/mp4";
            case "webm":
                return "video/webm";
            case "mov":
                return "video/quicktime";
            case "ogv":
                return "video/ogg";
            case "mkv":
                return "video/x-matroska";
            case "avi":
                return "video/x-msvideo";
            case "ts":
            case "m2ts":
                return "video/mp2t";
            case "wmv":
                return "video/x-ms-wmv";
            case "flv":
                return "video/x-flv";
            case "mpg":
            case "mpeg":
                return "video/mpeg";
            case "3gp":
                return "video/3gpp";
            default:
                return "application/octet-stream";
        }
    }

    private static byte[] srtToVtt(byte[] raw) {
        String text = new String(raw, StandardCharsets.UTF_8);
        if (!text.isEmpty() && text.charAt(0) == '\uFEFF') text = text.substring(1);
        if (text.trim().startsWith("WEBVTT")) {
            return text.getBytes(StandardCharsets.UTF_8);
        }
        text = text.replace("\r\n", "\n").replace('\r', '\n');
        text = text.replaceAll("(\\d{2}:\\d{2}:\\d{2}),(\\d{3})", "$1.$2");
        String vtt = "WEBVTT\n\n" + text;
        return vtt.getBytes(StandardCharsets.UTF_8);
    }
}
