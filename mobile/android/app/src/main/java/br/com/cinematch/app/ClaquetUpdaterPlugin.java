package br.com.cinematch.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocketFactory;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

@CapacitorPlugin(name = "ClaquetUpdater")
public class ClaquetUpdaterPlugin extends Plugin {

    private static final int MAX_REDIRECTS = 8;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final AtomicBoolean IS_DOWNLOADING = new AtomicBoolean(false);
    private static final String PREFS_NAME = "claquet_updater_prefs";
    private static final String KEY_PENDING_URL = "pending_apk_url";
    private static final String KEY_PENDING_SHA256 = "pending_apk_sha256";
    private static volatile String pendingApkUrl = null;
    private static volatile String pendingSha256 = null;

    public interface ProgressListener {
        void onProgress(int progress, String status, String error);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        JSObject result = new JSObject();
        result.put("versionName", BuildConfig.VERSION_NAME);
        result.put("versionCode", BuildConfig.VERSION_CODE);
        result.put("flavor", BuildConfig.FLAVOR);
        call.resolve(result);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String apkUrl = call.getString("apkUrl", "");
        if (apkUrl == null || apkUrl.trim().isEmpty()) {
            call.reject("URL do APK não informada.");
            return;
        }
        String trimmedUrl = apkUrl.trim();
        if (!isAllowedApkUrlSyntax(trimmedUrl)) {
            call.reject("URL do APK não autorizada. Apenas releases oficiais HTTPS são permitidas.");
            return;
        }

        final String expectedSha256 = call.getString("sha256", "");
        String normalizedSha = expectedSha256 != null ? expectedSha256.trim() : "";
        if (normalizedSha.isEmpty()) {
            call.reject("SHA-256 obrigatório para atualizar o aplicativo.");
            return;
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        startDownloadAndInstall(
            getActivity() != null ? getActivity() : getContext(),
            trimmedUrl,
            normalizedSha,
            webView,
            (progress, status, error) -> {
                JSObject payload = new JSObject();
                payload.put("progress", progress);
                payload.put("status", status);
                if (error != null) {
                    payload.put("error", error);
                }
                MAIN_HANDLER.post(() -> notifyListeners("updateProgress", payload));
            },
            call
        );
    }

    private static void savePendingUpdate(Context appContext, String apkUrl, String sha256) {
        pendingApkUrl = apkUrl;
        pendingSha256 = sha256;
        try {
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .putString(KEY_PENDING_URL, apkUrl)
                .putString(KEY_PENDING_SHA256, sha256)
                .apply();
        } catch (Exception ignored) {}
    }

    private static void clearPendingUpdate(Context appContext) {
        pendingApkUrl = null;
        pendingSha256 = null;
        if (appContext == null) return;
        try {
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .remove(KEY_PENDING_URL)
                .remove(KEY_PENDING_SHA256)
                .apply();
        } catch (Exception ignored) {}
    }

