package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.View;

/**
 * Crisp custom-drawn multicolor vector weather icon for the Echo Ambient Clock weather pill.
 */
public final class WeatherIconView extends View {
    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path pathTmp = new Path();
    private final Path cutTmp = new Path();
    private final RectF rectTmp = new RectF();
    private WeatherBackdropView.Scene scene = WeatherBackdropView.Scene.CLEAR_NIGHT;

    public WeatherIconView(Context context) {
        super(context);
        fillPaint.setStyle(Paint.Style.FILL);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setStrokeJoin(Paint.Join.ROUND);
    }

    public void setScene(WeatherBackdropView.Scene next) {
        if (next == null || next == this.scene) return;
        this.scene = next;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth();
        float h = getHeight();
        if (w <= 0f || h <= 0f) return;
        float s = Math.min(w, h);
        float cx = w * 0.5f;
        float cy = h * 0.5f;

        switch (scene) {
            case CLEAR_DAY:
                drawSun(canvas, cx, cy, s * 0.24f, s * 0.39f, s * 0.075f);
                break;
            case CLEAR_NIGHT:
                drawMoon(canvas, cx, cy, s * 0.32f);
                break;
            case PARTLY_CLOUDY_DAY:
                drawSun(canvas, cx + s * 0.14f, cy - s * 0.14f, s * 0.16f, s * 0.27f, s * 0.055f);
                drawCloud(canvas, cx - s * 0.05f, cy + s * 0.10f, s * 0.34f, Color.parseColor("#F8FAFC"));
                break;
            case PARTLY_CLOUDY_NIGHT:
                drawMoon(canvas, cx + s * 0.15f, cy - s * 0.15f, s * 0.21f);
                drawCloud(canvas, cx - s * 0.05f, cy + s * 0.10f, s * 0.34f, Color.parseColor("#CBD5E1"));
                break;
            case OVERCAST_DAY:
            case OVERCAST_NIGHT:
                drawCloud(canvas, cx + s * 0.10f, cy - s * 0.08f, s * 0.28f, Color.parseColor("#94A3B8"));
                drawCloud(canvas, cx - s * 0.05f, cy + s * 0.08f, s * 0.35f, Color.parseColor("#E2E8F0"));
                break;
            case FOG_DAY:
            case FOG_NIGHT:
                drawCloud(canvas, cx, cy - s * 0.08f, s * 0.32f, Color.parseColor("#CBD5E1"));
                strokePaint.setColor(Color.parseColor("#94A3B8"));
                strokePaint.setStrokeWidth(s * 0.075f);
                canvas.drawLine(cx - s * 0.28f, cy + s * 0.22f, cx + s * 0.24f, cy + s * 0.22f, strokePaint);
                canvas.drawLine(cx - s * 0.18f, cy + s * 0.35f, cx + s * 0.30f, cy + s * 0.35f, strokePaint);
                break;
            case DRIZZLE:
            case RAIN:
            case HEAVY_RAIN:
                drawCloud(canvas, cx, cy - s * 0.10f, s * 0.34f, Color.parseColor("#E2E8F0"));
                strokePaint.setColor(Color.parseColor("#38BDF8"));
                strokePaint.setStrokeWidth(s * 0.07f);
                float dropCount = scene == WeatherBackdropView.Scene.DRIZZLE ? 2 : 3;
                float startX = dropCount == 2 ? cx - s * 0.11f : cx - s * 0.18f;
                float step = dropCount == 2 ? s * 0.22f : s * 0.18f;
                for (int i = 0; i < dropCount; i++) {
                    float dx = startX + i * step;
                    float dy = cy + s * 0.17f + (i % 2) * s * 0.05f;
                    canvas.drawLine(dx, dy, dx - s * 0.05f, dy + s * 0.17f, strokePaint);
                }
                break;
            case STORM:
                drawCloud(canvas, cx, cy - s * 0.12f, s * 0.34f, Color.parseColor("#CBD5E1"));
                fillPaint.setColor(Color.parseColor("#FACC15"));
                pathTmp.reset();
                pathTmp.moveTo(cx + s * 0.03f, cy + s * 0.07f);
                pathTmp.lineTo(cx - s * 0.11f, cy + s * 0.25f);
                pathTmp.lineTo(cx - s * 0.01f, cy + s * 0.25f);
                pathTmp.lineTo(cx - s * 0.07f, cy + s * 0.43f);
                pathTmp.lineTo(cx + s * 0.13f, cy + s * 0.21f);
                pathTmp.lineTo(cx + s * 0.02f, cy + s * 0.21f);
                pathTmp.close();
                canvas.drawPath(pathTmp, fillPaint);
                break;
            case SNOW_DAY:
            case SNOW_NIGHT:
                drawCloud(canvas, cx, cy - s * 0.10f, s * 0.34f, Color.parseColor("#E2E8F0"));
                fillPaint.setColor(Color.parseColor("#BAE6FD"));
                float fr = s * 0.055f;
                canvas.drawCircle(cx - s * 0.18f, cy + s * 0.24f, fr, fillPaint);
                canvas.drawCircle(cx, cy + s * 0.31f, fr, fillPaint);
                canvas.drawCircle(cx + s * 0.18f, cy + s * 0.24f, fr, fillPaint);
                break;
        }
    }

    private void drawSun(Canvas canvas, float cx, float cy, float coreR, float rayOuter, float rayStroke) {
        strokePaint.setColor(Color.parseColor("#FDE047"));
        strokePaint.setStrokeWidth(rayStroke);
        float rayInner = coreR + rayStroke * 0.9f;
        for (int i = 0; i < 8; i++) {
            double rad = Math.toRadians(i * 45.0);
            float cos = (float) Math.cos(rad);
            float sin = (float) Math.sin(rad);
            canvas.drawLine(cx + cos * rayInner, cy + sin * rayInner, cx + cos * rayOuter, cy + sin * rayOuter, strokePaint);
        }
        fillPaint.setColor(Color.parseColor("#FBBF24"));
        canvas.drawCircle(cx, cy, coreR, fillPaint);
    }

    private void drawMoon(Canvas canvas, float cx, float cy, float r) {
        fillPaint.setColor(Color.parseColor("#F1F5F9"));
        pathTmp.reset();
        pathTmp.addCircle(cx, cy, r, Path.Direction.CW);
        cutTmp.reset();
        cutTmp.addCircle(cx + r * 0.44f, cy - r * 0.22f, r * 0.86f, Path.Direction.CW);
        pathTmp.op(cutTmp, Path.Op.DIFFERENCE);
        canvas.drawPath(pathTmp, fillPaint);

        // Tiny companion star
        fillPaint.setColor(Color.parseColor("#FEF08A"));
        canvas.drawCircle(cx + r * 0.56f, cy - r * 0.44f, r * 0.14f, fillPaint);
    }

    private void drawCloud(Canvas canvas, float cx, float cy, float r, int color) {
        fillPaint.setColor(color);
        rectTmp.set(cx - r * 0.92f, cy - r * 0.12f, cx + r * 0.92f, cy + r * 0.52f);
        canvas.drawRoundRect(rectTmp, r * 0.34f, r * 0.34f, fillPaint);
        canvas.drawCircle(cx - r * 0.34f, cy - r * 0.08f, r * 0.48f, fillPaint);
        canvas.drawCircle(cx + r * 0.24f, cy - r * 0.22f, r * 0.56f, fillPaint);
        canvas.drawCircle(cx + r * 0.58f, cy + r * 0.06f, r * 0.36f, fillPaint);
    }
}
