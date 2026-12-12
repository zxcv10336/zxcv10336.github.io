---
permalink: blog/meeff-zh/
title: MEEFF-ZH：951 条文案、一颗粉色译钮和一层透明的界面兜底
date: 2026-12-12 10:20:00
categories:
  - 项目
tags:
  - LSPosed
  - 汉化
  - Android
description: 不改目标 APK 的资源与代码，运行时把韩语社交应用翻成中文：资源表先上，大模型兜底，粉按钮负责那些资源表管不到的地方。
---

给韩国社交应用 MEEFF（`com.noyesrun.meeff.kr`）做的全局中文化 LSPosed 模块。原则很简单：不改目标 APK 的任何资源与代码，只在运行时替换文字，所以 App 升级后一般不用重做模块。

## 两层翻译

**资源层替换**：hook `Resources#getString(int)`、`getString(int, Object[])`、`getText(int)`、`getStringArray(int)`、`getTextArray(int)`，按「英文原文 → 中文」查内置词典（951 条）。界面文案、按钮、提示、设置项都在这一层变成中文，不联网、无延迟。

**界面层兜底**：资源表里没有的东西——服务端下发的弹窗、公告、用户昵称与资料、聊天消息里的英文韩文——交给大模型。在 Activity 内容层和 Dialog 窗口层各叠一层透明覆盖层，按 TextView 坐标摆一个直径 20dp 的粉色圆形按钮：短按原地替换成中文，按钮变「原」，再点切回英文；长按则隐藏这个按钮，并记住此处不要按钮。位置每 250 毫秒跟随一次布局，列表滚动不会错位。

## 操作记忆

每个控件按「页面类名 + 控件 id」认身份，没有 id 的（比如动态生成的聊天消息）用原文前 60 字认身份。三种状态写在 MEEFF 自己的存储里，重启后仍然有效：

- `H`：长按「译」后，下次不再出现按钮
- `R`：短按替换成功，进入页面自动替换
- `K`：替换后又点「原」切回英文，保持英文并显示按钮

上限 800 条，超出自动清空，设置页有「清除界面记忆」可以一键复位。

## 翻译引擎

不走任何公开翻译接口，全部走 OpenAI 兼容的 `/chat/completions`，Key 填自己的。内置了豆包（火山方舟）、DeepSeek、Kimi、通义千问、智谱 GLM、OpenAI 的预设，也可以填自定义网关。

提示词要求只输出译文、保留 emoji 与换行占位符、人名品牌保留原文，`temperature=0.2`，同一句只请求一次（LruCache 400 条）。

## 配置怎么送进目标进程

Android 9 之后模块私有目录别的应用读不到，单靠 XSharedPreferences 会失败，所以做了三个通道依次尝试：

1. LSPosed 的新 XSharedPreferences（模块声明了 `xposedsharedprefs`）
2. 目标应用自己 `shared_prefs` 里的同名配置
3. 模块内的 ContentProvider（只对 MEEFF 的 uid 开放）

保存设置时还会广播一次配置，正在运行的 MEEFF 收到即生效，不用重开。

## 编译

需要 JDK 11、Android SDK（含 aapt2 / d8 / zipalign / apksigner、platforms/android-34）和 Xposed 的 `api-82.jar`。构建脚本先用 `merge.py` 把 `data/dict_src.json` 生成 `Dict.java`（分片常量，避免单字符串撑爆 64KB 常量池），再走 aapt2 → javac → d8 → 打包 → zipalign → apksigner。

源码在 [zxcv10336/MEEFF-ZH](https://github.com/zxcv10336/MEEFF-ZH)。
