package com.roya.clicks_user.watch.ui

import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.SoundPool
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import com.roya.clicks_user.watch.R
import kotlinx.coroutines.delay

/** One sweep of the radar, and so one ping. */
const val SWEEP_MS = 2600

/**
 * The sonar ping heard while the watch is finding a technician: one ping per
 * sweep of the radar, for as long as that screen is showing.
 *
 * It follows the watch's own sound setting: silent or vibrate-only means no
 * sound. A watch with no speaker, or one that is muted, gets a light tap on
 * the wrist instead, so the customer still feels that the search is going on.
 */
@Composable
fun SonarPing() {
    val context = LocalContext.current
    val sonar = remember { Sonar(context.applicationContext) }
    DisposableEffect(sonar) { onDispose { sonar.release() } }
    LaunchedEffect(sonar) {
        delay(350) // lets the sound load, and the screen settle
        while (true) {
            sonar.ping()
            delay(SWEEP_MS.toLong())
        }
    }
}

private class Sonar(private val context: Context) {
    private val audio = context.getSystemService(AudioManager::class.java)
    private val pool: SoundPool = SoundPool.Builder()
        .setMaxStreams(1)
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        )
        .build()
    private var loaded = false
    private val sound: Int

    init {
        pool.setOnLoadCompleteListener { _, _, status -> loaded = status == 0 }
        sound = pool.load(context, R.raw.sonar_ping, 1)
    }

    private fun hasSpeaker(): Boolean {
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_AUDIO_OUTPUT)) return false
        val outputs = audio?.getDevices(AudioManager.GET_DEVICES_OUTPUTS).orEmpty()
        return outputs.any {
            it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER ||
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
        }
    }

    fun ping() {
        val soundOn = audio?.ringerMode == AudioManager.RINGER_MODE_NORMAL
        if (loaded && soundOn && hasSpeaker()) {
            pool.play(sound, 0.7f, 0.7f, 1, 0, 1f)
            return
        }
        // No speaker, or the watch is muted: a light tap, unless the watch is fully silent.
        if (audio?.ringerMode == AudioManager.RINGER_MODE_SILENT) return
        try {
            context.getSystemService(Vibrator::class.java)?.vibrate(VibrationEffect.createOneShot(28, 70))
        } catch (_: Exception) {
        }
    }

    fun release() {
        pool.release()
    }
}
