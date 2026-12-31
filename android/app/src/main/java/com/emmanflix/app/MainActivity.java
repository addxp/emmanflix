package com.emmanflix.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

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

    private FrameLayout root;
    private WebView webView;
    private ProgressBar progressBar;
    private View setupPanel;
    private EditText serverInput;
    private TextView setupMessage;
    private TorrentEngine torrentEngine;
    private LocalStreamServer streamServer;
    private NativeBridge nativeBridge;
    private FrameLayout fullscreenContainer;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private EmmanChromeClient chromeClient;
    private String serverUrl;
    private String defaultServer;
    private boolean pageError = false;
    private long lastBackPress = 0L;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        applyWindowColors();

        root = findViewById(R.id.root);
        webView = findViewById(R.id.webView);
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
        s.setUserAgentString(s.getUserAgentString() + " EmmanFlixAndroid/1.2.1");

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

        startTorrentEngine();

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

        loadHome();
    }

    /**
     * Sobe o motor de torrent nativo e o servidor HTTP local e expõe a ponte
     * window.EmmanNative para o player web. Qualquer falha aqui apenas desativa
     * o método 2: o player continua funcionando com o torrent do servidor.
     */
    private void startTorrentEngine() {
        try {
            torrentEngine = new TorrentEngine(this);
            streamServer = new LocalStreamServer(torrentEngine);
            streamServer.start();
            nativeBridge = new NativeBridge(torrentEngine, streamServer);
            webView.addJavascriptInterface(nativeBridge, "EmmanNative");
            torrentEngine.setForeground(true);
            torrentEngine.startAsync();
        } catch (Throwable t) {
            if (streamServer != null) {
                try { streamServer.stop(); } catch (Throwable ignore) { }
            }
            if (torrentEngine != null) {
                try { torrentEngine.shutdown(); } catch (Throwable ignore) { }
            }
            torrentEngine = null;
            streamServer = null;
            nativeBridge = null;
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
        pageError = false;
        hideSetup();
        progressBar.setVisibility(View.VISIBLE);
        progressBar.setProgress(0);
        webView.loadUrl(serverUrl + "/#/");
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
        webView.setVisibility(View.INVISIBLE);
    }

    private void hideSetup() {
        setupPanel.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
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
            // Recarregar/navegar para outra página fecha o player: nada de torrent órfão.
            if (torrentEngine != null) {
                try { torrentEngine.removeAll(); } catch (Throwable ignore) { }
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (!pageError) {
                progressBar.setVisibility(View.GONE);
                hideSetup();
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && request.isForMainFrame()) {
                pageError = true;
                progressBar.setVisibility(View.GONE);
                showSetup(getString(R.string.setup_error, serverUrl));
            }
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
            if (failingUrl != null && failingUrl.startsWith(serverUrl)) {
                pageError = true;
                progressBar.setVisibility(View.GONE);
                showSetup(getString(R.string.setup_error, serverUrl));
            }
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
                callback.onCustomViewHidden();
                return;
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
        }

        @Override
        public void onHideCustomView() {
            if (customView == null) return;
            if (fullscreenContainer != null) {
                fullscreenContainer.removeView(customView);
                root.removeView(fullscreenContainer);
                fullscreenContainer = null;
            }
            customView = null;
            if (customViewCallback != null) {
                customViewCallback.onCustomViewHidden();
                customViewCallback = null;
            }
            applyImmersive(false);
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
        if (customView != null) {
            chromeClient.onHideCustomView();
            return;
        }
        if (setupPanel.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (webView.canGoBack()) {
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
    protected void onStart() {
        super.onStart();
        if (torrentEngine != null) {
            try { torrentEngine.setForeground(true); } catch (Throwable ignore) { }
        }
    }

    @Override
    protected void onStop() {
        // App foi para segundo plano: pausa o torrent para não gastar dados/bateria.
        if (torrentEngine != null) {
            try { torrentEngine.setForeground(false); } catch (Throwable ignore) { }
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
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (streamServer != null) {
            try { streamServer.stop(); } catch (Throwable ignore) { }
            streamServer = null;
        }
        if (torrentEngine != null) {
            try { torrentEngine.shutdown(); } catch (Throwable ignore) { }
            torrentEngine = null;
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
