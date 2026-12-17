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

    private GlassBar(View content, View bar, LiquidGlass glass) {
        this.content = content;
        this.bar = bar;
        this.glass = glass;
    }

    /** 主界面：底栏 + 顶部条，共用同一条采样。 */
    public static GlassBar install(Activity a) {
        View content = a.findViewById(R.id.container);
        View bar = a.findViewById(R.id.nav_bar);
        if (content == null || bar == null) return null;
        LiquidGlass glass = new LiquidGlass(a, LiquidGlass.BAR).radius(26f);
        GlassBar gb = new GlassBar(content, bar, glass);
        bar.setBackground(glass);
        final float radius = 26f * a.getResources().getDisplayMetrics().density;
        bar.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), radius);
            }
        });
        bar.invalidateOutline();
        // 顶部条：同一套玻璃，但背面就是环境色，静态即可
        View header = a.findViewById(R.id.header);
        if (header != null) {
            LiquidGlass hg = new LiquidGlass(a, LiquidGlass.CARD).radius(22f);
            header.setBackground(hg);
        }
        bar.post(gb::start);
        return gb;
    }

    /** 额外分享同一张背面快照的玻璃（比如选中的那颗镜片）。 */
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

    /** 底栏选中的玻璃镜片：三格之间滑动，带过冲。 */
    public static View lens(Activity a, android.view.ViewGroup navBar) {
        if (navBar == null) return null;
        View lens = new View(a);
        LiquidGlass g = new LiquidGlass(a, LiquidGlass.LENS).radius(18f);
        lens.setBackground(g);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT);
        navBar.addView(lens, 0, lp);
        return lens;
    }

    /** 镜片滑到第 index 格（共 count 格），带一点回弹。 */
    public static void slide(View lens, int index, int count) {
        if (lens == null || count <= 0) return;
        View parent = (View) lens.getParent();
        if (parent == null) return;
        int w = parent.getWidth();
        if (w <= 0) {
            // 只重试一次，避免布局还没算好时无限 self-post
            if (lens.getTag(R.id.nav_bar) == null) {
                lens.setTag(R.id.nav_bar, Boolean.TRUE);
                parent.post(() -> slide(lens, index, count));
            }
            return;
        }
        int slot = w / count;
        int pad = Math.round(4 * lens.getResources().getDisplayMetrics().density);
        int targetW = slot - pad * 2;
        int targetX = index * slot + pad;
        android.view.ViewGroup.LayoutParams lp = lens.getLayoutParams();
        if (lp.width == targetW && Math.abs(lens.getTranslationX() - targetX) < 1f) return;
        boolean first = lp.width == 0;
        lp.width = targetW;
        lens.setLayoutParams(lp);
        if (first) {
            lens.setTranslationX(targetX);
            return;
        }
        lens.animate().cancel();
        lens.animate().translationX(targetX).setDuration(420)
                .setInterpolator(new OvershootInterpolator(1.15f)).start();
    }
}
