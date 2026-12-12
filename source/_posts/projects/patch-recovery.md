---
permalink: blog/patch-recovery/
title: Patch-Recovery：用 Actions 给三星 recovery 开个 fastbootd
date: 2026-12-12 10:00:00
categories:
  - 项目
tags:
  - Android
  - 三星
  - CI
description: 一个跑在 GitHub Actions 上的小服务：上传原厂 recovery.img，拿回一个能进 fastbootd 的补丁包。
---

这是个偏工具的小仓库，做的事情一句话说完：给三星机器的 recovery 镜像打补丁，让它能进 fastbootd。思路来自 phhusson 的脚本，我只是把它搬到了 CI 上。

## 怎么用

1. fork 这个仓库
2. 把 `recovery.img.lz4` 解出 `recovery.img`，上传到 transfer.sh 之类的文件托管，拿到直链（GDrive 链接有时会报错，先避开）
3. 进 Actions 页，选 RECOVERY，Run workflow，把链接填进 RECOVERY URL
4. 等流水线跑完，下载 Patched-Recovery.zip，里面是打好补丁的镜像，已经重新打包成 `.tar`，可以直接用 Odin 刷
5. 需要的话再刷 `vbmeta_disabled_r`

整个过程不用本地装环境，也不用自己编译内核，适合偶尔折腾一次、不想在电脑上留一堆工具链的人。

## 边界

只处理三星的动态分区机型，镜像版本对不上会失败；补丁只负责打开 fastbootd 入口，不解决解锁、不碰 vbmeta 校验本身。刷机有风险，按自己的机型确认清楚再动手。

源码在 [zxcv10336/Patch-Recovery](https://github.com/zxcv10336/Patch-Recovery)。
