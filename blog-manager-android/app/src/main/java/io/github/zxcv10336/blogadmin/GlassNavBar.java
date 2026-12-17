package io.github.zxcv10336.blogadmin;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Path;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.animation.OvershootInterpolator;
import android.widget.LinearLayout;

/**
 * 底栏自己做绘制：玻璃条 + 一颗会滑的镜片。
 *
 * 上一版把镜片当成子 View 塞进 LinearLayout，它会参与权重分配，
 * 把三个图标整体挤偏，于是「镜片和图标对不上」。这里改成：
 * 子 View 只有三个页签，镜片完全由这个容器在 onDraw 里画，
 * 位置、宽度直接取选中那一格自己的 left/width，布局怎么变都对得上。
 */
public class GlassNavBar extends LinearLayout {

    private LiquidGlass bar;
    private LiquidGlass lens;
    private final RectF box = new RectF();
    private final RectF lensBox = new RectF();
    private final Path clip = new Path();

    private android.view.View selected;
    private float lensLeft, lensWidth;
    private android.animation.ValueAnimator anim;

    public GlassNavBar(Context c) {
        this(c, null);
    }

    public GlassNavBar(Context c, AttributeSet attrs) {
        super(c, attrs);
        bar = new LiquidGlass(c, LiquidGlass.BAR).radius(26f);
        lens = new LiquidGlass(c, LiquidGlass.LENS).radius(19f);
        setWillNotDraw(false);
        setOrientation(HORIZONTAL);
        setClipToPadding(false);
    }

    public void setBackdrop(Bitmap bmp) {
        bar.setBackdrop(bmp);
        invalidate();
    }

    /** 选中的那一格：镜片滑过去，位置照抄它的实测布局。 */
    public void select(android.view.View target) {
        if (target == null) return;
        selected = target;
        if (target.getWidth() <= 0) {
            post(() -> {
                if (selected != null) select(selected);
            });
            return;
        }
        float d = getResources().getDisplayMetrics().density;
        float inset = 3 * d;
        float toLeft = target.getLeft() + inset;
        float toWidth = Math.max(1f, target.getWidth() - inset * 2);
        if (lensWidth <= 0) {
            lensLeft = toLeft;
            lensWidth = toWidth;
            invalidate();
            return;
        }
        if (Math.abs(toLeft - lensLeft) < 0.5f && Math.abs(toWidth - lensWidth) < 0.5f) return;

        if (anim != null) anim.cancel();
        final float fromL = lensLeft, fromW = lensWidth;
        anim = android.animation.ValueAnimator.ofFloat(0f, 1f);
        anim.setDuration(340);
        anim.setInterpolator(new OvershootInterpolator(1.04f));
        anim.addUpdateListener(a -> {
            float t = (float) a.getAnimatedValue();
            lensLeft = fromL + (toLeft - fromL) * t;
            lensWidth = fromW + (toWidth - fromW) * t;
            invalidate();
        });
        anim.start();
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        super.onLayout(changed, l, t, r, b);
        // 布局变了（旋转、字号、首次测量）就重新对一次，不做动画
        if (selected != null && selected.getWidth() > 0) {
            float d = getResources().getDisplayMetrics().density;
            float inset = 3 * d;
            float toLeft = selected.getLeft() + inset;
            float toWidth = Math.max(1f, selected.getWidth() - inset * 2);
            if (Math.abs(toLeft - lensLeft) > 0.5f || Math.abs(toWidth - lensWidth) > 0.5f) {
                if (anim != null && anim.isRunning()) return;
                lensLeft = toLeft;
                lensWidth = toWidth;
                invalidate();
            }
        }
    }

    @Override protected void onDraw(Canvas canvas) {
        box.set(0, 0, getWidth(), getHeight());
        if (box.isEmpty()) return;
        bar.setBounds(0, 0, getWidth(), getHeight());
        bar.draw(canvas);

        if (lensWidth > 0) {
            float d = getResources().getDisplayMetrics().density;
            float top = 3 * d;
            lensBox.set(lensLeft, top, lensLeft + lensWidth, getHeight() - top);
            float r = 19f * d;
            clip.reset();
            clip.addRoundRect(lensBox, r, r, Path.Direction.CW);
            int save = canvas.save();
            canvas.clipPath(clip);
            lens.setBounds((int) lensBox.left, (int) lensBox.top,
                    (int) lensBox.right, (int) lensBox.bottom);
            lens.draw(canvas);
            canvas.restoreToCount(save);
        }
        super.onDraw(canvas);
    }
}
