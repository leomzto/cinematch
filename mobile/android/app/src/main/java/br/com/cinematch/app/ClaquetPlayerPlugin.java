package br.com.cinematch.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import java.io.File;
import java.util.Locale;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ClaquetPlayer")
public class ClaquetPlayerPlugin extends Plugin {

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject result = new JSObject();
        result.put("exoplayer", true);
        result.put("libvlc", true);
        result.put("external", true);
        result.put("flavor", BuildConfig.FLAVOR);
        call.resolve(result);
    }

    @PluginMethod
    public void playNative(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("URL de reproducao nao informada.");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity indisponivel para iniciar o player nativo.");
            return;
        }

        String title = call.getString("title", "");
        String subtitle = call.getString("subtitle", "");
        String engine = call.getString("engine", "exoplayer");
        long startPositionMs = extractLong(call, "startPositionMs", extractLong(call, "positionMs", 0L));
        boolean autoFallback = Boolean.TRUE.equals(call.getBoolean("autoFallback", true));

        Intent intent = new Intent(activity, NativePlayerActivity.class);
        intent.putExtra(NativePlayerActivity.EXTRA_URL, url.trim());
        intent.putExtra(NativePlayerActivity.EXTRA_TITLE, title != null ? title : "");
        intent.putExtra(NativePlayerActivity.EXTRA_SUBTITLE, subtitle != null ? subtitle : "");
        intent.putExtra(NativePlayerActivity.EXTRA_ENGINE, engine != null ? engine : "exoplayer");
        intent.putExtra(NativePlayerActivity.EXTRA_START_POSITION_MS, Math.max(0L, startPositionMs));
        intent.putExtra(NativePlayerActivity.EXTRA_AUTO_FALLBACK, autoFallback);

        JSArray subtitles = call.getArray("subtitles");
        if (subtitles != null) {
            intent.putExtra(NativePlayerActivity.EXTRA_SUBTITLES_JSON, subtitles.toString());
        }

        JSObject headers = call.getObject("headers");
        if (headers != null) {
            intent.putExtra(NativePlayerActivity.EXTRA_HEADERS_JSON, headers.toString());
        }

        startActivityForResult(call, intent, "onNativePlayerResult");
    }

    @ActivityCallback
    private void onNativePlayerResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result != null ? result.getData() : null;
        long fallbackStart = extractLong(call, "startPositionMs", extractLong(call, "positionMs", 0L));
        String fallbackEngine = call.getString("engine", "exoplayer");

        long positionMs = fallbackStart;
        long durationMs = 0L;
        boolean completed = false;
        String engineUsed = fallbackEngine != null ? fallbackEngine : "exoplayer";
        boolean returnedProgress = false;

        if (data != null) {
            positionMs = data.getLongExtra(NativePlayerActivity.RESULT_POSITION_MS, fallbackStart);
            durationMs = data.getLongExtra(NativePlayerActivity.RESULT_DURATION_MS, 0L);
            completed = data.getBooleanExtra(NativePlayerActivity.RESULT_COMPLETED, false);
            String reportedEngine = data.getStringExtra(NativePlayerActivity.RESULT_ENGINE_USED);
            if (reportedEngine != null && !reportedEngine.isEmpty()) {
                engineUsed = reportedEngine;
            }
            returnedProgress = data.getBooleanExtra(NativePlayerActivity.RESULT_RETURNED_PROGRESS, true);
        }

        if (!completed && durationMs > 0L && positionMs >= (long) (durationMs * 0.9)) {
            completed = true;
        }

        JSObject res = new JSObject();
        res.put("positionMs", Math.max(0L, positionMs));
        res.put("durationMs", Math.max(0L, durationMs));
        res.put("completed", completed);
        res.put("engineUsed", engineUsed);
        res.put("returnedProgress", returnedProgress);
        call.resolve(res);
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("URL de reproducao nao informada.");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity indisponivel para abrir player externo.");
            return;
        }

        String trimmedUrl = url.trim();
        Uri parsedUri = Uri.parse(trimmedUrl);
        String scheme = parsedUri.getScheme() != null ? parsedUri.getScheme().toLowerCase(Locale.ROOT) : "";
        if (!"http".equals(scheme) && !"https".equals(scheme) && !"file".equals(scheme)) {
            call.reject("Esquema de URL nao suportado para player externo.");
            return;
        }

        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
        Uri targetUri = parsedUri;
        if ("file".equals(scheme)) {
            String path = parsedUri.getPath();
            if (path == null || path.trim().isEmpty()) {
                call.reject("Caminho de arquivo invalido.");
                return;
            }
            try {
                File localFile = new File(path).getCanonicalFile();
                File extMovies = activity.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
                File offlineExt = extMovies != null ? new File(extMovies, "claquet_offline").getCanonicalFile() : null;
                File offlineInt = new File(activity.getFilesDir(), "claquet_offline").getCanonicalFile();
                String canonicalPath = localFile.getPath();
                boolean insideOffline =
                    (offlineExt != null && (canonicalPath.equals(offlineExt.getPath()) || canonicalPath.startsWith(offlineExt.getPath() + File.separator))) ||
                    (canonicalPath.equals(offlineInt.getPath()) || canonicalPath.startsWith(offlineInt.getPath() + File.separator));
                if (!insideOffline || !localFile.exists()) {
                    call.reject("Arquivo local fora do diretorio offline autorizado.");
                    return;
                }
                targetUri = FileProvider.getUriForFile(
                    activity,
                    BuildConfig.APPLICATION_ID + ".fileprovider",
                    localFile
                );
                viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Throwable err) {
                call.reject("Falha ao preparar arquivo local para player externo.");
                return;
            }
        }

        String title = call.getString("title", "Claquet");
        long startPositionMs = extractLong(call, "startPositionMs", extractLong(call, "positionMs", 0L));
        int positionInt = (int) Math.min(Integer.MAX_VALUE, Math.max(0L, startPositionMs));

        viewIntent.setDataAndType(targetUri, "video/*");
        viewIntent.putExtra("position", positionInt);
        viewIntent.putExtra("title", title != null ? title : "Claquet");
        viewIntent.putExtra("return_result", true);
        viewIntent.putExtra("secure_uri", true);

        Intent chooser = Intent.createChooser(
            viewIntent,
            (title != null && !title.trim().isEmpty()) ? title : "Abrir com player externo"
        );
        try {
            startActivityForResult(call, chooser, "onExternalPlayerResult");
        } catch (ActivityNotFoundException err) {
            call.reject("Nenhum player externo encontrado no dispositivo.");
        }
    }

    @ActivityCallback
    private void onExternalPlayerResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        long fallbackStart = extractLong(call, "startPositionMs", extractLong(call, "positionMs", 0L));
        long fallbackDuration = extractLong(call, "durationMs", 0L);

        long positionMs = Math.max(0L, fallbackStart);
        long durationMs = Math.max(0L, fallbackDuration);
        boolean completed = false;
        boolean returnedProgress = false;

        Intent data = result != null ? result.getData() : null;
        if (data != null) {
            long returnedPos = extractPositionExtra(data);
            long returnedDur = extractDurationExtra(data);
            if (returnedDur > 0L) {
                durationMs = returnedDur;
            }
            if (returnedPos >= 0L) {
                positionMs = returnedPos;
                returnedProgress = true;
            }
            String endBy = data.getStringExtra("end_by");
            if ("playback_completion".equalsIgnoreCase(endBy)) {
                completed = true;
                returnedProgress = true;
                if (durationMs > 0L && positionMs < durationMs) {
                    positionMs = durationMs;
                }
            }
        }

        if (!completed && durationMs > 0L && positionMs >= (long) (durationMs * 0.9)) {
            completed = true;
        }

        JSObject res = new JSObject();
        res.put("positionMs", positionMs);
        res.put("durationMs", durationMs);
        res.put("completed", completed);
        res.put("engineUsed", "external");
        res.put("returnedProgress", returnedProgress);
        call.resolve(res);
    }

    private static long extractLong(PluginCall call, String key, long defaultValue) {
        if (call == null || call.getData() == null || !call.getData().has(key)) {
            return defaultValue;
        }
        try {
            Object raw = call.getData().get(key);
            if (raw instanceof Number) {
                return ((Number) raw).longValue();
            }
            if (raw instanceof String) {
                return Long.parseLong(((String) raw).trim());
            }
        } catch (Throwable ignored) {}
        return defaultValue;
    }

    static long extractPositionExtra(Intent data) {
        if (data == null) return -1L;
        int posInt = data.getIntExtra("position", -1);
        if (posInt >= 0) return posInt;
        long posLong = data.getLongExtra("position", -1L);
        if (posLong >= 0L) return posLong;
        int extraPosInt = data.getIntExtra("extra_position", -1);
        if (extraPosInt >= 0) return extraPosInt;
        return data.getLongExtra("extra_position", -1L);
    }

    static long extractDurationExtra(Intent data) {
        if (data == null) return -1L;
        int durInt = data.getIntExtra("duration", -1);
        if (durInt > 0) return durInt;
        long durLong = data.getLongExtra("duration", -1L);
        if (durLong > 0L) return durLong;
        int extraDurInt = data.getIntExtra("extra_duration", -1);
        if (extraDurInt > 0) return extraDurInt;
        return data.getLongExtra("extra_duration", -1L);
    }
}