    public static void resumePendingUpdateIfPermitted(Activity activity, WebView webView) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        Context appContext = activity.getApplicationContext();
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !appContext.getPackageManager().canRequestPackageInstalls()
        ) {
            return;
        }
        String url = pendingApkUrl;
        String sha = pendingSha256;
        if (url == null || url.trim().isEmpty() || sha == null || sha.trim().isEmpty()) {
            try {
                SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                url = prefs.getString(KEY_PENDING_URL, null);
                sha = prefs.getString(KEY_PENDING_SHA256, null);
            } catch (Exception ignored) {}
        }
        if (url == null || !isAllowedApkUrlSyntax(url) || sha == null || !sha.trim().matches("^[0-9a-fA-F]{64}$")) {
            return;
        }
        clearPendingUpdate(appContext);
        startDownloadAndInstall(activity, url, sha.trim(), webView, null, null);
    }

    public static void startDownloadAndInstall(
        Context context,
        String apkUrl,
        WebView webView,
        ProgressListener listener,
        PluginCall call
    ) {
        startDownloadAndInstall(context, apkUrl, null, webView, listener, call);
    }

    public static void startDownloadAndInstall(
        Context context,
        String apkUrl,
        String expectedSha256,
        WebView webView,
        ProgressListener listener,
        PluginCall call
    ) {
        if (context == null) {
            if (call != null) call.reject("Contexto indisponível.");
            return;
        }
        if (apkUrl == null || !isAllowedApkUrlSyntax(apkUrl.trim())) {
            String msg = "URL do APK não autorizada. Apenas releases oficiais HTTPS são permitidas.";
            emitProgress(webView, listener, 0, "error", msg);
            if (call != null) call.reject(msg);
            return;
        }
        String normalizedSha256 = expectedSha256 != null ? expectedSha256.trim() : "";
        if (!normalizedSha256.matches("^[0-9a-fA-F]{64}$")) {
            String msg = "SHA-256 inválido ou ausente (esperado 64 caracteres hexadecimais).";
            emitProgress(webView, listener, 0, "error", msg);
            if (call != null) call.reject(msg);
            return;
        }
        final Activity activeActivity = context instanceof Activity ? (Activity) context : null;
        final Context appContext = context.getApplicationContext();
        if (!ensureInstallPermission(activeActivity, appContext, webView, listener, call)) {
            savePendingUpdate(appContext, apkUrl, normalizedSha256);
            return;
        }
        clearPendingUpdate(appContext);
        if (!IS_DOWNLOADING.compareAndSet(false, true)) {
            String msg = "Download de atualização já está em andamento.";
            emitProgress(webView, listener, 0, "error", msg);
            if (call != null) call.reject(msg);
            return;
        }

        EXECUTOR.execute(() -> {
            HttpURLConnection connection = null;
            File apkFile = null;
            try {
                emitProgress(webView, listener, 0, "downloading", null);

                File updatesDir = new File(appContext.getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IllegalStateException("Não foi possível criar diretório de atualizações.");
                }
                cleanupOldApks(appContext.getCacheDir());
                cleanupOldApks(updatesDir);

                apkFile = new File(updatesDir, "claquet-update-" + System.currentTimeMillis() + ".apk");

                connection = openWithRedirects(apkUrl, MAX_REDIRECTS);
                int statusCode = connection.getResponseCode();
                if (statusCode < 200 || statusCode >= 300) {
                    throw new IllegalStateException("Falha HTTP " + statusCode + " ao baixar atualização.");
                }
                String contentType = connection.getContentType();
                if (contentType != null && contentType.toLowerCase(java.util.Locale.ROOT).contains("text/html")) {
                    throw new IllegalStateException("Resposta inválida ao baixar APK da atualização.");
                }

                long contentLength = connection.getContentLengthLong();
                long downloaded = 0L;
                int lastEmittedProgress = -1;
                long lastEmitAtMs = 0L;

                try (
                    InputStream in = new BufferedInputStream(connection.getInputStream());
                    FileOutputStream out = new FileOutputStream(apkFile)
                ) {
                    lastEmittedProgress = 1;
                    lastEmitAtMs = System.currentTimeMillis();
                    emitProgress(webView, listener, 1, "downloading", null);

                    byte[] buffer = new byte[16384];
                    int bytesRead;
                    while ((bytesRead = in.read(buffer)) != -1) {
                        out.write(buffer, 0, bytesRead);
                        downloaded += bytesRead;

                        int progress = contentLength > 0
                            ? (int) Math.max(1L, Math.min(100L, (downloaded * 100L) / contentLength))
                            : (int) Math.min(95L, Math.max(1L, downloaded / (40L * 1024L)));
                        long now = System.currentTimeMillis();
                        if (
                            progress != lastEmittedProgress &&
                            (progress - lastEmittedProgress >= 1 || now - lastEmitAtMs >= 100L || progress == 100)
                        ) {
                            lastEmittedProgress = progress;
                            lastEmitAtMs = now;
                            emitProgress(webView, listener, progress, "downloading", null);
                        }
                    }
                    out.flush();
                }

                if (!apkFile.exists() || apkFile.length() < 65536L) {
                    throw new IllegalStateException("Arquivo APK baixado está vazio ou corrompido.");
                }
                if (contentLength > 0L && downloaded < contentLength) {
                    apkFile.delete();
                    throw new IllegalStateException("Download incompleto da atualização. Tente novamente.");
                }
                if (expectedSha256 != null && !expectedSha256.trim().isEmpty()) {
                    java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                    try (InputStream fis = new java.io.FileInputStream(apkFile)) {
                        byte[] hashBuf = new byte[8192];
                        int r;
                        while ((r = fis.read(hashBuf)) != -1) {
                            md.update(hashBuf, 0, r);
                        }
                    }
                    StringBuilder hex = new StringBuilder();
                    for (byte b : md.digest()) {
                        hex.append(String.format("%02x", b));
                    }
                    if (!hex.toString().equalsIgnoreCase(expectedSha256.trim())) {
                        apkFile.delete();
                        throw new IllegalStateException("Falha na verificação de integridade (SHA-256) da atualização.");
                    }
                }

                verifyApkPackageAndSignature(appContext, apkFile);

                if (!ensureInstallPermission(activeActivity, appContext, webView, listener, call)) {
                    if (apkFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        apkFile.delete();
                    }
                    return;
                }

                emitProgress(webView, listener, 100, "installing", null);

                Uri apkUri = FileProvider.getUriForFile(
                    appContext,
                    BuildConfig.APPLICATION_ID + ".fileprovider",
                    apkFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);

                final String apkAbsolutePath = apkFile.getAbsolutePath();
                MAIN_HANDLER.post(() -> {
                    try {
                        if (activeActivity != null && !activeActivity.isFinishing()) {
                            activeActivity.startActivity(installIntent);
                        } else {
                            appContext.startActivity(installIntent);
                        }
                        if (call != null) {
                            JSObject res = new JSObject();
                            res.put("started", true);
                            res.put("filePath", apkAbsolutePath);
                            call.resolve(res);
                        }
                    } catch (Exception launchErr) {
                        String msg = launchErr.getMessage() != null
                            ? launchErr.getMessage()
                            : "Não foi possível abrir o instalador de pacotes.";
                        emitProgress(webView, listener, 0, "error", msg);
                        if (call != null) {
                            call.reject(msg, launchErr);
                        }
                    }
                });
            } catch (Exception err) {
                if (apkFile != null && apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                String msg = err.getMessage() != null ? err.getMessage() : "Erro ao baixar atualização.";
                emitProgress(webView, listener, 0, "error", msg);
                if (call != null) {
                    call.reject(msg, err);
                }
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
                IS_DOWNLOADING.set(false);
            }
        });
    }

    private static boolean ensureInstallPermission(
        Activity activeActivity,
        Context appContext,
        WebView webView,
        ProgressListener listener,
        PluginCall call
    ) {
        if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            appContext.getPackageManager().canRequestPackageInstalls()
        ) {
            return true;
        }
        String permissionMsg = "tv".equals(BuildConfig.FLAVOR)
            ? "Autorize a instalação de fontes desconhecidas para o Claquet TV+ em Configurações > Segurança da Android TV e tente novamente."
            : "Autorize a instalação de apps desconhecidos para o Claquet nas Configurações e toque em Atualizar Agora novamente.";
        Intent settingsIntent = new Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:" + appContext.getPackageName())
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        MAIN_HANDLER.post(() -> {
            boolean openedSettings = false;
            try {
                if (activeActivity != null && !activeActivity.isFinishing()) {
                    activeActivity.startActivity(settingsIntent);
                } else {
                    appContext.startActivity(settingsIntent);
                }
                openedSettings = true;
            } catch (Exception ignored) {
                // Alguns aparelhos TV podem não abrir a tela diretamente; exibe a instrução mesmo assim.
            }
            String emitStatus = (!openedSettings && "tv".equals(BuildConfig.FLAVOR))
                ? "permission_required_tv"
                : "error";
            emitProgress(webView, listener, 0, emitStatus, permissionMsg);
            if (call != null) {
                call.reject(permissionMsg);
            }
        });
        return false;
    }

    static boolean isTrustedWebViewOrigin(WebView webView) {
        if (webView == null) return false;
        String currentUrl;
        if (Looper.myLooper() == Looper.getMainLooper()) {
            currentUrl = webView.getUrl();
        } else {
            AtomicReference<String> ref = new AtomicReference<>(null);
            CountDownLatch latch = new CountDownLatch(1);
            MAIN_HANDLER.post(() -> {
                try {
                    ref.set(webView.getUrl());
                } catch (Exception ignored) {
                    // ignore
                } finally {
                    latch.countDown();
                }
            });
            try {
                if (!latch.await(300L, TimeUnit.MILLISECONDS)) {
                    return false;
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
            currentUrl = ref.get();
        }
        if (currentUrl == null || currentUrl.trim().isEmpty()) return false;
        String lower = currentUrl.trim().toLowerCase(Locale.ROOT);
        if ("tv".equals(BuildConfig.FLAVOR) && lower.startsWith("file://")) {
            return true;
        }
        try {
            URI uri = URI.create(currentUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if ("https".equals(scheme) && "cinematch-azure.vercel.app".equals(host)) return true;
            if (("https".equals(scheme) || "http".equals(scheme)) && "localhost".equals(host)) return true;
            if ("capacitor".equals(scheme) && "localhost".equals(host)) return true;
        } catch (Exception ignored) {
            return false;
        }
        return false;
    }

    private static boolean isAllowedApkUrlSyntax(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            String path = uri.normalize().getPath() != null ? uri.normalize().getPath() : "";
            if (!"https".equals(scheme) || host.isEmpty()) return false;
            if (host.equals("github.com")) {
                return path.startsWith("/leomzto/cinematch/releases/download/");
            }
            return (
                host.equals("objects.githubusercontent.com") ||
                host.equals("release-assets.githubusercontent.com") ||
                host.equals("cinematch-azure.vercel.app")
            );
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isDisallowedAddress(InetAddress addr) {
        if (addr == null) return true;
        if (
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
            if (b0 == 100 && (b1 & 0xC0) == 64) {
                return true;
            }
        } else if (bytes.length == 16) {
            int b0 = bytes[0] & 0xFF;
            // IPv6 ULA fc00::/7
            if ((b0 & 0xFE) == 0xFC) {
                return true;
            }
        }
        return false;
    }

    private static InetAddress resolveAndValidateHost(String host) throws Exception {
        InetAddress[] addrs = InetAddress.getAllByName(host);
        if (addrs == null || addrs.length == 0) {
            throw new IllegalArgumentException("Host de atualização não resolvido: " + host);
        }
        for (InetAddress addr : addrs) {
            if (isDisallowedAddress(addr)) {
                throw new IllegalArgumentException("Endereço IP de atualização não permitido.");
            }
        }
        return addrs[0];
    }

    private static Set<String> collectSignatureDigests(PackageInfo info) throws Exception {
        Set<String> digests = new HashSet<>();
        if (info == null) return digests;
        Signature[] signatures = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo signingInfo = info.signingInfo;
            if (signingInfo != null) {
                signatures = signingInfo.hasMultipleSigners()
                    ? signingInfo.getApkContentsSigners()
                    : signingInfo.getSigningCertificateHistory();
            }
        }
        if ((signatures == null || signatures.length == 0) && info.signatures != null) {
            signatures = info.signatures;
        }
        if (signatures == null) return digests;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        for (Signature sig : signatures) {
            if (sig == null) continue;
            byte[] hash = md.digest(sig.toByteArray());
            md.reset();
            digests.add(Arrays.toString(hash));
        }
        return digests;
    }

    private static void verifyApkPackageAndSignature(Context appContext, File apkFile) throws Exception {
        PackageManager pm = appContext.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;
        PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
        if (archiveInfo == null || !BuildConfig.APPLICATION_ID.equals(archiveInfo.packageName)) {
            //noinspection ResultOfMethodCallIgnored
            apkFile.delete();
            throw new IllegalStateException("Pacote APK inválido ou incompatível com o aplicativo instalado.");
        }
        PackageInfo installedInfo = pm.getPackageInfo(BuildConfig.APPLICATION_ID, flags);
        Set<String> archiveDigests = collectSignatureDigests(archiveInfo);
        Set<String> installedDigests = collectSignatureDigests(installedInfo);
        archiveDigests.retainAll(installedDigests);
        if (archiveDigests.isEmpty()) {
            //noinspection ResultOfMethodCallIgnored
            apkFile.delete();
            throw new IllegalStateException("Assinatura do pacote APK incompatível com o aplicativo instalado.");
        }
    }

    private static HttpURLConnection openWithRedirects(String startUrl, int maxRedirects) throws Exception {
        String currentUrl = startUrl;
        for (int i = 0; i <= maxRedirects; i++) {
            if (!isAllowedApkUrlSyntax(currentUrl)) {
                throw new IllegalArgumentException("URL ou redirect de atualização não autorizado.");
            }
            URL url = new URL(currentUrl);
            final String host = url.getHost();
            final InetAddress pinnedAddr = resolveAndValidateHost(host);
            final int port = url.getPort() > 0 ? url.getPort() : 443;

            HttpsURLConnection conn = (HttpsURLConnection) url.openConnection();
            final SSLSocketFactory defaultFactory = conn.getSSLSocketFactory();
            conn.setSSLSocketFactory(new SSLSocketFactory() {
                @Override
                public String[] getDefaultCipherSuites() {
                    return defaultFactory.getDefaultCipherSuites();
                }

                @Override
                public String[] getSupportedCipherSuites() {
                    return defaultFactory.getSupportedCipherSuites();
                }

                @Override
                public Socket createSocket(Socket s, String h, int p, boolean autoClose) throws java.io.IOException {
                    return defaultFactory.createSocket(s, h, p, autoClose);
                }

                @Override
                public Socket createSocket(String h, int p) throws java.io.IOException {
                    Socket raw = new Socket();
                    raw.connect(new InetSocketAddress(pinnedAddr, port), CONNECT_TIMEOUT_MS);
                    return defaultFactory.createSocket(raw, host, port, true);
                }

                @Override
                public Socket createSocket(String h, int p, InetAddress localHost, int localPort) throws java.io.IOException {
                    Socket raw = new Socket();
                    raw.bind(new InetSocketAddress(localHost, localPort));
                    raw.connect(new InetSocketAddress(pinnedAddr, port), CONNECT_TIMEOUT_MS);
                    return defaultFactory.createSocket(raw, host, port, true);
                }

                @Override
                public Socket createSocket(InetAddress address, int p) throws java.io.IOException {
                    Socket raw = new Socket();
                    raw.connect(new InetSocketAddress(pinnedAddr, port), CONNECT_TIMEOUT_MS);
                    return defaultFactory.createSocket(raw, host, port, true);
                }

                @Override
                public Socket createSocket(InetAddress address, int p, InetAddress localAddress, int localPort) throws java.io.IOException {
                    Socket raw = new Socket();
                    raw.bind(new InetSocketAddress(localAddress, localPort));
                    raw.connect(new InetSocketAddress(pinnedAddr, port), CONNECT_TIMEOUT_MS);
                    return defaultFactory.createSocket(raw, host, port, true);
                }
            });
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "ClaquetUpdater/" + BuildConfig.VERSION_NAME);
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");

            int code = conn.getResponseCode();
            if (
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IllegalStateException("Redirect sem cabeçalho Location.");
                }
                currentUrl = new URL(url, location).toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Muitos redirects ao baixar atualização.");
    }

    private static void cleanupOldApks(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.isFile() && f.getName().toLowerCase().endsWith(".apk")) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private static void emitProgress(
        WebView webView,
        ProgressListener listener,
        int progress,
        String status,
        String error
    ) {
        if (listener != null) {
            listener.onProgress(progress, status, error);
        }
        if (webView != null) {
            try {
                JSONObject json = new JSONObject();
                json.put("progress", progress);
                json.put("status", status);
                if (error != null) {
                    json.put("error", error);
                }
                final String script =
                    "window.__claquetUpdateProgress && window.__claquetUpdateProgress(" + json.toString() + ");";
                MAIN_HANDLER.post(() -> {
                    if (webView.isAttachedToWindow()) {
                        webView.evaluateJavascript(script, null);
                    }
                });
            } catch (Exception ignored) {
                // ignore JSON formatting errors
            }
        }
    }

    public static class JsBridge {
        private final Context context;
        private final WebView webView;

        public JsBridge(Context context, WebView webView) {
            this.context = context;
            this.webView = webView;
        }

        @JavascriptInterface
        public String getAppInfo() {
            try {
                JSONObject info = new JSONObject();
                info.put("versionName", BuildConfig.VERSION_NAME);
                info.put("versionCode", BuildConfig.VERSION_CODE);
                info.put("flavor", BuildConfig.FLAVOR);
                return info.toString();
            } catch (Exception e) {
                return "{\"versionName\":\"" + BuildConfig.VERSION_NAME + "\",\"versionCode\":" +
                    BuildConfig.VERSION_CODE + ",\"flavor\":\"" + BuildConfig.FLAVOR + "\"}";
            }
        }

        @Deprecated
        @JavascriptInterface
        public void downloadAndInstall(String apkUrl) {
            emitProgress(webView, null, 0, "error", "Atualização bloqueada: utilize downloadAndInstallWithHash com SHA-256 obrigatório.");
        }

        @JavascriptInterface
        public void downloadAndInstallWithHash(String apkUrl, String expectedSha256) {
            if (!isTrustedWebViewOrigin(webView)) {
                emitProgress(webView, null, 0, "error", "Origem não autorizada para atualização do aplicativo.");
                return;
            }
            String normalized = expectedSha256 != null ? expectedSha256.trim() : "";
            if (!normalized.matches("^[0-9a-fA-F]{64}$")) {
                emitProgress(webView, null, 0, "error", "SHA-256 inválido ou ausente para atualizar o aplicativo.");
                return;
            }
            startDownloadAndInstall(context, apkUrl, normalized, webView, null, null);
        }
    }
}
