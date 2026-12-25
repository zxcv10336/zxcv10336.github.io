---
permalink: blog/notice-ledger/
title: 通知不该看过就消失：待办与账本，两套记账法
date: 2026-12-24 21:40:00
categories:
  - 技术
tags:
  - Android
  - 通知
  - 设计
  - 客户端
description: 朋友在微信上问我「你打我电话怎么没显示，点进 App 才发现」。问题不是推送没发，是把「待办」和「账本」当成了同一个列表。这一版把通知拆成两份视图、一份数据，另附一份可下载的实现和十问核对表。
---

前几天朋友在微信上甩来一句：你打我电话为什么没显示，点进 App 才发现。

我回：通知没做好。

这话说完自己有点挂不住——那通电话的记录确实在私信列表里，红色的 1 也在。推送发出去了，角标也加了，问题只在于：它只在某一个地方出现过一次，而那个地方我没打开。

![木桌上摊开的账本，边缘贴着几张便利贴](/images/jishu/ledger.jpg)

*账本记发生过什么，便签记还没干什么。混在一起，两件事都做不好。*

## 待办和账本，是两件事

红点、角标、顶部胶囊，回答的是「我还有什么事没看」。

通知中心回答的是「谁在什么时候做过什么」。

| | 待办 | 账本 |
| --- | --- | --- |
| 关心什么 | 还有几件事没处理 | 上周谁点了赞 |
| 点开一条 | 从待办里消失 | 变淡，留在原地 |
| 生命周期 | 见过即结束 | 长期可查 |
| 做错的代价 | 漏看，用户骂你 | 查不到，用户不敢信你 |

我把这两个做成了一个列表，取了个折中：点开就删。

于是两种坏结局随机出现。想让它像待办，结果通知中心里昨天那条评论被清掉了，想回头找那句「第二段那个比喻很准」，翻不到。想让它像账本，结果首页角标永远挂着数字，因为摘不掉。

## 我之前错在哪

不是一处，是三处叠在一起，任何一处单独存在都不会出问题。

第一处，快照写的是全量。后台每 20 秒拉一次通知，把结果整包写进本地快照，已读的也在里面。界面冷启动先铺这份快照，再去请求网络。于是昨晚点掉的评论，今早开机又浮上来了。

第二处，两份列表各改各的。首页胶囊自己维护一栈，通知页自己维护一列表。在通知页点开一条，只动了通知页那份 `data.remove()`，胶囊那一栈没人管，角标数字照旧。

第三处，也是最蠢的一处：标已读的失败回调是空的。

```java
api.markRead(id, new Callback() {
    public void ok() { }
    public void fail(String e) { }   // 什么都没做
});
```

网络抖一下，服务端就没收到「这条我读过了」。上一处修好、这一处漏着，通知就会稳定地复活。

## 一份数据，两个投影

改法不是再写一套同步，是把存储收成一份，视图从它投影出来。

```java
private final Map<String, Notice> book = new LinkedHashMap<>();  // 唯一的事实
private final Map<String, Long> tomb = new HashMap<>();          // 摘除的墓碑

public synchronized boolean offer(Notice n) {          // 唯一的写入口
    if (tomb.containsKey(n.id)) return false;
    Notice old = book.get(n.id);
    if (old != null) { old.read |= n.read; old.gone |= n.gone; return false; }
    book.put(n.id, n);
    trim();
    return true;
}

public synchronized boolean open(String id) {          // 点开：只标已读
    Notice n = book.get(id);
    if (n == null || n.read) return false;
    n.read = true;
    return true;
}

public synchronized List<Notice> todo() {              // 待办：未读、未消失
    ...
}

public synchronized List<Notice> ledger(int limit) {   // 账本：除消失的以外全部
    ...
}
```

`todo()` 里没有 `book.remove()`，`ledger()` 里也没有。删只发生在一种情况下：目标真的不存在了（评论被删、文章下线），服务端给 `gone`。

推送、轮询、本地自造的通知，全部走 `offer()`。任何「顺手改一下某个列表」的代码都在绕开去重和墓碑，迟早出事。

## 最容易被漏掉的一条：墓碑

