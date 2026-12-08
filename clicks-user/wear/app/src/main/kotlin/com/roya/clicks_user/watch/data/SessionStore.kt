package com.roya.clicks_user.watch.data

import android.content.Context
import android.net.Uri
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The sign-in the phone app hands to the watch over the Wearable Data Layer
 * (item [PATH], written by the phone's WatchBridge.kt). It is kept on the
 * watch so a request can be sent with the phone left behind.
 */
class SessionStore(private val context: Context) : DataClient.OnDataChangedListener {

    private val prefs = context.getSharedPreferences("sanad_session", Context.MODE_PRIVATE)
    private val _session = MutableStateFlow(read())
    val session: StateFlow<Session> = _session

    private fun read() = Session(
        token = prefs.getString("token", "").orEmpty(),
        baseUrl = prefs.getString("base_url", "").orEmpty(),
        language = prefs.getString("language", "").orEmpty(),
    )

    fun save(session: Session) {
        prefs.edit()
            .putString("token", session.token)
            .putString("base_url", session.baseUrl)
            .putString("language", session.language)
            .apply()
        _session.value = session
    }

    /** A refreshed sign-in keeps the server address and language it came with. */
    fun replaceToken(token: String) = save(_session.value.copy(token = token))

    fun listen() {
        Wearable.getDataClient(context).addListener(this)
    }

    fun stopListening() {
        Wearable.getDataClient(context).removeListener(this)
    }

    /** Reads what the phone last handed over. Quietly does nothing with no phone in reach. */
    suspend fun pull() {
        try {
            val items = withTimeoutOrNull(4000) {
                Wearable.getDataClient(context)
                    .getDataItems(Uri.parse("wear://*$PATH"))
                    .await()
            } ?: return
            try {
                var newest: Pair<Long, Session>? = null
                for (item in items) {
                    val read = fromItem(item) ?: continue
                    if (newest == null || read.first > newest.first) newest = read
                }
                newest?.let { apply(it.second) }
            } finally {
                items.release()
            }
        } catch (_: Exception) {
            // No Play services link: the stored sign-in stays as it is.
        }
    }

    override fun onDataChanged(events: DataEventBuffer) {
        for (event in events) {
            if (event.type != DataEvent.TYPE_CHANGED) continue
            if (event.dataItem.uri.path != PATH) continue
            fromItem(event.dataItem)?.let { apply(it.second) }
        }
    }

    private fun fromItem(item: DataItem): Pair<Long, Session>? = try {
        val map = DataMapItem.fromDataItem(item).dataMap
        map.getLong("updated_at") to Session(
            token = map.getString("token").orEmpty(),
            baseUrl = map.getString("base_url").orEmpty(),
            language = map.getString("language").orEmpty(),
        )
    } catch (_: Exception) {
        null
    }

    private fun apply(fromPhone: Session) {
        // The phone is the authority: signing out there signs the watch out.
        if (fromPhone != _session.value) save(fromPhone)
    }

    companion object {
        const val PATH = "/sanad/session"
    }
}
