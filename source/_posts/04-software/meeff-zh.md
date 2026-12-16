---
permalink: blog/meeff-zh/
title: MEEFF-ZH：951 条文案、一颗粉色译钮和一层透明的界面兜底
date: 2026-12-12 10:20:00
categories:
  - 软件
tags:
  - LSPosed
  - 汉化
  - Android
description: 一个不动目标 APK 的汉化模块：资源表先翻译，资源表管不到的地方，交给一层透明覆盖层和大模型。
---

![两层气泡，旁边一颗粉色小按钮](/images/projects/meeff-zh.jpg)

MEEFF 是一款韩国社交应用（`com.noyesrun.meeff.kr`）。我做这个模块的目标很明确：**不改它的资源和代码**。

不修改 APK 有两个好处：一是升级不用重做，二是不会破坏签名校验。代价是所有事情都得在运行时干。

## 资源层：951 条，先解决八成

Android 的界面文案绝大多数来自 `Resources`。所以第一步是 hook 这几个方法：`getString(int)`、`getString(int, Object[])`、`getText(int)`、`getStringArray(int)`、`getTextArray(int)`。

拦截到资源 id 之后，按「英文原文 → 中文」查一张内置词典，命中就返回中文。界面按钮、设置项、提示语都在这一层变成中文，不联网、没有延迟。

词典一共 951 条，是逐屏翻出来的。这一步没什么技巧，就是把 App 里所有能点到的界面走一遍，把文案抄下来，对照上下文确定译法——单独一个 "Match" 可能是「匹配」，也可能是「比赛」，只能看它出现在哪个页面。

## 界面层：给剩下的两成配个按钮

资源表覆盖不到的东西比想象中多：服务端下发的公告和弹窗、用户昵称和资料、聊天消息里的英文和韩文。这些字符串根本不在资源表里。

所以加了第二层：在 Activity 的内容层和 Dialog 的窗口层各叠一层透明覆盖层，扫描界面上的 TextView，在文字旁边摆一个直径 20dp 的粉色圆形按钮。

交互只有三个动作：

- **短按**：把这行文字原地替换成中文，按钮变成「原」，再点一下切回原文
- **长按**：这个按钮以后不再出现
- **替换后再点「原」**：保持英文，但按钮留着

覆盖层每 250 毫秒跟随一次布局，所以列表滚动时按钮不会错位。这个频率是权衡过的：再高会耗电，再低能看出漂移。

## 记住你按过什么

每个控件要认身份，否则每次进页面都得重新点。

有 id 的控件按「页面类名 + 控件 id」认；没有 id 的，比如聊天里动态生成的消息，用原文前 60 个字认。三种状态写在 MEEFF 自己的存储里，重启之后依然有效。

上限 800 条，超了自动清空，设置页有「清除界面记忆」可以一键复位。这个上限是必要的——不设的话，长期使用会攒出一个几万条的映射表，每次查都要遍历。

## 翻译走自己的 Key

没有接任何公开翻译接口，全部走 OpenAI 兼容的 `/chat/completions`，Key 自己填。内置了豆包（火山方舟）、DeepSeek、Kimi、通义千问、智谱 GLM、OpenAI 的预设，也可以填任意兼容网关。

提示词上做了几个约束：只输出译文、保留 emoji 和换行占位符、人名和品牌名保留原文、`temperature=0.2`。同一句话只请求一次，用 LruCache 存 400 条，避免滚动列表时反复打接口。

## 配置怎么送进目标进程

这是整个模块最容易踩坑的地方。Android 9 之后，一个应用读不到另一个应用的私有目录，所以单靠 XSharedPreferences 会失败——模块里明明存了 Key，MEEFF 进程读到的却是空。

最后做了三条通道，按顺序尝试：

1. LSPosed 的新 XSharedPreferences（模块清单里声明 `xposedsharedprefs`）
2. 目标应用自己 `shared_prefs` 里的同名配置
3. 模块内的 ContentProvider，只对 MEEFF 的 uid 开放

保存设置的时候还会广播一次，正在运行的 MEEFF 收到就生效，不用杀进程重开。

## 构建

需要 JDK 11、Android SDK（aapt2、d8、zipalign、apksigner、platforms/android-34）和 Xposed 的 `api-82.jar`。

有个细节值得说：951 条词典如果直接写成一个 Java 字符串常量，会超过 64KB 的常量池上限，编译直接失败。所以构建脚本先用 `merge.py` 把 JSON 拆成分片常量，生成 `Dict.java`，再走 aapt2 → javac → d8 → 打包 → zipalign → apksigner。

![仓库说明卡片](/images/projects/og-meeff-zh.jpg)

## 用法与边界

装模块、在 LSPosed 里启用并勾选 MEEFF、重启；然后打开「MEEFF 汉化」，选服务商、填 Key、点测试翻译看到中文即通。进 App 之后，资源层的文案已经是中文，其余的地方旁边会有粉色「译」。

要提醒一句：这类模块依赖目标应用的内部结构，MEEFF 如果大改界面（换 Fragment 结构、改渲染方式），覆盖层可能需要跟着调。资源层那部分通常不受影响。

源码在 [zxcv10336/MEEFF-ZH](https://github.com/zxcv10336/MEEFF-ZH)。
