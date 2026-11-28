package qa.sanad.alarm_volume;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;

import io.flutter.embedding.engine.plugins.FlutterPlugin;
import io.flutter.plugin.common.MethodCall;
import io.flutter.plugin.common.MethodChannel;

/**
 * Raises the alarm stream to full volume for an urgent job alert, and plays
 * the alert's looping alarm: the app's own new-job sound (res/raw/job_urgent),
 * or the phone's alarm tone if that cannot play.
 *
 * The alarm is one player for the whole app. A job alert can be raised by
 * two Flutter engines at once (the open app and the engine that handles a
 * push), and each used to start its own copy, so two alarms played together.
 * Here a second start finds the first still playing and does nothing, and a
 * stop from either engine stops it.
 *
 * MediaPlayer, not Ringtone: Ringtone loops only on Android 9 and later, so on
 * Android 7 and 8 the 36-second sound played once and the phone went quiet.
 * MediaPlayer loops on every version, and prepare() fails loudly, so a sound
 * that cannot play falls through to the phone's alarm tone instead of silence.
 *
 * Registered with every Flutter engine, including the ones Android starts with
 * no screen to handle a push or a notification button, which is where a job
 * alert is usually raised.
 */
public class SanadAlarmVolumePlugin implements FlutterPlugin, MethodChannel.MethodCallHandler {
    private static final Object ALARM_LOCK = new Object();
    private static MediaPlayer alarm;
    /** Alarm volume before the first boost, put back when the alarm stops. */
    private static int volumeBeforeBoost = -1;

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
                releaseAlarm();
                // Sanad's own new-job sound first; the phone's alarm tone only
                // if the app's sound cannot play.
                if (play(appSoundUri())) return true;
                Uri uri = RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_ALARM);
                if (play(uri)) return true;
                if (play(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))) return true;
                // A phone with no alarm tone set still has to ring.
                return play(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
            } catch (Exception e) {
                releaseAlarm();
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

    /** Plays [uri] looping on the alarm stream. Call with ALARM_LOCK held. */
    private boolean play(Uri uri) {
        if (uri == null) return false;
        MediaPlayer player = new MediaPlayer();
        try {
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            player.setDataSource(context, uri);
            player.setLooping(true);
            player.setVolume(1.0f, 1.0f);
            player.prepare();
            player.start();
            if (!player.isPlaying()) {
                player.release();
                return false;
            }
            alarm = player;
            return true;
        } catch (Exception e) {
            try {
                player.release();
            } catch (Exception ignored) {
                // Already gone.
            }
            return false;
        }
    }

    private void releaseAlarm() {
        if (alarm == null) return;
        try {
            alarm.stop();
        } catch (Exception ignored) {
            // Not started, or already stopped.
        }
        try {
            alarm.release();
        } catch (Exception ignored) {
            // Already released.
        }
        alarm = null;
    }

    private void stopAlarm() {
        synchronized (ALARM_LOCK) {
            releaseAlarm();
            restoreVolume();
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
            synchronized (ALARM_LOCK) {
                // Remember the technician's own level once, before the first
                // boost of this alert, so their alarm clock is not left at
                // full volume afterwards.
                if (volumeBeforeBoost < 0) {
                    volumeBeforeBoost = audio.getStreamVolume(AudioManager.STREAM_ALARM);
                }
            }
            int max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM);
            audio.setStreamVolume(AudioManager.STREAM_ALARM, max, 0);
            return true;
        } catch (Exception e) {
            // Do Not Disturb without access refuses a volume change; the alert still rings.
            return false;
        }
    }

    /** Call with ALARM_LOCK held. */
    private void restoreVolume() {
        if (volumeBeforeBoost < 0) return;
        try {
            AudioManager audio = context == null
                    ? null
                    : (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) {
                audio.setStreamVolume(AudioManager.STREAM_ALARM, volumeBeforeBoost, 0);
            }
        } catch (Exception ignored) {
            // Do Not Disturb without access refuses a volume change.
        }
        volumeBeforeBoost = -1;
    }
}
