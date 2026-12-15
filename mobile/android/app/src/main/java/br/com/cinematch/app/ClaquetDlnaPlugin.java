package br.com.cinematch.app;

import android.content.Context;
import android.content.pm.ActivityInfo;
import android.net.wifi.WifiManager;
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
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "ClaquetDlna")
public class ClaquetDlnaPlugin extends Plugin {

    private static final String SSDP_ADDRESS = "239.255.255.250";
    private static final int SSDP_PORT = 1900;
    private static final String AV_TRANSPORT_SERVICE = "urn:schemas-upnp-org:service:AVTransport:1";
    private static final ExecutorService EXECUTOR = Executors.newCachedThreadPool();

    private volatile ServerSocket localProxyServer = null;
    private volatile String proxiedTargetUrl = null;
    private volatile String proxiedMimeType = "video/mp4";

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
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                getActivity().getWindow(),
                getActivity().getWindow().getDecorView()
            );
            if ("landscape".equalsIgnoreCase(mode)) {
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
        final int timeoutMs = Math.max(1500, Math.min(8000, call.getInt("timeoutMs", 3500)));
        EXECUTOR.execute(() -> {
            WifiManager.MulticastLock lock = null;
            try {
                WifiManager wifi = (WifiManager) getContext().getApplicationContext()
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
    public void castMedia(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        final String streamUrl = call.getString("streamUrl");
        final String title = call.getString("title", "Claquet TV+");
        final String mimeType = call.getString("mimeType", inferMimeType(streamUrl));
        final String subtitleUrl = call.getString("subtitleUrl", null);
        final int startPositionSeconds = call.getInt("startPositionSeconds", 0);
        final int durationSeconds = Math.max(0, call.getInt("durationSeconds", 0));

        if (controlUrl == null || controlUrl.isEmpty() || streamUrl == null || streamUrl.isEmpty()) {
            call.reject("controlUrl e streamUrl são obrigatórios.");
            return;
        }

        EXECUTOR.execute(() -> {
            try {
                try {
                    sendSoapAction(controlUrl, "Stop", "<InstanceID>0</InstanceID>");
                } catch (Exception ignored) {}

                ResolvedStream resolved = resolveRedirectAndMime(streamUrl, mimeType);
                String targetUrl = resolved.url;
                String targetMime = resolved.mimeType;

                boolean usedLocalProxy = false;
                boolean setUriSucceeded = trySetUriWithFallbacks(
                    controlUrl,
                    title,
                    targetUrl,
                    targetMime,
                    durationSeconds,
                    resolved.contentLength
                );

                if (!setUriSucceeded) {
                    // Fallback automático para proxy HTTP local na Wi-Fi (resolve UPnP 716 Resource not found e 501 em TVs sem suporte a HTTPS/SNI/headers)
                    String proxyUrl = startOrUpdateLocalProxy(targetUrl, targetMime);
                    if (proxyUrl != null) {
                        usedLocalProxy = true;
                        setUriSucceeded = trySetUriWithFallbacks(
                            controlUrl,
                            title,
                            proxyUrl,
                            targetMime,
                            durationSeconds,
                            resolved.contentLength
                        );
                    }
                }

                if (!setUriSucceeded) {
                    throw new RuntimeException("A TV recusou o fluxo de mídia mesmo via proxy HTTP local (UPnP 716/501).");
                }

                String playBody = "<InstanceID>0</InstanceID><Speed>1</Speed>";
                sendSoapAction(controlUrl, "Play", playBody);

                if (startPositionSeconds > 5) {
                    try {
                        String seekBody =
                            "<InstanceID>0</InstanceID>" +
                            "<Unit>REL_TIME</Unit>" +
                            "<Target>" + formatHms(startPositionSeconds) + "</Target>";
                        sendSoapAction(controlUrl, "Seek", seekBody);
                    } catch (Exception ignored) {}
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("usedLocalProxy", usedLocalProxy);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Falha ao transmitir para a Smart TV: " + e.getMessage(), e);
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
        EXECUTOR.execute(() -> {
            try {
                sendSoapAction(controlUrl, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>");
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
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
        EXECUTOR.execute(() -> {
            try {
                sendSoapAction(controlUrl, "Pause", "<InstanceID>0</InstanceID>");
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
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
        EXECUTOR.execute(() -> {
            try {
                sendSoapAction(controlUrl, "Stop", "<InstanceID>0</InstanceID>");
                stopLocalProxy();
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Falha ao parar reprodução na TV: " + e.getMessage(), e);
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
        long contentLength
    ) {
        String[] metadataAttempts = new String[] {
            buildDidlLiteMetadata(title, mediaUrl, mimeType, durationSeconds, contentLength, DlnaProfileMode.FULL),
            buildDidlLiteMetadata(title, mediaUrl, mimeType, durationSeconds, contentLength, DlnaProfileMode.OP_CI_ONLY),
            buildDidlLiteMetadata(title, mediaUrl, mimeType != null ? mimeType : "*", 0, -1, DlnaProfileMode.WILDCARD),
            ""
        };
        for (String didl : metadataAttempts) {
            try {
                String setUriBody =
                    "<InstanceID>0</InstanceID>" +
                    "<CurrentURI>" + escapeXml(mediaUrl) + "</CurrentURI>" +
                    "<CurrentURIMetaData>" + escapeXml(didl) + "</CurrentURIMetaData>";
                sendSoapAction(controlUrl, "SetAVTransportURI", setUriBody);
                return true;
            } catch (Exception ignored) {
                // Try next metadata format
            }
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

        EXECUTOR.execute(() -> {
            try {
                ResolvedStream resolved = resolveRedirectAndMime(streamUrl, mimeType);
                String targetUrl = resolved.url;
                String targetMime = resolved.mimeType;
                String didl = buildDidlLiteMetadata(
                    title,
                    targetUrl,
                    targetMime,
                    durationSeconds,
                    resolved.contentLength,
                    DlnaProfileMode.FULL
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

    private synchronized String startOrUpdateLocalProxy(String targetUrl, String mimeType) {
        this.proxiedTargetUrl = targetUrl;
        this.proxiedMimeType = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "video/mp4";

        String lanIp = getLocalWifiIpv4();
        if (lanIp == null || lanIp.isEmpty()) {
            return null;
        }

        try {
            if (localProxyServer == null || localProxyServer.isClosed()) {
                ServerSocket server = new ServerSocket(0);
                localProxyServer = server;
                EXECUTOR.execute(() -> acceptProxyClients(server));
            }
            int port = localProxyServer.getLocalPort();
            String ext = this.proxiedMimeType.contains("mpegurl")
                ? "m3u8"
                : this.proxiedMimeType.contains("matroska")
                    ? "mkv"
                    : "mp4";
            return "http://" + lanIp + ":" + port + "/claquet-stream." + ext;
        } catch (Exception ignored) {
            return null;
        }
    }

    private synchronized void stopLocalProxy() {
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
        HttpURLConnection upstream = null;
        try {
            client.setSoTimeout(15000);
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(client.getInputStream(), StandardCharsets.US_ASCII)
            );
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String method = requestLine.split(" ")[0].toUpperCase(Locale.ROOT);
            String rangeHeader = null;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                if (line.toLowerCase(Locale.ROOT).startsWith("range:")) {
                    rangeHeader = line.substring(6).trim();
                }
            }

            String target = this.proxiedTargetUrl;
            if (target == null || target.isEmpty()) return;

            upstream = (HttpURLConnection) new URL(target).openConnection();
            upstream.setRequestMethod("HEAD".equals(method) ? "HEAD" : "GET");
            upstream.setInstanceFollowRedirects(true);
            upstream.setConnectTimeout(10000);
            upstream.setReadTimeout(20000);
            upstream.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");
            if (rangeHeader != null && !rangeHeader.isEmpty()) {
                upstream.setRequestProperty("Range", rangeHeader);
            }

            int status = upstream.getResponseCode();
            String statusText = status == 206 ? "Partial Content" : (status == 200 ? "OK" : "Error");
            String contentType = upstream.getContentType();
            if (contentType == null || contentType.trim().isEmpty()) {
                contentType = this.proxiedMimeType;
            }
            long contentLength = upstream.getContentLengthLong();
            String contentRange = upstream.getHeaderField("Content-Range");

            OutputStream out = client.getOutputStream();
            StringBuilder respHeaders = new StringBuilder();
            respHeaders.append("HTTP/1.1 ").append(status).append(" ").append(statusText).append("\r\n");
            respHeaders.append("Content-Type: ").append(contentType).append("\r\n");
            respHeaders.append("Accept-Ranges: bytes\r\n");
            respHeaders.append("transferMode.dlna.org: Streaming\r\n");
            String dlnaOp = (contentType != null && contentType.toLowerCase(Locale.ROOT).contains("mpegurl"))
                ? "DLNA.ORG_OP=10;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"
                : "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
            respHeaders.append("contentFeatures.dlna.org: ").append(dlnaOp).append("\r\n");
            if (contentLength >= 0) {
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

    private static String getLocalWifiIpv4() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                Enumeration<InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress() && addr.isSiteLocalAddress()) {
                        return addr.getHostAddress();
                    }
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    @PluginMethod
    public void seek(PluginCall call) {
        final String controlUrl = call.getString("controlUrl");
        final int positionSeconds = Math.max(0, call.getInt("positionSeconds", 0));
        if (controlUrl == null || controlUrl.isEmpty()) {
            call.reject("controlUrl obrigatório.");
            return;
        }
        EXECUTOR.execute(() -> {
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
        EXECUTOR.execute(() -> {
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
        DatagramSocket socket = null;
        try {
            socket = new DatagramSocket();
            socket.setReuseAddress(true);
            socket.setSoTimeout(400);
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

    private JSObject fetchDeviceDescription(String locationUrl) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(locationUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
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
                String detail = (upnpCode != null && !upnpCode.isEmpty())
                    ? (" (UPnP " + upnpCode + (upnpDesc != null && !upnpDesc.isEmpty() ? ": " + upnpDesc : "") + ")")
                    : "";
                throw new RuntimeException("TV retornou HTTP " + code + " em " + action + detail);
            }
            return body;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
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

    private static ResolvedStream resolveRedirectAndMime(String rawUrl, String fallbackMime) {
        String current = rawUrl;
        String mime = (fallbackMime != null && !fallbackMime.isEmpty()) ? fallbackMime : inferMimeType(rawUrl);
        long contentLength = -1;
        boolean acceptsRange = false;
        for (int i = 0; i < 3; i++) {
            HttpURLConnection conn = null;
            try {
                URL u = new URL(current);
                conn = (HttpURLConnection) u.openConnection();
                conn.setRequestMethod("HEAD");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(2500);
                conn.setReadTimeout(2500);
                int status = conn.getResponseCode();
                if (status >= 300 && status < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.trim().isEmpty()) break;
                    current = URI.create(current).resolve(loc.trim()).toString();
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
          .append("xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">")
          .append("<item id=\"0\" parentID=\"-1\" restricted=\"1\">")
          .append("<dc:title>").append(safeTitle).append("</dc:title>")
          .append("<upnp:class>object.item.videoItem</upnp:class>")
          .append("<res ").append(resAttrs).append(">")
          .append(safeUrl)
          .append("</res>")
          .append("</item></DIDL-Lite>");
        return sb.toString();
    }

    private static String inferMimeType(String url) {
        if (url == null) return "video/mp4";
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.contains(".m3u8")) return "application/vnd.apple.mpegurl";
        if (lower.contains(".mpd")) return "application/dash+xml";
        if (lower.contains(".mkv")) return "video/x-matroska";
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
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line).append('\n');
            }
        }
        return sb.toString();
    }
}
