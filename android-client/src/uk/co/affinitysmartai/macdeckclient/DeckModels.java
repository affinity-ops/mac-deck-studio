package uk.co.affinitysmartai.macdeckclient;

import android.graphics.Bitmap;
import android.graphics.Color;

import java.util.Collections;
import java.util.List;

public final class DeckModels {
    private DeckModels() {}

    public static final class GridConfig {
        public final int rows;
        public final int columns;
        public final int buttonSpacing;
        public final int buttonRadius;
        public final boolean buttonBackground;
        public final String theme;
        public final int ambientTimeoutSec;
        public final List<String> pages;
        public final String currentPage;
        public final String machineName;
        public final String clientApkVersion;
        public final boolean clientApkAvailable;

        public GridConfig(
            int rows,
            int columns,
            int buttonSpacing,
            int buttonRadius,
            boolean buttonBackground,
            String theme,
            int ambientTimeoutSec,
            List<String> pages,
            String currentPage,
            String machineName,
            String clientApkVersion,
            boolean clientApkAvailable
        ) {
            this.rows = clamp(rows, 1, 6);
            this.columns = clamp(columns, 1, 8);
            this.buttonSpacing = clamp(buttonSpacing, 0, 40);
            this.buttonRadius = clamp(buttonRadius, 0, 50);
            this.buttonBackground = buttonBackground;
            this.theme = (theme == null || theme.isEmpty()) ? "obsidian" : theme;
            this.ambientTimeoutSec = Math.max(0, Math.min(3600, ambientTimeoutSec));
            this.pages = pages != null ? pages : Collections.emptyList();
            this.currentPage = currentPage != null ? currentPage : "home";
            this.machineName = machineName != null ? machineName : "Mac Deck Studio";
            this.clientApkVersion = clientApkVersion != null ? clientApkVersion : "";
            this.clientApkAvailable = clientApkAvailable;
        }

        public boolean sameLayout(GridConfig other) {
            if (other == null) return false;
            return rows == other.rows
                && columns == other.columns
                && buttonSpacing == other.buttonSpacing
                && buttonRadius == other.buttonRadius
                && buttonBackground == other.buttonBackground;
        }
    }

    public static final class DeckButton {
        public final int row;
        public final int col;
        public final int bgColor;
        public final String iconKey;
        public final Bitmap iconBitmap;
        public final boolean repeatable;

        public DeckButton(int row, int col, int bgColor, String iconKey, Bitmap iconBitmap, boolean repeatable) {
            this.row = row;
            this.col = col;
            this.bgColor = bgColor;
            this.iconKey = iconKey;
            this.iconBitmap = iconBitmap;
            this.repeatable = repeatable;
        }
    }

    public static final class PagePayload {
        public final String currentPage;
        public final List<String> pages;
        public final int pageIndex;
        public final int totalPages;
        public final List<DeckButton> buttons;

        public PagePayload(String currentPage, List<String> pages, int pageIndex, int totalPages, List<DeckButton> buttons) {
            this.currentPage = currentPage != null ? currentPage : "home";
            this.pages = pages != null ? pages : Collections.emptyList();
            this.pageIndex = pageIndex;
            this.totalPages = Math.max(0, totalPages);
            this.buttons = buttons != null ? buttons : Collections.emptyList();
        }
    }

    public static final class TimerItem {
        public final String id;
        public final String label;
        public final long endsAt;
        public final int remainingSec;

        public TimerItem(String id, String label, long endsAt, int remainingSec) {
            this.id = id != null ? id : "";
            this.label = (label != null && !label.isEmpty()) ? label : "Timer";
            this.endsAt = endsAt;
            this.remainingSec = Math.max(0, remainingSec);
        }
    }

    public static final class VoiceState {
        public final String state;
        public final boolean paused;
        public final String heard;
        public final String reply;
        public final List<TimerItem> timers;
        public final String ringingTimerId;
        public final String ringingTimerLabel;

        public VoiceState(
            String state,
            boolean paused,
            String heard,
            String reply,
            List<TimerItem> timers,
            String ringingTimerId,
            String ringingTimerLabel
        ) {
            this.state = state != null ? state : "off";
            this.paused = paused;
            this.heard = heard != null ? heard : "";
            this.reply = reply != null ? reply : "";
            this.timers = timers != null ? timers : Collections.emptyList();
            this.ringingTimerId = ringingTimerId;
            this.ringingTimerLabel = ringingTimerLabel;
        }
    }

