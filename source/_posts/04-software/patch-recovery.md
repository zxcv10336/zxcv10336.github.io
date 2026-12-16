---
permalink: blog/patch-recovery/
title: Patch-Recovery：用 Actions 给三星 recovery 开个 fastbootd
date: 2026-12-12 10:00:00
categories:
  - 软件
tags:
  - Android
  - 三星
  - CI
description: 一个跑在 GitHub Actions 上的小服务：上传原厂 recovery.img，拿回一个能进 fastbootd 的补丁包，不用在本地装工具链。
---

![从本地镜像到云端打包产物](/images/projects/patch-recovery.jpg)

这是个偏工具的小仓库，做的事情一句话说完：给三星机器的 recovery 镜像打补丁，让它能进 fastbootd。

思路不是我的，来自 phhusson 的脚本。我做的是把它从「本地跑一堆命令」搬到 GitHub Actions 上——因为大部分人一年只折腾一两次刷机，为这个在电脑上留一套工具链不值。

## 流程

1. fork 仓库
2. 把 `recovery.img.lz4` 解开，得到 `recovery.img`，上传到 transfer.sh 之类的文件托管，复制直链（GDrive 的链接有时会报错，先避开）
3. 进 Actions 页面，选 RECOVERY，Run workflow，把链接填进 RECOVERY URL
4. 等流水线跑完，下载 `Patched-Recovery.zip`
5. 解压得到打好补丁的镜像，仓库已经顺手重新打包成 `.tar`，可以直接用 Odin 刷
6. 视机型需要，再刷 `vbmeta_disabled_r`

整个过程在浏览器里完成，本地不用装 Python、不用配环境、不用编译。

## 边界

只处理三星的动态分区机型，镜像版本对不上会失败；补丁只负责打开 fastbootd 的入口，不解决解锁，也不碰 vbmeta 校验本身。

刷机有风险，这一步没有后悔药，按自己的机型确认清楚再动手。仓库里也没放任何预打包产物，所有东西都是当场从你上传的镜像生成的。

![仓库说明卡片](/images/projects/og-patch-recovery.jpg)

源码在 [zxcv10336/Patch-Recovery](https://github.com/zxcv10336/Patch-Recovery)，思路与原始脚本的版权归 phhusson。
