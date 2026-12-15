package uk.co.affinitysmartai.macdeckclient;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public final class MainActivity extends Activity implements DeckWebSocketClient.Listener {
    public static final String PREFS = "mac_deck_client_prefs";
    public static final String KEY_AUTO_LAUNCH_BOOT = "auto_launch_boot";

    private static final String KEY_HOST = "mac_host";
    private static final String KEY_PORT = "mac_port";
    private static final String KEY_PREFER_USB = "prefer_usb";
    private static final String KEY_KEEP_AWAKE = "keep_awake";
    private static final String KEY_TOKEN = "pairing_token";
    private static final String KEY_CLIENT_ID = "client_id";
    private static final String KEY_BRIGHTNESS = "screen_brightness";
    private static final String KEY_PROFILES = "mac_profiles_json";

    private static final String DEFAULT_HOST = "192.168.0.229";
    private static final int DEFAULT_PORT = 8191;
    private static final String APP_VERSION = "2.2.2";

    private final Handler uiHandler = new Handler(Looper.getMainLooper());

    private FrameLayout rootLayout;
    private DeckGridView gridView;
    private DeckWebSocketClient wsClient;

    // Top-right status pill (tap opens Quick Control Bar; long-press opens Settings)
    private LinearLayout statusPill;
    private View statusDot;
    private TextView statusPillText;
    private TextView micMutedBadge;

    // Bottom page dots + fading page pill + action toast
    private LinearLayout pageDotsBar;
    private TextView toastPill;
    private final Runnable hideToastRunnable = () -> {
        if (toastPill != null) {
            toastPill.animate().alpha(0f).setDuration(220).withEndAction(() -> toastPill.setVisibility(View.GONE)).start();
        }
    };

    // Alexa-style voice glow + live caption + interrupt button
    private VoiceGlowBarView voiceGlowBar;
    private LinearLayout voiceCaptionPill;
    private TextView voiceCaptionText;
    private Button voiceStopBtn;

    // Pull-down Quick Control Bar
    private FrameLayout quickBarBackdrop;
    private SeekBar macVolumeSeek;
    private TextView macVolumeValue;
    private SeekBar brightnessSeek;
    private TextView brightnessValue;
    private Button quickMicPauseBtn;
    private Button quickUpdateBtn;
    private boolean updatingVolumeSlider = false;

    // Ambient Desk Dashboard
    private AmbientOverlayView ambientOverlay;

    // Ringing Timer Full-Screen Alert
    private FrameLayout timerAlertOverlay;
    private TextView timerAlertLabel;

    // Offline / Connecting Overlay
    private FrameLayout offlineOverlay;
    private TextView offlineStatusText;
    private TextView offlineDeviceIpText;
    private Button findMacOverlayBtn;

    private DeckWebSocketClient.ConnectionState currentState = DeckWebSocketClient.ConnectionState.CONNECTING;
    private String currentPageName = "home";
    private int currentPageIndex = 0;
    private int pendingSlideDir = 0;
    private int ambientTimeoutSec = 300;
    private String serverApkVersion = "";
    private boolean serverApkAvailable = false;
    private boolean voicePaused = false;
    private boolean scanInProgress = false;
    private boolean updateInProgress = false;

    private final Runnable idleToAmbientRunnable = () -> {
        if (ambientTimeoutSec > 0 && wsClient != null && wsClient.isConnected()
            && !ambientOverlay.isShowing()
            && quickBarBackdrop.getVisibility() != View.VISIBLE
            && timerAlertOverlay.getVisibility() != View.VISIBLE) {
            enterAmbientMode();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        ensureClientId(sp);
        applyKeepAwakeFlag(sp.getBoolean(KEY_KEEP_AWAKE, true));
        applySavedBrightness(sp.getFloat(KEY_BRIGHTNESS, -1f));
        applyImmersiveMode();

        rootLayout = new FrameLayout(this);
        applyDeckTheme("obsidian");

        // 1. Main responsive Deck Grid
        gridView = new DeckGridView(this);
        gridView.setTileListener(new DeckGridView.TileListener() {
            @Override
            public void onTileTap(int row, int col) {
                resetIdleTimer();
                if (wsClient != null && wsClient.isConnected()) {
                    wsClient.sendButtonPress(row, col);
                }
            }

            @Override
            public void onTileLongPress(int row, int col) {
                resetIdleTimer();
                if (wsClient != null && wsClient.isConnected()) {
                    wsClient.sendButtonLongPress(row, col);
                }
            }

            @Override
            public void onSwipeNextPage() {
                resetIdleTimer();
                if (wsClient != null && wsClient.isConnected()) {
                    pendingSlideDir = 1;
                    wsClient.sendPageNext();
                }
            }

            @Override
            public void onSwipePrevPage() {
                resetIdleTimer();
                if (wsClient != null && wsClient.isConnected()) {
                    pendingSlideDir = -1;
                    wsClient.sendPagePrev();
                }
            }

            @Override
            public void onPullDownQuickBar() {
                resetIdleTimer();
                showQuickBar();
            }

            @Override
            public void onUserInteraction() {
                resetIdleTimer();
            }
        });
        rootLayout.addView(gridView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // 2. Bottom page indicator dots
        pageDotsBar = new LinearLayout(this);
        pageDotsBar.setOrientation(LinearLayout.HORIZONTAL);
        pageDotsBar.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams dotsLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        dotsLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        dotsLp.bottomMargin = dp(6);
        rootLayout.addView(pageDotsBar, dotsLp);

        // 3. Action confirmation toast pill
        toastPill = new TextView(this);
        toastPill.setTextColor(Color.WHITE);
        toastPill.setTextSize(12);
        toastPill.setTypeface(Typeface.DEFAULT_BOLD);
        toastPill.setPadding(dp(14), dp(6), dp(14), dp(6));
        toastPill.setVisibility(View.GONE);
        toastPill.setAlpha(0f);
        FrameLayout.LayoutParams toastLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        toastLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        toastLp.bottomMargin = dp(26);
        rootLayout.addView(toastPill, toastLp);

        // 4. Ambient Desk Clock & Now Playing overlay
        ambientOverlay = new AmbientOverlayView(this);
        ambientOverlay.setListener(new AmbientOverlayView.Listener() {
            @Override
            public void onDismissAmbient() {
                exitAmbientMode();
            }

            @Override
            public void onMediaControl(String cmd) {
                if (wsClient != null && wsClient.isConnected()) {
                    wsClient.sendMediaCmd(cmd);
                }
            }
        });
        rootLayout.addView(ambientOverlay, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // 5. Alexa-style bottom Voice Glow Bar + Live Caption Pill (renders above both Deck & Ambient!)
        voiceGlowBar = new VoiceGlowBarView(this);
        FrameLayout.LayoutParams glowLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            dp(18)
        );
        glowLp.gravity = Gravity.BOTTOM;
        rootLayout.addView(voiceGlowBar, glowLp);

        voiceCaptionPill = buildVoiceCaptionPill();
        FrameLayout.LayoutParams capLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        capLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        capLp.bottomMargin = dp(20);
        rootLayout.addView(voiceCaptionPill, capLp);

        // 6. Pull-down Quick Control Bar
        quickBarBackdrop = buildQuickControlBar();
        rootLayout.addView(quickBarBackdrop, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // 7. Ringing Voice Timer Alert
        timerAlertOverlay = buildTimerAlertOverlay();
        rootLayout.addView(timerAlertOverlay, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // 8. Offline / Connecting Overlay
        offlineOverlay = buildOfflineOverlay();
        rootLayout.addView(offlineOverlay, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // 9. Top-right Status Pill (tap = Quick Bar, long-press = Settings)
        statusPill = buildStatusPill();
        FrameLayout.LayoutParams pillLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        pillLp.gravity = Gravity.TOP | Gravity.END;
        pillLp.topMargin = dp(8);
        pillLp.rightMargin = dp(10);
        rootLayout.addView(statusPill, pillLp);

        setContentView(rootLayout);

        wsClient = new DeckWebSocketClient(this);
        configureClientFromPrefs();
        wsClient.start();
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveMode();
        if (ambientOverlay != null && ambientOverlay.isShowing()) {
            ambientOverlay.onHostResume();
        } else {
            resetIdleTimer();
        }
        if (wsClient != null && !wsClient.isConnected()) {
            wsClient.reconnectNow();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    @Override
    protected void onDestroy() {
        uiHandler.removeCallbacksAndMessages(null);
        if (ambientOverlay != null) {
            ambientOverlay.hideAmbient();
        }
        if (wsClient != null) {
            wsClient.destroy();
            wsClient = null;
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveMode() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        );
    }

    private void applyKeepAwakeFlag(boolean keepAwake) {
        if (keepAwake) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    private void applySavedBrightness(float brightness) {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (brightness >= 0.05f && brightness <= 1.0f) {
            lp.screenBrightness = brightness;
        } else {
            lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        }
        getWindow().setAttributes(lp);
    }

    private void applyDeckTheme(String theme) {
        String t = theme == null ? "obsidian" : theme.toLowerCase(Locale.US);
        if ("midnight".equals(t)) {
            GradientDrawable gd = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[] { Color.parseColor("#0B132B"), Color.parseColor("#111936"), Color.parseColor("#080D1A") }
            );
            rootLayout.setBackground(gd);
        } else if ("carbon".equals(t)) {
            GradientDrawable gd = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[] { Color.parseColor("#181C26"), Color.parseColor("#0D1016") }
            );
            rootLayout.setBackground(gd);
        } else if ("aurora".equals(t)) {
            GradientDrawable gd = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[] { Color.parseColor("#0A2540"), Color.parseColor("#0B1120"), Color.parseColor("#1E1238") }
            );
            rootLayout.setBackground(gd);
        } else {
            rootLayout.setBackgroundColor(Color.parseColor("#090B0F"));
        }
    }

    private void resetIdleTimer() {
        uiHandler.removeCallbacks(idleToAmbientRunnable);
        if (ambientTimeoutSec > 0) {
            uiHandler.postDelayed(idleToAmbientRunnable, ambientTimeoutSec * 1000L);
        }
    }

    private void enterAmbientMode() {
        hideQuickBar();
        if (wsClient != null && wsClient.isConnected()) {
            wsClient.sendRequestAmbient();
        }
        ambientOverlay.showAmbient();
    }

    private void exitAmbientMode() {
        ambientOverlay.hideAmbient();
        resetIdleTimer();
    }

    private String ensureClientId(SharedPreferences sp) {
        String existing = sp.getString(KEY_CLIENT_ID, null);
        if (existing != null && !existing.isEmpty()) return existing;
        String generated = "macdeck-android-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        sp.edit().putString(KEY_CLIENT_ID, generated).apply();
        return generated;
    }

    private void configureClientFromPrefs() {
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String host = sp.getString(KEY_HOST, DEFAULT_HOST);
        int port = sp.getInt(KEY_PORT, DEFAULT_PORT);
        boolean preferUsb = sp.getBoolean(KEY_PREFER_USB, true);
        String token = sp.getString(KEY_TOKEN, "");
        String clientId = ensureClientId(sp);
        wsClient.configure(host, port, preferUsb, clientId, token);
    }

    private LinearLayout buildStatusPill() {
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(9), dp(5), dp(9), dp(5));

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0x9911151E);
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), 0x44FFFFFF);
        pill.setBackground(bg);

        statusDot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dotLp.rightMargin = dp(6);
        statusDot.setLayoutParams(dotLp);
        setDotColor(Color.parseColor("#F59E0B"));
        pill.addView(statusDot);

        statusPillText = new TextView(this);
        statusPillText.setText("Connecting");
        statusPillText.setTextColor(0xDDF1F5F9);
        statusPillText.setTextSize(11);
        statusPillText.setTypeface(Typeface.DEFAULT_BOLD);
        pill.addView(statusPillText);

        micMutedBadge = new TextView(this);
        micMutedBadge.setText(" · MIC OFF");
        micMutedBadge.setTextColor(Color.parseColor("#F87171"));
        micMutedBadge.setTextSize(10);
        micMutedBadge.setTypeface(Typeface.DEFAULT_BOLD);
        micMutedBadge.setVisibility(View.GONE);
        pill.addView(micMutedBadge);

        pill.setOnClickListener(v -> {
            resetIdleTimer();
            if (wsClient != null && wsClient.isConnected()) {
                showQuickBar();
            } else {
                showSettingsDialog();
            }
        });
        pill.setOnLongClickListener(v -> {
            showSettingsDialog();
            return true;
        });
        return pill;
    }

    private LinearLayout buildVoiceCaptionPill() {
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(14), dp(7), dp(10), dp(7));
        pill.setVisibility(View.GONE);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xE6111827);
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(1), 0x8838BDF8);
        pill.setBackground(bg);

        voiceCaptionText = new TextView(this);
        voiceCaptionText.setTextColor(Color.WHITE);
        voiceCaptionText.setTextSize(13);
        voiceCaptionText.setSingleLine(true);
        voiceCaptionText.setEllipsize(TextUtils.TruncateAt.END);
        voiceCaptionText.setMaxWidth(Math.round(getResources().getDisplayMetrics().widthPixels * 0.66f));
        pill.addView(voiceCaptionText);

        voiceStopBtn = createActionButton("Stop", "#DC2626");
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            dp(28)
        );
        stLp.leftMargin = dp(10);
        voiceStopBtn.setLayoutParams(stLp);
        voiceStopBtn.setPadding(dp(12), 0, dp(12), 0);
        voiceStopBtn.setTextSize(11);
        voiceStopBtn.setVisibility(View.GONE);
        voiceStopBtn.setOnClickListener(v -> {
            if (wsClient != null && wsClient.isConnected()) {
                wsClient.sendVoiceAction("stop");
            }
        });
        pill.addView(voiceStopBtn);

        return pill;
    }

    private FrameLayout buildQuickControlBar() {
        FrameLayout backdrop = new FrameLayout(this);
        backdrop.setBackgroundColor(0xA6000000);
        backdrop.setVisibility(View.GONE);
        backdrop.setClickable(true);
        backdrop.setOnClickListener(v -> hideQuickBar());

        LinearLayout sheet = new LinearLayout(this);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setPadding(dp(20), dp(14), dp(20), dp(14));
        sheet.setClickable(true);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#131926"));
        bg.setCornerRadii(new float[] { 0, 0, 0, 0, dp(18), dp(18), dp(18), dp(18) });
        bg.setStroke(dp(1), Color.parseColor("#2A364F"));
        sheet.setBackground(bg);

        // Row 1: Mac Volume slider + Mute
        LinearLayout volRow = new LinearLayout(this);
        volRow.setOrientation(LinearLayout.HORIZONTAL);
        volRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView volLabel = new TextView(this);
        volLabel.setText("Mac Volume");
        volLabel.setTextColor(Color.parseColor("#CBD5E1"));
        volLabel.setTextSize(13);
        volLabel.setTypeface(Typeface.DEFAULT_BOLD);
        volLabel.setWidth(dp(98));
        volRow.addView(volLabel);

        macVolumeSeek = new SeekBar(this);
        macVolumeSeek.setMax(100);
        macVolumeSeek.setProgress(50);
        macVolumeSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                macVolumeValue.setText(progress + "%");
                if (fromUser && !updatingVolumeSlider && wsClient != null && wsClient.isConnected()) {
                    wsClient.sendSetVolume(progress);
                }
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {}
        });
        volRow.addView(macVolumeSeek, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        macVolumeValue = new TextView(this);
        macVolumeValue.setText("50%");
        macVolumeValue.setTextColor(Color.WHITE);
        macVolumeValue.setTextSize(12);
        macVolumeValue.setWidth(dp(44));
        macVolumeValue.setGravity(Gravity.END);
        volRow.addView(macVolumeValue);

        Button muteBtn = createActionButton("Mute", "#B91C1C");
        LinearLayout.LayoutParams mLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(32));
        mLp.leftMargin = dp(8);
        muteBtn.setLayoutParams(mLp);
        muteBtn.setPadding(dp(12), 0, dp(12), 0);
        muteBtn.setTextSize(12);
        muteBtn.setOnClickListener(v -> {
            if (wsClient != null && wsClient.isConnected()) {
                wsClient.sendMediaCmd("mute");
            }
        });
        volRow.addView(muteBtn);
        sheet.addView(volRow);

        // Row 2: Echo Show 5 Screen Brightness slider
        LinearLayout brRow = new LinearLayout(this);
        brRow.setOrientation(LinearLayout.HORIZONTAL);
        brRow.setGravity(Gravity.CENTER_VERTICAL);
        brRow.setPadding(0, dp(8), 0, dp(12));

        TextView brLabel = new TextView(this);
        brLabel.setText("Brightness");
        brLabel.setTextColor(Color.parseColor("#CBD5E1"));
        brLabel.setTextSize(13);
        brLabel.setTypeface(Typeface.DEFAULT_BOLD);
        brLabel.setWidth(dp(98));
        brRow.addView(brLabel);

        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        float savedBr = sp.getFloat(KEY_BRIGHTNESS, 0.8f);
        int initBrPct = Math.max(5, Math.min(100, Math.round((savedBr > 0 ? savedBr : 0.8f) * 100f)));

        brightnessSeek = new SeekBar(this);
        brightnessSeek.setMax(95); // 5..100
        brightnessSeek.setProgress(initBrPct - 5);
        brightnessSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                int pct = progress + 5;
                brightnessValue.setText(pct + "%");
                if (fromUser) {
                    float f = pct / 100f;
                    applySavedBrightness(f);
                    sp.edit().putFloat(KEY_BRIGHTNESS, f).apply();
                }
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {}
        });
        brRow.addView(brightnessSeek, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        brightnessValue = new TextView(this);
        brightnessValue.setText(initBrPct + "%");
        brightnessValue.setTextColor(Color.WHITE);
        brightnessValue.setTextSize(12);
        brightnessValue.setWidth(dp(44));
        brightnessValue.setGravity(Gravity.END);
        brRow.addView(brightnessValue);
        sheet.addView(brRow);

        // Row 3: Quick action chips
        LinearLayout chipRow = new LinearLayout(this);
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setGravity(Gravity.CENTER);

        Button pttBtn = createActionButton("Push to Talk", "#0A84FF");
        pttBtn.setOnClickListener(v -> {
            hideQuickBar();
            if (wsClient != null && wsClient.isConnected()) wsClient.sendVoiceAction("listen");
        });
        chipRow.addView(pttBtn);

        quickMicPauseBtn = createActionButton("Pause Mic", "#D97706");
        addChipMargin(quickMicPauseBtn);
        quickMicPauseBtn.setOnClickListener(v -> {
            if (wsClient != null && wsClient.isConnected()) wsClient.sendVoiceAction("pause");
        });
        chipRow.addView(quickMicPauseBtn);

        Button ambientBtn = createActionButton("Ambient Clock", "#4F46E5");
        addChipMargin(ambientBtn);
        ambientBtn.setOnClickListener(v -> enterAmbientMode());
        chipRow.addView(ambientBtn);

        Button macsBtn = createActionButton("Switch Mac", "#2B3447");
        addChipMargin(macsBtn);
        macsBtn.setOnClickListener(v -> {
            hideQuickBar();
            showMacSwitcherDialog();
        });
        chipRow.addView(macsBtn);

        quickUpdateBtn = createActionButton("Update APK", "#16A34A");
        addChipMargin(quickUpdateBtn);
        quickUpdateBtn.setVisibility(View.GONE);
        quickUpdateBtn.setOnClickListener(v -> triggerOtaUpdate());
        chipRow.addView(quickUpdateBtn);

        Button settingsBtn = createActionButton("Settings", "#334155");
        addChipMargin(settingsBtn);
        settingsBtn.setOnClickListener(v -> {
            hideQuickBar();
            showSettingsDialog();
        });
        chipRow.addView(settingsBtn);

        sheet.addView(chipRow);

        FrameLayout.LayoutParams sheetLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        sheetLp.gravity = Gravity.TOP;
        backdrop.addView(sheet, sheetLp);

        return backdrop;
    }

    private void addChipMargin(View v) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.leftMargin = dp(8);
        v.setLayoutParams(lp);
    }

    private void showQuickBar() {
        if (wsClient != null && wsClient.isConnected()) {
            wsClient.sendRequestAmbient();
        }
        boolean hasUpdate = serverApkAvailable && DeckModels.isNewerVersion(serverApkVersion, APP_VERSION);
        quickUpdateBtn.setVisibility(hasUpdate ? View.VISIBLE : View.GONE);
        if (hasUpdate) {
            quickUpdateBtn.setText("Update v" + serverApkVersion);
        }
        quickMicPauseBtn.setText(voicePaused ? "Resume Mic" : "Pause Mic");
        quickBarBackdrop.setVisibility(View.VISIBLE);
    }

    private void hideQuickBar() {
        quickBarBackdrop.setVisibility(View.GONE);
        resetIdleTimer();
    }

    private FrameLayout buildTimerAlertOverlay() {
        FrameLayout overlay = new FrameLayout(this);
        overlay.setBackgroundColor(0xEB0B0F1A);
        overlay.setVisibility(View.GONE);
        overlay.setClickable(true);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(36), dp(26), dp(36), dp(26));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#172033"));
        bg.setCornerRadius(dp(22));
        bg.setStroke(dp(2), Color.parseColor("#38BDF8"));
        card.setBackground(bg);

        TextView icon = new TextView(this);
        icon.setText("⏱ TIMER COMPLETE");
        icon.setTextColor(Color.parseColor("#38BDF8"));
        icon.setTextSize(14);
        icon.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(icon);

        timerAlertLabel = new TextView(this);
        timerAlertLabel.setText("Time's up!");
        timerAlertLabel.setTextColor(Color.WHITE);
        timerAlertLabel.setTextSize(32);
        timerAlertLabel.setTypeface(Typeface.DEFAULT_BOLD);
        timerAlertLabel.setPadding(0, dp(8), 0, dp(20));
        card.addView(timerAlertLabel);

        Button dismissBtn = createActionButton("Dismiss Timer", "#0A84FF");
        dismissBtn.setTextSize(16);
        dismissBtn.setPadding(dp(32), dp(12), dp(32), dp(12));
        dismissBtn.setOnClickListener(v -> {
            timerAlertOverlay.setVisibility(View.GONE);
            if (wsClient != null && wsClient.isConnected()) {
                wsClient.sendVoiceAction("dismiss_timer");
            }
        });
        card.addView(dismissBtn);

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        lp.gravity = Gravity.CENTER;
        overlay.addView(card, lp);
        return overlay;
    }

    private FrameLayout buildOfflineOverlay() {
        FrameLayout backdrop = new FrameLayout(this);
        backdrop.setBackgroundColor(0xE6090B0F);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(28), dp(22), dp(28), dp(22));

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#131823"));
        cardBg.setCornerRadius(dp(18));
        cardBg.setStroke(dp(1), Color.parseColor("#253046"));
        card.setBackground(cardBg);

        TextView title = new TextView(this);
        title.setText("Mac Deck");
        title.setTextColor(Color.WHITE);
        title.setTextSize(24);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Native Client v" + APP_VERSION + " for Mac Deck Studio");
        subtitle.setTextColor(Color.parseColor("#8B98B0"));
        subtitle.setTextSize(13);
        subtitle.setPadding(0, dp(2), 0, dp(14));
        card.addView(subtitle);

        offlineStatusText = new TextView(this);
        offlineStatusText.setText("Connecting to Mac Deck Studio...");
        offlineStatusText.setTextColor(Color.parseColor("#E2E8F0"));
        offlineStatusText.setTextSize(14);
        offlineStatusText.setGravity(Gravity.CENTER);
        offlineStatusText.setPadding(dp(8), 0, dp(8), dp(14));
        card.addView(offlineStatusText);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        findMacOverlayBtn = createActionButton("Find Mac on Wi-Fi", "#0A84FF");
        findMacOverlayBtn.setOnClickListener(v -> runLanDiscovery(null, null, null));
        btnRow.addView(findMacOverlayBtn);

        Button settingsBtn = createActionButton("Settings", "#2B3447");
        addChipMargin(settingsBtn);
        settingsBtn.setOnClickListener(v -> showSettingsDialog());
        btnRow.addView(settingsBtn);

        Button retryBtn = createActionButton("Reconnect", "#16A34A");
        addChipMargin(retryBtn);
        retryBtn.setOnClickListener(v -> {
            if (wsClient != null) wsClient.reconnectNow();
        });
        btnRow.addView(retryBtn);

        card.addView(btnRow);

        offlineDeviceIpText = new TextView(this);
        String myIp = DeckWebSocketClient.getLocalDeviceIp();
        offlineDeviceIpText.setText("Device IP: " + (myIp != null ? myIp : "Unavailable") + "  •  Swipe left/right for pages  •  Swipe down for controls");
        offlineDeviceIpText.setTextColor(Color.parseColor("#64748B"));
        offlineDeviceIpText.setTextSize(11);
        offlineDeviceIpText.setPadding(0, dp(14), 0, 0);
        card.addView(offlineDeviceIpText);

        int cardWidth = Math.min(dp(540), Math.round(getResources().getDisplayMetrics().widthPixels * 0.88f));
        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
            cardWidth,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        cardLp.gravity = Gravity.CENTER;
        backdrop.addView(card, cardLp);

        return backdrop;
    }

    private Button createActionButton(String label, String hexBg) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(13);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setPadding(dp(14), dp(8), dp(14), dp(8));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(hexBg));
        bg.setCornerRadius(dp(10));
        b.setBackground(bg);
        return b;
    }

    private void setDotColor(int color) {
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL);
        dot.setColor(color);
        statusDot.setBackground(dot);
    }

    private void renderPageDots(List<String> pages, int activeIdx) {
        pageDotsBar.removeAllViews();
        if (pages == null || pages.size() <= 1) {
            pageDotsBar.setVisibility(View.GONE);
            return;
        }
        pageDotsBar.setVisibility(View.VISIBLE);
        for (int i = 0; i < pages.size(); i++) {
            final String pageName = pages.get(i);
            boolean active = (i == activeIdx);
            View dot = new View(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(active ? dp(18) : dp(6), dp(6));
            lp.leftMargin = dp(4);
            lp.rightMargin = dp(4);
            dot.setLayoutParams(lp);
            GradientDrawable gd = new GradientDrawable();
            gd.setCornerRadius(dp(3));
            gd.setColor(active ? Color.parseColor("#E2E8F0") : 0x5594A3B8);
            dot.setBackground(gd);
            dot.setOnClickListener(v -> {
                resetIdleTimer();
                if (wsClient != null && wsClient.isConnected()) {
                    pendingSlideDir = (pages.indexOf(pageName) >= currentPageIndex) ? 1 : -1;
                    wsClient.sendSetPage(pageName);
                }
            });
            pageDotsBar.addView(dot);
        }
    }

    private void showDeckToast(String msg, boolean isError) {
        if (msg == null || msg.isEmpty()) return;
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(isError ? 0xE67F1D1D : 0xE6131A26);
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), isError ? Color.parseColor("#EF4444") : 0x5538BDF8);
        toastPill.setBackground(bg);
        toastPill.setText(msg);
        toastPill.setVisibility(View.VISIBLE);
        toastPill.animate().alpha(1f).setDuration(120).start();
        uiHandler.removeCallbacks(hideToastRunnable);
        uiHandler.postDelayed(hideToastRunnable, isError ? 3400L : 2000L);
    }

    @Override
    public void onStateChanged(DeckWebSocketClient.ConnectionState state, String statusText, String connectedHost) {
        runOnUiThread(() -> {
            currentState = state;
            String myIp = DeckWebSocketClient.getLocalDeviceIp();
            offlineDeviceIpText.setText("Device IP: " + (myIp != null ? myIp : "Unavailable") + "  •  Swipe left/right for pages  •  Swipe down for controls");

            if (state == DeckWebSocketClient.ConnectionState.CONNECTED_USB) {
                setDotColor(Color.parseColor("#22C55E"));
                statusPillText.setText("USB");
                statusPill.setAlpha(0.60f);
                offlineOverlay.setVisibility(View.GONE);
                gridView.setAlpha(1f);
                resetIdleTimer();
            } else if (state == DeckWebSocketClient.ConnectionState.CONNECTED_WIFI) {
                setDotColor(Color.parseColor("#3B82F6"));
                statusPillText.setText("Wi-Fi");
                statusPill.setAlpha(0.60f);
                offlineOverlay.setVisibility(View.GONE);
                gridView.setAlpha(1f);
                resetIdleTimer();
            } else if (state == DeckWebSocketClient.ConnectionState.BLOCKED_403
                || state == DeckWebSocketClient.ConnectionState.UNAUTHORIZED) {
                setDotColor(Color.parseColor("#EF4444"));
                statusPillText.setText(state == DeckWebSocketClient.ConnectionState.BLOCKED_403 ? "Blocked" : "Auth");
                statusPill.setAlpha(1f);
                offlineStatusText.setText(statusText);
                offlineOverlay.setVisibility(View.VISIBLE);
                voiceGlowBar.setMode(VoiceGlowBarView.Mode.HIDDEN);
            } else if (state == DeckWebSocketClient.ConnectionState.CONNECTING) {
                setDotColor(Color.parseColor("#F59E0B"));
                statusPillText.setText("Connecting");
                statusPill.setAlpha(0.95f);
                offlineStatusText.setText(statusText);
                if (!gridView.hasRenderedButtons()) {
                    offlineOverlay.setVisibility(View.VISIBLE);
                } else {
                    gridView.setAlpha(0.65f);
                }
            } else {
                setDotColor(Color.parseColor("#EF4444"));
                statusPillText.setText("Offline");
                statusPill.setAlpha(1f);
                offlineStatusText.setText(statusText);
                offlineOverlay.setVisibility(View.VISIBLE);
                voiceGlowBar.setMode(VoiceGlowBarView.Mode.HIDDEN);
            }
        });
    }

    @Override
    public void onConfigReceived(DeckModels.GridConfig config) {
        runOnUiThread(() -> {
            gridView.setGridConfig(config);
            applyDeckTheme(config.theme);
            ambientTimeoutSec = config.ambientTimeoutSec;
            serverApkVersion = config.clientApkVersion;
            serverApkAvailable = config.clientApkAvailable;
            if (!config.pages.isEmpty()) {
                renderPageDots(config.pages, config.pages.indexOf(config.currentPage));
            }
            resetIdleTimer();
        });
    }

    @Override
    public void onButtonsReceived(DeckModels.PagePayload payload) {
        runOnUiThread(() -> {
            boolean pageChanged = !payload.currentPage.equals(currentPageName);
            int slideDir = pageChanged ? pendingSlideDir : 0;
            pendingSlideDir = 0;
            currentPageName = payload.currentPage;
            currentPageIndex = payload.pageIndex;

            gridView.setButtons(payload.buttons, slideDir);
            gridView.setAlpha(1f);
            renderPageDots(payload.pages, payload.pageIndex);

            if (pageChanged) {
                if (ambientOverlay.isShowing()) {
                    exitAmbientMode();
                }
                String pretty = "__pages__".equals(payload.currentPage)
                    ? "All Pages"
                    : payload.currentPage.substring(0, 1).toUpperCase(Locale.US) + payload.currentPage.substring(1);
                showDeckToast(pretty, false);
            }
            if (currentState == DeckWebSocketClient.ConnectionState.CONNECTED_USB
                || currentState == DeckWebSocketClient.ConnectionState.CONNECTED_WIFI) {
                offlineOverlay.setVisibility(View.GONE);
            }
        });
    }

    @Override
    public void onVoiceStateReceived(DeckModels.VoiceState vs) {
        runOnUiThread(() -> {
            if (vs == null) return;
            voicePaused = vs.paused || "paused".equals(vs.state);
            micMutedBadge.setVisibility(voicePaused ? View.VISIBLE : View.GONE);
            if (quickMicPauseBtn != null) {
                quickMicPauseBtn.setText(voicePaused ? "Resume Mic" : "Pause Mic");
            }
            ambientOverlay.updateTimers(vs.timers);

            if (vs.ringingTimerId != null && !vs.ringingTimerId.isEmpty()) {
                timerAlertLabel.setText(vs.ringingTimerLabel != null && !vs.ringingTimerLabel.isEmpty() ? vs.ringingTimerLabel : "Time's up!");
                timerAlertOverlay.setVisibility(View.VISIBLE);
            } else {
                timerAlertOverlay.setVisibility(View.GONE);
            }

            if ("awake".equals(vs.state)) {
                voiceGlowBar.setMode(VoiceGlowBarView.Mode.AWAKE);
                String text = !vs.heard.isEmpty() ? ("“" + vs.heard + "”") : "Listening...";
                voiceCaptionText.setText(text);
                voiceStopBtn.setVisibility(View.GONE);
                voiceCaptionPill.setVisibility(View.VISIBLE);
            } else if ("speaking".equals(vs.state)) {
                voiceGlowBar.setMode(VoiceGlowBarView.Mode.SPEAKING);
                String text = !vs.reply.isEmpty() ? vs.reply : "Speaking...";
                voiceCaptionText.setText(text);
                voiceStopBtn.setVisibility(View.VISIBLE);
                voiceCaptionPill.setVisibility(View.VISIBLE);
            } else {
                voiceGlowBar.setMode(VoiceGlowBarView.Mode.HIDDEN);
                voiceCaptionPill.setVisibility(View.GONE);
            }
        });
    }

    @Override
    public void onAmbientStateReceived(DeckModels.AmbientState amb) {
        runOnUiThread(() -> {
            if (amb == null) return;
            ambientOverlay.updateState(amb);
            if (macVolumeSeek != null) {
                updatingVolumeSlider = true;
                macVolumeSeek.setProgress(amb.volume);
                macVolumeValue.setText(amb.muted ? "Mute" : (amb.volume + "%"));
                updatingVolumeSlider = false;
            }
        });
    }

    @Override
    public void onToastReceived(String message, boolean isError) {
        runOnUiThread(() -> showDeckToast(message, isError));
    }

    @Override
    public void onEnterAmbientRequested() {
        runOnUiThread(this::enterAmbientMode);
    }

    private void triggerOtaUpdate() {
        if (updateInProgress || wsClient == null || !wsClient.isConnected()) return;
        String host = wsClient.getActiveHost();
        if (host == null || host.isEmpty()) return;
        updateInProgress = true;
        quickUpdateBtn.setText("Downloading...");
        quickUpdateBtn.setEnabled(false);

        DeckWebSocketClient.downloadClientApk(this, host, wsClient.getPort(), (apkFile, err) -> runOnUiThread(() -> {
            updateInProgress = false;
            quickUpdateBtn.setEnabled(true);
            quickUpdateBtn.setText("Update v" + serverApkVersion);
            if (apkFile == null) {
                showDeckToast("Update failed: " + err, true);
                return;
            }
            hideQuickBar();
            try {
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(ApkFileProvider.APK_URI, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(install);
            } catch (Exception e) {
                showDeckToast("Could not launch installer", true);
            }
        }));
    }

    private List<DeckModels.MacProfile> loadProfiles() {
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        List<DeckModels.MacProfile> out = new ArrayList<>();
        String raw = sp.getString(KEY_PROFILES, "");
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null) continue;
                    String h = o.optString("host", "").trim();
                    if (!h.isEmpty()) {
                        out.add(new DeckModels.MacProfile(
                            o.optString("name", h),
                            h,
                            o.optInt("port", DEFAULT_PORT),
                            o.optString("token", "")
                        ));
                    }
                }
            } catch (Exception ignored) {}
        }
        String curHost = sp.getString(KEY_HOST, DEFAULT_HOST);
        int curPort = sp.getInt(KEY_PORT, DEFAULT_PORT);
        String curTok = sp.getString(KEY_TOKEN, "");
        if (curHost != null && !curHost.trim().isEmpty()) {
            boolean exists = false;
            for (DeckModels.MacProfile p : out) {
                if (p.host.equals(curHost.trim()) && p.port == curPort) {
                    exists = true;
                    break;
                }
            }
            if (!exists) {
                out.add(0, new DeckModels.MacProfile("Current Mac (" + curHost.trim() + ")", curHost.trim(), curPort, curTok));
            }
        }
        return out;
    }

    private void saveProfiles(List<DeckModels.MacProfile> profiles) {
        JSONArray arr = new JSONArray();
        for (DeckModels.MacProfile p : profiles) {
            try {
                JSONObject o = new JSONObject();
                o.put("name", p.name);
                o.put("host", p.host);
                o.put("port", p.port);
                o.put("token", p.token);
                arr.put(o);
            } catch (Exception ignored) {}
        }
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_PROFILES, arr.toString()).apply();
    }

    private void upsertProfile(String name, String host, int port, String token) {
        if (host == null || host.trim().isEmpty() || "127.0.0.1".equals(host.trim())) return;
        List<DeckModels.MacProfile> list = loadProfiles();
        String cleanHost = host.trim();
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).host.equals(cleanHost) && list.get(i).port == port) {
                list.remove(i);
                break;
            }
        }
        list.add(0, new DeckModels.MacProfile(name, cleanHost, port, token));
        while (list.size() > 6) list.remove(list.size() - 1);
        saveProfiles(list);
    }

    private void showMacSwitcherDialog() {
        List<DeckModels.MacProfile> profiles = loadProfiles();
        String[] labels = new String[profiles.size() + 1];
        for (int i = 0; i < profiles.size(); i++) {
            DeckModels.MacProfile p = profiles.get(i);
            labels[i] = p.name + " — " + p.host + ":" + p.port;
        }
        labels[profiles.size()] = "+ Add / Scan Another Mac...";

        AlertDialog dlg = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Switch Mac")
            .setItems(labels, (d, which) -> {
                if (which == profiles.size()) {
                    showSettingsDialog();
                    return;
                }
                DeckModels.MacProfile chosen = profiles.get(which);
                getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                    .putString(KEY_HOST, chosen.host)
                    .putInt(KEY_PORT, chosen.port)
                    .putString(KEY_TOKEN, chosen.token)
                    .apply();
                configureClientFromPrefs();
                if (wsClient != null) wsClient.reconnectNow();
                showDeckToast("Switching to " + chosen.name, false);
            })
            .setNegativeButton("Cancel", null)
            .create();
        dlg.setOnDismissListener(d -> applyImmersiveMode());
        dlg.show();
    }

    private void runLanDiscovery(EditText targetHostInput, EditText targetPortInput, Button triggerBtn) {
        if (scanInProgress) return;
        scanInProgress = true;
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        int port = sp.getInt(KEY_PORT, DEFAULT_PORT);
        if (targetPortInput != null) {
            try {
                int parsed = Integer.parseInt(targetPortInput.getText().toString().trim());
                if (parsed >= 1024 && parsed <= 65535) port = parsed;
            } catch (NumberFormatException ignored) {}
        }
        final int scanPort = port;

        if (findMacOverlayBtn != null) {
            findMacOverlayBtn.setText("Searching...");
            findMacOverlayBtn.setEnabled(false);
        }
        if (triggerBtn != null) {
            triggerBtn.setText("Searching...");
            triggerBtn.setEnabled(false);
        }
        offlineStatusText.setText("Searching Bonjour & Wi-Fi on port " + scanPort + " for Mac Deck Studio...");

        DeckWebSocketClient.discoverMac(this, scanPort, found -> runOnUiThread(() -> {
            scanInProgress = false;
            if (findMacOverlayBtn != null) {
                findMacOverlayBtn.setText("Find Mac on Wi-Fi");
                findMacOverlayBtn.setEnabled(true);
            }
            if (triggerBtn != null) {
                triggerBtn.setText("Find Mac");
                triggerBtn.setEnabled(true);
            }

            if (found == null) {
                String msg = "No Mac Deck Studio found on port " + scanPort + ". Make sure Mac Deck Studio is running on the same Wi-Fi.";
                offlineStatusText.setText(msg);
                Toast.makeText(this, "No Mac Deck Studio found on Wi-Fi", Toast.LENGTH_SHORT).show();
                return;
            }

            if (targetHostInput != null) {
                targetHostInput.setText(found.ip);
            }

            if (!"127.0.0.1".equals(found.ip)) {
                sp.edit().putString(KEY_HOST, found.ip).putInt(KEY_PORT, scanPort).apply();
                upsertProfile(found.machineName, found.ip, scanPort, sp.getString(KEY_TOKEN, ""));
            }

            if (found.blocked403) {
                String myIp = DeckWebSocketClient.getLocalDeviceIp();
                String msg = "Found Mac Deck Studio at " + found.ip + ", but it blocked this device ("
                    + (myIp != null ? myIp : "unknown IP") + "). Enable Local Wi-Fi or allowlist this IP in Mac Deck Studio Settings.";
                offlineStatusText.setText(msg);
                Toast.makeText(this, "Found " + found.ip + " (allowlist needed)", Toast.LENGTH_LONG).show();
            } else {
                String msg = "Found " + found.machineName + " (" + found.ip + "). Connecting...";
                offlineStatusText.setText(msg);
                Toast.makeText(this, "Found " + found.machineName + " (" + found.ip + ")", Toast.LENGTH_SHORT).show();
            }

            configureClientFromPrefs();
            if (wsClient != null) {
                wsClient.reconnectNow();
            }
        }));
    }

    private void showSettingsDialog() {
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String savedHost = sp.getString(KEY_HOST, DEFAULT_HOST);
        int savedPort = sp.getInt(KEY_PORT, DEFAULT_PORT);
        boolean savedPreferUsb = sp.getBoolean(KEY_PREFER_USB, true);
        boolean savedKeepAwake = sp.getBoolean(KEY_KEEP_AWAKE, true);
        boolean savedAutoBoot = sp.getBoolean(KEY_AUTO_LAUNCH_BOOT, false);
        String savedToken = sp.getString(KEY_TOKEN, "");
        String clientId = ensureClientId(sp);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#131823"));

        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20), dp(16), dp(20), dp(14));
        scroll.addView(body);

        TextView heading = new TextView(this);
        heading.setText("Mac Deck Settings (v" + APP_VERSION + ")");
        heading.setTextColor(Color.WHITE);
        heading.setTextSize(19);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        body.addView(heading);

        EditText portInput = styledInput(String.valueOf(savedPort), "8191", InputType.TYPE_CLASS_NUMBER);

        // Host + Bonjour/Wi-Fi Scan row
        body.addView(fieldLabel("Mac Wi-Fi IP Address"));
        LinearLayout hostRow = new LinearLayout(this);
        hostRow.setOrientation(LinearLayout.HORIZONTAL);
        hostRow.setGravity(Gravity.CENTER_VERTICAL);

        EditText hostInput = styledInput(savedHost, "e.g. 192.168.0.229", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        LinearLayout.LayoutParams hostLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        hostRow.addView(hostInput, hostLp);

        Button scanBtn = createActionButton("Find Mac", "#0A84FF");
        addChipMargin(scanBtn);
        scanBtn.setOnClickListener(v -> runLanDiscovery(hostInput, portInput, scanBtn));
        hostRow.addView(scanBtn);
        body.addView(hostRow);

        // Optional Mac Name for Multi-Mac profile list
        body.addView(fieldLabel("Mac Profile Name (for Multi-Mac switcher)"));
        EditText nameInput = styledInput("", "e.g. Patrick's iMac", InputType.TYPE_CLASS_TEXT);
        body.addView(nameInput);

        body.addView(fieldLabel("Bridge Port (default 8191)"));
        body.addView(portInput);

        // Switches
        Switch usbSwitch = new Switch(this);
        usbSwitch.setText("Prefer USB Direct (127.0.0.1) automatically first");
        usbSwitch.setTextColor(Color.parseColor("#E2E8F0"));
        usbSwitch.setTextSize(13);
        usbSwitch.setChecked(savedPreferUsb);
        usbSwitch.setPadding(0, dp(10), 0, dp(6));
        body.addView(usbSwitch);

        Switch awakeSwitch = new Switch(this);
        awakeSwitch.setText("Keep screen awake while Mac Deck is open");
        awakeSwitch.setTextColor(Color.parseColor("#E2E8F0"));
        awakeSwitch.setTextSize(13);
        awakeSwitch.setChecked(savedKeepAwake);
        awakeSwitch.setPadding(0, dp(6), 0, dp(6));
        body.addView(awakeSwitch);

        Switch bootSwitch = new Switch(this);
        bootSwitch.setText("Auto-launch Mac Deck when Echo Show boots");
        bootSwitch.setTextColor(Color.parseColor("#E2E8F0"));
        bootSwitch.setTextSize(13);
        bootSwitch.setChecked(savedAutoBoot);
        bootSwitch.setPadding(0, dp(6), 0, dp(10));
        body.addView(bootSwitch);

        body.addView(fieldLabel("Pairing Token (optional — leave blank for Auto-Pair)"));
        EditText tokenInput = styledInput(savedToken, "Optional", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        body.addView(tokenInput);

        String myIp = DeckWebSocketClient.getLocalDeviceIp();
        TextView info = new TextView(this);
        info.setText(String.format(
            Locale.US,
            "Echo Show IP: %s  •  Client ID: %s\nGestures: Swipe left/right = Pages · Swipe down = Quick Bar · Long-press = All Pages",
            myIp != null ? myIp : "Unavailable",
            clientId
        ));
        info.setTextColor(Color.parseColor("#8B98B0"));
        info.setTextSize(11);
        info.setPadding(0, dp(10), 0, dp(4));
        body.addView(info);

        AlertDialog dialog = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setView(scroll)
            .setPositiveButton("Save & Connect", (d, which) -> {
                String nextHost = hostInput.getText().toString().trim();
                String nextName = nameInput.getText().toString().trim();
                int nextPort = DEFAULT_PORT;
                try {
                    int parsed = Integer.parseInt(portInput.getText().toString().trim());
                    if (parsed >= 1024 && parsed <= 65535) nextPort = parsed;
                } catch (NumberFormatException ignored) {}

                boolean nextPreferUsb = usbSwitch.isChecked();
                boolean nextKeepAwake = awakeSwitch.isChecked();
                boolean nextAutoBoot = bootSwitch.isChecked();
                String nextToken = tokenInput.getText().toString().trim();

                sp.edit()
                    .putString(KEY_HOST, nextHost)
                    .putInt(KEY_PORT, nextPort)
                    .putBoolean(KEY_PREFER_USB, nextPreferUsb)
                    .putBoolean(KEY_KEEP_AWAKE, nextKeepAwake)
                    .putBoolean(KEY_AUTO_LAUNCH_BOOT, nextAutoBoot)
                    .putString(KEY_TOKEN, nextToken)
                    .apply();

                if (!nextHost.isEmpty()) {
                    upsertProfile(nextName.isEmpty() ? nextHost : nextName, nextHost, nextPort, nextToken);
                }

                applyKeepAwakeFlag(nextKeepAwake);
                configureClientFromPrefs();
                if (wsClient != null) {
                    wsClient.reconnectNow();
                }
                applyImmersiveMode();
            })
            .setNegativeButton("Cancel", (d, which) -> applyImmersiveMode())
            .create();

        dialog.setOnDismissListener(d -> applyImmersiveMode());
        dialog.show();
    }

    private TextView fieldLabel(String text) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextColor(Color.parseColor("#94A3B8"));
        tv.setTextSize(12);
        tv.setPadding(0, dp(10), 0, dp(4));
        return tv;
    }

    private EditText styledInput(String value, String hint, int inputType) {
        EditText et = new EditText(this);
        et.setText(value);
        et.setHint(hint);
        et.setHintTextColor(Color.parseColor("#475569"));
        et.setTextColor(Color.WHITE);
        et.setTextSize(14);
        et.setSingleLine(true);
        et.setInputType(inputType);
        et.setPadding(dp(12), dp(9), dp(12), dp(9));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#1B2230"));
        bg.setCornerRadius(dp(8));
        bg.setStroke(dp(1), Color.parseColor("#2E3A52"));
        et.setBackground(bg);
        return et;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
