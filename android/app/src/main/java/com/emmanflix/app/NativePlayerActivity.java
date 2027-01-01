package com.emmanflix.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.SurfaceView;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.exoplayer2.C;
import com.google.android.exoplayer2.ExoPlayer;
import com.google.android.exoplayer2.Format;
import com.google.android.exoplayer2.MediaItem;
import com.google.android.exoplayer2.PlaybackException;
import com.google.android.exoplayer2.Player;
import com.google.android.exoplayer2.audio.AudioAttributes;
import com.google.android.exoplayer2.source.TrackGroup;
import com.google.android.exoplayer2.source.TrackGroupArray;
import com.google.android.exoplayer2.text.Cue;
import com.google.android.exoplayer2.trackselection.DefaultTrackSelector;
import com.google.android.exoplayer2.trackselection.TrackSelectionArray;
import com.google.android.exoplayer2.trackselection.TrackSelectionOverrides;
import com.google.android.exoplayer2.trackselection.TrackSelectionParameters;
import com.google.android.exoplayer2.util.MimeTypes;
import com.google.android.exoplayer2.video.VideoSize;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Player nativo do EmmanFlix (ExoPlayer 2.17.1) para os vídeos baixados e como
 * alternativa ao WebView quando o arquivo não toca lá (MKV, HEVC, legendas
 * embutidas, faixas de áudio). Tem controles próprios (play/pause, ±10 s,
 * barra de progresso, áudio, legendas, velocidade 0,5×–2×, ajustar/preencher),
 * Picture-in-Picture e continuação do áudio em segundo plano (PlaybackService).
 */
public class NativePlayerActivity extends Activity {
    static final String EXTRA_OFFLINE_ID = "offline_id";
    static final String EXTRA_STREAM_JSON = "stream_json";

    private static final float[] SPEEDS = new float[]{0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f};
    private static final int SPEED_DEFAULT_INDEX = 2;

    private FrameLayout root;
    private AspectRatioFrameLayout aspectFrame;
    private SurfaceView surfaceView;
    private TextView subtitleView;
    private ProgressBar loading;
    private FrameLayout controls;
    private LinearLayout errorOverlay;
    private TextView errorText;
    private TextView errorButton;
    private ImageButton playBtn;
    private TextView titleView;
    private TextView pipBtn;
    private TextView timeCur;
    private TextView timeDur;
    private SeekBar seekBar;
    private TextView audioBtn;
    private TextView subsBtn;
    private TextView speedBtn;
    private TextView fitBtn;

    private ExoPlayer player;
    private DefaultTrackSelector trackSelector;
    private MediaSession mediaSession;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private boolean isOffline = false;
    private String offlineId = null;
    private String title = "Vídeo";
    private String subtitle = "";
    private long startPosMs = 0L;
    private long savedDurMs = 0L;
    private boolean ended = false;
    private boolean errorShown = false;
    private boolean isPip = false;
    private boolean controlsVisible = true;
    private boolean scrubbing = false;
    private boolean released = false;
    private float videoAspect = 16f / 9f;
    private int resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT;
    private int speedIndex = SPEED_DEFAULT_INDEX;
    private long lastSavedAt = 0L;
    private long lastNotifAt = 0L;

    // ------------------------------------------------------------------
    // Abertura
    // ------------------------------------------------------------------

    static void openOffline(Context context, String id) {
        Intent i = new Intent(context, NativePlayerActivity.class);
        i.putExtra(EXTRA_OFFLINE_ID, id);
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        context.startActivity(i);
    }

    static void openStream(Context context, String json) {
        Intent i = new Intent(context, NativePlayerActivity.class);
        i.putExtra(EXTRA_STREAM_JSON, json == null ? "{}" : json);
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        context.startActivity(i);
    }

