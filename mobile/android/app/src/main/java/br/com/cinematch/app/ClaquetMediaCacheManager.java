package br.com.cinematch.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.CacheKeyFactory;
import androidx.media3.datasource.cache.CacheWriter;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@OptIn(markerClass = UnstableApi.class)
public final class ClaquetMediaCacheManager {

    private static final String CACHE_DIR_NAME = "claquet_stream_cache";
    private static final long MAX_CACHE_BYTES_MOBILE = 1024L * 1024L * 1024L; // 1 GB
    private static final long MAX_CACHE_BYTES_TV = 350L * 1024L * 1024L;      // 350 MB

    private static final long DEFAULT_PREDOWNLOAD_MOBILE = 400L * 1024L * 1024L; // 400 MB
    private static final long DEFAULT_PREDOWNLOAD_TV = 120L * 1024L * 1024L;     // 120 MB

    private static final int HLS_MAX_SEGMENTS = 20;
    private static final int HTTP_CONNECT_TIMEOUT_MS = 15000;
    private static final int HTTP_READ_TIMEOUT_MS = 20000;
    private static final int MAX_REDIRECTS = 5;

    private static final Pattern URI_ATTR_PATTERN = Pattern.compile("URI=\"([^\"]+)\"");
    private static final Pattern BANDWIDTH_PATTERN = Pattern.compile("BANDWIDTH=(\\d+)");

    private static final Object CACHE_LOCK = new Object();
    @Nullable private static SimpleCache simpleCache;
    @Nullable private static StandaloneDatabaseProvider databaseProvider;

