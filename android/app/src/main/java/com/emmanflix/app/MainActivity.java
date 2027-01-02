package com.emmanflix.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

/**
 * EmmanFlix para Android — WebView do EmmanFlix + motor de torrent nativo (libtorrent4j).
 * A interface vem do servidor EmmanFlix; quando o player escolhe uma fonte torrent, o
 * próprio celular baixa o arquivo direto dos peers (método 2) e o entrega ao player por
 * um servidor HTTP local em 127.0.0.1. Se o motor nativo não estiver disponível, o
 * player continua usando o WebTorrent do servidor automaticamente.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "emmanflix";
    private static final String KEY_SERVER = "server_url";
    static final String EXTRA_OPEN_OFFLINE = "open_offline_id";
    static final String EXTRA_OPEN_DOWNLOADS = "open_downloads";
    static final String EXTRA_OPEN_NATIVE_STREAM = "open_native_stream";
    static final String EXTRA_ANNOUNCE_TITLE = "announce_title";
    static final String EXTRA_ANNOUNCE_BODY = "announce_body";
    private static final int REQ_NOTIFICATIONS = 91;

    private FrameLayout root;
    private FrameLayout webViewHost;
    private WebView webView;
    private boolean compatibleMode = false;
    private ProgressBar progressBar;
    private View setupPanel;
    private EditText serverInput;
    private TextView setupMessage;
    private TorrentEngine torrentEngine;
    private OfflineManager offlineManager;
    private LocalStreamServer streamServer;
    private NativeBridge nativeBridge;
    private View downloadsPanel;
    private DownloadsPanel offlinePanel;
    private View tabApp;
    private View tabDownloads;
    private ImageView tabAppIcon;
    private ImageView tabDownloadsIcon;
    private TextView tabAppLabel;
    private TextView tabDownloadsLabel;
    private int activeTab = 0;
    private WebView offlinePlayerView;
    private OfflinePlayerBridge offlinePlayerBridge;
    private FrameLayout fullscreenContainer;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private EmmanChromeClient chromeClient;
    private String serverUrl;
    private String defaultServer;
    private boolean pageError = false;
    private boolean updateChecked = false;
    private boolean engineReused = false;
    private long lastBackPress = 0L;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Diag.init(this);
        Diag.installCrashHandler();
        EngineHolder.setActivity(this);
        Notifications.ensureChannels(this);
        requestNotificationPermission();
        NotifyService.ensureRunning(this);
        // Lê o marcador da execução anterior antes de marcar esta como em andamento.
        final boolean wasUnclean = Diag.wasUnclean();
        Diag.markRunning();
        setContentView(R.layout.activity_main);
        applyWindowColors();

        root = findViewById(R.id.root);
        webViewHost = findViewById(R.id.webViewHost);
        progressBar = findViewById(R.id.progressBar);
        setupPanel = findViewById(R.id.setupPanel);
        serverInput = findViewById(R.id.serverInput);
        setupMessage = findViewById(R.id.setupMessage);
        TextView connectBtn = findViewById(R.id.connectBtn);
        TextView retryBtn = findViewById(R.id.retryBtn);

        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        defaultServer = getString(R.string.default_server);
        serverUrl = normalizeUrl(prefs.getString(KEY_SERVER, defaultServer));
        serverInput.setText(serverUrl);

        connectBtn.setOnClickListener(v -> connectFromInput());
        retryBtn.setOnClickListener(v -> {
            hideKeyboard();
            loadHome();
        });
        serverInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE || actionId == EditorInfo.IME_ACTION_GO) {
                connectFromInput();
                return true;
            }
            return false;
        });

        setupTabs();

        // Relatório da execução anterior (exceção Java ou fechamento sem aviso) aparece
        // ANTES de carregar a página e o motor nativo: se o app fechar de novo, o aviso
        // já foi visto e deu tempo de copiar o diagnóstico.
        final String report = Diag.buildStartupReport(this, wasUnclean);
        if (report != null && !report.trim().isEmpty()) {
            showStartupReport(report);
        } else {
            startApp(false);
        }
    }

    /** Sobe a interface: WebView configurada, motor nativo (ou não), downloads offline e a página inicial. */
    private void startApp(boolean compatibleMode) {
        this.compatibleMode = compatibleMode;
        Diag.log("app", "início da interface (modo compatível=" + compatibleMode + ")");
        if (!ensureWebView()) {
            showSetup(getString(R.string.webview_unavailable));
            return;
        }
        configureWebView();
        setupNative(compatibleMode);
        selectTab(0);
        loadHome();
        handleLaunchIntent(getIntent());
        // Na primeira abertura após instalar/atualizar, mostra as novidades da
        // versão; a verificação automática de atualização roda ao fechar o aviso.
        if (!WhatsNew.maybeShow(this, this::maybeAutoCheckUpdate)) maybeAutoCheckUpdate();
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return;
        try {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
            }
        } catch (Throwable ignore) { }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFICATIONS) {
            boolean granted = grantResults != null && grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                NotifyService.ensureRunning(this);
                NotifyService.checkNow(this);
            }
        }
    }

    private void maybeAutoCheckUpdate() {
        if (updateChecked) return;
        updateChecked = true;
        handler.postDelayed(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                UpdateManager.checkAndPrompt(this, true);
            } catch (Throwable t) {
                Diag.log("update", "verificação automática falhou: " + t);
            }
        }, 1500);
    }

    /** Abre a aba/player pedidos pela notificação (download concluído, toque na notificação). */
    private void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        try {
            String announceTitle = intent.getStringExtra(EXTRA_ANNOUNCE_TITLE);
            if (announceTitle != null && !announceTitle.isEmpty()) {
                String announceBody = intent.getStringExtra(EXTRA_ANNOUNCE_BODY);
                intent.removeExtra(EXTRA_ANNOUNCE_TITLE);
                intent.removeExtra(EXTRA_ANNOUNCE_BODY);
                showAnnouncementDialog(announceTitle, announceBody);
                return;
            }
            String openId = intent.getStringExtra(EXTRA_OPEN_OFFLINE);
            if (openId != null && !openId.isEmpty()) {
                intent.removeExtra(EXTRA_OPEN_OFFLINE);
                selectTab(1);
                final String id = openId;
                handler.postDelayed(() -> {
                    if (!isFinishing()) openOfflinePlayer(id);
                }, 350);
                return;
            }
            if (intent.hasExtra(EXTRA_OPEN_DOWNLOADS)) {
                intent.removeExtra(EXTRA_OPEN_DOWNLOADS);
                selectTab(1);
            }
            if (intent.hasExtra(EXTRA_OPEN_NATIVE_STREAM)) {
                String payload = intent.getStringExtra(EXTRA_OPEN_NATIVE_STREAM);
                intent.removeExtra(EXTRA_OPEN_NATIVE_STREAM);
                if (payload != null && !payload.isEmpty()) {
                    try {
                        NativePlayerActivity.openStream(this, payload);
                    } catch (Throwable t) {
                        Diag.log("app", "não foi possível abrir o player nativo pelo aviso: " + t);
                    }
                }
            }
        } catch (Throwable t) {
            Diag.log("app", "falha ao tratar o intent de abertura: " + t);
        }
    }

    /** Mostra o aviso recebido do servidor quando o app é aberto pela notificação. */
    private void showAnnouncementDialog(String title, String body) {
        if (isFinishing() || isDestroyed()) return;
        try {
            new AlertDialog.Builder(this)
                    .setTitle(title == null ? "EmmanFlix" : title)
                    .setMessage(body == null ? "" : body)
                    .setPositiveButton(android.R.string.ok, null)
                    .show();
        } catch (Throwable t) {
            Diag.log("app", "falha ao mostrar aviso: " + t);
        }
    }

    /** Prepara as abas nativas (EmmanFlix | Baixados) e a tela de downloads offline. */
    private void setupTabs() {
        downloadsPanel = findViewById(R.id.downloadsPanel);
        tabApp = findViewById(R.id.tabApp);
        tabDownloads = findViewById(R.id.tabDownloads);
        tabAppIcon = findViewById(R.id.tabAppIcon);
        tabDownloadsIcon = findViewById(R.id.tabDownloadsIcon);
        tabAppLabel = findViewById(R.id.tabAppLabel);
        tabDownloadsLabel = findViewById(R.id.tabDownloadsLabel);
        tabApp.setOnClickListener(v -> selectTab(0));
        tabDownloads.setOnClickListener(v -> selectTab(1));
        try {
            getLayoutInflater().inflate(R.layout.view_downloads, (ViewGroup) downloadsPanel, true);
            offlinePanel = new DownloadsPanel(this, null, new DownloadsPanel.Host() {
                @Override
                public void onPlayOffline(String id) {
                    openOfflinePlayer(id);
                }

                @Override
                public void onCheckUpdate() {
                    UpdateManager.checkAndPrompt(MainActivity.this, false);
                }
            }, downloadsPanel);
        } catch (Throwable t) {
            Diag.log("offline", "falha ao montar a aba Baixados: " + t);
            offlinePanel = null;
        }
        updateTabs();
    }

    /** Troca de aba: 0 = EmmanFlix (WebView), 1 = Baixados (lista nativa offline). */
    private void selectTab(int tab) {
        activeTab = tab;
        if (downloadsPanel != null) {
            downloadsPanel.setVisibility(tab == 1 ? View.VISIBLE : View.GONE);
        }
        if (tab == 1) {
            hideKeyboard();
            pauseWebMedia();
            if (offlinePanel != null) offlinePanel.setActive(true);
        } else {
            if (offlinePanel != null) offlinePanel.setActive(false);
        }
        updateTabs();
    }

    /** Pausa qualquer vídeo/áudio tocando na página do EmmanFlix ao trocar de aba. */
    private void pauseWebMedia() {
        if (webView == null) return;
        try {
            webView.evaluateJavascript(
                    "(function(){try{document.querySelectorAll('video,audio').forEach(function(m){try{if(!m.paused)m.pause();}catch(e){}});}catch(e){}})();",
                    null);
        } catch (Throwable ignore) { }
    }

    private void updateTabs() {
        int active = getResources().getColor(R.color.accent);
        int inactive = Color.parseColor("#7F828D");
        boolean appSel = activeTab == 0;
        if (tabAppIcon != null) tabAppIcon.setColorFilter(appSel ? active : inactive);
        if (tabDownloadsIcon != null) tabDownloadsIcon.setColorFilter(appSel ? inactive : active);
        if (tabAppLabel != null) {
            tabAppLabel.setTextColor(appSel ? active : inactive);
            tabAppLabel.setSelected(appSel);
        }
        if (tabDownloadsLabel != null) {
            tabDownloadsLabel.setTextColor(appSel ? inactive : active);
            tabDownloadsLabel.setSelected(!appSel);
        }
    }

    /**
     * Cria uma WebView dedicada ao player offline (página local servida em
     * 127.0.0.1 pelo LocalStreamServer) e a coloca em tela cheia sobre o app.
     * A reprodução fica 100% no celular: o arquivo já está na pasta offline/.
     */
    private void openOfflinePlayer(final String id) {
        if (offlineManager == null) {
            Toast.makeText(this, R.string.offline_player_unavailable, Toast.LENGTH_LONG).show();
            return;
        }
        JSONObject nativeItem = offlineManager.nativePlayItem(id);
        if (nativeItem == null) {
            Toast.makeText(this, R.string.offline_missing, Toast.LENGTH_LONG).show();
            if (offlinePanel != null) offlinePanel.refresh(true);
            return;
        }
        // 1) Player nativo (ExoPlayer): MKV/HEVC/AV1, faixas de áudio, legendas, velocidade, PiP.
        try {
            NativePlayerActivity.openOffline(this, id);
            Diag.log("offline", "abrindo player nativo " + id);
            return;
        } catch (Throwable t) {
            Diag.log("offline", "player nativo indisponível, usando o player da WebView: " + t);
        }
        // 2) Fallback: player HTML local na WebView (para aparelhos sem suporte ao player nativo).
        if (streamServer == null) {
            Toast.makeText(this, R.string.offline_player_unavailable, Toast.LENGTH_LONG).show();
            return;
        }
        JSONObject item = offlineManager.playerItem(id, streamServer.baseUrl());
        if (item == null) {
            Toast.makeText(this, R.string.offline_missing, Toast.LENGTH_LONG).show();
            if (offlinePanel != null) offlinePanel.refresh(true);
            return;
        }
        closeOfflinePlayer();
        try {
            WebView wv = new WebView(this);
            WebSettings s = wv.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setAllowFileAccess(false);
            s.setAllowContentAccess(false);
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            s.setUserAgentString(s.getUserAgentString() + " EmmanFlixOffline/1.0");
            wv.setBackgroundColor(Color.BLACK);
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
            wv.setVerticalScrollBarEnabled(false);
            wv.setHorizontalScrollBarEnabled(false);
            offlinePlayerBridge = new OfflinePlayerBridge(id);
            wv.addJavascriptInterface(offlinePlayerBridge, "OfflineNative");
            wv.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return true; // o player offline não navega para fora da página local
                }

                @Override
                @SuppressWarnings("deprecation")
                public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    return true;
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    Diag.log("offline", "player carregado " + id);
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request != null && request.isForMainFrame()) {
                        Diag.log("offline", "erro ao carregar o player: "
                                + (error != null ? error.getErrorCode() + " " + error.getDescription() : "?"));
                    }
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    Diag.log("offline", "processo de renderização do player encerrado (crash="
                            + (detail != null && detail.didCrash()) + ")");
                    if (view == offlinePlayerView) closeOfflinePlayer();
                    return true;
                }
            });
            wv.setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onConsoleMessage(ConsoleMessage m) {
                    if (m != null) {
                        String level = m.messageLevel() != null ? m.messageLevel().name() : "?";
                        Diag.log("offline-js", level + " " + m.message() + " (" + m.lineNumber() + ")");
                    }
                    return true;
                }
            });
            offlinePlayerView = wv;
            root.addView(wv, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            applyImmersive(true);
            try {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            } catch (Throwable ignore) { }
            wv.loadUrl(streamServer.baseUrl() + "/offline/player.html?id=" + id);
            Diag.log("offline", "abrindo player offline " + id + " (" + item.optString("title", "") + ")");
        } catch (Throwable t) {
            Diag.log("offline", "falha ao abrir o player offline: " + t);
            closeOfflinePlayer();
            Toast.makeText(this, R.string.offline_player_unavailable, Toast.LENGTH_LONG).show();
        }
    }

    /** Fecha a WebView do player offline (salva o progresso antes; a página cuida disso). */
    private void closeOfflinePlayer() {
        if (offlinePlayerView == null) return;
        WebView wv = offlinePlayerView;
        offlinePlayerView = null;
        offlinePlayerBridge = null;
        try { wv.loadUrl("about:blank"); } catch (Throwable ignore) { }
        try {
            ViewGroup parent = (ViewGroup) wv.getParent();
            if (parent != null) parent.removeView(wv);
        } catch (Throwable ignore) { }
        try { wv.removeJavascriptInterface("OfflineNative"); } catch (Throwable ignore) { }
        try { wv.stopLoading(); } catch (Throwable ignore) { }
        try { wv.destroy(); } catch (Throwable ignore) { }
        try { applyImmersive(false); } catch (Throwable ignore) { }
        try {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        } catch (Throwable ignore) { }
        Diag.log("offline", "player fechado");
        if (offlinePanel != null && activeTab == 1) offlinePanel.refresh(true);
    }

    /** Ponte JS do player offline: dados do item, progresso salvo e botão voltar. */
    private final class OfflinePlayerBridge {
        private final String id;

        OfflinePlayerBridge(String id) {
            this.id = id;
        }

        @JavascriptInterface
        public String getItem() {
            try {
                if (offlineManager == null || streamServer == null) return "{}";
                JSONObject o = offlineManager.playerItem(id, streamServer.baseUrl());
                return o != null ? o.toString() : "{}";
            } catch (Throwable t) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void saveProgress(double pos, double dur, boolean finished) {
            try {
                if (offlineManager == null) return;
                JSONObject data = new JSONObject();
                data.put("id", id);
                data.put("pos", pos);
                data.put("dur", dur);
                data.put("finished", finished);
                offlineManager.saveProgress(data);
            } catch (Throwable ignore) { }
        }

        @JavascriptInterface
        public void close() {
            runOnUiThread(() -> closeOfflinePlayer());
        }

        @JavascriptInterface
        public void log(String message) {
            Diag.log("offline-player", message == null ? "" : message);
        }
    }

    /**
     * Cria a WebView sob demanda. Se o componente do sistema (Android System WebView)
     * falhar ao iniciar, o app não fecha: mostra a tela de configuração com o aviso.
     */
    private boolean ensureWebView() {
        if (webView != null) return true;
        try {
            WebView fresh = new WebView(this);
            fresh.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            fresh.setBackgroundColor(Color.parseColor("#0A0A0D"));
            webViewHost.addView(fresh, 0);
            webView = fresh;
            return true;
        } catch (Throwable t) {
            Diag.log("webview", "falha ao criar a WebView: " + t);
            webView = null;
            return false;
        }
    }

    private void showStartupReport(final String report) {
        final String shown = report.length() > 7000 ? report.substring(0, 7000) + "\n…" : report;
        try {
            new AlertDialog.Builder(this)
                    .setTitle(R.string.diag_title)
                    .setMessage(shown)
                    .setCancelable(false)
                    .setPositiveButton(R.string.diag_copy, (dialog, which) -> {
                        copyDiag(report);
                        startApp(false);
                    })
                    .setNeutralButton(R.string.diag_safe_mode, (dialog, which) -> startApp(true))
                    .setNegativeButton(R.string.diag_continue, (dialog, which) -> startApp(false))
                    .show();
            Diag.log("app", "relatório de diagnóstico exibido (" + report.length() + " chars)");
        } catch (Throwable t) {
            Diag.log("app", "diálogo de diagnóstico falhou: " + t);
            startApp(false);
        }
    }

    /**
     * Aplica as configurações e os clientes na WebView atual. Também é chamado
     * depois de recriar a WebView caso o processo de renderização do sistema morra.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " EmmanFlixAndroid/" + UpdateManager.VERSION_NAME);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setBackgroundColor(Color.parseColor("#0A0A0D"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        webView.setWebViewClient(new EmmanWebClient());
        chromeClient = new EmmanChromeClient();
        webView.setWebChromeClient(chromeClient);
        if (nativeBridge != null) {
            webView.addJavascriptInterface(nativeBridge, "EmmanNative");
        }
    }

    private void copyDiag(String text) {
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("EmmanFlix diagnóstico", text));
                Toast.makeText(this, R.string.diag_copied, Toast.LENGTH_LONG).show();
            }
        } catch (Throwable ignore) { }
    }

    /** Cria uma WebView nova no lugar da que teve o processo de renderização encerrado. */
    private boolean recreateWebView() {
        try {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) parent.removeView(webView);
        } catch (Throwable ignore) { }
        try { webView.destroy(); } catch (Throwable ignore) { }
        webView = null;
        if (!ensureWebView()) return false;
        configureWebView();
        Diag.log("webview", "WebView recriada");
        return true;
    }

    /**
     * Sobe o servidor HTTP local, o gerenciador de downloads offline e (fora do modo
     * compatível) o motor de torrent nativo, e expõe a ponte window.EmmanNative para
     * o player web. O servidor local e a aba "Baixados" continuam funcionando mesmo
     * sem o motor nativo (os vídeos já baixados podem ser assistidos offline).
     */
    private void setupNative(boolean compatibleMode) {
        engineReused = false;
        try {
            if (compatibleMode) {
                // Encerra um motor que esteja rodando em segundo plano para os downloads.
                TorrentEngine oldEngine = EngineHolder.engine;
                LocalStreamServer oldServer = EngineHolder.server;
                if (oldEngine != null || oldServer != null) {
                    EngineHolder.engine = null;
                    EngineHolder.offline = null;
                    EngineHolder.server = null;
                    EngineHolder.bridge = null;
                    try { if (oldServer != null) oldServer.stop(); } catch (Throwable ignore) { }
                    try { if (oldEngine != null) oldEngine.shutdown(); } catch (Throwable ignore) { }
                }
                torrentEngine = null;
                Diag.log("app", "motor nativo desativado nesta execução (modo compatível)");
            } else if (EngineHolder.engine != null && EngineHolder.offline != null && EngineHolder.server != null) {
                // A MainActivity anterior foi fechada com downloads em segundo plano: reaproveita
                // o mesmo motor/servidor para a fila não ser interrompida nem duplicada.
                torrentEngine = EngineHolder.engine;
                offlineManager = EngineHolder.offline;
                streamServer = EngineHolder.server;
                engineReused = true;
                Diag.log("engine", "reutilizando motor em segundo plano");
            } else {
                torrentEngine = new TorrentEngine(this);
                torrentEngine.setForeground(true);
                offlineManager = new OfflineManager(this, torrentEngine);
                streamServer = new LocalStreamServer(this, torrentEngine, offlineManager);
                streamServer.start();
                EngineHolder.engine = torrentEngine;
                EngineHolder.offline = offlineManager;
                EngineHolder.server = streamServer;
            }
            nativeBridge = new NativeBridge(this, torrentEngine, offlineManager, streamServer);
            EngineHolder.bridge = nativeBridge;
            if (webView != null) {
                webView.addJavascriptInterface(nativeBridge, "EmmanNative");
            }
            if (offlinePanel != null) offlinePanel.bindOffline(offlineManager);
            if (torrentEngine != null) {
                if (!engineReused) torrentEngine.startAsync();
                offlineManager.loadAndResume();
            }
            Diag.log("engine", "servidor local na porta " + streamServer.port()
                    + (torrentEngine != null ? "; motor nativo solicitado" : "; modo sem motor nativo"));
        } catch (Throwable t) {
            Diag.log("engine", "falha ao preparar o motor/servidor local: " + t);
            if (streamServer != null) {
                try { streamServer.stop(); } catch (Throwable ignore) { }
            }
            if (torrentEngine != null) {
                try { torrentEngine.shutdown(); } catch (Throwable ignore) { }
            }
            torrentEngine = null;
            streamServer = null;
            nativeBridge = null;
            EngineHolder.engine = null;
            EngineHolder.offline = null;
            EngineHolder.server = null;
            EngineHolder.bridge = null;
            if (offlineManager != null) {
                offlineManager = null;
                if (offlinePanel != null) offlinePanel.bindOffline(null);
            }
        }
    }

    private void applyWindowColors() {
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.parseColor("#0A0A0D"));
        w.setNavigationBarColor(Color.parseColor("#0A0A0D"));
    }

    private void connectFromInput() {
        String candidate = normalizeUrl(serverInput.getText().toString());
        Uri uri = Uri.parse(candidate);
        if (uri.getHost() == null || uri.getHost().isEmpty()) {
            setupMessage.setText(R.string.invalid_url);
            return;
        }
        serverUrl = candidate;
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_SERVER, serverUrl).apply();
        serverInput.setText(serverUrl);
        hideKeyboard();
        loadHome();
    }

    private void loadHome() {
        if (webView == null) {
            if (!ensureWebView()) {
                showSetup(getString(R.string.webview_unavailable));
                return;
            }
            configureWebView();
            if (offlineManager == null) setupNative(compatibleMode);
        }
        pageError = false;
        hideSetup();
        progressBar.setVisibility(View.VISIBLE);
        progressBar.setProgress(0);
        try {
            webView.loadUrl(serverUrl + "/#/");
        } catch (Throwable t) {
            Diag.log("web", "falha ao carregar " + serverUrl + ": " + t);
            pageError = true;
            progressBar.setVisibility(View.GONE);
            showSetup(getString(R.string.setup_error, serverUrl));
        }
    }

    private String normalizeUrl(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) s = defaultServer;
        if (!s.matches("(?i)^https?://.*")) {
            // Sem esquema: IP local/privado ou localhost usa http; o resto (ex.: *.trycloudflare.com) usa https.
            boolean local = s.matches("(?i)^(localhost|127\\.\\d+\\.\\d+\\.\\d+|10\\.\\d+\\.\\d+\\.\\d+|192\\.168\\.\\d+\\.\\d+|172\\.(1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+|[a-z0-9-]+)(:\\d+)?(/.*)?$");
            s = (local ? "http://" : "https://") + s;
        }
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        Uri uri = Uri.parse(s);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String host = uri.getHost() == null ? "" : uri.getHost();
        // Só completa a porta 3000 no acesso local via http (ex.: http://192.168.1.108 -> :3000).
        if (uri.getPort() == -1 && "http".equals(scheme)
                && (host.equals("localhost") || host.matches("\\d+\\.\\d+\\.\\d+\\.\\d+") || host.indexOf('.') < 0)) {
            s = s + ":3000";
        }
        return s;
    }

    private void showSetup(String message) {
        setupMessage.setText(message);
        setupPanel.setVisibility(View.VISIBLE);
        if (webView != null) webView.setVisibility(View.INVISIBLE);
    }

    private void hideSetup() {
        setupPanel.setVisibility(View.GONE);
        if (webView != null) webView.setVisibility(View.VISIBLE);
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.hideSoftInputFromWindow(serverInput.getWindowToken(), 0);
        } catch (Exception ignored) { /* ignora */ }
    }

    private boolean isSameServer(Uri uri) {
        Uri base = Uri.parse(serverUrl);
        String host = uri.getHost();
        String baseHost = base.getHost();
        if (host == null || baseHost == null) return false;
        boolean sameHost = host.equalsIgnoreCase(baseHost);
        int port = uri.getPort() == -1 ? (("https".equalsIgnoreCase(uri.getScheme())) ? 443 : 80) : uri.getPort();
        int basePort = base.getPort() == -1 ? (("https".equalsIgnoreCase(base.getScheme())) ? 443 : 80) : base.getPort();
        return sameHost && port == basePort;
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) { /* nenhum app compatível */ }
    }

    private class EmmanWebClient extends WebViewClient {
        private boolean handleUri(Uri uri) {
            if (uri == null) return false;
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
            if ("http".equals(scheme) || "https".equals(scheme)) {
                if (isSameServer(uri)) return false;
                openExternal(uri);
                return true;
            }
            if ("intent".equals(scheme)) {
                try {
                    Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) { /* ignora */ }
                return true;
            }
            if ("about".equals(scheme) || "javascript".equals(scheme) || "data".equals(scheme) || "blob".equals(scheme)) return false;
            openExternal(uri);
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return handleUri(request.getUrl());
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return handleUri(Uri.parse(url));
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            pageError = false;
            progressBar.setVisibility(View.VISIBLE);
            Diag.log("web", "início " + url);
            // Recarregar/navegar para outra página fecha o player: nada de torrent órfão.
            if (torrentEngine != null) {
                try { torrentEngine.removeAll(); } catch (Throwable ignore) { }
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            Diag.log("web", "fim " + url);
            if (!pageError) {
                progressBar.setVisibility(View.GONE);
                hideSetup();
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && request.isForMainFrame()) {
                Diag.log("web", "erro " + (error != null ? error.getErrorCode() + " " + error.getDescription() : "?") + " em " + request.getUrl());
                pageError = true;
                progressBar.setVisibility(View.GONE);
                showSetup(getString(R.string.setup_error, serverUrl));
            }
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
            if (failingUrl != null && failingUrl.startsWith(serverUrl)) {
                Diag.log("web", "erro " + errorCode + " " + description + " em " + failingUrl);
                pageError = true;
                progressBar.setVisibility(View.GONE);
                showSetup(getString(R.string.setup_error, serverUrl));
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            boolean crashed = detail != null && detail.didCrash();
            Diag.log("webview", "processo de renderização encerrado (crash=" + crashed + ")");
            if (webView != view) return true;
            try {
                if (!recreateWebView()) {
                    pageError = true;
                    progressBar.setVisibility(View.GONE);
                    showSetup(getString(R.string.webview_unavailable));
                    return true;
                }
                pageError = true;
                progressBar.setVisibility(View.GONE);
                showSetup(getString(R.string.setup_webview_crashed));
            } catch (Throwable t) {
                Diag.log("webview", "falha ao recriar a WebView: " + t);
                showSetup(getString(R.string.webview_unavailable));
            }
            return true;
        }
    }

    private class EmmanChromeClient extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progressBar.setProgress(newProgress);
            if (newProgress >= 100 && !pageError) progressBar.setVisibility(View.GONE);
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                try { callback.onCustomViewHidden(); } catch (Throwable ignore) { }
                return;
            }
            try {
                // Algumas versões do WebView entregam a view ainda presa a um pai;
                // adicionar sem soltar antes derrubava o app ao entrar em tela cheia.
                if (view != null && view.getParent() instanceof ViewGroup) {
                    ((ViewGroup) view.getParent()).removeView(view);
                }
                customView = view;
                customViewCallback = callback;
                fullscreenContainer = new FrameLayout(MainActivity.this);
                fullscreenContainer.setBackgroundColor(Color.BLACK);
                fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                root.addView(fullscreenContainer, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                applyImmersive(true);
                Diag.log("fullscreen", "entrou");
            } catch (Throwable t) {
                Diag.log("fullscreen", "falha ao entrar: " + t);
                try {
                    if (fullscreenContainer != null) {
                        fullscreenContainer.removeAllViews();
                        root.removeView(fullscreenContainer);
                    }
                } catch (Throwable ignore) { }
                fullscreenContainer = null;
                customView = null;
                customViewCallback = null;
                try { callback.onCustomViewHidden(); } catch (Throwable ignore) { }
            }
        }

        @Override
        public void onHideCustomView() {
            if (customView == null) return;
            try {
                if (fullscreenContainer != null) {
                    fullscreenContainer.removeView(customView);
                    root.removeView(fullscreenContainer);
                }
            } catch (Throwable ignore) { }
            fullscreenContainer = null;
            customView = null;
            if (customViewCallback != null) {
                try { customViewCallback.onCustomViewHidden(); } catch (Throwable ignore) { }
                customViewCallback = null;
            }
            try { applyImmersive(false); } catch (Throwable ignore) { }
            Diag.log("fullscreen", "saiu");
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            if (m != null) {
                String level = m.messageLevel() != null ? m.messageLevel().name() : "?";
                Diag.log("js", level + " " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            }
            return true;
        }
    }

    private void applyImmersive(boolean on) {
        Window w = getWindow();
        if (on) {
            w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= 30) {
                w.setDecorFitsSystemWindows(false);
                WindowInsetsController controller = w.getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.systemBars());
                    controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                w.getDecorView().setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            }
        } else {
            w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= 30) {
                w.setDecorFitsSystemWindows(true);
                WindowInsetsController controller = w.getInsetsController();
                if (controller != null) controller.show(WindowInsets.Type.systemBars());
            } else {
                w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            }
            applyWindowColors();
        }
    }

    @Override
    public void onBackPressed() {
        if (offlinePlayerView != null) {
            closeOfflinePlayer();
            return;
        }
        if (customView != null) {
            chromeClient.onHideCustomView();
            return;
        }
        if (activeTab == 1) {
            selectTab(0);
            return;
        }
        if (setupPanel.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackPress < 2000) {
            super.onBackPressed();
            return;
        }
        lastBackPress = now;
        Toast.makeText(this, R.string.exit_hint, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLaunchIntent(intent);
    }

    @Override
    protected void onStart() {
        super.onStart();
        EngineHolder.appVisible = true;
        // Em primeiro plano de novo (voltou do segundo plano): volta a marcar a sessão
        // como em andamento para detectar um fechamento sem aviso.
        Diag.markRunning();
        if (torrentEngine != null) {
            try { torrentEngine.setForeground(true); } catch (Throwable ignore) { }
        }
        if (offlineManager != null) {
            try { offlineManager.reconcile(); } catch (Throwable ignore) { }
        }
    }

    @Override
    protected void onStop() {
        // App foi para segundo plano: pausa o torrent para não gastar dados/bateria,
        // exceto quando há downloads offline ativos — aí o serviço em primeiro plano
        // (OfflineDownloadService) mantém o motor trabalhando até a fila terminar.
        // Também conta como saída limpa (se o sistema matar o processo depois, não é falha).
        Diag.log("app", "onStop");
        EngineHolder.appVisible = false;
        Diag.markCleanExit();
        boolean offlineWork = offlineManager != null && offlineManager.hasActiveWork();
        boolean playerOnTop = EngineHolder.playerActive;
        boolean keep = offlineWork || playerOnTop;
        if (torrentEngine != null && !keep) {
            try { torrentEngine.setForeground(false); } catch (Throwable ignore) { }
        }
        if (offlineWork) {
            try { OfflineDownloadService.sync(this); } catch (Throwable ignore) { }
        }
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
        if (offlinePlayerView != null) {
            offlinePlayerView.onResume();
            offlinePlayerView.resumeTimers();
        }
        if (activeTab == 1 && offlinePanel != null) {
            try { offlinePanel.refresh(true); } catch (Throwable ignore) { }
        }
        // Mantém o serviço de avisos ativo e consulta o servidor na hora.
        NotifyService.ensureRunning(this);
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        if (offlinePlayerView != null) {
            offlinePlayerView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        Diag.log("app", "onDestroy");
        Diag.markCleanExit();
        handler.removeCallbacksAndMessages(null);
        try { closeOfflinePlayer(); } catch (Throwable ignore) { }
        if (offlinePanel != null) {
            try { offlinePanel.detach(); } catch (Throwable ignore) { }
        }
        boolean keepForDownloads = torrentEngine != null && offlineManager != null
                && (offlineManager.hasActiveWork() || EngineHolder.playerActive);
        if (keepForDownloads) {
            // A fila de downloads continua no serviço em primeiro plano; o motor e o
            // servidor local seguem vivos e serão reaproveitados se o app reabrir.
            try { OfflineDownloadService.sync(this); } catch (Throwable ignore) { }
            EngineHolder.detachActivity(this);
            Diag.log("app", "MainActivity encerrada; downloads seguem em segundo plano");
        } else {
            if (streamServer != null) {
                try { streamServer.stop(); } catch (Throwable ignore) { }
                streamServer = null;
            }
            if (torrentEngine != null) {
                try { torrentEngine.shutdown(); } catch (Throwable ignore) { }
                torrentEngine = null;
            }
            EngineHolder.clearAll();
        }
        if (webView != null) {
            try {
                webView.stopLoading();
                webView.destroy();
            } catch (Exception ignored) { /* ignora */ }
        }
        super.onDestroy();
    }
}
