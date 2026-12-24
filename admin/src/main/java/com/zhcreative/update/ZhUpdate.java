package com.zhcreative.update;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.ProgressBar;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Update inside the app, the same file in every ZH app (master copy: repo ZH-File, updater/).
 * One line in the main activity's onCreate: ZhUpdate.start(this, "");   private apps give their key instead of "".
 * Manifest: INTERNET, REQUEST_INSTALL_PACKAGES, UPDATE_PACKAGES_WITHOUT_USER_ACTION.
 * Android itself refuses a file that is not signed with the same key as the installed app.
 */
public final class ZhUpdate implements Application.ActivityLifecycleCallbacks {
    private static final String SERVER = "https://zh-files.zhsurprise.workers.dev/u";
    private static final String DONE = ".ZH_UPDATE_DONE";
    private static final long EVERY = 3 * 3600_000L, LATER = 24 * 3600_000L;
    private static ZhUpdate me;

    private final Context app;
    private final String key;
    private final Class<?> screen;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private Activity top;
    private long checked;
    private JSONObject found;
    private boolean quiet, asking, busy, waitingForPermission;
    private AlertDialog progress;
    private ProgressBar bar;

    public static void start(Activity a, String key) { start(a, key, false); }

    /** quiet: the page of the app has its own update window and calls go(). */
    public static void start(Activity a, String key, boolean quiet) {
        if (me != null) return;
        me = new ZhUpdate(a, key); me.quiet = quiet;
        ((Application) a.getApplicationContext()).registerActivityLifecycleCallbacks(me);
    }

    /** The person tapped "Update" in the app's own window. */
    public static void go() {
        final ZhUpdate u = me; if (u == null || u.busy) return;
        new Thread(() -> {
            try { JSONObject j = newer(u.app, u.key); u.ui.post(() -> { if (j == null) u.toast("You have the latest version"); else { u.found = j; u.install(); } }); }
            catch (Exception e) { u.ui.post(() -> u.toast("No internet. Please try again.")); }
        }).start();
    }

