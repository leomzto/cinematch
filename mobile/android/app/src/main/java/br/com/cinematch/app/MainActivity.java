package br.com.cinematch.app;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private long lastBackPressedAtMs = 0L;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClaquetDlnaPlugin.class);
        registerPlugin(ClaquetUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        // Permite rotação automática/paisagem quando o player entra em tela cheia
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);

        // Preenche a área da câmera/notch (sem barra cinza em paisagem) e define fundo preto
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#09090B"));
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.parseColor("#09090B")));

        // Configura WebView para mídia/streaming fluido e foco D-Pad na Android TV
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(Color.parseColor("#09090B"));
            webView.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
            webView.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null);
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            settings.setAllowUniversalAccessFromFileURLs(true);
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
            webView.addJavascriptInterface(
                new ClaquetUpdaterPlugin.JsBridge(this, webView),
                "ClaquetNativeUpdater"
            );
        }

        // Intercepta o botão/gesto Voltar do Android para navegar no histórico do app em vez de fechá-lo
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    webView.evaluateJavascript(
                        "(function(){ if (document.fullscreenElement) { document.exitFullscreen(); return 'exited_fs'; } return 'no_fs'; })()",
                        result -> {
                            if (result != null && result.contains("exited_fs")) {
                                return;
                            }
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                long now = System.currentTimeMillis();
                                if (now - lastBackPressedAtMs < 2000L) {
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

        // Edição Android TV abre direto na interface /tv (apenas Claquet TV+ e Perfil)
        if (BuildConfig.START_URL != null && !BuildConfig.START_URL.isEmpty() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(BuildConfig.START_URL));
        }

        handleAppLinkIntent(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        CookieManager.getInstance().flush();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().requestFocus();
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_CENTER && getBridge() != null && getBridge().getWebView() != null) {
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
            return getBridge().getWebView().dispatchKeyEvent(enterEvent);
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
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (data == null) return;
        String url = data.toString();
        if (url.startsWith("https://cinematch-azure.vercel.app/") && getBridge() != null && getBridge().getWebView() != null) {
            CookieManager.getInstance().flush();
            getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(url));
        }
    }
}
