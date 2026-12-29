package br.com.cinematch.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.os.PowerManager;
import android.text.TextUtils;
import androidx.activity.result.ActivityResult;
import androidx.annotation.Nullable;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocketFactory;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "ClaquetDownload")
public class ClaquetDownloadPlugin extends Plugin {

    private static final String OFFLINE_DIR_NAME = "claquet_offline";
    private static final String INDEX_FILE_NAME = "downloads_index.json";
    private static final String INDEX_TMP_FILE_NAME = "downloads_index.json.tmp";
    private static final String EVENT_DOWNLOAD_PROGRESS = "downloadProgress";

    private static final long PROGRESS_EMIT_INTERVAL_MS = 500L;
    private static final int HTTP_CONNECT_TIMEOUT_MS = 15000;
    private static final int HTTP_READ_TIMEOUT_MS = 30000;
    private static final int MAX_REDIRECTS = 5;

    private static final Pattern URI_ATTR_PATTERN = Pattern.compile("URI=\"([^\"]+)\"");

    private static final Object INDEX_LOCK = new Object();
    private static boolean indexLoaded = false;
    private static final Map<String, DownloadRecord> records = new HashMap<>();
    private static final ConcurrentHashMap<String, ActiveTask> activeTasks = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Map<String, String>> downloadHeaders = new ConcurrentHashMap<>();

