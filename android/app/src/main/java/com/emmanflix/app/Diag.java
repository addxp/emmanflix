package com.emmanflix.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Process;
import android.util.Log;
import android.webkit.WebView;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.io.RandomAccessFile;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Diagnóstico local do app: grava os eventos importantes (motor torrent, carregamento
 * da página, console JS, tela cheia, falhas de renderização do WebView) e o stack
 * trace de qualquer exceção não tratada em arquivos na pasta privada do app, para
 * descobrir por que o app fechou em um aparelho específico.
 */
final class Diag {
    private static final String TAG = "EmmanFlixDiag";
    private static final Object LOCK = new Object();
    private static final long MAX_LOG_BYTES = 256L * 1024L;
    private static final SimpleDateFormat TIME = new SimpleDateFormat("HH:mm:ss.SSS", Locale.US);
    private static final SimpleDateFormat FULL = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);

    private static File dir;
    private static File logFile;
    private static File crashFile;
    private static boolean crashHandlerInstalled;

    private Diag() { }

    static void init(Context context) {
        synchronized (LOCK) {
            if (dir == null) {
                try {
                    Context app = context.getApplicationContext();
                    File base = app.getExternalFilesDir(null);
                    if (base == null) base = app.getFilesDir();
                    dir = base;
                    logFile = new File(base, "emmanflix-diagnostico.log");
                    crashFile = new File(base, "emmanflix-crash.txt");
                } catch (Throwable t) {
                    Log.w(TAG, "init", t);
                }
            }
        }
        log("app", "inicio — " + deviceLine(context));
    }

    static String deviceLine(Context context) {
        String app = "?";
        try {
            PackageInfo pi = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            app = pi.versionName + " (" + pi.versionCode + ")";
        } catch (Throwable ignore) { }
        String wv = "?";
        try {
            PackageInfo wp = null;
            if (Build.VERSION.SDK_INT >= 26) wp = WebView.getCurrentWebViewPackage();
            if (wp != null) wv = wp.packageName + " " + wp.versionName;
        } catch (Throwable ignore) { }
        if ("?".equals(wv)) {
            for (String pkg : new String[]{"com.google.android.webview", "com.android.webview", "com.android.chrome"}) {
                try {
                    PackageInfo p = context.getPackageManager().getPackageInfo(pkg, 0);
                    wv = p.packageName + " " + p.versionName;
                    break;
                } catch (Throwable ignore) { }
            }
        }
        return "app " + app + " | " + Build.MANUFACTURER + " " + Build.MODEL + " | Android " + Build.VERSION.RELEASE
                + " (API " + Build.VERSION.SDK_INT + ") | WebView " + wv;
    }

    static void log(String tag, String message) {
        String msg = message == null ? "" : message.replace('\n', ' ').replace('\r', ' ');
        if (msg.length() > 600) msg = msg.substring(0, 600) + "…";
        synchronized (LOCK) {
            if (logFile == null) return;
            try {
                if (logFile.length() > MAX_LOG_BYTES) {
                    File old = new File(dir, "emmanflix-diagnostico.old.log");
                    //noinspection ResultOfMethodCallIgnored
                    if (old.exists()) old.delete();
                    //noinspection ResultOfMethodCallIgnored
                    logFile.renameTo(old);
                }
                String line = FULL.format(new Date()) + " [" + tag + "] " + msg + "\n";
                try (OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(logFile, true), StandardCharsets.UTF_8)) {
                    w.write(line);
                }
            } catch (Throwable t) {
                Log.w(TAG, "log", t);
            }
        }
    }

    static void installCrashHandler() {
        synchronized (LOCK) {
            if (crashHandlerInstalled) return;
            crashHandlerInstalled = true;
        }
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread thread, Throwable error) {
                try {
                    writeCrash(thread, error);
                } catch (Throwable ignore) { }
                if (previous != null) {
                    previous.uncaughtException(thread, error);
                } else {
                    try { Process.killProcess(Process.myPid()); } catch (Throwable ignore) { }
                    System.exit(10);
                }
            }
        });
    }

    private static void writeCrash(Thread thread, Throwable error) {
        String stack = stackOf(error);
        String text = "EmmanFlix fechou em " + FULL.format(new Date()) + "\n"
                + "Thread: " + thread.getName() + "\n"
                + stack + "\n";
        synchronized (LOCK) {
            if (crashFile != null) {
                try (OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(crashFile, false), StandardCharsets.UTF_8)) {
                    w.write(text);
                } catch (Throwable ignore) { }
            }
        }
        log("crash", "excecao nao tratada em " + thread.getName() + ": " + stack);
    }

    private static String stackOf(Throwable error) {
        StringWriter sw = new StringWriter();
        PrintWriter pw = new PrintWriter(sw);
        error.printStackTrace(pw);
        pw.flush();
        return sw.toString();
    }

    static String readCrash() {
        synchronized (LOCK) {
            if (crashFile == null || !crashFile.isFile()) return "";
            try {
                long age = System.currentTimeMillis() - crashFile.lastModified();
                if (age > 7L * 24L * 60L * 60L * 1000L) return "";
                int size = (int) Math.min(crashFile.length(), 64L * 1024L);
                byte[] buf = new byte[size];
                int off = 0;
                try (FileInputStream in = new FileInputStream(crashFile)) {
                    while (off < size) {
                        int n = in.read(buf, off, size - off);
                        if (n <= 0) break;
                        off += n;
                    }
                }
                return new String(buf, 0, off, StandardCharsets.UTF_8);
            } catch (Throwable t) {
                return "";
            }
        }
    }

    static String readRecentLog(int maxBytes) {
        synchronized (LOCK) {
            if (logFile == null || !logFile.isFile() || maxBytes <= 0) return "";
            try {
                long len = logFile.length();
                long start = Math.max(0, len - maxBytes);
                int size = (int) (len - start);
                byte[] buf = new byte[size];
                try (RandomAccessFile raf = new RandomAccessFile(logFile, "r")) {
                    raf.seek(start);
                    raf.readFully(buf);
                }
                return new String(buf, StandardCharsets.UTF_8);
            } catch (Throwable t) {
                return "";
            }
        }
    }

    static void clearCrash() {
        synchronized (LOCK) {
            if (crashFile != null) {
                //noinspection ResultOfMethodCallIgnored
                crashFile.delete();
            }
        }
    }

    static String time() {
        return TIME.format(new Date());
    }
}
