package com.zhcreative.ffsensitive

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.MobileAds
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private var adView: AdView? = null
    private var adHolderView: View? = null
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private val pickImage = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileCb?.onReceiveValue(if (uri != null) arrayOf(uri) else null); fileCb = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(0xFF000000.toInt()) }
        web = WebView(this)
        root.addView(web, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))

        // Ad banner at the bottom (AdMob). Uses Google's test ids until real ids are set in build.gradle.kts.
        val adHolder = FrameLayout(this).apply { setBackgroundColor(0xFF000000.toInt()) }
        root.addView(adHolder, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        setContentView(root)
        adHolderView = adHolder
        if (getSharedPreferences("ffs", MODE_PRIVATE).getBoolean("premium", false)) adHolder.visibility = View.GONE

        try {
            MobileAds.initialize(this) {}
            adView = AdView(this).apply {
                setAdSize(AdSize.BANNER)
                adUnitId = BuildConfig.BANNER_ID
                adHolder.addView(this, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
                loadAd(AdRequest.Builder().build())
            }
        } catch (_: Throwable) { adHolder.visibility = View.GONE }

        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        web.setBackgroundColor(0xFF000000.toInt())
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == "appassets.androidplatform.net") return false
                try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: Exception) {}
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null); fileCb = cb
                pickImage.launch("image/*"); return true
            }
        }
        web.addJavascriptInterface(Bridge(), "FFS")
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.ffsBack && window.ffsBack()") { r ->
                    if (r != "true") { isEnabled = false; onBackPressedDispatcher.onBackPressed() }
                }
            }
        })
    }

    override fun onPause() { adView?.pause(); web.onPause(); super.onPause() }
    override fun onResume() {
        super.onResume(); web.onResume(); adView?.resume(); web.evaluateJavascript("window.ffsResume && window.ffsResume()", null)
        if (waitingInstallPerm) {
            waitingInstallPerm = false
            if (canInstall()) promptInstall() else updEvent("perm_denied", 0)
        }
    }

    // ---------------- in-app update (APK from this repo's GitHub releases) ----------------
    @Volatile private var downloading = false
    private var pendingApk: File? = null
    private var waitingInstallPerm = false

    private fun updEvent(state: String, p: Int, msg: String = "") = runOnUiThread {
        web.evaluateJavascript("window.ffsUpd && window.ffsUpd(${JSONObject.quote(state)},$p,${JSONObject.quote(msg)})", null)
    }

    private fun canInstall(): Boolean = Build.VERSION.SDK_INT < 26 || packageManager.canRequestPackageInstalls()

    private fun downloadUpdate(url: String) {
        if (!url.lowercase().startsWith(UPDATE_PREFIX) || !url.endsWith(".apk")) { updEvent("error", 0, "bad link"); return }
        if (downloading) return
        downloading = true
        Thread {
            try {
                val dir = File(cacheDir, "updates").apply { mkdirs() }
                dir.listFiles()?.forEach { it.delete() }
                val f = File(dir, "update.apk")
                var u = url; var hops = 0
                var conn: HttpURLConnection
                while (true) {
                    conn = URL(u).openConnection() as HttpURLConnection
                    conn.instanceFollowRedirects = false
                    conn.connectTimeout = 15000; conn.readTimeout = 30000
                    val code = conn.responseCode
                    if (code in 300..399) {
                        u = conn.getHeaderField("Location") ?: throw Exception("redirect")
                        conn.disconnect()
                        if (!u.startsWith("https://") || ++hops > 6) throw Exception("redirect")
                        continue
                    }
                    if (code != 200) throw Exception("HTTP $code")
                    break
                }
                val total = conn.contentLengthLong
                var done = 0L; var last = -1
                conn.inputStream.use { inp ->
                    f.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = inp.read(buf); if (n < 0) break
                            out.write(buf, 0, n); done += n
                            val pct = if (total > 0) (done * 100 / total).toInt() else -1
                            if (pct != last && (pct < 0 || pct - last >= 2)) { last = pct; updEvent("progress", pct) }
                        }
                    }
                }
                conn.disconnect()
                if (f.length() < 100_000) throw Exception("file too small")
                pendingApk = f
                runOnUiThread { promptInstall() }
            } catch (e: Exception) {
                updEvent("error", 0, e.message ?: "download failed")
            } finally { downloading = false }
        }.start()
    }

    private fun promptInstall() {
        val f = pendingApk ?: return
        if (!canInstall()) {
            waitingInstallPerm = true
            updEvent("need_perm", 100)
            try { startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))) }
            catch (_: Exception) { waitingInstallPerm = false; updEvent("perm_denied", 0) }
            return
        }
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.updates", f)
            startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
            updEvent("installing", 100)
        } catch (e: Exception) { updEvent("error", 0, e.message ?: "install failed") }
    }
    override fun onDestroy() { adView?.destroy(); web.destroy(); super.onDestroy() }

    inner class Bridge {
        @JavascriptInterface
        fun device(): String {
            val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
            val dm = resources.displayMetrics
            @Suppress("DEPRECATION")
            val hz = try {
                if (Build.VERSION.SDK_INT >= 30) display?.mode?.refreshRate ?: 60f
                else windowManager.defaultDisplay.refreshRate
            } catch (_: Exception) { 60f }
            // highest refresh rate the screen supports
            @Suppress("DEPRECATION")
            val maxHz = try {
                val modes = if (Build.VERSION.SDK_INT >= 30) display?.supportedModes else windowManager.defaultDisplay.supportedModes
                modes?.maxOfOrNull { it.refreshRate } ?: hz
            } catch (_: Exception) { hz }
            val soc = if (Build.VERSION.SDK_INT >= 31) (Build.SOC_MANUFACTURER + " " + Build.SOC_MODEL).trim() else Build.HARDWARE
            var maxFreq = 0L
            try {
                File("/sys/devices/system/cpu/").listFiles { f -> f.name.matches(Regex("cpu[0-9]+")) }?.forEach { c ->
                    val f = File(c, "cpufreq/cpuinfo_max_freq")
                    if (f.canRead()) maxFreq = maxOf(maxFreq, f.readText().trim().toLongOrNull() ?: 0L)
                }
            } catch (_: Exception) {}
            return JSONObject().apply {
                put("brand", Build.MANUFACTURER)
                put("model", Build.MODEL)
                put("device", Build.DEVICE)
                put("soc", soc)
                put("cores", Runtime.getRuntime().availableProcessors())
                put("cpuMaxMhz", maxFreq / 1000)
                put("ramGB", Math.round(mi.totalMem / 1073741824.0 * 10) / 10.0)
                put("hz", Math.round(hz))
                put("maxHz", Math.round(maxHz))
                put("width", dm.widthPixels)
                put("height", dm.heightPixels)
                put("dpi", dm.densityDpi)
                put("android", Build.VERSION.RELEASE)
                put("sdk", Build.VERSION.SDK_INT)
                put("lowRam", am.isLowRamDevice)
                put("ffInstalled", isInstalled("com.dts.freefireth"))
                put("ffMaxInstalled", isInstalled("com.dts.freefiremax"))
            }.toString()
        }

        @JavascriptInterface
        fun copy(text: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("FF Sensitive", text))
            }
        }

        @JavascriptInterface
        fun vibrate(ms: Int) {
            try {
                val v = if (Build.VERSION.SDK_INT >= 31) (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
                else @Suppress("DEPRECATION") (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
                if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(ms.toLong().coerceIn(5, 400), VibrationEffect.DEFAULT_AMPLITUDE))
                else @Suppress("DEPRECATION") v.vibrate(ms.toLong())
            } catch (_: Exception) {}
        }

        @JavascriptInterface
        fun openGame(max: Boolean): Boolean {
            val pkg = if (max) "com.dts.freefiremax" else "com.dts.freefireth"
            val i = packageManager.getLaunchIntentForPackage(pkg) ?: return false
            runOnUiThread { startActivity(i) }
            return true
        }

        @JavascriptInterface
        fun share(text: String) {
            runOnUiThread {
                startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text) }, "Share"))
            }
        }

        @JavascriptInterface
        fun configUrl(): String = BuildConfig.CONFIG_URL

        @JavascriptInterface
        fun uid(): String {
            val sp = getSharedPreferences("ffs", MODE_PRIVATE)
            var id = sp.getString("uid", null)
            if (id == null || !id.matches(Regex("[a-f0-9]{32}"))) {
                id = java.util.UUID.randomUUID().toString().replace("-", "")
                sp.edit().putString("uid", id).apply()
            }
            return id
        }

        @JavascriptInterface
        fun setPremium(on: Boolean) {
            getSharedPreferences("ffs", MODE_PRIVATE).edit().putBoolean("premium", on).apply()
            runOnUiThread { adHolderView?.visibility = if (on) View.GONE else View.VISIBLE }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            if (!url.startsWith("https://")) return
            runOnUiThread { try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {} }
        }

        @JavascriptInterface
        fun version(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun versionCode(): Int = BuildConfig.VERSION_CODE

        @JavascriptInterface
        fun installUpdate(url: String) = downloadUpdate(url)

        /** The first versions used another package name and a signing key that is retired. */
        @JavascriptInterface
        fun oldAppInstalled(): Boolean = try { packageManager.getPackageInfo(OLD_PACKAGE, 0); true } catch (_: Exception) { false }

        @JavascriptInterface
        fun removeOldApp() = runOnUiThread {
            try { startActivity(Intent(Intent.ACTION_DELETE, Uri.parse("package:$OLD_PACKAGE"))) } catch (_: Exception) {}
        }

        @JavascriptInterface
        fun retryInstall() = runOnUiThread { if (pendingApk != null) promptInstall() }
    }

    private fun isInstalled(pkg: String): Boolean = try {
        if (Build.VERSION.SDK_INT >= 33) packageManager.getPackageInfo(pkg, android.content.pm.PackageManager.PackageInfoFlags.of(0))
        else @Suppress("DEPRECATION") packageManager.getPackageInfo(pkg, 0)
        true
    } catch (_: Exception) { false }

    companion object {
        const val OLD_PACKAGE = "com.zhcreative.ffsensitive"
        const val UPDATE_PREFIX = "https://github.com/farhanzaiyu/ff-sensitive/releases/download/"
    }
}