    private static final ExecutorService downloadExecutor = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "claquet-offline-dl");
        t.setDaemon(true);
        return t;
    });

    private static final class ActiveTask {
        final AtomicBoolean paused = new AtomicBoolean(false);
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        @Nullable volatile Future<?> future;
        @Nullable volatile HttpURLConnection activeConnection;

        void abortConnection() {
            HttpURLConnection conn = activeConnection;
            if (conn != null) {
                activeConnection = null;
                Thread t = new Thread(() -> {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {}
                }, "claquet-dl-abort");
                t.setDaemon(true);
                t.start();
            }
        }
    }

    private static final class DownloadRecord {
        String id = "";
        String contentId = "";
        String title = "";
        String subtitle = "";
        String posterUrl = "";
        String type = "movie";
        @Nullable Integer seasonNumber;
        @Nullable Integer episodeNumber;
        String sourceUrl = "";
        String localFilePath = "";
        String fileUri = "";
        long totalBytes = 0L;
        long downloadedBytes = 0L;
        String status = "queued";
        int progress = 0;
        long createdAt = 0L;
        long updatedAt = 0L;
        String error = "";

        JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", id);
                obj.put("contentId", contentId);
                obj.put("title", title);
                obj.put("subtitle", subtitle);
                obj.put("posterUrl", posterUrl);
                obj.put("type", type);
                if (seasonNumber != null) {
                    obj.put("seasonNumber", seasonNumber);
                } else {
                    obj.put("seasonNumber", JSONObject.NULL);
                }
                if (episodeNumber != null) {
                    obj.put("episodeNumber", episodeNumber);
                } else {
                    obj.put("episodeNumber", JSONObject.NULL);
                }
                obj.put("sourceUrl", sourceUrl);
                obj.put("localFilePath", localFilePath);
                obj.put("fileUri", fileUri);
                obj.put("totalBytes", totalBytes);
                obj.put("downloadedBytes", downloadedBytes);
                obj.put("status", status);
                obj.put("progress", progress);
                obj.put("createdAt", createdAt);
                obj.put("updatedAt", updatedAt);
                obj.put("error", error);
            } catch (Throwable ignored) {}
            return obj;
        }

        JSObject toJSObject() {
            JSObject obj = new JSObject();
            obj.put("id", id);
            obj.put("contentId", contentId);
            obj.put("title", title);
            obj.put("subtitle", subtitle);
            obj.put("posterUrl", posterUrl);
            obj.put("type", type);
            if (seasonNumber != null) {
                obj.put("seasonNumber", seasonNumber);
            } else {
                obj.put("seasonNumber", JSONObject.NULL);
            }
            if (episodeNumber != null) {
                obj.put("episodeNumber", episodeNumber);
            } else {
                obj.put("episodeNumber", JSONObject.NULL);
            }
            obj.put("sourceUrl", sourceUrl);
            obj.put("localFilePath", localFilePath);
            obj.put("fileUri", fileUri);
            obj.put("totalBytes", totalBytes);
            obj.put("downloadedBytes", downloadedBytes);
            obj.put("status", status);
            obj.put("progress", progress);
            obj.put("createdAt", createdAt);
            obj.put("updatedAt", updatedAt);
            obj.put("error", error);
            return obj;
        }

        static DownloadRecord fromJson(JSONObject obj) {
            DownloadRecord r = new DownloadRecord();
            r.id = obj.optString("id", "");
            r.contentId = obj.optString("contentId", "");
            r.title = obj.optString("title", "");
            r.subtitle = obj.optString("subtitle", "");
            r.posterUrl = obj.optString("posterUrl", "");
            r.type = obj.optString("type", "movie");
            if (obj.has("seasonNumber") && !obj.isNull("seasonNumber")) {
                r.seasonNumber = obj.optInt("seasonNumber");
            }
            if (obj.has("episodeNumber") && !obj.isNull("episodeNumber")) {
                r.episodeNumber = obj.optInt("episodeNumber");
            }
            r.sourceUrl = obj.optString("sourceUrl", "");
            r.localFilePath = obj.optString("localFilePath", "");
            r.fileUri = obj.optString("fileUri", "");
            r.totalBytes = obj.optLong("totalBytes", 0L);
            r.downloadedBytes = obj.optLong("downloadedBytes", 0L);
            r.status = obj.optString("status", "paused");
            r.progress = obj.optInt("progress", 0);
            r.createdAt = obj.optLong("createdAt", System.currentTimeMillis());
            r.updatedAt = obj.optLong("updatedAt", r.createdAt);
            r.error = obj.optString("error", "");
            return r;
        }
    }

    private static boolean isTvFlavor() {
        return "tv".equals(BuildConfig.FLAVOR);
    }

    // =========================================================================
    // Pre-Download Methods (BOTH mobile & tv flavors)
    // =========================================================================

    @PluginMethod
    public void startPreDownload(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("URL nao informada para pre-download.");
            return;
        }
        Map<String, String> headers = extractHeaders(call.getObject("headers"));
        long maxBytes = extractLong(call, "maxBytes", 0L);

        ClaquetMediaCacheManager.startPreDownload(getContext(), url.trim(), headers, maxBytes);

        JSObject res = new JSObject();
        res.put("started", true);
        res.put("flavor", BuildConfig.FLAVOR);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelPreDownload(PluginCall call) {
        ClaquetMediaCacheManager.cancelPreDownload();
        JSObject res = new JSObject();
        res.put("cancelled", true);
        call.resolve(res);
    }

    @PluginMethod
    public void evictPreDownload(PluginCall call) {
        String url = call.getString("url", "");
        if (url != null && !url.trim().isEmpty()) {
            ClaquetMediaCacheManager.evictUrlAsync(getContext(), url.trim());
        }
        JSObject res = new JSObject();
        res.put("evicted", true);
        call.resolve(res);
    }

    @PluginMethod
    public void clearPreDownloadCache(PluginCall call) {
        ClaquetMediaCacheManager.clearAll(getContext());
        JSObject res = new JSObject();
        res.put("cleared", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getCacheStats(PluginCall call) {
        Context ctx = getContext();
        long preBytes = ClaquetMediaCacheManager.getCacheBytes(ctx);
        long preMax = ClaquetMediaCacheManager.getMaxCacheBytes();

        long offlineBytes = 0L;
        int offlineCount = 0;
        if (!isTvFlavor()) {
            ensureIndexLoaded(ctx);
            synchronized (INDEX_LOCK) {
                for (DownloadRecord rec : records.values()) {
                    offlineCount++;
                    offlineBytes += Math.max(0L, rec.downloadedBytes);
                }
            }
        }

        JSObject res = new JSObject();
        res.put("preDownloadBytes", preBytes);
        res.put("preDownloadMaxBytes", preMax);
        res.put("offlineBytes", offlineBytes);
        res.put("offlineCount", offlineCount);
        res.put("offlineSupported", !isTvFlavor());
        res.put("flavor", BuildConfig.FLAVOR);
        call.resolve(res);
    }

    // =========================================================================
    // Offline Downloads Methods (Android Mobile APK; gracefully disabled on TV)
    // =========================================================================

    @PluginMethod
    public void isOfflineSupported(PluginCall call) {
        JSObject res = new JSObject();
        res.put("supported", !isTvFlavor());
        res.put("flavor", BuildConfig.FLAVOR);
        call.resolve(res);
    }

    @PluginMethod
    public void startOfflineDownload(PluginCall call) {
        if (isTvFlavor()) {
            call.reject("Downloads offline nao sao suportados na versao Android TV.");
            return;
        }

        Context ctx = getContext();
        ensureIndexLoaded(ctx);

        String requestedId = call.getString("id", "");
        String sourceUrl = call.getString("sourceUrl", call.getString("url", ""));
        String safeId = !TextUtils.isEmpty(requestedId) ? sanitizeId(requestedId) : "";

        DownloadRecord record;
        synchronized (INDEX_LOCK) {
            if (!safeId.isEmpty() && records.containsKey(safeId)) {
                record = records.get(safeId);
                if (!TextUtils.isEmpty(sourceUrl)) {
                    record.sourceUrl = sourceUrl.trim();
                }
            } else {
                if (TextUtils.isEmpty(sourceUrl)) {
                    call.reject("URL do stream nao informada para download offline.");
                    return;
                }
                if (safeId.isEmpty()) {
                    safeId = "dl_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                }
                record = new DownloadRecord();
                record.id = safeId;
                record.contentId = safeString(call.getString("contentId", safeId));
                record.title = safeString(call.getString("title", "Sem titulo"));
                record.subtitle = safeString(call.getString("subtitle", ""));
                record.posterUrl = safeString(call.getString("posterUrl", ""));
                String type = call.getString("type", "movie");
                record.type = "series".equalsIgnoreCase(type) ? "series" : "movie";
                record.seasonNumber = extractOptionalInt(call, "seasonNumber");
                record.episodeNumber = extractOptionalInt(call, "episodeNumber");
                record.sourceUrl = sourceUrl.trim();
                record.createdAt = System.currentTimeMillis();
                records.put(safeId, record);
            }

            if (TextUtils.isEmpty(record.sourceUrl)) {
                call.reject("URL do stream indisponivel.");
                return;
            }

            if ("completed".equals(record.status) && !TextUtils.isEmpty(record.localFilePath)
                && new File(record.localFilePath).exists()) {
                call.resolve(record.toJSObject());
                return;
            }

            record.status = "queued";
            record.error = "";
            record.updatedAt = System.currentTimeMillis();
            saveIndexLocked(ctx);
        }

        Map<String, String> headers = extractHeaders(call.getObject("headers"));
        if (!headers.isEmpty()) {
            downloadHeaders.put(record.id, headers);
        } else if (!downloadHeaders.containsKey(record.id)) {
            downloadHeaders.put(record.id, Collections.emptyMap());
        }

        // Cancel any previous task for this id without deleting partial files
        ActiveTask existing = activeTasks.remove(record.id);
        if (existing != null) {
            existing.paused.set(true);
            existing.abortConnection();
            if (existing.future != null) {
                existing.future.cancel(true);
            }
        }

        final String downloadId = record.id;
        final ActiveTask task = new ActiveTask();
        activeTasks.put(downloadId, task);

        emitProgress(record);
        call.resolve(record.toJSObject());

        final Context appCtx = ctx.getApplicationContext();
        task.future = downloadExecutor.submit(() -> runOfflineDownload(appCtx, downloadId, task));
    }

    @PluginMethod
    public void pauseOfflineDownload(PluginCall call) {
        if (isTvFlavor()) {
            call.reject("Downloads offline nao sao suportados na versao Android TV.");
            return;
        }
        String id = sanitizeId(call.getString("id", ""));
        if (id.isEmpty()) {
            call.reject("ID do download nao informado.");
            return;
        }
        Context ctx = getContext();
        ensureIndexLoaded(ctx);

        ActiveTask task = activeTasks.remove(id);
        if (task != null) {
            task.paused.set(true);
            task.abortConnection();
            if (task.future != null) {
                task.future.cancel(true);
            }
        }

        DownloadRecord updated = null;
        synchronized (INDEX_LOCK) {
            DownloadRecord rec = records.get(id);
            if (rec != null && !"completed".equals(rec.status)) {
                rec.status = "paused";
                rec.updatedAt = System.currentTimeMillis();
                saveIndexLocked(ctx);
                updated = rec;
            }
        }
        if (updated != null) {
            emitProgress(updated);
        }

        JSObject res = new JSObject();
        res.put("paused", true);
        res.put("id", id);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelOfflineDownload(PluginCall call) {
        if (isTvFlavor()) {
            call.reject("Downloads offline nao sao suportados na versao Android TV.");
            return;
        }
        String id = sanitizeId(call.getString("id", ""));
        if (id.isEmpty()) {
            call.reject("ID do download nao informado.");
            return;
        }
        deleteOrCancelInternal(getContext(), id);
        JSObject res = new JSObject();
        res.put("cancelled", true);
        res.put("id", id);
        call.resolve(res);
    }

    @PluginMethod
    public void deleteOfflineDownload(PluginCall call) {
        if (isTvFlavor()) {
            call.reject("Downloads offline nao sao suportados na versao Android TV.");
            return;
        }
        String id = sanitizeId(call.getString("id", ""));
        if (id.isEmpty()) {
            call.reject("ID do download nao informado.");
            return;
        }
        deleteOrCancelInternal(getContext(), id);
        JSObject res = new JSObject();
        res.put("deleted", true);
        res.put("id", id);
        call.resolve(res);
    }

    @PluginMethod
    public void listOfflineDownloads(PluginCall call) {
        JSArray arr = new JSArray();
        if (!isTvFlavor()) {
            Context ctx = getContext();
            ensureIndexLoaded(ctx);
            List<DownloadRecord> list;
            synchronized (INDEX_LOCK) {
                list = new ArrayList<>(records.values());
            }
            Collections.sort(list, Comparator.comparingLong((DownloadRecord r) -> r.updatedAt).reversed());
            for (DownloadRecord rec : list) {
                arr.put(rec.toJSObject());
            }
        }
        JSObject res = new JSObject();
        res.put("downloads", arr);
        call.resolve(res);
    }

    @PluginMethod
    public void getOfflineDownload(PluginCall call) {
        JSObject res = new JSObject();
        if (isTvFlavor()) {
            res.put("download", JSONObject.NULL);
            call.resolve(res);
            return;
        }
        Context ctx = getContext();
        ensureIndexLoaded(ctx);

        String id = sanitizeId(call.getString("id", ""));
        String contentId = safeString(call.getString("contentId", ""));
        Integer season = extractOptionalInt(call, "seasonNumber");
        Integer episode = extractOptionalInt(call, "episodeNumber");

        DownloadRecord found = null;
        synchronized (INDEX_LOCK) {
            if (!id.isEmpty()) {
                found = records.get(id);
            } else if (!contentId.isEmpty()) {
                for (DownloadRecord rec : records.values()) {
                    if (!contentId.equals(rec.contentId)) continue;
                    if (season != null && !season.equals(rec.seasonNumber)) continue;
                    if (episode != null && !episode.equals(rec.episodeNumber)) continue;
                    found = rec;
                    break;
                }
            }
        }

        if (found != null) {
            res.put("download", found.toJSObject());
        } else {
            res.put("download", JSONObject.NULL);
        }
        call.resolve(res);
    }

    @PluginMethod
    public void playOfflineDownload(PluginCall call) {
        if (isTvFlavor()) {
            call.reject("Downloads offline nao sao suportados na versao Android TV.");
            return;
        }
        String id = sanitizeId(call.getString("id", ""));
        if (id.isEmpty()) {
            call.reject("ID do download nao informado.");
            return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity indisponivel para iniciar o player.");
            return;
        }

        Context ctx = getContext();
        ensureIndexLoaded(ctx);

        DownloadRecord record;
        synchronized (INDEX_LOCK) {
            record = records.get(id);
        }
        if (record == null) {
            call.reject("Download offline nao encontrado.");
            return;
        }
        if (!"completed".equals(record.status) || TextUtils.isEmpty(record.localFilePath)) {
            call.reject("Download ainda nao foi concluido.");
            return;
        }
        File localFile = new File(record.localFilePath);
        if (!localFile.exists()) {
            call.reject("Arquivo offline nao encontrado no armazenamento.");
            return;
        }

        long startPositionMs = extractLong(call, "startPositionMs", extractLong(call, "positionMs", 0L));
        String engine = call.getString("engine", NativePlayerActivity.ENGINE_EXOPLAYER);
        String fileUri = !TextUtils.isEmpty(record.fileUri)
            ? record.fileUri
            : Uri.fromFile(localFile).toString();

        Intent intent = new Intent(activity, NativePlayerActivity.class);
        intent.putExtra(NativePlayerActivity.EXTRA_URL, fileUri);
        intent.putExtra(NativePlayerActivity.EXTRA_TITLE, record.title);
        intent.putExtra(NativePlayerActivity.EXTRA_SUBTITLE, record.subtitle);
        intent.putExtra(NativePlayerActivity.EXTRA_ENGINE, engine != null ? engine : NativePlayerActivity.ENGINE_EXOPLAYER);
        intent.putExtra(NativePlayerActivity.EXTRA_START_POSITION_MS, Math.max(0L, startPositionMs));
        intent.putExtra(NativePlayerActivity.EXTRA_AUTO_FALLBACK, true);

        startActivityForResult(call, intent, "onOfflinePlayerResult");
    }

    @ActivityCallback
    private void onOfflinePlayerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result != null ? result.getData() : null;
        long fallbackStart = extractLong(call, "startPositionMs", extractLong(call, "positionMs", 0L));
        String fallbackEngine = call.getString("engine", NativePlayerActivity.ENGINE_EXOPLAYER);

        long positionMs = fallbackStart;
        long durationMs = 0L;
        boolean completed = false;
        String engineUsed = fallbackEngine != null ? fallbackEngine : NativePlayerActivity.ENGINE_EXOPLAYER;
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

    // =========================================================================
    // Offline Download Worker Implementation
    // =========================================================================

    private void runOfflineDownload(Context appCtx, String downloadId, ActiveTask task) {
        DownloadRecord snapshot;
        synchronized (INDEX_LOCK) {
            snapshot = records.get(downloadId);
            if (snapshot == null) {
                activeTasks.remove(downloadId);
                return;
            }
            snapshot.status = "downloading";
            snapshot.error = "";
            snapshot.updatedAt = System.currentTimeMillis();
            saveIndexLocked(appCtx);
        }
        emitProgress(snapshot);

        Map<String, String> headers = downloadHeaders.getOrDefault(downloadId, Collections.emptyMap());
        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "claquet:offline_dl_" + downloadId);
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(60L * 60L * 1000L);
            }
        } catch (Throwable ignored) {}
        try {
            if (ClaquetMediaCacheManager.isHlsUrl(snapshot.sourceUrl)) {
                downloadHlsStream(appCtx, downloadId, snapshot.sourceUrl, headers, task);
            } else {
                downloadProgressiveStream(appCtx, downloadId, snapshot.sourceUrl, headers, task);
            }
        } catch (Throwable err) {
            if (task.cancelled.get() || task.paused.get()) {
                return;
            }
            DownloadRecord failedRec;
            synchronized (INDEX_LOCK) {
                failedRec = records.get(downloadId);
                if (failedRec != null) {
                    failedRec.status = "failed";
                    failedRec.error = err.getMessage() != null ? err.getMessage() : "Falha no download.";
                    failedRec.updatedAt = System.currentTimeMillis();
                    saveIndexLocked(appCtx);
                }
            }
            if (failedRec != null) {
                emitProgress(failedRec);
            }
        } finally {
            task.activeConnection = null;
            if (wakeLock != null && wakeLock.isHeld()) {
                try {
                    wakeLock.release();
                } catch (Throwable ignored) {}
            }
            activeTasks.remove(downloadId, task);
        }
    }

    private void downloadProgressiveStream(
        Context appCtx,
        String downloadId,
        String sourceUrl,
        Map<String, String> headers,
        ActiveTask task
    ) throws IOException {
        File offlineDir = getOfflineDir(appCtx);
        String ext = guessProgressiveExtension(sourceUrl);
        File targetFile = new File(offlineDir, downloadId + ext);

        long existingBytes = targetFile.exists() ? targetFile.length() : 0L;

        HttpURLConnection conn = openConnectionFollowingRedirects(sourceUrl, headers, existingBytes);
        task.activeConnection = conn;
        try {
            int code = conn.getResponseCode();
            String contentType = conn.getContentType();
            if (contentType != null && contentType.toLowerCase(Locale.US).contains("text/html")) {
                throw new IOException("Resposta HTML inesperada ao baixar stream.");
            }
            boolean append;
            long totalBytes;

            if (code == HttpURLConnection.HTTP_PARTIAL && existingBytes > 0L) {
                append = true;
                long contentLen = conn.getContentLengthLong();
                totalBytes = contentLen > 0L ? (existingBytes + contentLen) : parseTotalFromContentRange(conn.getHeaderField("Content-Range"));
            } else if (code >= 200 && code < 300) {
                append = false;
                existingBytes = 0L;
                long contentLen = conn.getContentLengthLong();
                totalBytes = Math.max(0L, contentLen);
            } else if (code == 416 && existingBytes > 0L) {
                long rangeTotal = parseTotalFromContentRange(conn.getHeaderField("Content-Range"));
                if (rangeTotal > 0L && existingBytes == rangeTotal) {
                    markCompleted(appCtx, downloadId, targetFile, existingBytes);
                    return;
                }
                throw new IOException("HTTP 416 fora do intervalo esperado.");
            } else {
                throw new IOException("HTTP " + code + " ao baixar stream.");
            }

            long downloaded = existingBytes;
            long lastEmitAt = 0L;
            long lastPersistAt = System.currentTimeMillis();

            try (InputStream in = new BufferedInputStream(conn.getInputStream(), 32 * 1024);
                 OutputStream out = new BufferedOutputStream(new FileOutputStream(targetFile, append), 32 * 1024)) {
                byte[] buf = new byte[32 * 1024];
                int read;
                while ((read = in.read(buf)) != -1) {
                    if (task.cancelled.get()) {
                        return;
                    }
                    if (task.paused.get()) {
                        out.flush();
                        updateProgressAndPersist(appCtx, downloadId, downloaded, totalBytes, "paused", targetFile, true);
                        return;
                    }
                    out.write(buf, 0, read);
                    downloaded += read;

                    long now = System.currentTimeMillis();
                    if (now - lastEmitAt >= PROGRESS_EMIT_INTERVAL_MS) {
                        lastEmitAt = now;
                        boolean shouldPersist = (now - lastPersistAt >= 5000L);
                        if (shouldPersist) lastPersistAt = now;
                        updateProgressAndPersist(appCtx, downloadId, downloaded, totalBytes, "downloading", targetFile, shouldPersist);
                    }
                }
                out.flush();
            }

            if (task.cancelled.get()) return;
            if (task.paused.get()) {
                updateProgressAndPersist(appCtx, downloadId, downloaded, totalBytes, "paused", targetFile, true);
                return;
            }
            if (totalBytes > 0L && downloaded != totalBytes) {
                throw new IOException("Download incompleto (" + downloaded + "/" + totalBytes + " bytes).");
            }

            markCompleted(appCtx, downloadId, targetFile, downloaded);
        } finally {
            task.activeConnection = null;
            conn.disconnect();
        }
    }

    private void downloadHlsStream(
        Context appCtx,
        String downloadId,
        String sourceUrl,
        Map<String, String> headers,
        ActiveTask task
    ) throws IOException {
        File hlsDir = new File(getOfflineDir(appCtx), downloadId);
        if (!hlsDir.exists() && !hlsDir.mkdirs()) {
            throw new IOException("Nao foi possivel criar diretorio para download HLS.");
        }

        ClaquetMediaCacheManager.FetchedText fetched =
            ClaquetMediaCacheManager.fetchTextWithRedirects(sourceUrl, headers);
        if (fetched == null || TextUtils.isEmpty(fetched.body)) {
            throw new IOException("Falha ao carregar playlist HLS.");
        }

        String mediaPlaylistUrl = fetched.finalUrl;
        String mediaPlaylistBody = fetched.body;

        if (mediaPlaylistBody.contains("#EXT-X-STREAM-INF")) {
            String variantUrl = ClaquetMediaCacheManager.pickBestVariantUrl(mediaPlaylistBody, mediaPlaylistUrl);
            if (TextUtils.isEmpty(variantUrl)) {
                throw new IOException("Nenhuma variante valida encontrada na playlist master HLS.");
            }
            ClaquetMediaCacheManager.FetchedText variantFetched =
                ClaquetMediaCacheManager.fetchTextWithRedirects(variantUrl, headers);
            if (variantFetched == null || TextUtils.isEmpty(variantFetched.body)) {
                throw new IOException("Falha ao carregar playlist de midia HLS.");
            }
            mediaPlaylistUrl = variantFetched.finalUrl;
            mediaPlaylistBody = variantFetched.body;
        }

        String[] lines = mediaPlaylistBody.split("\\r?\\n");
        List<String> segmentUrls = new ArrayList<>();
        for (String raw : lines) {
            String line = raw.trim();
            if (!line.isEmpty() && !line.startsWith("#")) {
                String resolved = ClaquetMediaCacheManager.resolveUrl(mediaPlaylistUrl, line);
                if (resolved != null) {
                    segmentUrls.add(resolved);
                }
            }
        }
        if (segmentUrls.isEmpty()) {
            throw new IOException("Nenhum segmento encontrado na playlist HLS.");
        }

        StringBuilder localPlaylist = new StringBuilder();
        int totalSegments = segmentUrls.size();
        int segIndex = 0;
        int keyIndex = 0;
        long totalDownloadedBytes = 0L;
        long lastEmitAt = 0L;

        int mapIndex = 0;
        for (String rawLine : lines) {
            if (task.cancelled.get()) return;
            if (task.paused.get()) {
                long estTotal = segIndex > 0 ? (totalDownloadedBytes * totalSegments) / segIndex : 0L;
                updateProgressAndPersist(appCtx, downloadId, totalDownloadedBytes, estTotal, "paused", new File(hlsDir, "index.m3u8"), true);
                return;
            }

            String line = rawLine.trim();
            if (line.isEmpty()) continue;

            if (line.startsWith("#EXT-X-MAP:")) {
                Matcher m = URI_ATTR_PATTERN.matcher(line);
                if (m.find()) {
                    String mapUrl = ClaquetMediaCacheManager.resolveUrl(mediaPlaylistUrl, m.group(1));
                    if (mapUrl != null) {
                        String mapName = String.format(Locale.US, "init_%03d.mp4", mapIndex++);
                        File mapFile = new File(hlsDir, mapName);
                        if (!mapFile.exists() || mapFile.length() == 0L) {
                            totalDownloadedBytes += downloadSmallFile(mapUrl, headers, mapFile, task);
                        } else {
                            totalDownloadedBytes += mapFile.length();
                        }
                        line = line.replace(m.group(0), "URI=\"" + mapName + "\"");
                    }
                }
                localPlaylist.append(line).append('\n');
                continue;
            }

            if (line.startsWith("#EXT-X-KEY:")) {
                Matcher m = URI_ATTR_PATTERN.matcher(line);
                if (m.find()) {
                    String keyUrl = ClaquetMediaCacheManager.resolveUrl(mediaPlaylistUrl, m.group(1));
                    if (keyUrl != null) {
                        String keyName = String.format(Locale.US, "key_%03d.key", keyIndex++);
                        File keyFile = new File(hlsDir, keyName);
                        if (!keyFile.exists() || keyFile.length() == 0L) {
                            totalDownloadedBytes += downloadSmallFile(keyUrl, headers, keyFile, task);
                        } else {
                            totalDownloadedBytes += keyFile.length();
                        }
                        line = line.replace(m.group(0), "URI=\"" + keyName + "\"");
                    }
                }
                localPlaylist.append(line).append('\n');
                continue;
            }

            if (line.startsWith("#")) {
                localPlaylist.append(line).append('\n');
                continue;
            }

            String segUrl = ClaquetMediaCacheManager.resolveUrl(mediaPlaylistUrl, line);
            if (segUrl == null) continue;

            String segExt = segUrl.toLowerCase(Locale.US).contains(".m4s") ? ".m4s" : ".ts";
            String segFilename = String.format(Locale.US, "seg_%05d%s", segIndex, segExt);
            File segFile = new File(hlsDir, segFilename);

            if (!segFile.exists() || segFile.length() == 0L) {
                long written = downloadSmallFile(segUrl, headers, segFile, task);
                if (task.cancelled.get()) return;
                if (task.paused.get()) {
                    long estTotal = segIndex > 0 ? (totalDownloadedBytes * totalSegments) / segIndex : 0L;
                    updateProgressAndPersist(appCtx, downloadId, totalDownloadedBytes, estTotal, "paused", new File(hlsDir, "index.m3u8"), true);
                    return;
                }
                totalDownloadedBytes += written;
            } else {
                totalDownloadedBytes += segFile.length();
            }

            localPlaylist.append(segFilename).append('\n');
            segIndex++;

            long now = System.currentTimeMillis();
            if (now - lastEmitAt >= PROGRESS_EMIT_INTERVAL_MS || segIndex == totalSegments) {
                lastEmitAt = now;
                int pct = Math.min(99, (int) ((segIndex * 100L) / Math.max(1, totalSegments)));
                long estTotal = (totalDownloadedBytes * totalSegments) / Math.max(1, segIndex);
                updateHlsProgress(appCtx, downloadId, totalDownloadedBytes, estTotal, pct, new File(hlsDir, "index.m3u8"));
            }
        }

        if (task.cancelled.get() || task.paused.get()) return;

        File localM3u8 = new File(hlsDir, "index.m3u8");
        try (FileOutputStream fos = new FileOutputStream(localM3u8)) {
            fos.write(localPlaylist.toString().getBytes(StandardCharsets.UTF_8));
            fos.flush();
        }

        markCompleted(appCtx, downloadId, localM3u8, totalDownloadedBytes);
    }

    private long downloadSmallFile(
        String urlStr,
        Map<String, String> headers,
        File destFile,
        ActiveTask task
    ) throws IOException {
        File tmpFile = new File(destFile.getParentFile(), destFile.getName() + ".part");
        HttpURLConnection conn = openConnectionFollowingRedirects(urlStr, headers, 0L);
        task.activeConnection = conn;
        long written = 0L;
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("HTTP " + code + " ao baixar segmento HLS.");
            }
            long expectedLen = conn.getContentLengthLong();
            try (InputStream in = new BufferedInputStream(conn.getInputStream(), 16 * 1024);
                 OutputStream out = new BufferedOutputStream(new FileOutputStream(tmpFile), 16 * 1024)) {
                byte[] buf = new byte[16 * 1024];
                int read;
                while ((read = in.read(buf)) != -1) {
                    if (task.cancelled.get() || task.paused.get()) {
                        //noinspection ResultOfMethodCallIgnored
                        tmpFile.delete();
                        return written;
                    }
                    out.write(buf, 0, read);
                    written += read;
                }
                out.flush();
            }
            if (expectedLen > 0L && written != expectedLen) {
                //noinspection ResultOfMethodCallIgnored
                tmpFile.delete();
                throw new IOException("Segmento HLS incompleto (" + written + "/" + expectedLen + " bytes).");
            }
            if (destFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                destFile.delete();
            }
            if (!tmpFile.renameTo(destFile)) {
                copyFile(tmpFile, destFile);
                //noinspection ResultOfMethodCallIgnored
                tmpFile.delete();
            }
            return written;
        } finally {
            task.activeConnection = null;
            conn.disconnect();
        }
    }

    private void updateProgressAndPersist(
        Context appCtx,
        String downloadId,
        long downloadedBytes,
        long totalBytes,
        String status,
        File targetFile,
        boolean persist
    ) {
        DownloadRecord rec;
        synchronized (INDEX_LOCK) {
            rec = records.get(downloadId);
            if (rec == null) return;
            rec.downloadedBytes = downloadedBytes;
            rec.totalBytes = Math.max(totalBytes, downloadedBytes);
            rec.status = status;
            rec.localFilePath = targetFile.getAbsolutePath();
            rec.fileUri = Uri.fromFile(targetFile).toString();
            if (rec.totalBytes > 0L) {
                rec.progress = (int) Math.min(99L, (downloadedBytes * 100L) / rec.totalBytes);
            }
            rec.updatedAt = System.currentTimeMillis();
            if (persist) {
                saveIndexLocked(appCtx);
            }
        }
        emitProgress(rec);
    }

    private void updateHlsProgress(
        Context appCtx,
        String downloadId,
        long downloadedBytes,
        long estimatedTotalBytes,
        int progressPct,
        File localM3u8
    ) {
        DownloadRecord rec;
        synchronized (INDEX_LOCK) {
            rec = records.get(downloadId);
            if (rec == null) return;
            rec.downloadedBytes = downloadedBytes;
            rec.totalBytes = Math.max(estimatedTotalBytes, downloadedBytes);
            rec.progress = Math.max(0, Math.min(99, progressPct));
            rec.status = "downloading";
            rec.localFilePath = localM3u8.getAbsolutePath();
            rec.fileUri = Uri.fromFile(localM3u8).toString();
            rec.updatedAt = System.currentTimeMillis();
        }
        emitProgress(rec);
    }

    private void markCompleted(Context appCtx, String downloadId, File finalFile, long totalBytes) {
        DownloadRecord rec;
        synchronized (INDEX_LOCK) {
            rec = records.get(downloadId);
            if (rec == null) return;
            rec.localFilePath = finalFile.getAbsolutePath();
            rec.fileUri = Uri.fromFile(finalFile).toString();
            rec.downloadedBytes = totalBytes;
            rec.totalBytes = totalBytes;
            rec.progress = 100;
            rec.status = "completed";
            rec.error = "";
            rec.updatedAt = System.currentTimeMillis();
            saveIndexLocked(appCtx);
        }
        emitProgress(rec);
    }

    private void deleteOrCancelInternal(Context ctx, String id) {
        ensureIndexLoaded(ctx);
        ActiveTask task = activeTasks.remove(id);
        if (task != null) {
            task.cancelled.set(true);
            task.abortConnection();
            if (task.future != null) {
                task.future.cancel(true);
                try {
                    task.future.get(1500L, java.util.concurrent.TimeUnit.MILLISECONDS);
                } catch (Throwable ignored) {}
            }
        }
        downloadHeaders.remove(id);

        DownloadRecord removed;
        synchronized (INDEX_LOCK) {
            removed = records.remove(id);
            saveIndexLocked(ctx);
        }

        File offlineDir = getOfflineDir(ctx);
        if (removed != null && !TextUtils.isEmpty(removed.localFilePath)) {
            try {
                File target = new File(removed.localFilePath).getCanonicalFile();
                String offlineCanonical = offlineDir.getCanonicalPath();
                if (target.getPath().startsWith(offlineCanonical + File.separator)) {
                    if (target.getName().equals("index.m3u8") && target.getParentFile() != null
                        && target.getParentFile().getName().equals(id)) {
                        deleteRecursive(target.getParentFile());
                    } else {
                        deleteRecursive(target);
                    }
                }
            } catch (Throwable ignored) {}
        }
        // Clean any leftover folder or file matching id
        deleteRecursive(new File(offlineDir, id));
        deleteRecursive(new File(offlineDir, id + ".mp4"));
        deleteRecursive(new File(offlineDir, id + ".mkv"));
        deleteRecursive(new File(offlineDir, id + ".webm"));
    }

    private void emitProgress(DownloadRecord rec) {
        try {
            notifyListeners(EVENT_DOWNLOAD_PROGRESS, rec.toJSObject());
        } catch (Throwable ignored) {}
    }

    // =========================================================================
    // Storage & Persistence Helpers
    // =========================================================================

    private static File getOfflineDir(Context context) {
        Context appCtx = context.getApplicationContext();
        File base = appCtx.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (base == null) {
            base = appCtx.getFilesDir();
        }
        File dir = new File(base, OFFLINE_DIR_NAME);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static File getIndexDir(Context context) {
        return context.getApplicationContext().getFilesDir();
    }

    private static void ensureIndexLoaded(Context context) {
        synchronized (INDEX_LOCK) {
            if (indexLoaded) return;
            indexLoaded = true;
            records.clear();

            File indexFile = new File(getIndexDir(context), INDEX_FILE_NAME);
            if (!indexFile.exists()) {
                File legacyFile = new File(getOfflineDir(context), INDEX_FILE_NAME);
                if (legacyFile.exists()) {
                    indexFile = legacyFile;
                } else {
                    return;
                }
            }

            try (FileInputStream fis = new FileInputStream(indexFile);
                 ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = fis.read(buf)) != -1) {
                    bos.write(buf, 0, n);
                }
                String raw = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                JSONArray arr = new JSONArray(raw);
                boolean dirty = false;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    DownloadRecord rec = DownloadRecord.fromJson(obj);
                    if (TextUtils.isEmpty(rec.id)) continue;
                    if ("downloading".equals(rec.status) || "queued".equals(rec.status)) {
                        rec.status = "paused";
                        dirty = true;
                    }
                    records.put(rec.id, rec);
                }
                if (dirty) {
                    saveIndexLocked(context);
                }
            } catch (Throwable ignored) {}
        }
    }

    private static void saveIndexLocked(Context context) {
        File dir = getIndexDir(context);
        File tmpFile = new File(dir, INDEX_TMP_FILE_NAME);
        File targetFile = new File(dir, INDEX_FILE_NAME);

        JSONArray arr = new JSONArray();
        for (DownloadRecord rec : records.values()) {
            arr.put(rec.toJson());
        }

        try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
            fos.write(arr.toString().getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (Throwable ignored) {
            return;
        }

        if (!tmpFile.renameTo(targetFile)) {
            try {
                copyFile(tmpFile, targetFile);
                //noinspection ResultOfMethodCallIgnored
                tmpFile.delete();
            } catch (Throwable ignored) {}
        }
    }

    private static HttpURLConnection openConnectionFollowingRedirects(
        String urlStr,
        @Nullable Map<String, String> headers,
        long rangeStart
    ) throws IOException {
        String currentUrl = urlStr;
        for (int hops = 0; hops <= MAX_REDIRECTS; hops++) {
            InetAddress pinnedAddr = resolveSafeDownloadAddress(currentUrl);
            if (pinnedAddr == null) {
                throw new IOException("URL de download inválida ou não permitida.");
            }
            URI uri = URI.create(currentUrl);
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "http";
            String originalHost = uri.getHost();
            int port = uri.getPort();
            int effectivePort = port > 0 ? port : ("https".equals(scheme) ? 443 : 80);

            HttpURLConnection conn;
            if ("https".equals(scheme)) {
                HttpsURLConnection httpsConn = (HttpsURLConnection) new URL(currentUrl).openConnection();
                final SSLSocketFactory delegate = HttpsURLConnection.getDefaultSSLSocketFactory();
                final String tlsHost = originalHost != null && originalHost.startsWith("[") && originalHost.endsWith("]")
                    ? originalHost.substring(1, originalHost.length() - 1)
                    : originalHost;
                httpsConn.setSSLSocketFactory(new SSLSocketFactory() {
                    private Socket connectPinned(int targetPort) throws IOException {
                        Socket raw = new Socket();
                        raw.connect(new InetSocketAddress(pinnedAddr, targetPort), HTTP_CONNECT_TIMEOUT_MS);
                        raw.setSoTimeout(HTTP_READ_TIMEOUT_MS);
                        return delegate.createSocket(raw, tlsHost, targetPort, true);
                    }

                    @Override
                    public String[] getDefaultCipherSuites() {
                        return delegate.getDefaultCipherSuites();
                    }

                    @Override
                    public String[] getSupportedCipherSuites() {
                        return delegate.getSupportedCipherSuites();
                    }

                    @Override
                    public Socket createSocket(Socket s, String host, int p, boolean autoClose) throws IOException {
                        InetAddress remote = s != null ? s.getInetAddress() : null;
                        if (remote == null || !remote.equals(pinnedAddr) || isDisallowedDownloadIp(remote)) {
                            throw new IOException("Conexão socket não corresponde ao IP fixado.");
                        }
                        return delegate.createSocket(s, tlsHost, p, autoClose);
                    }

                    @Override
                    public Socket createSocket(String host, int p) throws IOException {
                        return connectPinned(p);
                    }

                    @Override
                    public Socket createSocket(String host, int p, InetAddress localHost, int localPort) throws IOException {
                        return connectPinned(p);
                    }

                    @Override
                    public Socket createSocket(InetAddress host, int p) throws IOException {
                        return connectPinned(p);
                    }

                    @Override
                    public Socket createSocket(InetAddress address, int p, InetAddress localAddress, int localPort) throws IOException {
                        return connectPinned(p);
                    }
                });
                conn = httpsConn;
            } else {
                String literalIp = pinnedAddr instanceof Inet6Address
                    ? ("[" + pinnedAddr.getHostAddress() + "]")
                    : pinnedAddr.getHostAddress();
                String rawPath = uri.getRawPath();
                if (rawPath == null || rawPath.isEmpty()) rawPath = "/";
                String rawQuery = uri.getRawQuery();
                String pinnedUrl = "http://" + literalIp + (port > 0 ? ":" + port : "") + rawPath
                    + (rawQuery != null && !rawQuery.isEmpty() ? "?" + rawQuery : "");
                conn = (HttpURLConnection) new URL(pinnedUrl).openConnection();
                String hostHeader = port > 0 ? (originalHost + ":" + port) : originalHost;
                conn.setRequestProperty("Host", hostHeader);
            }
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_READ_TIMEOUT_MS);
            conn.setRequestMethod("GET");
            if (rangeStart > 0L) {
                conn.setRequestProperty("Range", "bytes=" + rangeStart + "-");
            }
            if (headers != null) {
                for (Map.Entry<String, String> entry : headers.entrySet()) {
                    if (!TextUtils.isEmpty(entry.getKey()) && !TextUtils.isEmpty(entry.getValue())) {
                        conn.setRequestProperty(entry.getKey(), entry.getValue());
                    }
                }
            }
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (TextUtils.isEmpty(location)) {
                    throw new IOException("Redirecionamento HTTP sem header Location.");
                }
                String next = ClaquetMediaCacheManager.resolveUrl(currentUrl, location);
                if (TextUtils.isEmpty(next) || resolveSafeDownloadAddress(next) == null) {
                    throw new IOException("URL de redirecionamento inválida ou não permitida.");
                }
                if (!isSameOrigin(currentUrl, next)) {
                    headers = stripSensitiveHeaders(headers);
                }
                currentUrl = next;
                continue;
            }
            return conn;
        }
        throw new IOException("Muitos redirecionamentos ao baixar stream.");
    }

    private static boolean isDisallowedDownloadIp(@Nullable InetAddress addr) {
        if (
            addr == null ||
            addr.isLoopbackAddress() ||
            addr.isLinkLocalAddress() ||
            addr.isAnyLocalAddress() ||
            addr.isMulticastAddress() ||
            addr.isSiteLocalAddress()
        ) {
            return true;
        }
        byte[] bytes = addr.getAddress();
        if (bytes.length == 4) {
            int b0 = bytes[0] & 0xFF;
            int b1 = bytes[1] & 0xFF;
            if (b0 == 100 && (b1 & 0xC0) == 64) return true; // CGNAT 100.64.0.0/10
        } else if (bytes.length == 16) {
            int b0 = bytes[0] & 0xFF;
            if ((b0 & 0xFE) == 0xFC) return true; // IPv6 ULA fc00::/7
        }
        return false;
    }

    @Nullable
    private static InetAddress resolveSafeDownloadAddress(String rawUrl) {
        try {
            URI uri = URI.create(rawUrl);
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
            String host = uri.getHost();
            if ((!"http".equals(scheme) && !"https".equals(scheme)) || TextUtils.isEmpty(host)) {
                return null;
            }
            String cleanHost = host.startsWith("[") && host.endsWith("]")
                ? host.substring(1, host.length() - 1)
                : host;
            InetAddress[] addrs = InetAddress.getAllByName(cleanHost);
            if (addrs == null || addrs.length == 0) return null;
            InetAddress selected = null;
            for (InetAddress addr : addrs) {
                if (isDisallowedDownloadIp(addr)) {
                    return null;
                }
                if (selected == null || (!(selected instanceof Inet4Address) && addr instanceof Inet4Address)) {
                    selected = addr;
                }
            }
            return selected;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static boolean isSameOrigin(String urlA, String urlB) {
        try {
            URI a = URI.create(urlA);
            URI b = URI.create(urlB);
            return TextUtils.equals(a.getScheme(), b.getScheme())
                && TextUtils.equals(a.getHost(), b.getHost())
                && a.getPort() == b.getPort();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static Map<String, String> stripSensitiveHeaders(@Nullable Map<String, String> headers) {
        if (headers == null || headers.isEmpty()) return Collections.emptyMap();
        Map<String, String> filtered = new HashMap<>();
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            String k = entry.getKey();
            if (
                "authorization".equalsIgnoreCase(k) ||
                "cookie".equalsIgnoreCase(k) ||
                "proxy-authorization".equalsIgnoreCase(k)
            ) {
                continue;
            }
            filtered.put(k, entry.getValue());
        }
        return filtered;
    }

    private static long parseTotalFromContentRange(@Nullable String contentRange) {
        if (TextUtils.isEmpty(contentRange)) return 0L;
        int slash = contentRange.lastIndexOf('/');
        if (slash < 0 || slash >= contentRange.length() - 1) return 0L;
        try {
            return Long.parseLong(contentRange.substring(slash + 1).trim());
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    private static String guessProgressiveExtension(String url) {
        String lower = url != null ? url.toLowerCase(Locale.US) : "";
        int q = lower.indexOf('?');
        String path = q >= 0 ? lower.substring(0, q) : lower;
        if (path.endsWith(".mkv")) return ".mkv";
        if (path.endsWith(".webm")) return ".webm";
        return ".mp4";
    }

    private static void deleteRecursive(@Nullable File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private static void copyFile(File src, File dst) throws IOException {
        try (InputStream in = new FileInputStream(src);
             OutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    private static String sanitizeId(@Nullable String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
    }

    private static String safeString(@Nullable String raw) {
        return raw != null ? raw : "";
    }

    private static Map<String, String> extractHeaders(@Nullable JSObject obj) {
        if (obj == null) return Collections.emptyMap();
        Map<String, String> map = new HashMap<>();
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            String v = obj.optString(k, "");
            if (!TextUtils.isEmpty(k) && !TextUtils.isEmpty(v)) {
                map.put(k, v);
            }
        }
        return map;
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

    @Nullable
    private static Integer extractOptionalInt(PluginCall call, String key) {
        if (call == null || call.getData() == null || !call.getData().has(key) || call.getData().isNull(key)) {
            return null;
        }
        try {
            Object raw = call.getData().get(key);
            if (raw instanceof Number) {
                return ((Number) raw).intValue();
            }
            if (raw instanceof String && !((String) raw).trim().isEmpty()) {
                return Integer.parseInt(((String) raw).trim());
            }
        } catch (Throwable ignored) {}
        return null;
    }
}
