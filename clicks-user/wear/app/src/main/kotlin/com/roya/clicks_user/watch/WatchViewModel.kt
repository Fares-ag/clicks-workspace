package com.roya.clicks_user.watch

import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.wear.remote.interactions.RemoteActivityHelper
import com.roya.clicks_user.watch.data.Api
import com.roya.clicks_user.watch.data.Fix
import com.roya.clicks_user.watch.data.Locator
import com.roya.clicks_user.watch.data.Phase
import com.roya.clicks_user.watch.data.Problem
import com.roya.clicks_user.watch.data.Reply
import com.roya.clicks_user.watch.data.Session
import com.roya.clicks_user.watch.data.SessionStore
import com.roya.clicks_user.watch.data.Vehicle
import com.roya.clicks_user.watch.data.WatchState
import com.roya.clicks_user.watch.tile.SosTileService
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

/** What the watch is showing. One of these at a time. */
sealed interface Screen {
    data object Loading : Screen
    data object Home : Screen
    data object Locating : Screen
    data class Confirm(val fix: Fix, val place: String?) : Screen
    data class PickCar(val fix: Fix, val vehicles: List<Vehicle>) : Screen
    data object Sending : Screen
    data class Live(val state: WatchState) : Screen
    data class CancelAsk(val state: WatchState) : Screen
    /** "completed" or "cancelled". */
    data class Finished(val outcome: String) : Screen
    data class Trouble(val problem: Problem) : Screen
    /** A short word after "Open on phone": it opened, or the phone was not reached. */
    data class Notice(val opened: Boolean, val back: Screen) : Screen
}

/**
 * The watch app's behaviour, as specified in docs/specs/watch-sos/SPEC.md:
 * hold, locate, confirm, send, then follow the request to its end.
 */
class WatchViewModel(app: Application) : AndroidViewModel(app) {

    private val store = SessionStore(app)
    private val api = Api(app, store)
    private val locator = Locator(app)

    private val _screen = MutableStateFlow<Screen>(Screen.Loading)
    val screen: StateFlow<Screen> = _screen
    val session: StateFlow<Session> = store.session

    /** The last answer from the server: the customer's cars and the number to call live here. */
    private var latest: WatchState? = null

    /** The first minutes-left number of this drive: the ring fills as it falls. */
    var etaStart: Int? = null
        private set

    /** One id per request the customer confirmed, kept across retries so it can never be sent twice. */
    private var pendingRequestId: String? = null
    private var pendingSend: Pair<Fix, String?>? = null
    private var announcedFinishedId: String? = null
    private var poll: Job? = null
    private var visible = false

    init {
        store.listen()
        api.listen()
    }

    override fun onCleared() {
        store.stopListening()
        api.stopListening()
    }

    /** Debug builds only: a sign-in given on the command line, to run without a phone. */
    fun debugSession(session: Session) = store.save(session)

    fun onShown() {
        visible = true
        FollowService.visible = true
        // Opened again from a notice: what the follow service last heard is shown
        // at once, not the screen the customer left. The server is asked right after.
        if (_screen.value is Screen.Live) FollowService.latest?.takeIf { it.phase.live }?.let(::onState)
        viewModelScope.launch {
            store.pull()
            refresh()
        }
        poll?.cancel()
        poll = viewModelScope.launch {
            // Every 5 seconds while a request is running, every 30 otherwise. The
            // wait is counted second by second, so it shortens the moment a
            // request starts instead of finishing a long wait first.
            var waited = 0L
            while (true) {
                delay(1_000)
                waited += 1_000
                val busy = _screen.value is Screen.Live || _screen.value is Screen.CancelAsk
                if (visible && waited >= if (busy) 5_000 else 30_000) {
                    waited = 0
                    refresh()
                }
            }
        }
    }

    fun onHidden() {
        visible = false
        FollowService.visible = false
        poll?.cancel()
    }

