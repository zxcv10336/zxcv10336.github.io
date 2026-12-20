---
permalink: blog/site-lightbox/
title: 全站一个灯箱：把「点开图片」从文章里搬出来
date: 2026-12-20 23:35:00
categories:
  - 技术
tags:
  - JavaScript
  - 前端
  - 交互
description: 原来的图片灯箱写在文章阅读脚本里，只认文章正文的 img，说说页的图点了没反应。现在把它提成全站单例，用事件委托接管正文、说说和转发里的所有配图，多图能翻页，手机能横滑。
---

灯箱是最容易写歪的小组件：看着只有"点一下变黑、再点一下关掉"，真放到站点上，问题全在边界——哪些图该管、一组图怎么算、动态插入的节点怎么办、外层包着 `<a>` 时点击归谁。

![桌上摊开的笔记与键盘](/images/jishu/desk.jpg)

*这个灯箱不引库，一百多行，全站共用一份。*

## 原来错在哪

旧代码写在阅读增强脚本里，而且位置很靠前：

```js
if (!article) return;   // 没有 .post-content 就直接退出
```

文章页有正文容器，灯箱能建出来；说说页没有正文容器，`return` 一执行，后面所有绑定都没了。于是说说里的图点下去没反应，转发卡片里的图更没反应。

第二个问题是作用域：旧代码只遍历 `article.querySelectorAll('img')`，说说列表是异步渲染出来的，就算灯箱建好了，那些后插入的 `img` 也从来没被绑过事件。

## 改成一份单例

三个动作：

1. **把灯箱从"文章脚本"提到"全站脚本"**：`setupLightbox()` 在 `DOMContentLoaded` 里只跑一次，用 `lbReady` 标记防重复，不依赖任何页面结构。
2. **把"点哪张"交给事件委托**：在 `document` 上监听 click，命中 `img` 再看它属于哪个容器，动态渲染的说说图也自然覆盖。
3. **把"一组图"定义清楚**：同一容器内的所有非头像图片算一组，点第几张就从第几张开始。

容器选择器写成一个：

```js
var scope = img.closest('.post-content, .sqc-mom-figs, .sqc-mom-fwd-figs, .sqc-fwd-figs');
if (!scope) return;
```

头像到处都是，必须排除，否则点头像会弹出一张头像大图：

```js
if (img.className && /(^|\s)sqc-(mom|fl|up)-av/.test(img.className)) return;
```

## 外层包着链接怎么办

文章里的图常被 `<a href="原图">` 包着（点了本该跳转）。灯箱接管后要挡住这个默认行为：

```js
open(all.map(function (el) { return el.currentSrc || el.src; }), at);
e.preventDefault();
```

`currentSrc` 优先于 `src`，有 `srcset` 时拿到的是浏览器实际选中的那张，保存下来才是屏幕上看到的分辨率。

## 翻页的三种输入

同一套状态机，三个入口：

- 左右按钮：`go(-1)` / `go(+1)`，循环取模，第一张往左是最后一张。
- 键盘：`ArrowLeft` / `ArrowRight`，`Escape` 关闭。
- 触摸：`touchstart` 记起点，`touchend` 算位移。横向超过 46px 且横向大于纵向，翻页；纵向超过 90px，关闭。

阈值 46 是试出来的：低于 40 时，想点关闭经常被误判成翻页；高于 60，手指要划很长才有反应。

```js
if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) close();
```

## 和客户端对齐

同一个需求，网页和 App 的处理思路是一样的：App 里是 `Photos.open(activity, list, index)`，网页里是 `SqLightbox.open(urls, index)`。两边的三条规则完全一致：

| 行为 | 网页 | 客户端 |
| --- | --- | --- |
| 同一组图左右翻 | 按钮 / 键盘 / 横滑 | 翻页吸附 + 横滑 |
| 放大 | 浏览器原生缩放 | 双击 / 双指捏合 |
| 保存原图 | 「保存图片」直链下载 | 写系统相册 `Pictures/升卿` |

保存都走原始字节，不重新编码——重新压一遍，画质就掉了，存下来也没意义。

## 小结

灯箱这种组件，功能本身不值钱，值钱的是"它到底管哪些图"和"一组图怎么算"。把这两件事定死，再谈手势和动画。
