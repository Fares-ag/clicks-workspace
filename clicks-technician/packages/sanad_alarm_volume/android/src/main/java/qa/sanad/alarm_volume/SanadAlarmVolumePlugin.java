package qa.sanad.alarm_volume;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import io.flutter.embedding.engine.plugins.FlutterPlugin;
import io.flutter.plugin.common.MethodCall;
import io.flutter.plugin.common.MethodChannel;

/**
 * Raises the alarm stream to full volume for an urgent job alert, and plays
 * the alert's looping alarm: the app's own new-job sound (res/raw/job_urgent),
 * or the phone's alarm tone if that cannot play.
 *
 * The alarm is one ringtone for the whole app. A job alert can be raised by
 * two Flutter engines at once (the open app and the engine that handles a
 * push), and each used to start its own copy, so two alarms played together.
 * Here a second start finds the first still playing and does nothing, and a
 * stop from either engine stops it.
 *
 * Registered with every Flutter engine, including the ones Android starts with
 * no screen to handle a push or a notification button, which is where a job
 * alert is usually raised.
 */
public class SanadAlarmVolumePlugin implements FlutterPlugin, MethodChannel.MethodCallHandler {
    private static final Object ALARM_LOCK = new Object();
    private static Ringtone alarm;

    private MethodChannel channel;
    private Context context;

    @Override
    public void onAttachedToEngine(FlutterPluginBinding binding) {
        context = binding.getApplicationContext();
        channel = new MethodChannel(binding.getBinaryMessenger(), "qa.sanad/alarm_volume");
        channel.setMethodCallHandler(this);
    }

    @Override
    public void onDetachedFromEngine(FlutterPluginBinding binding) {
        if (channel != null) {
            channel.setMethodCallHandler(null);
            channel = null;
        }
        context = null;
    }

    @Override
    public void onMethodCall(MethodCall call, MethodChannel.Result result) {
        switch (call.method) {
            case "boostToMax":
                result.success(boostToMax());
                break;
            case "startAlarm":
                result.success(startAlarm());
                break;
            case "stopAlarm":
                stopAlarm();
                result.success(true);
                break;
            case "isAlarmPlaying":
                result.success(isAlarmPlaying());
                break;
            default:
                result.notImplemented();
        }
    }

    /** True when the alarm is playing after this call (started now or already). */
    private boolean startAlarm() {
        synchronized (ALARM_LOCK) {
            try {
                if (alarm != null && alarm.isPlaying()) return true;
                if (alarm != null) {
                    alarm.stop();
                    alarm = null;
                }
                // Sanad's own new-job sound (res/raw/job_urgent) first; the
                // phone's alarm tone only if the app's sound cannot play.
                if (play(appSoundUri())) return true;
                Uri uri = RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_ALARM);
                if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                // A phone with no alarm tone set still has to ring.
                if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                return play(uri);
            } catch (Exception e) {
                alarm = null;
                return false;
            }
        }
    }

    /** The app's own sound, or null if the build does not carry it. */
    private Uri appSoundUri() {
        try {
            int id = context.getResources().getIdentifier("job_urgent", "raw", context.getPackageName());
            if (id == 0) return null;
            return Uri.parse("android.resource://" + context.getPackageName() + "/" + id);
        } catch (Exception e) {
            return null;
        }
    }

    /** Starts [uri] looping on the alarm stream. Call with ALARM_LOCK held. */
    private boolean play(Uri uri) {
        if (uri == null) return false;
        try {
            Ringtone tone = RingtoneManager.getRingtone(context, uri);
            if (tone == null) return false;
            tone.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                tone.setLooping(true);
                tone.setVolume(1.0f);
            }
            tone.play();
            alarm = tone;
            return true;
        } catch (Exception e) {
            alarm = null;
            return false;
        }
    }

    private void stopAlarm() {
        synchronized (ALARM_LOCK) {
            try {
                if (alarm != null) alarm.stop();
            } catch (Exception ignored) {
                // Nothing to stop.
            }
            alarm = null;
        }
    }

    private boolean isAlarmPlaying() {
        synchronized (ALARM_LOCK) {
            try {
                return alarm != null && alarm.isPlaying();
            } catch (Exception e) {
                return false;
            }
        }
    }

    private boolean boostToMax() {
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return false;
            int max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM);
            audio.setStreamVolume(AudioManager.STREAM_ALARM, max, 0);
            return true;
        } catch (Exception e) {
            // Do Not Disturb without access refuses a volume change; the alert still rings.
            return false;
        }
    }
}
