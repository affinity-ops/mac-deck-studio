package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;

import java.util.Calendar;
import java.util.Locale;

/**
 * Hardware-accelerated, zero-dependency animated weather backdrop for the Echo Show 5 Ambient Clock.
 * Dynamically adapts its sky palette, lighting, clouds, stars/moon, rain, snow, fog, and lightning
 * to the live WMO weather condition and day/night cycle.
 */
public final class WeatherBackdropView extends View {
    public enum Scene {
        CLEAR_DAY,
        CLEAR_NIGHT,
        PARTLY_CLOUDY_DAY,
        PARTLY_CLOUDY_NIGHT,
        OVERCAST_DAY,
        OVERCAST_NIGHT,
        FOG_DAY,
        FOG_NIGHT,
        DRIZZLE,
        RAIN,
        HEAVY_RAIN,
        STORM,
        SNOW_DAY,
        SNOW_NIGHT
    }

    private static final long TRANSITION_MS = 1100L;

    // Deterministic particle pools (pre-allocated to avoid GC churn inside onDraw)
    private static final int STAR_COUNT = 56;
    private static final int MAX_RAIN_COUNT = 135;
    private static final int SNOW_COUNT = 78;
    private static final int BOKEH_COUNT = 22;

    private final float[] starX = new float[STAR_COUNT];
    private final float[] starY = new float[STAR_COUNT];
    private final float[] starR = new float[STAR_COUNT];
    private final float[] starPhase = new float[STAR_COUNT];
    private final float[] starSpeed = new float[STAR_COUNT];
    private final int[] starColor = new int[STAR_COUNT];

    private final float[] rainX = new float[MAX_RAIN_COUNT];
    private final float[] rainY = new float[MAX_RAIN_COUNT];
    private final float[] rainSpeed = new float[MAX_RAIN_COUNT];
    private final float[] rainLen = new float[MAX_RAIN_COUNT];
    private final float[] rainDepth = new float[MAX_RAIN_COUNT];

    private final float[] snowX = new float[SNOW_COUNT];
    private final float[] snowY = new float[SNOW_COUNT];
    private final float[] snowSpeed = new float[SNOW_COUNT];
    private final float[] snowR = new float[SNOW_COUNT];
    private final float[] snowPhase = new float[SNOW_COUNT];
    private final float[] snowDrift = new float[SNOW_COUNT];

    private final float[] bokehX = new float[BOKEH_COUNT];
    private final float[] bokehY = new float[BOKEH_COUNT];
    private final float[] bokehR = new float[BOKEH_COUNT];
    private final float[] bokehSpeed = new float[BOKEH_COUNT];
    private final float[] bokehPhase = new float[BOKEH_COUNT];

    private final Paint skyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shaderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint scrimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path boltPath = new Path();
    private final Path branchPath = new Path();
    private final Path moonCutPath = new Path();

    private Scene currentScene = Scene.CLEAR_NIGHT;
    private Scene previousScene = Scene.CLEAR_NIGHT;
    private long transitionStartMs = 0L;
    private boolean animating = false;
    private long animStartMs = SystemClock.uptimeMillis();
    private long lastFrameMs = 0L;
    private float simTime = 0f;

    // Cached sky gradient state
    private int cachedW = 0;
    private int cachedH = 0;
    private int cachedTopColor = 0;
    private int cachedMidColor = 0;
    private int cachedBotColor = 0;

    // Storm lightning state
    private float nextLightningAt = 4.2f;
    private float lightningStartAt = -10f;
    private float lightningXFrac = 0.72f;
    private int lightningSeed = 1;

    private final float density;

    public WeatherBackdropView(Context context) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setStrokeJoin(Paint.Join.ROUND);

