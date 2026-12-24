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
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private var errorBanner: TextView? = null
    private var lastInsets = intArrayOf(0, 0, 0, 0)
    private var uiReady = false
    private var batteryPromptScheduled = false

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { /* optional — foreground service still runs regardless */ }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        // Start the persistent background engine service right away.
        try {
            val svcIntent = Intent(this, AutopilotService::class.java).apply {
                action = AutopilotService.ACTION_START
            }
            ContextCompat.startForegroundService(this, svcIntent)
        } catch (e: Exception) {
            Log.e("MGApp", "Failed to start AutopilotService", e)
        }

        // Ask for notification permission on Android 13+ (Pixel 7)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#05050A"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        webView = createUiWebView()
        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(rootLayout)

        // Feed Pixel 7 status bar, hole-punch camera cutout & gesture bar insets into CSS vars.
        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { _, insets ->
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
            insets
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

        webView.loadUrl(AssetServer.UI_URL)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createUiWebView(): WebView {
        return WebView(this).apply {
            // Do NOT force View.LAYER_TYPE_HARDWARE on WebView itself (causes black frames on Pixel Mali GPUs).
            setBackgroundColor(Color.parseColor("#05050A"))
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
                // Slightly lower effective DPI on high-density Pixel displays for comfortable reading & touch targets.
                textZoom = 122
            }
            addJavascriptInterface(UiBridge(), "AndroidUI")
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                    if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                        Log.e("MGWeb", "${msg.message()} (${msg.sourceId()}:${msg.lineNumber()})")
                        showError("UI error: ${msg.message()}")
                    }
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? = AssetServer.intercept(this@MainActivity, request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val url = request.url
                    return if (url.host == AssetServer.HOST) {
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
                    if (!batteryPromptScheduled) {
                        batteryPromptScheduled = true
                        view.postDelayed({ maybeRequestBatteryExemption() }, 2000)
                    }
                }

                override fun onReceivedError(
                    view: WebView,
                    request: WebResourceRequest,
                    error: WebResourceError,
                ) {
                    if (request.isForMainFrame) {
                        showError("Failed to load UI: ${error.description}")
                    }
                }

                override fun onReceivedHttpError(
                    view: WebView,
                    request: WebResourceRequest,
                    errorResponse: WebResourceResponse,
                ) {
                    if (request.isForMainFrame || request.url.host == AssetServer.HOST) {
                        showError("Asset error ${errorResponse.statusCode}: ${request.url.path}")
                    }
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    uiReady = false
                    rootLayout.removeView(view)
                    try { view.destroy() } catch (_: Exception) {}
                    webView = createUiWebView()
                    rootLayout.addView(
                        webView,
                        0,
                        FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT,
                        ),
                    )
                    webView.loadUrl(AssetServer.UI_URL)
                    return true
                }
            }
        }
    }

    private fun showError(msg: String) {
        runOnUiThread {
            val tv = errorBanner ?: TextView(this).apply {
                setTextColor(Color.WHITE)
                setBackgroundColor(Color.parseColor("#B91C1C"))
                setPadding(36, 96, 36, 28)
                textSize = 13f
                gravity = Gravity.START
                setOnClickListener { visibility = View.GONE }
            }.also {
                errorBanner = it
                rootLayout.addView(
                    it,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        Gravity.TOP,
                    ),
                )
            }
            tv.text = msg
            tv.visibility = View.VISIBLE
        }
    }

    private fun pushInsets() {
        if (!uiReady) return
        val (t, b, l, r) = lastInsets
        webView.post {
            webView.evaluateJavascript("window.__mgApplyInsets?.($t, $b, $l, $r)", null)
        }
    }

    private fun maybeRequestBatteryExemption() {
        if (isFinishing || isDestroyed) return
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
