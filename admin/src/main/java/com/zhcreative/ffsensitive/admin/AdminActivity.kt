package com.zhcreative.ffsensitive.admin

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

// FF Sensitive Admin — opens the online admin page (sensitivity, settings, HUD codes, tips).
class AdminActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private lateinit var lock: AdminLock
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private val pickImage = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileCb?.onReceiveValue(if (uri != null) arrayOf(uri) else null); fileCb = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        com.zhcreative.update.ZhUpdate.start(this, "")
        web = WebView(this)
        val root = android.widget.FrameLayout(this)
        root.addView(web)
        setContentView(root)
        lock = AdminLock(this, web, HOST, 0xFFFF7A1A.toInt())
        lock.install(root)
        web.setBackgroundColor(0xFF0A0604.toInt())
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (_: Exception) {}
                return true
            }
            override fun onPageFinished(view: WebView, url: String?) { lock.pageFinished(url) }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null); fileCb = cb
                pickImage.launch("image/*"); return true
            }
        }
        if (savedInstanceState == null) web.loadUrl("https://$HOST/admin") else web.restoreState(savedInstanceState)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (web.canGoBack()) web.goBack() else finish() }
        })
    }

    override fun onResume() { super.onResume(); lock.onResume() }
    override fun onStop() { lock.onStop(); super.onStop() }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    companion object { const val HOST = "ff-sensitive.zhsurprise.workers.dev" }
}
