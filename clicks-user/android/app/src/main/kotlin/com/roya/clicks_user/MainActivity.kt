package com.roya.clicks_user

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Hands the customer's sign-in to their watch (docs/specs/watch-sos).
        WatchBridge.register(flutterEngine, applicationContext)
    }
}
