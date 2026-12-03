package uk.co.affinitysmartai.macdeckclient;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

public final class MainActivity extends Activity implements DeckWebSocketClient.Listener {
    private static final String PREFS = "mac_deck_client_prefs";
    private static final String KEY_HOST = "mac_host";
    private static final String KEY_PORT = "mac_port";
    private static final String KEY_PREFER_USB = "prefer_usb";
    private static final String KEY_KEEP_AWAKE = "keep_awake";
    private static final String KEY_TOKEN = "pairing_token";
    private static final String KEY_CLIENT_ID = "client_id";

    private static final String DEFAULT_HOST = "192.168.0.229";
    private static final int DEFAULT_PORT = 8191;

    private DeckGridView gridView;
    private DeckWebSocketClient wsClient;

    private LinearLayout statusPill;
    private View statusDot;
    private TextView statusPillText;

    private FrameLayout offlineOverlay;
    private TextView offlineStatusText;
    private TextView offlineDeviceIpText;
    private Button findMacOverlayBtn;

    private DeckWebSocketClient.ConnectionState currentState = DeckWebSocketClient.ConnectionState.CONNECTING;
    private boolean scanInProgress = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        ensureClientId(sp);
        applyKeepAwakeFlag(sp.getBoolean(KEY_KEEP_AWAKE, true));
        applyImmersiveMode();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#090B0F"));

