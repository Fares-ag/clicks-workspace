package com.roya.clicks_user.watch.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * An answer from the server. [status] is the HTTP status, or one of:
 *   0   nobody could be reached (no connection on the watch, none on the phone);
 *  -1   nobody is signed in (not on the watch, not on the phone).
 */
data class Reply(val status: Int, val json: JSONObject?) {
    val ok: Boolean get() = status in 200..299
    val code: String? get() = json?.optString("code")?.takeIf { it.isNotEmpty() }

    companion object {
        const val UNREACHABLE = 0
        const val SIGNED_OUT = -1
    }
}

/**
 * How the watch talks to the server (docs/specs/watch-sos/SPEC.md, "Two routes").
 *
 *  1. Directly, over whatever connection the watch has: its own mobile line or
 *     Wi-Fi, or the phone's connection that Wear OS shares over Bluetooth.
 *  2. Through the phone app, when the direct route fails or the watch was
 *     never handed a sign-in: a message to the phone's WatchRelayService,
 *     which sends the same request with the phone's own sign-in.
 *
 * The customer never chooses. A request carries a `client_request_id`, so
 * trying the second route after the first can never make a second SOS.
 */
class Api(private val context: Context, private val store: SessionStore) : MessageClient.OnMessageReceivedListener {

    private val waiting = ConcurrentHashMap<String, CompletableDeferred<JSONObject>>()

    fun listen() {
        Wearable.getMessageClient(context).addListener(this)
    }

    fun stopListening() {
        Wearable.getMessageClient(context).removeListener(this)
    }

    suspend fun state(): Reply = call("GET", "/api/watch/state", null)

    suspend fun createSos(body: JSONObject): Reply = call("POST", "/api/sos", body)

    suspend fun cancelSos(sosId: String): Reply =
        call("POST", "/api/sos/$sosId/cancel", JSONObject().put("reason", "no_longer_needed"))

    private suspend fun call(method: String, path: String, body: JSONObject?): Reply {
        val session = store.session.value
        var refused = false
        if (session.signedIn && online()) {
            var direct = http(session, method, path, body)
            if (direct.status == 401) {
                // An expired sign-in is renewed once, as the phone app does.
                val renewed = renew(session)
                if (renewed != null) direct = http(renewed, method, path, body)
            }
            if (direct.status != Reply.UNREACHABLE && direct.status != 401) return direct
            refused = direct.status == 401
        }
        // The server refused the watch's sign-in, or was not reached: the phone has its own.
        return relay(method, path, body)
            ?: Reply(if (session.signedIn && !refused) Reply.UNREACHABLE else Reply.SIGNED_OUT, null)
    }

    private fun online(): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return true
        val caps = manager.getNetworkCapabilities(manager.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private suspend fun http(session: Session, method: String, path: String, body: JSONObject?): Reply =
        withContext(Dispatchers.IO) {
            var connection: HttpURLConnection? = null
            try {
                connection = (URL(session.baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 7000
                    readTimeout = 12000
                    setRequestProperty("Authorization", "Bearer ${session.token}")
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("X-Sanad-Client", "wear_os")
                    if (method == "POST") {
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        outputStream.use { it.write((body ?: JSONObject()).toString().toByteArray(Charsets.UTF_8)) }
                    }
                }
                val status = connection.responseCode
                val stream = if (status in 200..299) connection.inputStream else connection.errorStream
                val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                Reply(status, parse(text))
            } catch (_: Exception) {
                Reply(Reply.UNREACHABLE, null)
            } finally {
                connection?.disconnect()
            }
        }

    private suspend fun renew(session: Session): Session? {
        val reply = http(session, "POST", "/api/customers/token/refresh", JSONObject())
        val token = reply.json?.optString("token").orEmpty()
        if (!reply.ok || token.isEmpty()) return null
        store.replaceToken(token)
        return store.session.value
    }

    /** Asks the phone app to send the request. Null when no phone answered. */
    private suspend fun relay(method: String, path: String, body: JSONObject?): Reply? {
        val id = UUID.randomUUID().toString()
        val answer = CompletableDeferred<JSONObject>()
        waiting[id] = answer
        return try {
            val nodes = withTimeoutOrNull(3000) {
                Wearable.getNodeClient(context).connectedNodes.await()
            }.orEmpty()
            val phone = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull() ?: return null
            val message = JSONObject().put("id", id).put("method", method).put("path", path)
            if (body != null) message.put("body", body)
            Wearable.getMessageClient(context)
                .sendMessage(phone.id, RELAY_PATH, message.toString().toByteArray(Charsets.UTF_8))
                .await()
            val got = withTimeoutOrNull(25000) { answer.await() } ?: return null
            when (val status = got.optInt("status", 0)) {
                -1 -> Reply(Reply.SIGNED_OUT, null)
                -2, 0 -> Reply(Reply.UNREACHABLE, null)
                else -> Reply(status, parse(got.optString("body")))
            }
        } catch (_: Exception) {
            null
        } finally {
            waiting.remove(id)
        }
    }

    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != RESULT_PATH) return
        val json = parse(String(event.data, Charsets.UTF_8)) ?: return
        waiting[json.optString("id")]?.complete(json)
    }

    private fun parse(text: String): JSONObject? = try {
        if (text.isBlank()) null else JSONObject(text)
    } catch (_: Exception) {
        null
    }

    companion object {
        const val RELAY_PATH = "/sanad/relay"
        const val RESULT_PATH = "/sanad/relay/result"
    }
}
