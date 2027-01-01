package com.emmanflix.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * "Novidades da atualização": na primeira abertura depois de instalar ou
 * atualizar o app, mostra uma vez as notas da versão atual. As notas ficam
 * embutidas em assets/release-notes.json (funciona até sem internet) e são
 * indexadas pelo versionCode — para publicar uma versão nova, basta acrescentar
 * uma entrada com o novo versionCode.
 */
final class WhatsNew {
    private static final String PREFS = "emman_whatsnew";
    private static final String KEY_SEEN = "seen_version_code";
    private static final String ASSET = "release-notes.json";

    private static boolean showing = false;

    private WhatsNew() { }

    /**
     * Mostra o diálogo se as novidades desta versão ainda não foram vistas.
     *
     * @return true se o diálogo foi exibido; nesse caso onDone roda ao fechá-lo.
     */
    static boolean maybeShow(final Activity activity, final Runnable onDone) {
        if (showing || activity == null || activity.isFinishing()) return false;
        try {
            final int versionCode = UpdateManager.VERSION_CODE;
            SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (prefs.getInt(KEY_SEEN, 0) >= versionCode) return false;
            JSONObject entry = findEntry(activity, versionCode);
            if (entry == null) return false;
            JSONArray items = entry.optJSONArray("items");
            if (items == null || items.length() == 0) return false;

            StringBuilder bullets = new StringBuilder();
            for (int i = 0; i < items.length(); i++) {
                String item = items.optString(i, "").trim();
                if (item.isEmpty()) continue;
                if (bullets.length() > 0) bullets.append("\n\n");
                bullets.append("\u2022 ").append(item);
            }
            if (bullets.length() == 0) return false;

            String version = entry.optString("version", UpdateManager.VERSION_NAME);
            String title = entry.optString("title", "Novidades do EmmanFlix " + version);
            String intro = entry.optString("intro", "").trim();
            String text = intro.isEmpty() ? bullets.toString() : intro + "\n\n" + bullets;

            showing = true;
            AlertDialog dlg = new AlertDialog.Builder(activity)
                    .setTitle(title)
                    .setMessage(text)
                    .setCancelable(true)
                    .setPositiveButton(R.string.whats_new_ok, null)
                    .setOnDismissListener(d -> {
                        showing = false;
                        markSeen(activity);
                        if (onDone != null) onDone.run();
                    })
                    .show();
            dlg.setCanceledOnTouchOutside(true);
            Diag.log("whatsnew", "novidades da " + version + " (versionCode " + versionCode + ") exibidas");
            return true;
        } catch (Throwable t) {
            showing = false;
            Diag.log("whatsnew", "falha ao exibir novidades: " + t);
            if (onDone != null) onDone.run();
            return false;
        }
    }

    private static JSONObject findEntry(Context ctx, int versionCode) {
        InputStream in = null;
        try {
            AssetManager am = ctx.getAssets();
            in = am.open(ASSET);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[4096];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            JSONObject root = new JSONObject(new String(buf.toByteArray(), "UTF-8"));
            JSONArray versions = root.optJSONArray("versions");
            if (versions == null) return null;
            for (int i = 0; i < versions.length(); i++) {
                JSONObject o = versions.optJSONObject(i);
                if (o != null && o.optInt("versionCode", -1) == versionCode) return o;
            }
        } catch (Throwable t) {
            Diag.log("whatsnew", "falha ao ler " + ASSET + ": " + t);
        } finally {
            if (in != null) {
                try { in.close(); } catch (Throwable ignore) { }
            }
        }
        return null;
    }

    private static void markSeen(Context ctx) {
        try {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putInt(KEY_SEEN, UpdateManager.VERSION_CODE).apply();
        } catch (Throwable ignore) { }
    }
}
