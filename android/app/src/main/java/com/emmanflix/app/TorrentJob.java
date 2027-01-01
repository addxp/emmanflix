package com.emmanflix.app;

import org.libtorrent4j.TorrentHandle;

import java.io.File;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Estado de um torrent ativo no motor nativo (libtorrent4j): metadados, arquivo
 * escolhido, janela de download sequencial, barreira de flush do cache de disco
 * e cache das peças lidas para o servidor HTTP local.
 */
final class TorrentJob {
    static final long DEFAULT_CACHE_BYTES = 24L * 1024 * 1024;

    final String infoHash;
    final String magnet;
    final File dir;
    /** Leitores HTTP em andamento (o remove espera eles saírem antes de soltar o handle). */
    final AtomicInteger activeReaders = new AtomicInteger();
    /** Em aparelhos com pouca RAM o cache de peças é menor (definido pelo TorrentEngine). */
    volatile long cacheLimitBytes = DEFAULT_CACHE_BYTES;

    volatile String name;
    volatile int requestedIdx = -1;
    volatile TorrentHandle handle;
    volatile boolean ready;
    volatile int selectedIdx = -1;
    volatile String selectedName = "";
    volatile String selectedExt = "";
    volatile long selectedLength;
    volatile long selectedOffset;
    volatile int selectedFirstPiece;
    volatile int selectedLastPiece;
    volatile int pieceLength = 1;
    volatile int numPieces;
    volatile long totalSize;

    volatile String[] fileNames = new String[0];
    volatile long[] fileLengths = new long[0];
    volatile long[] fileOffsets = new long[0];
    volatile String[] fileExts = new String[0];
    volatile String[] fileAbsPaths = new String[0];

    volatile String error;
    volatile String streamError;
    volatile boolean removed;
    volatile int numPeers;
    volatile int downloadSpeed;
    volatile int uploadSpeed;
    long lastAccess = System.currentTimeMillis();

    // ----- download para assistir offline (persistente, não some ao fechar o player) -----
    volatile boolean offline;
    volatile String offlineId;
    /** Pasta da entrada em offline/<id> (metadados, pôster e legendas ficam aqui; o torrent em files/). */
    volatile File offlineBaseDir;
    volatile String offlineState = "queued";
    volatile boolean offlinePaused;
    volatile boolean offlineErrorReported;
    volatile boolean offlineResolvedReported;
    volatile boolean offlineFinalizing;
    volatile long offlineDone;
    volatile long offlineSpeed;
    volatile int offlinePeers;
    volatile int[] offlineSubIdx = new int[0];

    /** Serializa a resolução dos metadados (ticker x polling x servidor local). */
    final Object metaLock = new Object();

    // ----- janela de download sequencial (peças) -----
    final Object windowLock = new Object();
    int winStart = -1;
    int winEnd = -1;
    final Set<Integer> extraWanted = new HashSet<>();

    // ----- barreira de flush do cache de disco -----
    final Object flushLock = new Object();
    boolean flushInFlight;

    // ----- cache de peças lidas do disco -----
    private final Object cacheLock = new Object();
    private final LinkedHashMap<Long, byte[]> pieceCache = new LinkedHashMap<>(16, 0.75f, true);
    private long cacheBytes;

    TorrentJob(String infoHash, String magnet, File dir) {
        this.infoHash = infoHash;
        this.magnet = magnet;
        this.dir = dir;
    }

    void onCacheFlushed() {
        synchronized (flushLock) {
            flushInFlight = false;
            flushLock.notifyAll();
        }
    }

    byte[] cacheGet(long key) {
        synchronized (cacheLock) {
            return pieceCache.get(key);
        }
    }

    void cachePut(long key, byte[] data) {
        if (data == null || data.length == 0 || data.length > cacheLimitBytes) return;
        synchronized (cacheLock) {
            byte[] old = pieceCache.put(key, data);
            if (old != null) cacheBytes -= old.length;
            cacheBytes += data.length;
            Iterator<Map.Entry<Long, byte[]>> it = pieceCache.entrySet().iterator();
            while (cacheBytes > cacheLimitBytes && pieceCache.size() > 1 && it.hasNext()) {
                Map.Entry<Long, byte[]> e = it.next();
                cacheBytes -= e.getValue().length;
                it.remove();
            }
        }
    }

    void clearCache() {
        synchronized (cacheLock) {
            pieceCache.clear();
            cacheBytes = 0;
        }
    }

    static long cacheKey(int fileIdx, int piece) {
        return (((long) fileIdx) << 32) | (piece & 0xffffffffL);
    }

    /** Primeiro byte (offset no arquivo) da peça {@code piece} dentro do arquivo. */
    long sliceStart(int fileIdx, int piece) {
        long fOff = fileOffsets[fileIdx];
        long pieceStart = (long) piece * pieceLength;
        return Math.max(0L, pieceStart - fOff);
    }
}
