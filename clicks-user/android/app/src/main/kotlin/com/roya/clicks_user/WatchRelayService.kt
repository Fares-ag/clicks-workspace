package com.roya.clicks_user

import android.content.Context
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Sends a request to the server for a watch that has no connection of its
 * own (docs/specs/watch-sos/SPEC.md, "Through the phone").
 *
 * The watch sends a message at [RELAY_PATH]:
 *   {"id": "...", "method": "GET" | "POST", "path": "/api/...", "body": {...}}
 * and gets one back at [RESULT_PATH]:
 *   {"id": "...", "status": 200, "body": "<the server's answer, as text>"}
 * `status` 0 means the phone could not reach the server, -1 that nobody is
 * signed in on the phone, -2 that the path is not one a watch may call.
 *
 * Android starts this service for the message even when the app is closed.
 */
class WatchRelayService : WearableListenerService() {

    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != RELAY_PATH) return
        val request = try {
            JSONObject(String(event.data, Charsets.UTF_8))
        } catch (e: Exception) {
            return
        }
        val id = request.optString("id")
        val answer = JSONObject().put("id", id)
        val prefs = getSharedPreferences(WatchBridge.PREFS, Context.MODE_PRIVATE)
        val token = prefs.getString(WatchBridge.KEY_TOKEN, "").orEmpty()
        val baseUrl = prefs.getString(WatchBridge.KEY_BASE_URL, "").orEmpty()
        val method = request.optString("method", "GET").uppercase()
        val path = request.optString("path")

        when {
            token.isEmpty() || baseUrl.isEmpty() -> answer.put("status", -1).put("body", "")
            !allowed(method, path) -> answer.put("status", -2).put("body", "")
            else -> {
                val (status, body) = call(baseUrl, token, method, path, request.optJSONObject("body"))
                answer.put("status", status).put("body", body)
            }
        }
        try {
            Tasks.await(
                Wearable.getMessageClient(this)
                    .sendMessage(event.sourceNodeId, RESULT_PATH, answer.toString().toByteArray(Charsets.UTF_8)),
                10, TimeUnit.SECONDS,
            )
        } catch (e: Exception) {
            Log.w(TAG, "The answer did not reach the watch: ${e.message}")
        }
    }

    private fun call(baseUrl: String, token: String, method: String, path: String, body: JSONObject?): Pair<Int, String> {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 8000
                readTimeout = 12000
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
                if (method == "POST") {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    outputStream.use { it.write((body ?: JSONObject()).toString().toByteArray(Charsets.UTF_8)) }
                }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            Pair(status, stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty())
        } catch (e: Exception) {
            Log.w(TAG, "The server was not reached for the watch: ${e.message}")
            Pair(0, "")
        } finally {
            connection?.disconnect()
        }
    }

    companion object {
        const val RELAY_PATH = "/sanad/relay"
        const val RESULT_PATH = "/sanad/relay/result"
        private const val TAG = "WatchRelay"

        private val SOS_CANCEL = Regex("^/api/sos/[0-9a-fA-F]{24}/cancel$")

        /** A watch may read its status, ask for help, and withdraw that request. Nothing else. */
        fun allowed(method: String, path: String): Boolean = when (method) {
            "GET" -> path == "/api/watch/state"
            "POST" -> path == "/api/sos" || SOS_CANCEL.matches(path)
            else -> false
        }
    }
}
