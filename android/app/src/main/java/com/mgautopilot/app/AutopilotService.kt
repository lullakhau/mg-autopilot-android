package com.mgautopilot.app

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.view.ContextThemeWrapper
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.text.NumberFormat
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class AutopilotService : Service() {

    companion object {
        const val CHANNEL_ID = "mg_autopilot_running"
        const val NOTIFICATION_ID = 7777
        const val ACTION_START = "com.mgautopilot.app.START"
        const val ACTION_TOGGLE = "com.mgautopilot.app.TOGGLE"
        const val ACTION_STOP = "com.mgautopilot.app.STOP"

        @Volatile
        private var instance: AutopilotService? = null

        private val pendingApi = ConcurrentHashMap<Long, (Int, String) -> Unit>()
        private val queuedApi = ArrayDeque<QueuedApi>()

        private data class QueuedApi(
            val id: Long,
            val method: String,
            val path: String,
            val body: String,
        )

        fun isRunning(): Boolean = instance != null

        fun apiRequest(
            id: Long,
            method: String,
            path: String,
            body: String,
            callback: (Int, String) -> Unit,
        ) {
            pendingApi[id] = callback
            val svc = instance
            if (svc != null && svc.engineReady) {
                svc.dispatchApiToEngine(id, method, path, body)
            } else {
                synchronized(queuedApi) {
                    queuedApi.addLast(QueuedApi(id, method, path, body))
                }
            }
        }

        fun cancelPendingCallbacks() {
            pendingApi.clear()
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .pingInterval(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }
    private val sockets = ConcurrentHashMap<Int, WebSocket>()
    private lateinit var dataDir: File
    private var engineWebView: WebView? = null
    @Volatile
    private var engineReady = false
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var scheduler: ScheduledExecutorService? = null
    private var lastTitle = "Magic Garden Autopilot"
    private var lastText = "Starting engine…"
    private var lastAutopilot = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        dataDir = File(filesDir, "data").apply { mkdirs() }
        createNotificationChannel()
        startForegroundSafe(buildNotification(lastTitle, lastText, false))
        acquireLocks()
        initEngineWebView()
        startTicker()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE -> {
                mainHandler.post {
                    engineWebView?.evaluateJavascript("globalThis.__mgToggleAutopilot?.()", null)
                }
            }
            ACTION_STOP -> {
                shutdownEngine()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        shutdownEngine()
        instance = null
        super.onDestroy()
    }

    private fun shutdownEngine() {
        scheduler?.shutdownNow()
        scheduler = null
        for ((_, ws) in sockets) {
            try { ws.close(1000, "Service stopped") } catch (_: Exception) {}
        }
        sockets.clear()
        val wv = engineWebView
        engineWebView = null
        engineReady = false
        if (wv != null) {
            mainHandler.post {
                try {
                    wv.evaluateJavascript("globalThis.__mgShutdown?.()", null)
                    wv.destroy()
                } catch (_: Exception) {}
            }
        }
        releaseLocks()
    }

    private fun startForegroundSafe(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun acquireLocks() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MGAutopilot::EngineWakeLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {}

        try {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(mode, "MGAutopilot::WifiLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {}
    }

    private fun releaseLocks() {
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
        wakeLock = null
        try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
        wifiLock = null
    }

    private fun startTicker() {
        val exec = Executors.newSingleThreadScheduledExecutor()
        scheduler = exec
        exec.scheduleWithFixedDelay({
            if (engineReady) {
                mainHandler.post {
                    engineWebView?.evaluateJavascript("globalThis.__mgTick?.()", null)
                }
            }
        }, 2, 1, TimeUnit.SECONDS)

        exec.scheduleWithFixedDelay({
            if (engineReady) {
                mainHandler.post {
                    engineWebView?.evaluateJavascript("globalThis.__mgCatalogRefresh?.()", null)
                }
            }
        }, 6, 6, TimeUnit.HOURS)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun initEngineWebView() {
        val ctx = ContextThemeWrapper(applicationContext, R.style.Theme_MagicGardenAutopilot)
        val wv = WebView(ctx)
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
        }
        wv.addJavascriptInterface(EngineBridge(), "AndroidEngine")
        wv.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    android.util.Log.e("MGEngine", "${msg.message()} (${msg.sourceId()}:${msg.lineNumber()})")
                }
                return true
            }
        }
        wv.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? = AssetServer.intercept(this@AutopilotService, request.url)

            override fun onPageFinished(view: WebView, url: String) {
                engineReady = true
                flushQueuedApi()
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                engineReady = false
                try { view.destroy() } catch (_: Exception) {}
                engineWebView = null
                mainHandler.postDelayed({ if (instance != null) initEngineWebView() }, 500)
                return true
            }
        }
        engineWebView = wv
        wv.loadUrl(AssetServer.ENGINE_URL)
    }

    private fun flushQueuedApi() {
        val batch = mutableListOf<QueuedApi>()
        synchronized(queuedApi) {
            while (queuedApi.isNotEmpty()) batch.add(queuedApi.removeFirst())
        }
        for (q in batch) dispatchApiToEngine(q.id, q.method, q.path, q.body)
    }

    private fun dispatchApiToEngine(id: Long, method: String, path: String, body: String) {
        val js = "globalThis.__mgApi?.($id, ${JSONObject.quote(method)}, ${JSONObject.quote(path)}, ${JSONObject.quote(body)})"
        mainHandler.post {
            engineWebView?.evaluateJavascript(js, null)
        }
    }

    private fun evalEngine(js: String) {
        mainHandler.post {
            engineWebView?.evaluateJavascript(js, null)
        }
    }

    private fun safeFile(rawPath: String): File {
        val name = File(rawPath).name.ifBlank { "data.json" }
        return File(dataDir, name)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Autopilot status",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Keeps Magic Garden Autopilot connected in the background."
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(title: String, text: String, autopilotOn: Boolean): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this, 0, openIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val toggleIntent = Intent(this, AutopilotService::class.java).apply { action = ACTION_TOGGLE }
        val togglePending = PendingIntent.getService(
            this, 1, toggleIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val stopIntent = Intent(this, AutopilotService::class.java).apply { action = ACTION_STOP }
        val stopPending = PendingIntent.getService(
            this, 2, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_leaf)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(openPending)
            .addAction(0, if (autopilotOn) "Pause" else "Resume", togglePending)
            .addAction(0, "Stop", stopPending)
            .build()
    }

    private fun refreshNotification(json: String) {
        try {
            val o = JSONObject(json)
            val phase = o.optString("phase", "offline")
            val autopilot = o.optBoolean("autopilot", false)
            val paused = o.optBoolean("paused", false)
            val hasCookie = o.optBoolean("hasCookie", false)
            val done = o.optInt("done", 0)
            val coins = if (o.isNull("coins")) null else o.optLong("coins")

            val title = when {
                phase == "online" && autopilot && !paused -> "MG Autopilot · Playing"
                phase == "online" && paused -> "MG Autopilot · Snoozed"
                phase == "online" -> "MG Autopilot · Connected"
                phase == "connecting" -> "MG Autopilot · Connecting…"
                phase == "waiting" -> "MG Autopilot · Waiting"
                !hasCookie -> "MG Autopilot · Needs Login"
                else -> "MG Autopilot · Offline"
            }

            val parts = mutableListOf<String>()
            if (coins != null) {
                parts.add("${NumberFormat.getIntegerInstance(Locale.US).format(coins)}c")
            }
            if (done > 0) parts.add("$done actions")
            if (parts.isEmpty()) {
                val msg = o.optString("message", "")
                parts.add(msg.ifBlank { if (hasCookie) "Tap to open controls" else "Paste your cookie in Account" })
            }
            val text = parts.joinToString(" · ")
            if (title == lastTitle && text == lastText && autopilot == lastAutopilot) return
            lastTitle = title
            lastText = text
            lastAutopilot = autopilot
            val nm = getSystemService(NotificationManager::class.java)
            nm.notify(NOTIFICATION_ID, buildNotification(title, text, autopilot))
        } catch (_: Exception) {}
    }

    inner class EngineBridge {
        @JavascriptInterface
        fun readFile(rawPath: String): String? {
            return try {
                val f = safeFile(rawPath)
                if (!f.exists()) null else f.readText(Charsets.UTF_8)
            } catch (_: Exception) {
                null
            }
        }

        @JavascriptInterface
        fun writeFile(rawPath: String, content: String) {
            try {
                val f = safeFile(rawPath)
                f.writeText(content, Charsets.UTF_8)
            } catch (_: Exception) {}
        }

        @JavascriptInterface
        fun renameFile(fromPath: String, toPath: String) {
            try {
                val from = safeFile(fromPath)
                val to = safeFile(toPath)
                if (from.exists()) {
                    if (to.exists()) to.delete()
                    from.renameTo(to)
                }
            } catch (_: Exception) {}
        }

        @JavascriptInterface
        fun httpGet(id: Int, url: String, timeoutMs: Int) {
            val client = if (timeoutMs > 0 && timeoutMs != 25000) {
                httpClient.newBuilder().callTimeout(timeoutMs.toLong(), TimeUnit.MILLISECONDS).build()
            } else {
                httpClient
            }
            val req = try {
                Request.Builder().url(url).get().build()
            } catch (e: Exception) {
                evalEngine("globalThis.__mgHttpReply?.($id, false, 0, '', ${JSONObject.quote(e.message ?: "Bad URL")})")
                return
            }
            client.newCall(req).enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    evalEngine("globalThis.__mgHttpReply?.($id, false, 0, '', ${JSONObject.quote(e.message ?: "Network error")})")
                }

                override fun onResponse(call: Call, response: Response) {
                    response.use { res ->
                        val body = try { res.body?.string() ?: "" } catch (_: Exception) { "" }
                        evalEngine("globalThis.__mgHttpReply?.($id, true, ${res.code}, ${JSONObject.quote(body)}, '')")
                    }
                }
            })
        }

        @JavascriptInterface
        fun wsOpen(id: Int, url: String, headersJson: String) {
            val builder = Request.Builder().url(url)
            try {
                val obj = JSONObject(headersJson)
                val keys = obj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = obj.optString(k, "")
                    if (v.isNotEmpty()) builder.addHeader(k, v)
                }
            } catch (_: Exception) {}

            val ws = httpClient.newWebSocket(builder.build(), object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    evalEngine("globalThis.__mgWsEvent?.($id, 'open', '', '')")
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    evalEngine("globalThis.__mgWsEvent?.($id, 'message', ${JSONObject.quote(text)}, '')")
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    sockets.remove(id)
                    evalEngine("globalThis.__mgWsEvent?.($id, 'error', ${JSONObject.quote(t.message ?: "Socket error")}, '')")
                    evalEngine("globalThis.__mgWsEvent?.($id, 'close', 1006, ${JSONObject.quote(t.message ?: "")})")
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(code, reason)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    sockets.remove(id)
                    evalEngine("globalThis.__mgWsEvent?.($id, 'close', $code, ${JSONObject.quote(reason)})")
                }
            })
            sockets[id] = ws
        }

        @JavascriptInterface
        fun wsSend(id: Int, data: String) {
            sockets[id]?.send(data)
        }

        @JavascriptInterface
        fun wsClose(id: Int, code: Int, reason: String) {
            sockets.remove(id)?.close(code, reason)
        }

        @JavascriptInterface
        fun wsCancel(id: Int) {
            sockets.remove(id)?.cancel()
        }

        @JavascriptInterface
        fun apiReply(reqId: Long, status: Int, bodyJson: String) {
            pendingApi.remove(reqId)?.invoke(status, bodyJson)
        }

        @JavascriptInterface
        fun updateNotification(json: String) {
            mainHandler.post { refreshNotification(json) }
        }
    }
}
