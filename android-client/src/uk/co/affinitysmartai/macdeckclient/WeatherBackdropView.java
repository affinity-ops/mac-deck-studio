package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;

import java.util.Calendar;
import java.util.Locale;

/**
 * Hardware-accelerated, zero-dependency animated nature & weather backdrop for the Echo Show 5 Ambient Clock.
 * Composites photorealistic Yorkshire grass fields (lush green + frosted snow variants) with subtle wind-wave
 * mesh motion, real-time ColorMatrix weather lighting, moving cloud shadows, sunbeams, starry night fireflies,
 * rolling mist, rain streaks + splashes, thunderstorm lightning flash illumination, and drifting snow.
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

    // Pre-allocated deterministic particle pools (zero GC churn inside onDraw)
    private static final int STAR_COUNT = 56;
    private static final int MAX_RAIN_COUNT = 135;
    private static final int SNOW_COUNT = 78;
    private static final int BOKEH_COUNT = 20;
    private static final int FIREFLY_COUNT = 18;
    private static final int SPLASH_COUNT = 18;

    // Lightweight foreground grass wind-ripple mesh (keeps horizon/trees steady, gently ripples foreground grass!)
    private static final int MESH_COLS = 14;
    private static final int MESH_ROWS = 4;
    private final float[] meshVerts = new float[(MESH_COLS + 1) * (MESH_ROWS + 1) * 2];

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

    private final float[] flyX = new float[FIREFLY_COUNT];
    private final float[] flyY = new float[FIREFLY_COUNT];
    private final float[] flyPhase = new float[FIREFLY_COUNT];
    private final float[] flySpeed = new float[FIREFLY_COUNT];

    private final float[] splashX = new float[SPLASH_COUNT];
    private final float[] splashY = new float[SPLASH_COUNT];
    private final float[] splashPhase = new float[SPLASH_COUNT];

    private final Paint skyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shaderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint scrimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint meadowPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final ColorMatrix gradeMatrix = new ColorMatrix();
    private final Path boltPath = new Path();
    private final Path branchPath = new Path();
    private final Path moonCutPath = new Path();

    private Bitmap meadowGreenBmp;
    private Bitmap meadowSnowBmp;

    private Scene currentScene = Scene.CLEAR_NIGHT;
    private Scene previousScene = Scene.CLEAR_NIGHT;
    private long transitionStartMs = 0L;
    private boolean desiredAnimating = false;
    private long lastFrameMs = 0L;
    private long lastDrawUptimeMs = 0L;
    private double simTime = 0.0;

    // Cached sky gradient state
    private int cachedW = 0;
    private int cachedH = 0;
    private int cachedTopColor = 0;
    private int cachedMidColor = 0;
    private int cachedBotColor = 0;

    // Storm lightning state (64-bit double so multi-week/year uptimes never lose precision)
    private double nextLightningAt = 4.2;
    private double lightningStartAt = -10.0;
    private float lightningXFrac = 0.72f;
    private int lightningSeed = 1;
    private float activeLightningFlash = 0f;

    private final float density;

    public WeatherBackdropView(Context context) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setStrokeJoin(Paint.Join.ROUND);

        initParticles();
        loadMeadowBitmaps(context);
        currentScene = resolveDefaultTimeScene();
        previousScene = currentScene;
    }

    private void loadMeadowBitmaps(Context context) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inScaled = false;
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            meadowGreenBmp = BitmapFactory.decodeResource(context.getResources(), R.drawable.meadow_green, opts);
            meadowSnowBmp = BitmapFactory.decodeResource(context.getResources(), R.drawable.meadow_snow, opts);
        } catch (Throwable ignored) {
            // Gracefully fall back to sky-only if bitmap decode fails on low-RAM devices
        }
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
        if (canRunFrames()) {
            postInvalidateOnAnimation();
        }
    }

    public void startAnimation() {
        desiredAnimating = true;
        lastFrameMs = SystemClock.uptimeMillis();
        if (canRunFrames()) {
            postInvalidateOnAnimation();
        }
    }

    public void stopAnimation() {
        desiredAnimating = false;
    }

    /**
     * Self-heals the Choreographer loop if Android/LineageOS ever drops an animation frame
     * callback across display sleep/wake, surface recreation, or system UI overlays.
     */
    public void ensureAnimating() {
        if (!canRunFrames()) return;
        long now = SystemClock.uptimeMillis();
        if (lastDrawUptimeMs == 0L || (now - lastDrawUptimeMs) > 450L) {
            lastFrameMs = now;
            postInvalidateOnAnimation();
        }
    }

    private boolean canRunFrames() {
        return desiredAnimating
            && isAttachedToWindow()
            && getWindowVisibility() == VISIBLE
            && getVisibility() == VISIBLE
            && isShown();
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (canRunFrames()) {
            lastFrameMs = SystemClock.uptimeMillis();
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        lastFrameMs = 0L;
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(visibility);
        if (visibility == VISIBLE && canRunFrames()) {
            lastFrameMs = SystemClock.uptimeMillis();
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        super.onVisibilityChanged(changedView, visibility);
        if (visibility == VISIBLE && canRunFrames()) {
            lastFrameMs = SystemClock.uptimeMillis();
            postInvalidateOnAnimation();
        }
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
            starY[i] = randFloat(seed) * 0.58f;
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
            rainSpeed[i] = 0.68f + d * 0.95f;
            rainLen[i] = 10f + d * 22f;
        }

        for (int i = 0; i < SNOW_COUNT; i++) {
            seed = nextRand(seed);
            snowX[i] = randFloat(seed);
            seed = nextRand(seed);
            snowY[i] = randFloat(seed);
            seed = nextRand(seed);
            float d = 0.3f + randFloat(seed) * 0.7f;
            snowR[i] = 1.1f + d * 3.0f;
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
            bokehY[i] = randFloat(seed) * 0.75f;
            seed = nextRand(seed);
            bokehR[i] = 3f + randFloat(seed) * 12f;
            seed = nextRand(seed);
            bokehSpeed[i] = 0.008f + randFloat(seed) * 0.016f;
            seed = nextRand(seed);
            bokehPhase[i] = randFloat(seed) * 6.283f;
        }

        for (int i = 0; i < FIREFLY_COUNT; i++) {
            seed = nextRand(seed);
            flyX[i] = 0.05f + randFloat(seed) * 0.90f;
            seed = nextRand(seed);
            flyY[i] = 0.64f + randFloat(seed) * 0.30f;
            seed = nextRand(seed);
            flyPhase[i] = randFloat(seed) * 6.283f;
            seed = nextRand(seed);
            flySpeed[i] = 0.7f + randFloat(seed) * 1.4f;
        }

        for (int i = 0; i < SPLASH_COUNT; i++) {
            seed = nextRand(seed);
            splashX[i] = 0.04f + randFloat(seed) * 0.92f;
            seed = nextRand(seed);
            splashY[i] = 0.78f + randFloat(seed) * 0.19f;
            seed = nextRand(seed);
            splashPhase[i] = randFloat(seed);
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
        lastDrawUptimeMs = now;
        if (lastFrameMs == 0L) lastFrameMs = now;
        double dt = Math.min(0.06, Math.max(0.001, (now - lastFrameMs) / 1000.0));
        lastFrameMs = now;
        if (desiredAnimating) {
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
                blend = raw * raw * (3f - 2f * raw);
            }
        }

        // 1. Sky gradient (smoothly interpolated during weather transitions)
        int[] curPal = skyPaletteFor(currentScene);
        int topC, midC, botC;
        if (blend < 1f) {
            int[] prevPal = skyPaletteFor(previousScene);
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
                0f, 0f, w * 0.22f, h * 0.72f,
                new int[] { topC, midC, botC },
                new float[] { 0f, 0.56f, 1f },
                Shader.TileMode.CLAMP
            ));
        }
        canvas.drawRect(0f, 0f, w, h, skyPaint);

        // 2. Sky celestial, cloud, and lightning layers (behind the real Yorkshire hills)
        activeLightningFlash = 0f;
        if (blend < 1f) {
            drawSkyAtmosphere(canvas, w, h, previousScene, 1f - blend);
            drawSkyAtmosphere(canvas, w, h, currentScene, blend);
        } else {
            drawSkyAtmosphere(canvas, w, h, currentScene, 1f);
        }

        // 3. Photorealistic Yorkshire Grass Field (color-graded live + gentle wind ripple on foreground grass!)
        drawPhotorealisticMeadow(canvas, w, h, previousScene, currentScene, blend);

        // 4. Foreground weather effects (rain + wet grass splashes, drifting fog over field, snow, night fireflies)
        if (blend < 1f) {
            drawForegroundWeather(canvas, w, h, previousScene, 1f - blend);
            drawForegroundWeather(canvas, w, h, currentScene, blend);
        } else {
            drawForegroundWeather(canvas, w, h, currentScene, 1f);
        }

        // 5. Gentle top/center legibility scrim so white clock typography always pops cleanly
        drawLegibilityScrim(canvas, w, h, isBrightDayScene(currentScene));

        if (canRunFrames()) {
            postInvalidateOnAnimation();
        }
    }

    /**
     * Composites the photorealistic Yorkshire grass field (or snow-dusted winter field) with real-time
     * weather color grading, lightning flash illumination, cloud-shadow sweeps, and gentle wind-wave
     * vertex ripple confined strictly to the foreground grass blades (keeping distant trees & walls steady).
     */
    private void drawPhotorealisticMeadow(Canvas canvas, int w, int h, Scene prev, Scene cur, float blend) {
        if (meadowGreenBmp == null && meadowSnowBmp == null) return;

        float prevSnow = isSnowScene(prev) ? 1f : 0f;
        float curSnow = isSnowScene(cur) ? 1f : 0f;
        float snowMix = prevSnow + (curSnow - prevSnow) * blend;

        float[] curGrade = meadowGradeFor(cur);
        float rMul, gMul, bMul, sat;
        if (blend < 1f) {
            float[] prevGrade = meadowGradeFor(prev);
            rMul = prevGrade[0] + (curGrade[0] - prevGrade[0]) * blend;
            gMul = prevGrade[1] + (curGrade[1] - prevGrade[1]) * blend;
            bMul = prevGrade[2] + (curGrade[2] - prevGrade[2]) * blend;
            sat  = prevGrade[3] + (curGrade[3] - prevGrade[3]) * blend;
        } else {
            rMul = curGrade[0];
            gMul = curGrade[1];
            bMul = curGrade[2];
            sat  = curGrade[3];
        }

        // Briefly illuminate the real grass field during storm lightning!
        if (activeLightningFlash > 0.03f) {
            float boost = activeLightningFlash * 0.55f;
            rMul = Math.min(1.25f, rMul + boost * 0.85f);
            gMul = Math.min(1.25f, gMul + boost * 0.92f);
            bMul = Math.min(1.35f, bMul + boost * 1.15f);
        }

        // Build subtle wind-ripple mesh over the bottom ~66% of the screen (upper ~12% is transparent sky headroom above treetops!)
        float meadowH = Math.round(h * 0.66f);
        float topY = h - meadowH;
        float windAmp = windStrengthFor(cur);
        float windFreq = 1.6f + windAmp * 1.1f;
        float overscan = dp(10f);

        int idx = 0;
        for (int r = 0; r <= MESH_ROWS; r++) {
            float v = r / (float) MESH_ROWS; // 0 = transparent sky above treetops, 1 = close foreground grass bottom
            float y = topY + v * (meadowH + dp(4f));
            // Keep horizon hills & trees (rows 0..2) 100% steady; ripple ONLY close foreground grass!
            float swayMask = Math.max(0f, (v - 0.52f) / 0.48f);
            swayMask = swayMask * swayMask;
            for (int c = 0; c <= MESH_COLS; c++) {
                float u = c / (float) MESH_COLS;
                float x = -overscan + u * (w + overscan * 2f);
                float dx = 0f;
                float dy = 0f;
                if (swayMask > 0.001f) {
                    float wave = (float) Math.sin(simTime * windFreq - u * 7.2 + v * 1.5);
                    dx = wave * dp(4.5f * windAmp) * swayMask;
                    dy = (float) Math.cos(simTime * (windFreq * 0.85) - u * 5.0) * dp(1.2f * windAmp) * swayMask;
                }
                meshVerts[idx++] = x + dx;
                meshVerts[idx++] = y + dy;
            }
        }

        // Apply live ColorMatrix saturation + RGB lighting balance
        gradeMatrix.reset();
        gradeMatrix.setSaturation(sat);
        float[] m = gradeMatrix.getArray();
        m[0] *= rMul; m[1] *= rMul; m[2] *= rMul;
        m[5] *= gMul; m[6] *= gMul; m[7] *= gMul;
        m[10] *= bMul; m[11] *= bMul; m[12] *= bMul;
        meadowPaint.setColorFilter(new ColorMatrixColorFilter(gradeMatrix));

        // Draw green meadow layer
        if (meadowGreenBmp != null && snowMix < 0.99f) {
            meadowPaint.setAlpha(Math.round((1f - snowMix) * 255f));
            canvas.drawBitmapMesh(meadowGreenBmp, MESH_COLS, MESH_ROWS, meshVerts, 0, null, 0, meadowPaint);
        }
        // Draw snow-dusted winter Yorkshire meadow layer (smooth crossfade when snowing!)
        if (meadowSnowBmp != null && snowMix > 0.01f) {
            meadowPaint.setAlpha(Math.round(snowMix * 255f));
            canvas.drawBitmapMesh(meadowSnowBmp, MESH_COLS, MESH_ROWS, meshVerts, 0, null, 0, meadowPaint);
        }
        meadowPaint.setAlpha(255);

        // Warm golden sunlight sheen across the right-hand hills on Clear / Partly Cloudy Day
        if (cur == Scene.CLEAR_DAY || cur == Scene.PARTLY_CLOUDY_DAY) {
            float sheenA = (cur == Scene.CLEAR_DAY ? 48f : 24f) * blend;
            shaderPaint.setAlpha(255);
            shaderPaint.setShader(new RadialGradient(
                w * 0.82f, h * 0.72f, w * 0.50f,
                new int[] { withAlpha(Color.parseColor("#FEF08A"), sheenA), Color.TRANSPARENT },
                new float[] { 0f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawRect(0f, h * 0.45f, w, h, shaderPaint);
            shaderPaint.setShader(null);
        }

        // Subtle drifting cloud shadow sweeping across the hills on Partly Cloudy / Overcast days
        if (cur == Scene.PARTLY_CLOUDY_DAY || cur == Scene.OVERCAST_DAY) {
            float shadowX = ((float) ((simTime * 0.035) % 1.5) - 0.25f) * w;
            shaderPaint.setAlpha(255);
            shaderPaint.setShader(new RadialGradient(
                shadowX, h * 0.78f, w * 0.36f,
                new int[] { Color.argb(46, 8, 16, 28), Color.TRANSPARENT },
                new float[] { 0f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawRect(0f, h * 0.58f, w, h, shaderPaint);
            shaderPaint.setShader(null);
        }

        // Soft bottom edge vignette so the bottom telemetry pill always reads crisply over dense grass
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new LinearGradient(
            0f, h * 0.82f, 0f, h,
            new int[] { Color.TRANSPARENT, Color.argb(128, 3, 7, 14) },
            null,
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, h * 0.82f, w, h, shaderPaint);
        shaderPaint.setShader(null);
    }

    private void drawSkyAtmosphere(Canvas canvas, int w, int h, Scene scene, float alphaMul) {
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
                drawStarryNight(canvas, w, h, alphaMul * 0.70f, true);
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
                drawFogBands(canvas, w, h, alphaMul * 0.7f, true, false);
                break;
            case FOG_NIGHT:
                drawFogBands(canvas, w, h, alphaMul * 0.7f, false, false);
                break;
            case DRIZZLE:
                drawDriftingClouds(canvas, w, h, alphaMul * 0.85f, false, 0.85f);
                break;
            case RAIN:
                drawDriftingClouds(canvas, w, h, alphaMul * 0.92f, false, 0.95f);
                break;
            case HEAVY_RAIN:
                drawDriftingClouds(canvas, w, h, alphaMul, false, 1.05f);
                break;
            case STORM:
                drawDriftingClouds(canvas, w, h, alphaMul, false, 1.10f);
                drawStormLightning(canvas, w, h, alphaMul);
                break;
            case SNOW_DAY:
                drawDriftingClouds(canvas, w, h, alphaMul * 0.55f, true, 0.75f);
                break;
            case SNOW_NIGHT:
                drawStarryNight(canvas, w, h, alphaMul * 0.42f, false);
                break;
        }
    }

    private void drawForegroundWeather(Canvas canvas, int w, int h, Scene scene, float alphaMul) {
        if (alphaMul <= 0.01f) return;

        switch (scene) {
            case CLEAR_NIGHT:
            case PARTLY_CLOUDY_NIGHT:
                drawFireflies(canvas, w, h, alphaMul * (scene == Scene.CLEAR_NIGHT ? 1f : 0.65f));
                break;
            case FOG_DAY:
                drawFogBands(canvas, w, h, alphaMul, true, true);
                break;
            case FOG_NIGHT:
                drawFogBands(canvas, w, h, alphaMul, false, true);
                break;
            case DRIZZLE:
                drawRain(canvas, w, h, alphaMul, 46, 0.74f, 0.14f, 0.45f);
                break;
            case RAIN:
                drawRain(canvas, w, h, alphaMul, 90, 1.0f, 0.20f, 0.85f);
                break;
            case HEAVY_RAIN:
                drawRain(canvas, w, h, alphaMul, MAX_RAIN_COUNT, 1.28f, 0.26f, 1.0f);
                break;
            case STORM:
                drawRain(canvas, w, h, alphaMul, 124, 1.32f, 0.28f, 1.0f);
                break;
            case SNOW_DAY:
                drawSnow(canvas, w, h, alphaMul, true);
                break;
            case SNOW_NIGHT:
                drawSnow(canvas, w, h, alphaMul, false);
                break;
            default:
                break;
        }
    }

    private void drawFireflies(Canvas canvas, int w, int h, float alphaMul) {
        shaderPaint.setAlpha(255);
        for (int i = 0; i < FIREFLY_COUNT; i++) {
            float fx = flyX[i] * w + dp(20f) * (float) Math.sin(simTime * flySpeed[i] * 0.55 + flyPhase[i]);
            float fy = flyY[i] * h + dp(10f) * (float) Math.cos(simTime * flySpeed[i] * 0.75 + flyPhase[i]);
            float glow = 0.25f + 0.75f * (0.5f + 0.5f * (float) Math.sin(simTime * (1.8 + flySpeed[i]) + flyPhase[i]));
            float r = dp(9f + 4f * glow);
            shaderPaint.setShader(new RadialGradient(
                fx, fy, r,
                new int[] {
                    withAlpha(Color.parseColor("#FEF08A"), 220f * glow * alphaMul),
                    withAlpha(Color.parseColor("#FACC15"), 68f * glow * alphaMul),
                    Color.TRANSPARENT
                },
                new float[] { 0f, 0.35f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawCircle(fx, fy, r, shaderPaint);
        }
        shaderPaint.setShader(null);
    }

    private void drawSunnySky(Canvas canvas, int w, int h, float alphaMul, boolean soft) {
        float sunX = w * 0.82f;
        float sunY = h * 0.19f;
        float pulse = 0.5f + 0.5f * (float) Math.sin(simTime * 0.7);

        float outerR = Math.max(w, h) * (soft ? 0.48f : 0.58f);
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

        canvas.save();
        canvas.translate(sunX, sunY);
        canvas.rotate((float) ((simTime * 1.6) % 360.0));
        int rayCount = 8;
        float rayLen = Math.max(w, h) * 0.56f;
        shaderPaint.setShader(new LinearGradient(
            0f, 0f, 0f, rayLen,
            new int[] {
                withAlpha(Color.parseColor("#FEF3C7"), (soft ? 16 : 28) * alphaMul),
                Color.TRANSPARENT
            },
            null,
            Shader.TileMode.CLAMP
        ));
        for (int i = 0; i < rayCount; i++) {
            canvas.save();
            canvas.rotate((360f / rayCount) * i);
            boltPath.reset();
            boltPath.moveTo(0f, 0f);
            boltPath.lineTo(-rayLen * 0.08f, rayLen);
            boltPath.lineTo(rayLen * 0.08f, rayLen);
            boltPath.close();
            canvas.drawPath(boltPath, shaderPaint);
            canvas.restore();
        }
        canvas.restore();

        float coreR = dp(soft ? 24f : 30f) * (0.97f + 0.05f * pulse);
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
        shaderPaint.setShader(null);

        if (!soft) {
            fxPaint.setShader(null);
            for (int i = 0; i < BOKEH_COUNT; i++) {
                float bx = ((float) ((bokehX[i] + simTime * bokehSpeed[i]) % 1.1) - 0.05f) * w;
                float by = (bokehY[i] + 0.025f * (float) Math.sin(simTime * 0.6 + bokehPhase[i])) * h;
                float shimmer = 0.45f + 0.55f * (float) Math.sin(simTime * 0.9 + bokehPhase[i]);
                fxPaint.setColor(withAlpha(Color.parseColor("#FEF9C3"), (12f + 18f * shimmer) * alphaMul));
                canvas.drawCircle(bx, by, dp(bokehR[i]), fxPaint);
            }
        }
    }

    private void drawStarryNight(Canvas canvas, int w, int h, float alphaMul, boolean drawMoon) {
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            w * 0.24f, h * 0.16f, w * 0.65f,
            new int[] { withAlpha(Color.parseColor("#1D4ED8"), 48 * alphaMul), Color.TRANSPARENT },
            new float[] { 0f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(w * 0.24f, h * 0.16f, w * 0.65f, shaderPaint);
        shaderPaint.setShader(null);

        fxPaint.setShader(null);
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

        float cycle = (float) (simTime % 10.5);
        if (cycle < 0.65f) {
            float p = cycle / 0.65f;
            float startX = w * 0.62f;
            float startY = h * 0.11f;
            float headX = startX - p * w * 0.24f;
            float headY = startY + p * h * 0.15f;
            float tailX = headX + w * 0.08f * (1f - p * 0.35f);
            float tailY = headY - h * 0.052f * (1f - p * 0.35f);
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
            float my = h * 0.20f;
            float mr = dp(22f);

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

        int backCount = densityScale >= 0.9f ? 6 : 4;
        for (int i = 0; i < backCount; i++) {
            double speed = (0.008 + (i % 3) * 0.003) * (densityScale > 0.95f ? 1.2 : 1.0);
            float fracX = (float) ((i * 0.27 + simTime * speed) % 1.45) - 0.22f;
            float cx = fracX * w;
            float cy = h * (0.11f + (i % 3) * 0.10f);
            float scale = (0.85f + (i % 3) * 0.22f) * (w / 480f);
            drawCloudPuff(canvas, cx, cy, scale, cloudShadow, (isDay ? 54f : 70f) * alphaMul);
        }

        int frontCount = densityScale >= 0.9f ? 5 : 3;
        for (int i = 0; i < frontCount; i++) {
            double speed = 0.015 + (i % 2) * 0.006;
            float fracX = (float) ((0.14 + i * 0.34 + simTime * speed) % 1.50) - 0.25f;
            float cx = fracX * w;
            float cy = h * (0.17f + (i % 2) * 0.12f);
            float scale = (0.95f + (i % 2) * 0.26f) * (w / 480f);
            drawCloudPuff(canvas, cx, cy, scale, cloudBase, (isDay ? 64f : 42f) * alphaMul);
        }
    }

    private void drawCloudPuff(Canvas canvas, float cx, float cy, float scale, int color, float alpha) {
        float r1 = dp(40f) * scale;
        float r2 = dp(30f) * scale;
        float r3 = dp(33f) * scale;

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
        float drift = (float) Math.sin(simTime * 0.35) * w * 0.08f;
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

    private void drawFogBands(Canvas canvas, int w, int h, float alphaMul, boolean isDay, boolean overGrass) {
        int fogColor = isDay ? Color.parseColor("#E2E8F0") : Color.parseColor("#94A3B8");
        shaderPaint.setAlpha(255);
        int start = overGrass ? 2 : 0;
        int end = overGrass ? 5 : 2;
        for (int i = start; i < end; i++) {
            float yCenter = h * (0.28f + i * 0.16f) + dp(7f) * (float) Math.sin(simTime * (0.28 + i * 0.07) + i * 1.7);
            float bandH = h * (0.20f + (i % 2) * 0.07f);
            float xShift = (float) ((simTime * (0.018 + i * 0.005) * (i % 2 == 0 ? 1.0 : -1.0)) % 1.0) * w;
            float peakAlpha = (isDay ? (48f + i * 9f) : (32f + i * 6f)) * alphaMul;

            shaderPaint.setShader(new LinearGradient(
                0f, yCenter - bandH * 0.5f, 0f, yCenter + bandH * 0.5f,
                new int[] { Color.TRANSPARENT, withAlpha(fogColor, peakAlpha), Color.TRANSPARENT },
                new float[] { 0f, 0.5f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawRect(0f, yCenter - bandH * 0.5f, w, yCenter + bandH * 0.5f, shaderPaint);

            float puffX = (xShift + w) % w;
            shaderPaint.setShader(new RadialGradient(
                puffX, yCenter, w * 0.42f,
                new int[] { withAlpha(fogColor, peakAlpha * 0.62f), Color.TRANSPARENT },
                new float[] { 0f, 1f },
                Shader.TileMode.CLAMP
            ));
            canvas.drawCircle(puffX, yCenter, w * 0.42f, shaderPaint);
        }
        shaderPaint.setShader(null);
    }

    private void drawRain(Canvas canvas, int w, int h, float alphaMul, int count, float speedMul, float windSlope, float splashStrength) {
        int n = Math.min(count, MAX_RAIN_COUNT);
        int dropTint = Color.parseColor("#BAE6FD");
        strokePaint.setShader(null);

        for (int i = 0; i < n; i++) {
            float depth = rainDepth[i];
            float yFrac = (float) ((rainY[i] + simTime * rainSpeed[i] * speedMul) % 1.18) - 0.12f;
            float xFrac = (rainX[i] - yFrac * windSlope + 2f) % 1.15f - 0.05f;
            float x1 = xFrac * w;
            float y1 = yFrac * h;
            float len = dp(rainLen[i]) * (0.78f + 0.3f * speedMul);
            float x2 = x1 - len * windSlope;
            float y2 = y1 + len;

            float alpha = (34f + depth * 116f) * alphaMul;
            strokePaint.setColor(withAlpha(dropTint, alpha));
            strokePaint.setStrokeWidth(dp(0.75f + depth * 1.1f));
            canvas.drawLine(x1, y1, x2, y2, strokePaint);
        }

        int spCount = Math.round(SPLASH_COUNT * splashStrength);
        strokePaint.setStrokeWidth(dp(1.0f));
        for (int i = 0; i < spCount; i++) {
            float p = (float) ((simTime * 2.4 + splashPhase[i]) % 1.0);
            if (p > 0.55f) continue;
            float t = p / 0.55f;
            float sx = splashX[i] * w;
            float sy = splashY[i] * h;
            float rad = dp(2.0f + t * 5.5f);
            float lift = dp(3.5f * (float) Math.sin(t * Math.PI));
            strokePaint.setColor(withAlpha(dropTint, 128f * (1f - t) * alphaMul));
            canvas.drawLine(sx - rad * 0.4f, sy, sx - rad, sy - lift, strokePaint);
            canvas.drawLine(sx + rad * 0.4f, sy, sx + rad, sy - lift, strokePaint);
        }

        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new LinearGradient(
            0f, h * 0.78f, 0f, h,
            new int[] { Color.TRANSPARENT, withAlpha(Color.parseColor("#38BDF8"), 28 * alphaMul) },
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
            nextLightningAt = simTime + 5.5 + randFloat(mix) * 5.0;
        }

        float age = (float) (simTime - lightningStartAt);
        if (age < 0f || age > 0.65f) return;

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

        activeLightningFlash = Math.max(activeLightningFlash, flash * alphaMul);

        float bx = w * lightningXFrac;
        shaderPaint.setAlpha(255);
        shaderPaint.setShader(new RadialGradient(
            bx, h * 0.16f, w * 0.74f,
            new int[] {
                withAlpha(Color.parseColor("#E0E7FF"), 128 * flash * alphaMul),
                withAlpha(Color.parseColor("#818CF8"), 50 * flash * alphaMul),
                Color.TRANSPARENT
            },
            new float[] { 0f, 0.45f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, 0f, w, h, shaderPaint);
        shaderPaint.setShader(null);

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
                curY = h * (0.095f * i);
                boltPath.lineTo(curX, curY);
                if (i == 3) {
                    branchPath.moveTo(curX, curY);
                    branchPath.lineTo(curX + (jitter >= 0 ? dp(28f) : -dp(28f)), curY + h * 0.11f);
                    branchPath.lineTo(curX + (jitter >= 0 ? dp(44f) : -dp(44f)), curY + h * 0.20f);
                }
            }

            strokePaint.setShader(null);
            strokePaint.setColor(withAlpha(Color.parseColor("#A5B4FC"), 130 * flash * alphaMul));
            strokePaint.setStrokeWidth(dp(6.5f));
            canvas.drawPath(boltPath, strokePaint);
            strokePaint.setStrokeWidth(dp(3.5f));
            canvas.drawPath(branchPath, strokePaint);

            strokePaint.setColor(withAlpha(Color.WHITE, 235 * flash * alphaMul));
            strokePaint.setStrokeWidth(dp(2.0f));
            canvas.drawPath(boltPath, strokePaint);
            strokePaint.setStrokeWidth(dp(1.2f));
            canvas.drawPath(branchPath, strokePaint);
        }
    }

    private void drawSnow(Canvas canvas, int w, int h, float alphaMul, boolean isDay) {
        fxPaint.setShader(null);
        for (int i = 0; i < SNOW_COUNT; i++) {
            float yFrac = (float) ((snowY[i] + simTime * snowSpeed[i]) % 1.12) - 0.06f;
            float sway = snowDrift[i] * (float) Math.sin(simTime * 1.1 + snowPhase[i]);
            float xFrac = (snowX[i] + sway + 1f) % 1f;
            float x = xFrac * w;
            float y = yFrac * h;
            float r = dp(snowR[i]);

            float alpha = (isDay ? 145f : 125f) + (snowR[i] / 4.2f) * 95f;
            fxPaint.setColor(withAlpha(Color.parseColor("#F0F9FF"), Math.min(242f, alpha) * alphaMul));
            canvas.drawCircle(x, y, r, fxPaint);
            if (snowR[i] > 2.4f) {
                fxPaint.setColor(withAlpha(Color.parseColor("#BAE6FD"), 48f * alphaMul));
                canvas.drawCircle(x, y, r * 2.1f, fxPaint);
            }
        }
    }

    private void drawLegibilityScrim(Canvas canvas, int w, int h, boolean brightDay) {
        scrimPaint.setShader(new RadialGradient(
            w * 0.50f, h * 0.34f, w * 0.44f,
            new int[] {
                Color.argb(brightDay ? 88 : 36, 4, 8, 18),
                Color.argb(brightDay ? 40 : 12, 4, 8, 18),
                Color.TRANSPARENT
            },
            new float[] { 0f, 0.55f, 1f },
            Shader.TileMode.CLAMP
        ));
        canvas.drawRect(0f, 0f, w, h * 0.72f, scrimPaint);
    }

    private static boolean isBrightDayScene(Scene scene) {
        return scene == Scene.CLEAR_DAY
            || scene == Scene.PARTLY_CLOUDY_DAY
            || scene == Scene.OVERCAST_DAY
            || scene == Scene.FOG_DAY
            || scene == Scene.SNOW_DAY;
    }

    private static boolean isSnowScene(Scene scene) {
        return scene == Scene.SNOW_DAY || scene == Scene.SNOW_NIGHT;
    }

    private static float windStrengthFor(Scene scene) {
        switch (scene) {
            case STORM:               return 2.15f;
            case HEAVY_RAIN:          return 1.65f;
            case RAIN:                return 1.25f;
            case DRIZZLE:             return 0.85f;
            case OVERCAST_DAY:
            case OVERCAST_NIGHT:      return 0.95f;
            case PARTLY_CLOUDY_DAY:
            case PARTLY_CLOUDY_NIGHT: return 0.70f;
            case CLEAR_DAY:           return 0.55f;
            case SNOW_DAY:
            case SNOW_NIGHT:          return 0.45f;
            case FOG_DAY:
            case FOG_NIGHT:
            case CLEAR_NIGHT:
            default:                  return 0.35f;
        }
    }

    /** Returns { rMul, gMul, bMul, saturation } weather color-grading for the photorealistic Yorkshire field. */
    private static float[] meadowGradeFor(Scene scene) {
        switch (scene) {
            case CLEAR_DAY:           return new float[] { 1.06f, 1.05f, 0.92f, 1.12f };
            case CLEAR_NIGHT:         return new float[] { 0.24f, 0.34f, 0.52f, 0.65f };
            case PARTLY_CLOUDY_DAY:   return new float[] { 0.94f, 0.96f, 0.94f, 1.00f };
            case PARTLY_CLOUDY_NIGHT: return new float[] { 0.28f, 0.36f, 0.50f, 0.62f };
            case OVERCAST_DAY:        return new float[] { 0.74f, 0.78f, 0.82f, 0.75f };
            case OVERCAST_NIGHT:      return new float[] { 0.28f, 0.34f, 0.42f, 0.55f };
            case FOG_DAY:             return new float[] { 0.78f, 0.82f, 0.86f, 0.52f };
            case FOG_NIGHT:           return new float[] { 0.32f, 0.38f, 0.46f, 0.48f };
            case DRIZZLE:             return new float[] { 0.52f, 0.62f, 0.68f, 0.85f };
            case RAIN:                return new float[] { 0.42f, 0.52f, 0.62f, 0.82f };
            case HEAVY_RAIN:          return new float[] { 0.34f, 0.44f, 0.54f, 0.78f };
            case STORM:               return new float[] { 0.26f, 0.32f, 0.44f, 0.65f };
            case SNOW_DAY:            return new float[] { 0.94f, 0.97f, 1.04f, 0.92f };
            case SNOW_NIGHT:          return new float[] { 0.42f, 0.52f, 0.68f, 0.72f };
            default:                  return new float[] { 0.70f, 0.75f, 0.80f, 0.85f };
        }
    }

    private static int[] skyPaletteFor(Scene scene) {
        switch (scene) {
            case CLEAR_DAY:
                return new int[] { Color.parseColor("#0B3A75"), Color.parseColor("#1D6AB8"), Color.parseColor("#65B4E4") };
            case CLEAR_NIGHT:
                return new int[] { Color.parseColor("#030712"), Color.parseColor("#0B1633"), Color.parseColor("#16284F") };
            case PARTLY_CLOUDY_DAY:
                return new int[] { Color.parseColor("#183E6B"), Color.parseColor("#336899"), Color.parseColor("#7AA6C9") };
            case PARTLY_CLOUDY_NIGHT:
                return new int[] { Color.parseColor("#070D1D"), Color.parseColor("#121F3A"), Color.parseColor("#213454") };
            case OVERCAST_DAY:
                return new int[] { Color.parseColor("#233042"), Color.parseColor("#3B4D63"), Color.parseColor("#61758A") };
            case OVERCAST_NIGHT:
                return new int[] { Color.parseColor("#090E18"), Color.parseColor("#151F2E"), Color.parseColor("#243145") };
            case FOG_DAY:
                return new int[] { Color.parseColor("#2B3D47"), Color.parseColor("#4E6673"), Color.parseColor("#7D94A0") };
            case FOG_NIGHT:
                return new int[] { Color.parseColor("#0D151D"), Color.parseColor("#1B2A35"), Color.parseColor("#2E4250") };
            case DRIZZLE:
                return new int[] { Color.parseColor("#112136"), Color.parseColor("#1D334D"), Color.parseColor("#2F4B69") };
            case RAIN:
                return new int[] { Color.parseColor("#0A1626"), Color.parseColor("#14263D"), Color.parseColor("#223B57") };
            case HEAVY_RAIN:
                return new int[] { Color.parseColor("#07101C"), Color.parseColor("#101F33"), Color.parseColor("#1A2E47") };
            case STORM:
                return new int[] { Color.parseColor("#060612"), Color.parseColor("#14122B"), Color.parseColor("#242047") };
            case SNOW_DAY:
                return new int[] { Color.parseColor("#1D3554"), Color.parseColor("#38587A"), Color.parseColor("#7597B8") };
            case SNOW_NIGHT:
                return new int[] { Color.parseColor("#081224"), Color.parseColor("#142540"), Color.parseColor("#264063") };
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