        initParticles();
        currentScene = resolveDefaultTimeScene();
        previousScene = currentScene;
    }

    public static Scene resolveScene(int weatherCode, int weatherIsDay, String weatherText) {
        boolean isDay;
        if (weatherIsDay == 1) {
            isDay = true;
        } else if (weatherIsDay == 0) {
            isDay = false;
        } else {
            int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
            isDay = hour >= 6 && hour < 20;
        }

        if (weatherCode >= 0) {
            if (weatherCode == 0 || weatherCode == 1) {
                return isDay ? Scene.CLEAR_DAY : Scene.CLEAR_NIGHT;
            }
            if (weatherCode == 2) {
                return isDay ? Scene.PARTLY_CLOUDY_DAY : Scene.PARTLY_CLOUDY_NIGHT;
            }
            if (weatherCode == 3) {
                return isDay ? Scene.OVERCAST_DAY : Scene.OVERCAST_NIGHT;
            }
            if (weatherCode == 45 || weatherCode == 48) {
                return isDay ? Scene.FOG_DAY : Scene.FOG_NIGHT;
            }
            if (weatherCode >= 51 && weatherCode <= 57) {
                return Scene.DRIZZLE;
            }
            if (weatherCode == 65 || weatherCode == 67 || weatherCode == 82) {
                return Scene.HEAVY_RAIN;
            }
            if ((weatherCode >= 61 && weatherCode <= 67) || (weatherCode >= 80 && weatherCode <= 82)) {
                return Scene.RAIN;
            }
            if ((weatherCode >= 71 && weatherCode <= 77) || weatherCode == 85 || weatherCode == 86) {
                return isDay ? Scene.SNOW_DAY : Scene.SNOW_NIGHT;
            }
            if (weatherCode >= 95 && weatherCode <= 99) {
                return Scene.STORM;
            }
        }

        String txt = weatherText == null ? "" : weatherText.toLowerCase(Locale.US);
        if (!txt.isEmpty()) {
            if (txt.contains("storm") || txt.contains("thunder")) return Scene.STORM;
            if (txt.contains("snow") || txt.contains("sleet") || txt.contains("blizzard")) {
                return isDay ? Scene.SNOW_DAY : Scene.SNOW_NIGHT;
            }
            if (txt.contains("heavy rain") || txt.contains("heavy shower") || txt.contains("downpour")) {
                return Scene.HEAVY_RAIN;
            }
            if (txt.contains("drizzle")) return Scene.DRIZZLE;
            if (txt.contains("rain") || txt.contains("shower")) return Scene.RAIN;
            if (txt.contains("fog") || txt.contains("mist") || txt.contains("haze")) {
                return isDay ? Scene.FOG_DAY : Scene.FOG_NIGHT;
            }
            if (txt.contains("overcast")) {
                return isDay ? Scene.OVERCAST_DAY : Scene.OVERCAST_NIGHT;
            }
            if (txt.contains("partly") || txt.contains("cloud") || txt.contains("mixed")) {
                return isDay ? Scene.PARTLY_CLOUDY_DAY : Scene.PARTLY_CLOUDY_NIGHT;
            }
            if (txt.contains("clear") || txt.contains("sun")) {
                return isDay ? Scene.CLEAR_DAY : Scene.CLEAR_NIGHT;
            }
        }

        return isDay ? Scene.CLEAR_DAY : Scene.CLEAR_NIGHT;
    }

    private static Scene resolveDefaultTimeScene() {
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        return (hour >= 6 && hour < 20) ? Scene.CLEAR_DAY : Scene.CLEAR_NIGHT;
    }

    public Scene getScene() {
        return currentScene;
    }

    public void setScene(Scene next) {
        if (next == null) next = resolveDefaultTimeScene();
        if (next == currentScene) return;
        previousScene = currentScene;
        currentScene = next;
        transitionStartMs = SystemClock.uptimeMillis();
        if (animating) {
            postInvalidateOnAnimation();
        }
    }

    public void startAnimation() {
        if (animating) return;
        animating = true;
        long now = SystemClock.uptimeMillis();
        animStartMs = now;
        lastFrameMs = now;
        postInvalidateOnAnimation();
    }

    public void stopAnimation() {
        animating = false;
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        animating = false;
    }

    private void initParticles() {
        long seed = 0x5DEECE66DL;
        int[] starPalette = new int[] {
            Color.WHITE,
            Color.parseColor("#DBEAFE"),
            Color.parseColor("#E0F2FE"),
            Color.parseColor("#FEF3C7")
        };

        for (int i = 0; i < STAR_COUNT; i++) {
            seed = nextRand(seed);
            starX[i] = randFloat(seed);
            seed = nextRand(seed);
            starY[i] = randFloat(seed) * 0.72f;
            seed = nextRand(seed);
            starR[i] = 0.7f + randFloat(seed) * 1.55f;
            seed = nextRand(seed);
            starPhase[i] = randFloat(seed) * 6.283f;
            seed = nextRand(seed);
            starSpeed[i] = 1.1f + randFloat(seed) * 2.2f;
            seed = nextRand(seed);
            starColor[i] = starPalette[Math.abs((int) (seed >> 16)) % starPalette.length];
        }

        for (int i = 0; i < MAX_RAIN_COUNT; i++) {
            seed = nextRand(seed);
            rainX[i] = randFloat(seed);
            seed = nextRand(seed);
            rainY[i] = randFloat(seed);
            seed = nextRand(seed);
            float d = 0.35f + randFloat(seed) * 0.65f;
            rainDepth[i] = d;
            rainSpeed[i] = 0.65f + d * 0.95f;
            rainLen[i] = 10f + d * 24f;
        }

        for (int i = 0; i < SNOW_COUNT; i++) {
            seed = nextRand(seed);
            snowX[i] = randFloat(seed);
            seed = nextRand(seed);
            snowY[i] = randFloat(seed);
            seed = nextRand(seed);
            float d = 0.3f + randFloat(seed) * 0.7f;
            snowR[i] = 1.1f + d * 3.1f;
            snowSpeed[i] = 0.055f + d * 0.11f;
            seed = nextRand(seed);
            snowPhase[i] = randFloat(seed) * 6.283f;
            seed = nextRand(seed);
            snowDrift[i] = 0.014f + randFloat(seed) * 0.032f;
        }

        for (int i = 0; i < BOKEH_COUNT; i++) {
            seed = nextRand(seed);
            bokehX[i] = randFloat(seed);
            seed = nextRand(seed);
            bokehY[i] = randFloat(seed);
            seed = nextRand(seed);
            bokehR[i] = 3f + randFloat(seed) * 14f;
            seed = nextRand(seed);
            bokehSpeed[i] = 0.008f + randFloat(seed) * 0.018f;
            seed = nextRand(seed);
            bokehPhase[i] = randFloat(seed) * 6.283f;
        }
    }

    private static long nextRand(long s) {
        return (s * 25214903917L + 11L) & ((1L << 48) - 1);
    }

    private static float randFloat(long s) {
        return ((s >>> 24) & 0xFFFFFF) / (float) (1 << 24);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        long now = SystemClock.uptimeMillis();
        if (lastFrameMs == 0L) lastFrameMs = now;
        float dt = Math.min(0.06f, Math.max(0.001f, (now - lastFrameMs) / 1000f));
        lastFrameMs = now;
        if (animating) {
            simTime += dt;
        }

        float blend = 1f;
        if (previousScene != currentScene) {
            long elapsed = now - transitionStartMs;
            if (elapsed >= TRANSITION_MS) {
                previousScene = currentScene;
                blend = 1f;
            } else {
                float raw = Math.max(0f, elapsed / (float) TRANSITION_MS);
                // Smoothstep
                blend = raw * raw * (3f - 2f * raw);
            }
        }

        // 1. Sky gradient (smoothly interpolated during scene change)
        int[] curPal = paletteFor(currentScene);
        int topC, midC, botC;
        if (blend < 1f) {
            int[] prevPal = paletteFor(previousScene);
            topC = lerpColor(prevPal[0], curPal[0], blend);
            midC = lerpColor(prevPal[1], curPal[1], blend);
            botC = lerpColor(prevPal[2], curPal[2], blend);
        } else {
            topC = curPal[0];
            midC = curPal[1];
            botC = curPal[2];
        }

        if (w != cachedW || h != cachedH || topC != cachedTopColor || midC != cachedMidColor || botC != cachedBotColor) {
            cachedW = w;
            cachedH = h;
            cachedTopColor = topC;
            cachedMidColor = midC;
            cachedBotColor = botC;
            skyPaint.setShader(new LinearGradient(
                0f, 0f, w * 0.25f, h,
                new int[] { topC, midC, botC },
                new float[] { 0f, 0.54f, 1f },
                Shader.TileMode.CLAMP
            ));
        }
        canvas.drawRect(0f, 0f, w, h, skyPaint);

        // 2. Scene atmospheric layers
        if (blend < 1f) {
            drawSceneAtmosphere(canvas, w, h, previousScene, 1f - blend);
            drawSceneAtmosphere(canvas, w, h, currentScene, blend);
        } else {
            drawSceneAtmosphere(canvas, w, h, currentScene, 1f);
        }

        // 3. Soft radial & bottom vignette scrim so clock text is always razor-sharp
        drawLegibilityScrim(canvas, w, h, isBrightDayScene(currentScene));

        if (animating) {
            postInvalidateOnAnimation();
        }
    }

    private void drawSceneAtmosphere(Canvas canvas, int w, int h, Scene scene, float alphaMul) {
        if (alphaMul <= 0.01f) return;

        switch (scene) {
            case CLEAR_DAY:
                drawSunnySky(canvas, w, h, alphaMul, false);
                break;
            case CLEAR_NIGHT:
                drawStarryNight(canvas, w, h, alphaMul, true);
                break;
            case PARTLY_CLOUDY_DAY:
                drawSunnySky(canvas, w, h, alphaMul * 0.72f, true);
                drawDriftingClouds(canvas, w, h, alphaMul, true, 0.62f);
                break;
            case PARTLY_CLOUDY_NIGHT:
                drawStarryNight(canvas, w, h, alphaMul * 0.7f, true);
                drawDriftingClouds(canvas, w, h, alphaMul, false, 0.65f);
                break;
            case OVERCAST_DAY:
                drawDriftingClouds(canvas, w, h, alphaMul, true, 1.0f);
                drawOvercastSheen(canvas, w, h, alphaMul, true);
                break;
            case OVERCAST_NIGHT:
                drawDriftingClouds(canvas, w, h, alphaMul, false, 1.0f);
                drawOvercastSheen(canvas, w, h, alphaMul, false);
                break;
            case FOG_DAY:
                drawFogLayers(canvas, w, h, alphaMul, true);
                break;
            case FOG_NIGHT:
                drawFogLayers(canvas, w, h, alphaMul, false);
                break;
            case DRIZZLE:
                drawDriftingClouds(canvas, w, h, alphaMul * 0.85f, false, 0.85f);
                drawRain(canvas, w, h, alphaMul, 48, 0.72f, 0.14f);
                break;
            case RAIN:
                drawDriftingClouds(canvas, w, h, alphaMul * 0.92f, false, 0.95f);
                drawRain(canvas, w, h, alphaMul, 90, 1.0f, 0.20f);
                break;
            case HEAVY_RAIN:
                drawDriftingClouds(canvas, w, h, alphaMul, false, 1.05f);
                drawRain(canvas, w, h, alphaMul, MAX_RAIN_COUNT, 1.28f, 0.26f);
                break;
            case STORM:
                drawDriftingClouds(canvas, w, h, alphaMul, false, 1.1f);
                drawStormLightning(canvas, w, h, alphaMul);
                drawRain(canvas, w, h, alphaMul, 122, 1.32f, 0.28f);
                break;
            case SNOW_DAY:
                drawFrostGlow(canvas, w, h, alphaMul, true);
                drawSnow(canvas, w, h, alphaMul, true);
                break;
            case SNOW_NIGHT:
                drawStarryNight(canvas, w, h, alphaMul * 0.35f, false);
                drawFrostGlow(canvas, w, h, alphaMul, false);
                drawSnow(canvas, w, h, alphaMul, false);
                break;
        }
    }

    private void drawSunnySky(Canvas canvas, int w, int h, float alphaMul, boolean soft) {
        float sunX = w * 0.82f;
        float sunY = h * 0.21f;
        float pulse = 0.5f + 0.5f * (float) Math.sin(simTime * 0.7f);

        // Wide warm atmospheric bloom
        float outerR = Math.max(w, h) * (soft ? 0.50f : 0.60f);
        int halo1 = withAlpha(Color.parseColor("#FDE68A"), (soft ? 72 : 115) * alphaMul);
        int halo2 = withAlpha(Color.parseColor("#F59E0B"), (soft ? 28 : 50) * alphaMul);
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            sunX, sunY, outerR,
            new int[] { halo1, halo2, Color.TRANSPARENT },
            new float[] { 0f, 0.42f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(sunX, sunY, outerR, shaderPaint);

        // Soft fading sunbeams radiating from sun
        canvas.save();
        canvas.translate(sunX, sunY);
        canvas.rotate(simTime * 1.8f);
        int rayCount = 8;
        float rayLen = Math.max(w, h) * 0.58f;
        shaderPaint.setShader(new LinearGradient(
            0f, 0f, 0f, rayLen,
            new int[] {
                withAlpha(Color.parseColor("#FEF3C7"), (soft ? 18 : 30) * alphaMul),
                Color.TRANSPARENT
            },
            null,
            Shader.TileMode.CLAMP
        ));
        for (int i = 0; i < rayCount; i++) {
            float angle = (360f / rayCount) * i;
            canvas.save();
            canvas.rotate(angle);
            boltPath.reset();
            boltPath.moveTo(0f, 0f);
            boltPath.lineTo(-rayLen * 0.08f, rayLen);
            boltPath.lineTo(rayLen * 0.08f, rayLen);
            boltPath.close();
            canvas.drawPath(boltPath, shaderPaint);
            canvas.restore();
        }
        canvas.restore();

        // Crisp luminous sun core
        float coreR = dp(soft ? 26f : 32f) * (0.97f + 0.05f * pulse);
        shaderPaint.setShader(new RadialGradient(
            sunX, sunY, coreR * 2.5f,
            new int[] {
                withAlpha(Color.parseColor("#FFFBEB"), (soft ? 200 : 250) * alphaMul),
                withAlpha(Color.parseColor("#FDE047"), (soft ? 120 : 185) * alphaMul),
                withAlpha(Color.parseColor("#F59E0B"), (soft ? 35 : 65) * alphaMul),
                Color.TRANSPARENT
            },
            new float[] { 0f, 0.34f, 0.65f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(sunX, sunY, coreR * 2.5f, shaderPaint);

        // Warm horizon glow on lower-right
        float horR = w * 0.58f;
        shaderPaint.setShader(new RadialGradient(
            w * 0.78f, h * 1.08f, horR,
            new int[] { withAlpha(Color.parseColor("#FDBA74"), (soft ? 36 : 64) * alphaMul), Color.TRANSPARENT },
            new float[] { 0f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(w * 0.78f, h * 1.08f, horR, shaderPaint);
        shaderPaint.setShader(null);

        // Gentle floating sunlit dust motes
        if (!soft) {
            for (int i = 0; i < BOKEH_COUNT; i++) {
                float bx = ((bokehX[i] + simTime * bokehSpeed[i]) % 1.1f - 0.05f) * w;
                float by = (bokehY[i] + 0.025f * (float) Math.sin(simTime * 0.6f + bokehPhase[i])) * h;
                float shimmer = 0.45f + 0.55f * (float) Math.sin(simTime * 0.9f + bokehPhase[i]);
                fxPaint.setColor(withAlpha(Color.parseColor("#FEF9C3"), (12f + 18f * shimmer) * alphaMul));
                canvas.drawCircle(bx, by, dp(bokehR[i]), fxPaint);
            }
        }
    }

    private void drawStarryNight(Canvas canvas, int w, int h, float alphaMul, boolean drawMoon) {
        // Subtle aurora / indigo atmospheric depth tint
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            w * 0.24f, h * 0.16f, w * 0.65f,
            new int[] { withAlpha(Color.parseColor("#1D4ED8"), 48 * alphaMul), Color.TRANSPARENT },
            new float[] { 0f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(w * 0.24f, h * 0.16f, w * 0.65f, shaderPaint);
        shaderPaint.setShader(null);

        // Twinkling starfield
        for (int i = 0; i < STAR_COUNT; i++) {
            float tw = 0.35f + 0.65f * (float) Math.sin(simTime * starSpeed[i] + starPhase[i]);
            float sx = starX[i] * w;
            float sy = starY[i] * h;
            float r = dp(starR[i]);
            fxPaint.setColor(withAlpha(starColor[i], (75f + 175f * tw) * alphaMul));
            canvas.drawCircle(sx, sy, r, fxPaint);
            if (starR[i] > 1.75f && tw > 0.72f) {
                fxPaint.setColor(withAlpha(starColor[i], 48f * tw * alphaMul));
                canvas.drawCircle(sx, sy, r * 2.4f, fxPaint);
            }
        }

        // Occasional gentle shooting star (once every ~10 seconds for 0.65s)
        float cycle = simTime % 10.5f;
        if (cycle < 0.65f) {
            float p = cycle / 0.65f;
            float startX = w * 0.62f;
            float startY = h * 0.12f;
            float headX = startX - p * w * 0.24f;
            float headY = startY + p * h * 0.18f;
            float tailX = headX + w * 0.08f * (1f - p * 0.35f);
            float tailY = headY - h * 0.06f * (1f - p * 0.35f);
            float fade = (float) Math.sin(p * Math.PI);
            strokePaint.setAlpha(255);
            strokePaint.setStrokeWidth(dp(1.6f));
            strokePaint.setShader(new LinearGradient(
                headX, headY, tailX, tailY,
                new int[] { withAlpha(Color.WHITE, 220 * fade * alphaMul), Color.TRANSPARENT },
                null,
                Shader.TileMode.CLAMP
            ));
            canvas.drawLine(headX, headY, tailX, tailY, strokePaint);
            strokePaint.setShader(null);
        }

        if (drawMoon) {
            float mx = w * 0.83f;
            float my = h * 0.22f;
            float mr = dp(24f);

            // Moonlight halo
            shaderPaint.setAlpha(255);
            shaderPaint.setShader(new RadialGradient(
                mx, my, mr * 5.2f,
                new int[] {
                    withAlpha(Color.parseColor("#E2E8F0"), 68 * alphaMul),
                    withAlpha(Color.parseColor("#60A5FA"), 28 * alphaMul),
                    Color.TRANSPARENT
                },
                new float[] { 0f, 0.42f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawCircle(mx, my, mr * 5.2f, shaderPaint);
            shaderPaint.setShader(null);

            // Razor-crisp crescent moon via geometric circle difference
            boltPath.reset();
            boltPath.addCircle(mx, my, mr, Path.Direction.CW);
            moonCutPath.reset();
            moonCutPath.addCircle(mx + mr * 0.44f, my - mr * 0.22f, mr * 0.86f, Path.Direction.CW);
            boltPath.op(moonCutPath, Path.Op.DIFFERENCE);
            fxPaint.setColor(withAlpha(Color.parseColor("#F8FAFC"), 238 * alphaMul));
            canvas.drawPath(boltPath, fxPaint);
        }
    }

    private void drawDriftingClouds(Canvas canvas, int w, int h, float alphaMul, boolean isDay, float densityScale) {
        int cloudBase = isDay ? Color.parseColor("#F8FAFC") : Color.parseColor("#64748B");
        int cloudShadow = isDay ? Color.parseColor("#CBD5E1") : Color.parseColor("#1E293B");

        // Back layer: slower, wider clouds
        int backCount = densityScale >= 0.9f ? 6 : 4;
        for (int i = 0; i < backCount; i++) {
            float speed = (0.008f + (i % 3) * 0.003f) * (densityScale > 0.95f ? 1.2f : 1.0f);
            float fracX = ((i * 0.27f + simTime * speed) % 1.45f) - 0.22f;
            float cx = fracX * w;
            float cy = h * (0.14f + (i % 3) * 0.12f);
            float scale = (0.85f + (i % 3) * 0.24f) * (w / 480f);
            drawCloudPuff(canvas, cx, cy, scale, cloudShadow, (isDay ? 56f : 72f) * alphaMul);
        }

        // Front layer: slightly faster, brighter highlights
        int frontCount = densityScale >= 0.9f ? 5 : 3;
        for (int i = 0; i < frontCount; i++) {
            float speed = 0.015f + (i % 2) * 0.006f;
            float fracX = ((0.14f + i * 0.34f + simTime * speed) % 1.50f) - 0.25f;
            float cx = fracX * w;
            float cy = h * (0.20f + (i % 2) * 0.15f);
            float scale = (0.95f + (i % 2) * 0.28f) * (w / 480f);
            drawCloudPuff(canvas, cx, cy, scale, cloudBase, (isDay ? 66f : 44f) * alphaMul);
        }
    }

    private void drawCloudPuff(Canvas canvas, float cx, float cy, float scale, int color, float alpha) {
        float r1 = dp(42f) * scale;
        float r2 = dp(32f) * scale;
        float r3 = dp(35f) * scale;

        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            cx, cy - r1 * 0.15f, r1 * 1.45f,
            new int[] { withAlpha(color, alpha), withAlpha(color, alpha * 0.45f), Color.TRANSPARENT },
            new float[] { 0f, 0.55f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, r1 * 1.45f, shaderPaint);

        shaderPaint.setShader(new RadialGradient(
            cx - r1 * 0.92f, cy + r2 * 0.18f, r2 * 1.35f,
            new int[] { withAlpha(color, alpha * 0.9f), withAlpha(color, alpha * 0.35f), Color.TRANSPARENT },
            new float[] { 0f, 0.55f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx - r1 * 0.92f, cy + r2 * 0.18f, r2 * 1.35f, shaderPaint);

        shaderPaint.setShader(new RadialGradient(
            cx + r1 * 0.96f, cy + r3 * 0.12f, r3 * 1.38f,
            new int[] { withAlpha(color, alpha * 0.92f), withAlpha(color, alpha * 0.35f), Color.TRANSPARENT },
            new float[] { 0f, 0.55f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx + r1 * 0.96f, cy + r3 * 0.12f, r3 * 1.38f, shaderPaint);
        shaderPaint.setShader(null);
    }

    private void drawOvercastSheen(Canvas canvas, int w, int h, float alphaMul, boolean isDay) {
        float drift = (float) Math.sin(simTime * 0.35f) * w * 0.08f;
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            w * 0.5f + drift, h * 0.18f, w * 0.65f,
            new int[] {
                withAlpha(isDay ? Color.parseColor("#E2E8F0") : Color.parseColor("#475569"), (isDay ? 42 : 34) * alphaMul),
                Color.TRANSPARENT
            },
            new float[] { 0f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, 0f, w, h, shaderPaint);
        shaderPaint.setShader(null);
    }

    private void drawFogLayers(Canvas canvas, int w, int h, float alphaMul, boolean isDay) {
        int fogColor = isDay ? Color.parseColor("#E2E8F0") : Color.parseColor("#94A3B8");
        shaderPaint.setAlpha(255);
        for (int i = 0; i < 5; i++) {
            float yCenter = h * (0.28f + i * 0.16f) + dp(8f) * (float) Math.sin(simTime * (0.28f + i * 0.07f) + i * 1.7f);
            float bandH = h * (0.22f + (i % 2) * 0.08f);
            float xShift = ((simTime * (0.018f + i * 0.005f) * (i % 2 == 0 ? 1f : -1f)) % 1f) * w;
            float peakAlpha = (isDay ? (48f + i * 9f) : (32f + i * 7f)) * alphaMul;

            shaderPaint.setShader(new LinearGradient(
                0f, yCenter - bandH * 0.5f, 0f, yCenter + bandH * 0.5f,
                new int[] { Color.TRANSPARENT, withAlpha(fogColor, peakAlpha), Color.TRANSPARENT },
                new float[] { 0f, 0.5f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawRect(0f, yCenter - bandH * 0.5f, w, yCenter + bandH * 0.5f, shaderPaint);

            // Soft horizontal drifting mist puff
            float puffX = (xShift + w) % w;
            shaderPaint.setShader(new RadialGradient(
                puffX, yCenter, w * 0.42f,
                new int[] { withAlpha(fogColor, peakAlpha * 0.65f), Color.TRANSPARENT },
                new float[] { 0f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawCircle(puffX, yCenter, w * 0.42f, shaderPaint);
        }
        shaderPaint.setShader(null);
    }

    private void drawRain(Canvas canvas, int w, int h, float alphaMul, int count, float speedMul, float windSlope) {
        int n = Math.min(count, MAX_RAIN_COUNT);
        int dropTint = Color.parseColor("#BAE6FD");

        for (int i = 0; i < n; i++) {
            float depth = rainDepth[i];
            float yFrac = (rainY[i] + simTime * rainSpeed[i] * speedMul) % 1.18f - 0.12f;
            float xFrac = (rainX[i] - yFrac * windSlope + 2f) % 1.15f - 0.05f;
            float x1 = xFrac * w;
            float y1 = yFrac * h;
            float len = dp(rainLen[i]) * (0.78f + 0.3f * speedMul);
            float x2 = x1 - len * windSlope;
            float y2 = y1 + len;

            float alpha = (34f + depth * 112f) * alphaMul;
            strokePaint.setColor(withAlpha(dropTint, alpha));
            strokePaint.setStrokeWidth(dp(0.75f + depth * 1.1f));
            canvas.drawLine(x1, y1, x2, y2, strokePaint);
        }

        // Subtle cool rain mist glow along the bottom edge
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new LinearGradient(
            0f, h * 0.78f, 0f, h,
            new int[] { Color.TRANSPARENT, withAlpha(Color.parseColor("#38BDF8"), 34 * alphaMul) },
            null,
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, h * 0.78f, w, h, shaderPaint);
        shaderPaint.setShader(null);
    }

    private void drawStormLightning(Canvas canvas, int w, int h, float alphaMul) {
        if (simTime >= nextLightningAt) {
            lightningStartAt = simTime;
            lightningSeed++;
            long mix = nextRand(lightningSeed * 7919L + 1337L);
            lightningXFrac = 0.18f + randFloat(mix) * 0.68f;
            mix = nextRand(mix);
            nextLightningAt = simTime + 5.5f + randFloat(mix) * 5.0f;
        }

        float age = simTime - lightningStartAt;
        if (age < 0f || age > 0.65f) return;

        // Natural double-flicker envelope
        float flash = 0f;
        if (age < 0.08f) {
            flash = 1f - (age / 0.08f) * 0.35f;
        } else if (age < 0.16f) {
            flash = 0.25f;
        } else if (age < 0.25f) {
            flash = 0.85f;
        } else {
            float tail = (age - 0.25f) / 0.40f;
            flash = 0.85f * (1f - tail) * (1f - tail);
        }
        if (flash <= 0.02f) return;

        // Soft upper-cloud sheet illumination
        float bx = w * lightningXFrac;
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            bx, h * 0.14f, w * 0.72f,
            new int[] {
                withAlpha(Color.parseColor("#E0E7FF"), 125 * flash * alphaMul),
                withAlpha(Color.parseColor("#818CF8"), 48 * flash * alphaMul),
                Color.TRANSPARENT
            },
            new float[] { 0f, 0.45f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, 0f, w, h, shaderPaint);
        shaderPaint.setShader(null);

        // Jagged branching bolt during peak flash
        if (flash > 0.30f) {
            boltPath.reset();
            branchPath.reset();
            float curX = bx;
            float curY = 0f;
            boltPath.moveTo(curX, curY);
            long s = lightningSeed * 48271L + 97L;
            int segs = 7;
            for (int i = 1; i <= segs; i++) {
                s = nextRand(s);
                float jitter = (randFloat(s) - 0.5f) * dp(44f);
                curX += jitter;
                curY = h * (0.09f * i);
                boltPath.lineTo(curX, curY);
                if (i == 3) {
                    branchPath.moveTo(curX, curY);
                    branchPath.lineTo(curX + (jitter >= 0 ? dp(28f) : -dp(28f)), curY + h * 0.11f);
                    branchPath.lineTo(curX + (jitter >= 0 ? dp(44f) : -dp(44f)), curY + h * 0.20f);
                }
            }

            // Outer purple-cyan glow
            strokePaint.setColor(withAlpha(Color.parseColor("#A5B4FC"), 130 * flash * alphaMul));
            strokePaint.setStrokeWidth(dp(6.5f));
            canvas.drawPath(boltPath, strokePaint);
            strokePaint.setStrokeWidth(dp(3.5f));
            canvas.drawPath(branchPath, strokePaint);

            // Crisp white bolt core
            strokePaint.setColor(withAlpha(Color.WHITE, 235 * flash * alphaMul));
            strokePaint.setStrokeWidth(dp(2.0f));
            canvas.drawPath(boltPath, strokePaint);
            strokePaint.setStrokeWidth(dp(1.2f));
            canvas.drawPath(branchPath, strokePaint);
        }
    }

    private void drawFrostGlow(Canvas canvas, int w, int h, float alphaMul, boolean isDay) {
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new LinearGradient(
            0f, h * 0.65f, 0f, h,
            new int[] { Color.TRANSPARENT, withAlpha(Color.parseColor("#E0F2FE"), (isDay ? 56 : 36) * alphaMul) },
            null,
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, h * 0.65f, w, h, shaderPaint);
        shaderPaint.setShader(null);
    }

    private void drawSnow(Canvas canvas, int w, int h, float alphaMul, boolean isDay) {
        for (int i = 0; i < SNOW_COUNT; i++) {
            float yFrac = (snowY[i] + simTime * snowSpeed[i]) % 1.12f - 0.06f;
            float sway = snowDrift[i] * (float) Math.sin(simTime * 1.1f + snowPhase[i]);
            float xFrac = (snowX[i] + sway + 1f) % 1f;
            float x = xFrac * w;
            float y = yFrac * h;
            float r = dp(snowR[i]);

            float alpha = (isDay ? 140f : 120f) + (snowR[i] / 4.2f) * 95f;
            fxPaint.setColor(withAlpha(Color.parseColor("#F0F9FF"), Math.min(240f, alpha) * alphaMul));
            canvas.drawCircle(x, y, r, fxPaint);
            if (snowR[i] > 2.5f) {
                fxPaint.setColor(withAlpha(Color.parseColor("#BAE6FD"), 45f * alphaMul));
                canvas.drawCircle(x, y, r * 2.1f, fxPaint);
            }
        }
    }

    private void drawLegibilityScrim(Canvas canvas, int w, int h, boolean brightDay) {
        // Gentle centered-left dark wash + top/bottom edge vignette so white typography pops cleanly
        int centerAlpha = brightDay ? 92 : 44;
        int edgeAlpha = brightDay ? 128 : 96;
        scrimPaint.setShader(new LinearGradient(
            0f, 0f, 0f, h,
            new int[] {
                Color.argb(brightDay ? 72 : 48, 4, 8, 18),
                Color.argb(centerAlpha, 4, 8, 18),
                Color.argb(edgeAlpha, 3, 6, 14)
            },
            new float[] { 0f, 0.52f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, 0f, w, h, scrimPaint);
    }

    private static boolean isBrightDayScene(Scene scene) {
        return scene == Scene.CLEAR_DAY
            || scene == Scene.PARTLY_CLOUDY_DAY
            || scene == Scene.OVERCAST_DAY
            || scene == Scene.FOG_DAY
            || scene == Scene.SNOW_DAY;
    }

    private static int[] paletteFor(Scene scene) {
        switch (scene) {
            case CLEAR_DAY:
                return new int[] { Color.parseColor("#0B3A75"), Color.parseColor("#1D6AB8"), Color.parseColor("#4DA0D6") };
            case CLEAR_NIGHT:
                return new int[] { Color.parseColor("#030712"), Color.parseColor("#0B1633"), Color.parseColor("#16284F") };
            case PARTLY_CLOUDY_DAY:
                return new int[] { Color.parseColor("#183E6B"), Color.parseColor("#336899"), Color.parseColor("#6B95B8") };
            case PARTLY_CLOUDY_NIGHT:
                return new int[] { Color.parseColor("#070D1D"), Color.parseColor("#121F3A"), Color.parseColor("#213454") };
            case OVERCAST_DAY:
                return new int[] { Color.parseColor("#233042"), Color.parseColor("#394B61"), Color.parseColor("#54677D") };
            case OVERCAST_NIGHT:
                return new int[] { Color.parseColor("#090E18"), Color.parseColor("#151F2E"), Color.parseColor("#243145") };
            case FOG_DAY:
                return new int[] { Color.parseColor("#293A44"), Color.parseColor("#475E6B"), Color.parseColor("#6E8490") };
            case FOG_NIGHT:
                return new int[] { Color.parseColor("#0D151D"), Color.parseColor("#1B2A35"), Color.parseColor("#2B3D4A") };
            case DRIZZLE:
                return new int[] { Color.parseColor("#112136"), Color.parseColor("#1D334D"), Color.parseColor("#2B4663") };
            case RAIN:
                return new int[] { Color.parseColor("#0A1626"), Color.parseColor("#14263D"), Color.parseColor("#213954") };
            case HEAVY_RAIN:
                return new int[] { Color.parseColor("#07101C"), Color.parseColor("#101F33"), Color.parseColor("#1A2E47") };
            case STORM:
                return new int[] { Color.parseColor("#060612"), Color.parseColor("#14122B"), Color.parseColor("#231F45") };
            case SNOW_DAY:
                return new int[] { Color.parseColor("#1D3554"), Color.parseColor("#38587A"), Color.parseColor("#6B8CAE") };
            case SNOW_NIGHT:
                return new int[] { Color.parseColor("#081224"), Color.parseColor("#142540"), Color.parseColor("#243C5E") };
            default:
                return new int[] { Color.parseColor("#050811"), Color.parseColor("#0E172A"), Color.parseColor("#1B2845") };
        }
    }

    private static int lerpColor(int a, int b, float t) {
        int ar = Color.red(a), ag = Color.green(a), ab = Color.blue(a);
        int br = Color.red(b), bg = Color.green(b), bb = Color.blue(b);
        return Color.rgb(
            Math.round(ar + (br - ar) * t),
            Math.round(ag + (bg - ag) * t),
            Math.round(ab + (bb - ab) * t)
        );
    }

    private static int withAlpha(int color, float alpha) {
        int a = Math.max(0, Math.min(255, Math.round(alpha)));
        return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color));
    }

    private float dp(float v) {
        return v * density;
    }
}