用户从胶囊点开一条通知，界面一秒就消失了。但那个「标已读」的请求可能失败，可能还在路上。

下一轮同步，服务端仍然说这条 `read=false`——因为它是从数据库里读的，而数据库不知道你点过。通知复活。用户不会觉得是网络问题，只会觉得这软件上次根本没修。

所以本地处理掉的 id 要记一笔：

```java
public synchronized void dismiss(String id, long now) {
    Notice n = book.get(id);
    if (n != null) n.read = true;
    tomb.put(id, now);
}
```

同步时，墓碑命中的条目一律按已读处理，不管服务端怎么说。等服务端真的确认了 `read=true`，墓碑自己清掉；服务端整条不再返回，说明记录过期或被删，连本地一起收。

墓碑不是缓存，是承诺：这一条我处理过了，别再来烦我。

## 合并只做四件事

`syncFromServer()` 我压到了四条规则，多一条都想不出该加什么：

1. 服务端有、本地没有 → 加进来；墓碑命中的直接记已读。
2. 两边都有 → `read` 取或，`gone` 取或。
3. 墓碑命中、服务端仍说未读 → 压成已读，墓碑留着。
4. 墓碑命中、服务端确认已读或不返回 → 清墓碑。

第二条第 1 句是全文最关键的一行代码：

```java
local.read = local.read || r.read || buried;
```

服务端那条记录的 `read=false`，可能只是它还没收到你的上报，不代表用户没读过。如果写成赋值，用户点过的通知会在下一次同步里重新变红，而且越活跃的用户越容易撞上。

服务端**没有**返回、本地也没有墓碑的条目，一条都不删。网络截断造成的「这次少给了几条」，不该翻译成「用户的通知被删了」。

## 已读不等于删除，是压淡

视觉上得让人一眼分清新旧，又不能让人以为它没了。

- 标题和摘要降到 0.58 的透明度，头像 0.75；
- 未读的那条小红点还在，读过的不再画；
- 顶栏按钮从「3」改成「共 26 条 · 3 条未读」。

第三行是我改完才发现必要的：只显示未读数时，用户不知道下面到底有多少条，会以为列表只装了这几条。

「全部标为已读」也只动读态：

```java
for (Notice n : book.values()) {
    if (!n.read && !n.gone) { n.read = true; c++; }
}
```

一行 `book.clear()` 就能写完的功能，不能这么写。

## 容量

默认 300 条，超了只裁最旧的**已读**。未读一条都不裁——裁掉未读，等于偷偷丢待办。

## 没做完的

通知历史现在只有服务端一次给的最近 120 条，再往前要翻需要分页参数，没做。按类型筛选（只看评论、只看审核）也没做，虽然数据结构上只是一个 `filter`。

写出来是因为这两件事用户迟早会碰到，藏着不如摆在明处。

## 下载

把实现抽成了一个不依赖 Android 的单文件，附一个跑一遍典型一天的演示，13 条断言：

- [通知中心小工具包 notice-center-kit.zip](/downloads/notice-center-kit.zip)（6.7 KB，纯 JDK）
- [客户端 1.96.20](https://github.com/zxcv10336/blog-manager-android/releases/latest/download/BlogManager-latest.apk)（这一版的通知页就在里面）

```bash
unzip notice-center-kit.zip && cd notice-center-kit
javac -encoding UTF-8 -d out NoticeStore.java NoticeStoreDemo.java
java -cp out NoticeStoreDemo
```

输出是一步步的状态：

```
— 三条进来｜待办 3 条，账本 3 条
— 点开评论｜待办 2 条，账本 3 条
— 胶囊摘掉点赞｜待办 1 条，账本 3 条
— 服务端回包（点赞上报失败）｜待办 1 条，账本 3 条
— 服务端确认点赞已读｜待办 1 条，账本 3 条
— 评论被删除｜待办 1 条，账本 2 条
— 全部标已读｜待办 0 条，账本 2 条
```

第四行是重点：上报失败的那条没有复活。第二行是另一半：点开之后待办少一条，账本一条不少。

包里还有一张十问核对表，全是这类系统的老坑，接自己项目之前过一遍能省些来回。

现在点开一条通知，它变淡，但还在那儿。三天后想找那句评论，翻得到。
