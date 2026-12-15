package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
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

/**
 * Full-screen Ambient Desk Clock & Dynamic Weather companion for Echo Show 5 / Android tablets.
 * Pairs an animated WeatherBackdropView with high-contrast editorial clock typography,
 * frosted-glass weather & media pills, live voice timers, and Mac telemetry.
 */
public final class AmbientOverlayView extends FrameLayout {
    public interface Listener {
        void onDismissAmbient();
        void onMediaControl(String cmd);
    }

    private static final WeatherBackdropView.Scene[] PREVIEW_SCENES = new WeatherBackdropView.Scene[] {
        WeatherBackdropView.Scene.CLEAR_DAY,
        WeatherBackdropView.Scene.CLEAR_NIGHT,
        WeatherBackdropView.Scene.PARTLY_CLOUDY_DAY,
        WeatherBackdropView.Scene.OVERCAST_DAY,
        WeatherBackdropView.Scene.FOG_DAY,
        WeatherBackdropView.Scene.DRIZZLE,
        WeatherBackdropView.Scene.RAIN,
        WeatherBackdropView.Scene.STORM,
        WeatherBackdropView.Scene.SNOW_NIGHT
    };

    private static final String[] PREVIEW_LABELS = new String[] {
        "Clear Day",
        "Clear Night",
        "Partly Cloudy",
        "Overcast",
        "Foggy",
        "Drizzle",
        "Rain",
        "Thunderstorm",
        "Snow"
    };

    private final Handler tickHandler = new Handler(Looper.getMainLooper());
    private final SimpleDateFormat hourFmt = new SimpleDateFormat("HH", Locale.getDefault());
    private final SimpleDateFormat minFmt = new SimpleDateFormat("mm", Locale.getDefault());
    private final SimpleDateFormat secFmt = new SimpleDateFormat("ss", Locale.getDefault());
    private final SimpleDateFormat dateFmt = new SimpleDateFormat("EEEE  ·  d MMMM", Locale.getDefault());

    private final WeatherBackdropView weatherBackdrop;
    private final TextView dateHeaderView;
    private final TextView hoursView;
    private final TextView colonView;
    private final TextView minutesView;
    private final TextView secondsView;
    private final TextView leftBalanceSpacer;

    private final LinearLayout weatherPill;
    private final WeatherIconView weatherIconView;
    private final TextView weatherTempView;
    private final View weatherDivider;
    private final TextView weatherDetailsView;

    private final LinearLayout timerPill;
    private final TextView timerTextView;

    private final LinearLayout nowPlayingCard;
    private final TextView trackTitleView;
    private final TextView trackArtistView;
    private final Button playPauseBtn;

    private final TextView footerStatsView;

    private final float heroClockSp;
    private final float compactClockSp;
    private boolean compactClockActive = false;
    private boolean colonDimmed = false;

    private Listener listener;
    private DeckModels.AmbientState lastState = null;
    private List<DeckModels.TimerItem> activeTimers = Collections.emptyList();
    private WeatherBackdropView.Scene liveScene = WeatherBackdropView.Scene.CLEAR_NIGHT;
    private int previewIndex = -1; // -1 = live weather
    private boolean active = false;

    private final Runnable clockTicker = new Runnable() {
        @Override
        public void run() {
            if (!active) return;
            weatherBackdrop.ensureAnimating();
            refreshLocalClockAndTimers(true);
            long now = System.currentTimeMillis();
            long delay = 1000L - (now % 1000L) + 16L;
            tickHandler.postDelayed(this, Math.max(200L, Math.min(1050L, delay)));
        }
    };

