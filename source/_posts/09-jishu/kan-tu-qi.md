---
permalink: blog/kan-tu-qi/
title: 没有 ViewPager2 的看图器：RecyclerView、吸附和手势仲裁
date: 2026-12-20 20:10:00
categories:
  - 技术
tags:
  - Android
  - RecyclerView
  - 手势
  - 图片
description: 客户端里要看大图：左右翻页、双击放大、放大后拖动、缩小回去继续翻。包里没有 ViewPager2，也没有任何图片库，所以这套东西是拿 RecyclerView 和一个 SnapHelper 拼出来的，顺带解决了一串复用与手势冲突的坑。
---

客户端要看大图。需求四条，听起来都不复杂：

- 一页一张，左右滑，松手停在一张上，不要停在半张；
- 双击放大，双指捏合也能放大；
- 放大之后能拖动看细节，但不能拖到黑底外面去；
- 缩小回原始比例，接着滑，还能翻页。

包里没有 ViewPager2。整套依赖只有 appcompat、material、recyclerview、swiperefreshlayout、constraintlayout 和 okhttp，加一个库就是一次几兆的体积和一堆壳代码。所以这件事最后是用 `RecyclerView` + `PagerSnapHelper` 做的。

![桌面上摊开的手机与代码](/images/jishu/photo-viewer-desk.jpg)

*白天在电脑上写这段手势，晚上在手机上看它到底跟不跟手。*

## 一、吸附：一页一停是“算”出来的，不是“配”出来的

`PagerSnapHelper` 的作用只有一个：松手时算出离哪个子 View 最近，然后滚过去，让那一页正好贴住容器边缘。它没有“页”这个概念，只有“子 View”和“距离”。所以要让“一页一停”成立，前提很硬：**每个子 View 的宽度必须等于容器宽度**。

这一步很容易翻车，因为 `RecyclerView` 会自己给子 View 塞布局参数。`LinearLayoutManager.generateDefaultLayoutParams()` 返回的是 `WRAP_CONTENT / WRAP_CONTENT`，一旦子 View 被打上这组参数，横向排布时每页就成了“内容宽度”，`PagerSnapHelper` 会按内容宽度吸附，滑起来一格一格，像在翻缩略图。

做法是在两个地方都写一遍：

```java
@Override
public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup parent, int viewType) {
    FrameLayout page = new FrameLayout(act);
    page.setLayoutParams(new RecyclerView.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    // ...里面放 ImageView 和居中的转圈
    return new RecyclerView.ViewHolder(page) {};
}

@Override
public void onBindViewHolder(RecyclerView.ViewHolder h, int position) {
    // 复用回来的这一格可能带着上一次的尺寸，补一刀
    h.itemView.setLayoutParams(new RecyclerView.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
}
```

两处都写不是保守，是因为两条路径都会发生：新建的时候走 `onCreateViewHolder`，复用的时候 RecyclerView 只会重新 bind，不会重新生成 LayoutParams。

顺带两个设置：`setOverScrollMode(View.OVER_SCROLL_NEVER)`，翻到第一张和最后一张时不要露出那条灰蓝色的拉伸边；`PagerSnapHelper` 挂上之后不用再调 `setSnapToStart`，它默认就是两端都吸。

## 二、首屏定位：先滚，再精滚

点开第 5 张，进去却停在第 1 张——这个问题几乎所有用 RecyclerView 做分页的人都会遇到一次。原因很简单：`scrollToPosition` 是在布局之前调用的，它只记下“要滚到 5”，真正的偏移由 LayoutManager 在下一帧里算，而 `PagerSnapHelper` 在同一次布局里做吸附，算出来的位置可能被吸回 0。

解法是等布局完成，用带偏移的那个方法：

```java
pager.post(() -> {
    lm.scrollToPositionWithOffset(idx, 0);   // idx 0 表示贴住容器左边缘
    syncBadge();                              // 顺手把"3 / 12"和箭头亮度算一次
});
```

