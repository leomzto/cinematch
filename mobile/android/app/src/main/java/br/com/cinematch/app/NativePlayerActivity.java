package br.com.cinematch.app;

import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackGroup;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.interfaces.IMedia;
import org.videolan.libvlc.util.VLCVideoLayout;

public class NativePlayerActivity extends AppCompatActivity {

    public static final String EXTRA_URL = "url";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_ENGINE = "engine";
    public static final String EXTRA_START_POSITION_MS = "startPositionMs";
    public static final String EXTRA_AUTO_FALLBACK = "autoFallback";
    public static final String EXTRA_SUBTITLES_JSON = "subtitlesJson";
    public static final String EXTRA_HEADERS_JSON = "headersJson";

    public static final String RESULT_POSITION_MS = "positionMs";
    public static final String RESULT_DURATION_MS = "durationMs";
    public static final String RESULT_COMPLETED = "completed";
    public static final String RESULT_ENGINE_USED = "engineUsed";
    public static final String RESULT_RETURNED_PROGRESS = "returnedProgress";

    public static final String ENGINE_EXOPLAYER = "exoplayer";
    public static final String ENGINE_LIBVLC = "libvlc";

    private static final int REQUEST_EXTERNAL_PLAYER = 7102;
    private static final long SEEK_STEP_MS = 15000L;
    private static final long OSD_AUTO_HIDE_MS = 5000L;
    private static final long PROGRESS_POLL_MS = 500L;

    private static final class ExternalSubtitle {
        final String url;
        final String label;
        final String language;
        final String mimeType;

        ExternalSubtitle(String url, String label, String language, String mimeType) {
            this.url = url;
            this.label = label;
            this.language = language;
            this.mimeType = mimeType;
        }
    }

    private String streamUrl = "";
    private String titleText = "";
    private String subtitleText = "";
    private String activeEngine = ENGINE_EXOPLAYER;
    private boolean autoFallback = true;
    private boolean hasFallenBackToVlc = false;
    private final List<ExternalSubtitle> externalSubtitles = new ArrayList<>();
    private final Map<String, String> requestHeaders = new HashMap<>();

    private long pendingSeekMs = 0L;
    private volatile long lastKnownPositionMs = 0L;
    private volatile long lastKnownDurationMs = 0L;
    private boolean playbackCompleted = false;
    private boolean cacheEvicted = false;
    private boolean isUserSeeking = false;
    private boolean osdVisible = true;
    private boolean resultDelivered = false;
    private boolean vlcSubtitlesAttached = false;
    private boolean vlcViewsDetached = false;
    @Nullable private AlertDialog activeDialog = null;
    @Nullable private AudioManager audioManager = null;
    @Nullable private AudioFocusRequest vlcAudioFocusRequest = null;
    private boolean noisyReceiverRegistered = false;
    private long pendingDpadSeekTargetMs = -1L;

    private final AudioManager.OnAudioFocusChangeListener vlcAudioFocusListener = focusChange -> {
        if (
            focusChange == AudioManager.AUDIOFOCUS_LOSS ||
            focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
            focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
        ) {
            runOnUiThread(this::pauseIfPlaying);
        }
    };