    private final PlaybackService.Controller playbackController = new PlaybackService.Controller() {
        @Override
        public void onTogglePlay() {
            runOnUiThread(() -> togglePlay());
        }

        @Override
        public void onSeekBy(long deltaMs) {
            runOnUiThread(() -> {
                if (player == null || errorShown) return;
                long dur = safeDuration();
                long target = Math.max(0, player.getCurrentPosition() + deltaMs);
                if (dur > 0) target = Math.min(dur, target);
                player.seekTo(target);
                ended = false;
                updateTransportUi();
                updateSessionAndService(true);
                showControls();
            });
        }

        @Override
        public void onStopPlayback() {
            runOnUiThread(NativePlayerActivity.this::finish);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Diag.log("native-player", "onCreate");
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        w.setBackgroundDrawableResource(android.R.color.black);
        try {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } catch (Throwable ignore) { }

        MediaItem mediaItem;
        try {
            if (getIntent() != null && getIntent().hasExtra(EXTRA_OFFLINE_ID)) {
                isOffline = true;
                offlineId = getIntent().getStringExtra(EXTRA_OFFLINE_ID);
                if (offlineId == null) offlineId = "";
                mediaItem = buildOfflineMediaItem(offlineId);
            } else {
                String json = getIntent() != null ? getIntent().getStringExtra(EXTRA_STREAM_JSON) : null;
                mediaItem = buildStreamMediaItem(json);
            }
        } catch (Throwable t) {
            Diag.log("native-player", "não foi possível abrir: " + t);
            Toast.makeText(this, isOffline ? R.string.offline_missing : R.string.offline_player_unavailable, Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        if (mediaItem == null) {
            Toast.makeText(this, isOffline ? R.string.offline_missing : R.string.offline_player_unavailable, Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        if (!isOffline) {
            // Streaming pelo servidor local do celular: o motor de torrent precisa
            // continuar ativo mesmo com a MainActivity atrás do player (e em PiP/áudio).
            EngineHolder.playerActive = true;
            TorrentEngine eng = EngineHolder.engine;
            if (eng != null) {
                try { eng.setForeground(true); } catch (Throwable ignore) { }
            }
        }
        buildUi();
        buildPlayer(mediaItem);
        setupMediaSession();
        applyImmersive(true);
        showControls();
        handler.post(ticker);
        if (startPosMs > 15000) {
            Toast.makeText(this, "Retomando de " + fmtTime(startPosMs), Toast.LENGTH_SHORT).show();
        }
    }

    private MediaItem buildOfflineMediaItem(String id) throws Exception {
        OfflineManager om = EngineHolder.offline;
        JSONObject item = om != null ? om.nativePlayItem(id) : null;
        if (item == null) return null;
        title = item.optString("title", "Vídeo");
        subtitle = item.optString("subtitle", "");
        String file = item.optString("file", "");
        File vf = new File(file);
        if (!vf.isFile()) return null;
        double posSec = item.optDouble("posSec", 0.0);
        double durSec = item.optDouble("durSec", 0.0);
        boolean finished = item.optBoolean("finished", false);
        if (Double.isNaN(posSec) || posSec < 0) posSec = 0;
        if (Double.isNaN(durSec) || durSec < 0) durSec = 0;
        savedDurMs = (long) (durSec * 1000.0);
        if (!finished && posSec > 15.0 && (durSec <= 0.0 || posSec < durSec - 15.0)) {
            startPosMs = (long) (posSec * 1000.0);
        } else {
            startPosMs = 0L;
        }

        List<MediaItem.SubtitleConfiguration> subs = new ArrayList<>();
        JSONArray arr = item.optJSONArray("subs");
        boolean defaultAssigned = false;
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.optJSONObject(i);
                if (s == null) continue;
                File sf = new File(s.optString("path", ""));
                if (!sf.isFile()) continue;
                String lang = normalizeLang(s.optString("lang", "und"));
                String label = s.optString("label", "Legenda");
                String mime = s.optString("mime", "application/x-subrip");
                boolean pt = lang.toLowerCase(Locale.US).startsWith("pt");
                MediaItem.SubtitleConfiguration.Builder sb = new MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(sf))
                        .setMimeType(mime)
                        .setLanguage(lang)
                        .setLabel(label);
                if (pt && !defaultAssigned) {
                    sb.setSelectionFlags(C.SELECTION_FLAG_DEFAULT);
                    defaultAssigned = true;
                }
                subs.add(sb.build());
            }
        }
        MediaItem.Builder mb = new MediaItem.Builder()
                .setUri(Uri.fromFile(vf))
                .setMediaMetadata(new com.google.android.exoplayer2.MediaMetadata.Builder()
                        .setTitle(title).setSubtitle(subtitle).build());
        if (!subs.isEmpty()) mb.setSubtitleConfigurations(subs);
        Diag.log("native-player", "offline " + id + " ext=" + item.optString("ext", "")
                + " subs=" + subs.size() + " start=" + (startPosMs / 1000) + "s");
        return mb.build();
    }

    private MediaItem buildStreamMediaItem(String json) throws Exception {
        JSONObject o = new JSONObject(json == null || json.isEmpty() ? "{}" : json);
        String url = o.optString("url", "");
        if (!url.startsWith("http://") && !url.startsWith("https://") && !url.startsWith("file://")) {
            return null;
        }
        title = o.optString("title", "Vídeo");
        subtitle = o.optString("subtitle", "");
        double posSec = o.optDouble("pos", 0.0);
        if (Double.isNaN(posSec) || posSec < 0) posSec = 0;
        startPosMs = (long) (posSec * 1000.0);
        List<MediaItem.SubtitleConfiguration> subs = new ArrayList<>();
        JSONArray arr = o.optJSONArray("subs");
        boolean defaultAssigned = false;
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.optJSONObject(i);
                if (s == null) continue;
                String su = s.optString("url", "");
                if (su.isEmpty()) continue;
                String lang = normalizeLang(s.optString("lang", "und"));
                boolean pt = lang.toLowerCase(Locale.US).startsWith("pt");
                MediaItem.SubtitleConfiguration.Builder sb = new MediaItem.SubtitleConfiguration.Builder(Uri.parse(su))
                        .setMimeType(s.optString("mime", MimeTypes.TEXT_VTT))
                        .setLanguage(lang)
                        .setLabel(s.optString("label", "Legenda"));
                if (pt && !defaultAssigned) {
                    sb.setSelectionFlags(C.SELECTION_FLAG_DEFAULT);
                    defaultAssigned = true;
                }
                subs.add(sb.build());
            }
        }
        MediaItem.Builder mb = new MediaItem.Builder()
                .setUri(url)
                .setMediaMetadata(new com.google.android.exoplayer2.MediaMetadata.Builder()
                        .setTitle(title).setSubtitle(subtitle).build());
        if (!subs.isEmpty()) mb.setSubtitleConfigurations(subs);
        Diag.log("native-player", "stream " + (url.startsWith("http://127.0.0.1") ? "local" : "remoto")
                + " subs=" + subs.size() + " start=" + (startPosMs / 1000) + "s");
        return mb.build();
    }

    private static String normalizeLang(String lang) {
        if (lang == null || lang.trim().isEmpty() || "und".equalsIgnoreCase(lang)) return "und";
        return lang.trim();
    }

