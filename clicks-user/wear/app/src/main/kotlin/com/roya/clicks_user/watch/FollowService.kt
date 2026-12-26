package com.roya.clicks_user.watch

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status
import com.roya.clicks_user.watch.data.Api
import com.roya.clicks_user.watch.data.Phase
import com.roya.clicks_user.watch.data.Reply
import com.roya.clicks_user.watch.data.SessionStore
import com.roya.clicks_user.watch.data.WatchState
import com.roya.clicks_user.watch.tile.SosTileService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Follows a running request while the app is off the screen.
 *
 * A watch screen sleeps after a few seconds and the app falls back to the
 * watch face; without this the customer would not hear that a technician was
 * found, set off or arrived until they opened the app again. While a request
 * runs, this service asks the server every [EVERY_MS], keeps an ongoing
 * activity (the app's icon on the watch face and in Recents, one tap back to
 * the app), and buzzes with a short notice each time the request moves on.
 * It stops by itself when the request ends.
 */
class FollowService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var store: SessionStore
    private lateinit var api: Api
    private var loop: Job? = null
    private var lastPhase: Phase? = null
    private var lastFinishedId: String? = null
    private var startedAt = 0L
    /** Keeps the processor awake between checks: with the screen off it sleeps and the timer stops. */
    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = SessionStore(this)
        store.listen()
        api = Api(this, store)
        api.listen()
        channels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val phase = Phase.of(intent?.getStringExtra(EXTRA_PHASE))
        if (lastPhase == null) {
            // The phase the customer saw on the screen is not announced again.
            lastPhase = phase
            lastFinishedId = intent?.getStringExtra(EXTRA_FINISHED_ID)
            startedAt = System.currentTimeMillis()
            awake = getSystemService(PowerManager::class.java)
                ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sanad:follow-request")
                ?.apply { setReferenceCounted(false); acquire(GIVE_UP_MS) }
        }
        val text = words(this).status(phase, intent?.getStringExtra(EXTRA_TECH), intent?.getIntExtra(EXTRA_ETA, -1)?.takeIf { it >= 0 })
        ServiceCompat.startForeground(
            this, ONGOING_ID, ongoing(text),
            if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0,
        )
        if (loop == null) loop = scope.launch { follow() }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        scope.cancel()
        awake?.takeIf { it.isHeld }?.release()
        store.stopListening()
        api.stopListening()
        running = false
        latest = null
        super.onDestroy()
    }

    private suspend fun follow() {
        while (true) {
            delay(EVERY_MS)
            if (System.currentTimeMillis() - startedAt > GIVE_UP_MS) break
            val reply = api.state()
            if (reply.status == Reply.SIGNED_OUT || reply.status == 401 || reply.status == 403) break
            val json = reply.json
            if (!reply.ok || json == null) continue // No connection for now: try again.
            val state = WatchState.parse(json)
            SosTileService.remember(this, state)
            if (state.phase.live) {
                latest = state
                val text = words(this).status(state.phase, state.technician?.firstName, state.etaMinutes)
                NotificationManagerCompat.from(this).takeIf { notificationsAllowed() }?.notify(ONGOING_ID, ongoing(text))
                if (state.phase != lastPhase) {
                    lastPhase = state.phase
                    announce(words(this).headline(state.phase, state.technician?.firstName, state.etaMinutes))
                }
            } else {
                if (state.lastFinishedId != null && state.lastFinishedId != lastFinishedId && state.lastOutcome != null) {
                    announce(words(this).finished(state.lastOutcome))
                }
                break
            }
        }
        stopSelf()
    }

    /** One buzz, and a notice the customer can tap to open the app. On the screen already, only the buzz. */
    private fun announce(line: Pair<String, String>) {
        // The app can stay "on the screen" while the screen itself is off: count only a lit screen.
        val seen = visible && getSystemService(PowerManager::class.java)?.isInteractive == true
        if (seen || !notificationsAllowed()) {
            buzz(this)
            return
        }
        val note = NotificationCompat.Builder(this, CHANNEL_UPDATES)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(line.first)
            .setContentText(line.second)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVibrate(PATTERN)
            .setAutoCancel(true)
            .setContentIntent(openApp(this))
            .build()
        NotificationManagerCompat.from(this).notify(UPDATE_ID, note)
    }

    private fun ongoing(text: String): android.app.Notification {
        val open = openApp(this)
        val builder = NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(open)
        OngoingActivity.Builder(this, ONGOING_ID, builder)
            .setStaticIcon(R.drawable.ic_notify)
            .setTouchIntent(open)
            .setStatus(Status.Builder().addTemplate(text).build())
            .build()
            .apply(this)
        return builder.build()
    }

    private fun notificationsAllowed(): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** The wording in the phone app's language, as the screens use it. */
    private class Words(private val c: Context) {
        fun status(phase: Phase, name: String?, eta: Int?): String = when (phase) {
            Phase.FINDING -> c.getString(R.string.finding_title)
            Phase.FEE_DUE -> c.getString(R.string.pay_title)
            Phase.ASSIGNED -> name?.let { c.getString(R.string.coming_named, it) } ?: c.getString(R.string.your_technician)
            Phase.EN_ROUTE -> if (eta != null) "${c.getString(R.string.on_the_way)} · $eta ${c.getString(R.string.min)}" else c.getString(R.string.on_the_way)
            Phase.ARRIVED -> name?.let { c.getString(R.string.arrived_named, it) } ?: c.getString(R.string.arrived)
            Phase.IN_PROGRESS -> c.getString(R.string.in_progress_title)
            Phase.ON_HOLD -> c.getString(R.string.on_hold_title)
            else -> c.getString(R.string.app_name)
        }

        fun headline(phase: Phase, name: String?, eta: Int?): Pair<String, String> = when (phase) {
            Phase.ASSIGNED -> c.getString(R.string.your_technician) to (name ?: "")
            Phase.EN_ROUTE -> c.getString(R.string.on_the_way) to
                (name?.let { c.getString(R.string.coming_named, it) } ?: c.getString(R.string.coming)) +
                (eta?.let { " · $it ${c.getString(R.string.min)}" } ?: "")
            Phase.ARRIVED -> c.getString(R.string.at_your_location) to
                (name?.let { c.getString(R.string.arrived_named, it) } ?: c.getString(R.string.arrived))
            Phase.IN_PROGRESS -> c.getString(R.string.in_progress_title) to
                (name?.let { c.getString(R.string.working_named, it) } ?: c.getString(R.string.working))
            Phase.ON_HOLD -> c.getString(R.string.on_hold_title) to c.getString(R.string.on_hold_body)
            Phase.FEE_DUE -> c.getString(R.string.pay_title) to c.getString(R.string.open_on_phone)
            else -> c.getString(R.string.app_name) to status(phase, name, eta)
        }

        fun finished(outcome: String): Pair<String, String> =
            if (outcome == "cancelled") c.getString(R.string.cancelled_title) to c.getString(R.string.cancelled_body)
            else c.getString(R.string.complete_title) to c.getString(R.string.complete_body)
    }

    private fun words(base: Context): Words {
        val language = store.session.value.language
        if (language.isEmpty()) return Words(base)
        val config = Configuration(base.resources.configuration).apply { setLocale(Locale.forLanguageTag(language)) }
        return Words(base.createConfigurationContext(config))
    }

    companion object {
        private const val EVERY_MS = 10_000L
        /** A request is never followed for longer than this. */
        private const val GIVE_UP_MS = 6 * 60 * 60 * 1000L
        private const val ONGOING_ID = 41
        private const val UPDATE_ID = 42
        private const val CHANNEL_ONGOING = "request_ongoing"
        private const val CHANNEL_UPDATES = "request_updates"
        private const val EXTRA_PHASE = "phase"
        private const val EXTRA_TECH = "tech"
        private const val EXTRA_ETA = "eta"
        private const val EXTRA_FINISHED_ID = "finished_id"
        private val PATTERN = longArrayOf(0, 180, 120, 180)

        /** The app is on the screen: it shows the change itself. */
        @Volatile var visible = false

        @Volatile private var running = false

        /** What the server last said about the running request: the app shows it at once when it is opened again. */
        @Volatile var latest: WatchState? = null
            private set

        /** Starts following [state]. Called while the app is on the screen (a service cannot start from the background). */
        fun start(context: Context, state: WatchState) {
            if (running) return
            val intent = Intent(context, FollowService::class.java)
                .putExtra(EXTRA_PHASE, state.phase.wire)
                .putExtra(EXTRA_TECH, state.technician?.firstName)
                .putExtra(EXTRA_ETA, state.etaMinutes ?: -1)
                .putExtra(EXTRA_FINISHED_ID, state.lastFinishedId)
            try {
                ContextCompat.startForegroundService(context, intent)
                running = true
            } catch (_: Exception) {
                // Not allowed now (the app has just left the screen): the next time it is shown, it tries again.
            }
        }

        fun buzz(context: Context) {
            val vibrator = context.getSystemService(Vibrator::class.java) ?: return
            vibrator.vibrate(VibrationEffect.createWaveform(PATTERN, -1))
        }

        private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        private fun channels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ONGOING, context.getString(R.string.channel_ongoing), NotificationManager.IMPORTANCE_LOW)
            )
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_UPDATES, context.getString(R.string.channel_updates), NotificationManager.IMPORTANCE_HIGH).apply {
                    enableVibration(true)
                    vibrationPattern = PATTERN
                }
            )
        }
    }
}
