package com.emmanflix.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/**
 * Atualização do app dentro do próprio app:
 *  - consulta GET <servidor>/api/app/version (versionCode/version/sha256/size/notas);
 *  - baixa o APK em segundo plano pelo UpdateService (serviço em primeiro plano);
 *  - confere tamanho e SHA-256 antes de instalar;
 *  - abre o instalador via UpdateFileProvider + InstallActivity.
 * Também respeita "Ignorar esta versão" nas verificações automáticas.
 */
final class UpdateManager {
    static final String VERSION_NAME = "1.5.2";
    static final int VERSION_CODE = 11;

    private static final String PREFS = "emman_updates";
    private static final String KEY_PENDING = "pending_update";
    private static final String KEY_SKIPPED = "skipped_version_code";
    private static final String KEY_DOWNLOADED = "downloaded_version_code";
    private static final String KEY_DOWNLOADED_SHA = "downloaded_sha256";
    private static final String PREFS_APP = "emmanflix";
    private static final String KEY_SERVER = "server_url";
    private static final int MAX_MANIFEST_BYTES = 64 * 1024;

    private static volatile boolean prompting = false;
    private static volatile boolean checking = false;
    private static volatile String lastError = "";

    private UpdateManager() { }

    static String serverBase(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_APP, Context.MODE_PRIVATE);
        String base = prefs.getString(KEY_SERVER, null);
        if (base == null || base.trim().isEmpty()) {
            base = ctx.getString(R.string.default_server);
        }
        base = base.trim();
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        return base;
    }

    /** Bloqueante (chamar fora da thread principal). */
    static JSONObject check(Context ctx) {
        JSONObject res = new JSONObject();
        HttpURLConnection conn = null;
        try {
            res.put("ok", false);
            res.put("available", false);
            res.put("currentVersion", VERSION_NAME);
            res.put("currentVersionCode", VERSION_CODE);
            String base = serverBase(ctx);
            if (!base.startsWith("http://") && !base.startsWith("https://")) {
                res.put("error", "Endereço do servidor inválido.");
                return res;
            }
            URL url = new URL(base + "/api/app/version");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(7000);
            conn.setReadTimeout(7000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "EmmanFlixAndroid/" + VERSION_NAME);
            int code = conn.getResponseCode();
            if (code != 200) {
                res.put("error", "O servidor respondeu HTTP " + code + " ao verificar atualizações.");
                return res;
            }
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] b = new byte[4096];
                int n;
                while ((n = in.read(b)) > 0) {
                    buf.write(b, 0, n);
                    if (buf.size() > MAX_MANIFEST_BYTES) break;
                }
            }
            JSONObject remote = new JSONObject(new String(buf.toByteArray(), "UTF-8"));
            int vc = remote.optInt("versionCode", 0);
            String version = remote.optString("version", "");
            String path = remote.optString("path", "/app/EmmanFlix.apk");
            if (path.isEmpty()) path = "/app/EmmanFlix.apk";
            if (!path.startsWith("/")) path = "/" + path;
            String sha = remote.optString("sha256", "").toLowerCase(Locale.US);
            String apkUrl = remote.optString("url", "");
            if (apkUrl.isEmpty()) {
                // O CDN da hospedagem guarda arquivos estáticos por caminho; um
                // parâmetro único por versão garante que o APK novo seja baixado
                // sem esperar o cache expirar.
                String bust = "v=" + vc + (sha.length() >= 12 ? "-" + sha.substring(0, 12) : "");
                apkUrl = base + path + (path.contains("?") ? "&" : "?") + bust;
            }
            long size = remote.optLong("size", 0);
            boolean newer = vc > VERSION_CODE;
            boolean valid = sha.matches("[a-f0-9]{64}") && size > 0;
            if (newer && !valid) {
                res.put("error", "O servidor enviou um manifesto de atualização inválido (SHA-256/tamanho ausentes).");
                return res;
            }
            boolean available = newer && valid && apkUrl.startsWith("http");
            res.put("ok", true);
            res.put("available", available);
            res.put("version", version);
            res.put("versionCode", vc);
            res.put("url", apkUrl);
            res.put("sha256", sha);
            res.put("size", size);
            res.put("notes", remote.optString("notes", ""));
            res.put("publishedAt", remote.optString("publishedAt", ""));
            SharedPreferences.Editor ed = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
            if (available) ed.putString(KEY_PENDING, res.toString());
            else ed.remove(KEY_PENDING);
            ed.apply();
            return res;
        } catch (Throwable t) {
            try {
                res.put("error", "Não foi possível verificar atualizações: " + (t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage()));
            } catch (Throwable ignore) { }
            return res;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static JSONObject pending(Context ctx) {
        try {
            String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PENDING, "");
            if (raw == null || raw.isEmpty()) return null;
            JSONObject o = new JSONObject(raw);
            // Uma atualização pendente só vale se for realmente mais nova que a
            // versão em execução (depois de instalar, o pendente antigo é ignorado).
            return o.optBoolean("available", false) && o.optInt("versionCode", 0) > VERSION_CODE ? o : null;
        } catch (Throwable t) {
            return null;
        }
    }

    private static boolean alreadyDownloaded(Context ctx, JSONObject info) {
        try {
            SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            int vc = info.optInt("versionCode", 0);
            String sha = info.optString("sha256", "").toLowerCase(Locale.US);
            if (p.getInt(KEY_DOWNLOADED, 0) != vc) return false;
            if (!sha.isEmpty() && !sha.equals(p.getString(KEY_DOWNLOADED_SHA, ""))) return false;
            File f = apkFile(ctx, vc);
            return f.isFile() && f.length() > 0;
        } catch (Throwable t) {
            return false;
        }
    }

    static File apkFile(Context ctx, int versionCode) {
        File dir = new File(ctx.getFilesDir(), "updates");
        return new File(dir, "EmmanFlix-" + versionCode + ".apk");
    }

    /** Verifica e, se houver versão nova, mostra o diálogo (thread principal). */
    static void checkAndPrompt(final Activity activity, final boolean auto) {
        if (activity == null || activity.isFinishing()) return;
        if (checking) return;
        if (auto && prompting) return;
        checking = true;
        final Context app = activity.getApplicationContext();
        Thread t = new Thread(() -> {
            final JSONObject res = check(app);
            checking = false;
            activity.runOnUiThread(() -> {
                if (activity.isFinishing()) return;
                if (!res.optBoolean("ok", false)) {
                    if (!auto) {
                        Toast.makeText(activity, res.optString("error", "Não foi possível verificar atualizações."), Toast.LENGTH_LONG).show();
                    }
                    return;
                }
                if (!res.optBoolean("available", false)) {
                    if (!auto) {
                        Toast.makeText(activity, "Você já está na versão mais recente do EmmanFlix (" + VERSION_NAME + ").", Toast.LENGTH_LONG).show();
                    }
                    return;
                }
                int vc = res.optInt("versionCode", 0);
                SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                if (auto && prefs.getInt(KEY_SKIPPED, 0) >= vc) return;
                if (prompting) return;
                prompting = true;
                showUpdateDialog(activity, res);
            });
        }, "emman-update-check");
        t.setDaemon(true);
        t.start();
    }

    private static void showUpdateDialog(final Activity activity, final JSONObject res) {
        String version = res.optString("version", "nova");
        long size = res.optLong("size", 0);
        String notes = res.optString("notes", "");
        StringBuilder msg = new StringBuilder();
        msg.append("EmmanFlix ").append(version).append(" está disponível (você tem ").append(VERSION_NAME).append(").");
        if (size > 0) msg.append("\n\nTamanho do download: ").append(TorrentEngine.fmtBytes(size)).append(".");
        if (!notes.isEmpty()) msg.append("\n\n").append(notes);
        msg.append("\n\nO download é feito dentro do app e o arquivo é conferido por SHA-256 antes de instalar.");
        try {
            AlertDialog dlg = new AlertDialog.Builder(activity)
                    .setTitle("Atualização disponível")
                    .setMessage(msg.toString())
                    .setPositiveButton("Atualizar agora", (d, w) -> {
                        prompting = false;
                        startUpdate(activity, res);
                    })
                    .setNeutralButton("Ignorar esta versão", (d, w) -> {
                        prompting = false;
                        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                                .putInt(KEY_SKIPPED, res.optInt("versionCode", 0)).apply();
                    })
                    .setNegativeButton("Depois", (d, w) -> prompting = false)
                    .setOnCancelListener(d -> prompting = false)
                    .show();
            dlg.setCanceledOnTouchOutside(true);
        } catch (Throwable t) {
            prompting = false;
            Diag.log("update", "diálogo de atualização falhou: " + t);
        }
    }

    /** Inicia o download/instalação da atualização (precisa da permissão de instalar apps). */
    static JSONObject startUpdate(final Activity activity, JSONObject info) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            if (activity == null) {
                out.put("error", "Abra o app para atualizar.");
                return out;
            }
            if (info == null) info = pending(activity);
            if (info == null || !info.optBoolean("available", false)) {
                checkAndPrompt(activity, false);
                out.put("error", "Nenhuma atualização disponível. Verificando novamente…");
                return out;
            }
            final JSONObject update = info;
            if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
                new AlertDialog.Builder(activity)
                        .setTitle("Permitir instalação")
                        .setMessage("Para atualizar dentro do app, permita que o EmmanFlix instale apps desta fonte. Depois de permitir, toque em Atualizar novamente.")
                        .setPositiveButton("Abrir configurações", (d, w) -> {
                            try {
                                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                        Uri.parse("package:" + activity.getPackageName()));
                                activity.startActivity(i);
                            } catch (Throwable t) {
                                try {
                                    activity.startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS));
                                } catch (Throwable ignore) {
                                    Toast.makeText(activity, "Abra Configurações > Apps > EmmanFlix > Instalar apps desconhecidos.", Toast.LENGTH_LONG).show();
                                }
                            }
                        })
                        .setNegativeButton("Cancelar", null)
                        .show();
                out.put("error", "Permita instalar apps desconhecidos para o EmmanFlix e tente novamente.");
                out.put("permission", true);
                return out;
            }
            if (alreadyDownloaded(activity, update)) {
                File f = apkFile(activity, update.optInt("versionCode", 0));
                installApk(activity, f);
                out.put("ok", true);
                out.put("installing", true);
                out.put("cached", true);
                return out;
            }
            Intent svc = new Intent(activity.getApplicationContext(), UpdateService.class);
            svc.setAction(UpdateService.ACTION_START);
            svc.putExtra(UpdateService.EXTRA_URL, update.optString("url", ""));
            svc.putExtra(UpdateService.EXTRA_SHA256, update.optString("sha256", ""));
            svc.putExtra(UpdateService.EXTRA_SIZE, update.optLong("size", 0));
            svc.putExtra(UpdateService.EXTRA_VERSION, update.optString("version", ""));
            svc.putExtra(UpdateService.EXTRA_VERSION_CODE, update.optInt("versionCode", 0));
            Context app = activity.getApplicationContext();
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(svc);
            else app.startService(svc);
            out.put("ok", true);
            out.put("started", true);
            return out;
        } catch (Throwable t) {
            try {
                out.put("error", "Não foi possível iniciar a atualização: " + (t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage()));
            } catch (Throwable ignore) { }
            return out;
        }
    }

    static JSONObject startUpdateFromContext(Context ctx) {
        Activity a = ctx instanceof Activity ? (Activity) ctx : EngineHolder.activity();
        if (a == null) {
            try {
                JSONObject o = new JSONObject();
                o.put("ok", false);
                o.put("error", "Abra o app para atualizar.");
                return o;
            } catch (Throwable ignore) { return new JSONObject(); }
        }
        return startUpdate(a, pending(ctx));
    }

    /** Abre o instalador para o APK já baixado. */
    static boolean installApk(Context ctx, File apk) {
        if (ctx == null || apk == null || !apk.isFile()) return false;
        try {
            Intent i = new Intent(ctx, InstallActivity.class);
            i.setData(UpdateFileProvider.uriForFile(apk));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            ctx.startActivity(i);
            return true;
        } catch (Throwable t) {
            Diag.log("update", "falha ao instalar APK: " + t);
            return false;
        }
    }

    static void markDownloaded(Context ctx, int versionCode, String sha256) {
        try {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putInt(KEY_DOWNLOADED, versionCode)
                    .putString(KEY_DOWNLOADED_SHA, sha256 == null ? "" : sha256)
                    .apply();
        } catch (Throwable ignore) { }
    }

    /** Estado para a interface (sem rede): versão atual + atualização pendente conhecida. */
    static JSONObject status(Context ctx) {
        JSONObject o = new JSONObject();
        try {
            o.put("currentVersion", VERSION_NAME);
            o.put("currentVersionCode", VERSION_CODE);
            JSONObject p = pending(ctx);
            if (p != null) {
                o.put("pending", new JSONObject(p.toString()));
                o.put("downloaded", alreadyDownloaded(ctx, p));
            }
        } catch (Throwable ignore) { }
        return o;
    }
}