        gridView = new DeckGridView(this);
        gridView.setTileListener(new DeckGridView.TileListener() {
            @Override
            public void onTileTap(int row, int col) {
                if (wsClient != null && wsClient.isConnected()) {
                    wsClient.sendButtonPress(row, col);
                }
            }

            @Override
            public void onTileLongPress(int row, int col) {
                if (wsClient != null && wsClient.isConnected()) {
                    wsClient.sendButtonLongPress(row, col);
                }
            }
        });
        root.addView(gridView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        offlineOverlay = buildOfflineOverlay();
        root.addView(offlineOverlay, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        statusPill = buildStatusPill();
        FrameLayout.LayoutParams pillLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        pillLp.gravity = Gravity.TOP | Gravity.END;
        pillLp.topMargin = dp(8);
        pillLp.rightMargin = dp(10);
        root.addView(statusPill, pillLp);

        setContentView(root);

        wsClient = new DeckWebSocketClient(this);
        configureClientFromPrefs();
        wsClient.start();
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveMode();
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

        pill.setOnClickListener(v -> showSettingsDialog());
        return pill;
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
        subtitle.setText("Native Client for Mac Deck Studio");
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
        LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        sLp.leftMargin = dp(10);
        settingsBtn.setLayoutParams(sLp);
        settingsBtn.setOnClickListener(v -> showSettingsDialog());
        btnRow.addView(settingsBtn);

        Button retryBtn = createActionButton("Reconnect", "#16A34A");
        LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        rLp.leftMargin = dp(10);
        retryBtn.setLayoutParams(rLp);
        retryBtn.setOnClickListener(v -> {
            if (wsClient != null) wsClient.reconnectNow();
        });
        btnRow.addView(retryBtn);

        card.addView(btnRow);

        offlineDeviceIpText = new TextView(this);
        String myIp = DeckWebSocketClient.getLocalDeviceIp();
        offlineDeviceIpText.setText("Device IP: " + (myIp != null ? myIp : "Unavailable") + "  •  Long-press any tile for All Pages");
        offlineDeviceIpText.setTextColor(Color.parseColor("#64748B"));
        offlineDeviceIpText.setTextSize(11);
        offlineDeviceIpText.setPadding(0, dp(14), 0, 0);
        card.addView(offlineDeviceIpText);

        int cardWidth = Math.min(dp(520), Math.round(getResources().getDisplayMetrics().widthPixels * 0.88f));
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
        b.setPadding(dp(16), dp(8), dp(16), dp(8));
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

    @Override
    public void onStateChanged(DeckWebSocketClient.ConnectionState state, String statusText, String connectedHost) {
        runOnUiThread(() -> {
            currentState = state;
            String myIp = DeckWebSocketClient.getLocalDeviceIp();
            offlineDeviceIpText.setText("Device IP: " + (myIp != null ? myIp : "Unavailable") + "  •  Long-press any tile for All Pages");

            if (state == DeckWebSocketClient.ConnectionState.CONNECTED_USB) {
                setDotColor(Color.parseColor("#22C55E"));
                statusPillText.setText("USB");
                statusPill.setAlpha(0.55f);
                offlineOverlay.setVisibility(View.GONE);
                gridView.setAlpha(1f);
            } else if (state == DeckWebSocketClient.ConnectionState.CONNECTED_WIFI) {
                setDotColor(Color.parseColor("#3B82F6"));
                statusPillText.setText("Wi-Fi");
                statusPill.setAlpha(0.55f);
                offlineOverlay.setVisibility(View.GONE);
                gridView.setAlpha(1f);
            } else if (state == DeckWebSocketClient.ConnectionState.BLOCKED_403
                || state == DeckWebSocketClient.ConnectionState.UNAUTHORIZED) {
                setDotColor(Color.parseColor("#EF4444"));
                statusPillText.setText(state == DeckWebSocketClient.ConnectionState.BLOCKED_403 ? "Blocked" : "Auth");
                statusPill.setAlpha(1f);
                offlineStatusText.setText(statusText);
                offlineOverlay.setVisibility(View.VISIBLE);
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
            }
        });
    }

    @Override
    public void onConfigReceived(DeckModels.GridConfig config) {
        runOnUiThread(() -> gridView.setGridConfig(config));
    }

    @Override
    public void onButtonsReceived(List<DeckModels.DeckButton> buttons) {
        runOnUiThread(() -> {
            gridView.setButtons(buttons);
            gridView.setAlpha(1f);
            if (currentState == DeckWebSocketClient.ConnectionState.CONNECTED_USB
                || currentState == DeckWebSocketClient.ConnectionState.CONNECTED_WIFI) {
                offlineOverlay.setVisibility(View.GONE);
            }
        });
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
            findMacOverlayBtn.setText("Scanning Wi-Fi...");
            findMacOverlayBtn.setEnabled(false);
        }
        if (triggerBtn != null) {
            triggerBtn.setText("Scanning...");
            triggerBtn.setEnabled(false);
        }
        offlineStatusText.setText("Scanning local network on port " + scanPort + " for Mac Deck Studio...");

        DeckWebSocketClient.discoverMacOnLan(scanPort, found -> runOnUiThread(() -> {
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
        String savedToken = sp.getString(KEY_TOKEN, "");
        String clientId = ensureClientId(sp);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#131823"));

        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20), dp(16), dp(20), dp(14));
        scroll.addView(body);

        TextView heading = new TextView(this);
        heading.setText("Mac Deck Connection");
        heading.setTextColor(Color.WHITE);
        heading.setTextSize(19);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        body.addView(heading);

        // Port
        EditText portInput = styledInput(String.valueOf(savedPort), "8191", InputType.TYPE_CLASS_NUMBER);

        // Host + Scan row
        body.addView(fieldLabel("Mac Wi-Fi IP Address"));
        LinearLayout hostRow = new LinearLayout(this);
        hostRow.setOrientation(LinearLayout.HORIZONTAL);
        hostRow.setGravity(Gravity.CENTER_VERTICAL);

        EditText hostInput = styledInput(savedHost, "e.g. 192.168.0.229", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        LinearLayout.LayoutParams hostLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        hostRow.addView(hostInput, hostLp);

        Button scanBtn = createActionButton("Find Mac", "#0A84FF");
        LinearLayout.LayoutParams scanLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        scanLp.leftMargin = dp(8);
        scanBtn.setLayoutParams(scanLp);
        scanBtn.setOnClickListener(v -> runLanDiscovery(hostInput, portInput, scanBtn));
        hostRow.addView(scanBtn);
        body.addView(hostRow);

        body.addView(fieldLabel("Bridge Port (default 8191)"));
        body.addView(portInput);

        // Switches
        Switch usbSwitch = new Switch(this);
        usbSwitch.setText("Prefer USB Direct (127.0.0.1) automatically first");
        usbSwitch.setTextColor(Color.parseColor("#E2E8F0"));
        usbSwitch.setTextSize(13);
        usbSwitch.setChecked(savedPreferUsb);
        usbSwitch.setPadding(0, dp(12), 0, dp(6));
        body.addView(usbSwitch);

        Switch awakeSwitch = new Switch(this);
        awakeSwitch.setText("Keep screen awake while Mac Deck is open");
        awakeSwitch.setTextColor(Color.parseColor("#E2E8F0"));
        awakeSwitch.setTextSize(13);
        awakeSwitch.setChecked(savedKeepAwake);
        awakeSwitch.setPadding(0, dp(6), 0, dp(10));
        body.addView(awakeSwitch);

        // Optional Pairing Token
        body.addView(fieldLabel("Pairing Token (optional — leave blank for Auto-Pair)"));
        EditText tokenInput = styledInput(savedToken, "Optional", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        body.addView(tokenInput);

        String myIp = DeckWebSocketClient.getLocalDeviceIp();
        TextView info = new TextView(this);
        info.setText(String.format(
            Locale.US,
            "Echo Show IP: %s  •  Client ID: %s\nTip: Long-press any tile to open All Pages.",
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
                int nextPort = DEFAULT_PORT;
                try {
                    int parsed = Integer.parseInt(portInput.getText().toString().trim());
                    if (parsed >= 1024 && parsed <= 65535) nextPort = parsed;
                } catch (NumberFormatException ignored) {}

                boolean nextPreferUsb = usbSwitch.isChecked();
                boolean nextKeepAwake = awakeSwitch.isChecked();
                String nextToken = tokenInput.getText().toString().trim();

                sp.edit()
                    .putString(KEY_HOST, nextHost)
                    .putInt(KEY_PORT, nextPort)
                    .putBoolean(KEY_PREFER_USB, nextPreferUsb)
                    .putBoolean(KEY_KEEP_AWAKE, nextKeepAwake)
                    .putString(KEY_TOKEN, nextToken)
                    .apply();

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
