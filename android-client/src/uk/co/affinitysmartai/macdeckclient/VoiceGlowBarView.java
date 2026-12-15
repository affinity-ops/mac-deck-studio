package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;

public final class VoiceGlowBarView extends View {
    public enum Mode {
        HIDDEN,
        AWAKE,
        SPEAKING
    }

    private final Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private Mode mode = Mode.HIDDEN;
    private long startMs = 0L;

    public VoiceGlowBarView(Context context) {
        super(context);
        setVisibility(GONE);
    }

    public void setMode(Mode nextMode) {
        if (nextMode == null) nextMode = Mode.HIDDEN;
        if (this.mode == nextMode) return;
        this.mode = nextMode;
        if (nextMode == Mode.HIDDEN) {
            setVisibility(GONE);
        } else {
            startMs = SystemClock.uptimeMillis();
            setVisibility(VISIBLE);
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (mode != Mode.HIDDEN && getWindowVisibility() == VISIBLE) {
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(visibility);
        if (mode != Mode.HIDDEN && visibility == VISIBLE) {
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (mode == Mode.HIDDEN) return;

        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        double elapsed = (SystemClock.uptimeMillis() - startMs) / 1000.0;
        float pulse = 0.5f + 0.5f * (float) Math.sin(elapsed * (mode == Mode.SPEAKING ? 5.2 : 3.4));
        float sweep = 0.5f + 0.25f * (float) Math.sin(elapsed * 2.3);

        int cOuter = Color.TRANSPARENT;
        int cMid = mode == Mode.SPEAKING ? Color.parseColor("#22C55E") : Color.parseColor("#00D2FF");
        int cCore = mode == Mode.SPEAKING ? Color.parseColor("#38BDF8") : Color.parseColor("#E0F2FE");

        float halfSpread = w * (0.28f + 0.14f * pulse);
        float centerX = w * sweep;
        float x0 = Math.max(0f, centerX - halfSpread);
        float x1 = Math.min((float) w, centerX + halfSpread);

        // Soft upper halo
        int haloAlpha = Math.round(70 + 75 * pulse);
        int haloColor = Color.argb(haloAlpha, Color.red(cMid), Color.green(cMid), Color.blue(cMid));
        glowPaint.setShader(new LinearGradient(
            0f, 0f, 0f, (float) h,
            new int[] { Color.TRANSPARENT, haloColor },
            new float[] { 0f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(x0, 0f, x1, h, glowPaint);

        // Crisp glowing bottom bar
        float barH = Math.max(4f, h * 0.30f);
        barPaint.setShader(new LinearGradient(
            0f, 0f, (float) w, 0f,
            new int[] { cOuter, cMid, cCore, cMid, cOuter },
            new float[] { 0.04f, Math.max(0.12f, sweep - 0.22f), sweep, Math.min(0.88f, sweep + 0.22f), 0.96f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, h - barH, w, h, barPaint);

        if (getWindowVisibility() == VISIBLE && isAttachedToWindow()) {
            postInvalidateOnAnimation();
        }
    }
}
