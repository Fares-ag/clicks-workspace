package qa.sanad.alarm_volume;

import android.content.Context;
import android.media.AudioManager;

import io.flutter.embedding.engine.plugins.FlutterPlugin;
import io.flutter.plugin.common.MethodCall;
import io.flutter.plugin.common.MethodChannel;

/**
 * Raises the alarm stream to full volume for an urgent job alert.
 *
 * Registered with every Flutter engine, including the ones Android starts with
 * no screen to handle a push or a notification button, which is where a job
 * alert is usually raised.
 */
public class SanadAlarmVolumePlugin implements FlutterPlugin, MethodChannel.MethodCallHandler {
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
        if (!"boostToMax".equals(call.method)) {
            result.notImplemented();
            return;
        }
        result.success(boostToMax());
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