    private ZhUpdate(Activity a, String k) {
        app = a.getApplicationContext(); key = k; screen = a.getClass();
        IntentFilter f = new IntentFilter(app.getPackageName() + DONE);
        BroadcastReceiver r = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { result(i); } };
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED); else app.registerReceiver(r, f);
    }

    private SharedPreferences prefs() { return app.getSharedPreferences("zh_update", Context.MODE_PRIVATE); }

    @SuppressWarnings("deprecation")
    private static long code(PackageInfo p) { return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode; }

    private static long mine(Context app) { try { return code(app.getPackageManager().getPackageInfo(app.getPackageName(), 0)); } catch (Exception e) { return Long.MAX_VALUE; } }

    private void check() {
        if (System.currentTimeMillis() - checked < EVERY) return;
        checked = System.currentTimeMillis();
        new Thread(() -> {
            try { JSONObject j = newer(app, key); if (j != null) ui.post(() -> { found = j; ask(); }); }
            catch (Exception e) { checked = 0; }   // offline: asks again at the next opening
        }).start();
    }

    /** The newer version {code, version, note, url} or null. Not on the main thread. */
    public static JSONObject newer(Context app, String key) throws Exception {
        HttpURLConnection c = open(SERVER + "?app=" + app.getPackageName() + "&v=" + mine(app), key);
        if (c.getResponseCode() != 200) return null;
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[4096]; int n;
        try (InputStream in = c.getInputStream()) { while ((n = in.read(b)) > 0 && o.size() < 20000) o.write(b, 0, n); }
        JSONObject j = new JSONObject(o.toString("UTF-8"));
        return j.optLong("code") > mine(app) && j.optString("url").startsWith("https://") ? j : null;
    }

    private static HttpURLConnection open(String u, String key) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(60000); c.setRequestProperty("User-Agent", "zh-update");
        if (!key.isEmpty() && u.startsWith(SERVER)) c.setRequestProperty("x-app-key", key);
        return c;
    }

    private void ask() {
        if (found == null || asking || busy || top == null || top.isFinishing()) return;
        SharedPreferences p = prefs();
        if (p.getLong("later_code", 0) == found.optLong("code") && System.currentTimeMillis() - p.getLong("later_at", 0) < LATER) return;
        asking = true;
        String note = found.optString("note").trim();
        new AlertDialog.Builder(top, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert).setTitle("New update " + found.optString("version"))
            .setMessage((note.isEmpty() ? "A new version of this app is ready." : note) + "\n\nYour data stays safe. The app closes for the update, then open it again.")
            .setPositiveButton("Update", (d, w) -> install())
            .setNegativeButton("Later", (d, w) -> later()).setOnCancelListener(d -> later())
            .setOnDismissListener(d -> asking = false).show();
    }

    private void later() { prefs().edit().putLong("later_code", found.optLong("code")).putLong("later_at", System.currentTimeMillis()).apply(); }

    private void install() {
        if (busy || top == null || found == null) return;
        if (Build.VERSION.SDK_INT >= 26 && !app.getPackageManager().canRequestPackageInstalls()) {
            waitingForPermission = true;
            toast("Turn on \"Allow from this source\", then come back");
            try { top.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName()))); } catch (Exception e) { waitingForPermission = false; browser(); }
            return;
        }
        busy = true;
        bar = new ProgressBar(top, null, android.R.attr.progressBarStyleHorizontal); bar.setMax(100); bar.setIndeterminate(true);
        int pad = (int) (24 * app.getResources().getDisplayMetrics().density); bar.setPadding(pad, pad, pad, pad);
        progress = new AlertDialog.Builder(top, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert).setTitle("Downloading update").setView(bar).setCancelable(false).show();
        final String url = found.optString("url");
        new Thread(() -> {
            File f = new File(app.getCacheDir(), "zh-update.apk");
            try { download(url, f); test(f); hand(f); }
            catch (Exception e) { ui.post(() -> { close(); toast("Update did not finish. Please try again."); checked = 0; }); }
            finally { f.delete(); }
        }).start();
    }

    private void download(String url, File f) throws Exception {
        HttpURLConnection c = open(url, "");
        if (c.getResponseCode() != 200) throw new Exception("http " + c.getResponseCode());
        long all = c.getContentLength(), got = 0; int shown = 0;
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(f)) {
            byte[] b = new byte[65536]; int n;
            while ((n = in.read(b)) > 0) {
                out.write(b, 0, n); got += n;
                final int now = all > 0 ? (int) (got * 100 / all) : 0;
                if (now > shown) { shown = now; ui.post(() -> { if (bar != null) { bar.setIndeterminate(false); bar.setProgress(now); } }); }
            }
        }
        if (all > 0 && got != all) throw new Exception("short file");
    }

    /** The right app and really newer, or nothing happens. */
    private void test(File f) throws Exception {
        PackageInfo p = app.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        if (p == null || !app.getPackageName().equals(p.packageName) || code(p) <= mine(app)) throw new Exception("wrong file");
    }

    private void hand(File f) throws Exception {
        PackageInstaller pi = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        sp.setAppPackageName(app.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);   // from the second update on Android may skip its own question
        int id = pi.createSession(sp);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app.apk", 0, f.length())) {
                byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n);
                s.fsync(out);
            }
            Intent i = new Intent(app.getPackageName() + DONE).setPackage(app.getPackageName());
            s.commit(PendingIntent.getBroadcast(app, id, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
        }
    }

    @SuppressWarnings("deprecation")
    private void result(Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        close();
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ok = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ok != null) try { if (top != null) top.startActivity(ok); else app.startActivity(ok.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { browser(); }
        } else if (st == PackageInstaller.STATUS_FAILURE_CONFLICT || st == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE) toast("This update does not fit the installed app. Please download the app again.");
        else if (st != PackageInstaller.STATUS_SUCCESS && st != PackageInstaller.STATUS_FAILURE_ABORTED) toast("Update not installed. Please try again.");
    }

    private void browser() { try { app.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(found.optString("url"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { toast("Update could not be opened"); } }
    private void close() { busy = false; bar = null; try { if (progress != null) progress.dismiss(); } catch (Exception e) { } progress = null; }
    private void toast(String t) { Toast.makeText(app, t, Toast.LENGTH_LONG).show(); }

    @Override public void onActivityResumed(Activity a) {
        if (!screen.isInstance(a)) return;
        top = a;
        if (waitingForPermission) { waitingForPermission = false; if (app.getPackageManager().canRequestPackageInstalls()) { install(); return; } }
        ui.postDelayed(() -> { if (top == a && !quiet) { check(); ask(); } }, 3000);
    }
    @Override public void onActivityPaused(Activity a) { if (top == a) top = null; }
    @Override public void onActivityDestroyed(Activity a) { if (screen.isInstance(a)) { asking = false; if (progress != null) close(); } }
    @Override public void onActivityCreated(Activity a, Bundle b) { }
    @Override public void onActivityStarted(Activity a) { }
    @Override public void onActivityStopped(Activity a) { }
    @Override public void onActivitySaveInstanceState(Activity a, Bundle b) { }
}
