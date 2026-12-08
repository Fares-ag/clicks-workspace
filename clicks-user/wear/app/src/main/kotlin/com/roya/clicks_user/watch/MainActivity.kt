package com.roya.clicks_user.watch

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.roya.clicks_user.watch.data.Session
import com.roya.clicks_user.watch.ui.Actions
import com.roya.clicks_user.watch.ui.CancelAskScreen
import com.roya.clicks_user.watch.ui.ConfirmScreen
import com.roya.clicks_user.watch.ui.FinishedScreen
import com.roya.clicks_user.watch.ui.HomeScreen
import com.roya.clicks_user.watch.ui.LiveScreen
import com.roya.clicks_user.watch.ui.LoadingScreen
import com.roya.clicks_user.watch.ui.LocatingScreen
import com.roya.clicks_user.watch.ui.NoticeScreen
import com.roya.clicks_user.watch.ui.PickCarScreen
import com.roya.clicks_user.watch.ui.SendingScreen
import com.roya.clicks_user.watch.ui.TroubleScreen
import com.roya.clicks_user.watch.ui.WatchTheme
import java.util.Locale

class MainActivity : ComponentActivity() {

    private val model: WatchViewModel by viewModels()

    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        model.onPermission(result.values.any { it })
    }

    /** Asked once a request is running, for the notices that follow it (FollowService). */
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        readDebugSession(intent)

        setContent {
            val screen by model.screen.collectAsStateWithLifecycle()
            val session by model.session.collectAsStateWithLifecycle()
            // The phone app's language; the watch's own until the phone has said.
            val language = session.language.ifEmpty { Locale.getDefault().language }

            val actions = remember {
                Actions(
                    held = model::onHeld,
                    confirm = model::onConfirm,
                    pickCar = model::onCarPicked,
                    askCancel = model::onCancelAsked,
                    cancelNo = model::onCancelRefused,
                    cancelYes = model::onCancelConfirmed,
                    retry = model::onRetry,
                    allowLocation = {
                        askLocation.launch(
                            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
                        )
                    },
                    home = model::goHome,
                    call = model::call,
                    phone = model::openOnPhone,
                )
            }

            val live = screen is Screen.Live
            LaunchedEffect(live) {
                if (live && Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                ) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            }

            WatchTheme(language) {
                // Swiping back leaves a step of asking; it never cancels a sent request.
                BackHandler(
                    enabled = screen is Screen.Locating || screen is Screen.Confirm || screen is Screen.PickCar ||
                        screen is Screen.Trouble || screen is Screen.Finished,
                    onBack = model::goHome,
                )
                when (val s = screen) {
                    Screen.Loading -> LoadingScreen()
                    Screen.Home -> HomeScreen(actions)
                    Screen.Locating -> LocatingScreen()
                    is Screen.Confirm -> ConfirmScreen(s.fix, s.place, actions)
                    is Screen.PickCar -> PickCarScreen(s.fix, s.vehicles, actions)
                    Screen.Sending -> SendingScreen()
                    is Screen.Live -> LiveScreen(s.state, model.etaStart, actions)
                    is Screen.CancelAsk -> CancelAskScreen(s.state, actions)
                    is Screen.Finished -> FinishedScreen(s.outcome, actions)
                    is Screen.Trouble -> TroubleScreen(s.problem, actions)
                    is Screen.Notice -> NoticeScreen(s.opened)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readDebugSession(intent)
    }

    override fun onResume() {
        super.onResume()
        model.onShown()
    }

    override fun onPause() {
        model.onHidden()
        super.onPause()
    }

    /**
     * Debug builds only, to run the watch app with no phone beside it:
     *   adb shell am start -n com.roya.clicks_user/.watch.MainActivity \
     *     --es debug_token TOKEN --es debug_base_url http://10.0.2.2:5000 --es debug_language en
     */
    private fun readDebugSession(intent: Intent?) {
        if (!BuildConfig.DEBUG || intent == null) return
        val token = intent.getStringExtra("debug_token") ?: return
        model.debugSession(
            Session(
                token = token,
                baseUrl = intent.getStringExtra("debug_base_url").orEmpty(),
                language = intent.getStringExtra("debug_language") ?: "en",
            )
        )
    }
}
