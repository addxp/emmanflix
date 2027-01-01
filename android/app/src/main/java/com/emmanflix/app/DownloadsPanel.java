package com.emmanflix.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Tela nativa da aba "Baixados": lista os vídeos baixados para assistir offline
 * (e os downloads em andamento), com progresso, pausar/retomar, excluir e assistir.
 * Funciona sem internet, sem depender da página do EmmanFlix carregada na WebView.
 */
final class DownloadsPanel {
    interface Host {
        void onPlayOffline(String id);
    }

    private static final class Row {
        View root;
        ImageView poster;
        TextView title;
        TextView subtitle;
        TextView status;
        TextView primary;
        TextView pause;
        TextView delete;
        ProgressBar progress;
    }

    private final Activity activity;
    private OfflineManager offline;
    private final Host host;
    private final LinearLayout list;
    private final TextView emptyView;
    private final TextView summaryView;
    private final LayoutInflater inflater;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<String, Row> rows = new LinkedHashMap<>();
    private final Map<String, JSONObject> latest = new HashMap<>();
    private final Map<String, Bitmap> posters = new HashMap<>();
    private String signature = "";
    private boolean active = false;
    private boolean tickerScheduled = false;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            tickerScheduled = false;
            if (!active) return;
            refresh(false);
        }
    };

    DownloadsPanel(Activity activity, OfflineManager offline, Host host, LinearLayout list, TextView emptyView, TextView summaryView) {
        this.activity = activity;
        this.offline = offline;
        this.host = host;
        this.list = list;
        this.emptyView = emptyView;
        this.summaryView = summaryView;
        this.inflater = LayoutInflater.from(activity);
    }

    void bindOffline(OfflineManager manager) {
        this.offline = manager;
        if (active) refresh(true);
    }

    void setActive(boolean active) {
        this.active = active;
        if (active) {
            refresh(true);
        } else {
            handler.removeCallbacks(ticker);
            tickerScheduled = false;
        }
    }

    void detach() {
        active = false;
        handler.removeCallbacksAndMessages(null);
        tickerScheduled = false;
    }

    private void schedule() {
        if (!active || tickerScheduled) return;
        tickerScheduled = true;
        handler.postDelayed(ticker, 800);
    }

    void refresh(boolean force) {
        if (offline == null) return;
        JSONObject data; // listJson já mescla o progresso do motor com o que está salvo no índice
        data = offline.listJson();
        JSONArray items = data.optJSONArray("items");
        int count = items != null ? items.length() : 0;
        List<JSONObject> listItems = new ArrayList<>();
        latest.clear();
        int done = 0;
        int running = 0;
        StringBuilder sig = new StringBuilder("v2|");
        for (int i = 0; i < count; i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) continue;
            listItems.add(it);
            String id = it.optString("id", "");
            latest.put(id, it);
            String status = it.optString("status", "");
            if ("completed".equals(status)) done++;
            else if ("downloading".equals(status) || "queued".equals(status) || "finishing".equals(status)) running++;
            sig.append(id).append(':').append(status).append(':')
                    .append(it.optLong("completedAt", 0)).append(':')
                    .append(it.optString("posterFile", "")).append(':')
                    .append(it.optBoolean("finished", false)).append(':')
                    .append(it.optDouble("posSec", 0) > 15 && !it.optBoolean("finished", false) ? 'c' : 'a').append('|');
        }
        String free = TorrentEngine.fmtBytes(data.optLong("freeBytes", 0));
        if (count == 0) {
            summaryView.setText(activity.getString(R.string.downloads_summary_empty, free));
        } else {
            summaryView.setText(activity.getString(R.string.downloads_summary, done, running, free));
        }
        emptyView.setVisibility(count == 0 ? View.VISIBLE : View.GONE);
        String newSig = sig.toString();
        if (force || !newSig.equals(signature)) {
            signature = newSig;
            rebuild(listItems);
        } else {
            if (rows.size() != listItems.size()) {
                rebuild(listItems);
            } else {
                for (JSONObject it : listItems) {
                    Row r = rows.get(it.optString("id", ""));
                    if (r != null) bindRow(r, it);
                }
            }
        }
        schedule();
    }

    private void rebuild(List<JSONObject> items) {
        list.removeAllViews();
        rows.clear();
        for (JSONObject it : items) {
            final String id = it.optString("id", "");
            Row r = new Row();
            r.root = inflater.inflate(R.layout.item_download, list, false);
            r.poster = r.root.findViewById(R.id.dlPoster);
            r.title = r.root.findViewById(R.id.dlTitle);
            r.subtitle = r.root.findViewById(R.id.dlSubtitle);
            r.status = r.root.findViewById(R.id.dlStatus);
            r.primary = r.root.findViewById(R.id.dlPrimary);
            r.pause = r.root.findViewById(R.id.dlPause);
            r.delete = r.root.findViewById(R.id.dlDelete);
            r.progress = r.root.findViewById(R.id.dlProgress);

            r.title.setText(it.optString("title", "Vídeo"));
            String sub = it.optString("subtitle", "");
            String quality = it.optString("quality", "");
            if (!quality.isEmpty() && !sub.contains(quality)) sub = sub.isEmpty() ? quality : sub + " · " + quality;
            r.subtitle.setText(sub);
            r.subtitle.setVisibility(sub.isEmpty() ? View.GONE : View.VISIBLE);

            r.primary.setOnClickListener(v -> onPrimaryClick(id));
            r.pause.setOnClickListener(v -> onPauseClick(id));
            r.delete.setOnClickListener(v -> onDeleteClick(id));
            loadPoster(r, id);
            rows.put(id, r);
            list.addView(r.root);
            bindRow(r, it);
        }
    }

    private void loadPoster(Row r, String id) {
        Bitmap bmp = posters.get(id);
        if (bmp == null) {
            File pf = offline.posterFile(id);
            if (pf != null) {
                try {
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = 2;
                    bmp = BitmapFactory.decodeFile(pf.getAbsolutePath(), opts);
                } catch (Throwable ignore) { }
                if (bmp != null) posters.put(id, bmp);
            }
        }
        if (bmp != null) r.poster.setImageBitmap(bmp);
        else r.poster.setImageDrawable(null);
    }

    private void bindRow(Row r, JSONObject it) {
        String status = it.optString("status", "queued");
        long size = it.optLong("size", 0);
        long downloaded = it.optLong("downloaded", 0);
        double progress = it.optDouble("progress", 0);
        if (Double.isNaN(progress)) progress = 0;
        progress = Math.max(0, Math.min(1, progress));
        long speed = it.optLong("downloadSpeed", 0);
        int peers = it.optInt("numPeers", 0);
        String err = it.isNull("error") ? "" : it.optString("error", "");
        boolean selected = it.optInt("selectedIdx", -1) >= 0;
        int pct = (int) Math.round(progress * 100);
        String downloadedText = TorrentEngine.fmtBytes(downloaded) + " de " + TorrentEngine.fmtBytes(size);

        if ("completed".equals(status)) {
            boolean finished = it.optBoolean("finished", false);
            r.status.setText(activity.getString(finished ? R.string.dl_status_completed_watched : R.string.dl_status_completed,
                    TorrentEngine.fmtBytes(size)));
            r.progress.setVisibility(View.GONE);
            r.primary.setVisibility(View.VISIBLE);
            r.primary.setText(R.string.dl_watch);
            r.pause.setVisibility(View.GONE);
        } else if ("error".equals(status)) {
            r.status.setText(activity.getString(R.string.dl_status_error, err.isEmpty() ? "falha desconhecida" : err));
            r.progress.setVisibility(View.GONE);
            r.primary.setVisibility(View.VISIBLE);
            r.primary.setText(R.string.dl_retry);
            r.pause.setVisibility(View.GONE);
        } else if ("paused".equals(status)) {
            boolean engineOn = it.optBoolean("engineAvailable", true);
            if (size > 0 && selected) {
                r.status.setText(activity.getString(R.string.dl_status_paused, pct + "%", TorrentEngine.fmtBytes(downloaded), TorrentEngine.fmtBytes(size)));
                r.progress.setVisibility(View.VISIBLE);
                r.progress.setProgress((int) Math.round(progress * 1000));
            } else if (!engineOn) {
                r.status.setText(activity.getString(R.string.dl_status_paused_engine, selected ? pct + "%" : "aguardando metadados"));
                r.progress.setVisibility(View.GONE);
            } else {
                r.status.setText(selected
                        ? activity.getString(R.string.dl_status_paused, pct + "%", TorrentEngine.fmtBytes(downloaded), TorrentEngine.fmtBytes(size))
                        : activity.getString(R.string.dl_status_paused_meta));
                r.progress.setVisibility(selected ? View.VISIBLE : View.GONE);
                r.progress.setProgress((int) Math.round(progress * 1000));
            }
            r.primary.setVisibility(View.VISIBLE);
            r.primary.setText(R.string.dl_resume);
            r.pause.setVisibility(View.GONE);
        } else if ("finishing".equals(status)) {
            r.status.setText(activity.getString(R.string.dl_status_finishing, "100%"));
            r.progress.setVisibility(View.VISIBLE);
            r.progress.setProgress(1000);
            r.primary.setVisibility(View.GONE);
            r.pause.setVisibility(View.GONE);
        } else if ("queued".equals(status) || !selected) {
            r.status.setText(R.string.dl_status_queued);
            r.progress.setVisibility(View.GONE);
            r.primary.setVisibility(View.GONE);
            r.pause.setVisibility(View.VISIBLE);
            r.pause.setText(R.string.dl_pause);
        } else {
            String speedText;
            if (speed > 0) speedText = TorrentEngine.fmtBytes(speed) + "/s";
            else if (peers > 0) speedText = peers + (peers == 1 ? " peer" : " peers");
            else speedText = "aguardando peers…";
            r.status.setText(activity.getString(R.string.dl_status_downloading, pct + "%", speedText, downloadedText));
            r.progress.setVisibility(View.VISIBLE);
            r.progress.setProgress((int) Math.round(progress * 1000));
            r.primary.setVisibility(View.GONE);
            r.pause.setVisibility(View.VISIBLE);
            r.pause.setText(R.string.dl_pause);
        }
    }

    private void onPrimaryClick(String id) {
        JSONObject it = latest.get(id);
        if (it == null) return;
        String status = it.optString("status", "");
        if ("completed".equals(status)) {
            host.onPlayOffline(id);
            return;
        }
        JSONObject res = offline.resume(id);
        if (!res.optBoolean("ok", false)) toastError(res);
        refresh(true);
    }

    private void onPauseClick(String id) {
        JSONObject res = offline.pause(id);
        if (!res.optBoolean("ok", false)) toastError(res);
        refresh(true);
    }

    private void onDeleteClick(final String id) {
        JSONObject it = latest.get(id);
        String title = it != null ? it.optString("title", "este vídeo") : "este vídeo";
        try {
            new AlertDialog.Builder(activity)
                    .setTitle(R.string.dl_delete_title)
                    .setMessage(activity.getString(R.string.dl_delete_message, title))
                    .setPositiveButton(R.string.dl_delete_confirm, (dialog, which) -> {
                        JSONObject res = offline.remove(id);
                        if (!res.optBoolean("ok", false)) toastError(res);
                        posters.remove(id);
                        refresh(true);
                    })
                    .setNegativeButton(R.string.dl_cancel, null)
                    .show();
        } catch (Throwable t) {
            JSONObject res = offline.remove(id);
            if (!res.optBoolean("ok", false)) toastError(res);
            refresh(true);
        }
    }

    private void toastError(JSONObject res) {
        String msg = res != null && !res.isNull("error") ? res.optString("error", "") : "";
        if (msg.isEmpty()) msg = "Não foi possível concluir a ação.";
        Toast.makeText(activity, msg, Toast.LENGTH_LONG).show();
    }
}