    private final BroadcastReceiver noisyAudioReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                pauseIfPlaying();
            }
        }
    };

    // Engines
    @Nullable private ExoPlayer exoPlayer;
    @Nullable private Player.Listener exoListener;
    @Nullable private PlayerView exoPlayerView;

    @Nullable private LibVLC libVlc;
    @Nullable private MediaPlayer vlcMediaPlayer;
    @Nullable private VLCVideoLayout vlcVideoLayout;

    // UI
    private FrameLayout rootLayout;
    private FrameLayout videoContainer;
    private ProgressBar loadingSpinner;
    private FrameLayout osdOverlay;
    private TextView engineBadge;
    private TextView txtCurrentTime;
    private TextView txtDuration;
    private SeekBar seekBar;
    private Button btnBack;
    private Button btnRewind;
    private Button btnPlayPause;
    private Button btnForward;
    private Button btnAudio;
    private Button btnSubtitles;
    private Button btnSwitchEngine;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable hideOsdRunnable = this::hideOsd;
    private final Runnable dpadSeekRunnable = () -> {
        if (pendingDpadSeekTargetMs >= 0L) {
            long target = pendingDpadSeekTargetMs;
            pendingDpadSeekTargetMs = -1L;
            seekToPosition(target);
        }
    };
    private final Runnable progressPollRunnable = new Runnable() {
        @Override
        public void run() {
            updateProgressUi();
            mainHandler.postDelayed(this, PROGRESS_POLL_MS);
        }
    };

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().getDecorView().setBackgroundColor(Color.BLACK);
        applyImmersiveMode();

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (osdVisible) {
                    hideOsd();
                } else {
                    finishWithResult();
                }
            }
        });

        parseIntentExtras(getIntent());
        if (savedInstanceState != null) {
            long savedPos = savedInstanceState.getLong("lastKnownPositionMs", -1L);
            if (savedPos >= 0L) {
                pendingSeekMs = savedPos;
                lastKnownPositionMs = savedPos;
            }
            String savedEngine = savedInstanceState.getString("activeEngine");
            if (ENGINE_LIBVLC.equalsIgnoreCase(savedEngine) || ENGINE_EXOPLAYER.equalsIgnoreCase(savedEngine)) {
                activeEngine = savedEngine;
            }
        }
        if (TextUtils.isEmpty(streamUrl)) {
            Toast.makeText(this, "URL de reproducao invalida.", Toast.LENGTH_SHORT).show();
            finishWithResult();
            return;
        }

        buildUi();
        setContentView(rootLayout);

        startEngine(activeEngine, pendingSeekMs);
        showOsd(true);
        mainHandler.post(progressPollRunnable);
    }

    private void parseIntentExtras(@Nullable Intent intent) {
        if (intent == null) return;
        String url = intent.getStringExtra(EXTRA_URL);
        streamUrl = url != null ? url.trim() : "";
        String t = intent.getStringExtra(EXTRA_TITLE);
        titleText = t != null ? t : "";
        String st = intent.getStringExtra(EXTRA_SUBTITLE);
        subtitleText = st != null ? st : "";
        String eng = intent.getStringExtra(EXTRA_ENGINE);
        activeEngine = ENGINE_LIBVLC.equalsIgnoreCase(eng) ? ENGINE_LIBVLC : ENGINE_EXOPLAYER;
        pendingSeekMs = Math.max(0L, intent.getLongExtra(EXTRA_START_POSITION_MS, 0L));
        lastKnownPositionMs = pendingSeekMs;
        autoFallback = intent.getBooleanExtra(EXTRA_AUTO_FALLBACK, true);

        String subsJson = intent.getStringExtra(EXTRA_SUBTITLES_JSON);
        if (!TextUtils.isEmpty(subsJson)) {
            try {
                JSONArray arr = new JSONArray(subsJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    String subUrl = obj.optString("url", "").trim();
                    if (subUrl.isEmpty()) continue;
                    String label = obj.optString("label", "Legenda " + (i + 1));
                    String lang = obj.optString("language", "pt");
                    String mime = obj.optString("mimeType", "");
                    externalSubtitles.add(new ExternalSubtitle(subUrl, label, lang, mime));
                }
            } catch (Throwable ignored) {}
        }

        String headersJson = intent.getStringExtra(EXTRA_HEADERS_JSON);
        if (!TextUtils.isEmpty(headersJson)) {
            try {
                JSONObject obj = new JSONObject(headersJson);
                Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = obj.optString(k, "");
                    if (k == null || v == null) continue;
                    String cleanKey = k.replace("\r", "").replace("\n", "").trim();
                    String cleanVal = v.replace("\r", "").replace("\n", "").trim();
                    if (!cleanKey.isEmpty() && !cleanVal.isEmpty()) {
                        requestHeaders.put(cleanKey, cleanVal);
                    }
                }
            } catch (Throwable ignored) {}
        }
    }

    private void buildUi() {
        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.BLACK);
        rootLayout.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        videoContainer = new FrameLayout(this);
        videoContainer.setBackgroundColor(Color.BLACK);
        videoContainer.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        videoContainer.setOnClickListener(v -> toggleOsd());
        rootLayout.addView(videoContainer);

        loadingSpinner = new ProgressBar(this);
        loadingSpinner.setIndeterminate(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            loadingSpinner.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#E50914")));
        }
        FrameLayout.LayoutParams spinnerLp = new FrameLayout.LayoutParams(dp(56), dp(56));
        spinnerLp.gravity = Gravity.CENTER;
        loadingSpinner.setLayoutParams(spinnerLp);
        rootLayout.addView(loadingSpinner);

        // OSD overlay
        osdOverlay = new FrameLayout(this);
        osdOverlay.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        osdOverlay.setOnClickListener(v -> toggleOsd());

        // Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(24), dp(18), dp(24), dp(24));
        GradientDrawable topGrad = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { Color.parseColor("#D9000000"), Color.TRANSPARENT }
        );
        topBar.setBackground(topGrad);
        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        topLp.gravity = Gravity.TOP;
        topBar.setLayoutParams(topLp);

        btnBack = createOsdButton("← Voltar", false);
        btnBack.setOnClickListener(v -> finishWithResult());
        topBar.addView(btnBack);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams titleColLp = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        );
        titleColLp.setMargins(dp(16), 0, dp(16), 0);
        titleCol.setLayoutParams(titleColLp);

        TextView tvTitle = new TextView(this);
        tvTitle.setText(TextUtils.isEmpty(titleText) ? "Claquet Player" : titleText);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19);
        tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
        tvTitle.setSingleLine(true);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        titleCol.addView(tvTitle);

        if (!TextUtils.isEmpty(subtitleText)) {
            TextView tvSub = new TextView(this);
            tvSub.setText(subtitleText);
            tvSub.setTextColor(Color.parseColor("#D4D4D8"));
            tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            tvSub.setSingleLine(true);
            tvSub.setEllipsize(TextUtils.TruncateAt.END);
            titleCol.addView(tvSub);
        }
        topBar.addView(titleCol);

        engineBadge = new TextView(this);
        engineBadge.setTextColor(Color.WHITE);
        engineBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        engineBadge.setTypeface(Typeface.DEFAULT_BOLD);
        engineBadge.setPadding(dp(12), dp(6), dp(12), dp(6));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#B318181B"));
        badgeBg.setCornerRadius(dp(999));
        badgeBg.setStroke(dp(1), Color.parseColor("#66E50914"));
        engineBadge.setBackground(badgeBg);
        topBar.addView(engineBadge);

        osdOverlay.addView(topBar);

        // Bottom Bar
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.VERTICAL);
        bottomBar.setPadding(dp(24), dp(24), dp(24), dp(20));
        GradientDrawable bottomGrad = new GradientDrawable(
            GradientDrawable.Orientation.BOTTOM_TOP,
            new int[] { Color.parseColor("#E6000000"), Color.TRANSPARENT }
        );
        bottomBar.setBackground(bottomGrad);
        FrameLayout.LayoutParams bottomLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        bottomLp.gravity = Gravity.BOTTOM;
        bottomBar.setLayoutParams(bottomLp);

        // Seek Row
        LinearLayout seekRow = new LinearLayout(this);
        seekRow.setOrientation(LinearLayout.HORIZONTAL);
        seekRow.setGravity(Gravity.CENTER_VERTICAL);
        seekRow.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        txtCurrentTime = new TextView(this);
        txtCurrentTime.setText("00:00");
        txtCurrentTime.setTextColor(Color.WHITE);
        txtCurrentTime.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        txtCurrentTime.setTypeface(Typeface.MONOSPACE);
        seekRow.addView(txtCurrentTime);

        seekBar = new SeekBar(this);
        seekBar.setMax(1000);
        seekBar.setKeyProgressIncrement(2);
        seekBar.setFocusable(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            seekBar.setProgressTintList(ColorStateList.valueOf(Color.parseColor("#E50914")));
            seekBar.setThumbTintList(ColorStateList.valueOf(Color.WHITE));
            seekBar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#66FFFFFF")));
        }
        LinearLayout.LayoutParams seekLp = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        );
        seekLp.setMargins(dp(12), 0, dp(12), 0);
        seekBar.setLayoutParams(seekLp);
        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
                if (fromUser && lastKnownDurationMs > 0L) {
                    long targetMs = (long) ((progress / 1000.0) * lastKnownDurationMs);
                    txtCurrentTime.setText(formatTime(targetMs));
                    if (!isUserSeeking) {
                        pendingDpadSeekTargetMs = targetMs;
                        mainHandler.removeCallbacks(dpadSeekRunnable);
                        mainHandler.postDelayed(dpadSeekRunnable, 250L);
                        resetOsdHideTimer();
                    }
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar bar) {
                isUserSeeking = true;
                resetOsdHideTimer();
            }

            @Override
            public void onStopTrackingTouch(SeekBar bar) {
                isUserSeeking = false;
                if (lastKnownDurationMs > 0L) {
                    long targetMs = (long) ((bar.getProgress() / 1000.0) * lastKnownDurationMs);
                    seekToPosition(targetMs);
                }
                resetOsdHideTimer();
            }
        });
        seekRow.addView(seekBar);

        txtDuration = new TextView(this);
        txtDuration.setText("00:00");
        txtDuration.setTextColor(Color.parseColor("#D4D4D8"));
        txtDuration.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        txtDuration.setTypeface(Typeface.MONOSPACE);
        seekRow.addView(txtDuration);

        bottomBar.addView(seekRow);

        // Controls Row
        HorizontalScrollView controlsScroll = new HorizontalScrollView(this);
        controlsScroll.setHorizontalScrollBarEnabled(false);
        controlsScroll.setFillViewport(true);
        LinearLayout.LayoutParams controlsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        controlsLp.topMargin = dp(12);
        controlsScroll.setLayoutParams(controlsLp);

        LinearLayout controlsRow = new LinearLayout(this);
        controlsRow.setOrientation(LinearLayout.HORIZONTAL);
        controlsRow.setGravity(Gravity.CENTER);
        controlsRow.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        btnRewind = createOsdButton("-15s", false);
        btnRewind.setOnClickListener(v -> {
            seekRelative(-SEEK_STEP_MS);
            resetOsdHideTimer();
        });

        btnPlayPause = createOsdButton("Pausar", true);
        btnPlayPause.setOnClickListener(v -> {
            togglePlayPause();
            resetOsdHideTimer();
        });

        btnForward = createOsdButton("+15s", false);
        btnForward.setOnClickListener(v -> {
            seekRelative(SEEK_STEP_MS);
            resetOsdHideTimer();
        });

        btnAudio = createOsdButton("Áudio", false);
        btnAudio.setOnClickListener(v -> {
            resetOsdHideTimer();
            showAudioTrackDialog();
        });

        btnSubtitles = createOsdButton("Legendas", false);
        btnSubtitles.setOnClickListener(v -> {
            resetOsdHideTimer();
            showSubtitleTrackDialog();
        });

        btnSwitchEngine = createOsdButton("Player", false);
        btnSwitchEngine.setOnClickListener(v -> {
            resetOsdHideTimer();
            showPlayerSwitchDialog();
        });

        addControlWithMargin(controlsRow, btnRewind, dp(6));
        addControlWithMargin(controlsRow, btnPlayPause, dp(6));
        addControlWithMargin(controlsRow, btnForward, dp(6));
        addControlWithMargin(controlsRow, btnAudio, dp(10));
        addControlWithMargin(controlsRow, btnSubtitles, dp(6));
        addControlWithMargin(controlsRow, btnSwitchEngine, dp(6));

        controlsScroll.addView(controlsRow);
        bottomBar.addView(controlsScroll);
        osdOverlay.addView(bottomBar);
        rootLayout.addView(osdOverlay);

        updateEngineBadge();
    }

    private void addControlWithMargin(LinearLayout row, View child, int horizontalMarginPx) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        lp.setMargins(horizontalMarginPx, 0, horizontalMarginPx, 0);
        child.setLayoutParams(lp);
        row.addView(child);
    }

    private Button createOsdButton(String label, boolean isPrimary) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setMinHeight(dp(42));
        btn.setMinimumHeight(dp(42));
        btn.setMinWidth(dp(72));
        btn.setMinimumWidth(dp(72));
        btn.setPadding(dp(16), dp(8), dp(16), dp(8));
        btn.setFocusable(true);
        btn.setFocusableInTouchMode(false);

        GradientDrawable normal = new GradientDrawable();
        normal.setColor(Color.parseColor(isPrimary ? "#CC27272A" : "#9918181B"));
        normal.setCornerRadius(dp(10));
        normal.setStroke(dp(1), Color.parseColor("#4DFFFFFF"));

        GradientDrawable focused = new GradientDrawable();
        focused.setColor(Color.parseColor("#E50914"));
        focused.setCornerRadius(dp(10));
        focused.setStroke(dp(3), Color.WHITE);

        GradientDrawable pressed = new GradientDrawable();
        pressed.setColor(Color.parseColor("#B91C1C"));
        pressed.setCornerRadius(dp(10));
        pressed.setStroke(dp(2), Color.WHITE);

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] { android.R.attr.state_pressed }, pressed);
        states.addState(new int[] { android.R.attr.state_focused }, focused);
        states.addState(new int[] {}, normal);
        btn.setBackground(states);

        btn.setOnFocusChangeListener((v, hasFocus) -> {
            float scale = hasFocus ? 1.07f : 1.0f;
            v.animate().scaleX(scale).scaleY(scale).setDuration(110).start();
            if (hasFocus) {
                resetOsdHideTimer();
            }
        });

        return btn;
    }

    private void updateEngineBadge() {
        if (engineBadge == null) return;
        engineBadge.setText(ENGINE_LIBVLC.equals(activeEngine) ? "libVLC" : "ExoPlayer");
    }

    private void startEngine(String engine, long startPositionMs) {
        releaseExoPlayer();
        releaseLibVlc();
        videoContainer.removeAllViews();

        activeEngine = ENGINE_LIBVLC.equalsIgnoreCase(engine) ? ENGINE_LIBVLC : ENGINE_EXOPLAYER;
        pendingSeekMs = Math.max(0L, startPositionMs);
        lastKnownPositionMs = pendingSeekMs;
        vlcSubtitlesAttached = false;
        updateEngineBadge();
        setLoadingVisible(true);

        if (ENGINE_LIBVLC.equals(activeEngine)) {
            initLibVlc();
        } else {
            initExoPlayer();
        }
    }

    @OptIn(markerClass = UnstableApi.class)
    private void initExoPlayer() {
        exoPlayerView = new PlayerView(this);
        exoPlayerView.setUseController(false);
        exoPlayerView.setBackgroundColor(Color.BLACK);
        exoPlayerView.setShutterBackgroundColor(Color.BLACK);
        exoPlayerView.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        videoContainer.addView(exoPlayerView);

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(20000, 60000, 1500, 3000)
            .build();

        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(this)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)
            .setEnableDecoderFallback(true);

        boolean isLocalFile = isLocalStream();
        DataSource.Factory dataSourceFactory = ClaquetMediaCacheManager.buildPlaybackDataSourceFactory(
            this,
            requestHeaders,
            isLocalFile
        );

        exoPlayer = new ExoPlayer.Builder(this, renderersFactory)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSourceFactory))
            .setAudioAttributes(androidx.media3.common.AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .build();

        exoPlayerView.setPlayer(exoPlayer);

        MediaItem.Builder itemBuilder = new MediaItem.Builder().setUri(Uri.parse(streamUrl));
        if (!externalSubtitles.isEmpty()) {
            List<MediaItem.SubtitleConfiguration> subConfigs = new ArrayList<>();
            for (ExternalSubtitle sub : externalSubtitles) {
                String mime = resolveSubtitleMimeType(sub.url, sub.mimeType);
                subConfigs.add(
                    new MediaItem.SubtitleConfiguration.Builder(Uri.parse(sub.url))
                        .setMimeType(mime)
                        .setLanguage(sub.language)
                        .setLabel(sub.label)
                        .build()
                );
            }
            itemBuilder.setSubtitleConfigurations(subConfigs);
        }

        exoListener = new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_BUFFERING) {
                    setLoadingVisible(true);
                } else if (playbackState == Player.STATE_READY) {
                    setLoadingVisible(false);
                    if (exoPlayer != null) {
                        long dur = exoPlayer.getDuration();
                        if (dur != C.TIME_UNSET && dur > 0L) {
                            lastKnownDurationMs = dur;
                        }
                        if (pendingSeekMs > 0L) {
                            pendingSeekMs = 0L;
                        }
                    }
                    updatePlayPauseLabel();
                } else if (playbackState == Player.STATE_ENDED) {
                    setLoadingVisible(false);
                    playbackCompleted = true;
                    if (lastKnownDurationMs > 0L) {
                        lastKnownPositionMs = lastKnownDurationMs;
                    }
                    evictPreDownloadIfCompleted();
                    finishWithResult();
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                updatePlayPauseLabel();
                if (isPlaying) {
                    resetOsdHideTimer();
                } else {
                    mainHandler.removeCallbacks(hideOsdRunnable);
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                setLoadingVisible(false);
                long resumePos = getCurrentPositionMs();
                if (autoFallback && !hasFallenBackToVlc) {
                    hasFallenBackToVlc = true;
                    releaseExoPlayer();
                    Toast.makeText(
                        NativePlayerActivity.this,
                        "Alternando para libVLC...",
                        Toast.LENGTH_SHORT
                    ).show();
                    startEngine(ENGINE_LIBVLC, resumePos);
                } else {
                    Toast.makeText(
                        NativePlayerActivity.this,
                        "Erro no ExoPlayer: " + error.getErrorCodeName(),
                        Toast.LENGTH_LONG
                    ).show();
                    showOsd(false);
                }
            }
        };

        exoPlayer.addListener(exoListener);
        if (pendingSeekMs > 0L) {
            exoPlayer.setMediaItem(itemBuilder.build(), pendingSeekMs);
        } else {
            exoPlayer.setMediaItem(itemBuilder.build());
        }
        exoPlayer.prepare();
        exoPlayer.setPlayWhenReady(true);
    }

    private void initLibVlc() {
        try {
            vlcVideoLayout = new VLCVideoLayout(this);
            vlcVideoLayout.setBackgroundColor(Color.BLACK);
            vlcVideoLayout.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            videoContainer.addView(vlcVideoLayout);

            ArrayList<String> options = new ArrayList<>();
            options.add("--aout=opensles");
            options.add("--network-caching=1500");
            options.add("--file-caching=1500");
            options.add("--live-caching=1500");
            options.add("--avcodec-hw=any");
            options.add("--audio-time-stretch");

            libVlc = new LibVLC(this, options);
            String uaHeader = findHeaderIgnoreCase("User-Agent");
            libVlc.setUserAgent("Claquet", uaHeader != null ? uaHeader : BuildConfig.VERSION_NAME);
            vlcMediaPlayer = new MediaPlayer(libVlc);
            vlcMediaPlayer.attachViews(vlcVideoLayout, null, true, false);
            vlcViewsDetached = false;
            vlcMediaPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_BEST_FIT);
            requestVlcAudioFocus();
            registerNoisyReceiver();

            vlcMediaPlayer.setEventListener(event -> {
                switch (event.type) {
                    case MediaPlayer.Event.Opening:
                        runOnUiThread(() -> setLoadingVisible(true));
                        break;
                    case MediaPlayer.Event.Buffering:
                        float pct = event.getBuffering();
                        runOnUiThread(() -> setLoadingVisible(pct < 100f));
                        break;
                    case MediaPlayer.Event.Playing:
                        runOnUiThread(() -> {
                            setLoadingVisible(false);
                            if (vlcMediaPlayer != null) {
                                long len = vlcMediaPlayer.getLength();
                                if (len > 0L) {
                                    lastKnownDurationMs = len;
                                }
                                if (pendingSeekMs > 0L) {
                                    long target = pendingSeekMs;
                                    pendingSeekMs = 0L;
                                    vlcMediaPlayer.setTime(target);
                                }
                                if (!vlcSubtitlesAttached && !externalSubtitles.isEmpty()) {
                                    vlcSubtitlesAttached = true;
                                    for (ExternalSubtitle sub : externalSubtitles) {
                                        try {
                                            vlcMediaPlayer.addSlave(
                                                IMedia.Slave.Type.Subtitle,
                                                Uri.parse(sub.url),
                                                false
                                            );
                                        } catch (Throwable ignored) {}
                                    }
                                }
                            }
                            updatePlayPauseLabel();
                            resetOsdHideTimer();
                        });
                        break;
                    case MediaPlayer.Event.Paused:
                        runOnUiThread(() -> {
                            updatePlayPauseLabel();
                            mainHandler.removeCallbacks(hideOsdRunnable);
                        });
                        break;
                    case MediaPlayer.Event.TimeChanged:
                        long t = event.getTimeChanged();
                        if (t >= 0L && pendingSeekMs <= 0L) {
                            lastKnownPositionMs = t;
                        }
                        break;
                    case MediaPlayer.Event.LengthChanged:
                        long l = event.getLengthChanged();
                        if (l > 0L) {
                            lastKnownDurationMs = l;
                        }
                        break;
                    case MediaPlayer.Event.EndReached:
                        runOnUiThread(() -> {
                            setLoadingVisible(false);
                            playbackCompleted = true;
                            if (lastKnownDurationMs > 0L) {
                                lastKnownPositionMs = lastKnownDurationMs;
                            }
                            evictPreDownloadIfCompleted();
                            finishWithResult();
                        });
                        break;
                    case MediaPlayer.Event.EncounteredError:
                        runOnUiThread(() -> {
                            setLoadingVisible(false);
                            Toast.makeText(
                                NativePlayerActivity.this,
                                "Erro ao reproduzir no libVLC.",
                                Toast.LENGTH_LONG
                            ).show();
                            showOsd(false);
                        });
                        break;
                    default:
                        break;
                }
            });

            Media media = new Media(libVlc, Uri.parse(streamUrl));
            media.setHWDecoderEnabled(true, false);
            media.addOption(":network-caching=1500");
            String uaOpt = findHeaderIgnoreCase("User-Agent");
            if (uaOpt != null) {
                media.addOption(":http-user-agent=" + uaOpt);
            }
            String refOpt = findHeaderIgnoreCase("Referer");
            if (refOpt != null) {
                media.addOption(":http-referrer=" + refOpt);
            }
            vlcMediaPlayer.setMedia(media);
            media.release();
            vlcMediaPlayer.play();
        } catch (Throwable err) {
            setLoadingVisible(false);
            Toast.makeText(this, "Falha ao inicializar libVLC: " + err.getMessage(), Toast.LENGTH_LONG).show();
            showOsd(false);
        }
    }

    private void releaseExoPlayer() {
        if (exoPlayer != null) {
            try {
                if (exoListener != null) {
                    exoPlayer.removeListener(exoListener);
                }
                if (exoPlayerView != null) {
                    exoPlayerView.setPlayer(null);
                }
                exoPlayer.release();
            } catch (Throwable ignored) {}
            exoPlayer = null;
            exoListener = null;
            exoPlayerView = null;
        }
    }

    private void releaseLibVlc() {
        unregisterNoisyReceiver();
        abandonVlcAudioFocus();
        if (vlcMediaPlayer != null) {
            try {
                vlcMediaPlayer.setEventListener(null);
                vlcMediaPlayer.stop();
                if (!vlcViewsDetached) {
                    vlcMediaPlayer.detachViews();
                }
                vlcMediaPlayer.release();
            } catch (Throwable ignored) {}
            vlcMediaPlayer = null;
        }
        vlcViewsDetached = false;
        if (libVlc != null) {
            try {
                libVlc.release();
            } catch (Throwable ignored) {}
            libVlc = null;
        }
        vlcVideoLayout = null;
    }

    private long getCurrentPositionMs() {
        if (pendingSeekMs > 0L) {
            return Math.max(0L, lastKnownPositionMs);
        }
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            long pos = exoPlayer.getCurrentPosition();
            if (pos >= 0L) {
                lastKnownPositionMs = pos;
            }
        } else if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            long pos = vlcMediaPlayer.getTime();
            if (pos >= 0L) {
                lastKnownPositionMs = pos;
            }
        }
        return Math.max(0L, lastKnownPositionMs);
    }

    private long getDurationMs() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            long dur = exoPlayer.getDuration();
            if (dur != C.TIME_UNSET && dur > 0L) {
                lastKnownDurationMs = dur;
            }
        } else if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            long dur = vlcMediaPlayer.getLength();
            if (dur > 0L) {
                lastKnownDurationMs = dur;
            }
        }
        return Math.max(0L, lastKnownDurationMs);
    }

    private boolean isPlayingNow() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            return exoPlayer.isPlaying();
        }
        if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            return vlcMediaPlayer.isPlaying();
        }
        return false;
    }

    private void togglePlayPause() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            if (exoPlayer.isPlaying()) {
                exoPlayer.pause();
            } else {
                exoPlayer.play();
            }
        } else if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            if (vlcMediaPlayer.isPlaying()) {
                vlcMediaPlayer.pause();
            } else {
                vlcMediaPlayer.play();
            }
        }
        updatePlayPauseLabel();
    }

    private void playIfPaused() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            exoPlayer.play();
        } else if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            vlcMediaPlayer.play();
        }
        updatePlayPauseLabel();
    }

    private void pauseIfPlaying() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            exoPlayer.pause();
        } else if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null && vlcMediaPlayer.isPlaying()) {
            vlcMediaPlayer.pause();
        }
        updatePlayPauseLabel();
    }

    private void seekRelative(long deltaMs) {
        long current = getCurrentPositionMs();
        long dur = getDurationMs();
        long target = Math.max(0L, current + deltaMs);
        if (dur > 0L) {
            target = Math.min(dur, target);
        }
        seekToPosition(target);
    }

    private void seekToPosition(long targetMs) {
        long clamped = Math.max(0L, targetMs);
        lastKnownPositionMs = clamped;
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            exoPlayer.seekTo(clamped);
        } else if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            vlcMediaPlayer.setTime(clamped);
        }
        updateProgressUi();
    }

    private void updatePlayPauseLabel() {
        if (btnPlayPause != null) {
            btnPlayPause.setText(isPlayingNow() ? "Pausar" : "Reproduzir");
        }
    }

    private void updateProgressUi() {
        long pos = getCurrentPositionMs();
        long dur = getDurationMs();
        if (!isUserSeeking && seekBar != null) {
            if (dur > 0L) {
                int progress = (int) Math.min(1000L, Math.max(0L, (pos * 1000L) / dur));
                seekBar.setProgress(progress);
            } else {
                seekBar.setProgress(0);
            }
        }
        if (txtCurrentTime != null && !isUserSeeking) {
            txtCurrentTime.setText(formatTime(pos));
        }
        if (txtDuration != null) {
            txtDuration.setText(formatTime(dur));
        }
        updatePlayPauseLabel();
    }

    private void setLoadingVisible(boolean visible) {
        if (loadingSpinner != null) {
            loadingSpinner.setVisibility(visible ? View.VISIBLE : View.GONE);
        }
    }

    private void toggleOsd() {
        if (osdVisible) {
            hideOsd();
        } else {
            showOsd(true);
        }
    }

    private void showOsd(boolean focusPlayPause) {
        osdVisible = true;
        if (osdOverlay != null) {
            osdOverlay.setVisibility(View.VISIBLE);
        }
        if (focusPlayPause && btnPlayPause != null) {
            btnPlayPause.requestFocus();
        }
        resetOsdHideTimer();
    }

    private void hideOsd() {
        osdVisible = false;
        mainHandler.removeCallbacks(hideOsdRunnable);
        if (osdOverlay != null) {
            osdOverlay.setVisibility(View.GONE);
        }
    }

    private void resetOsdHideTimer() {
        mainHandler.removeCallbacks(hideOsdRunnable);
        if (isPlayingNow()) {
            mainHandler.postDelayed(hideOsdRunnable, OSD_AUTO_HIDE_MS);
        }
    }

    // --- Audio Track Picker ---
    private void showAudioTrackDialog() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            Tracks tracks = exoPlayer.getCurrentTracks();
            final List<String> labels = new ArrayList<>();
            final List<TrackGroup> groups = new ArrayList<>();
            final List<Integer> trackIndices = new ArrayList<>();
            int selectedIndex = -1;

            for (Tracks.Group group : tracks.getGroups()) {
                if (group.getType() != C.TRACK_TYPE_AUDIO) continue;
                TrackGroup mediaGroup = group.getMediaTrackGroup();
                for (int i = 0; i < group.length; i++) {
                    if (!group.isTrackSupported(i)) continue;
                    Format fmt = group.getTrackFormat(i);
                    String label = buildTrackLabel(fmt, "Áudio " + (labels.size() + 1));
                    if (group.isTrackSelected(i)) {
                        selectedIndex = labels.size();
                    }
                    labels.add(label);
                    groups.add(mediaGroup);
                    trackIndices.add(i);
                }
            }

            if (labels.isEmpty()) {
                Toast.makeText(this, "Nenhuma faixa de áudio alternativa encontrada.", Toast.LENGTH_SHORT).show();
                return;
            }

            dismissActiveDialog();
            activeDialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Faixa de Áudio (ExoPlayer)")
                .setSingleChoiceItems(labels.toArray(new String[0]), selectedIndex, (dialog, which) -> {
                    if (exoPlayer != null && which >= 0 && which < groups.size()) {
                        TrackSelectionParameters params = exoPlayer.getTrackSelectionParameters()
                            .buildUpon()
                            .setOverrideForType(new TrackSelectionOverride(groups.get(which), trackIndices.get(which)))
                            .build();
                        exoPlayer.setTrackSelectionParameters(params);
                    }
                    dialog.dismiss();
                })
                .setNegativeButton("Cancelar", null)
                .create();
            activeDialog.setOnDismissListener(d -> applyImmersiveMode());
            activeDialog.show();
            return;
        }

        if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            MediaPlayer.TrackDescription[] audioTracks = vlcMediaPlayer.getAudioTracks();
            if (audioTracks == null || audioTracks.length == 0) {
                Toast.makeText(this, "Nenhuma faixa de áudio disponível no libVLC.", Toast.LENGTH_SHORT).show();
                return;
            }
            int currentId = vlcMediaPlayer.getAudioTrack();
            final String[] labels = new String[audioTracks.length];
            final int[] ids = new int[audioTracks.length];
            int checked = -1;
            for (int i = 0; i < audioTracks.length; i++) {
                labels[i] = audioTracks[i].name != null ? audioTracks[i].name : ("Áudio " + (i + 1));
                ids[i] = audioTracks[i].id;
                if (ids[i] == currentId) {
                    checked = i;
                }
            }
            dismissActiveDialog();
            activeDialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Faixa de Áudio (libVLC)")
                .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                    if (vlcMediaPlayer != null && which >= 0 && which < ids.length) {
                        vlcMediaPlayer.setAudioTrack(ids[which]);
                    }
                    dialog.dismiss();
                })
                .setNegativeButton("Cancelar", null)
                .create();
            activeDialog.setOnDismissListener(d -> applyImmersiveMode());
            activeDialog.show();
        }
    }

    // --- Subtitle Track Picker ---
    private void showSubtitleTrackDialog() {
        if (ENGINE_EXOPLAYER.equals(activeEngine) && exoPlayer != null) {
            Tracks tracks = exoPlayer.getCurrentTracks();
            final List<String> labels = new ArrayList<>();
            final List<TrackGroup> groups = new ArrayList<>();
            final List<Integer> trackIndices = new ArrayList<>();

            labels.add("Desativadas");
            groups.add(null);
            trackIndices.add(-1);

            boolean textDisabled = exoPlayer.getTrackSelectionParameters().disabledTrackTypes.contains(C.TRACK_TYPE_TEXT);
            int selectedIndex = textDisabled ? 0 : -1;

            for (Tracks.Group group : tracks.getGroups()) {
                if (group.getType() != C.TRACK_TYPE_TEXT) continue;
                TrackGroup mediaGroup = group.getMediaTrackGroup();
                for (int i = 0; i < group.length; i++) {
                    Format fmt = group.getTrackFormat(i);
                    String label = buildTrackLabel(fmt, "Legenda " + labels.size());
                    if (!textDisabled && group.isTrackSelected(i)) {
                        selectedIndex = labels.size();
                    }
                    labels.add(label);
                    groups.add(mediaGroup);
                    trackIndices.add(i);
                }
            }
            if (selectedIndex < 0) selectedIndex = 0;

            dismissActiveDialog();
            activeDialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Legendas (ExoPlayer)")
                .setSingleChoiceItems(labels.toArray(new String[0]), selectedIndex, (dialog, which) -> {
                    if (exoPlayer != null) {
                        TrackSelectionParameters.Builder builder = exoPlayer.getTrackSelectionParameters().buildUpon();
                        if (which == 0) {
                            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
                            builder.clearOverridesOfType(C.TRACK_TYPE_TEXT);
                        } else if (which > 0 && which < groups.size() && groups.get(which) != null) {
                            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false);
                            builder.setOverrideForType(
                                new TrackSelectionOverride(groups.get(which), trackIndices.get(which))
                            );
                        }
                        exoPlayer.setTrackSelectionParameters(builder.build());
                    }
                    dialog.dismiss();
                })
                .setNegativeButton("Cancelar", null)
                .create();
            activeDialog.setOnDismissListener(d -> applyImmersiveMode());
            activeDialog.show();
            return;
        }

        if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null) {
            MediaPlayer.TrackDescription[] spuTracks = vlcMediaPlayer.getSpuTracks();
            if (spuTracks == null || spuTracks.length == 0) {
                Toast.makeText(this, "Nenhuma legenda disponível no libVLC.", Toast.LENGTH_SHORT).show();
                return;
            }
            int currentId = vlcMediaPlayer.getSpuTrack();
            final String[] labels = new String[spuTracks.length];
            final int[] ids = new int[spuTracks.length];
            int checked = 0;
            for (int i = 0; i < spuTracks.length; i++) {
                labels[i] = spuTracks[i].id == -1
                    ? "Desativadas"
                    : (spuTracks[i].name != null ? spuTracks[i].name : ("Legenda " + (i + 1)));
                ids[i] = spuTracks[i].id;
                if (ids[i] == currentId) {
                    checked = i;
                }
            }
            dismissActiveDialog();
            activeDialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Legendas (libVLC)")
                .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                    if (vlcMediaPlayer != null && which >= 0 && which < ids.length) {
                        vlcMediaPlayer.setSpuTrack(ids[which]);
                    }
                    dialog.dismiss();
                })
                .setNegativeButton("Cancelar", null)
                .create();
            activeDialog.setOnDismissListener(d -> applyImmersiveMode());
            activeDialog.show();
        }
    }

    // --- Engine Switcher ---
    private void showPlayerSwitchDialog() {
        String[] options = new String[] {
            "ExoPlayer (Media3)",
            "libVLC (MKV / AC3 / DTS)",
            "Player Externo (MX / VLC / Sistema)"
        };
        int checked = ENGINE_LIBVLC.equals(activeEngine) ? 1 : 0;

        dismissActiveDialog();
        activeDialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Escolher Player")
            .setSingleChoiceItems(options, checked, (dialog, which) -> {
                dialog.dismiss();
                long resumePos = getCurrentPositionMs();
                if (which == 0 && !ENGINE_EXOPLAYER.equals(activeEngine)) {
                    Toast.makeText(this, "Alternando para ExoPlayer...", Toast.LENGTH_SHORT).show();
                    startEngine(ENGINE_EXOPLAYER, resumePos);
                } else if (which == 1 && !ENGINE_LIBVLC.equals(activeEngine)) {
                    Toast.makeText(this, "Alternando para libVLC...", Toast.LENGTH_SHORT).show();
                    startEngine(ENGINE_LIBVLC, resumePos);
                } else if (which == 2) {
                    launchExternalPlayer(resumePos);
                }
            })
            .setNegativeButton("Cancelar", null)
            .create();
        activeDialog.setOnDismissListener(d -> applyImmersiveMode());
        activeDialog.show();
    }

    private void launchExternalPlayer(long resumePosMs) {
        pauseIfPlaying();
        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
        Uri targetUri = Uri.parse(streamUrl);
        if ("file".equalsIgnoreCase(targetUri.getScheme()) && targetUri.getPath() != null) {
            try {
                java.io.File localFile = new java.io.File(targetUri.getPath());
                targetUri = androidx.core.content.FileProvider.getUriForFile(
                    this,
                    BuildConfig.APPLICATION_ID + ".fileprovider",
                    localFile
                );
                viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Throwable err) {
                Toast.makeText(this, "Não foi possível abrir o arquivo offline no player externo.", Toast.LENGTH_SHORT).show();
                return;
            }
        }
        viewIntent.setDataAndType(targetUri, "video/*");
        viewIntent.putExtra("position", (int) Math.min(Integer.MAX_VALUE, Math.max(0L, resumePosMs)));
        viewIntent.putExtra("title", TextUtils.isEmpty(titleText) ? "Claquet" : titleText);
        viewIntent.putExtra("return_result", true);
        viewIntent.putExtra("secure_uri", true);
        Intent chooser = Intent.createChooser(
            viewIntent,
            TextUtils.isEmpty(titleText) ? "Abrir com player externo" : titleText
        );
        try {
            startActivityForResult(chooser, REQUEST_EXTERNAL_PLAYER);
        } catch (Throwable err) {
            Toast.makeText(this, "Nenhum player externo encontrado.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_EXTERNAL_PLAYER) {
            if (data != null) {
                long extPos = ClaquetPlayerPlugin.extractPositionExtra(data);
                long extDur = ClaquetPlayerPlugin.extractDurationExtra(data);
                if (extDur > 0L) {
                    lastKnownDurationMs = extDur;
                }
                if (extPos >= 0L) {
                    lastKnownPositionMs = extPos;
                    seekToPosition(extPos);
                }
                String endBy = data.getStringExtra("end_by");
                if ("playback_completion".equalsIgnoreCase(endBy)) {
                    playbackCompleted = true;
                    activeEngine = "external";
                    finishWithResult();
                    return;
                }
            }
            playIfPaused();
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        int action = event.getAction();

        if (action == KeyEvent.ACTION_DOWN) {
            switch (keyCode) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    showOsd(false);
                    togglePlayPause();
                    return true;
                case KeyEvent.KEYCODE_MEDIA_PLAY:
                    showOsd(false);
                    playIfPaused();
                    return true;
                case KeyEvent.KEYCODE_MEDIA_PAUSE:
                    showOsd(false);
                    pauseIfPlaying();
                    return true;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                case KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD:
                    showOsd(false);
                    seekRelative(SEEK_STEP_MS);
                    return true;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                case KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD:
                    showOsd(false);
                    seekRelative(-SEEK_STEP_MS);
                    return true;
                case KeyEvent.KEYCODE_BACK:
                case KeyEvent.KEYCODE_ESCAPE:
                case KeyEvent.KEYCODE_BUTTON_B:
                    if (osdVisible) {
                        hideOsd();
                    } else {
                        finishWithResult();
                    }
                    return true;
                case KeyEvent.KEYCODE_DPAD_CENTER:
                case KeyEvent.KEYCODE_ENTER:
                case KeyEvent.KEYCODE_NUMPAD_ENTER:
                case KeyEvent.KEYCODE_BUTTON_A:
                    if (!osdVisible) {
                        showOsd(true);
                        togglePlayPause();
                        return true;
                    }
                    resetOsdHideTimer();
                    break;
                case KeyEvent.KEYCODE_DPAD_LEFT:
                    if (!osdVisible) {
                        showOsd(false);
                        seekRelative(-SEEK_STEP_MS);
                        return true;
                    }
                    resetOsdHideTimer();
                    break;
                case KeyEvent.KEYCODE_DPAD_RIGHT:
                    if (!osdVisible) {
                        showOsd(false);
                        seekRelative(SEEK_STEP_MS);
                        return true;
                    }
                    resetOsdHideTimer();
                    break;
                case KeyEvent.KEYCODE_DPAD_UP:
                case KeyEvent.KEYCODE_DPAD_DOWN:
                    if (!osdVisible) {
                        showOsd(true);
                        return true;
                    }
                    resetOsdHideTimer();
                    break;
                default:
                    break;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        if (ev.getAction() == MotionEvent.ACTION_DOWN && osdVisible) {
            resetOsdHideTimer();
        }
        return super.dispatchTouchEvent(ev);
    }

    @Override
    protected void onPause() {
        super.onPause();
        mainHandler.removeCallbacks(progressPollRunnable);
        getCurrentPositionMs();
        getDurationMs();
        pauseIfPlaying();
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null && vlcVideoLayout != null && vlcViewsDetached) {
            try {
                vlcMediaPlayer.attachViews(vlcVideoLayout, null, true, false);
                vlcViewsDetached = false;
                if (lastKnownPositionMs > 0L) {
                    vlcMediaPlayer.setTime(lastKnownPositionMs);
                }
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (ENGINE_LIBVLC.equals(activeEngine) && vlcMediaPlayer != null && !vlcViewsDetached) {
            try {
                getCurrentPositionMs();
                vlcMediaPlayer.detachViews();
                vlcViewsDetached = true;
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putLong("lastKnownPositionMs", getCurrentPositionMs());
        outState.putString("activeEngine", activeEngine);
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveMode();
        mainHandler.removeCallbacks(progressPollRunnable);
        mainHandler.post(progressPollRunnable);
    }

    @Override
    protected void onDestroy() {
        dismissActiveDialog();
        mainHandler.removeCallbacksAndMessages(null);
        releaseExoPlayer();
        releaseLibVlc();
        if (playbackCompleted && !isLocalStream()) {
            evictPreDownloadIfCompleted();
        }
        super.onDestroy();
    }

    private void dismissActiveDialog() {
        if (activeDialog != null) {
            try {
                if (activeDialog.isShowing()) {
                    activeDialog.dismiss();
                }
            } catch (Throwable ignored) {}
            activeDialog = null;
        }
    }

    @Nullable
    private String findHeaderIgnoreCase(String name) {
        for (Map.Entry<String, String> entry : requestHeaders.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(name)) {
                return entry.getValue();
            }
        }
        return null;
    }

    private void requestVlcAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vlcAudioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                        .build())
                    .setOnAudioFocusChangeListener(vlcAudioFocusListener)
                    .build();
                audioManager.requestAudioFocus(vlcAudioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                    vlcAudioFocusListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                );
            }
        } catch (Throwable ignored) {}
    }

    private void abandonVlcAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vlcAudioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(vlcAudioFocusRequest);
                vlcAudioFocusRequest = null;
            } else {
                audioManager.abandonAudioFocus(vlcAudioFocusListener);
            }
        } catch (Throwable ignored) {}
    }

    private void registerNoisyReceiver() {
        if (!noisyReceiverRegistered) {
            try {
                IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    registerReceiver(noisyAudioReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
                } else {
                    registerReceiver(noisyAudioReceiver, filter);
                }
                noisyReceiverRegistered = true;
            } catch (Throwable ignored) {}
        }
    }

    private void unregisterNoisyReceiver() {
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(noisyAudioReceiver);
            } catch (Throwable ignored) {}
            noisyReceiverRegistered = false;
        }
    }

    private boolean isLocalStream() {
        return streamUrl != null && (streamUrl.startsWith("file://") || streamUrl.startsWith("content://"));
    }

    private void evictPreDownloadIfCompleted() {
        if (cacheEvicted || !playbackCompleted || isLocalStream() || TextUtils.isEmpty(streamUrl)) {
            return;
        }
        cacheEvicted = true;
        final Context appCtx = getApplicationContext();
        final String urlToEvict = streamUrl;
        ClaquetMediaCacheManager.evictUrlAsync(appCtx, urlToEvict);
    }

    private void finishWithResult() {
        if (resultDelivered) {
            finish();
            return;
        }
        resultDelivered = true;
        long pos = getCurrentPositionMs();
        long dur = getDurationMs();
        boolean completed = playbackCompleted || (dur > 0L && pos >= (long) (dur * 0.9));

        Intent resultIntent = new Intent();
        resultIntent.putExtra(RESULT_POSITION_MS, pos);
        resultIntent.putExtra(RESULT_DURATION_MS, dur);
        resultIntent.putExtra(RESULT_COMPLETED, completed);
        resultIntent.putExtra(RESULT_ENGINE_USED, activeEngine);
        resultIntent.putExtra(RESULT_RETURNED_PROGRESS, true);
        setResult(RESULT_OK, resultIntent);
        finish();
    }

    private void applyImmersiveMode() {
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

    private static String buildTrackLabel(@Nullable Format fmt, String fallback) {
        if (fmt == null) return fallback;
        StringBuilder sb = new StringBuilder();
        if (!TextUtils.isEmpty(fmt.label)) {
            sb.append(fmt.label);
        } else if (!TextUtils.isEmpty(fmt.language)) {
            Locale loc = Locale.forLanguageTag(fmt.language);
            String display = loc.getDisplayLanguage(Locale.getDefault());
            sb.append(TextUtils.isEmpty(display) ? fmt.language : display);
        } else {
            sb.append(fallback);
        }
        if (fmt.channelCount > 0) {
            sb.append(" (").append(fmt.channelCount).append("ch)");
        }
        return sb.toString();
    }

    private static String resolveSubtitleMimeType(String url, String explicitMime) {
        if (!TextUtils.isEmpty(explicitMime)) {
            return explicitMime;
        }
        String lower = url != null ? url.toLowerCase(Locale.US) : "";
        if (lower.contains(".vtt")) return MimeTypes.TEXT_VTT;
        if (lower.contains(".ass") || lower.contains(".ssa")) return MimeTypes.TEXT_SSA;
        if (lower.contains(".ttml") || lower.contains(".xml")) return MimeTypes.APPLICATION_TTML;
        return MimeTypes.APPLICATION_SUBRIP;
    }

    private static String formatTime(long ms) {
        long totalSec = Math.max(0L, ms / 1000L);
        long hours = totalSec / 3600L;
        long minutes = (totalSec % 3600L) / 60L;
        long seconds = totalSec % 60L;
        if (hours > 0L) {
            return String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds);
        }
        return String.format(Locale.US, "%02d:%02d", minutes, seconds);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }
}
