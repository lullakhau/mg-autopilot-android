package com.mgautopilot.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var lastInsets = intArrayOf(0, 0, 0, 0)
    private var uiReady = false

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { /* optional — foreground service still runs regardless */ }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        // Start the persistent background engine service right away.
        val svcIntent = Intent(this, AutopilotService::class.java).apply {
            action = AutopilotService.ACTION_START
        }
        ContextCompat.startForegroundService(this, svcIntent)

        // Ask for notification permission on Android 13+ (Pixel 7)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        // One-time prompt to exempt from Pixel Adaptive Battery for overnight AFK reliability.
        maybeRequestBatteryExemption()

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/www/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#05050A"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                allowFileAccess = false
                allowContentAccess = false
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
            }
            addJavascriptInterface(UiBridge(), "AndroidUI")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val url = request.url
                    return if (url.host == "appassets.androidplatform.net") {
                        false
                    } else {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, url))
                        } catch (_: Exception) {}
                        true
                    }
                }

                override fun onPageFinished(view: WebView, url: String) {
                    uiReady = true
                    pushInsets()
                }
            }
        }

        setContentView(webView)

        // Feed Pixel 7 status bar, hole-punch camera cutout & gesture bar insets into CSS vars.
        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            lastInsets = intArrayOf(
                (bars.top / density).toInt(),
                (bars.bottom / density).toInt(),
                (bars.left / density).toInt(),
                (bars.right / density).toInt(),
            )
            pushInsets()
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.__mgBackPressed?.() === true") { result ->
                    if (result != "true") {
                        moveTaskToBack(true)
                    }
                }
            }
        })

        webView.loadUrl("https://appassets.androidplatform.net/www/index.html")
    }

    private fun pushInsets() {
        if (!uiReady) return
        val (t, b, l, r) = lastInsets
        webView.post {
            webView.evaluateJavascript("window.__mgApplyInsets?.($t, $b, $l, $r)", null)
        }
    }

    private fun maybeRequestBatteryExemption() {
        val prefs = getSharedPreferences("mg_ui", MODE_PRIVATE)
        if (prefs.getBoolean("asked_battery", false)) return
        val pm = getSystemService(PowerManager::class.java) ?: return
        if (pm.isIgnoringBatteryOptimizations(packageName)) return
        prefs.edit().putBoolean("asked_battery", true).apply()
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {}
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        pushInsets()
    }

    override fun onDestroy() {
        AutopilotService.cancelPendingCallbacks()
        try { webView.destroy() } catch (_: Exception) {}
        super.onDestroy()
    }

    inner class UiBridge {
        @JavascriptInterface
        fun apiRequest(id: Long, method: String, pathAndQuery: String, body: String) {
            AutopilotService.apiRequest(id, method, pathAndQuery, body) { status, json ->
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        val js = "window.__mgApiReply?.($id, $status, ${JSONObject.quote(json)})"
                        webView.evaluateJavascript(js, null)
                    }
                }
            }
        }
    }
}
