package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;
import android.widget.ImageView;

import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public final class DeckGridView extends ViewGroup {
    public interface TileListener {
        void onTileTap(int row, int col);
        void onTileLongPress(int row, int col);
        void onSwipeNextPage();
        void onSwipePrevPage();
        void onPullDownQuickBar();
        void onUserInteraction();
    }

    private static final int EMPTY_TILE_COLOR = Color.parseColor("#141821");
    private static final int EMPTY_TILE_STROKE = Color.parseColor("#222836");

    private DeckModels.GridConfig config = new DeckModels.GridConfig(
        3, 5, 12, 22, true, "obsidian", 300, Collections.emptyList(), "home", "Mac Deck Studio", "", false
    );
    private TileView[][] slots = new TileView[0][0];
    private TileListener listener;
    private float currentCornerRadiusPx = 20f;
    private boolean hasRenderedButtons = false;

    private float downX = 0f;
    private float downY = 0f;
    private boolean trackingGesture = false;
    private int gestureMode = 0; // 0=none, 1=horizontal, 2=pulldown

    public DeckGridView(Context context) {
        super(context);
        setClipChildren(false);
        setClipToPadding(false);
        rebuildGrid();
    }

    public void setTileListener(TileListener listener) {
        this.listener = listener;
    }

    public boolean hasRenderedButtons() {
        return hasRenderedButtons;
    }

    public void setGridConfig(DeckModels.GridConfig newConfig) {
        if (newConfig == null) return;
        boolean same = config != null && config.sameLayout(newConfig);
        this.config = newConfig;
        if (same && slots.length == newConfig.rows && (slots.length == 0 || slots[0].length == newConfig.columns)) {
            return;
        }
        rebuildGrid();
        requestLayout();
    }

    public void setButtons(List<DeckModels.DeckButton> buttons, int slideDirection) {
        hasRenderedButtons = true;
        Map<Integer, DeckModels.DeckButton> byKey = new HashMap<>();
        if (buttons != null) {
            for (DeckModels.DeckButton btn : buttons) {
                if (btn.row >= 0 && btn.row < config.rows && btn.col >= 0 && btn.col < config.columns) {
                    byKey.put((btn.row << 8) | btn.col, btn);
                }
            }
        }
        for (int r = 0; r < config.rows; r++) {
            for (int c = 0; c < config.columns; c++) {
                TileView tv = slots[r][c];
                DeckModels.DeckButton btn = byKey.get((r << 8) | c);
                tv.bind(btn, config.buttonBackground, currentCornerRadiusPx);
            }
        }
        if (slideDirection != 0) {
            float offset = slideDirection * 32f * getResources().getDisplayMetrics().density;
            setTranslationX(offset);
            setAlpha(0.65f);
            animate().translationX(0f).alpha(1f).setDuration(170).start();
        }
    }

    private void rebuildGrid() {
        removeAllViews();
        slots = new TileView[config.rows][config.columns];
        for (int r = 0; r < config.rows; r++) {
            for (int c = 0; c < config.columns; c++) {
                TileView tv = new TileView(getContext(), this, r, c);
                tv.bind(null, config.buttonBackground, currentCornerRadiusPx);
                slots[r][c] = tv;
                addView(tv);
            }
        }
    }

    void dispatchTap(int row, int col) {
        if (listener != null) {
            listener.onUserInteraction();
            listener.onTileTap(row, col);
        }
    }

    void dispatchLongPress(int row, int col) {
        if (listener != null) {
            listener.onUserInteraction();
            listener.onTileLongPress(row, col);
        }
    }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent ev) {
        float density = getResources().getDisplayMetrics().density;
        float swipeSlop = 28f * density;
        int action = ev.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            downX = ev.getX();
            downY = ev.getY();
            trackingGesture = true;
            gestureMode = 0;
            if (listener != null) listener.onUserInteraction();
            return false;
        } else if (action == MotionEvent.ACTION_MOVE && trackingGesture) {
            float dx = ev.getX() - downX;
            float dy = ev.getY() - downY;
            if (Math.abs(dx) > swipeSlop && Math.abs(dx) > Math.abs(dy) * 1.45f) {
                gestureMode = 1;
                return true;
            }
            if (downY < 76f * density && dy > swipeSlop && dy > Math.abs(dx) * 1.5f) {
                gestureMode = 2;
                return true;
            }
        } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            trackingGesture = false;
            gestureMode = 0;
        }
        return false;
    }

    @Override
    public boolean onTouchEvent(MotionEvent ev) {
        float density = getResources().getDisplayMetrics().density;
        float triggerDist = 48f * density;
        int action = ev.getActionMasked();
        if (action == MotionEvent.ACTION_UP && trackingGesture) {
            float dx = ev.getX() - downX;
            float dy = ev.getY() - downY;
            trackingGesture = false;
            if (gestureMode == 1 && Math.abs(dx) >= triggerDist) {
                if (dx < 0) {
                    if (listener != null) listener.onSwipeNextPage();
                } else {
                    if (listener != null) listener.onSwipePrevPage();
                }
                gestureMode = 0;
                return true;
            } else if (gestureMode == 2 && dy >= triggerDist) {
                if (listener != null) listener.onPullDownQuickBar();
                gestureMode = 0;
                return true;
            }
            gestureMode = 0;
        } else if (action == MotionEvent.ACTION_CANCEL) {
            trackingGesture = false;
            gestureMode = 0;
        }
        return true;
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int w = MeasureSpec.getSize(widthMeasureSpec);
        int h = MeasureSpec.getSize(heightMeasureSpec);
        setMeasuredDimension(w, h);

        if (config.rows <= 0 || config.columns <= 0 || w <= 0 || h <= 0) return;

        float density = getResources().getDisplayMetrics().density;
        int outerPad = Math.max(Math.round(10 * density), Math.round(Math.min(w, h) * 0.038f));
        int spacing = Math.round(config.buttonSpacing * density * 0.72f);

        int availW = Math.max(1, w - (outerPad * 2) - ((config.columns - 1) * spacing));
        int availH = Math.max(1, h - (outerPad * 2) - ((config.rows - 1) * spacing));
        int tileSize = Math.max(24, Math.min(availW / config.columns, availH / config.rows));

        float radiusPx = Math.min(tileSize * 0.45f, config.buttonRadius * (tileSize / 150f));
        if (Math.abs(radiusPx - currentCornerRadiusPx) > 0.5f) {
            currentCornerRadiusPx = radiusPx;
            for (int r = 0; r < config.rows; r++) {
                for (int c = 0; c < config.columns; c++) {
                    slots[r][c].updateCornerRadius(currentCornerRadiusPx);
                }
            }
        }

        int childSpec = MeasureSpec.makeMeasureSpec(tileSize, MeasureSpec.EXACTLY);
        for (int r = 0; r < config.rows; r++) {
            for (int c = 0; c < config.columns; c++) {
                slots[r][c].measure(childSpec, childSpec);
            }
        }
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int w = r - l;
        int h = b - t;
        if (config.rows <= 0 || config.columns <= 0 || w <= 0 || h <= 0) return;

        float density = getResources().getDisplayMetrics().density;
        int outerPad = Math.max(Math.round(10 * density), Math.round(Math.min(w, h) * 0.038f));
        int spacing = Math.round(config.buttonSpacing * density * 0.72f);

        int availW = Math.max(1, w - (outerPad * 2) - ((config.columns - 1) * spacing));
        int availH = Math.max(1, h - (outerPad * 2) - ((config.rows - 1) * spacing));
        int tileSize = Math.max(24, Math.min(availW / config.columns, availH / config.rows));

        int totalW = (config.columns * tileSize) + ((config.columns - 1) * spacing);
        int totalH = (config.rows * tileSize) + ((config.rows - 1) * spacing);
        int startX = (w - totalW) / 2;
        int startY = (h - totalH) / 2;

        for (int row = 0; row < config.rows; row++) {
            int top = startY + row * (tileSize + spacing);
            for (int col = 0; col < config.columns; col++) {
                int left = startX + col * (tileSize + spacing);
                slots[row][col].layout(left, top, left + tileSize, top + tileSize);
            }
        }
    }

    private static final class RoundedOutlineProvider extends ViewOutlineProvider {
        float radiusPx = 20f;

        @Override
        public void getOutline(View view, Outline outline) {
            outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), radiusPx);
        }
    }

    private static final class TileView extends FrameLayout {
        private final DeckGridView parent;
        private final int row;
        private final int col;
        private final ImageView imageView;
        private final View pressOverlay;
        private final RoundedOutlineProvider outlineProvider = new RoundedOutlineProvider();
        private final Handler repeatHandler = new Handler(Looper.getMainLooper());
        private float cornerRadiusPx;
        private boolean hasButton = false;
        private boolean repeatable = false;
        private boolean repeatFired = false;
        private String lastIconKey = null;
        private int lastBgColor = 0;
        private boolean lastShowEmptyBg = true;

        private final Runnable repeatRunnable = new Runnable() {
            @Override
            public void run() {
                if (!hasButton || !repeatable) return;
                repeatFired = true;
                performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                parent.dispatchTap(row, col);
                repeatHandler.postDelayed(this, 160L);
            }
        };

        TileView(Context context, DeckGridView parent, int row, int col) {
            super(context);
            this.parent = parent;
            this.row = row;
            this.col = col;
            this.cornerRadiusPx = 20f;
            this.outlineProvider.radiusPx = this.cornerRadiusPx;

            setClickable(true);
            setLongClickable(true);
            setFocusable(true);
            setClipToOutline(true);
            setOutlineProvider(outlineProvider);

            imageView = new ImageView(context);
            imageView.setScaleType(ImageView.ScaleType.FIT_XY);
            addView(imageView, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

            pressOverlay = new View(context);
            pressOverlay.setBackgroundColor(0x36FFFFFF);
            pressOverlay.setAlpha(0f);
            addView(pressOverlay, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

            setOnTouchListener((v, event) -> {
                if (!hasButton) return false;
                int action = event.getActionMasked();
                if (action == MotionEvent.ACTION_DOWN) {
                    repeatFired = false;
                    v.animate().scaleX(0.93f).scaleY(0.93f).setDuration(65).start();
                    pressOverlay.animate().alpha(1f).setDuration(65).start();
                    if (repeatable) {
                        repeatHandler.removeCallbacks(repeatRunnable);
                        repeatHandler.postDelayed(repeatRunnable, 340L);
                    }
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    repeatHandler.removeCallbacks(repeatRunnable);
                    v.animate().scaleX(1f).scaleY(1f).setDuration(130).start();
                    pressOverlay.animate().alpha(0f).setDuration(150).start();
                }
                return false;
            });

            setOnClickListener(v -> {
                if (!hasButton) return;
                if (repeatFired) {
                    repeatFired = false;
                    return;
                }
                v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                parent.dispatchTap(row, col);
            });

            setOnLongClickListener(v -> {
                if (repeatable) return true;
                repeatHandler.removeCallbacks(repeatRunnable);
                v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                v.animate().scaleX(1f).scaleY(1f).setDuration(110).start();
                pressOverlay.animate().alpha(0f).setDuration(120).start();
                parent.dispatchLongPress(row, col);
                return true;
            });
        }

        void updateCornerRadius(float radiusPx) {
            this.cornerRadiusPx = radiusPx;
            this.outlineProvider.radiusPx = radiusPx;
            invalidateOutline();
            if (!hasButton) {
                applyEmptyBackground(lastShowEmptyBg);
            }
        }

        void bind(DeckModels.DeckButton btn, boolean showEmptyBg, float radiusPx) {
            boolean radiusChanged = Math.abs(this.cornerRadiusPx - radiusPx) > 0.5f;
            this.cornerRadiusPx = radiusPx;
            this.outlineProvider.radiusPx = radiusPx;
            if (radiusChanged) {
                invalidateOutline();
            }

            if (btn == null) {
                repeatHandler.removeCallbacks(repeatRunnable);
                boolean wasPopulated = hasButton;
                hasButton = false;
                repeatable = false;
                lastIconKey = null;
                lastBgColor = 0;
                if (wasPopulated || lastShowEmptyBg != showEmptyBg || radiusChanged || getBackground() == null) {
                    lastShowEmptyBg = showEmptyBg;
                    imageView.setImageDrawable(null);
                    imageView.setVisibility(GONE);
                    applyEmptyBackground(showEmptyBg);
                }
                return;
            }

            repeatable = btn.repeatable;
            boolean keyChanged = (btn.iconKey == null && lastIconKey != null)
                || (btn.iconKey != null && !btn.iconKey.equals(lastIconKey));
            boolean colorChanged = btn.bgColor != lastBgColor;

            if (!hasButton || colorChanged) {
                setBackgroundColor(btn.bgColor);
                lastBgColor = btn.bgColor;
            }
            if (!hasButton || keyChanged) {
                Bitmap bmp = btn.iconBitmap;
                if (bmp != null && !bmp.isRecycled()) {
                    imageView.setVisibility(VISIBLE);
                    imageView.setImageBitmap(bmp);
                } else {
                    imageView.setImageDrawable(null);
                    imageView.setVisibility(GONE);
                }
                lastIconKey = btn.iconKey;
            }
            hasButton = true;
        }

        private void applyEmptyBackground(boolean showEmptyBg) {
            if (!showEmptyBg) {
                setBackgroundColor(Color.TRANSPARENT);
                return;
            }
            GradientDrawable gd = new GradientDrawable();
            gd.setShape(GradientDrawable.RECTANGLE);
            gd.setColor(EMPTY_TILE_COLOR);
            gd.setCornerRadius(cornerRadiusPx);
            gd.setStroke(Math.max(1, Math.round(getResources().getDisplayMetrics().density)), EMPTY_TILE_STROKE);
            setBackground(gd);
        }
    }
}