    // ------------------------------------------------------------------
    // Interface (construída em código para não depender de recursos do ExoPlayer-UI)
    // ------------------------------------------------------------------

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private TextView textButton(String text, int textSizeSp) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSizeSp);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(14), dp(8), dp(14), dp(8));
        t.setBackgroundResource(R.drawable.bg_player_btn);
        t.setClickable(true);
        t.setFocusable(true);
        t.setAllCaps(false);
        return t;
    }

    private void buildUi() {
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.setClickable(true);
        root.setOnClickListener(v -> toggleControls());

        aspectFrame = new AspectRatioFrameLayout(this);
        aspectFrame.setAspectRatio(videoAspect);
        aspectFrame.setResizeMode(resizeMode);
        aspectFrame.setBackgroundColor(Color.BLACK);
        FrameLayout.LayoutParams afLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        afLp.gravity = Gravity.CENTER;
        root.addView(aspectFrame, afLp);

        surfaceView = new SurfaceView(this);
        aspectFrame.addView(surfaceView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        subtitleView = new TextView(this);
        subtitleView.setTextColor(Color.WHITE);
        subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        subtitleView.setGravity(Gravity.CENTER);
        subtitleView.setShadowLayer(5f, 0f, 2f, Color.BLACK);
        subtitleView.setPadding(dp(8), dp(4), dp(8), dp(4));
        subtitleView.setVisibility(View.GONE);
        FrameLayout.LayoutParams subLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        subLp.leftMargin = dp(24);
        subLp.rightMargin = dp(24);
        subLp.bottomMargin = dp(104);
        root.addView(subtitleView, subLp);

        loading = new ProgressBar(this, null, android.R.attr.progressBarStyleLarge);
        loading.setIndeterminate(true);
        if (Build.VERSION.SDK_INT >= 21) loading.setIndeterminateTintList(ColorStateList.valueOf(Color.WHITE));
        FrameLayout.LayoutParams loadLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        loadLp.gravity = Gravity.CENTER;
        root.addView(loading, loadLp);

        controls = new FrameLayout(this);
        root.addView(controls, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Barra superior: voltar, título, PiP
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.argb(160, 0, 0, 0));
        topBar.setPadding(dp(10), dp(8), dp(10), dp(8));
        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        topLp.gravity = Gravity.TOP;
        controls.addView(topBar, topLp);

        TextView backBtn = textButton("‹ Voltar", 14);
        backBtn.setOnClickListener(v -> finish());
        topBar.addView(backBtn);
        titleView = new TextView(this);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setSingleLine(true);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        titleView.setPadding(dp(10), 0, dp(10), 0);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        topBar.addView(titleView, titleLp);
        titleView.setText(subtitle.isEmpty() ? title : title + " · " + subtitle);

        pipBtn = textButton("PiP", 14);
        pipBtn.setVisibility(Build.VERSION.SDK_INT >= 26 ? View.VISIBLE : View.GONE);
        pipBtn.setOnClickListener(v -> enterPipMode());
        topBar.addView(pipBtn);

        // Controles centrais: -10 s, play/pause, +10 s
        LinearLayout centerBar = new LinearLayout(this);
        centerBar.setOrientation(LinearLayout.HORIZONTAL);
        centerBar.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams centerLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        centerLp.gravity = Gravity.CENTER;
        controls.addView(centerBar, centerLp);

        TextView rewBtn = textButton("−10 s", 16);
        rewBtn.setOnClickListener(v -> seekBy(-10000));
        centerBar.addView(rewBtn);
        playBtn = new ImageButton(this);
        playBtn.setImageResource(R.drawable.ic_player_play);
        playBtn.setBackgroundResource(R.drawable.bg_player_btn);
        playBtn.setScaleType(ImageView.ScaleType.FIT_CENTER);
        playBtn.setContentDescription("Reproduzir/Pausar");
        playBtn.setPadding(dp(16), dp(16), dp(16), dp(16));
        LinearLayout.LayoutParams playLp = new LinearLayout.LayoutParams(dp(84), dp(84));
        playLp.leftMargin = dp(18);
        playLp.rightMargin = dp(18);
        centerBar.addView(playBtn, playLp);
        playBtn.setOnClickListener(v -> togglePlay());
        TextView fwdBtn = textButton("+10 s", 16);
        fwdBtn.setOnClickListener(v -> seekBy(10000));
        centerBar.addView(fwdBtn);

        // Barra inferior: tempo, barra de progresso e opções
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.VERTICAL);
        bottomBar.setBackgroundColor(Color.argb(170, 0, 0, 0));
        bottomBar.setPadding(dp(14), dp(8), dp(14), dp(10));
        FrameLayout.LayoutParams bottomLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bottomLp.gravity = Gravity.BOTTOM;
        controls.addView(bottomBar, bottomLp);

        LinearLayout seekRow = new LinearLayout(this);
        seekRow.setOrientation(LinearLayout.HORIZONTAL);
        seekRow.setGravity(Gravity.CENTER_VERTICAL);
        bottomBar.addView(seekRow, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        timeCur = new TextView(this);
        timeCur.setTextColor(Color.WHITE);
        timeCur.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        timeCur.setText("0:00");
        timeCur.setMinWidth(dp(46));
        seekRow.addView(timeCur);
        seekBar = new SeekBar(this);
        seekBar.setMax(1000);
        if (Build.VERSION.SDK_INT >= 21) {
            int accent = getResources().getColor(R.color.accent);
            seekBar.setProgressTintList(ColorStateList.valueOf(accent));
            seekBar.setThumbTintList(ColorStateList.valueOf(accent));
        }
        LinearLayout.LayoutParams seekLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        seekLp.leftMargin = dp(6);
        seekLp.rightMargin = dp(6);
        seekRow.addView(seekBar, seekLp);
        timeDur = new TextView(this);
        timeDur.setTextColor(Color.WHITE);
        timeDur.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        timeDur.setText("0:00");
        timeDur.setGravity(Gravity.END);
        timeDur.setMinWidth(dp(46));
        seekRow.addView(timeDur);

        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar s, int progress, boolean fromUser) {
                if (fromUser) {
                    long dur = safeDuration();
                    long pos = (long) ((dur > 0 ? dur : savedDurMs) * (progress / 1000.0));
                    timeCur.setText(fmtTime(pos));
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar s) {
                scrubbing = true;
                showControls();
            }

            @Override
            public void onStopTrackingTouch(SeekBar s) {
                scrubbing = false;
                if (player != null) {
                    long dur = safeDuration();
                    long pos = (long) (dur * (s.getProgress() / 1000.0));
                    player.seekTo(Math.max(0, pos));
                    ended = false;
                    updateTransportUi();
                    updateSessionAndService(true);
                }
                showControls();
            }
        });

        LinearLayout optionsRow = new LinearLayout(this);
        optionsRow.setOrientation(LinearLayout.HORIZONTAL);
        optionsRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams optRowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        optRowLp.topMargin = dp(6);
        bottomBar.addView(optionsRow, optRowLp);

        audioBtn = textButton("Áudio", 12);
        subsBtn = textButton("Legendas", 12);
        speedBtn = textButton("1×", 12);
        fitBtn = textButton("Ajustar", 12);
        LinearLayout.LayoutParams optLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        optLp.leftMargin = dp(3);
        optLp.rightMargin = dp(3);
        optionsRow.addView(audioBtn, optLp);
        optionsRow.addView(subsBtn, new LinearLayout.LayoutParams(optLp));
        optionsRow.addView(speedBtn, new LinearLayout.LayoutParams(optLp));
        optionsRow.addView(fitBtn, new LinearLayout.LayoutParams(optLp));
        audioBtn.setOnClickListener(v -> showAudioDialog());
        subsBtn.setOnClickListener(v -> showSubtitleDialog());
        speedBtn.setOnClickListener(v -> cycleSpeed());
        fitBtn.setOnClickListener(v -> toggleFit());

        // Overlay de erro (por cima de tudo)
        errorOverlay = new LinearLayout(this);
        errorOverlay.setOrientation(LinearLayout.VERTICAL);
        errorOverlay.setGravity(Gravity.CENTER);
        errorOverlay.setBackgroundColor(Color.argb(235, 0, 0, 0));
        errorOverlay.setPadding(dp(28), dp(24), dp(28), dp(24));
        errorOverlay.setVisibility(View.GONE);
        root.addView(errorOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        errorText = new TextView(this);
        errorText.setTextColor(Color.WHITE);
        errorText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        errorText.setGravity(Gravity.CENTER);
        errorText.setLineSpacing(dp(3), 1f);
        errorOverlay.addView(errorText, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        errorButton = textButton("Voltar", 15);
        errorButton.setBackgroundResource(R.drawable.bg_btn_primary);
        errorButton.setTextColor(Color.parseColor("#0A0A0D"));
        errorButton.setOnClickListener(v -> finish());
        LinearLayout.LayoutParams errBtnLp = new LinearLayout.LayoutParams(dp(160), ViewGroup.LayoutParams.WRAP_CONTENT);
        errBtnLp.topMargin = dp(18);
        errBtnLp.gravity = Gravity.CENTER_HORIZONTAL;
        errorOverlay.addView(errorButton, errBtnLp);

        setContentView(root);
    }

    private void buildPlayer(MediaItem mediaItem) {
        trackSelector = new DefaultTrackSelector(this);
        TrackSelectionParameters params = new TrackSelectionParameters.Builder(this)
                .setPreferredAudioLanguages("pt-br", "pt", "por")
                .setPreferredTextLanguages("pt-br", "pt", "por")
                .setSelectUndeterminedTextLanguage(false)
                .build();
        trackSelector.setParameters(params);

        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.CONTENT_TYPE_MOVIE)
                .build();
        try {
            player = new ExoPlayer.Builder(this)
                    .setTrackSelector(trackSelector)
                    .setAudioAttributes(attrs, true)
                    .setHandleAudioBecomingNoisy(true)
                    .build();
        } catch (Throwable t) {
            Diag.log("native-player", "falha ao criar o ExoPlayer: " + t);
            showError("O player nativo não está disponível neste aparelho (" + t.getClass().getSimpleName() + ").");
            return;
        }
        try {
            player.setWakeMode(C.WAKE_MODE_LOCAL);
        } catch (Throwable ignore) { }
        player.setVideoSurfaceView(surfaceView);
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (released) return;
                if (state == Player.STATE_BUFFERING) {
                    if (!errorShown && !ended) loading.setVisibility(View.VISIBLE);
                } else if (state == Player.STATE_READY) {
                    loading.setVisibility(View.GONE);
                    if (!errorShown) hideError();
                } else if (state == Player.STATE_ENDED) {
                    loading.setVisibility(View.GONE);
                    ended = true;
                    saveOfflineProgress(true);
                    updateTransportUi();
                    updatePipParams();
                    updateSessionAndService(true);
                    showControls();
                    Diag.log("native-player", "fim da reprodução");
                }
            }

            @Override
            public void onIsPlayingChanged(boolean playing) {
                if (released) return;
                updateTransportUi();
                updatePipParams();
                updateSessionAndService(true);
                if (playing) {
                    if (!controlsVisible) loading.setVisibility(View.GONE);
                    scheduleHideControls();
                } else {
                    handler.removeCallbacks(hideControls);
                    if (!errorShown && !ended) loading.setVisibility(View.GONE);
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                if (released) return;
                loading.setVisibility(View.GONE);
                String msg = describeError(error);
                Diag.log("native-player", "erro " + error.getErrorCodeName() + ": " + error.getMessage());
                saveOfflineProgress(false);
                showError(msg);
                updateSessionAndService(true);
            }

            @Override
            public void onVideoSizeChanged(VideoSize size) {
                if (size == null || size.width <= 0 || size.height <= 0) return;
                float ratio = (size.width * Math.max(0.01f, size.pixelWidthHeightRatio)) / (float) size.height;
                if (ratio > 0.2f && ratio < 5f) {
                    videoAspect = ratio;
                    aspectFrame.setAspectRatio(ratio);
                    updatePipParams();
                }
            }

            @Override
            public void onCues(List<Cue> cues) {
                if (released) return;
                if (cues == null || cues.isEmpty()) {
                    subtitleView.setText("");
                    subtitleView.setVisibility(View.GONE);
                    return;
                }
                StringBuilder sb = new StringBuilder();
                for (Cue cue : cues) {
                    if (cue == null || cue.text == null) continue;
                    if (sb.length() > 0) sb.append('\n');
                    sb.append(cue.text);
                }
                if (sb.length() == 0) {
                    subtitleView.setVisibility(View.GONE);
                } else {
                    subtitleView.setText(sb.toString());
                    subtitleView.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onTracksChanged(TrackGroupArray trackGroups, TrackSelectionArray selections) {
                updateTrackButtons();
            }
        });
        player.setMediaItem(mediaItem, Math.max(0L, startPosMs));
        player.prepare();
        player.setPlayWhenReady(true);
        loading.setVisibility(View.VISIBLE);
        updateTrackButtons();
        updateTransportUi();
        updatePipParams();
    }

    private String describeError(PlaybackException error) {
        if (error == null) return "Não foi possível reproduzir este arquivo.";
        int code = error.errorCode;
        switch (code) {
            case PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED:
            case PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES:
            case PlaybackException.ERROR_CODE_DECODER_INIT_FAILED:
            case PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED:
            case PlaybackException.ERROR_CODE_DECODING_FAILED:
            case PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED:
            case PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED:
                return "O aparelho não conseguiu reproduzir este arquivo (" + error.getErrorCodeName()
                        + "). O codec/contêiner não é compatível com este celular — tente outra fonte (MP4 H.264/AAC) ou o player do navegador.";
            case PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND:
                return "O arquivo não foi encontrado no celular. Ele pode ter sido excluído — volte à aba Baixados e baixe novamente.";
            case PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED:
            case PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT:
            case PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS:
            case PlaybackException.ERROR_CODE_IO_UNSPECIFIED:
                return "Não foi possível ler o vídeo agora (" + error.getErrorCodeName()
                        + "). Verifique a conexão/peers ou tente novamente.";
            default:
                return "Não foi possível reproduzir este vídeo (" + error.getErrorCodeName() + "). Tente outra fonte.";
        }
    }

    private void showError(String message) {
        errorShown = true;
        ended = false;
        loading.setVisibility(View.GONE);
        errorText.setText(message);
        errorOverlay.setVisibility(View.VISIBLE);
        controls.setVisibility(View.GONE);
        controlsVisible = false;
        handler.removeCallbacks(hideControls);
        try {
            if (player != null) player.setPlayWhenReady(false);
        } catch (Throwable ignore) { }
        updatePipParams();
    }

    private void hideError() {
        errorShown = false;
        errorOverlay.setVisibility(View.GONE);
        updatePipParams();
        if (!isPip) showControls();
    }

    private void updateTrackButtons() {
        if (player == null) return;
        try {
            int audio = countTracks(C.TRACK_TYPE_AUDIO);
            int text = countTracks(C.TRACK_TYPE_TEXT);
            audioBtn.setEnabled(audio > 0);
            audioBtn.setAlpha(audio > 0 ? 1f : 0.45f);
            subsBtn.setEnabled(text > 0);
            subsBtn.setAlpha(text > 0 ? 1f : 0.45f);
        } catch (Throwable ignore) { }
    }

    private int countTracks(int wantedType) {
        int count = 0;
        if (player == null) return 0;
        TrackGroupArray groups = player.getCurrentTrackGroups();
        for (int g = 0; g < groups.length; g++) {
            TrackGroup tg = groups.get(g);
            if (tg.length > 0 && trackTypeOf(tg.getFormat(0)) == wantedType) count += tg.length;
        }
        return count;
    }

    private static int trackTypeOf(Format f) {
        if (f == null) return C.TRACK_TYPE_UNKNOWN;
        try {
            int t = MimeTypes.getTrackType(f.sampleMimeType);
            if (t != C.TRACK_TYPE_UNKNOWN) return t;
        } catch (Throwable ignore) { }
        if (f.sampleMimeType != null) {
            if (f.sampleMimeType.startsWith("audio/")) return C.TRACK_TYPE_AUDIO;
            if (f.sampleMimeType.startsWith("video/")) return C.TRACK_TYPE_VIDEO;
            if (f.sampleMimeType.startsWith("text/") || f.sampleMimeType.contains("subrip") || f.sampleMimeType.contains("ssa")) return C.TRACK_TYPE_TEXT;
        }
        return C.TRACK_TYPE_UNKNOWN;
    }

    // ------------------------------------------------------------------
    // Controles
    // ------------------------------------------------------------------

    private final Runnable hideControls = new Runnable() {
        @Override
        public void run() {
            if (isPip || scrubbing) return;
            if (player != null && player.isPlaying() && !errorShown) {
                controls.setVisibility(View.GONE);
                controlsVisible = false;
                if (Build.VERSION.SDK_INT >= 30) {
                    try { getWindow().getInsetsController().hide(WindowInsets.Type.systemBars()); } catch (Throwable ignore) { }
                }
            }
        }
    };

    private void scheduleHideControls() {
        handler.removeCallbacks(hideControls);
        if (isPip) return;
        handler.postDelayed(hideControls, 4200);
    }

    private void showControls() {
        if (isPip || errorShown) return;
        controls.setVisibility(View.VISIBLE);
        controlsVisible = true;
        if (Build.VERSION.SDK_INT >= 30) {
            try { applyImmersive(true); } catch (Throwable ignore) { }
        }
        scheduleHideControls();
    }

    private void toggleControls() {
        if (isPip || errorShown) return;
        if (controlsVisible) {
            controls.setVisibility(View.GONE);
            controlsVisible = false;
            handler.removeCallbacks(hideControls);
        } else {
            showControls();
        }
    }

    private void togglePlay() {
        if (player == null || errorShown) return;
        if (ended || player.getPlaybackState() == Player.STATE_ENDED) {
            player.seekTo(0);
            ended = false;
        }
        boolean play = !player.getPlayWhenReady();
        player.setPlayWhenReady(play);
        updateTransportUi();
        updatePipParams();
        updateSessionAndService(true);
        showControls();
    }

    private void seekBy(long deltaMs) {
        if (player == null || errorShown) return;
        long dur = safeDuration();
        long target = Math.max(0, player.getCurrentPosition() + deltaMs);
        if (dur > 0) target = Math.min(dur, target);
        player.seekTo(target);
        ended = false;
        updateTransportUi();
        updateSessionAndService(true);
        showControls();
    }

    private void cycleSpeed() {
        if (player == null) return;
        speedIndex = (speedIndex + 1) % SPEEDS.length;
        float sp = SPEEDS[speedIndex];
        player.setPlaybackSpeed(sp);
        speedBtn.setText(formatSpeed(sp));
        showControls();
    }

    private static String formatSpeed(float sp) {
        if (Math.abs(sp - Math.round(sp)) < 0.001f) return ((int) Math.round(sp)) + "×";
        String s = String.format(Locale.US, "%.2f", sp);
        while (s.endsWith("0")) s = s.substring(0, s.length() - 1);
        if (s.endsWith(".")) s = s.substring(0, s.length() - 1);
        return s + "×";
    }

    private void toggleFit() {
        resizeMode = resizeMode == AspectRatioFrameLayout.RESIZE_MODE_FIT
                ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                : AspectRatioFrameLayout.RESIZE_MODE_FIT;
        aspectFrame.setResizeMode(resizeMode);
        fitBtn.setText(resizeMode == AspectRatioFrameLayout.RESIZE_MODE_FIT ? "Ajustar" : "Preencher");
        showControls();
    }

    private long safeDuration() {
        if (player == null) return savedDurMs;
        long d = player.getDuration();
        if (d == C.TIME_UNSET || d < 0) d = savedDurMs;
        return Math.max(0, d);
    }

    private void updateTransportUi() {
        if (player == null) return;
        boolean playing = player.getPlayWhenReady() && !ended && !errorShown;
        playBtn.setImageResource(playing ? R.drawable.ic_player_pause : R.drawable.ic_player_play);
    }

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (released) return;
            try {
                if (player != null && !errorShown) {
                    long dur = safeDuration();
                    long pos = ended ? dur : player.getCurrentPosition();
                    if (pos < 0) pos = 0;
                    if (dur > 0) {
                        timeDur.setText(fmtTime(dur));
                        if (!scrubbing) {
                            seekBar.setProgress((int) Math.max(0, Math.min(1000, Math.round(pos * 1000.0 / dur))));
                            timeCur.setText(fmtTime(pos));
                        }
                    } else {
                        timeCur.setText(fmtTime(pos));
                    }
                    long now = System.currentTimeMillis();
                    if (isOffline && player.isPlaying() && !ended && now - lastSavedAt >= 5000) {
                        saveOfflineProgress(false);
                    }
                    updateSessionAndService(false);
                }
            } catch (Throwable ignore) { }
            handler.postDelayed(this, 500);
        }
    };

    private static String fmtTime(long ms) {
        long total = Math.max(0, ms) / 1000;
        long h = total / 3600;
        long m = (total % 3600) / 60;
        long s = total % 60;
        if (h > 0) return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        return String.format(Locale.US, "%d:%02d", m, s);
    }

    // ------------------------------------------------------------------
    // Faixas de áudio e legendas
    // ------------------------------------------------------------------

    private static final class TrackOption {
        TrackGroup group;
        int trackIndex;
        String label;
    }

    private List<TrackOption> collectTracks(int wantedType) {
        List<TrackOption> out = new ArrayList<>();
        if (player == null) return out;
        TrackGroupArray groups = player.getCurrentTrackGroups();
        int number = 0;
        for (int g = 0; g < groups.length; g++) {
            TrackGroup tg = groups.get(g);
            if (tg.length == 0) continue;
            if (trackTypeOf(tg.getFormat(0)) != wantedType) continue;
            for (int t = 0; t < tg.length; t++) {
                number++;
                Format f = tg.getFormat(t);
                TrackOption o = new TrackOption();
                o.group = tg;
                o.trackIndex = t;
                o.label = describeFormat(f, wantedType, number);
                out.add(o);
            }
        }
        return out;
    }

    private static String describeFormat(Format f, int type, int number) {
        String lang = f.language == null ? "" : f.language.trim();
        StringBuilder sb = new StringBuilder();
        if (f.label != null && !f.label.trim().isEmpty()) {
            sb.append(f.label.trim());
        } else {
            String langLabel = languageLabel(lang);
            sb.append(langLabel.isEmpty() ? (type == C.TRACK_TYPE_AUDIO ? "Áudio " : "Legenda ") + number : langLabel);
        }
        if (type == C.TRACK_TYPE_AUDIO) {
            String codec = codecName(f.sampleMimeType);
            if (!codec.isEmpty()) sb.append(" · ").append(codec);
            if (f.channelCount > 0) sb.append(f.channelCount == 1 ? " · mono" : (f.channelCount == 2 ? " · estéreo" : " · " + f.channelCount + "ch"));
        } else if ((f.selectionFlags & C.SELECTION_FLAG_FORCED) != 0) {
            sb.append(" · forçada");
        }
        return sb.toString();
    }

    private static String codecName(String mime) {
        if (mime == null) return "";
        String m = mime.toLowerCase(Locale.US);
        if (m.contains("ac-3") || m.contains("ac3")) return "Dolby Digital";
        if (m.contains("eac3") || m.contains("ec-3")) return "Dolby Digital+";
        if (m.contains("ac-4") || m.contains("ac4")) return "Dolby AC-4";
        if (m.contains("truehd")) return "Dolby TrueHD";
        if (m.contains("dts")) return "DTS";
        if (m.contains("aac")) return "AAC";
        if (m.contains("opus")) return "Opus";
        if (m.contains("vorbis")) return "Vorbis";
        if (m.contains("mpeg")) return "MP3";
        if (m.contains("flac")) return "FLAC";
        if (m.contains("pcm")) return "PCM";
        int slash = m.lastIndexOf('/');
        return slash >= 0 ? m.substring(slash + 1) : m;
    }

    private static String languageLabel(String lang) {
        if (lang == null) return "";
        String l = lang.toLowerCase(Locale.US);
        if (l.startsWith("pt-br") || l.equals("pob") || l.equals("ptbr")) return "Português (BR)";
        if (l.startsWith("pt") || l.equals("por")) return "Português";
        if (l.startsWith("en") || l.equals("eng")) return "Inglês";
        if (l.startsWith("es") || l.equals("spa") || l.equals("esp")) return "Espanhol";
        if (l.startsWith("fr") || l.equals("fre") || l.equals("fra")) return "Francês";
        if (l.startsWith("de") || l.equals("ger") || l.equals("deu")) return "Alemão";
        if (l.startsWith("ja") || l.equals("jpn")) return "Japonês";
        if (l.startsWith("ko") || l.equals("kor")) return "Coreano";
        if (l.startsWith("zh") || l.equals("chi") || l.equals("zho")) return "Chinês";
        if (l.startsWith("it") || l.equals("ita")) return "Italiano";
        if (l.startsWith("ru") || l.equals("rus")) return "Russo";
        if (l.isEmpty() || l.equals("und")) return "";
        return lang;
    }

    private void applyTrackOverride(int type, TrackGroup group, int trackIndex, boolean disable, boolean clearOnly) {
        if (player == null) return;
        try {
            TrackSelectionParameters cur = player.getTrackSelectionParameters();
            TrackSelectionOverrides.Builder ob = cur.trackSelectionOverrides.buildUpon();
            Set<Integer> disabled = new HashSet<Integer>(cur.disabledTrackTypes);
            disabled.remove(type);
            if (disable) {
                ob.clearOverridesOfType(type);
                disabled.add(type);
            } else if (clearOnly) {
                ob.clearOverridesOfType(type);
            } else {
                ob.setOverrideForType(new TrackSelectionOverrides.TrackSelectionOverride(
                        group, Collections.singletonList(trackIndex)));
            }
            player.setTrackSelectionParameters(cur.buildUpon()
                    .setTrackSelectionOverrides(ob.build())
                    .setDisabledTrackTypes(disabled)
                    .build());
        } catch (Throwable t) {
            Diag.log("native-player", "falha ao trocar faixa: " + t);
        }
    }

    private void showAudioDialog() {
        final List<TrackOption> options = collectTracks(C.TRACK_TYPE_AUDIO);
        if (options.isEmpty() || errorShown) {
            Toast.makeText(this, "Este vídeo não tem outras faixas de áudio.", Toast.LENGTH_SHORT).show();
            return;
        }
        final String[] labels = new String[options.size() + 1];
        labels[0] = "Automático (preferir português)";
        for (int i = 0; i < options.size(); i++) labels[i + 1] = options.get(i).label;
        final AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Faixa de áudio")
                .setSingleChoiceItems(labels, -1, null)
                .setNegativeButton("Fechar", null)
                .create();
        dialog.setOnShowListener(d -> dialog.getListView().setOnItemClickListener((parent, view, position, id) -> {
            if (position == 0) {
                applyTrackOverride(C.TRACK_TYPE_AUDIO, null, -1, false, true);
                Toast.makeText(this, "Áudio automático (preferindo português)", Toast.LENGTH_SHORT).show();
            } else {
                TrackOption o = options.get(position - 1);
                applyTrackOverride(C.TRACK_TYPE_AUDIO, o.group, o.trackIndex, false, false);
                Toast.makeText(this, "Áudio: " + o.label, Toast.LENGTH_SHORT).show();
            }
            dialog.dismiss();
            showControls();
        }));
        dialog.show();
        showControls();
    }

    private void showSubtitleDialog() {
        final List<TrackOption> options = collectTracks(C.TRACK_TYPE_TEXT);
        if (errorShown) return;
        final String[] labels = new String[options.size() + 2];
        labels[0] = "Desligada";
        labels[1] = "Automática (português quando houver)";
        for (int i = 0; i < options.size(); i++) labels[i + 2] = options.get(i).label;
        final AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Legendas")
                .setSingleChoiceItems(labels, -1, null)
                .setNegativeButton("Fechar", null)
                .create();
        dialog.setOnShowListener(d -> dialog.getListView().setOnItemClickListener((parent, view, position, id) -> {
            if (position == 0) {
                applyTrackOverride(C.TRACK_TYPE_TEXT, null, -1, true, false);
                Toast.makeText(this, "Legendas desligadas", Toast.LENGTH_SHORT).show();
            } else if (position == 1) {
                applyTrackOverride(C.TRACK_TYPE_TEXT, null, -1, false, true);
                Toast.makeText(this, "Legendas automáticas", Toast.LENGTH_SHORT).show();
            } else {
                TrackOption o = options.get(position - 2);
                applyTrackOverride(C.TRACK_TYPE_TEXT, o.group, o.trackIndex, false, false);
                Toast.makeText(this, "Legenda: " + o.label, Toast.LENGTH_SHORT).show();
            }
            dialog.dismiss();
            showControls();
        }));
        if (options.isEmpty()) {
            Toast.makeText(this, "Nenhuma legenda encontrada neste arquivo.", Toast.LENGTH_SHORT).show();
        }
        dialog.show();
        showControls();
    }

    // ------------------------------------------------------------------
    // Picture-in-Picture + áudio em segundo plano
    // ------------------------------------------------------------------

    /** Proporção segura para o PiP (o Android exige algo entre ~1:2,39 e 2,39:1). */
    private Rational pipRational() {
        float ratio = Math.max(0.42f, Math.min(2.39f, videoAspect));
        return new Rational(Math.max(1, Math.round(ratio * 1000f)), 1000);
    }

    private void updatePipParams() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder()
                    .setAspectRatio(pipRational());
            if (Build.VERSION.SDK_INT >= 31) {
                boolean canAuto = player != null && player.isPlaying() && !ended && !errorShown;
                b.setAutoEnterEnabled(canAuto);
                b.setSeamlessResizeEnabled(true);
            }
            setPictureInPictureParams(b.build());
        } catch (Throwable ignore) { }
    }

    private void enterPipMode() {
        if (Build.VERSION.SDK_INT < 26) return;
        if (player == null || errorShown) return;
        try {
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder()
                    .setAspectRatio(pipRational());
            if (Build.VERSION.SDK_INT >= 31) {
                b.setAutoEnterEnabled(true);
                b.setSeamlessResizeEnabled(true);
            }
            boolean ok = enterPictureInPictureMode(b.build());
            Diag.log("native-player", "PiP solicitado: " + ok);
        } catch (Throwable t) {
            Diag.log("native-player", "PiP indisponível: " + t);
            Toast.makeText(this, "Picture-in-Picture não disponível neste aparelho.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (player == null || errorShown || ended || !player.isPlaying() || isPip) return;
        if (Build.VERSION.SDK_INT >= 31) {
            // Android 12+: o sistema entra sozinho no PiP (setAutoEnterEnabled); só
            // garantimos que o parâmetro reflita o estado atual de reprodução.
            updatePipParams();
            return;
        }
        // Android 8–11: entra no PiP manualmente ao apertar Início/Recentar.
        if (Build.VERSION.SDK_INT >= 26) enterPipMode();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPictureInPicture, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPictureInPicture, newConfig);
        isPip = inPictureInPicture;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) subtitleView.getLayoutParams();
        if (isPip) {
            controls.setVisibility(View.GONE);
            controlsVisible = false;
            handler.removeCallbacks(hideControls);
            lp.bottomMargin = dp(8);
            pipBtn.setVisibility(View.GONE);
        } else {
            lp.bottomMargin = dp(104);
            pipBtn.setVisibility(Build.VERSION.SDK_INT >= 26 ? View.VISIBLE : View.GONE);
            applyImmersive(true);
            if (!errorShown) showControls();
        }
        subtitleView.setLayoutParams(lp);
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                PictureInPictureParams.Builder b = new PictureInPictureParams.Builder()
                        .setAspectRatio(pipRational());
                if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(!isPip && player != null && player.isPlaying() && !errorShown && !ended);
                setPictureInPictureParams(b.build());
            } catch (Throwable ignore) { }
        }
    }

    // ------------------------------------------------------------------
    // Sessão de mídia / serviço de reprodução
    // ------------------------------------------------------------------

    private void setupMediaSession() {
        try {
            mediaSession = new MediaSession(this, "EmmanFlixNativePlayer");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    if (player != null) {
                        if (ended) { player.seekTo(0); ended = false; }
                        player.setPlayWhenReady(true);
                    }
                }

                @Override
                public void onPause() {
                    if (player != null) player.setPlayWhenReady(false);
                }

                @Override
                public void onStop() {
                    finish();
                }

                @Override
                public void onSeekTo(long pos) {
                    if (player != null) player.seekTo(Math.max(0, pos));
                    ended = false;
                }
            });
            mediaSession.setActive(true);
            MediaMetadata.Builder md = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title);
            if (!subtitle.isEmpty()) md.putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, subtitle);
            mediaSession.setMetadata(md.build());
            updateSessionAndService(true);
        } catch (Throwable t) {
            Diag.log("native-player", "sessão de mídia indisponível: " + t);
        }
    }

    private void updateSessionAndService(boolean force) {
        if (player == null) return;
        long now = System.currentTimeMillis();
        if (!force && now - lastNotifAt < 950) return;
        lastNotifAt = now;
        try {
            boolean playing = !errorShown && !ended && player.getPlayWhenReady();
            long pos = ended ? safeDuration() : Math.max(0, player.getCurrentPosition());
            long dur = safeDuration();
            int pbState;
            if (errorShown) pbState = PlaybackState.STATE_ERROR;
            else if (ended || player.getPlaybackState() == Player.STATE_ENDED) pbState = PlaybackState.STATE_STOPPED;
            else if (player.getPlaybackState() == Player.STATE_BUFFERING) pbState = playing ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED;
            else pbState = playing ? (player.isPlaying() ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_BUFFERING) : PlaybackState.STATE_PAUSED;
            if (mediaSession != null) {
                PlaybackState.Builder b = new PlaybackState.Builder()
                        .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SEEK_TO
                                | PlaybackState.ACTION_STOP | PlaybackState.ACTION_REWIND
                                | PlaybackState.ACTION_FAST_FORWARD)
                        .setState(pbState, pos, playing ? 1f : 0f);
                mediaSession.setPlaybackState(b.build());
            }
            boolean buffering = !errorShown && !ended && player.getPlaybackState() == Player.STATE_BUFFERING;
            PlaybackService.show(this, playbackController, title, subtitle, playing, pos, dur, buffering,
                    mediaSession != null ? mediaSession.getSessionToken() : null);
        } catch (Throwable t) {
            Diag.log("native-player", "falha ao atualizar a notificação: " + t);
        }
    }

    // ------------------------------------------------------------------
    // Progresso, ciclo de vida e imersivo
    // ------------------------------------------------------------------

    private void saveOfflineProgress(boolean finished) {
        if (!isOffline || offlineId == null || player == null) return;
        OfflineManager om = EngineHolder.offline;
        if (om == null) return;
        try {
            long posMs = Math.max(0, player.getCurrentPosition());
            long durMs = safeDuration();
            if (durMs <= 0) durMs = savedDurMs;
            JSONObject data = new JSONObject();
            data.put("id", offlineId);
            data.put("pos", posMs / 1000.0);
            data.put("dur", durMs / 1000.0);
            data.put("finished", finished || ended);
            om.saveProgress(data);
            lastSavedAt = System.currentTimeMillis();
        } catch (Throwable ignore) { }
    }

    private void applyImmersive(boolean on) {
        Window w = getWindow();
        if (on) {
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
        } else if (Build.VERSION.SDK_INT < 30) {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && !isPip) applyImmersive(true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!isPip) applyImmersive(true);
        if (player != null && !released) updateSessionAndService(true);
    }

    @Override
    protected void onPause() {
        // Continua tocando (PiP / áudio em segundo plano); o progresso é salvo aqui.
        saveOfflineProgress(false);
        super.onPause();
    }

    @Override
    protected void onStop() {
        saveOfflineProgress(false);
        super.onStop();
    }

    @Override
    public void onBackPressed() {
        if (isPip) {
            finish();
            return;
        }
        finish();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // notificação de reprodução traz o player de volta para frente
    }

    @Override
    protected void onDestroy() {
        Diag.log("native-player", "onDestroy");
        released = true;
        handler.removeCallbacksAndMessages(null);
        try { saveOfflineProgress(false); } catch (Throwable ignore) { }
        try { PlaybackService.hide(this); } catch (Throwable ignore) { }
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
                mediaSession = null;
            }
        } catch (Throwable ignore) { }
        try {
            if (player != null) {
                player.setVideoSurfaceView(null);
                player.release();
                player = null;
            }
        } catch (Throwable ignore) { }
        if (!isOffline) {
            EngineHolder.playerActive = false;
            try {
                boolean offlineWork = EngineHolder.offline != null && EngineHolder.offline.hasActiveWork();
                TorrentEngine eng = EngineHolder.engine;
                if (eng != null && !EngineHolder.appVisible && !offlineWork) {
                    eng.setForeground(false);
                }
                if (!offlineWork && EngineHolder.activity() == null) {
                    EngineHolder.shutdownIfDetached();
                }
            } catch (Throwable ignore) { }
        }
        super.onDestroy();
    }

    // ------------------------------------------------------------------
    // Layout que mantém a proporção do vídeo (fit/preencher)
    // ------------------------------------------------------------------

    public static final class AspectRatioFrameLayout extends FrameLayout {
        static final int RESIZE_MODE_FIT = 0;
        static final int RESIZE_MODE_ZOOM = 1;
        private float aspectRatio = 16f / 9f;
        private int resizeMode = RESIZE_MODE_FIT;

        public AspectRatioFrameLayout(Context context) {
            super(context);
        }

        void setAspectRatio(float ratio) {
            if (ratio <= 0f) return;
            if (Math.abs(aspectRatio - ratio) < 0.001f) return;
            aspectRatio = ratio;
            requestLayout();
        }

        void setResizeMode(int mode) {
            if (resizeMode == mode) return;
            resizeMode = mode;
            requestLayout();
        }

        @Override
        protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
            int width = MeasureSpec.getSize(widthMeasureSpec);
            int height = MeasureSpec.getSize(heightMeasureSpec);
            if (width <= 0 || height <= 0 || aspectRatio <= 0f) {
                super.onMeasure(widthMeasureSpec, heightMeasureSpec);
                return;
            }
            float displayRatio = (float) width / (float) height;
            int targetW;
            int targetH;
            boolean widthLimited = displayRatio < aspectRatio;
            if (resizeMode == RESIZE_MODE_FIT) {
                if (widthLimited) {
                    targetW = width;
                    targetH = Math.round(width / aspectRatio);
                } else {
                    targetH = height;
                    targetW = Math.round(height * aspectRatio);
                }
            } else {
                if (widthLimited) {
                    targetH = height;
                    targetW = Math.round(height * aspectRatio);
                } else {
                    targetW = width;
                    targetH = Math.round(width / aspectRatio);
                }
            }
            targetW = Math.max(1, targetW);
            targetH = Math.max(1, targetH);
            super.onMeasure(MeasureSpec.makeMeasureSpec(targetW, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(targetH, MeasureSpec.EXACTLY));
            setMeasuredDimension(targetW, targetH);
        }
    }
}
