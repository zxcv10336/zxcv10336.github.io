---
permalink: blog/webnovel-forge/
title: Webnovel Forge：把长篇网文的规矩写成可执行的流水线
date: 2026-12-12 10:40:00
categories:
  - 项目
tags:
  - 写作系统
  - Prompt
  - 开源
description: 27 张写作方法卡、18 条硬规则、去 AI 味规则库，加上状态机与机器闸门——治的不是文笔，是长篇写到后面收不住。
---

一套面向 LLM Agent 的中文同人 / 网文创作工作流。它不属于某个 App，而是一堆能被 Agent 直接读的规则、卡片和脚本。

仓库里两个目录：`skills/webnovel-forge` 是主技能，`skills/novel-writing-redlines` 是交付前的逐项审核红线，两者需要保持同级，主技能会引用红线技能。

## 里面有什么

- `SKILL.md`：入口，18 条硬规则，正文 / 方案 / 拆书 / 诊断四条工作流
- `references/methods/`：27 张写作方法卡，按症状和章型检索
- `references/anti-ai/`：S01–S41 去 AI 味规则、模式库和更新日志
- `references/governance/`：三省六部状态机、门下封驳、机器闸门规则
- `scripts/`：字数统计、闸门检查、状态机、方法卡检索、状态同步
- `references/deconstruction/`：长篇网文拆书 pipeline
- `references/story-state/`：章节、角色、情节、伏笔、诗库的空状态模板
- `references/world-template.md`：世界设定模板

为了避免把个人作品设定一起公开，仓库不预置任何具体 IP 的世界文件，只给模板，自己复制一份新建世界并登记。

## 设计上的几条取舍

**创作逻辑和世界设定分离。** 规则、流程、验收是通用的，具体 IP 放在独立世界文件里，换一个 IP 等于换一个文件。

**先审章纲再落笔。** 状态机是 `Draft → Planned → Reviewed → Writing → Audited → Done → Synced`，跳步会被拒绝。

**机器闸门优先。** 字数、禁用句式、章节编号自指、段落节奏这些，先由 `gate_check.py` 跑一遍，FAIL 清零才允许交付，不靠人眼看。

**去 AI 味不是删形容词。** 规则库针对的是具体症状：句长波动、标点密度、情绪直给、对偶成瘾、数词自洽。

**方法卡可以验收。** 每章落笔前选一到三张卡，章纲里写清落在哪一段，事后按卡上的验收项逐条对。

**故事状态可追踪。** 章节、角色、情节、伏笔、诗库、衍生世界观分库维护，避免长篇写到后面人设崩、伏笔丢。

## 跑起来

脚本只依赖 Python 标准库，建议 3.10 以上：

```bash
python3 skills/webnovel-forge/scripts/count_words.py path/to/chapter.md --min 1300
python3 skills/webnovel-forge/scripts/gate_check.py path/to/chapter.md
python3 skills/webnovel-forge/scripts/edict_flow.py --help
python3 skills/webnovel-forge/scripts/method_pick.py --help
```

代码与原创文档是 MIT 许可。源码在 [zxcv10336/webnovel-forge](https://github.com/zxcv10336/webnovel-forge)。
