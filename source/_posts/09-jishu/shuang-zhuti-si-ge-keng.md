---
permalink: blog/shuang-zhuti-si-ge-keng/
title: 给 Hexo 站点加第二套主题：四个坑，一个不是设计问题
date: 2026-12-25 14:10:00
categories:
  - 技术
tags:
  - Hexo
  - 主题
  - CSS
  - scroll-snap
  - 前端
description: 同一套 Hexo 并存两套主题，四天里踩了四个坑：postcss 渲染器把新主题的 CSS 接走、source 下的 html 被当成文章页套壳、scroll-snap 容器的 window.scrollY 永远是 0、iframe 嵌后台在手机上三层滚动。四个坑没一个是设计问题。
---

这套主题上线那天，构建报错三次，样式丢了两回。最后复盘，四个坑没一个出在设计上，全出在"我以为它会那样"。

记录一下，省得下次再踩。

![两张质感不同的纸并排压在木工台上，中间一把黄铜卡尺](/images/jishu/shuang-zhuti.jpg)

*两套主题并存的真实成本，不在设计，在边界。*

## 坑一：postcss 渲染器把新主题的 CSS 接走了

站点的 package.json 里装着 hexo-renderer-postcss。它注册了 `.css` 的渲染职责，所有 CSS 文件都要过它。

问题在根目录的 postcss.config.js：

```js
plugins: {
  'postcss-import': { root: './themes/dreamlandbook/source/css/' },
  tailwindcss: {},
  autoprefixer: {}
}
```

`root` 被钉死在老主题的 css 目录。新主题里任何 `@import` 都按这个根去找。

后果比想象中糟：**找不到不报错**。文件缺了，构建照样过，样式就静默少一截。你以为写错了选择器，实际是文件根本没进来。

解法是让新主题把 `.css` 从 postcss 手里拿回来，自己注册一个原样输出的渲染器：

```js
// themes/desk/scripts/renderer.js
hexo.extend.renderer.register('css', 'css', function (data) {
  return data.text
})
```

一行。代价是这套主题不能用 tailwind，也不能用 `@import`。

这个代价我接受了：一套手写的 CSS，本来不需要那套工具链。真需要的时候，再单独给这个主题配一份 postcss.config，而不是动根目录那份——根目录那份一改，老主题就跟着变。

**教训**：渲染器是全局的，主题是局部的。全局的配置一旦钉了路径，所有局部都得绕。

## 坑二：source 下的 html 会被当成文章页

Hexo 会把 `source/` 下所有 html 当成一个 page 渲染，套上主题的 layout。

于是我把后台放在 `source/admin-console/index.html`，出来的页面变成：站点导航 + 我的后台 + 站点页脚。双导航、双底栏、移动端还多一层滚动。

修法是在文件最前面加 front-matter：

```
---
layout: false
---
```

两个细节：这段必须在文件第一行，前面不能有空行、不能有注释；`layout: false` 在 Hexo 里是"不套布局"，不是"用名为 false 的布局"。

**教训**：`source/` 是内容区，不是静态资源区。想放纯静态页面，要么加 front-matter 声明，要么放到 `source/` 之外由构建脚本搬进去。

## 坑三：scroll-snap 里，window.scrollY 永远是 0

首屏做成整屏翻页，用的是 CSS：

```css
.snap { height: 100dvh; overflow-y: scroll; scroll-snap-type: y mandatory; }
.snap > section { height: 100dvh; scroll-snap-align: start; }
```

滚动发生在 `.snap` 这个内部容器里，`window` 根本没动。

于是顶栏那句吸顶判断失效：

```js
window.addEventListener('scroll', function () {
  top.classList.toggle('is-stuck', window.scrollY > 24);  // 永远 false
});
```

表现是：首屏深色照片上，顶栏文字跟背景混在一起看不清；翻到第二屏突然又正常了。

修法是问容器，不问 window：

```js
snapBox.addEventListener('scroll', function () {
  top.classList.toggle('dk-onhero', snapBox.scrollTop < window.innerHeight * 1.5);
}, { passive: true });
```

阈值用 1.5 屏而不是 24px，是因为首屏是整屏的：只要还在第一屏，顶栏就在照片上，得用浅色；进了第二屏，底色是纸，换深色。

**教训**：有 scroll-snap、有 `overflow: auto` 的地方，"页面滚到哪了"这个问题必须问那个容器。window 只会告诉你 0。

## 坑四：iframe 嵌后台，手机上三层滚动

后台想独立更新，不想每次改一行动都要重新构建整站，所以用 iframe 嵌进站点。桌面上一切正常，手机上出三件事：

1. **高度算不对**。iframe 写 `height: 100vh`，移动浏览器里 `vh` 包含地址栏，实际可视区更矮，底部按钮被切掉。换 `100dvh`。
2. **滚不动**。外层和内层都能滚，手指在 iframe 区域滑动，滚的是内层，外层不动。用户以为卡死。
3. **顶栏压字**。内层顶栏 `position: fixed`，定位基准是 iframe 的视口，压住内容第一行。改 `sticky`。

修法组合是：外层 `overflow: hidden` + iframe 用 `100dvh` + 内层自己管滚动 + 内层顶栏改 sticky。

但更该说的是第四条：**这次就不该用 iframe**。它省下的是构建时间，付出的是三层滚动、两层样式隔离、两套响应式断点。如果后台不常改，直接做成 Hexo 的一个 page，成本低得多。

## 两套主题共存的三个前提

踩完这四个坑，能总结的只有三条：

1. **theme 目录并列，各自带 layout / source / _config.yml**。主题配置只写在自己的 `_config.yml` 里，不碰站点级配置。站点级只留一行 `theme: xxx`。
2. **不共用样式和脚本**。共用的只有图片和字体——这两样是资源，不是样式。
3. **接受"两份"的代价**。两套导航、两份 404、两份分页模板、两套移动端断点。改一处文案要改两遍，忘一遍就是线上不一致。

第三条是最容易被低估的。多一套主题不是多一个皮肤，是多一个要维护的东西。

切换靠一行配置：

```yaml
theme: dreamlandbook   # 或 desk
```

想给访客一个自己能切的口子，就在 `/theme/` 放个页面写 cookie，构建时读不到 cookie——所以真正的切换只能在构建侧做。这个限制得提前想清楚，不然会写出一个"点了没反应"的按钮。

最后一条经验：改主题期间，别开 `hexo server`。它会按启动时那份配置持续重建 `public`，你在另一个终端跑 `hexo generate` 的结果会被它覆盖。查半天"改了没生效"，其实是两个进程在抢同一个目录。

正确做法是 `hexo clean && hexo generate`，然后用静态服务器指到 `public`。
