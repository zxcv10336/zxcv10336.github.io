---
permalink: blog/patch-recovery/
title: Patch-Recovery：在云上把 recovery.img 重新拼一遍
date: 2026-12-16 18:20:00
categories:
  - 软件
tags:
  - Android
  - 三星
  - CI
description: 一个跑在 CI 上的小服务，给动态分区的三星设备打补丁，产出一份能被 Odin 刷进去的 recovery。它不是我写的原创，是我一直用的那份 upstream。
---

三星从 S10 那一代开始把分区做成了动态的，recovery 和 boot 共用一个 super 分区，官方镜像里塞满了校验。自己编一个 recovery 刷进去，十次里有九次卡在开机第一屏。

Patch-Recovery 干的事很具体：拿官方固件里的 `recovery.img`，解开、打补丁（去掉校验、放开 magisk 修补入口）、重新打包、签名，给你一个能刷的成品。

## 它在我这儿的位置

这是 fork，不是我原创。上游一直在维护，我只是把它挂在自己的 CI 上，改了两处：一是加了对几个老机型的参数表，二是把产物命名改成我认得的样子——型号加日期，刷错包这种事，一次就够了。

```bash
# 大致流程
unpack recovery.img            # 拆出 kernel 与 ramdisk
patch ramdisk/default.prop     # 关掉强制校验
repack --avb --sign            # 重新打包并签名
output: recovery-<model>-<date>.tar
```

## 为什么值得提一句

因为它代表了一类东西：**一次性的、没人会写文档的、但真出事时唯一能救命的小工具**。手机变砖的那个晚上，你不会想读源码，你只想找到一个昨天还能用的包。

仓库：[zxcv10336/Patch-Recovery](https://github.com/zxcv10336/Patch-Recovery)（fork）
