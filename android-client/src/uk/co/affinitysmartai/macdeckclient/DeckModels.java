package uk.co.affinitysmartai.macdeckclient;

import android.graphics.Bitmap;
import android.graphics.Color;

public final class DeckModels {
    private DeckModels() {}

    public static final class GridConfig {
        public final int rows;
        public final int columns;
        public final int buttonSpacing;
        public final int buttonRadius;
        public final boolean buttonBackground;

        public GridConfig(int rows, int columns, int buttonSpacing, int buttonRadius, boolean buttonBackground) {
            this.rows = clamp(rows, 1, 6);
            this.columns = clamp(columns, 1, 8);
            this.buttonSpacing = clamp(buttonSpacing, 0, 40);
            this.buttonRadius = clamp(buttonRadius, 0, 50);
            this.buttonBackground = buttonBackground;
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

        public DeckButton(int row, int col, int bgColor, String iconKey, Bitmap iconBitmap) {
            this.row = row;
            this.col = col;
            this.bgColor = bgColor;
            this.iconKey = iconKey;
            this.iconBitmap = iconBitmap;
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

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }
}