    public static final class AmbientState {
        public final String time;
        public final String date;
        public final int volume;
        public final boolean muted;
        public final boolean playing;
        public final String track;
        public final String artist;
        public final String weather;
        public final String weatherCity;
        public final String weatherTemp;
        public final String weatherDesc;
        public final int weatherCode;
        public final int weatherIsDay;
        public final String weatherFeelsLike;
        public final String weatherHigh;
        public final String weatherLow;
        public final int cpuPct;
        public final int ramPct;
        public final String frontApp;
        public final List<TimerItem> timers;

        public AmbientState(
            String time,
            String date,
            int volume,
            boolean muted,
            boolean playing,
            String track,
            String artist,
            String weather,
            String weatherCity,
            String weatherTemp,
            String weatherDesc,
            int weatherCode,
            int weatherIsDay,
            String weatherFeelsLike,
            String weatherHigh,
            String weatherLow,
            int cpuPct,
            int ramPct,
            String frontApp,
            List<TimerItem> timers
        ) {
            this.time = time != null ? time : "";
            this.date = date != null ? date : "";
            this.volume = clamp(volume, 0, 100);
            this.muted = muted;
            this.playing = playing;
            this.track = track != null ? track : "";
            this.artist = artist != null ? artist : "";
            this.weather = weather != null ? weather : "";
            this.weatherCity = weatherCity != null ? weatherCity : "";
            this.weatherTemp = weatherTemp != null ? weatherTemp : "";
            this.weatherDesc = weatherDesc != null ? weatherDesc : "";
            this.weatherCode = weatherCode;
            this.weatherIsDay = weatherIsDay;
            this.weatherFeelsLike = weatherFeelsLike != null ? weatherFeelsLike : "";
            this.weatherHigh = weatherHigh != null ? weatherHigh : "";
            this.weatherLow = weatherLow != null ? weatherLow : "";
            this.cpuPct = clamp(cpuPct, 0, 100);
            this.ramPct = clamp(ramPct, 0, 100);
            this.frontApp = frontApp != null ? frontApp : "";
            this.timers = timers != null ? timers : Collections.emptyList();
        }
    }

    public static final class DiscoveredHost {
        public final String ip;
        public final String machineName;
        public final boolean blocked403;

        public DiscoveredHost(String ip, String machineName, boolean blocked403) {
            this.ip = ip;
            this.machineName = machineName;
            this.blocked403 = blocked403;
        }
    }

    public static final class MacProfile {
        public final String name;
        public final String host;
        public final int port;
        public final String token;

        public MacProfile(String name, String host, int port, String token) {
            this.name = (name == null || name.trim().isEmpty()) ? host : name.trim();
            this.host = host != null ? host.trim() : "";
            this.port = (port >= 1024 && port <= 65535) ? port : 8191;
            this.token = token != null ? token.trim() : "";
        }
    }

    public static int parseColorSafe(String hex, int fallback) {
        if (hex == null) return fallback;
        String clean = hex.trim();
        if (clean.isEmpty()) return fallback;
        if (!clean.startsWith("#")) clean = "#" + clean;
        try {
            return Color.parseColor(clean);
        } catch (IllegalArgumentException ignored) {
            return fallback;
        }
    }

    public static boolean isNewerVersion(String latest, String current) {
        if (latest == null || latest.isEmpty() || current == null || current.isEmpty()) return false;
        String[] a = latest.replaceFirst("^[vV]", "").split("\\.");
        String[] b = current.replaceFirst("^[vV]", "").split("\\.");
        for (int i = 0; i < 3; i++) {
            int ai = i < a.length ? parseIntSafe(a[i]) : 0;
            int bi = i < b.length ? parseIntSafe(b[i]) : 0;
            if (ai > bi) return true;
            if (ai < bi) return false;
        }
        return false;
    }

    private static int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.replaceAll("[^0-9]", ""));
        } catch (Exception e) {
            return 0;
        }
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }
}