    private suspend fun refresh() {
        val reply = api.state()
        val current = _screen.value
        when {
            reply.ok && reply.json != null -> onState(WatchState.parse(reply.json))
            reply.status == Reply.SIGNED_OUT || reply.status == 401 || reply.status == 403 ->
                if (current is Screen.Loading || current is Screen.Home) _screen.value = Screen.Trouble(Problem.SIGN_IN)
            else -> if (current is Screen.Loading) _screen.value = Screen.Home
        }
    }

    private fun onState(state: WatchState) {
        latest = state
        SosTileService.remember(getApplication(), state)
        val current = _screen.value
        if (state.phase.live) {
            // Keeps following it once the screen sleeps. Started here, while the app is on the screen.
            if (visible) FollowService.start(getApplication(), state)
            if (state.phase == Phase.EN_ROUTE) {
                val eta = state.etaMinutes
                if (eta != null && (etaStart == null || eta > etaStart!!)) etaStart = eta
            } else {
                etaStart = null
            }
            // A choice the customer is in the middle of is not pulled from under them.
            _screen.value = when (current) {
                is Screen.CancelAsk -> if (state.canCancel) Screen.CancelAsk(state) else Screen.Live(state)
                is Screen.Notice -> current.copy(back = Screen.Live(state))
                else -> Screen.Live(state)
            }
            return
        }
        etaStart = null
        when (current) {
            is Screen.Loading -> _screen.value = Screen.Home
            is Screen.Live, is Screen.CancelAsk -> {
                val fresh = state.lastFinishedId != null && state.lastFinishedId != announcedFinishedId
                announcedFinishedId = state.lastFinishedId ?: announcedFinishedId
                _screen.value = if (fresh && state.lastOutcome != null) Screen.Finished(state.lastOutcome) else Screen.Home
            }
            is Screen.Trouble -> if (current.problem == Problem.SIGN_IN) _screen.value = Screen.Home
            else -> Unit
        }
    }

    /** The SOS button was held to the end. */
    fun onHeld() {
        if (!locator.permitted()) {
            _screen.value = Screen.Trouble(Problem.PERMISSION)
            return
        }
        locate()
    }

    fun onPermission(granted: Boolean) {
        if (granted) locate() else _screen.value = Screen.Trouble(Problem.PERMISSION)
    }

    private fun locate() {
        _screen.value = Screen.Locating
        viewModelScope.launch {
            if (!locator.switchedOn()) {
                _screen.value = Screen.Trouble(Problem.LOCATION_OFF)
                return@launch
            }
            val fix = locator.fix()
            if (_screen.value !is Screen.Locating) return@launch
            if (fix == null || !fix.reliable()) {
                _screen.value = Screen.Trouble(Problem.NO_LOCATION)
                return@launch
            }
            val place = locator.placeName(fix, store.session.value.language)
            if (_screen.value is Screen.Locating) _screen.value = Screen.Confirm(fix, place)
        }
    }

    /** "Send help here". */
    fun onConfirm(fix: Fix) {
        val vehicles = latest?.vehicles.orEmpty()
        if (vehicles.size > 1) {
            _screen.value = Screen.PickCar(fix, vehicles)
        } else {
            send(fix, vehicles.firstOrNull()?.id)
        }
    }

    fun onCarPicked(fix: Fix, vehicleId: String) = send(fix, vehicleId)

    private fun send(fix: Fix, vehicleId: String?) {
        _screen.value = Screen.Sending
        pendingSend = fix to vehicleId
        val requestId = pendingRequestId ?: "watch-${System.currentTimeMillis()}-${UUID.randomUUID().toString().take(12)}"
        pendingRequestId = requestId
        viewModelScope.launch {
            val body = JSONObject()
                .put("latitude", fix.latitude)
                .put("longitude", fix.longitude)
                .put("accuracy_m", fix.accuracyM.toDouble())
                .put("fix_time", Instant.ofEpochMilli(fix.timeMs).toString())
                .put("location_source", "gps")
                .put("created_via", "wear_os")
                .put("client_request_id", requestId)
            if (vehicleId != null) body.put("customer_vehicle_id", vehicleId) else body.put("skip_vehicle", true)

            val reply = api.createSos(body)
            when {
                reply.ok -> {
                    forgetPending()
                    _screen.value = Screen.Live(placeholder(reply.json?.optString("sos_id")))
                    refresh()
                }
                reply.status == Reply.SIGNED_OUT || reply.status == 401 -> _screen.value = Screen.Trouble(Problem.SIGN_IN)
                reply.status == Reply.UNREACHABLE -> _screen.value = Screen.Trouble(Problem.NO_CONNECTION)
                else -> {
                    forgetPending()
                    val problem = Problem.ofCreateCode(reply.code)
                    if (problem == Problem.ALREADY_OPEN) {
                        // The request exists already (sent from the phone, or a moment ago): show it.
                        refresh()
                        if (_screen.value is Screen.Sending) _screen.value = Screen.Trouble(problem)
                    } else {
                        _screen.value = Screen.Trouble(problem)
                    }
                }
            }
        }
    }

