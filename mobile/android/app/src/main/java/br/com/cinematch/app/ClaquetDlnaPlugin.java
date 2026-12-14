package br.com.cinematch.app;

import android.content.Context;
import android.net.wifi.WifiManager;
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
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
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

    private static final String[] SEARCH_TARGETS = new String[] {
        "urn:schemas-upnp-org:device:MediaRenderer:1",
        "urn:schemas-upnp-org:service:AVTransport:1",
        "ssdp:all"
    };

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

                String[] metadataAttempts = new String[] {
                    buildDidlLiteMetadata(title, targetUrl, targetMime, null, true),
                    buildDidlLiteMetadata(title, targetUrl, "*", null, false),
                    ""
                };

                Exception lastSetUriError = null;
                boolean setUriSucceeded = false;
                for (String didl : metadataAttempts) {
                    try {
                        String setUriBody =
                            "<InstanceID>0</InstanceID>" +
                            "<CurrentURI>" + escapeXml(targetUrl) + "</CurrentURI>" +
                            "<CurrentURIMetaData>" + escapeXml(didl) + "</CurrentURIMetaData>";
                        sendSoapAction(controlUrl, "SetAVTransportURI", setUriBody);
                        setUriSucceeded = true;
                        break;
                    } catch (Exception err) {
                        lastSetUriError = err;
                    }
                }

                if (!setUriSucceeded) {
                    throw (lastSetUriError != null
                        ? lastSetUriError
                        : new RuntimeException("A TV recusou o endereço de mídia em SetAVTransportURI."));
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
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Falha ao parar reprodução na TV: " + e.getMessage(), e);
            }
        });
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
            try {
                String body =
                    "<InstanceID>0</InstanceID>" +
                    "<Unit>REL_TIME</Unit>" +
                    "<Target>" + formatHms(positionSeconds) + "</Target>";
                sendSoapAction(controlUrl, "Seek", body);
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Falha ao avançar/retroceder na TV: " + e.getMessage(), e);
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
            try {
                String transportXml = sendSoapAction(controlUrl, "GetTransportInfo", "<InstanceID>0</InstanceID>");
                String positionXml = sendSoapAction(controlUrl, "GetPositionInfo", "<InstanceID>0</InstanceID>");

                String transportState = extractTag(transportXml, "CurrentTransportState");
                if (transportState == null || transportState.isEmpty()) {
                    transportState = "STOPPED";
                }
                String playbackState = mapTransportToPlaybackState(transportState);
                int positionSeconds = parseHms(extractTag(positionXml, "RelTime"));
                int durationSeconds = parseHms(extractTag(positionXml, "TrackDuration"));
                String trackUri = extractTag(positionXml, "TrackURI");

                JSObject res = new JSObject();
                res.put("transportState", transportState);
                res.put("playbackState", playbackState);
                res.put("positionSeconds", positionSeconds);
                res.put("durationSeconds", durationSeconds);
                res.put("trackUri", trackUri);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Falha ao consultar status da TV: " + e.getMessage(), e);
            }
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
        ResolvedStream(String url, String mimeType) {
            this.url = url;
            this.mimeType = mimeType;
        }
    }

    private static ResolvedStream resolveRedirectAndMime(String rawUrl, String fallbackMime) {
        String current = rawUrl;
        String mime = (fallbackMime != null && !fallbackMime.isEmpty()) ? fallbackMime : inferMimeType(rawUrl);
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
                break;
            } catch (Exception ignored) {
                break;
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }
        return new ResolvedStream(current, mime);
    }

    private static String buildDidlLiteMetadata(
        String title,
        String streamUrl,
        String mimeType,
        String subtitleUrl,
        boolean includeDlnaFlags
    ) {
        String safeTitle = escapeXml(title != null ? title : "Claquet TV+");
        String safeUrl = escapeXml(streamUrl);
        String safeMime = escapeXml(mimeType != null ? mimeType : "*");
        String extraInfo = includeDlnaFlags
            ? "DLNA.ORG_OP=01;DLNA.ORG_FLAGS=01700000000000000000000000000000"
            : "*";
        StringBuilder sb = new StringBuilder();
        sb.append("<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" ")
          .append("xmlns:dc=\"http://purl.org/dc/elements/1.1/\" ")
          .append("xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">")
          .append("<item id=\"0\" parentID=\"-1\" restricted=\"1\">")
          .append("<dc:title>").append(safeTitle).append("</dc:title>")
          .append("<upnp:class>object.item.videoItem</upnp:class>")
          .append("<res protocolInfo=\"http-get:*:").append(safeMime).append(":").append(extraInfo).append("\">")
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
