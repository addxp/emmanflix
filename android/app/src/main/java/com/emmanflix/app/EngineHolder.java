package com.emmanflix.app;

import java.lang.ref.WeakReference;

/**
 * Referências compartilhadas do motor/gerenciador ativos na execução. Os serviços
 * em primeiro plano (downloads em segundo plano, reprodução e atualização) e o
 * player nativo usam estas referências. Quando a MainActivity é fechada com
 * downloads ainda ativos, o motor e o servidor local continuam vivos até a fila
 * terminar; aí o serviço de downloads encerra tudo.
 */
final class EngineHolder {
    static volatile TorrentEngine engine;
    static volatile OfflineManager offline;
    static volatile LocalStreamServer server;
    static volatile NativeBridge bridge;
    static volatile boolean appVisible = false;
    /** Player nativo aberto com uma fonte de streaming (o motor precisa continuar ativo). */
    static volatile boolean playerActive = false;
    private static volatile WeakReference<MainActivity> activity = new WeakReference<>(null);

    private EngineHolder() { }

    static void setActivity(MainActivity a) {
        activity = new WeakReference<>(a);
    }

    static MainActivity activity() {
        WeakReference<MainActivity> ref = activity;
        return ref != null ? ref.get() : null;
    }

    /** A MainActivity foi destruída: solta a referência, mantendo motor/servidor se a fila continua. */
    static void detachActivity(MainActivity owner) {
        MainActivity cur = activity();
        if (owner == null || cur == null || cur == owner) {
            activity = new WeakReference<>(null);
            appVisible = false;
        }
    }

    static void clearAll() {
        engine = null;
        offline = null;
        server = null;
        bridge = null;
        activity = new WeakReference<>(null);
        appVisible = false;
        playerActive = false;
    }

    /** Encerra motor e servidor quando não há mais interface aberta (fila terminou). */
    static void shutdownIfDetached() {
        if (activity() != null || playerActive) return;
        TorrentEngine e = engine;
        LocalStreamServer s = server;
        engine = null;
        offline = null;
        server = null;
        bridge = null;
        appVisible = false;
        try {
            if (s != null) s.stop();
        } catch (Throwable ignore) { }
        try {
            if (e != null) e.shutdown();
        } catch (Throwable ignore) { }
        Diag.log("engine", "motor/servidor encerrados após a fila de downloads");
    }
}
