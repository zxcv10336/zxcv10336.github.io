package io.github.zxcv10336.blogadmin;

import android.app.Activity;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewOutlineProvider;

/**
 * 底栏毛玻璃：把底栏后面那一条内容实时截成一张极小的图，再放大回填，
 * 于是文字被压成一片模糊的色雾 —— 看得出内容在动，但读不出字。
 *
 * 采样每次只截底栏那条窄带，并且按实测耗时自适应节流：
 * 截一次量一下，耗时大就自动把间隔拉开，不会把主线程拖卡。
 * 圆角统一走 BitmapShader + drawRoundRect，边缘抗锯齿，不会出现直角毛刺。
 */
public final class GlassBar {

    /** 采样宽度：越小越糊，也越省。 */
    private static final int SAMPLE_W = 120;
    /** 最快 60fps，最慢 10fps。 */
    private static final long MIN_GAP = 16L;
    private static final long MAX_GAP = 100L;

    private final View content;
    private final View bar;
    private final Glass glass;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Bitmap last;
    private boolean running;
    private long lastSnap;
    private long gap = MIN_GAP;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!running) return;
            long now = System.nanoTime() / 1_000_000L;
            if (now - lastSnap >= gap) {
                lastSnap = now;
                long t0 = System.nanoTime();
                snap();
                long cost = (System.nanoTime() - t0) / 1_000_000L;
                gap = Math.min(MAX_GAP, Math.max(MIN_GAP, cost * 3));
            }
            handler.postDelayed(this, MIN_GAP);
        }
    };

    private GlassBar(View content, View bar, Glass glass) {
        this.content = content;
        this.bar = bar;
        this.glass = glass;
    }

    public static GlassBar install(Activity a) {
        View content = a.findViewById(R.id.container);
        View bar = a.findViewById(R.id.nav_bar);
        if (content == null || bar == null) return null;
        boolean night = (a.getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        float density = a.getResources().getDisplayMetrics().density;
        Glass glass = new Glass(density, night);
        GlassBar gb = new GlassBar(content, bar, glass);
        final float radius = 26f * density;
        bar.setBackground(glass);
        // 阴影必须贴着圆角走，否则四角会露出直角
        bar.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), radius);
            }
        });
        bar.invalidateOutline();
        bar.post(gb::start);
        return gb;
    }

    void start() {
        if (running) return;
        running = true;
        lastSnap = 0;
        gap = MIN_GAP;
        handler.removeCallbacks(tick);
        handler.post(tick);
    }

    public void stop() {
        running = false;
        handler.removeCallbacks(tick);
    }

    private void snap() {
        int bw = bar.getWidth();
        int bh = bar.getHeight();
        if (!bar.isShown() || bw <= 0 || bh <= 0) return;
        if (content.getWidth() <= 0 || content.getHeight() <= 0) return;
        int[] c = new int[2];
        int[] b = new int[2];
        content.getLocationOnScreen(c);
        bar.getLocationOnScreen(b);
        int dx = b[0] - c[0];
        int dy = b[1] - c[1];
        float k = SAMPLE_W / (float) bw;
        int w = Math.max(12, Math.round(bw * k));
        int h = Math.max(6, Math.round(bh * k));
        Bitmap bmp = last;
        if (bmp == null || bmp.isRecycled() || bmp.getWidth() != w || bmp.getHeight() != h) {
            bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            last = bmp;
        } else {
            bmp.eraseColor(Color.TRANSPARENT);
        }
        try {
            Canvas canvas = new Canvas(bmp);
            canvas.drawColor(paper());
            canvas.scale(k, k);
            // 只栅格化底栏那条窄带，别的区域直接裁掉
            canvas.clipRect(dx, dy, dx + bw, dy + bh);
            canvas.translate(-dx, -dy);
            content.draw(canvas);
        } catch (Throwable ignored) {
            return;
        }
        glass.setBitmap(bmp);
        bar.invalidate();
    }

    private int paper() {
        return glass.night ? Color.rgb(0x14, 0x14, 0x16) : Color.rgb(0xF3, 0xF4, 0xF7);
    }

    /** 小图放大回填 + 一层雾 + 细描边，全部按圆角矩形画，边缘干净。 */
    static final class Glass extends Drawable {
        final float density;
        final boolean night;
        final Paint fill = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        final Paint veil = new Paint(Paint.ANTI_ALIAS_FLAG);
        final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        final RectF box = new RectF();
        final RectF inner = new RectF();
        final Matrix matrix = new Matrix();
        Bitmap bitmap;

        Glass(float density, boolean night) {
            this.density = density;
            this.night = night;
            veil.setColor(night ? 0x8A1C1C1E : 0x9AFFFFFF);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(Math.max(1f, density));
            stroke.setColor(night ? 0x26FFFFFF : 0x1A000000);
        }

        void setBitmap(Bitmap b) {
            bitmap = b;
            if (b != null) {
                fill.setShader(new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
            }
            syncShader();
        }

        private void syncShader() {
            Shader s = fill.getShader();
            if (!(s instanceof BitmapShader) || bitmap == null) return;
            if (box.width() <= 0 || box.height() <= 0) return;
            matrix.setScale(box.width() / bitmap.getWidth(), box.height() / bitmap.getHeight());
            s.setLocalMatrix(matrix);
        }

        @Override public void draw(Canvas canvas) {
            box.set(getBounds());
            if (box.isEmpty()) return;
            float radius = 26f * density;
            syncShader();
            canvas.drawRoundRect(box, radius, radius, fill);
            canvas.drawRoundRect(box, radius, radius, veil);
            float inset = Math.max(0.5f, density * 0.5f);
            inner.set(box);
            inner.inset(inset, inset);
            canvas.drawRoundRect(inner, Math.max(1f, radius - inset), Math.max(1f, radius - inset), stroke);
        }

        @Override public void setAlpha(int alpha) {
            fill.setAlpha(alpha);
            veil.setAlpha(alpha);
        }

        @Override public void setColorFilter(android.graphics.ColorFilter cf) {
            fill.setColorFilter(cf);
        }

        @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }

        @Override public void getOutline(Outline outline) {
            RectF r = new RectF(getBounds());
            if (r.isEmpty()) return;
            outline.setRoundRect(getBounds(), 26f * density);
        }
    }
}
