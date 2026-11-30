package uk.co.affinitysmartai.macdeckvoice;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final int REQ_MIC = 101;
    private TextView statusView;
    private EditText hostInput;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences sp = getSharedPreferences(VoiceService.PREFS, MODE_PRIVATE);
        String savedHost = sp.getString(VoiceService.KEY_HOST, VoiceService.DEFAULT_HOST);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0F1115"));
        root.setPadding(44, 34, 44, 34);
        root.setGravity(Gravity.CENTER_VERTICAL);

        TextView title = new TextView(this);
        title.setText("Mac Deck Voice Satellite");
        title.setTextColor(Color.WHITE);
        title.setTextSize(22);
        root.addView(title);

        statusView = new TextView(this);
        statusView.setText("Status: " + VoiceService.currentStatus);
        statusView.setTextColor(Color.parseColor("#63E685"));
        statusView.setTextSize(15);
        statusView.setPadding(0, 10, 0, 20);
        root.addView(statusView);

        TextView label = new TextView(this);
        label.setText("Mac Wi-Fi IP (USB 127.0.0.1 is tried automatically first):");
        label.setTextColor(Color.parseColor("#A0A8B8"));
        label.setTextSize(13);
        root.addView(label);

        hostInput = new EditText(this);
        hostInput.setText(savedHost);
        hostInput.setTextColor(Color.WHITE);
        hostInput.setBackgroundColor(Color.parseColor("#1A1E26"));
        hostInput.setPadding(18, 14, 18, 14);
        root.addView(hostInput);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, 20, 0, 0);

        Button startBtn = new Button(this);
        startBtn.setText("Save & Start Background Voice");
        startBtn.setOnClickListener(v -> {
            String h = hostInput.getText().toString().trim();
            sp.edit().putString(VoiceService.KEY_HOST, h.isEmpty() ? VoiceService.DEFAULT_HOST : h).apply();
            ensureMicAndStart();
        });
        row.addView(startBtn);

        Button stopBtn = new Button(this);
        stopBtn.setText("Stop");
        stopBtn.setOnClickListener(v -> {
            stopService(new Intent(this, VoiceService.class));
            statusView.setText("Status: Stopped");
        });
        row.addView(stopBtn);

        Button testBtn = new Button(this);
        testBtn.setText("Test Speaker");
        testBtn.setOnClickListener(v -> {
            Intent svc = new Intent(this, VoiceService.class);
            svc.putExtra("test_speaker", true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        });
        row.addView(testBtn);

        root.addView(row);
        setContentView(root);

        ensureMicAndStart(getIntent() != null && getIntent().getBooleanExtra("test_speaker", false));
    }

    private void ensureMicAndStart() {
        ensureMicAndStart(false);
    }

    private void ensureMicAndStart(boolean testSpeaker) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MIC);
            return;
        }
        Intent svc = new Intent(this, VoiceService.class);
        if (testSpeaker) {
            svc.putExtra("test_speaker", true);
        } else {
            stopService(svc);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(svc);
        } else {
            startService(svc);
        }
        statusView.setText("Status: Running in background (you can switch back to Macro Deck)");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_MIC && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            ensureMicAndStart();
        } else {
            statusView.setText("Status: Microphone permission required");
        }
    }
}
