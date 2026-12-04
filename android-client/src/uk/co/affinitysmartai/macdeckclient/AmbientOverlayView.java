package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public final class AmbientOverlayView extends FrameLayout {
    public interface Listener {
        void onDismissAmbient();
        void onMediaControl(String cmd);
    }

    private final Handler tickHandler = new Handler(Looper.getMainLooper());
    private final SimpleDateFormat timeFmt = new SimpleDateFormat("HH:mm", Locale.getDefault());
    private final SimpleDateFormat dateFmt = new SimpleDateFormat("EEE d MMM", Locale.getDefault());

    private final TextView clockView;
    private final TextView dateWeatherView;
    private final LinearLayout timerPill;
    private final TextView timerTextView;
    private final LinearLayout nowPlayingCard;
    private final TextView trackTitleView;
    private final TextView trackArtistView;
    private final Button playPauseBtn;
    private final TextView footerStatsView;

    private Listener listener;
    private DeckModels.AmbientState lastState = null;
    private List<DeckModels.TimerItem> activeTimers = Collections.emptyList();
    private boolean active = false;

    private final Runnable clockTicker = new Runnable() {
        @Override
        public void run() {
            if (!active) return;
            refreshLocalClockAndTimers();
            tickHandler.postDelayed(this, 1000L);
        }
    };

    public AmbientOverlayView(Context context) {
        super(context);
        setBackgroundColor(Color.parseColor("#05070B"));
        setVisibility(GONE);
        setClickable(true);
        setOnClickListener(v -> {
            if (listener != null) listener.onDismissAmbient();
        });

        LinearLayout center = new LinearLayout(context);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER_HORIZONTAL);
        center.setPadding(dp(28), dp(20), dp(28), dp(16));

        clockView = new TextView(context);
        clockView.setText(timeFmt.format(new Date()));
        clockView.setTextColor(Color.parseColor("#F8FAFC"));
        clockView.setTextSize(68);
        clockView.setTypeface(Typeface.create("sans-serif-light", Typeface.BOLD));
        clockView.setLetterSpacing(0.03f);
        center.addView(clockView);

        dateWeatherView = new TextView(context);
        dateWeatherView.setText(dateFmt.format(new Date()));
        dateWeatherView.setTextColor(Color.parseColor("#94A3B8"));
        dateWeatherView.setTextSize(17);
        dateWeatherView.setPadding(0, 0, 0, dp(12));
        center.addView(dateWeatherView);

        // Active Voice Timer countdown pill
        timerPill = new LinearLayout(context);
        timerPill.setOrientation(LinearLayout.HORIZONTAL);
        timerPill.setGravity(Gravity.CENTER_VERTICAL);
        timerPill.setPadding(dp(14), dp(6), dp(14), dp(6));
        GradientDrawable tBg = new GradientDrawable();
        tBg.setColor(Color.parseColor("#1B243A"));
        tBg.setCornerRadius(dp(16));
        tBg.setStroke(dp(1), Color.parseColor("#38BDF8"));
        timerPill.setBackground(tBg);
        timerPill.setVisibility(GONE);

        timerTextView = new TextView(context);
        timerTextView.setTextColor(Color.parseColor("#E0F2FE"));
        timerTextView.setTextSize(14);
        timerTextView.setTypeface(Typeface.DEFAULT_BOLD);
        timerPill.addView(timerTextView);

        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        tLp.bottomMargin = dp(12);
        center.addView(timerPill, tLp);

        // Live Now Playing card
        nowPlayingCard = new LinearLayout(context);
        nowPlayingCard.setOrientation(LinearLayout.HORIZONTAL);
        nowPlayingCard.setGravity(Gravity.CENTER_VERTICAL);
        nowPlayingCard.setPadding(dp(16), dp(10), dp(12), dp(10));
        GradientDrawable npBg = new GradientDrawable();
        npBg.setColor(Color.parseColor("#111722"));
        npBg.setCornerRadius(dp(14));
        npBg.setStroke(dp(1), Color.parseColor("#243045"));
        nowPlayingCard.setBackground(npBg);
        nowPlayingCard.setClickable(true);
        nowPlayingCard.setVisibility(GONE);

        LinearLayout trackCol = new LinearLayout(context);
        trackCol.setOrientation(LinearLayout.VERTICAL);

        trackTitleView = new TextView(context);
        trackTitleView.setTextColor(Color.WHITE);
        trackTitleView.setTextSize(15);
        trackTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        trackTitleView.setSingleLine(true);
        trackTitleView.setEllipsize(TextUtils.TruncateAt.END);
        trackCol.addView(trackTitleView);

        trackArtistView = new TextView(context);
        trackArtistView.setTextColor(Color.parseColor("#94A3B8"));
        trackArtistView.setTextSize(12);
        trackArtistView.setSingleLine(true);
        trackArtistView.setEllipsize(TextUtils.TruncateAt.END);
        trackCol.addView(trackArtistView);

        LinearLayout.LayoutParams colLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        colLp.rightMargin = dp(12);
        nowPlayingCard.addView(trackCol, colLp);

        Button prevBtn = mediaBtn("⏮");
        prevBtn.setOnClickListener(v -> {
            if (listener != null) listener.onMediaControl("prev");
        });
        nowPlayingCard.addView(prevBtn);

        playPauseBtn = mediaBtn("▶");
        LinearLayout.LayoutParams ppLp = new LinearLayout.LayoutParams(dp(42), dp(36));
        ppLp.leftMargin = dp(6);
        ppLp.rightMargin = dp(6);
        playPauseBtn.setLayoutParams(ppLp);
        playPauseBtn.setOnClickListener(v -> {
            if (listener != null) listener.onMediaControl("play_pause");
        });
        nowPlayingCard.addView(playPauseBtn);

        Button nextBtn = mediaBtn("⏭");
        nextBtn.setOnClickListener(v -> {
            if (listener != null) listener.onMediaControl("next");
        });
        nowPlayingCard.addView(nextBtn);

        int cardW = Math.min(dp(500), Math.round(getResources().getDisplayMetrics().widthPixels * 0.84f));
        LinearLayout.LayoutParams npLp = new LinearLayout.LayoutParams(cardW, LinearLayout.LayoutParams.WRAP_CONTENT);
        npLp.topMargin = dp(4);
        center.addView(nowPlayingCard, npLp);

        LayoutParams centerLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        centerLp.gravity = Gravity.CENTER;
        addView(center, centerLp);

        footerStatsView = new TextView(context);
        footerStatsView.setText("Tap anywhere to return to Deck");
        footerStatsView.setTextColor(Color.parseColor("#475569"));
        footerStatsView.setTextSize(11);
        LayoutParams fLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        fLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        fLp.bottomMargin = dp(12);
        addView(footerStatsView, fLp);
    }

    public void setListener(Listener listener) {
        this.listener = listener;
    }

    public boolean isShowing() {
        return active;
    }

    public void showAmbient() {
        if (active) return;
        active = true;
        refreshLocalClockAndTimers();
        setAlpha(0f);
        setVisibility(VISIBLE);
        animate().alpha(1f).setDuration(240).start();
        tickHandler.removeCallbacks(clockTicker);
        tickHandler.postDelayed(clockTicker, 1000L);
    }

    public void hideAmbient() {
        if (!active) return;
        active = false;
        tickHandler.removeCallbacks(clockTicker);
        setVisibility(GONE);
    }

    public void updateState(DeckModels.AmbientState st) {
        this.lastState = st;
        if (st != null && st.timers != null) {
            this.activeTimers = st.timers;
        }
        renderState();
    }

    public void updateTimers(List<DeckModels.TimerItem> timers) {
        this.activeTimers = timers != null ? timers : Collections.emptyList();
        refreshLocalClockAndTimers();
    }

    private void renderState() {
        refreshLocalClockAndTimers();
        if (lastState == null) return;

        if (!lastState.track.isEmpty()) {
            nowPlayingCard.setVisibility(VISIBLE);
            trackTitleView.setText(lastState.track);
            trackArtistView.setText(lastState.artist.isEmpty() ? (lastState.playing ? "Now Playing" : "Paused") : lastState.artist);
            playPauseBtn.setText(lastState.playing ? "❚❚" : "▶");
        } else {
            nowPlayingCard.setVisibility(GONE);
        }

        StringBuilder footer = new StringBuilder();
        footer.append("CPU ").append(lastState.cpuPct).append("%  ·  RAM ").append(lastState.ramPct).append("%");
        footer.append("  ·  Vol ").append(lastState.muted ? "Muted" : (lastState.volume + "%"));
        footer.append("  ·  Tap anywhere to wake");
        footerStatsView.setText(footer.toString());
    }

    private void refreshLocalClockAndTimers() {
        Date now = new Date();
        clockView.setText(timeFmt.format(now));
        String datePart = dateFmt.format(now);
        if (lastState != null && !lastState.weather.isEmpty()) {
            String city = !lastState.weatherCity.isEmpty() ? (" · " + lastState.weatherCity) : "";
            dateWeatherView.setText(datePart + "   •   " + lastState.weather + city);
        } else {
            dateWeatherView.setText(datePart);
        }

        if (activeTimers != null && !activeTimers.isEmpty()) {
            long nowMs = System.currentTimeMillis();
            DeckModels.TimerItem soonest = null;
            for (DeckModels.TimerItem t : activeTimers) {
                if (t.endsAt > nowMs && (soonest == null || t.endsAt < soonest.endsAt)) {
                    soonest = t;
                }
            }
            if (soonest != null) {
                long rem = Math.max(0L, (soonest.endsAt - nowMs + 999L) / 1000L);
                long mins = rem / 60;
                long secs = rem % 60;
                String formatted = mins >= 60
                    ? String.format(Locale.US, "%d:%02d:%02d", mins / 60, mins % 60, secs)
                    : String.format(Locale.US, "%02d:%02d", mins, secs);
                timerTextView.setText("⏱ " + soonest.label + "  " + formatted);
                timerPill.setVisibility(VISIBLE);
            } else {
                timerPill.setVisibility(GONE);
            }
        } else {
            timerPill.setVisibility(GONE);
        }
    }

    private Button mediaBtn(String label) {
        Button b = new Button(getContext());
        b.setText(label);
        b.setTextColor(Color.WHITE);
        b.setTextSize(14);
        b.setPadding(0, 0, 0, 0);
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(38), dp(36)));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#1E293B"));
        bg.setCornerRadius(dp(10));
        b.setBackground(bg);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
