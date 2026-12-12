package com.roya.sanad_finance

import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// FlutterFragmentActivity: the fingerprint / face prompt (local_auth) needs it.
class MainActivity : FlutterFragmentActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // "Hide the app in recent apps" under More: no screenshots or screen
        // recording, and the app shows blank in the recent-apps switcher.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "sanad/secure").setMethodCallHandler { call, result ->
            if (call.method == "set") {
                val on = call.arguments as? Boolean ?: true
                runOnUiThread {
                    if (on) window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
                    else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                }
                result.success(on)
            } else {
                result.notImplemented()
            }
        }
    }
}