    private fun forgetPending() {
        pendingRequestId = null
        pendingSend = null
    }

    /** What is shown between "sent" and the server's first status answer. */
    private fun placeholder(sosId: String?) = WatchState(
        phase = Phase.FINDING, sosId = sosId?.takeIf { it.isNotEmpty() }, jobId = null, technician = null,
        etaMinutes = null, fee = null, canCancel = true, canRequest = false,
        supportPhone = latest?.supportPhone, vehicles = latest?.vehicles.orEmpty(),
        lastOutcome = null, lastFinishedId = null,
    )

    /** The one button on a problem screen. */
    fun onRetry(problem: Problem) {
        when (problem) {
            Problem.NO_CONNECTION -> pendingSend?.let { send(it.first, it.second) } ?: reload()
            Problem.NO_LOCATION, Problem.LOCATION_OFF -> locate()
            Problem.SIGN_IN, Problem.ALREADY_OPEN, Problem.CANCEL_FAILED -> reload()
            else -> goHome()
        }
    }

    private fun reload() {
        _screen.value = Screen.Loading
        viewModelScope.launch {
            store.pull()
            refresh()
            if (_screen.value is Screen.Loading) _screen.value = Screen.Home
        }
    }

    fun goHome() {
        forgetPending()
        _screen.value = Screen.Home
    }

    fun onCancelAsked(state: WatchState) {
        if (state.canCancel) _screen.value = Screen.CancelAsk(state)
    }

    fun onCancelRefused(state: WatchState) {
        _screen.value = Screen.Live(state)
    }

    fun onCancelConfirmed(state: WatchState) {
        val sosId = state.sosId ?: return
        _screen.value = Screen.Sending
        viewModelScope.launch {
            val reply = api.cancelSos(sosId)
            _screen.value = if (reply.ok) Screen.Finished("cancelled") else Screen.Trouble(Problem.CANCEL_FAILED)
        }
    }

    /** "Open on phone": brings the phone app forward on the live request. */
    fun openOnPhone() {
        val back = _screen.value.let { if (it is Screen.Notice) it.back else it }
        viewModelScope.launch {
            val intent = Intent(Intent.ACTION_VIEW)
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .setData(Uri.parse("sanadrsa://open"))
            val opened = try {
                withTimeoutOrNull(6000) {
                    RemoteActivityHelper(getApplication()).startRemoteActivity(intent).await()
                    true
                } ?: false
            } catch (_: Exception) {
                false
            }
            _screen.value = Screen.Notice(opened, back)
            delay(2200)
            (_screen.value as? Screen.Notice)?.let { _screen.value = it.back }
        }
    }

    /** "Call": the technician once there is one, Sanad's support line before that. */
    fun call() {
        val number = latest?.callNumber
        if (number.isNullOrBlank()) {
            openOnPhone()
            return
        }
        val dial = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            getApplication<Application>().startActivity(dial)
        } catch (_: ActivityNotFoundException) {
            // A watch that cannot dial hands the number to the phone.
            viewModelScope.launch {
                try {
                    val onPhone = Intent(Intent.ACTION_VIEW).addCategory(Intent.CATEGORY_BROWSABLE).setData(Uri.parse("tel:$number"))
                    RemoteActivityHelper(getApplication()).startRemoteActivity(onPhone).await()
                } catch (_: Exception) {
                }
            }
        }
    }
}
