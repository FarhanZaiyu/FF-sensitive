package com.zhcreative.ffsensitive.admin

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Fingerprint lock for the admin app.
 * - The admin screen stays covered until the fingerprint (or phone screen lock) is confirmed.
 * - Locks again when the app comes back after 2 minutes in the background.
 * - The admin login is saved encrypted (Android Keystore) the first time it is typed; after a
 *   fingerprint unlock the page gets it through window.ZHAdminApp and signs in by itself.
 */
class AdminLock(
    private val act: AppCompatActivity,
    private val web: WebView,
    private val allowedHost: String,
    private val accent: Int,
) {
    @Volatile private var unlocked = false
    @Volatile private var pageHost: String? = null
    private var leftAt = 0L
    private var prompting = false
    private lateinit var cover: View
    private val prefs = act.getSharedPreferences("zh_admin_lock", android.content.Context.MODE_PRIVATE)

    fun install(root: ViewGroup) {
        web.addJavascriptInterface(Bridge(), "ZHAdminApp")
        cover = buildCover()
        root.addView(cover, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        cover.bringToFront()
    }

    /** Call from onPageFinished (main thread). */
    fun pageFinished(url: String?) {
        pageHost = try { android.net.Uri.parse(url ?: "").host } catch (_: Exception) { null }
        if (unlocked) web.postDelayed({ autoLogin() }, 700)
    }

    fun onResume() {
        if (unlocked && leftAt > 0 && SystemClock.elapsedRealtime() - leftAt > LOCK_AFTER_MS) unlocked = false
        if (!unlocked) { cover.visibility = View.VISIBLE; cover.bringToFront(); prompt() }
    }

    fun onStop() { leftAt = SystemClock.elapsedRealtime() }

    private fun canLock(): Boolean =
        BiometricManager.from(act).canAuthenticate(BIOMETRIC_WEAK or DEVICE_CREDENTIAL) == BiometricManager.BIOMETRIC_SUCCESS

    private fun prompt() {
        if (prompting) return
        if (!canLock()) { openUp(); return } // no fingerprint / screen lock set on this phone
        prompting = true
        val p = BiometricPrompt(act, ContextCompat.getMainExecutor(act), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { prompting = false; openUp() }
            override fun onAuthenticationError(code: Int, msg: CharSequence) { prompting = false }
        })
        p.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("ZH Admin")
                .setSubtitle("Fingerprint vechu open pannunga")
                .setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
                .build()
        )
    }

    private fun openUp() {
        unlocked = true
        leftAt = 0
        cover.animate().alpha(0f).setDuration(220).withEndAction { cover.visibility = View.GONE; cover.alpha = 1f }.start()
        autoLogin()
    }

    private fun autoLogin() {
        web.evaluateJavascript("window.zhAdminAutoLogin&&window.zhAdminAutoLogin()", null)
    }

    private fun buildCover(): View {
        val box = FrameLayout(act).apply { setBackgroundColor(Color.rgb(5, 7, 12)); isClickable = true; isFocusable = true }
        val col = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
        val dp = act.resources.displayMetrics.density
        col.addView(TextView(act).apply { text = "🔒"; textSize = 54f; gravity = Gravity.CENTER })
        col.addView(TextView(act).apply { text = "ZH Admin"; textSize = 22f; setTextColor(Color.WHITE); gravity = Gravity.CENTER; setPadding(0, (8 * dp).toInt(), 0, (4 * dp).toInt()) })
        col.addView(TextView(act).apply { text = "Fingerprint vechu open pannunga"; textSize = 15f; setTextColor(Color.rgb(170, 180, 196)); gravity = Gravity.CENTER })
        col.addView(Button(act).apply {
            text = "Unlock"; isAllCaps = false; textSize = 16f; setTextColor(Color.rgb(8, 10, 16))
            background = GradientDrawable().apply { cornerRadius = 14 * dp; setColor(accent) }
            setPadding((34 * dp).toInt(), (12 * dp).toInt(), (34 * dp).toInt(), (12 * dp).toInt())
            setOnClickListener { prompt() }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = (26 * dp).toInt() })
        box.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        return box
    }

    // ---- encrypted login storage ----
    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        return g.generateKey()
    }

    private fun save(v: String) {
        try {
            val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, key())
            val out = c.iv + c.doFinal(v.toByteArray(Charsets.UTF_8))
            prefs.edit().putString("login", Base64.encodeToString(out, Base64.NO_WRAP)).apply()
        } catch (_: Exception) {}
    }

    private fun load(): String {
        return try {
            val raw = Base64.decode(prefs.getString("login", null) ?: return "", Base64.NO_WRAP)
            val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
            String(c.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8)
        } catch (_: Exception) { "" }
    }

    inner class Bridge {
        private fun trusted() = unlocked && pageHost == allowedHost
        @JavascriptInterface fun savedLogin(): String = if (trusted()) load() else ""
        @JavascriptInterface fun saveLogin(v: String?) { if (trusted() && !v.isNullOrBlank() && v.length < 4000) save(v) }
        @JavascriptInterface fun clearLogin() { if (trusted()) prefs.edit().remove("login").apply() }
        @JavascriptInterface fun isLocked(): Boolean = !unlocked
    }

    companion object {
        private const val ALIAS = "zh_admin_login"
        private const val LOCK_AFTER_MS = 2 * 60 * 1000L
    }
}