`scrollToPositionWithOffset(position, 0)` 是“这一项的左边贴着容器左边”，正好是吸附后的状态，所以不会再被吸走。

## 三、计数与箭头：只在静止时算

底部那行“3 / 12”和两侧的箭头，不能挂在 `onScrolled` 上——滑动过程中每一帧都算一次，一页翻过去数字会先跳到 4 再跳回 3。

`PagerSnapHelper` 保证静止时必然贴在某一页上，所以在 `SCROLL_STATE_IDLE` 里取位置是唯一正确的时机：

```java
pager.addOnScrollListener(new RecyclerView.OnScrollListener() {
    @Override public void onScrollStateChanged(RecyclerView rv, int state) {
        if (state != RecyclerView.SCROLL_STATE_IDLE) return;
        int p = lm.findFirstCompletelyVisibleItemPosition();
        if (p < 0) p = lm.findFirstVisibleItemPosition();  // 极端尺寸下没有"完全可见"的项
        cur[0] = p;
        count.setText((p + 1) + " / " + list.size());
        prev.setAlpha(p > 0 ? 1f : 0.28f);
        next.setAlpha(p < list.size() - 1 ? 1f : 0.28f);
    }
});
```

首尾箭头变暗而不是隐藏，是为了让工具条的高度不跳。

## 四、复用：滑太快，图会串

一页一个 ImageView，异步下载，这是标准的复用陷阱：第 3 张的下载还没回来，人已经滑到第 5 张，第 3 张的 Bitmap 落进了第 5 张的格子里。

两行代码解决。绑定时给 ImageView 打上自己的地址当标记，回调时先核对：

```java
iv.setTag(url);
loadInto(act, url, iv, spin);

// 下载线程回来之后，在主线程里：
if (!url.equals(iv.getTag())) return;   // 这一格早就换图了，别往里塞
iv.setImageBitmap(bmp);
spin.setVisibility(View.GONE);
```

`setTag` 存字符串不影响 `setTag(Object)` 那套业务数据，这里本来也没用。

另外一件事是内存。原图动辄 4000 像素宽，`BitmapFactory` 直接解出来是几十兆。先在 `inJustDecodeBounds` 里量一遍，把边长压到 2200 以内：

```java
int sample = 1;
while (side / sample > 2200) sample *= 2;
```

2200 像素在 1080p 屏幕上放大到 2.5 倍之后仍然清楚，而内存占用会从几十兆降到几兆。这不是精度妥协，是“放大后还能看清字”和“连着翻十张不崩”之间的那条线。

## 五、手势仲裁：谁先举手谁管这一段

真正难的不是放大，是**放大之后还要能滑**。这两个动作在同一个水平方向上是冲突的：拖图是子 View 的事，翻页是 RecyclerView 的事。

Android 的规则是：父 View 可以在 `onInterceptTouchEvent` 里抢走事件，除非子 View 提前调过 `requestDisallowInterceptTouchEvent(true)`。所以判断条件只有一个——**当前是不是放大状态**：

```java
@Override public boolean onTouch(View v, MotionEvent e) {
    sd.onTouchEvent(e);   // 双指缩放
    gd.onTouchEvent(e);   // 双击、单击
    switch (e.getActionMasked()) {
        case MotionEvent.ACTION_DOWN:
            lastX = e.getX(); lastY = e.getY();
            if (scale > 1.01f) pager.requestDisallowInterceptTouchEvent(true);
            return true;
        case MotionEvent.ACTION_POINTER_DOWN:      // 第二根手指落下，一定是在缩放
            pager.requestDisallowInterceptTouchEvent(true);
            return true;
        case MotionEvent.ACTION_MOVE:
            if (scale > 1.01f && e.getPointerCount() == 1) {
                pager.requestDisallowInterceptTouchEvent(true);
                tx += e.getX() - lastX;
                ty += e.getY() - lastY;
                lastX = e.getX(); lastY = e.getY();
                clampT(); apply();
            }
            return true;
        case MotionEvent.ACTION_UP:
        case MotionEvent.ACTION_CANCEL:
            pager.requestDisallowInterceptTouchEvent(false);
            return true;
    }
    return true;
}
```

