package br.com.cinematch.app;

import android.content.Context;
import android.content.pm.ActivityInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.PowerManager;
import android.view.View;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocketFactory;

@CapacitorPlugin(name = "ClaquetDlna")
public class ClaquetDlnaPlugin extends Plugin {

    private static final String SSDP_ADDRESS = "239.255.255.250";
    private static final int SSDP_PORT = 1900;
    private static final String AV_TRANSPORT_SERVICE = "urn:schemas-upnp-org:service:AVTransport:1";
    private static final int MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
    private static final int MAX_ALLOWED_PROXY_URLS = 4096;
    private static final ThreadPoolExecutor EXECUTOR = new ThreadPoolExecutor(
        4,
        16,
        60L,
        TimeUnit.SECONDS,
        new LinkedBlockingQueue<>(64),
        new ThreadPoolExecutor.CallerRunsPolicy()
    );
    private static final ThreadPoolExecutor CONTROL_EXECUTOR = new ThreadPoolExecutor(
        2,
        8,
        60L,
        TimeUnit.SECONDS,
        new LinkedBlockingQueue<>(32),
        new ThreadPoolExecutor.CallerRunsPolicy()
    );

    private static String sanitizeHeaderValue(String value) {
        if (value == null) return "";
        return value.replace('\r', ' ').replace('\n', ' ').replace('\0', ' ').trim();
    }