    public AmbientOverlayView(Context context) {
        super(context);
        setBackgroundColor(Color.parseColor("#050811"));
        setVisibility(GONE);
        setClickable(true);
        setOnClickListener(v -> {
            if (listener != null) listener.onDismissAmbient();
        });

        DisplayMetrics dm = getResources().getDisplayMetrics();
        float screenHdp = Math.min(dm.widthPixels, dm.heightPixels) / dm.density;
        heroClockSp = clamp(screenHdp * 0.275f, 76f, 114f);
        compactClockSp = clamp(screenHdp * 0.210f, 58f, 88f);

        // 1. Dynamic animated full-bleed weather background
        weatherBackdrop = new WeatherBackdropView(context);
        addView(weatherBackdrop, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        // 2. Centered Editorial Clock + Weather + Now Playing stack (framed cleanly above the grass hills)
        LinearLayout center = new LinearLayout(context);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER_HORIZONTAL);
        center.setPadding(dp(24), dp(8), dp(24), dp(58));

        // Editorial uppercase date header
        dateHeaderView = new TextView(context);
        dateHeaderView.setText(dateFmt.format(new Date()).toUpperCase(Locale.getDefault()));
        dateHeaderView.setTextColor(Color.parseColor("#E6F0FF"));
        dateHeaderView.setTextSize(13f);
        dateHeaderView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        dateHeaderView.setLetterSpacing(0.16f);
        dateHeaderView.setShadowLayer(dp(6), 0f, dp(1), 0x80000000);
        LinearLayout.LayoutParams dateLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        dateLp.bottomMargin = dp(4);
        center.addView(dateHeaderView, dateLp);

        // Hero Clock Row: balanced invisible left spacer + bold hours + pulsing colon + light minutes + seconds
        LinearLayout clockRow = new LinearLayout(context);
        clockRow.setOrientation(LinearLayout.HORIZONTAL);
        clockRow.setGravity(Gravity.CENTER);

        leftBalanceSpacer = buildClockPart(context, Typeface.create("sans-serif-medium", Typeface.NORMAL), Color.TRANSPARENT, heroClockSp * 0.27f);
        leftBalanceSpacer.setText("00");
        leftBalanceSpacer.setLetterSpacing(0.04f);
        leftBalanceSpacer.setVisibility(INVISIBLE);
        LinearLayout.LayoutParams balLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        balLp.rightMargin = dp(6);
        clockRow.addView(leftBalanceSpacer, balLp);

        hoursView = buildClockPart(context, Typeface.create("sans-serif", Typeface.BOLD), Color.WHITE, heroClockSp);
        clockRow.addView(hoursView);

        colonView = buildClockPart(context, Typeface.create("sans-serif-light", Typeface.NORMAL), Color.parseColor("#BAE6FD"), heroClockSp * 0.88f);
        colonView.setText(":");
        colonView.setPadding(dp(4), 0, dp(4), dp(8));
        clockRow.addView(colonView);

        minutesView = buildClockPart(context, Typeface.create("sans-serif-light", Typeface.NORMAL), Color.parseColor("#F8FAFC"), heroClockSp);
        clockRow.addView(minutesView);

        secondsView = buildClockPart(context, Typeface.create("sans-serif-medium", Typeface.NORMAL), Color.parseColor("#B8FFFFFF"), heroClockSp * 0.27f);
        secondsView.setLetterSpacing(0.04f);
        LinearLayout.LayoutParams secLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        secLp.gravity = Gravity.BOTTOM;
        secLp.leftMargin = dp(6);
        secLp.bottomMargin = dp(12);
        clockRow.addView(secondsView, secLp);

        LinearLayout.LayoutParams clockLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        clockLp.bottomMargin = dp(10);
        center.addView(clockRow, clockLp);

        // Frosted-glass Weather Pill (long-press to preview all weather backdrops!)
        weatherPill = new LinearLayout(context);
        weatherPill.setOrientation(LinearLayout.HORIZONTAL);
        weatherPill.setGravity(Gravity.CENTER_VERTICAL);
        weatherPill.setPadding(dp(14), dp(7), dp(16), dp(7));
        weatherPill.setBackground(makeGlassDrawable(0x66091220, 0x38FFFFFF, dp(22)));
        weatherPill.setClickable(true);
        weatherPill.setLongClickable(true);
        weatherPill.setOnClickListener(v -> {
            if (listener != null) listener.onDismissAmbient();
        });
        weatherPill.setOnLongClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            cycleWeatherPreview();
            return true;
        });

        weatherIconView = new WeatherIconView(context);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(24), dp(24));
        iconLp.rightMargin = dp(9);
        weatherPill.addView(weatherIconView, iconLp);

        weatherTempView = new TextView(context);
        weatherTempView.setTextColor(Color.WHITE);
        weatherTempView.setTextSize(17f);
        weatherTempView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        weatherTempView.setFontFeatureSettings("tnum");
        weatherTempView.setShadowLayer(dp(4), 0f, dp(1), 0x55000000);
        weatherPill.addView(weatherTempView);

        weatherDivider = new View(context);
        weatherDivider.setBackgroundColor(0x40FFFFFF);
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(dp(1), dp(14));
        divLp.leftMargin = dp(10);
        divLp.rightMargin = dp(10);
        weatherPill.addView(weatherDivider, divLp);

        weatherDetailsView = new TextView(context);
        weatherDetailsView.setTextColor(Color.parseColor("#E2E8F0"));
        weatherDetailsView.setTextSize(13.5f);
        weatherDetailsView.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
        weatherDetailsView.setSingleLine(true);
        weatherDetailsView.setEllipsize(TextUtils.TruncateAt.END);
        weatherPill.addView(weatherDetailsView);

        LinearLayout.LayoutParams wpLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        wpLp.bottomMargin = dp(10);
        center.addView(weatherPill, wpLp);

        // Active Voice Timer countdown pill
        timerPill = new LinearLayout(context);
        timerPill.setOrientation(LinearLayout.HORIZONTAL);
        timerPill.setGravity(Gravity.CENTER_VERTICAL);
        timerPill.setPadding(dp(14), dp(6), dp(14), dp(6));
        timerPill.setBackground(makeGlassDrawable(0x880C223D, 0x8038BDF8, dp(18)));
        timerPill.setVisibility(GONE);

        timerTextView = new TextView(context);
        timerTextView.setTextColor(Color.parseColor("#E0F2FE"));
        timerTextView.setTextSize(13.5f);
        timerTextView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        timerTextView.setFontFeatureSettings("tnum");
        timerPill.addView(timerTextView);

        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        tLp.bottomMargin = dp(10);
        center.addView(timerPill, tLp);

        // Live Now Playing frosted-glass card
        nowPlayingCard = new LinearLayout(context);
        nowPlayingCard.setOrientation(LinearLayout.HORIZONTAL);
        nowPlayingCard.setGravity(Gravity.CENTER_VERTICAL);
        nowPlayingCard.setPadding(dp(16), dp(9), dp(12), dp(9));
        nowPlayingCard.setBackground(makeGlassDrawable(0x780B1322, 0x34FFFFFF, dp(16)));
        nowPlayingCard.setClickable(true);
        nowPlayingCard.setVisibility(GONE);

        LinearLayout trackCol = new LinearLayout(context);
        trackCol.setOrientation(LinearLayout.VERTICAL);

        trackTitleView = new TextView(context);
        trackTitleView.setTextColor(Color.WHITE);
        trackTitleView.setTextSize(14.5f);
        trackTitleView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        trackTitleView.setSingleLine(true);
        trackTitleView.setEllipsize(TextUtils.TruncateAt.END);
        trackCol.addView(trackTitleView);

        trackArtistView = new TextView(context);
        trackArtistView.setTextColor(Color.parseColor("#CBD5E1"));
        trackArtistView.setTextSize(12f);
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
        LinearLayout.LayoutParams ppLp = new LinearLayout.LayoutParams(dp(40), dp(34));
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

        int cardW = Math.min(dp(470), Math.round(dm.widthPixels * 0.78f));
        LinearLayout.LayoutParams npLp = new LinearLayout.LayoutParams(cardW, LinearLayout.LayoutParams.WRAP_CONTENT);
        center.addView(nowPlayingCard, npLp);

        LayoutParams centerLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        centerLp.gravity = Gravity.CENTER;
        addView(center, centerLp);

        // 3. Subtle frosted bottom telemetry pill
        footerStatsView = new TextView(context);
        footerStatsView.setText("Hold weather to preview  ·  Tap anywhere to wake");
        footerStatsView.setTextColor(Color.parseColor("#CCDBEAFE"));
        footerStatsView.setTextSize(11f);
        footerStatsView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        footerStatsView.setPadding(dp(14), dp(5), dp(14), dp(5));
        footerStatsView.setBackground(makeGlassDrawable(0x4A050A14, 0x20FFFFFF, dp(14)));
        LayoutParams fLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        fLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        fLp.bottomMargin = dp(12);
        addView(footerStatsView, fLp);

        applyScene(WeatherBackdropView.resolveScene(-1, -1, ""));
        refreshLocalClockAndTimers(false);
    }

    public void setListener(Listener listener) {
        this.listener = listener;
    }

    public boolean isShowing() {
        return active;
    }

    public void showAmbient() {
        if (active) {
            weatherBackdrop.ensureAnimating();
            return;
        }
        active = true;
        previewIndex = -1;
        applyScene(liveScene);
        renderState();
        setAlpha(0f);
        setVisibility(VISIBLE);
        weatherBackdrop.startAnimation();
        animate().alpha(1f).setDuration(280).start();
        tickHandler.removeCallbacks(clockTicker);
        tickHandler.postDelayed(clockTicker, 250L);
    }

    public void onHostResume() {
        if (!active) return;
        weatherBackdrop.ensureAnimating();
        refreshLocalClockAndTimers(false);
        tickHandler.removeCallbacks(clockTicker);
        tickHandler.postDelayed(clockTicker, 250L);
    }

    public void hideAmbient() {
        if (!active) return;
        active = false;
        previewIndex = -1;
        tickHandler.removeCallbacks(clockTicker);
        weatherBackdrop.stopAnimation();
        setVisibility(GONE);
    }

    public void updateState(DeckModels.AmbientState st) {
        this.lastState = st;
        if (st != null && st.timers != null) {
            this.activeTimers = st.timers;
        }
        if (st != null) {
            String fallbackTxt = !st.weatherDesc.isEmpty() ? st.weatherDesc : st.weather;
            liveScene = WeatherBackdropView.resolveScene(st.weatherCode, st.weatherIsDay, fallbackTxt);
            if (previewIndex < 0) {
                applyScene(liveScene);
            }
        }
        if (active) {
            weatherBackdrop.ensureAnimating();
        }
        renderState();
    }

    public void updateTimers(List<DeckModels.TimerItem> timers) {
        this.activeTimers = timers != null ? timers : Collections.emptyList();
        refreshLocalClockAndTimers(false);
        updateClockScale();
    }

    private void cycleWeatherPreview() {
        previewIndex++;
        if (previewIndex >= PREVIEW_SCENES.length) {
            previewIndex = -1;
            applyScene(liveScene);
        } else {
            applyScene(PREVIEW_SCENES[previewIndex]);
        }
        renderWeatherPill();
    }

    private void applyScene(WeatherBackdropView.Scene scene) {
        weatherBackdrop.setScene(scene);
        weatherIconView.setScene(scene);
        colonView.setTextColor(accentForScene(scene));
    }

    private void renderState() {
        refreshLocalClockAndTimers(false);
        renderWeatherPill();

        if (lastState != null && !lastState.track.isEmpty()) {
            nowPlayingCard.setVisibility(VISIBLE);
            trackTitleView.setText(lastState.track);
            trackArtistView.setText(lastState.artist.isEmpty() ? (lastState.playing ? "Now Playing" : "Paused") : lastState.artist);
            playPauseBtn.setText(lastState.playing ? "❚❚" : "▶");
        } else {
            nowPlayingCard.setVisibility(GONE);
        }

        updateClockScale();

        if (lastState != null) {
            StringBuilder footer = new StringBuilder();
            footer.append("CPU ").append(lastState.cpuPct).append("%  ·  RAM ").append(lastState.ramPct).append("%");
            footer.append("  ·  Vol ").append(lastState.muted ? "Muted" : (lastState.volume + "%"));
            footer.append("   •   Tap anywhere to wake");
            footerStatsView.setText(footer.toString());
        }
    }

    private void renderWeatherPill() {
        if (previewIndex >= 0) {
            weatherTempView.setText(PREVIEW_LABELS[previewIndex]);
            weatherTempView.setVisibility(VISIBLE);
            weatherDivider.setVisibility(VISIBLE);
            weatherDetailsView.setText("Preview · Hold for next");
            weatherDetailsView.setVisibility(VISIBLE);
            weatherPill.setVisibility(VISIBLE);
            return;
        }

        if (lastState == null || (lastState.weather.isEmpty() && lastState.weatherTemp.isEmpty())) {
            weatherTempView.setText("Live Sky");
            weatherTempView.setVisibility(VISIBLE);
            weatherDivider.setVisibility(VISIBLE);
            weatherDetailsView.setText("Syncing weather...");
            weatherDetailsView.setVisibility(VISIBLE);
            weatherPill.setVisibility(VISIBLE);
            return;
        }

        String temp = lastState.weatherTemp;
        String desc = lastState.weatherDesc;
        if (temp.isEmpty() && !lastState.weather.isEmpty()) {
            String[] parts = lastState.weather.split("·");
            temp = parts[0].trim();
            if (desc.isEmpty() && parts.length > 1) {
                desc = parts[1].trim();
            }
        }

        if (!temp.isEmpty()) {
            weatherTempView.setText(temp);
            weatherTempView.setVisibility(VISIBLE);
        } else {
            weatherTempView.setVisibility(GONE);
        }

        StringBuilder details = new StringBuilder();
        if (!desc.isEmpty()) details.append(desc);
        if (!lastState.weatherCity.isEmpty()) {
            if (details.length() > 0) details.append("  ·  ");
            details.append(lastState.weatherCity);
        }
        if (!lastState.weatherHigh.isEmpty() && !lastState.weatherLow.isEmpty()) {
            if (details.length() > 0) details.append("  ·  ");
            details.append("H ").append(lastState.weatherHigh).append("  L ").append(lastState.weatherLow);
        }

        if (details.length() > 0) {
            weatherDetailsView.setText(details.toString());
            weatherDetailsView.setVisibility(VISIBLE);
            weatherDivider.setVisibility(!temp.isEmpty() ? VISIBLE : GONE);
        } else {
            weatherDetailsView.setVisibility(GONE);
            weatherDivider.setVisibility(GONE);
        }
        weatherPill.setVisibility(VISIBLE);
    }

    private void updateClockScale() {
        boolean needCompact = (nowPlayingCard.getVisibility() == VISIBLE)
            || (timerPill.getVisibility() == VISIBLE);
        if (needCompact == compactClockActive) return;
        compactClockActive = needCompact;
        float sp = needCompact ? compactClockSp : heroClockSp;
        hoursView.setTextSize(sp);
        colonView.setTextSize(sp * 0.88f);
        minutesView.setTextSize(sp);
        secondsView.setTextSize(sp * 0.27f);
        leftBalanceSpacer.setTextSize(sp * 0.27f);
    }

    private void refreshLocalClockAndTimers(boolean pulseColon) {
        Date now = new Date();
        hoursView.setText(hourFmt.format(now));
        minutesView.setText(minFmt.format(now));
        secondsView.setText(secFmt.format(now));
        dateHeaderView.setText(dateFmt.format(now).toUpperCase(Locale.getDefault()));

        if (pulseColon) {
            colonDimmed = !colonDimmed;
            colonView.animate().alpha(colonDimmed ? 0.42f : 0.96f).setDuration(320).start();
        } else {
            colonView.setAlpha(0.96f);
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
                timerTextView.setText("⏱  " + soonest.label + "   " + formatted);
                timerPill.setVisibility(VISIBLE);
            } else {
                timerPill.setVisibility(GONE);
            }
        } else {
            timerPill.setVisibility(GONE);
        }
        updateClockScale();
    }

    private TextView buildClockPart(Context ctx, Typeface tf, int color, float sizeSp) {
        TextView tv = new TextView(ctx);
        tv.setTextColor(color);
        tv.setTextSize(sizeSp);
        tv.setTypeface(tf);
        tv.setIncludeFontPadding(false);
        tv.setFontFeatureSettings("tnum");
        tv.setShadowLayer(dp(12), 0f, dp(3), 0x66000000);
        return tv;
    }

    private Button mediaBtn(String label) {
        Button b = new Button(getContext());
        b.setText(label);
        b.setTextColor(Color.WHITE);
        b.setTextSize(13.5f);
        b.setPadding(0, 0, 0, 0);
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(36), dp(34)));
        b.setBackground(makeGlassDrawable(0x55FFFFFF, 0x38FFFFFF, dp(11)));
        return b;
    }

    private GradientDrawable makeGlassDrawable(int fillColor, int strokeColor, int radiusPx) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(fillColor);
        bg.setCornerRadius(radiusPx);
        bg.setStroke(dp(1), strokeColor);
        return bg;
    }

    private static int accentForScene(WeatherBackdropView.Scene scene) {
        switch (scene) {
            case CLEAR_DAY:
            case PARTLY_CLOUDY_DAY:
                return Color.parseColor("#FDE68A");
            case STORM:
                return Color.parseColor("#C7D2FE");
            case SNOW_DAY:
            case SNOW_NIGHT:
                return Color.parseColor("#E0F2FE");
            case RAIN:
            case HEAVY_RAIN:
            case DRIZZLE:
                return Color.parseColor("#7DD3FC");
            case FOG_DAY:
            case FOG_NIGHT:
            case OVERCAST_DAY:
            case OVERCAST_NIGHT:
                return Color.parseColor("#CBD5E1");
            case CLEAR_NIGHT:
            case PARTLY_CLOUDY_NIGHT:
            default:
                return Color.parseColor("#93C5FD");
        }
    }

    private static float clamp(float val, float min, float max) {
        return Math.max(min, Math.min(max, val));
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