`ACTION_UP` 里必须放开，否则下一次进来还在“禁止父级拦截”的状态，翻页会突然失灵。

`scale > 1.01f` 里的容差是必要的：动画收尾时 `getScaleX()` 常常停在 1.0001 或 0.9998，用 `== 1f` 判断会漏。

## 六、双击：点哪儿，放大哪儿

直接改 `scaleX/scaleY` 的话，放大是围绕 View 中心做的，双击右上角一个小字，那个字会跑到屏幕外面去。要让点中的地方留在原地，得配一个平移。

设点击位置相对 View 中心在横向的偏移是 `px`、纵向是 `py`，放大倍率是 `k`。缩放以中心为原点，那么 `px` 缩放后会落到 `px * k`；要它不动，就得往回推：

```text
tx = px * (1 - k)
ty = py * (1 - k)
```

```java
private void zoomTo(float target, float px, float py) {
    float cx = px - iv.getWidth() / 2f;
    float cy = py - iv.getHeight() / 2f;
    tx = cx * (1 - target);
    ty = cy * (1 - target);
    scale = target;
    iv.animate().scaleX(target).scaleY(target).translationX(tx).translationY(ty)
      .setDuration(180).start();
    clampT();
}
```

双指捏合的锚点是两指中点，同样的公式，只是倍率每一帧都在变，所以要用“上一帧倍率 → 本帧倍率”的比值去累乘平移，而不是每次从 1 重算：

```java
float k = target / scale;
tx = (tx - cx) * k + cx;
ty = (ty - cy) * k + cy;
```

## 七、边界：别拖出一半黑底

`ImageView` 用的是 `FIT_CENTER`，图片实际占的宽高不等于 View 的宽高——竖图两侧有黑边，横图上下有黑边。放大之后可平移的距离，取决于**图片**的尺寸，不是 View 的尺寸：

```java
float k = Math.min(vw / dw, vh / dh);      // FIT_CENTER 的缩放系数
float fitW = dw * k, fitH = dh * k;        // 图片在屏幕上的实际占位

float maxX = Math.max(0f, (fitW * scale - vw) / 2f);
float maxY = Math.max(0f, (fitH * scale - vh) / 2f);
tx = Math.max(-maxX, Math.min(maxX, tx));
ty = Math.max(-maxY, Math.min(maxY, ty));
```

`Math.max(0f, ...)` 这一层不能省：竖图在 1.2 倍时宽度可能还小于屏幕宽，此时 `fitW * scale - vw` 是负数，如果不夹到 0，图片会被允许往两边晃动，看起来像在抖。

## 八、还有两个小决定

单击关闭用 `onSingleTapConfirmed` 而不是 `onSingleTapUp`。后者在双击的第一下就会触发，于是“双击放大”会先退出看图页。前者要等系统的双击判定超时，大约 300 毫秒，这 300 毫秒的迟滞换来了两个手势不打架。

每页的转圈（`ProgressBar`）盖在 ImageView 上面，加载完才隐藏。没有做占位图，也没有做渐显——黑底上看图，转圈消失、图片出现，这个切换本身已经足够清楚。

## 这套东西的代价

不用 ViewPager2 换来的是：整个看图页 340 行，没有 Adapter 之外的状态机，没有 Fragment，和翻页有关的一切都在一个方法里能读完。

代价也真实存在：`PagerSnapHelper` 只做吸附，不做预加载，滑到下一页才开始下载，网慢的时候会先看到黑底加转圈；双击缩放的动画是属性动画，比真正的手势跟手少了一点“惯性”。

如果哪天要看的是几百张图的相册，这套手写的东西就该换成专门的库了。但每次点开一张配图——它够用。
