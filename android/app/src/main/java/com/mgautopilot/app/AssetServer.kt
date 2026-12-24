package com.mgautopilot.app

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

object AssetServer {
    const val HOST = "appassets.androidplatform.net"
    const val UI_URL = "https://$HOST/www/index.html"
    const val ENGINE_URL = "https://$HOST/www/engine.html"

    private fun mimeFor(path: String): Pair<String, String?> = when {
        path.endsWith(".html") -> "text/html" to "UTF-8"
        path.endsWith(".js") || path.endsWith(".mjs") -> "text/javascript" to "UTF-8"
        path.endsWith(".css") -> "text/css" to "UTF-8"
        path.endsWith(".json") -> "application/json" to "UTF-8"
        path.endsWith(".svg") -> "image/svg+xml" to "UTF-8"
        path.endsWith(".png") -> "image/png" to null
        path.endsWith(".webp") -> "image/webp" to null
        path.endsWith(".jpg") || path.endsWith(".jpeg") -> "image/jpeg" to null
        else -> "application/octet-stream" to null
    }

    fun intercept(context: Context, uri: Uri): WebResourceResponse? {
        if (uri.host != HOST) return null
        val rawPath = uri.path ?: return null
        if (rawPath == "/favicon.ico") {
            return WebResourceResponse("image/x-icon", null, 204, "No Content", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        // Explicitly map /www/<file> -> assets/www/<file> (WebViewAssetLoader would strip /www/!)
        val assetPath = when {
            rawPath.startsWith("/www/") -> rawPath.removePrefix("/")
            rawPath.startsWith("/assets/") -> rawPath.removePrefix("/assets/")
            rawPath == "/" || rawPath == "/index.html" -> "www/index.html"
            else -> return WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream("Not Found".toByteArray()))
        }
        if (assetPath.contains("..")) {
            return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream("Forbidden".toByteArray()))
        }
        return try {
            val (mime, encoding) = mimeFor(assetPath)
            val stream = context.assets.open(assetPath)
            val headers = mapOf(
                "Cache-Control" to "no-store",
                "Access-Control-Allow-Origin" to "https://$HOST",
            )
            WebResourceResponse(mime, encoding, 200, "OK", headers, stream)
        } catch (_: Exception) {
            WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream("Missing asset: $assetPath".toByteArray()))
        }
    }
}
