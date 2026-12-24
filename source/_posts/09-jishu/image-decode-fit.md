---
permalink: blog/image-decode-fit/
title: 图片不是越清越好：按控件宽度解码，单张从 6.2 MB 降到 0.74 MB
date: 2026-12-24 20:10:00
categories:
  - 技术
tags:
  - Android
  - 内存
  - 图片
  - BitmapFactory
description: 说说列表滑两屏就掉帧，切出去回来一片白，一台 3 GB 的老机器直接被杀。问题不在网络，在解码：一张 1080×1440 的图按原尺寸解进内存要 6.22 MB。三处改动——目标尺寸跟控件走、采样取到「不小于七成」、照片用 RGB_565，同一张图落到 0.74 MB。
---

先把账算清楚，再谈优化。

一张手机拍的照片，1080×1440。`Bitmap.Config.ARGB_8888` 每像素四字节，原样解进内存：

\[
1080 \times 1440 \times 4 = 6{,}220{,}800 \text{ 字节}
\]

6.22 MB。这只是**一张**。

说说的列表一屏能放六条，每条一张配图。滑过三屏，二十张图在缓存里排队，就是 124 MB。App 的堆内存在低端机上常常只有 128 MB 或 192 MB，`logcat` 里那条 `Failed to allocate a 6220800 byte allocation` 就是这么来的。

![桌面上的照片与缩略图对照](/images/jishu/decode-fit.jpg)

*同一张照片，左边是原尺寸，右边是按格子宽度采样后的样子。缩略图放到原大才看得出来差别。*

## 目标尺寸跟控件走，不跟屏幕走

第一版我用屏幕宽度当目标，错在两点。

列表里的配图并不占满屏宽，左右各有 16dp 边距；正文页的图才是满宽。用屏宽当目标，等于每张都多解了一截。

更麻烦的是横屏、分屏和平板。屏幕宽 1280，那个格子可能只有 420。按 1280 去解，白扔三倍内存。

所以目标宽度取控件自己的宽度，量不到再退两级：

```java
private static int targetPx(ImageView v) {
    int w = v.getWidth();
    if (w <= 0) {
        android.view.ViewGroup.LayoutParams lp = v.getLayoutParams();
        if (lp != null && lp.width > 0) w = lp.width;
    }
    if (w <= 0) {
        // 布局还没走完，按屏宽六成估一个
        w = (int) (v.getResources().getDisplayMetrics().widthPixels * 0.62f);
    }
    return Math.max(180, w);
}
```

`getWidth()` 在 `onCreate` 阶段一定是 0，这时候拿屏宽六成估，误差可以接受；等布局完成后的复用请求，拿到的就是真实宽度。

## 采样取到「不小于七成」为止

`inSampleSize` 不是任意数，实际是按 2 的幂算的。所以只能在 1、2、4、8 里挑。

挑的原则不是「越小越省」，而是「缩到刚好够铺满，再小就糊」。

```java
private static Bitmap decodeFit(byte[] data, int wantPx) {
    BitmapFactory.Options bound = new BitmapFactory.Options();
    bound.inJustDecodeBounds = true;
    BitmapFactory.decodeByteArray(data, 0, data.length, bound);

    int sample = 1;
    if (bound.outWidth > 0) {
        while (bound.outWidth / (sample * 2) >= wantPx * 0.7 && sample < 8) sample *= 2;
    }

    BitmapFactory.Options opts = new BitmapFactory.Options();
    opts.inSampleSize = sample;
    opts.inPreferredConfig = Bitmap.Config.RGB_565;
    try {
        return BitmapFactory.decodeByteArray(data, 0, data.length, opts);
    } catch (Throwable t) {
        return null;
    }
}
```

七成这条线是试出来的。低于七成，图铺回原尺寸时边缘明显发软，文字尤其糊；高于七成，多出来的像素在手机上看不出，只是白占内存。

1080 宽的图，进 680 的格子：`1080 / 2 = 540`，540 仍然大于 680×0.7 = 476，所以取 2 就够，不用取 4。

## RGB_565 的代价

`ARGB_8888` 每像素 4 字节，`RGB_565` 是 2 字节。照片类配图用 565 看不出问题，肉眼能分辨的场合是渐变和大面积纯色——会出现轻微色带。

说说配图全是手机照片，没有渐变背景，这笔账划得来。头像那种小图我仍然用 8888，它本来就没多少像素，省下来没意义。

## 算完的结果

同一张 1080×1440 的图，进 680 宽的格子：

| 做法 | 像素 | 单张内存 |
| --- | --- | --- |
| 原样解 | 1080×1440 | 6.22 MB |
| 采样 2，ARGB_8888 | 540×720 | 1.56 MB |
| 采样 2，RGB_565 | 540×720 | 0.78 MB |

一屏六张，从 37 MB 降到 4.7 MB。

## 顺手修的一个坑：tag 写的顺序

改完采样，列表还是偶尔窜图——A 卡的位置上闪一下 B 的图。

问题在复用。`ImageView` 在滚动时被回收重绑，如果新图的请求还没回来，控件上留着的是上一行的旧图。我原来写了「换图先清空」：

```java
view.setTag(url);
if (!url.equals(view.getTag())) view.setImageDrawable(null);   // 恒为 false
```

`setTag` 写在判断之前，判断时 tag 里已经是新地址了，条件永远不成立，旧图从来没被清掉。

改成先判后写，回包时再验一次 tag：

```java
if (!url.equals(view.getTag())) view.setImageDrawable(null);
view.setTag(url);
// ...回包
if (url.equals(v.getTag())) v.setImageBitmap(r);
```

这句校验还挡住了另一件事：同一条请求在滚动中可能对应好几个控件，控件换了绑定的图，回包就不该再往上贴。

## 附带的一个工具

按目标宽度采样这件事，代码不到五十行，但每个 App 都会踩「什么时候量宽度」「七成还是八成」「565 还是 8888」这几个点。我把它抽成一个独立的类，附上三档机型的实测数据，可以直接拿去改：

- 下载：[图片采样解码工具包](/downloads/image-decode-kit.zip)（`FitImage.java` + 实测数据 + 说明）

下一篇写同一个包里的另一个坑：列表卡顿往往不是图片，是四个页面在启动时一起挂上去了。
