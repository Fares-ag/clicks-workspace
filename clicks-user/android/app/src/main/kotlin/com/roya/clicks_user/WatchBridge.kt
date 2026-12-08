package com.roya.clicks_user

import android.content.Context
import android.util.Log
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * The phone's half of the watch link (docs/specs/watch-sos/SPEC.md).
 *
 * The Flutter app calls `setSession` / `clearSession` on the channel
 * `sanad/watch`. The sign-in is kept here for [WatchRelayService] and put on
 * the Wearable Data Layer at [SESSION_PATH], where the watch app (same
 * package name, same signing key) reads it. A phone with no watch, or with
 * no Google Play services, simply has nobody listening.
 */
object WatchBridge {
    const val CHANNEL = "sanad/watch"
    const val SESSION_PATH = "/sanad/session"
    const val PREFS = "sanad_watch"
    const val KEY_TOKEN = "token"
    const val KEY_BASE_URL = "base_url"
    const val KEY_LANGUAGE = "language"
    private const val TAG = "WatchBridge"

    fun register(engine: FlutterEngine, context: Context) {
        MethodChannel(engine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "setSession" -> {
                    val token = call.argument<String>("token").orEmpty()
                    val baseUrl = call.argument<String>("base_url").orEmpty()
                    val language = call.argument<String>("language") ?: "en"
                    save(context, token, baseUrl, language)
                    result.success(null)
                }
                "clearSession" -> {
                    save(context, "", "", "en")
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun save(context: Context, token: String, baseUrl: String, language: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_BASE_URL, baseUrl)
            .putString(KEY_LANGUAGE, language)
            .apply()
        try {
            val request = PutDataMapRequest.create(SESSION_PATH).apply {
                dataMap.putString(KEY_TOKEN, token)
                dataMap.putString(KEY_BASE_URL, baseUrl)
                dataMap.putString(KEY_LANGUAGE, language)
                // A changed value is what makes the Data Layer deliver it.
                dataMap.putLong("updated_at", System.currentTimeMillis())
            }.asPutDataRequest().setUrgent()
            Wearable.getDataClient(context).putDataItem(request)
                .addOnFailureListener { Log.w(TAG, "The sign-in was not passed to the watch: ${it.message}") }
        } catch (e: Exception) {
            Log.w(TAG, "No watch link on this phone: ${e.message}")
        }
    }
}
