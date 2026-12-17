package io.github.zxcv10336.blogadmin;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.animation.OvershootInterpolator;

import java.util.ArrayList;
import java.util.List;

/**
 * 底栏玻璃：每 16~100ms 把底栏后面那一条内容截成一张极小的图，喂给 LiquidGlass。
 * 采样只在底栏那条窄带里做，并按实测耗时自适应节流，主线程不会被拖住。
 */
public final class GlassBar {

    private static final int SAMPLE_W = 132;
    private static final long MIN_GAP = 16L;
    private static final long MAX_GAP = 100L;

    private final View content;
    private final View bar;
    private final LiquidGlass glass;
    private final LiquidGlass lensGlass;
    private final Bg background;
    private float lensLeft = -1, lensWidth, lensTop, lensBottom;
    private android.animation.ValueAnimator lensAnim;
    private final List<LiquidGlass> extras = new ArrayList<>();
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

    private GlassBar(View content, View bar, LiquidGlass glass, LiquidGlass lensGlass, Bg background) {
        this.content = content;
        this.bar = bar;
        this.glass = glass;
        this.lensGlass = lensGlass;
        this.background = background;
    }

    /** 主界面：底栏 + 顶部条，共用同一条采样。 */
    public static GlassBar install(Activity a) {
        View content = a.findViewById(R.id.container);
        View bar = a.findViewById(R.id.nav_bar);
        if (content == null || bar == null) return null;
        LiquidGlass glass = new LiquidGlass(a, LiquidGlass.BAR).radius(26f);
        LiquidGlass lens = new LiquidGlass(a, LiquidGlass.LENS).radius(18f);
        Bg bg = new Bg(glass, lens);
        GlassBar gb = new GlassBar(content, bar, glass, lens, bg);
        bar.setBackground(bg);
        final float radius = 26f * a.getResources().getDisplayMetrics().density;
        bar.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), radius);
            }
        });
        bar.invalidateOutline();
        // 顶部条：下面是环境光、没有背面可折射，用带 1dp 细线的玻璃 drawable 更干净
        View header = a.findViewById(R.id.header);
        if (header != null) {
            header.setBackgroundResource(R.drawable.bg_glass_header_flat);
        }
        bar.post(gb::start);
        return gb;
    }

    /** 额外分享同一张背面快照的玻璃（比如选中的那颗镜片）。 */
    /** 选中某一格：镜片带过冲滑过去。 */
    public void select(View target) {
        if (target == null || lensGlass == null) return;
        int tw = target.getWidth();
        if (tw <= 0) {
            if (bar.getTag(R.id.nav_bar) == null) {
                bar.setTag(R.id.nav_bar, Boolean.TRUE);
                bar.post(() -> select(target));
            }
            return;
        }
        float d = bar.getResources().getDisplayMetrics().density;
        float inset = 2 * d;
        float toLeft = target.getLeft() + inset;
        float toWidth = Math.max(1f, tw - inset * 2);
        lensTop = 2 * d;
        lensBottom = bar.getHeight() - 2 * d;

        if (lensLeft < 0) {
            lensLeft = toLeft;
            lensWidth = toWidth;
            syncLens();
            return;
        }
        if (Math.abs(toLeft - lensLeft) < 0.5f && Math.abs(toWidth - lensWidth) < 0.5f) return;

        if (lensAnim != null) lensAnim.cancel();
        final float fromLeft = lensLeft, fromWidth = lensWidth;
        lensAnim = android.animation.ValueAnimator.ofFloat(0f, 1f);
        lensAnim.setDuration(360);
        lensAnim.setInterpolator(new OvershootInterpolator(1.05f));
        lensAnim.addUpdateListener(anim -> {
            float t = (float) anim.getAnimatedValue();
            lensLeft = fromLeft + (toLeft - fromLeft) * t;
            lensWidth = fromWidth + (toWidth - fromWidth) * t;
            syncLens();
        });
        lensAnim.start();
    }

    private void syncLens() {
        background.lensRect.set(lensLeft, lensTop, lensLeft + lensWidth, lensBottom);
        background.invalidateSelf();
    }

    public void share(LiquidGlass g) {
        if (g == null) return;
        extras.add(g);
        if (last != null) g.setBackdrop(last);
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

    /** 底栏背景：玻璃条 + 一颗镜片，两者共用同一张背面快照。 */
    static final class Bg extends android.graphics.drawable.Drawable {
        private final LiquidGlass bar;
        private final LiquidGlass lens;
        private final android.graphics.RectF rect = new android.graphics.RectF();
        final android.graphics.RectF lensRect = new android.graphics.RectF();
        private final android.graphics.Path clip = new android.graphics.Path();

        Bg(LiquidGlass bar, LiquidGlass lens) {
            this.bar = bar;
            this.lens = lens;
        }

        @Override public void draw(android.graphics.Canvas canvas) {
            bar.setBounds(getBounds());
            bar.draw(canvas);
            rect.set(lensRect);
            if (rect.width() <= 0 || rect.height() <= 0) return;
            float r = 18f * lens.density();
            clip.reset();
            clip.addRoundRect(rect, r, r, android.graphics.Path.Direction.CW);
            int save = canvas.save();
            canvas.clipPath(clip);
            lens.setBounds((int) rect.left, (int) rect.top, (int) rect.right, (int) rect.bottom);
            lens.draw(canvas);
            canvas.restoreToCount(save);
        }

        @Override public void setAlpha(int alpha) { }

        @Override public void setColorFilter(android.graphics.ColorFilter cf) { }

        @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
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
            canvas.drawColor(glass.night ? Color.rgb(0x0B, 0x0F, 0x16) : Color.rgb(0xF4, 0xF6, 0xFB));
            canvas.scale(k, k);
            canvas.clipRect(dx, dy, dx + bw, dy + bh);
            canvas.translate(-dx, -dy);
            content.draw(canvas);
        } catch (Throwable ignored) {
            return;
        }
        glass.setBackdrop(bmp);
        for (LiquidGlass g : extras) g.setBackdrop(bmp);
        bar.invalidate();
    }

}
