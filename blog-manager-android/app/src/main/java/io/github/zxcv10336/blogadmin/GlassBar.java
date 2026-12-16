package io.github.zxcv10336.blogadmin;

import android.app.Activity;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.os.Handler;
import android.os.Looper;
import android.view.View;

/**
 * 底栏毛玻璃：把底栏后面那一条内容实时截成一张小图，放大回填，
 * 于是文字被压成一片模糊的色块，透出内容但读不出字。
 * 不依赖 Android 12 的 backdrop blur，所有版本表现一致。
 */
public final class GlassBar {

    /** 采样宽度：越小越糊，也越省。 */
    private static final int SAMPLE_W = 150;
    private static final long INTERVAL = 200L;

    private final View content;
    private final View bar;
    private final Glass glass;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Bitmap last;
    private boolean running;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!running) return;
            snap();
            handler.postDelayed(this, INTERVAL);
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
        Glass glass = new Glass(a.getResources().getDisplayMetrics().density, night);
        GlassBar gb = new GlassBar(content, bar, glass);
        bar.setBackground(glass);
        bar.post(gb::start);
        return gb;
    }

    void start() {
        if (running) return;
        running = true;
        handler.post(tick);
    }

    public void stop() {
        running = false;
        handler.removeCallbacks(tick);
    }

    private void snap() {
        if (!bar.isShown() || bar.getWidth() <= 0 || bar.getHeight() <= 0) return;
        if (content.getWidth() <= 0 || content.getHeight() <= 0) return;
        int[] c = new int[2];
        int[] b = new int[2];
        content.getLocationOnScreen(c);
        bar.getLocationOnScreen(b);
        int dx = b[0] - c[0];
        int dy = b[1] - c[1];
        float k = SAMPLE_W / (float) bar.getWidth();
        int w = Math.max(8, Math.round(bar.getWidth() * k));
        int h = Math.max(4, Math.round(bar.getHeight() * k));
        Bitmap bmp = last;
        if (bmp == null || bmp.getWidth() != w || bmp.getHeight() != h) {
            bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            last = bmp;
        }
        try {
            Canvas canvas = new Canvas(bmp);
            canvas.drawColor(paper());
            canvas.scale(k, k);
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

    /** 圆角矩形裁切 + 放大回填的小图 + 一层雾 + 细描边。 */
    static final class Glass extends Drawable {
        final float density;
        final boolean night;
        final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        final Paint veil = new Paint(Paint.ANTI_ALIAS_FLAG);
        final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        final Path clip = new Path();
        final RectF rr = new RectF();
        Bitmap bitmap;

        Glass(float density, boolean night) {
            this.density = density;
            this.night = night;
            veil.setColor(night ? 0x7A1C1C1E : 0x8AFFFFFF);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(Math.max(1f, density));
            stroke.setColor(night ? 0x26FFFFFF : 0x1C000000);
        }

        void setBitmap(Bitmap b) { bitmap = b; }

        @Override public void draw(Canvas canvas) {
            RectF r = rr;
            r.set(getBounds());
            float radius = 26f * density;
            clip.reset();
            clip.addRoundRect(r, radius, radius, Path.Direction.CW);
            int save = canvas.save();
            canvas.clipPath(clip);
            if (bitmap != null && !bitmap.isRecycled()) {
                canvas.drawBitmap(bitmap, null, r, paint);
            }
            canvas.drawRect(r, veil);
            canvas.restoreToCount(save);
            RectF in = new RectF(r);
            in.inset(0.25f * density, 0.25f * density);
            canvas.drawRoundRect(in, radius, radius, stroke);
        }

        @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); }

        @Override public void setColorFilter(android.graphics.ColorFilter cf) { paint.setColorFilter(cf); }

        @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }

        @Override public void getOutline(Outline outline) {
            outline.setRoundRect(getBounds(), 26f * density);
        }
    }
}
