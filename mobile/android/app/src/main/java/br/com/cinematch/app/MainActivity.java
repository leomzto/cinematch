package br.com.cinematch.app;

import android.app.PictureInPictureParams;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import java.lang.reflect.Method;

public class MainActivity extends BridgeActivity {
    private long lastBackPressedAtMs = 0L;
    private volatile boolean splashHidden = false;
    private volatile boolean playbackActive = false;
    private boolean pendingAuthResumeReload = false;
    private boolean handledAppLinkOnResume = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClaquetDlnaPlugin.class);
        registerPlugin(ClaquetUpdaterPlugin.class);
        registerPlugin(ClaquetPlayerPlugin.class);
        registerPlugin(ClaquetDownloadPlugin.class);
        super.onCreate(savedInstanceState);

        // Android TV fica sempre em paisagem; Mobile permite rotação automática/paisagem no player
        if ("tv".equals(BuildConfig.FLAVOR)) {
            AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_YES);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().setSoftInputMode(
                WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
                    | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
            );
            applyTvImmersiveBars();
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }

        // Preenche a área da câmera/notch (sem barra cinza em paisagem) e define fundo #09090B
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        int bgColor = Color.parseColor("#09090B");
        getWindow().getDecorView().setBackgroundColor(bgColor);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(bgColor));

        // Configura WebView para mídia/streaming fluido e foco D-Pad na Android TV
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(bgColor);
            webView.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
            webView.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null);
            WebSettings settings = webView.getSettings();
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setTextZoom(100);
            if ("tv".equals(BuildConfig.FLAVOR)) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                webView.setKeepScreenOn(true);
                webView.setVerticalScrollBarEnabled(false);
                webView.setHorizontalScrollBarEnabled(false);
                webView.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
                webView.setHapticFeedbackEnabled(false);
                webView.setLongClickable(false);
                webView.setSaveEnabled(false);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setDefaultFocusHighlightEnabled(false);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    settings.setForceDark(WebSettings.FORCE_DARK_OFF);
                }
                settings.setJavaScriptCanOpenWindowsAutomatically(false);
                settings.setSupportMultipleWindows(false);
                settings.setSaveFormData(false);
                settings.setGeolocationEnabled(false);
                settings.setNeedInitialFocus(false);
                int widthPx = Math.max(
                    getResources().getDisplayMetrics().widthPixels,
                    getResources().getDisplayMetrics().heightPixels
                );
                int tvScale = Math.min(300, Math.max(100, Math.round(widthPx * 100f / 1280f)));
                webView.setInitialScale(tvScale);
            }
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setSupportMultipleWindows(false);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            settings.setAllowFileAccess(false);
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setAllowContentAccess(true);
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
            webView.addJavascriptInterface(
                new ClaquetUpdaterPlugin.JsBridge(this, webView),
                "ClaquetNativeUpdater"
            );
            webView.addJavascriptInterface(new NativeAppBridge(), "ClaquetNativeApp");
            if (getBridge() != null) {
                getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                    private boolean handleTrailerNavigation(String rawUrl) {
                        if (rawUrl == null || rawUrl.isEmpty()) return false;
                        String lower = rawUrl.toLowerCase(java.util.Locale.ROOT);
                        if (lower.startsWith("vnd.youtube:")) {
                            return true;
                        }
                        if (
                            lower.contains("youtube-nocookie.com/embed/") ||
                            lower.contains("youtube.com/embed/") ||
                            lower.contains("/tv/trailer")
                        ) {
                            return false;
                        }
                        if (
                            lower.contains("youtube.com/watch") ||
                            lower.contains("m.youtube.com") ||
                            lower.contains("youtu.be/")
                        ) {
                            return true;
                        }
                        return false;
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        Uri url = request != null ? request.getUrl() : null;
                        if (url != null && handleTrailerNavigation(url.toString())) {
                            return true;
                        }
                        String urlStr = url != null ? url.toString().toLowerCase(java.util.Locale.ROOT) : "";
                        if (
                            urlStr.contains("youtube-nocookie.com/embed/") ||
                            urlStr.contains("youtube.com/embed/") ||
                            urlStr.contains("/tv/trailer")
                        ) {
                            return false;
                        }
                        return super.shouldOverrideUrlLoading(view, request);
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, String url) {
                        if (handleTrailerNavigation(url)) {
                            return true;
                        }
                        if (url != null) {
                            String lower = url.toLowerCase(java.util.Locale.ROOT);
                            if (
                                lower.contains("youtube-nocookie.com/embed/") ||
                                lower.contains("youtube.com/embed/") ||
                                lower.contains("/tv/trailer")
                            ) {
                                return false;
                            }
                        }
                        return super.shouldOverrideUrlLoading(view, url);
                    }
                });
            }
        }

        // Fallback de segurança para garantir que a splash nativa nunca fique presa (>1500ms)
        new Handler(Looper.getMainLooper()).postDelayed(this::hideNativeSplashSafe, 1500L);

        // Intercepta BACK do Android/Controle Remoto priorizando o handler nativo do app
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    webView.evaluateJavascript(
                        "(function(){ if (document.fullscreenElement) { document.exitFullscreen(); return 'handled'; } if (typeof window.__claquetHandleBack === 'function') { return String(window.__claquetHandleBack()); } return 'unhandled'; })()",
                        result -> {
                            if ("\"handled\"".equals(result)) {
                                return;
                            }
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                long now = System.currentTimeMillis();
                                if (now - lastBackPressedAtMs < 2000L) {
                                    webView.evaluateJavascript(
                                        "window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));",
                                        null
                                    );
                                    moveTaskToBack(true);
                                } else {
                                    lastBackPressedAtMs = now;
                                    Toast.makeText(
                                        MainActivity.this,
                                        "Pressione voltar novamente para sair",
                                        Toast.LENGTH_SHORT
                                    ).show();
                                }
                            }
                        }
                    );
                    return;
                }
                moveTaskToBack(true);
            }
        });

        // Edição Android TV abre direto no bundle empacotado local (Claquet TV+)
        if (BuildConfig.START_URL != null && !BuildConfig.START_URL.isEmpty() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(BuildConfig.START_URL));
        }

        handleAppLinkIntent(getIntent());
    }

    private void hideNativeSplashSafe() {
        if (splashHidden) return;
        splashHidden = true;
        runOnUiThread(() -> {
            try {
                if (getBridge() != null) {
                    PluginHandle handle = getBridge().getPlugin("SplashScreen");
                    if (handle != null) {
                        Plugin instance = handle.getInstance();
                        if (instance != null) {
                            Method hideMethod = instance.getClass().getMethod("hide", com.getcapacitor.PluginCall.class);
                            hideMethod.invoke(instance, (Object) null);
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Fallback silencioso
            }
        });
    }

    public class NativeAppBridge {
        @JavascriptInterface
        public String getFlavor() {
            return BuildConfig.FLAVOR;
        }

        @JavascriptInterface
        public boolean isTv() {
            return "tv".equals(BuildConfig.FLAVOR);
        }

        private boolean isBridgeOriginTrusted() {
            WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            return ClaquetUpdaterPlugin.isTrustedWebViewOrigin(wv);
        }

        @JavascriptInterface
        public void hideSplash() {
            if (!isBridgeOriginTrusted()) return;
            hideNativeSplashSafe();
        }

        @JavascriptInterface
        public void exitApp() {
            if (!isBridgeOriginTrusted()) return;
            runOnUiThread(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    finishAffinity();
                }
            });
        }

        @JavascriptInterface
        public void setSoftInputSuppressed(boolean suppressed) {
            if (!isBridgeOriginTrusted()) return;
            runOnUiThread(() -> {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv instanceof ClaquetWebView) {
                    ((ClaquetWebView) wv).setSoftInputSuppressed(suppressed);
                }
            });
        }

        @JavascriptInterface
        public void hideSoftKeyboard() {
            if (!isBridgeOriginTrusted()) return;
            runOnUiThread(() -> {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null && wv != null && wv.getWindowToken() != null) {
                    imm.hideSoftInputFromWindow(wv.getWindowToken(), 0);
                }
            });
        }

        @JavascriptInterface
        public void startVoiceSearch() {
            if (!isBridgeOriginTrusted()) return;
            launchVoiceSearch();
        }

        @JavascriptInterface
        public void setScreenBrightness(float level) {
            if (!isBridgeOriginTrusted()) return;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                android.view.WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.screenBrightness = level < 0f
                    ? android.view.WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                    : Math.max(0.05f, Math.min(1.0f, level));
                getWindow().setAttributes(lp);
            });
        }

        @JavascriptInterface
        public void setPlaybackActive(boolean active) {
            if (!isBridgeOriginTrusted()) return;
            playbackActive = active;
            if ("tv".equals(BuildConfig.FLAVOR)) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        try {
                            setPictureInPictureParams(
                                new PictureInPictureParams.Builder()
                                    .setAspectRatio(new Rational(16, 9))
                                    .setAutoEnterEnabled(active)
                                    .build()
                            );
                        } catch (Exception ignored) {}
                    }
                });
            }
        }

        @JavascriptInterface
        public boolean enterPip() {
            if (!isBridgeOriginTrusted()) return false;
            if ("tv".equals(BuildConfig.FLAVOR)) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        try {
                            enterPictureInPictureMode(
                                new PictureInPictureParams.Builder()
                                    .setAspectRatio(new Rational(16, 9))
                                    .build()
                            );
                        } catch (Exception ignored) {}
                    }
                });
                return true;
            }
            return false;
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (
            !"tv".equals(BuildConfig.FLAVOR) &&
            playbackActive &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            Build.VERSION.SDK_INT < Build.VERSION_CODES.S &&
            !isFinishing() &&
            !isDestroyed()
        ) {
            try {
                enterPictureInPictureMode(
                    new PictureInPictureParams.Builder()
                        .setAspectRatio(new Rational(16, 9))
                        .build()
                );
            } catch (Exception ignored) {}
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        if (getBridge() != null && getBridge().getWebView() != null && !isDestroyed()) {
            WebView wv = getBridge().getWebView();
            String js = "window.dispatchEvent(new CustomEvent('claquet:pip-changed', { detail: { active: "
                + (isInPictureInPictureMode ? "true" : "false")
                + " } }));";
            wv.post(() -> wv.evaluateJavascript(js, null));
        }
    }

    private void launchVoiceSearch() {
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(
                    android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                );
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Fale o nome do filme ou série");
                startActivityForResult(intent, 4201);
            } catch (Throwable ignored) {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    WebView wv = getBridge().getWebView();
                    wv.post(() -> wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('claquet:tv-voice-unavailable'));",
                        null
                    ));
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == 4201 && resultCode == RESULT_OK && data != null) {
            java.util.ArrayList<String> matches = data.getStringArrayListExtra(
                android.speech.RecognizerIntent.EXTRA_RESULTS
            );
            if (matches != null && !matches.isEmpty() && getBridge() != null && getBridge().getWebView() != null) {
                String spokenJson = org.json.JSONObject.quote(matches.get(0));
                WebView wv = getBridge().getWebView();
                wv.post(() -> wv.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('claquet:tv-voice-query', { detail: { query: " + spokenJson + " } }));",
                    null
                ));
            }
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
        if (!"tv".equals(BuildConfig.FLAVOR) && !playbackActive && getBridge() != null && getBridge().getWebView() != null) {
            String currentUrl = getBridge().getWebView().getUrl();
            if (currentUrl != null && (
                currentUrl.contains("/sso-callback") ||
                currentUrl.contains("clerk.")
            )) {
                pendingAuthResumeReload = true;
            }
        }
    }

    @Override
    public void onStop() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if ("tv".equals(BuildConfig.FLAVOR) && webView != null) {
            try {
                if (!isDestroyed() && webView.isAttachedToWindow()) {
                    if (isFinishing()) {
                        webView.onPause();
                    } else {
                        // Do NOT call webView.onPause() on TV background/screensaver:
                        // keeping WebView media state intact avoids losing currentTime or resetting to 0:00.
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));"
                                + "window.dispatchEvent(new CustomEvent('claquet:tv-pause-if-playing'));",
                            null
                        );
                    }
                }
            } catch (Throwable ignored) {}
        } else if (webView != null) {
            try {
                if (!isDestroyed() && webView.isAttachedToWindow()) {
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));",
                        null
                    );
                }
            } catch (Throwable ignored) {}
        }
        super.onStop();
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        super.onDestroy();
    }

    @Override
    public void onResume() {
        super.onResume();
        applyTvImmersiveBars();
        CookieManager.getInstance().flush();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null && !isFinishing() && !isDestroyed()) {
            if ("tv".equals(BuildConfig.FLAVOR)) {
                webView.onResume();
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('claquet:tv-visible'));",
                    null
                );
            }
            webView.requestFocus();
            ClaquetUpdaterPlugin.resumePendingUpdateIfPermitted(this, webView);
            if (!"tv".equals(BuildConfig.FLAVOR) && pendingAuthResumeReload && !handledAppLinkOnResume) {
                pendingAuthResumeReload = false;
                String resumeUrl = webView.getUrl();
                boolean isClerkAuthUrl = resumeUrl != null && (
                    resumeUrl.contains("/sso-callback") ||
                    resumeUrl.contains("clerk.")
                );
                if (!playbackActive && isClerkAuthUrl) {
                    webView.postDelayed(() -> {
                        if (!isFinishing() && !isDestroyed() && !playbackActive) {
                            String delayedUrl = webView.getUrl();
                            if (delayedUrl != null && (
                                delayedUrl.contains("/sso-callback") ||
                                delayedUrl.contains("clerk.")
                            )) {
                                CookieManager.getInstance().flush();
                                webView.reload();
                            }
                        }
                    }, 150L);
                }
            }
        }
        handledAppLinkOnResume = false;
    }

    private void applyTvImmersiveBars() {
        if (!"tv".equals(BuildConfig.FLAVOR)) return;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            getWindow(),
            getWindow().getDecorView()
        );
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && "tv".equals(BuildConfig.FLAVOR)) {
            applyTvImmersiveBars();
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().requestFocus();
            }
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            int keyCode = event.getKeyCode();
            if ("tv".equals(BuildConfig.FLAVOR) && (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER || keyCode == KeyEvent.KEYCODE_BUTTON_A)) {
                KeyEvent enterEvent = new KeyEvent(
                    event.getDownTime(),
                    event.getEventTime(),
                    event.getAction(),
                    KeyEvent.KEYCODE_ENTER,
                    event.getRepeatCount(),
                    event.getMetaState(),
                    event.getDeviceId(),
                    event.getScanCode(),
                    event.getFlags(),
                    event.getSource()
                );
                return webView.dispatchKeyEvent(enterEvent);
            }
            if ("tv".equals(BuildConfig.FLAVOR) && (keyCode == KeyEvent.KEYCODE_SEARCH || keyCode == KeyEvent.KEYCODE_BUTTON_Y)) {
                if (event.getAction() == KeyEvent.ACTION_UP) {
                    launchVoiceSearch();
                }
                return true;
            }
            if ("tv".equals(BuildConfig.FLAVOR) && keyCode == KeyEvent.KEYCODE_BUTTON_X) {
                if (event.getAction() == KeyEvent.ACTION_UP) {
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('claquet:tv-shortcut',{detail:{color:'blue'}}));",
                        null
                    );
                }
                return true;
            }
            if ("tv".equals(BuildConfig.FLAVOR) && (
                keyCode == KeyEvent.KEYCODE_DPAD_UP ||
                keyCode == KeyEvent.KEYCODE_DPAD_DOWN ||
                keyCode == KeyEvent.KEYCODE_DPAD_LEFT ||
                keyCode == KeyEvent.KEYCODE_DPAD_RIGHT ||
                keyCode == KeyEvent.KEYCODE_INFO ||
                keyCode == KeyEvent.KEYCODE_GUIDE ||
                keyCode == KeyEvent.KEYCODE_BOOKMARK ||
                keyCode == KeyEvent.KEYCODE_SETTINGS ||
                keyCode == KeyEvent.KEYCODE_MENU ||
                keyCode == KeyEvent.KEYCODE_ESCAPE ||
                keyCode == KeyEvent.KEYCODE_BUTTON_B ||
                keyCode == KeyEvent.KEYCODE_CHANNEL_UP ||
                keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN ||
                keyCode == KeyEvent.KEYCODE_PAGE_UP ||
                keyCode == KeyEvent.KEYCODE_PAGE_DOWN ||
                keyCode == KeyEvent.KEYCODE_PROG_RED ||
                keyCode == KeyEvent.KEYCODE_PROG_GREEN ||
                keyCode == KeyEvent.KEYCODE_PROG_YELLOW ||
                keyCode == KeyEvent.KEYCODE_PROG_BLUE ||
                keyCode == KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK ||
                keyCode == KeyEvent.KEYCODE_CAPTIONS ||
                keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ||
                keyCode == KeyEvent.KEYCODE_MEDIA_PLAY ||
                keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE ||
                keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD ||
                keyCode == KeyEvent.KEYCODE_MEDIA_REWIND ||
                keyCode == KeyEvent.KEYCODE_MEDIA_NEXT ||
                keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS ||
                keyCode == KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD ||
                keyCode == KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD ||
                keyCode == KeyEvent.KEYCODE_MEDIA_STEP_FORWARD ||
                keyCode == KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD ||
                keyCode == KeyEvent.KEYCODE_MEDIA_STOP
            )) {
                return webView.dispatchKeyEvent(event);
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAppLinkIntent(intent);
    }

    private void handleAppLinkIntent(Intent intent) {
        if ("tv".equals(BuildConfig.FLAVOR)) {
            return;
        }
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (data == null) return;
        String url = data.toString();
        String host = data.getHost();
        if ("claquet".equalsIgnoreCase(data.getScheme())) {
            String path = data.getPath() != null ? data.getPath() : "";
            String query = data.getEncodedQuery() != null ? ("?" + data.getEncodedQuery()) : "";
            String fragment = data.getEncodedFragment() != null ? ("#" + data.getEncodedFragment()) : "";
            String hostSegment = host != null && !host.isEmpty() ? ("/" + host) : "";
            url = "https://cinematch-azure.vercel.app" + hostSegment + path + query + fragment;
            host = "cinematch-azure.vercel.app";
        }
        if ("cinematch-azure.vercel.app".equalsIgnoreCase(host) && getBridge() != null && getBridge().getWebView() != null) {
            pendingAuthResumeReload = false;
            handledAppLinkOnResume = true;
            CookieManager.getInstance().flush();
            WebView webView = getBridge().getWebView();
            final String targetUrl = url;
            webView.post(() -> {
                webView.stopLoading();
                webView.loadUrl(targetUrl);
            });
        }
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL);
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        boolean isRealMemoryPressure =
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW
                || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL
                || level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE;
        if (isRealMemoryPressure && !isFinishing() && !isDestroyed() && getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.post(() -> {
                try {
                    if (!isFinishing() && !isDestroyed() && webView.isAttachedToWindow()) {
                        webView.clearCache(false);
                        if ("tv".equals(BuildConfig.FLAVOR)) {
                            webView.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('claquet:tv-low-memory'));",
                                null
                            );
                        }
                    }
                } catch (Throwable ignored) {}
            });
        }
    }
}