    private static final ExecutorService preDownloadExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "claquet-predownload");
        t.setDaemon(true);
        return t;
    });

    private static final ExecutorService maintenanceExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "claquet-cache-maint");
        t.setDaemon(true);
        return t;
    });

    private static final Object TASK_LOCK = new Object();
    @Nullable private static Future<?> activeFuture;
    @Nullable private static AtomicBoolean activeCancelFlag;
    @Nullable private static volatile CacheWriter activeWriter;

    private static final ConcurrentHashMap<String, Set<String>> playlistSegmentKeys = new ConcurrentHashMap<>();

    private ClaquetMediaCacheManager() {}

    public static long getMaxCacheBytes() {
        return "tv".equals(BuildConfig.FLAVOR) ? MAX_CACHE_BYTES_TV : MAX_CACHE_BYTES_MOBILE;
    }

    public static long getDefaultPreDownloadBytes() {
        return "tv".equals(BuildConfig.FLAVOR) ? DEFAULT_PREDOWNLOAD_TV : DEFAULT_PREDOWNLOAD_MOBILE;
    }

    private static boolean isWifiOrUnmeteredNetwork(Context context) {
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network network = cm.getActiveNetwork();
                if (network == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(network);
                if (caps == null) return false;
                return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
                    || caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
            }
            return !cm.isActiveNetworkMetered();
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static SimpleCache getCache(Context context) {
        synchronized (CACHE_LOCK) {
            if (simpleCache == null) {
                Context appCtx = context.getApplicationContext();
                File cacheDir = new File(appCtx.getCacheDir(), CACHE_DIR_NAME);
                if (!cacheDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    cacheDir.mkdirs();
                }
                databaseProvider = new StandaloneDatabaseProvider(appCtx);
                LeastRecentlyUsedCacheEvictor evictor = new LeastRecentlyUsedCacheEvictor(getMaxCacheBytes());
                simpleCache = new SimpleCache(cacheDir, evictor, databaseProvider);
            }
            return simpleCache;
        }
    }

    public static DataSource.Factory buildPlaybackDataSourceFactory(
        Context context,
        @Nullable Map<String, String> headers,
        boolean isLocalFile
    ) {
        Context appCtx = context.getApplicationContext();
        if (isLocalFile) {
            return new DefaultDataSource.Factory(appCtx);
        }

        DefaultHttpDataSource.Factory httpFactory = buildHttpDataSourceFactory(headers);
        DefaultDataSource.Factory upstreamFactory = new DefaultDataSource.Factory(appCtx, httpFactory);

        return new CacheDataSource.Factory()
            .setCache(getCache(appCtx))
            .setUpstreamDataSourceFactory(upstreamFactory)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
    }

    private static DefaultHttpDataSource.Factory buildHttpDataSourceFactory(@Nullable Map<String, String> headers) {
        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(HTTP_CONNECT_TIMEOUT_MS)
            .setReadTimeoutMs(HTTP_READ_TIMEOUT_MS);
        if (headers != null && !headers.isEmpty()) {
            httpFactory.setDefaultRequestProperties(new HashMap<>(headers));
        }
        return httpFactory;
    }

    public static void startPreDownload(
        Context context,
        String url,
        @Nullable Map<String, String> headers,
        long maxBytes
    ) {
        if (TextUtils.isEmpty(url)) {
            return;
        }
        final String trimmedUrl = url.trim();
        if (trimmedUrl.startsWith("file://") || trimmedUrl.startsWith("content://")) {
            return;
        }

        final Context appCtx = context.getApplicationContext();
        if (!"tv".equals(BuildConfig.FLAVOR) && !isWifiOrUnmeteredNetwork(appCtx)) {
            return;
        }
        final Map<String, String> safeHeaders = headers != null ? new HashMap<>(headers) : Collections.emptyMap();
        long requested = maxBytes > 0L ? maxBytes : getDefaultPreDownloadBytes();
        final long budgetBytes = Math.min(requested, getMaxCacheBytes());

        cancelPreDownload();

        final AtomicBoolean cancelFlag = new AtomicBoolean(false);
        synchronized (TASK_LOCK) {
            activeCancelFlag = cancelFlag;
            activeFuture = preDownloadExecutor.submit(() -> {
                try {
                    if (cancelFlag.get()) return;
                    if (isHlsUrl(trimmedUrl)) {
                        preDownloadHls(appCtx, trimmedUrl, safeHeaders, budgetBytes, cancelFlag);
                    } else {
                        preDownloadProgressive(appCtx, trimmedUrl, safeHeaders, budgetBytes, cancelFlag);
                    }
                } catch (Throwable ignored) {
                    // Best-effort pre-download; never crash caller
                } finally {
                    activeWriter = null;
                }
            });
        }
    }

    public static void cancelPreDownload() {
        synchronized (TASK_LOCK) {
            if (activeCancelFlag != null) {
                activeCancelFlag.set(true);
            }
            CacheWriter writer = activeWriter;
            if (writer != null) {
                try {
                    writer.cancel();
                } catch (Throwable ignored) {}
            }
            if (activeFuture != null) {
                activeFuture.cancel(true);
                activeFuture = null;
            }
        }
    }

    public static void evictUrlAsync(Context context, String url) {
        if (TextUtils.isEmpty(url)) return;
        final Context appCtx = context.getApplicationContext();
        final String target = url.trim();
        maintenanceExecutor.execute(() -> evictUrl(appCtx, target));
    }

    public static void evictUrl(Context context, String url) {
        if (TextUtils.isEmpty(url)) return;
        String trimmed = url.trim();
        try {
            SimpleCache cache = getCache(context);
            String primaryKey = CacheKeyFactory.DEFAULT.buildCacheKey(
                new DataSpec.Builder().setUri(Uri.parse(trimmed)).build()
            );
            cache.removeResource(primaryKey);

            Set<String> tracked = playlistSegmentKeys.remove(trimmed);
            if (tracked != null) {
                for (String key : tracked) {
                    try {
                        cache.removeResource(key);
                    } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
    }

    public static void clearAll(Context context) {
        cancelPreDownload();
        final Context appCtx = context.getApplicationContext();
        Runnable task = () -> {
            try {
                SimpleCache cache = getCache(appCtx);
                Set<String> keys = new HashSet<>(cache.getKeys());
                for (String key : keys) {
                    try {
                        cache.removeResource(key);
                    } catch (Throwable ignored) {}
                }
                playlistSegmentKeys.clear();
            } catch (Throwable ignored) {}
        };
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            maintenanceExecutor.execute(task);
        } else {
            task.run();
        }
    }

    public static long getCacheBytes(Context context) {
        try {
            return Math.max(0L, getCache(context).getCacheSpace());
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    private static void preDownloadProgressive(
        Context context,
        String url,
        Map<String, String> headers,
        long budgetBytes,
        AtomicBoolean cancelFlag
    ) {
        if (cancelFlag.get()) return;
        CacheDataSource cacheDataSource = new CacheDataSource.Factory()
            .setCache(getCache(context))
            .setUpstreamDataSourceFactory(buildHttpDataSourceFactory(headers))
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
            .createDataSource();

        DataSpec dataSpec = new DataSpec.Builder()
            .setUri(Uri.parse(url))
            .setPosition(0L)
            .setLength(budgetBytes)
            .build();

        final CacheWriter[] holder = new CacheWriter[1];
        final AtomicLong lastWifiCheckBytes = new AtomicLong(0L);
        CacheWriter writer = new CacheWriter(
            cacheDataSource,
            dataSpec,
            new byte[32 * 1024],
            (requestLength, bytesCached, newBytesCached) -> {
                if (bytesCached - lastWifiCheckBytes.get() >= 128 * 1024) {
                    lastWifiCheckBytes.set(bytesCached);
                    if (!"tv".equals(BuildConfig.FLAVOR) && !isWifiOrUnmeteredNetwork(context)) {
                        cancelFlag.set(true);
                    }
                }
                if (cancelFlag.get() || bytesCached >= budgetBytes) {
                    if (holder[0] != null) {
                        holder[0].cancel();
                    }
                }
            }
        );
        holder[0] = writer;
        activeWriter = writer;
        try {
            writer.cache();
        } catch (Throwable ignored) {
            // Cancelled or network error
        } finally {
            if (activeWriter == writer) {
                activeWriter = null;
            }
        }
    }

    private static void preDownloadHls(
        Context context,
        String playlistUrl,
        Map<String, String> headers,
        long budgetBytes,
        AtomicBoolean cancelFlag
    ) throws IOException {
        if (cancelFlag.get()) return;

        FetchedText fetched = fetchTextWithRedirects(playlistUrl, headers);
        if (fetched == null || TextUtils.isEmpty(fetched.body) || cancelFlag.get()) {
            return;
        }

        String mediaPlaylistUrl = fetched.finalUrl;
        String mediaPlaylistBody = fetched.body;

        if (mediaPlaylistBody.contains("#EXT-X-STREAM-INF")) {
            String variantUrl = pickBestVariantUrl(mediaPlaylistBody, mediaPlaylistUrl);
            if (!TextUtils.isEmpty(variantUrl) && !cancelFlag.get()) {
                FetchedText variantFetched = fetchTextWithRedirects(variantUrl, headers);
                if (variantFetched != null && !TextUtils.isEmpty(variantFetched.body)) {
                    mediaPlaylistUrl = variantFetched.finalUrl;
                    mediaPlaylistBody = variantFetched.body;
                }
            }
        }

        List<String> segmentUrls = extractHlsSegments(mediaPlaylistBody, mediaPlaylistUrl, HLS_MAX_SEGMENTS);
        if (segmentUrls.isEmpty() || cancelFlag.get()) {
            return;
        }

        Set<String> trackedKeys = playlistSegmentKeys.computeIfAbsent(
            playlistUrl,
            k -> Collections.newSetFromMap(new ConcurrentHashMap<>())
        );

        CacheDataSource cacheDataSource = new CacheDataSource.Factory()
            .setCache(getCache(context))
            .setUpstreamDataSourceFactory(buildHttpDataSourceFactory(headers))
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
            .createDataSource();

        final AtomicLong totalCached = new AtomicLong(0L);
        final AtomicLong lastWifiCheckBytes = new AtomicLong(0L);
        byte[] buffer = new byte[32 * 1024];

        for (String segUrl : segmentUrls) {
            if (cancelFlag.get() || totalCached.get() >= budgetBytes) {
                break;
            }
            if (!"tv".equals(BuildConfig.FLAVOR) && !isWifiOrUnmeteredNetwork(context)) {
                cancelFlag.set(true);
                break;
            }
            DataSpec segSpec = new DataSpec.Builder()
                .setUri(Uri.parse(segUrl))
                .build();
            String segKey = CacheKeyFactory.DEFAULT.buildCacheKey(segSpec);
            trackedKeys.add(segKey);

            final CacheWriter[] holder = new CacheWriter[1];
            CacheWriter writer = new CacheWriter(
                cacheDataSource,
                segSpec,
                buffer,
                (requestLength, bytesCached, newBytesCached) -> {
                    long accumulated = totalCached.addAndGet(Math.max(0L, newBytesCached));
                    if (accumulated - lastWifiCheckBytes.get() >= 128 * 1024) {
                        lastWifiCheckBytes.set(accumulated);
                        if (!"tv".equals(BuildConfig.FLAVOR) && !isWifiOrUnmeteredNetwork(context)) {
                            cancelFlag.set(true);
                        }
                    }
                    if (cancelFlag.get() || accumulated >= budgetBytes) {
                        if (holder[0] != null) {
                            holder[0].cancel();
                        }
                    }
                }
            );
            holder[0] = writer;
            activeWriter = writer;
            try {
                writer.cache();
            } catch (Throwable ignored) {
                if (cancelFlag.get()) {
                    break;
                }
            } finally {
                if (activeWriter == writer) {
                    activeWriter = null;
                }
            }
        }
    }

    static boolean isHlsUrl(@Nullable String url) {
        if (TextUtils.isEmpty(url)) return false;
        String lower = url.toLowerCase(Locale.US);
        int q = lower.indexOf('?');
        String path = q >= 0 ? lower.substring(0, q) : lower;
        return path.endsWith(".m3u8") || lower.contains(".m3u8?");
    }

    @Nullable
    static String pickBestVariantUrl(String masterPlaylist, String baseUrl) {
        String[] lines = masterPlaylist.split("\\r?\\n");
        String bestUrl = null;
        long bestBandwidth = -1L;
        long pendingBandwidth = -1L;
        boolean expectingUri = false;

        for (String rawLine : lines) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;
            if (line.startsWith("#EXT-X-STREAM-INF")) {
                expectingUri = true;
                pendingBandwidth = 0L;
                Matcher m = BANDWIDTH_PATTERN.matcher(line);
                if (m.find()) {
                    try {
                        pendingBandwidth = Long.parseLong(m.group(1));
                    } catch (Throwable ignored) {}
                }
            } else if (!line.startsWith("#") && expectingUri) {
                String resolved = resolveUrl(baseUrl, line);
                if (resolved != null && (bestUrl == null || pendingBandwidth > bestBandwidth)) {
                    bestUrl = resolved;
                    bestBandwidth = pendingBandwidth;
                }
                expectingUri = false;
            }
        }
        return bestUrl;
    }

    private static List<String> extractHlsSegments(String mediaPlaylist, String baseUrl, int limit) {
        List<String> urls = new ArrayList<>();
        String[] lines = mediaPlaylist.split("\\r?\\n");
        for (String rawLine : lines) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;
            if (line.startsWith("#EXT-X-MAP:")) {
                Matcher m = URI_ATTR_PATTERN.matcher(line);
                if (m.find()) {
                    String resolved = resolveUrl(baseUrl, m.group(1));
                    if (resolved != null && !urls.contains(resolved)) {
                        urls.add(resolved);
                    }
                }
                continue;
            }
            if (line.startsWith("#")) continue;
            String resolved = resolveUrl(baseUrl, line);
            if (resolved != null) {
                urls.add(resolved);
                if (urls.size() >= limit) {
                    break;
                }
            }
        }
        return urls;
    }

    @Nullable
    static String resolveUrl(String baseUrl, String relativeOrAbsolute) {
        if (TextUtils.isEmpty(relativeOrAbsolute)) return null;
        String trimmed = relativeOrAbsolute.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return trimmed;
        }
        try {
            URI base = URI.create(baseUrl);
            return base.resolve(trimmed).toString();
        } catch (Throwable ignored) {
            try {
                return new URL(new URL(baseUrl), trimmed).toString();
            } catch (Throwable ignored2) {
                return null;
            }
        }
    }

    static final class FetchedText {
        final String finalUrl;
        final String body;

        FetchedText(String finalUrl, String body) {
            this.finalUrl = finalUrl;
            this.body = body;
        }
    }

    private static boolean isDisallowedAddress(InetAddress addr) {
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

    private static void validatePublicHttpUrl(String rawUrl) throws IOException {
        if (TextUtils.isEmpty(rawUrl)) {
            throw new IOException("URL vazia.");
        }
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost() : "";
            if ((!"http".equals(scheme) && !"https".equals(scheme)) || host.trim().isEmpty()) {
                throw new IOException("Esquema ou host inválido.");
            }
            InetAddress[] addrs = InetAddress.getAllByName(host);
            if (addrs == null || addrs.length == 0) {
                throw new IOException("Host não resolvido.");
            }
            for (InetAddress addr : addrs) {
                if (isDisallowedAddress(addr)) {
                    throw new IOException("Endereço IP não permitido para pré-carregamento.");
                }
            }
        } catch (IOException io) {
            throw io;
        } catch (Exception e) {
            throw new IOException("URL inválida para pré-carregamento.", e);
        }
    }

    private static String extractOriginKey(String rawUrl) {
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            int port = uri.getPort();
            if (port == -1) {
                port = "https".equals(scheme) ? 443 : 80;
            }
            return scheme + "://" + host + ":" + port;
        } catch (Exception ignored) {
            return "";
        }
    }

    @Nullable
    static FetchedText fetchTextWithRedirects(String urlStr, @Nullable Map<String, String> headers) throws IOException {
        String currentUrl = urlStr;
        String initialOrigin = extractOriginKey(urlStr);
        for (int hops = 0; hops <= MAX_REDIRECTS; hops++) {
            validatePublicHttpUrl(currentUrl);
            boolean sameOrigin = initialOrigin.equals(extractOriginKey(currentUrl));
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_READ_TIMEOUT_MS);
            conn.setRequestMethod("GET");
            if (headers != null) {
                for (Map.Entry<String, String> entry : headers.entrySet()) {
                    String k = entry.getKey();
                    String v = entry.getValue();
                    if (TextUtils.isEmpty(k) || TextUtils.isEmpty(v)) continue;
                    if (!sameOrigin && ("authorization".equalsIgnoreCase(k) || "cookie".equalsIgnoreCase(k))) {
                        continue;
                    }
                    conn.setRequestProperty(k, v);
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
                    return null;
                }
                String next = resolveUrl(currentUrl, location);
                if (TextUtils.isEmpty(next)) {
                    return null;
                }
                currentUrl = next;
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                return null;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[8192];
                int n;
                int totalBytes = 0;
                while ((n = in.read(buf)) != -1) {
                    totalBytes += n;
                    if (totalBytes > 2 * 1024 * 1024) {
                        throw new IOException("Playlist excede o limite de 2 MB.");
                    }
                    out.write(buf, 0, n);
                }
            } finally {
                conn.disconnect();
            }
            return new FetchedText(currentUrl, new String(out.toByteArray(), StandardCharsets.UTF_8));
        }
        return null;
    }
}