    private static final long PROXY_INACTIVITY_TIMEOUT_MS = 15L * 60L * 1000L;
    private static final ScheduledExecutorService PROXY_REAPER = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "claquet-dlna-reaper");
        t.setDaemon(true);
        return t;
    });

    private volatile ServerSocket localProxyServer = null;
    private volatile ScheduledFuture<?> proxyReaperFuture = null;
    private volatile long lastProxyActivityAtMs = 0L;
    private PowerManager.WakeLock proxyWakeLock = null;
    private WifiManager.WifiLock proxyWifiLock = null;
    private volatile String proxySessionToken = null;
    private volatile String proxiedTargetUrl = null;
    private volatile String proxiedMimeType = "video/mp4";
    private volatile String proxiedLanIp = null;
    private volatile Map<String, String> proxiedHeaders = Collections.emptyMap();
    private final Set<String> allowedProxyUrls = Collections.synchronizedSet(
        Collections.newSetFromMap(new LinkedHashMap<String, Boolean>(128, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) {
                return size() > MAX_ALLOWED_PROXY_URLS;
            }
        })
    );

    private volatile String lastDeviceName = null;
    private volatile String lastControlUrl = null;
    private volatile String lastStatus = "idle";
    private volatile String lastError = null;
    private volatile int lastUpnpCode = 0;
    private volatile String lastLanIp = null;
    private volatile boolean lastUsedProxy = false;
    private volatile long lastUpdatedAt = 0L;

    private static final String[] SEARCH_TARGETS = new String[] {
        "urn:schemas-upnp-org:device:MediaRenderer:1",
        "urn:schemas-upnp-org:service:AVTransport:1",
        "ssdp:all"
    };

    @PluginMethod
    public void setOrientation(PluginCall call) {
        String mode = call.getString("orientation", "auto");
        if (getActivity() == null) {
            call.reject("Activity indisponível.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (getActivity() == null || getActivity().isFinishing() || getActivity().isDestroyed()) {
                call.reject("Activity indisponível.");
                return;
            }
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                getActivity().getWindow(),
                getActivity().getWindow().getDecorView()
            );
            if ("tv".equals(BuildConfig.FLAVOR)) {
                getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                }
            } else if ("landscape".equalsIgnoreCase(mode)) {
                getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                }
            } else if ("portrait".equalsIgnoreCase(mode)) {
                getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                if (controller != null) {
                    controller.show(WindowInsetsCompat.Type.systemBars());
                }
            } else {
                getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                if (controller != null) {
                    controller.show(WindowInsetsCompat.Type.systemBars());
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void discoverDevices(PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Contexto indisponível.");
            return;
        }
        final int timeoutMs = Math.max(1500, Math.min(8000, call.getInt("timeoutMs", 3500)));
        CONTROL_EXECUTOR.execute(() -> {
            WifiManager.MulticastLock lock = null;
            try {
                WifiManager wifi = (WifiManager) ctx.getApplicationContext()
                    .getSystemService(Context.WIFI_SERVICE);
                if (wifi != null) {
                    lock = wifi.createMulticastLock("claquet_dlna_ssdp");
                    lock.setReferenceCounted(true);
                    lock.acquire();
                }

                Set<String> locations = sendSsdpDiscovery(timeoutMs);
                JSArray devices = new JSArray();
                Set<String> seenControlUrls = new LinkedHashSet<>();

                for (String location : locations) {
                    JSObject dev = fetchDeviceDescription(location);
                    if (dev != null) {
                        String ctrl = dev.optString("controlUrl", "");
                        if (!ctrl.isEmpty() && !seenControlUrls.contains(ctrl)) {
                            seenControlUrls.add(ctrl);
                            devices.put(dev);
                        }
                    }
                }

                JSObject result = new JSObject();
                result.put("devices", devices);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Erro ao buscar Smart TVs DLNA: " + e.getMessage(), e);
            } finally {
                if (lock != null && lock.isHeld()) {
                    try {
                        lock.release();
                    } catch (Exception ignored) {}
                }
            }
        });
    }

    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        JSObject res = new JSObject();
        res.put("lastDeviceName", lastDeviceName);
        res.put("lastControlUrl", lastControlUrl);
        res.put("lastStatus", lastStatus);
        res.put("lastError", lastError);
        res.put("lastUpnpCode", lastUpnpCode);
        res.put("lastLanIp", lastLanIp);
        res.put("lastUsedProxy", lastUsedProxy);
        res.put("proxyRunning", localProxyServer != null && !localProxyServer.isClosed());
        res.put("proxyPort", localProxyServer != null && !localProxyServer.isClosed() ? localProxyServer.getLocalPort() : 0);
        res.put("lastUpdatedAt", lastUpdatedAt);
        res.put("flavor", BuildConfig.FLAVOR);
        res.put("versionName", BuildConfig.VERSION_NAME);
        call.resolve(res);
    }

    @PluginMethod
    public void castMedia(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        final String streamUrl = call.getString("streamUrl");
        final String title = call.getString("title", "Claquet TV+");
        final String deviceName = call.getString("deviceName", null);
        final String mimeType = call.getString("mimeType", inferMimeType(streamUrl));
        final String subtitleUrl = call.getString("subtitleUrl", null);
        final int startPositionSeconds = call.getInt("startPositionSeconds", 0);
        final int durationSeconds = Math.max(0, call.getInt("durationSeconds", 0));
        final Map<String, String> customHeaders = extractHeadersMap(call.getObject("headers", null));

        if (controlUrl == null || controlUrl.isEmpty() || streamUrl == null || streamUrl.isEmpty()) {
            call.reject("controlUrl e streamUrl são obrigatórios.");
            return;
        }

        CONTROL_EXECUTOR.execute(() -> {
            lastControlUrl = controlUrl;
            if (deviceName != null && !deviceName.isEmpty()) {
                lastDeviceName = deviceName;
            }
            lastStatus = "casting";
            lastError = null;
            lastUpnpCode = 0;
            lastUpdatedAt = System.currentTimeMillis();

            try {
                try {
                    sendSoapAction(controlUrl, "Stop", "<InstanceID>0</InstanceID>");
                } catch (Exception ignored) {}

                String targetHost = null;
                try {
                    targetHost = URI.create(controlUrl).getHost();
                } catch (Exception ignored) {}

                ResolvedStream resolved = resolveRedirectAndMime(streamUrl, mimeType, customHeaders);
                String targetUrl = resolved.url;
                String targetMime = resolved.mimeType;

                boolean usedLocalProxy = false;
                boolean requiresProxy = !customHeaders.isEmpty()
                    || (targetMime != null && targetMime.toLowerCase(Locale.ROOT).contains("mpegurl"));

                boolean setUriSucceeded = false;
                Exception lastSetUriErr = null;
                if (!requiresProxy) {
                    try {
                        setUriSucceeded = trySetUriWithFallbacks(
                            controlUrl,
                            title,
                            targetUrl,
                            targetMime,
                            durationSeconds,
                            resolved.contentLength,
                            subtitleUrl
                        );
                    } catch (Exception err) {
                        lastSetUriErr = err;
                    }
                }

                if (!setUriSucceeded) {
                    // Fallback automático para proxy HTTP local na Wi-Fi (resolve UPnP 716 Resource not found e 501 em TVs sem suporte a HTTPS/SNI/headers)
                    String proxyUrl = startOrUpdateLocalProxy(targetUrl, targetMime, targetHost, customHeaders);
                    if (proxyUrl != null) {
                        usedLocalProxy = true;
                        String proxiedSubUrl = subtitleUrl;
                        if (subtitleUrl != null && !subtitleUrl.trim().isEmpty()) {
                            String trimmedSub = subtitleUrl.trim();
                            this.allowedProxyUrls.add(trimmedSub);
                            String proxyBase = buildProxyBaseUrl();
                            if (proxyBase != null) {
                                proxiedSubUrl = proxyBase + URLEncoder.encode(trimmedSub, "UTF-8");
                            }
                        }
                        setUriSucceeded = trySetUriWithFallbacks(
                            controlUrl,
                            title,
                            proxyUrl,
                            targetMime,
                            durationSeconds,
                            resolved.contentLength,
                            proxiedSubUrl
                        );
                    }
                }

                if (!setUriSucceeded) {
                    if (lastSetUriErr instanceof UpnpException) {
                        throw lastSetUriErr;
                    }
                    throw new UpnpException(716, "A TV não conseguiu acessar o link do vídeo na rede local.");
                }

                lastUsedProxy = usedLocalProxy;

                // Aguarda a TV sair de TRANSITIONING após SetAVTransportURI para evitar UPnP 501
                try {
                    Thread.sleep(250);
                } catch (InterruptedException ignored) {}

                try {
                    String tInfo = sendSoapAction(controlUrl, "GetTransportInfo", "<InstanceID>0</InstanceID>");
                    String tState = extractTag(tInfo, "CurrentTransportState");
                    if (tState != null && tState.toUpperCase(Locale.ROOT).contains("TRANSITIONING")) {
                        Thread.sleep(300);
                    }
                } catch (Exception ignored) {}

                String playBody = "<InstanceID>0</InstanceID><Speed>1</Speed>";
                try {
                    sendSoapAction(controlUrl, "Play", playBody);
                } catch (Exception playErr) {
                    boolean isTransitionError = playErr instanceof UpnpException
                        && (((UpnpException) playErr).upnpCode == 501 || ((UpnpException) playErr).upnpCode == 701);
                    if (isTransitionError) {
                        try {
                            Thread.sleep(450);
                        } catch (InterruptedException ignored) {}
                        sendSoapAction(controlUrl, "Play", playBody);
                    } else {
                        throw playErr;
                    }
                }

                if (startPositionSeconds > 5) {
                    try {
                        String seekBody =
                            "<InstanceID>0</InstanceID>" +
                            "<Unit>REL_TIME</Unit>" +
                            "<Target>" + formatHms(startPositionSeconds) + "</Target>";
                        sendSoapAction(controlUrl, "Seek", seekBody);
                    } catch (Exception ignored) {}
                }

                lastStatus = "playing";
                lastUpdatedAt = System.currentTimeMillis();

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("usedLocalProxy", usedLocalProxy);
                res.put("lanIp", lastLanIp);
                call.resolve(res);
            } catch (Exception e) {
                String normalized = normalizeUpnpError(e);
                lastStatus = "error";
                lastError = normalized;
                lastUpnpCode = (e instanceof UpnpException) ? ((UpnpException) e).upnpCode : extractUpnpCodeFromMessage(e.getMessage());
                lastUpdatedAt = System.currentTimeMillis();
                call.reject(normalized, e);
            }
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        if (controlUrl == null || controlUrl.isEmpty()) {
            call.reject("controlUrl obrigatório.");
            return;
        }
        CONTROL_EXECUTOR.execute(() -> {
            try {
                sendSoapAction(controlUrl, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>");
                lastStatus = "playing";
                lastUpdatedAt = System.currentTimeMillis();
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                lastStatus = "error";
                lastError = e.getMessage();
                lastUpdatedAt = System.currentTimeMillis();
                call.reject("Falha ao retomar reprodução na TV: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        if (controlUrl == null || controlUrl.isEmpty()) {
            call.reject("controlUrl obrigatório.");
            return;
        }
        CONTROL_EXECUTOR.execute(() -> {
            try {
                sendSoapAction(controlUrl, "Pause", "<InstanceID>0</InstanceID>");
                lastStatus = "paused";
                lastUpdatedAt = System.currentTimeMillis();
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                lastStatus = "error";
                lastError = e.getMessage();
                lastUpdatedAt = System.currentTimeMillis();
                call.reject("Falha ao pausar reprodução na TV: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        if (controlUrl == null || controlUrl.isEmpty()) {
            call.reject("controlUrl obrigatório.");
            return;
        }
        CONTROL_EXECUTOR.execute(() -> {
            try {
                sendSoapAction(controlUrl, "Stop", "<InstanceID>0</InstanceID>");
                lastStatus = "stopped";
                lastUpdatedAt = System.currentTimeMillis();
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                lastStatus = "error";
                lastError = e.getMessage();
                lastUpdatedAt = System.currentTimeMillis();
                call.reject("Falha ao parar reprodução na TV: " + e.getMessage(), e);
            } finally {
                stopLocalProxy();
            }
        });
    }

    private enum DlnaProfileMode {
        FULL,
        OP_CI_ONLY,
        WILDCARD
    }

    private boolean trySetUriWithFallbacks(
        String controlUrl,
        String title,
        String mediaUrl,
        String mimeType,
        int durationSeconds,
        long contentLength,
        String subtitleUrl
    ) throws Exception {
        String[] metadataAttempts = new String[] {
            buildDidlLiteMetadata(title, mediaUrl, mimeType, durationSeconds, contentLength, DlnaProfileMode.FULL, subtitleUrl),
            buildDidlLiteMetadata(title, mediaUrl, mimeType, durationSeconds, contentLength, DlnaProfileMode.OP_CI_ONLY, subtitleUrl),
            buildDidlLiteMetadata(title, mediaUrl, mimeType != null ? mimeType : "*", 0, -1, DlnaProfileMode.WILDCARD, subtitleUrl),
            ""
        };
        Exception lastErr = null;
        for (String didl : metadataAttempts) {
            try {
                String setUriBody =
                    "<InstanceID>0</InstanceID>" +
                    "<CurrentURI>" + escapeXml(mediaUrl) + "</CurrentURI>" +
                    "<CurrentURIMetaData>" + escapeXml(didl) + "</CurrentURIMetaData>";
                sendSoapAction(controlUrl, "SetAVTransportURI", setUriBody);
                return true;
            } catch (Exception err) {
                lastErr = err;
            }
        }
        if (lastErr instanceof UpnpException) {
            throw lastErr;
        }
        return false;
    }

    @PluginMethod
    public void setNextUri(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        final String streamUrl = call.getString("streamUrl");
        final String title = call.getString("title", "Claquet TV+");
        final String mimeType = call.getString("mimeType", inferMimeType(streamUrl));
        final int durationSeconds = Math.max(0, call.getInt("durationSeconds", 0));

        if (controlUrl == null || controlUrl.isEmpty() || streamUrl == null || streamUrl.isEmpty()) {
            JSObject res = new JSObject();
            res.put("ok", false);
            call.resolve(res);
            return;
        }

        CONTROL_EXECUTOR.execute(() -> {
            try {
                ResolvedStream resolved = resolveRedirectAndMime(streamUrl, mimeType, Collections.emptyMap());
                String targetUrl = resolved.url;
                String targetMime = resolved.mimeType;
                boolean requiresProxy = targetMime != null && targetMime.toLowerCase(Locale.ROOT).contains("mpegurl");
                if (requiresProxy) {
                    String targetHost = null;
                    try {
                        targetHost = URI.create(controlUrl).getHost();
                    } catch (Exception ignored) {}
                    String proxyUrl = ensureLocalProxyForNextUri(targetUrl, targetMime, targetHost);
                    if (proxyUrl != null) {
                        targetUrl = proxyUrl;
                    }
                }
                String didl = buildDidlLiteMetadata(
                    title,
                    targetUrl,
                    targetMime,
                    durationSeconds,
                    resolved.contentLength,
                    DlnaProfileMode.FULL,
                    null
                );
                String body =
                    "<InstanceID>0</InstanceID>" +
                    "<NextURI>" + escapeXml(targetUrl) + "</NextURI>" +
                    "<NextURIMetaData>" + escapeXml(didl) + "</NextURIMetaData>";
                sendSoapAction(controlUrl, "SetNextAVTransportURI", body);
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception ignored) {
                JSObject res = new JSObject();
                res.put("ok", false);
                call.resolve(res);
            }
        });
    }

    private synchronized String ensureLocalProxyForNextUri(
        String targetUrl,
        String mimeType,
        String targetHost
    ) {
        if (targetUrl != null && !targetUrl.isEmpty()) {
            this.allowedProxyUrls.add(targetUrl);
        }
        this.lastProxyActivityAtMs = System.currentTimeMillis();
        if (localProxyServer == null || localProxyServer.isClosed() || this.proxySessionToken == null) {
            return startOrUpdateLocalProxy(targetUrl, mimeType, targetHost, this.proxiedHeaders);
        }
        String proxyBase = buildProxyBaseUrl();
        if (proxyBase != null && targetUrl != null && !targetUrl.isEmpty()) {
            try {
                return proxyBase + URLEncoder.encode(targetUrl, "UTF-8");
            } catch (Exception ignored) {}
        }
        return null;
    }

    private synchronized String startOrUpdateLocalProxy(
        String targetUrl,
        String mimeType,
        String targetHost,
        Map<String, String> headers
    ) {
        this.proxiedTargetUrl = targetUrl;
        this.proxiedMimeType = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "video/mp4";
        this.proxiedHeaders = headers != null ? new HashMap<>(headers) : Collections.emptyMap();
        this.allowedProxyUrls.clear();
        if (targetUrl != null && !targetUrl.isEmpty()) {
            this.allowedProxyUrls.add(targetUrl);
        }
        this.lastProxyActivityAtMs = System.currentTimeMillis();

        String lanIp = getLocalWifiIpv4(targetHost);
        if (lanIp == null || lanIp.isEmpty()) {
            return null;
        }
        this.proxiedLanIp = lanIp;
        this.lastLanIp = lanIp;

        try {
            if (localProxyServer == null || localProxyServer.isClosed()) {
                this.proxySessionToken = UUID.randomUUID().toString().replace("-", "");
                ServerSocket server;
                try {
                    server = new ServerSocket(0, 50, InetAddress.getByName(lanIp));
                } catch (Exception ignored) {
                    server = new ServerSocket(0);
                }
                final ServerSocket boundServer = server;
                localProxyServer = boundServer;
                acquireProxyLocks();
                scheduleProxyInactivityReaper();
                Thread acceptThread = new Thread(() -> acceptProxyClients(boundServer), "claquet-dlna-accept");
                acceptThread.setDaemon(true);
                acceptThread.start();
            } else if (this.proxySessionToken == null || this.proxySessionToken.isEmpty()) {
                this.proxySessionToken = UUID.randomUUID().toString().replace("-", "");
                acquireProxyLocks();
            } else {
                acquireProxyLocks();
            }
            int port = localProxyServer.getLocalPort();
            String ext = this.proxiedMimeType.contains("mpegurl")
                ? "m3u8"
                : this.proxiedMimeType.contains("matroska")
                    ? "mkv"
                    : "mp4";
            return "http://" + lanIp + ":" + port + "/claquet-stream." + ext + "?t=" + this.proxySessionToken;
        } catch (Exception ignored) {
            return null;
        }
    }

    private synchronized void acquireProxyLocks() {
        Context ctx = getContext();
        if (ctx == null) return;
        Context appCtx = ctx.getApplicationContext();
        try {
            if (proxyWakeLock == null) {
                PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    proxyWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "claquet:dlna_proxy_wake");
                    proxyWakeLock.setReferenceCounted(false);
                }
            }
            if (proxyWakeLock != null && !proxyWakeLock.isHeld()) {
                proxyWakeLock.acquire(4L * 60L * 60L * 1000L);
            }
        } catch (Exception ignored) {}
        try {
            if (proxyWifiLock == null) {
                WifiManager wm = (WifiManager) appCtx.getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    proxyWifiLock = wm.createWifiLock(mode, "claquet:dlna_proxy_wifi");
                    proxyWifiLock.setReferenceCounted(false);
                }
            }
            if (proxyWifiLock != null && !proxyWifiLock.isHeld()) {
                proxyWifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private synchronized void releaseProxyLocks() {
        if (proxyWakeLock != null) {
            try {
                if (proxyWakeLock.isHeld()) {
                    proxyWakeLock.release();
                }
            } catch (Exception ignored) {}
            proxyWakeLock = null;
        }
        if (proxyWifiLock != null) {
            try {
                if (proxyWifiLock.isHeld()) {
                    proxyWifiLock.release();
                }
            } catch (Exception ignored) {}
            proxyWifiLock = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopLocalProxy();
        super.handleOnDestroy();
    }

    private synchronized void scheduleProxyInactivityReaper() {
        if (proxyReaperFuture != null) {
            proxyReaperFuture.cancel(false);
        }
        proxyReaperFuture = PROXY_REAPER.scheduleAtFixedRate(() -> {
            if (localProxyServer == null || localProxyServer.isClosed()) {
                return;
            }
            if (System.currentTimeMillis() - lastProxyActivityAtMs > PROXY_INACTIVITY_TIMEOUT_MS) {
                stopLocalProxy();
            }
        }, 60L, 60L, TimeUnit.SECONDS);
    }

    private synchronized void stopLocalProxy() {
        if (proxyReaperFuture != null) {
            proxyReaperFuture.cancel(false);
            proxyReaperFuture = null;
        }
        releaseProxyLocks();
        this.allowedProxyUrls.clear();
        this.proxySessionToken = null;
        this.proxiedTargetUrl = null;
        this.proxiedHeaders = Collections.emptyMap();
        if (localProxyServer != null) {
            try {
                localProxyServer.close();
            } catch (Exception ignored) {}
            localProxyServer = null;
        }
    }

    private void acceptProxyClients(ServerSocket server) {
        while (!server.isClosed()) {
            try {
                Socket client = server.accept();
                EXECUTOR.execute(() -> handleProxyClient(client));
            } catch (Exception ignored) {
                if (server.isClosed()) break;
            }
        }
    }

    private void handleProxyClient(Socket client) {
        this.lastProxyActivityAtMs = System.currentTimeMillis();
        HttpURLConnection upstream = null;
        try {
            client.setSoTimeout(15000);
            client.setTcpNoDelay(true);
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(client.getInputStream(), StandardCharsets.US_ASCII)
            );
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String[] reqParts = requestLine.split(" ");
            String method = reqParts.length > 0 ? reqParts[0].toUpperCase(Locale.ROOT) : "GET";
            String reqPath = reqParts.length > 1 ? reqParts[1] : "/";

            String rangeHeader = null;
            String line;
            int headerLines = 0;
            int headerBytes = requestLine.length();
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                headerLines++;
                headerBytes += line.length();
                if (headerLines > 64 || headerBytes > 16384) {
                    OutputStream out = client.getOutputStream();
                    String tooLarge = "HTTP/1.1 431 Request Header Fields Too Large\r\n"
                        + "Content-Length: 0\r\n"
                        + "Connection: close\r\n\r\n";
                    out.write(tooLarge.getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                    return;
                }
                if (line.toLowerCase(Locale.ROOT).startsWith("range:")) {
                    rangeHeader = line.substring(6).trim();
                }
            }

            if ("OPTIONS".equals(method)) {
                OutputStream out = client.getOutputStream();
                String preflight = "HTTP/1.1 204 No Content\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
                    + "Access-Control-Allow-Headers: Range, Content-Type\r\n"
                    + "Content-Length: 0\r\n"
                    + "Connection: close\r\n\r\n";
                out.write(preflight.getBytes(StandardCharsets.US_ASCII));
                out.flush();
                return;
            }

            String target = resolveProxyTargetFromPath(reqPath);
            if (target == null || target.isEmpty()) {
                if (reqPath != null && (reqPath.startsWith("/proxy") || reqPath.startsWith("/claquet-stream."))) {
                    OutputStream out = client.getOutputStream();
                    String forbidden = "HTTP/1.1 403 Forbidden\r\n"
                        + "Content-Length: 0\r\n"
                        + "Connection: close\r\n\r\n";
                    out.write(forbidden.getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                }
                return;
            }

            UpstreamResult result = openUpstreamFollowingRedirects(
                target,
                "HEAD".equals(method) ? "HEAD" : "GET",
                rangeHeader,
                this.proxiedHeaders,
                6
            );
            if (result == null || result.connection == null) return;
            upstream = result.connection;
            String finalUrl = result.finalUrl;

            int status = upstream.getResponseCode();
            String statusText = status == 206 ? "Partial Content" : (status == 200 ? "OK" : "Error");
            String contentType = upstream.getContentType();
            if (contentType == null || contentType.trim().isEmpty()) {
                contentType = inferMimeType(finalUrl);
                if (contentType == null || contentType.isEmpty()) {
                    contentType = this.proxiedMimeType;
                }
            }
            long contentLength = upstream.getContentLengthLong();
            String contentRange = sanitizeHeaderValue(upstream.getHeaderField("Content-Range"));
            String upstreamAcceptRanges = sanitizeHeaderValue(upstream.getHeaderField("Accept-Ranges"));
            boolean supportsByteRanges = status == 206 || "bytes".equalsIgnoreCase(upstreamAcceptRanges);
            contentType = sanitizeHeaderValue(contentType);
            boolean isHlsPlaylist = (contentType != null && contentType.toLowerCase(Locale.ROOT).contains("mpegurl"))
                || finalUrl.toLowerCase(Locale.ROOT).contains(".m3u8");

            OutputStream out = client.getOutputStream();

            if (isHlsPlaylist && !"HEAD".equals(method) && status >= 200 && status < 300) {
                String playlistRaw = readStream(upstream.getInputStream(), MAX_PLAYLIST_BYTES);
                String proxyBase = buildProxyBaseUrl();
                String rewritten = rewriteHlsPlaylist(playlistRaw, finalUrl, proxyBase, this.allowedProxyUrls);
                byte[] bodyBytes = rewritten.getBytes(StandardCharsets.UTF_8);

                StringBuilder respHeaders = new StringBuilder();
                respHeaders.append("HTTP/1.1 200 OK\r\n");
                respHeaders.append("Content-Type: application/vnd.apple.mpegurl; charset=utf-8\r\n");
                respHeaders.append("Access-Control-Allow-Origin: *\r\n");
                if (supportsByteRanges) {
                    respHeaders.append("Accept-Ranges: bytes\r\n");
                }
                respHeaders.append("transferMode.dlna.org: Streaming\r\n");
                respHeaders.append("contentFeatures.dlna.org: DLNA.ORG_OP=10;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000\r\n");
                respHeaders.append("Content-Length: ").append(bodyBytes.length).append("\r\n");
                respHeaders.append("Connection: close\r\n\r\n");
                out.write(respHeaders.toString().getBytes(StandardCharsets.US_ASCII));
                out.write(bodyBytes);
                out.flush();
                return;
            }

            StringBuilder respHeaders = new StringBuilder();
            respHeaders.append("HTTP/1.1 ").append(status).append(" ").append(statusText).append("\r\n");
            respHeaders.append("Content-Type: ").append(contentType).append("\r\n");
            respHeaders.append("Access-Control-Allow-Origin: *\r\n");
            if (supportsByteRanges) {
                respHeaders.append("Accept-Ranges: bytes\r\n");
            }
            respHeaders.append("transferMode.dlna.org: Streaming\r\n");
            String dlnaOp = isHlsPlaylist
                ? "DLNA.ORG_OP=10;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"
                : "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
            respHeaders.append("contentFeatures.dlna.org: ").append(dlnaOp).append("\r\n");
            if (contentLength >= 0 && status >= 200 && status < 300) {
                respHeaders.append("Content-Length: ").append(contentLength).append("\r\n");
            }
            if (contentRange != null && !contentRange.isEmpty()) {
                respHeaders.append("Content-Range: ").append(contentRange).append("\r\n");
            }
            respHeaders.append("Connection: close\r\n\r\n");
            out.write(respHeaders.toString().getBytes(StandardCharsets.US_ASCII));
            out.flush();

            if (!"HEAD".equals(method) && status >= 200 && status < 300) {
                try (InputStream in = upstream.getInputStream()) {
                    byte[] buffer = new byte[32768];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    out.flush();
                }
            }
        } catch (Exception ignored) {
            // Client disconnected or upstream closed
        } finally {
            if (upstream != null) upstream.disconnect();
            try {
                client.close();
            } catch (Exception ignored) {}
        }
    }

    private String resolveProxyTargetFromPath(String reqPath) {
        if (reqPath == null) return null;
        String expectedToken = this.proxySessionToken;
        if (expectedToken == null || expectedToken.isEmpty()) return null;

        if (reqPath.startsWith("/proxy?")) {
            String query = reqPath.substring(7);
            String token = null;
            String rawTarget = null;
            for (String param : query.split("&")) {
                if (param.startsWith("t=")) {
                    try {
                        token = URLDecoder.decode(param.substring(2), "UTF-8");
                    } catch (Exception ignored) {}
                } else if (param.startsWith("u=")) {
                    try {
                        rawTarget = URLDecoder.decode(param.substring(2), "UTF-8");
                    } catch (Exception ignored) {}
                }
            }
            if (
                token == null ||
                !MessageDigest.isEqual(
                    token.getBytes(StandardCharsets.UTF_8),
                    expectedToken.getBytes(StandardCharsets.UTF_8)
                )
            ) {
                return null;
            }
            if (rawTarget != null && this.allowedProxyUrls.contains(rawTarget) && resolveAllowedPublicAddress(rawTarget) != null) {
                return rawTarget;
            }
            return null;
        }

        if (reqPath.startsWith("/claquet-stream.")) {
            int qIdx = reqPath.indexOf('?');
            if (qIdx < 0) return null;
            String query = reqPath.substring(qIdx + 1);
            String token = null;
            for (String param : query.split("&")) {
                if (param.startsWith("t=")) {
                    try {
                        token = URLDecoder.decode(param.substring(2), "UTF-8");
                    } catch (Exception ignored) {}
                }
            }
            if (
                token == null ||
                !MessageDigest.isEqual(
                    token.getBytes(StandardCharsets.UTF_8),
                    expectedToken.getBytes(StandardCharsets.UTF_8)
                )
            ) {
                return null;
            }
            return resolveAllowedPublicAddress(this.proxiedTargetUrl) != null ? this.proxiedTargetUrl : null;
        }

        return null;
    }

    private static boolean isDisallowedPublicIp(InetAddress addr) {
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
            // CGNAT 100.64.0.0/10
            if (b0 == 100 && b1 >= 64 && b1 <= 127) return true;
        } else if (bytes.length == 16) {
            int b0 = bytes[0] & 0xFF;
            int b1 = bytes[1] & 0xFF;
            // IPv6 ULA fc00::/7 or link-local fe80::/10
            if ((b0 & 0xFE) == 0xFC) return true;
            if (b0 == 0xFE && (b1 & 0xC0) == 0x80) return true;
        }
        return false;
    }

    private static InetAddress resolveAllowedPublicAddress(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return null;
        String lower = rawUrl.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            return null;
        }
        try {
            URI uri = URI.create(rawUrl);
            String host = uri.getHost();
            if (host == null || host.trim().isEmpty()) return null;
            String cleanHost = host.startsWith("[") && host.endsWith("]")
                ? host.substring(1, host.length() - 1)
                : host;
            InetAddress[] addrs = InetAddress.getAllByName(cleanHost);
            if (addrs == null || addrs.length == 0) return null;
            InetAddress selected = null;
            for (InetAddress addr : addrs) {
                if (isDisallowedPublicIp(addr)) {
                    return null;
                }
                if (selected == null || (!(selected instanceof Inet4Address) && addr instanceof Inet4Address)) {
                    selected = addr;
                }
            }
            return selected;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static boolean isAllowedPrivateLanDeviceUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        String lower = rawUrl.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            return false;
        }
        try {
            URI uri = URI.create(rawUrl);
            String host = uri.getHost();
            if (host == null || host.trim().isEmpty()) return false;
            String cleanHost = host.startsWith("[") && host.endsWith("]")
                ? host.substring(1, host.length() - 1)
                : host;
            InetAddress[] addrs = InetAddress.getAllByName(cleanHost);
            if (addrs == null || addrs.length == 0) return false;
            for (InetAddress addr : addrs) {
                if (!(addr instanceof Inet4Address) || !addr.isSiteLocalAddress()) {
                    return false;
                }
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String extractOriginKey(URI uri) {
        if (uri == null || uri.getScheme() == null || uri.getHost() == null) return "";
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        int port = uri.getPort();
        if (port == -1) {
            port = "https".equals(scheme) ? 443 : 80;
        }
        return scheme + "://" + host + ":" + port;
    }

    private static HttpURLConnection openPinnedConnection(
        URI originalUri,
        InetAddress pinnedAddr,
        int connectTimeoutMs,
        int readTimeoutMs
    ) throws Exception {
        String scheme = originalUri.getScheme().toLowerCase(Locale.ROOT);
        String originalHost = originalUri.getHost();
        int port = originalUri.getPort();
        int effectivePort = port > 0 ? port : ("https".equals(scheme) ? 443 : 80);

        if ("https".equals(scheme)) {
            HttpsURLConnection conn = (HttpsURLConnection) originalUri.toURL().openConnection();
            final SSLSocketFactory delegate = HttpsURLConnection.getDefaultSSLSocketFactory();
            final String tlsHost = originalHost.startsWith("[") && originalHost.endsWith("]")
                ? originalHost.substring(1, originalHost.length() - 1)
                : originalHost;
            conn.setSSLSocketFactory(new SSLSocketFactory() {
                private Socket connectPinned(int targetPort) throws IOException {
                    Socket raw = new Socket();
                    raw.connect(new InetSocketAddress(pinnedAddr, targetPort), connectTimeoutMs);
                    raw.setSoTimeout(readTimeoutMs);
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
                    if (remote == null || !remote.equals(pinnedAddr) || isDisallowedPublicIp(remote)) {
                        throw new IOException("Conexão socket não corresponde ao IP fixado ou é proibida.");
                    }
                    return delegate.createSocket(s, tlsHost, p, autoClose);
                }

                @Override
                public Socket createSocket() throws IOException {
                    return connectPinned(effectivePort);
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
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            return conn;
        }

        String literalIp = pinnedAddr instanceof Inet6Address
            ? ("[" + pinnedAddr.getHostAddress() + "]")
            : pinnedAddr.getHostAddress();
        String rawPath = originalUri.getRawPath();
        if (rawPath == null || rawPath.isEmpty()) rawPath = "/";
        String rawQuery = originalUri.getRawQuery();
        String pinnedUrlStr = "http://" + literalIp + (port > 0 ? ":" + port : "") + rawPath
            + (rawQuery != null && !rawQuery.isEmpty() ? "?" + rawQuery : "");
        HttpURLConnection conn = (HttpURLConnection) new URL(pinnedUrlStr).openConnection();
        String hostHeader = port > 0 ? (originalHost + ":" + port) : originalHost;
        conn.setRequestProperty("Host", hostHeader);
        conn.setConnectTimeout(connectTimeoutMs);
        conn.setReadTimeout(readTimeoutMs);
        return conn;
    }

    private String buildProxyBaseUrl() {
        String ip = this.proxiedLanIp != null ? this.proxiedLanIp : getLocalWifiIpv4(null);
        int port = (localProxyServer != null && !localProxyServer.isClosed()) ? localProxyServer.getLocalPort() : 0;
        String token = this.proxySessionToken;
        if (ip == null || port <= 0 || token == null || token.isEmpty()) return null;
        return "http://" + ip + ":" + port + "/proxy?t=" + token + "&u=";
    }

    private static String rewriteHlsPlaylist(
        String playlist,
        String baseUrl,
        String proxyPrefix,
        Set<String> allowedUrls
    ) {
        if (playlist == null || proxyPrefix == null) return playlist != null ? playlist : "";
        URI baseUri;
        try {
            baseUri = URI.create(baseUrl);
        } catch (Exception e) {
            return playlist;
        }
        StringBuilder out = new StringBuilder();
        String[] lines = playlist.split("\r?\n");
        Pattern uriAttrPattern = Pattern.compile("URI=\"([^\"]+)\"");
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) {
                out.append("\n");
                continue;
            }
            if (trimmed.startsWith("#")) {
                Matcher m = uriAttrPattern.matcher(line);
                if (m.find()) {
                    StringBuffer sb = new StringBuffer();
                    m.reset();
                    while (m.find()) {
                        String rawAttr = m.group(1);
                        String proxied = toProxiedUrl(baseUri, rawAttr, proxyPrefix, allowedUrls);
                        m.appendReplacement(sb, Matcher.quoteReplacement("URI=\"" + proxied + "\""));
                    }
                    m.appendTail(sb);
                    out.append(sb.toString()).append("\n");
                } else {
                    out.append(line).append("\n");
                }
            } else {
                out.append(toProxiedUrl(baseUri, trimmed, proxyPrefix, allowedUrls)).append("\n");
            }
        }
        return out.toString();
    }

    private static String toProxiedUrl(
        URI baseUri,
        String rawRef,
        String proxyPrefix,
        Set<String> allowedUrls
    ) {
        try {
            String abs = baseUri.resolve(rawRef).toString();
            if (allowedUrls != null && allowedUrls.size() < MAX_ALLOWED_PROXY_URLS) {
                allowedUrls.add(abs);
            }
            return proxyPrefix + URLEncoder.encode(abs, "UTF-8");
        } catch (Exception ignored) {
            return rawRef;
        }
    }

    private static String getLocalWifiIpv4() {
        return getLocalWifiIpv4(null);
    }

    private static String getLocalWifiIpv4(String targetHost) {
        try {
            InetAddress targetAddr = null;
            if (targetHost != null && !targetHost.trim().isEmpty()) {
                try {
                    targetAddr = InetAddress.getByName(targetHost.trim());
                } catch (Exception ignored) {}
            }

            String sameSubnetMatch = null;
            String wlanOrEthMatch = null;
            String fallbackSiteLocal = null;

            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback() || iface.isVirtual()) continue;
                String name = iface.getName() != null ? iface.getName().toLowerCase(Locale.ROOT) : "";
                if (name.startsWith("tun") || name.startsWith("tap") || name.startsWith("ppp")
                    || name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("v4-")
                    || name.startsWith("p2p") || name.startsWith("dummy")) {
                    continue;
                }
                boolean isLanIface = name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("ap");

                List<InterfaceAddress> ifaceAddrs = iface.getInterfaceAddresses();
                for (InterfaceAddress ia : ifaceAddrs) {
                    InetAddress addr = ia.getAddress();
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress() || !addr.isSiteLocalAddress()) {
                        continue;
                    }
                    String ip = addr.getHostAddress();
                    if (targetAddr instanceof Inet4Address) {
                        int prefix = ia.getNetworkPrefixLength();
                        if (prefix <= 0 || prefix > 32) prefix = 24;
                        if (isSameSubnet((Inet4Address) addr, (Inet4Address) targetAddr, prefix)) {
                            if (isLanIface) return ip;
                            if (sameSubnetMatch == null) sameSubnetMatch = ip;
                        }
                    }
                    if (isLanIface && wlanOrEthMatch == null) {
                        wlanOrEthMatch = ip;
                    }
                    if (fallbackSiteLocal == null) {
                        fallbackSiteLocal = ip;
                    }
                }
            }

            if (sameSubnetMatch != null) return sameSubnetMatch;
            if (wlanOrEthMatch != null) return wlanOrEthMatch;
            return fallbackSiteLocal;
        } catch (Exception ignored) {}
        return null;
    }

    private static boolean isSameSubnet(Inet4Address a, Inet4Address b, int prefixLength) {
        byte[] ba = a.getAddress();
        byte[] bb = b.getAddress();
        int ia = ((ba[0] & 0xFF) << 24) | ((ba[1] & 0xFF) << 16) | ((ba[2] & 0xFF) << 8) | (ba[3] & 0xFF);
        int ib = ((bb[0] & 0xFF) << 24) | ((bb[1] & 0xFF) << 16) | ((bb[2] & 0xFF) << 8) | (bb[3] & 0xFF);
        int mask = prefixLength == 0 ? 0 : (0xFFFFFFFF << (32 - prefixLength));
        return (ia & mask) == (ib & mask);
    }

    @PluginMethod
    public void seek(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        final int positionSeconds = Math.max(0, call.getInt("positionSeconds", 0));
        if (controlUrl == null || controlUrl.isEmpty()) {
            call.reject("controlUrl obrigatório.");
            return;
        }
        CONTROL_EXECUTOR.execute(() -> {
            String target = formatHms(positionSeconds);
            try {
                String relBody =
                    "<InstanceID>0</InstanceID>" +
                    "<Unit>REL_TIME</Unit>" +
                    "<Target>" + target + "</Target>";
                sendSoapAction(controlUrl, "Seek", relBody);
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception relErr) {
                try {
                    String absBody =
                        "<InstanceID>0</InstanceID>" +
                        "<Unit>ABS_TIME</Unit>" +
                        "<Target>" + target + "</Target>";
                    sendSoapAction(controlUrl, "Seek", absBody);
                    JSObject res = new JSObject();
                    res.put("ok", true);
                    call.resolve(res);
                } catch (Exception absErr) {
                    call.reject("Falha ao avançar/retroceder na TV: " + relErr.getMessage(), relErr);
                }
            }
        });
    }

    @PluginMethod
    public void getPositionInfo(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        if (controlUrl == null || controlUrl.isEmpty()) {
            call.reject("controlUrl obrigatório.");
            return;
        }
        CONTROL_EXECUTOR.execute(() -> {
            String transportXml = null;
            String positionXml = null;
            Exception lastError = null;

            try {
                transportXml = sendSoapAction(controlUrl, "GetTransportInfo", "<InstanceID>0</InstanceID>");
            } catch (Exception e) {
                lastError = e;
            }

            try {
                positionXml = sendSoapAction(controlUrl, "GetPositionInfo", "<InstanceID>0</InstanceID>");
            } catch (Exception e) {
                lastError = e;
            }

            if (transportXml == null && positionXml == null) {
                call.reject(
                    "Falha ao consultar status da TV: " + (lastError != null ? lastError.getMessage() : "sem resposta"),
                    lastError
                );
                return;
            }

            String transportState = transportXml != null ? extractTag(transportXml, "CurrentTransportState") : null;
            if (transportState == null || transportState.isEmpty()) {
                transportState = "STOPPED";
            }
            String playbackState = mapTransportToPlaybackState(transportState);

            int positionSeconds = 0;
            int durationSeconds = 0;
            String trackUri = null;
            if (positionXml != null) {
                String relTime = extractTag(positionXml, "RelTime");
                positionSeconds = parseHms(relTime);
                if (positionSeconds == 0 && (relTime == null || relTime.isEmpty() || relTime.equalsIgnoreCase("NOT_IMPLEMENTED"))) {
                    positionSeconds = parseHms(extractTag(positionXml, "AbsTime"));
                }
                durationSeconds = parseHms(extractTag(positionXml, "TrackDuration"));
                trackUri = extractTag(positionXml, "TrackURI");
            }

            JSObject res = new JSObject();
            res.put("transportState", transportState);
            res.put("playbackState", playbackState);
            res.put("positionSeconds", positionSeconds);
            res.put("durationSeconds", durationSeconds);
            res.put("trackUri", trackUri);
            call.resolve(res);
        });
    }

    private Set<String> sendSsdpDiscovery(int timeoutMs) throws Exception {
        Set<String> locations = new LinkedHashSet<>();
        MulticastSocket socket = null;
        try {
            socket = new MulticastSocket();
            socket.setReuseAddress(true);
            socket.setBroadcast(true);
            socket.setSoTimeout(400);
            try {
                NetworkInterface wifiIf = findActiveWifiInterface();
                if (wifiIf != null) {
                    socket.setNetworkInterface(wifiIf);
                }
            } catch (Exception ignored) {}
            InetAddress group = InetAddress.getByName(SSDP_ADDRESS);

            for (String st : SEARCH_TARGETS) {
                String msg =
                    "M-SEARCH * HTTP/1.1\r\n" +
                    "HOST: 239.255.255.250:1900\r\n" +
                    "MAN: \"ssdp:discover\"\r\n" +
                    "MX: 2\r\n" +
                    "ST: " + st + "\r\n\r\n";
                byte[] bytes = msg.getBytes(StandardCharsets.UTF_8);
                DatagramPacket packet = new DatagramPacket(bytes, bytes.length, group, SSDP_PORT);
                socket.send(packet);
            }

            long deadline = System.currentTimeMillis() + timeoutMs;
            byte[] buf = new byte[4096];
            while (System.currentTimeMillis() < deadline) {
                try {
                    DatagramPacket response = new DatagramPacket(buf, buf.length);
                    socket.receive(response);
                    String text = new String(response.getData(), 0, response.getLength(), StandardCharsets.UTF_8);
                    String location = extractHeader(text, "LOCATION");
                    if (location != null && (location.startsWith("http://") || location.startsWith("https://"))) {
                        locations.add(location.trim());
                    }
                } catch (SocketTimeoutException ignored) {
                    // Continue until deadline
                }
            }
        } finally {
            if (socket != null) {
                socket.close();
            }
        }
        return locations;
    }

    private NetworkInterface findActiveWifiInterface() {
        try {
            java.util.Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface ni = interfaces.nextElement();
                if (!ni.isUp() || ni.isLoopback() || !ni.supportsMulticast()) continue;
                String name = ni.getName().toLowerCase(Locale.ROOT);
                if (name.contains("p2p") || name.contains("tun") || name.contains("rmnet") || name.contains("dummy")) continue;
                if (!name.contains("wlan") && !name.contains("eth") && !name.contains("wifi")) continue;
                java.util.Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs != null && addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && addr.isSiteLocalAddress()) {
                        return ni;
                    }
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private JSObject fetchDeviceDescription(String locationUrl) {
        if (!isAllowedPrivateLanDeviceUrl(locationUrl)) {
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(locationUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(2500);
            conn.setReadTimeout(2500);
            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                return null;
            }
            String xml = readStream(conn.getInputStream());
            if (!xml.contains("AVTransport")) {
                return null;
            }

            String controlPath = extractAvTransportControlUrl(xml);
            if (controlPath == null || controlPath.isEmpty()) {
                return null;
            }
            String resolvedControlUrl = URI.create(locationUrl).resolve(controlPath.trim()).toString();
            if (!isAllowedPrivateLanDeviceUrl(resolvedControlUrl)) {
                return null;
            }
            String friendlyName = extractTag(xml, "friendlyName");
            String manufacturer = extractTag(xml, "manufacturer");
            String modelName = extractTag(xml, "modelName");
            String udn = extractTag(xml, "UDN");

            String host = url.getHost();
            String id = (udn != null && !udn.isEmpty()) ? udn : ("dlna:" + host + ":" + url.getPort());

            JSObject dev = new JSObject();
            dev.put("id", id);
            dev.put("friendlyName", (friendlyName != null && !friendlyName.isEmpty()) ? friendlyName : ("Smart TV (" + host + ")"));
            dev.put("manufacturer", manufacturer);
            dev.put("modelName", modelName);
            dev.put("host", host);
            dev.put("controlUrl", resolvedControlUrl);
            dev.put("supportsHls", true);
            dev.put("supportsMp4", true);
            dev.put("supportsMkv", true);
            return dev;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private String sendSoapAction(String controlUrl, String action, String innerBody) throws Exception {
        if (!isAllowedPrivateLanDeviceUrl(controlUrl)) {
            throw new SecurityException("Endereço de controle DLNA fora da rede local privada.");
        }
        String envelope =
            "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
            "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" " +
            "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">" +
            "<s:Body>" +
            "<u:" + action + " xmlns:u=\"" + AV_TRANSPORT_SERVICE + "\">" +
            innerBody +
            "</u:" + action + ">" +
            "</s:Body>" +
            "</s:Envelope>";

        HttpURLConnection conn = null;
        try {
            URL url = new URL(controlUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setInstanceFollowRedirects(false);
            conn.setDoOutput(true);
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
            conn.setRequestProperty("SOAPAction", "\"" + AV_TRANSPORT_SERVICE + "#" + action + "\"");

            byte[] payload = envelope.getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
            }

            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            String body = stream != null ? readStream(stream) : "";
            if (code < 200 || code >= 300) {
                String upnpCode = extractTag(body, "errorCode");
                String upnpDesc = extractTag(body, "errorDescription");
                int parsedUpnp = 0;
                if (upnpCode != null && !upnpCode.isEmpty()) {
                    try {
                        parsedUpnp = Integer.parseInt(upnpCode.trim());
                    } catch (Exception ignored) {}
                }
                String detail = (upnpCode != null && !upnpCode.isEmpty())
                    ? (" (UPnP " + upnpCode + (upnpDesc != null && !upnpDesc.isEmpty() ? ": " + upnpDesc : "") + ")")
                    : "";
                throw new UpnpException(parsedUpnp, "TV retornou HTTP " + code + " em " + action + detail);
            }
            return body;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static class UpnpException extends RuntimeException {
        final int upnpCode;
        UpnpException(int upnpCode, String message) {
            super(message);
            this.upnpCode = upnpCode;
        }
    }

    private static String normalizeUpnpError(Exception e) {
        if (e == null) return "Erro desconhecido ao transmitir para a Smart TV.";
        int code = (e instanceof UpnpException)
            ? ((UpnpException) e).upnpCode
            : extractUpnpCodeFromMessage(e.getMessage());
        if (code == 716) {
            return "A TV não conseguiu acessar o link do vídeo na rede local (UPnP 716).";
        }
        if (code == 501) {
            return "A TV recusou o comando de reprodução neste formato (UPnP 501).";
        }
        if (code == 714) {
            return "Formato de vídeo incompatível com a TV (UPnP 714).";
        }
        String msg = e.getMessage();
        return (msg != null && !msg.trim().isEmpty()) ? msg : "Falha ao transmitir para a Smart TV.";
    }

    private static int extractUpnpCodeFromMessage(String msg) {
        if (msg == null) return 0;
        if (msg.contains("716")) return 716;
        if (msg.contains("501")) return 501;
        if (msg.contains("714")) return 714;
        return 0;
    }

    private static Map<String, String> extractHeadersMap(JSObject headersObj) {
        if (headersObj == null) return Collections.emptyMap();
        Map<String, String> map = new HashMap<>();
        Iterator<String> keys = headersObj.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            String val = headersObj.optString(key, null);
            if (key != null && val != null && !val.trim().isEmpty()) {
                map.put(key.trim(), val.trim());
            }
        }
        return map;
    }

    private static class UpstreamResult {
        final HttpURLConnection connection;
        final String finalUrl;
        UpstreamResult(HttpURLConnection connection, String finalUrl) {
            this.connection = connection;
            this.finalUrl = finalUrl;
        }
    }

    private static UpstreamResult openUpstreamFollowingRedirects(
        String rawUrl,
        String method,
        String rangeHeader,
        Map<String, String> customHeaders,
        int maxHops
    ) throws Exception {
        String current = rawUrl;
        String currentReferer = null;
        String initialOrigin = null;
        for (int hop = 0; hop <= maxHops; hop++) {
            InetAddress pinnedAddr = resolveAllowedPublicAddress(current);
            if (pinnedAddr == null) {
                return null;
            }
            URI currentUri = URI.create(current);
            String currentOrigin = extractOriginKey(currentUri);
            if (initialOrigin == null) {
                initialOrigin = currentOrigin;
            }
            boolean sameOrigin = initialOrigin.equals(currentOrigin);
            HttpURLConnection conn = openPinnedConnection(currentUri, pinnedAddr, 10000, 20000);
            conn.setRequestMethod(method);
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);

            String ua = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36";
            if (customHeaders != null) {
                for (Map.Entry<String, String> entry : customHeaders.entrySet()) {
                    String headerName = entry.getKey();
                    if ("user-agent".equalsIgnoreCase(headerName)) {
                        ua = entry.getValue();
                    } else if ("referer".equalsIgnoreCase(headerName)) {
                        currentReferer = entry.getValue();
                    } else if (
                        !sameOrigin &&
                        ("authorization".equalsIgnoreCase(headerName) ||
                            "cookie".equalsIgnoreCase(headerName) ||
                            "proxy-authorization".equalsIgnoreCase(headerName))
                    ) {
                        continue;
                    } else {
                        conn.setRequestProperty(headerName, entry.getValue());
                    }
                }
            }
            conn.setRequestProperty("User-Agent", ua);
            if (currentReferer != null && !currentReferer.isEmpty()) {
                conn.setRequestProperty("Referer", currentReferer);
            }
            if (rangeHeader != null && !rangeHeader.isEmpty()) {
                conn.setRequestProperty("Range", rangeHeader);
            }

            int status = conn.getResponseCode();
            if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.trim().isEmpty() || hop == maxHops) {
                    return null;
                }
                if (currentReferer == null) {
                    currentReferer = current;
                }
                current = URI.create(current).resolve(loc.trim()).toString();
                continue;
            }
            return new UpstreamResult(conn, current);
        }
        return null;
    }

    private static class ResolvedStream {
        final String url;
        final String mimeType;
        final long contentLength;
        final boolean acceptsRange;
        ResolvedStream(String url, String mimeType, long contentLength, boolean acceptsRange) {
            this.url = url;
            this.mimeType = mimeType;
            this.contentLength = contentLength;
            this.acceptsRange = acceptsRange;
        }
    }

    private static ResolvedStream resolveRedirectAndMime(
        String rawUrl,
        String fallbackMime,
        Map<String, String> headers
    ) {
        String current = rawUrl;
        String mime = (fallbackMime != null && !fallbackMime.isEmpty()) ? fallbackMime : inferMimeType(rawUrl);
        long contentLength = -1;
        boolean acceptsRange = false;
        String currentReferer = null;
        String initialOrigin = null;
        for (int i = 0; i < 6; i++) {
            InetAddress pinnedAddr = resolveAllowedPublicAddress(current);
            if (pinnedAddr == null) break;
            HttpURLConnection conn = null;
            try {
                URI currentUri = URI.create(current);
                String currentOrigin = extractOriginKey(currentUri);
                if (initialOrigin == null) {
                    initialOrigin = currentOrigin;
                }
                boolean sameOrigin = initialOrigin.equals(currentOrigin);
                conn = openPinnedConnection(currentUri, pinnedAddr, 2500, 2500);
                conn.setRequestMethod("HEAD");
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                String ua = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36";
                if (headers != null) {
                    for (Map.Entry<String, String> entry : headers.entrySet()) {
                        String headerName = entry.getKey();
                        if ("user-agent".equalsIgnoreCase(headerName)) {
                            ua = entry.getValue();
                        } else if ("referer".equalsIgnoreCase(headerName)) {
                            currentReferer = entry.getValue();
                        } else if (
                            !sameOrigin &&
                            ("authorization".equalsIgnoreCase(headerName) ||
                                "cookie".equalsIgnoreCase(headerName) ||
                                "proxy-authorization".equalsIgnoreCase(headerName))
                        ) {
                            continue;
                        } else {
                            conn.setRequestProperty(headerName, entry.getValue());
                        }
                    }
                }
                conn.setRequestProperty("User-Agent", ua);
                if (currentReferer != null && !currentReferer.isEmpty()) {
                    conn.setRequestProperty("Referer", currentReferer);
                }

                int status = conn.getResponseCode();
                if (status >= 300 && status < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.trim().isEmpty()) break;
                    if (currentReferer == null) currentReferer = current;
                    String nextUrl = URI.create(current).resolve(loc.trim()).toString();
                    if (resolveAllowedPublicAddress(nextUrl) == null) break;
                    current = nextUrl;
                    continue;
                }
                String ct = conn.getContentType();
                if (ct != null && !ct.trim().isEmpty()) {
                    String cleanCt = ct.split(";")[0].trim().toLowerCase(Locale.ROOT);
                    if (cleanCt.startsWith("video/") || cleanCt.contains("mpegurl") || cleanCt.contains("dash+xml")) {
                        mime = cleanCt;
                    }
                }
                long len = conn.getContentLengthLong();
                if (len > 0) {
                    contentLength = len;
                }
                String ar = conn.getHeaderField("Accept-Ranges");
                if (ar != null && ar.toLowerCase(Locale.ROOT).contains("bytes")) {
                    acceptsRange = true;
                }
                break;
            } catch (Exception ignored) {
                break;
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }
        return new ResolvedStream(current, mime, contentLength, acceptsRange);
    }

    private static String buildDidlLiteMetadata(
        String title,
        String streamUrl,
        String mimeType,
        int durationSeconds,
        long contentLength,
        DlnaProfileMode mode
    ) {
        return buildDidlLiteMetadata(title, streamUrl, mimeType, durationSeconds, contentLength, mode, null);
    }

    private static String buildDidlLiteMetadata(
        String title,
        String streamUrl,
        String mimeType,
        int durationSeconds,
        long contentLength,
        DlnaProfileMode mode,
        String subtitleUrl
    ) {
        String safeTitle = escapeXml(title != null ? title : "Claquet TV+");
        String safeUrl = escapeXml(streamUrl);
        String resolvedMime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "*";
        String safeMime = escapeXml(resolvedMime);
        boolean isHls = resolvedMime.toLowerCase(Locale.ROOT).contains("mpegurl");
        String opFlag = isHls ? "DLNA.ORG_OP=10" : "DLNA.ORG_OP=01";

        String extraInfo;
        if (mode == DlnaProfileMode.FULL) {
            extraInfo = opFlag + ";DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
        } else if (mode == DlnaProfileMode.OP_CI_ONLY) {
            extraInfo = opFlag + ";DLNA.ORG_CI=0";
        } else {
            extraInfo = "*";
        }

        StringBuilder resAttrs = new StringBuilder();
        resAttrs.append("protocolInfo=\"http-get:*:").append(safeMime).append(":").append(extraInfo).append("\"");
        if (durationSeconds > 0 && mode != DlnaProfileMode.WILDCARD) {
            resAttrs.append(" duration=\"").append(formatHms(durationSeconds)).append("\"");
        }
        if (contentLength > 0 && mode != DlnaProfileMode.WILDCARD) {
            resAttrs.append(" size=\"").append(contentLength).append("\"");
        }

        StringBuilder sb = new StringBuilder();
        sb.append("<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" ")
          .append("xmlns:dc=\"http://purl.org/dc/elements/1.1/\" ")
          .append("xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\" ")
          .append("xmlns:sec=\"http://www.sec.co.kr/\">")
          .append("<item id=\"0\" parentID=\"-1\" restricted=\"1\">")
          .append("<dc:title>").append(safeTitle).append("</dc:title>")
          .append("<upnp:class>object.item.videoItem</upnp:class>")
          .append("<res ").append(resAttrs).append(">")
          .append(safeUrl)
          .append("</res>");
        if (subtitleUrl != null && !subtitleUrl.trim().isEmpty() && mode != DlnaProfileMode.WILDCARD) {
            String safeSub = escapeXml(subtitleUrl.trim());
            boolean isVtt = safeSub.toLowerCase(Locale.ROOT).contains(".vtt");
            String subType = isVtt ? "vtt" : "srt";
            String subMime = isVtt ? "text/vtt" : "application/x-subrip";
            sb.append("<res protocolInfo=\"http-get:*:").append(subMime).append(":*\">")
              .append(safeSub)
              .append("</res>");
            sb.append("<sec:CaptionInfoEx sec:type=\"").append(subType).append("\">")
              .append(safeSub)
              .append("</sec:CaptionInfoEx>");
        }
        sb.append("</item></DIDL-Lite>");
        return sb.toString();
    }

    private static String inferMimeType(String url) {
        if (url == null) return "video/mp4";
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.contains(".m3u8")) return "application/vnd.apple.mpegurl";
        if (lower.contains(".mpd")) return "application/dash+xml";
        if (lower.contains(".mkv")) return "video/x-matroska";
        if (lower.contains(".webm")) return "video/webm";
        if (lower.contains(".ts")) return "video/mp2t";
        return "video/mp4";
    }

    private static String extractHeader(String raw, String headerName) {
        String[] lines = raw.split("\r?\n");
        String prefix = headerName.toLowerCase(Locale.ROOT) + ":";
        for (String line : lines) {
            if (line.toLowerCase(Locale.ROOT).startsWith(prefix)) {
                return line.substring(prefix.length()).trim();
            }
        }
        return null;
    }

    private static String extractAvTransportControlUrl(String xml) {
        Pattern servicePattern = Pattern.compile("<service[^>]*>([\\s\\S]*?)</service>", Pattern.CASE_INSENSITIVE);
        Matcher m = servicePattern.matcher(xml);
        while (m.find()) {
            String block = m.group(1);
            if (block != null && block.contains("AVTransport")) {
                String ctrl = extractTag(block, "controlURL");
                if (ctrl != null && !ctrl.isEmpty()) {
                    return ctrl;
                }
            }
        }
        return null;
    }

    private static String extractTag(String xml, String tag) {
        if (xml == null) return null;
        Pattern p = Pattern.compile("<(?:[a-zA-Z0-9_-]+:)?" + Pattern.quote(tag) + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?" + Pattern.quote(tag) + ">", Pattern.CASE_INSENSITIVE);
        Matcher m = p.matcher(xml);
        if (m.find() && m.group(1) != null) {
            return m.group(1).trim();
        }
        return null;
    }

    private static String mapTransportToPlaybackState(String transportState) {
        String upper = transportState.toUpperCase(Locale.ROOT);
        if (upper.contains("PLAYING")) return "PLAYING";
        if (upper.contains("PAUSED")) return "PAUSED";
        if (upper.contains("TRANSITIONING")) return "BUFFERING";
        if (upper.contains("STOPPED") || upper.contains("NO_MEDIA_PRESENT")) return "STOPPED";
        return "IDLE";
    }

    private static String formatHms(int totalSeconds) {
        int h = totalSeconds / 3600;
        int m = (totalSeconds % 3600) / 60;
        int s = totalSeconds % 60;
        return String.format(Locale.ROOT, "%02d:%02d:%02d", h, m, s);
    }

    private static int parseHms(String value) {
        if (value == null || value.isEmpty() || value.equalsIgnoreCase("NOT_IMPLEMENTED")) return 0;
        String[] parts = value.trim().split(":");
        if (parts.length != 3) return 0;
        try {
            int h = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]);
            int s = (int) Math.floor(Double.parseDouble(parts[2]));
            return Math.max(0, h * 3600 + m * 60 + s);
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static String escapeXml(String value) {
        if (value == null) return "";
        return value
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;");
    }

    private static String readStream(InputStream is) throws Exception {
        return readStream(is, MAX_PLAYLIST_BYTES);
    }

    private static String readStream(InputStream is, int maxBytes) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        try {
            int read;
            while ((read = is.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IllegalStateException("Stream excede o limite de " + maxBytes + " bytes.");
                }
                baos.write(buffer, 0, read);
            }
        } finally {
            try {
                is.close();
            } catch (Exception ignored) {}
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }
}
