---
permalink: blog/jishu-yuansheng-quansheng/
title: 原生 Android 加一个无服务器后端：这套博客管理器的取舍
date: 2026-12-18 10:30:00
categories:
  - 技术
tags:
  - Android
  - Java
  - Supabase
  - 架构
description: 五兆的包里没有 Compose、没有 Room、没有 Retrofit，也没有图片加载库。为什么这么选，代价是什么，一条一条讲清楚。
---

<img src="/images/jishu/desk.jpg" alt="开发桌面">

这个博客的客户端，从第一版到今天，包体一直在 5 MB 上下。它没有用 Compose、没有 Room、没有 Retrofit、没有 Coil，图片加载是自己写的两百行。

不是复古，是取舍。

## 一、不用 Compose

Compose 的好处是声明式、状态好管。代价是：运行时依赖大、首次渲染慢、低端机跑起来不稳。

我的用户有一半在用三四年前的机器。这些人打开 App 只做一件事：看文章、回评论。列表滚动掉帧比「代码优雅」重要得多，所以我留在 View 体系里：

- 一个 `MainActivity`，四个 `Fragment`，用 `show/hide` 切，不重建；
- 列表全是 `RecyclerView`，`setHasFixedSize(true)`，`setItemAnimator(null)`；
- 图片用 `ImageView` 加自己写的 LRU + 圆角缓存。

代价是：状态要靠人管，页面多了容易乱。我的办法是每个 Fragment 只暴露 `refresh()` 和 `onAccountChanged()` 两个方法，谁来改数据谁负责喊。

## 二、不用 Room

评论、账号、动态这些数据，真正需要离线可读的只有「最近一次的文章列表」。为这个引 Room，annotation processor 会让构建慢一倍。

所以我只做了一件事：把 feed 的 JSON 原样落到 `cacheDir`，启动时先读缓存立刻画出来，再后台请求新的。用户看到的是「秒开」，代价是可能出现一次数据闪变——用「先画旧的，再静默替换」处理掉，用户几乎察觉不到。

```java
List<Post> cached = readCache(ctx);
if (cached != null) cb.ok(cached, true);   // 先给旧的
new Thread(() -> {
    List<Post> fresh = fetch(base + "/atom.xml");
    if (fresh != null) cb.ok(fresh, false); // 再给新的
}).start();
```

## 三、不用 Retrofit

后端只有一个地址、一种调用方式：`POST {action: ...}`。Retrofit 的注解和动态代理，在这里是纯开销。

我用 OkHttp 直接发 JSON，封一个 `call(JSONObject)`，里面做三件事：多后端 failover、错误归一化、超时重试。

```java
for (Backends.B b : Backends.candidates(ctx)) {
    try { return post(b.url, body); }
    catch (Exception e) { last = e; }   // 这个后端挂了就换下一个
}
throw last;
```

这套 failover 是这套系统里最值钱的一百行：Supabase 挂了切 CloudBase，CloudBase 停服切自建 Worker，用户只需要在设置里点一下。

## 四、后端：一个函数，一张表

服务端没有用 ORM，没有用 migrations，只有一张表：

```sql
create table docs (
  coll  text,          -- comments / users / dms / submissions ...
  id    text,
  data  jsonb,
  created bigint
);
```

所有业务都是「按 coll 找、按 id 改」。一个 Edge Function 里用 `switch(action)` 分发：`list / add / del / me / profile / momentlist / dm...`，四十多个动作，两千行 TypeScript。

好处：

- 加一个业务，只加一个 action，不用改表结构；
- 数据迁移就是改 `coll` 名字；
- 备份是 `select * from docs`。

坏处也很明显：

- 没有外键，一致性靠代码；
- 查询只能在 jsonb 上做，复杂查询会慢；
- 单函数是单点，函数挂了全站挂。

以这个站的量级（每天几百次请求、几十个用户），这些坏处都不致命；但如果评论到十万条，我会先把 `comments` 拆成独立表。

## 五、响应速度是怎么抠出来的

列表页从点击到有内容，做过四件事：

1. **缓存先行**：feed 本地缓存，冷启动也有内容；
2. **静默刷新**：有内容就不显示 loading，后台换数据；
3. **图片三级缓存**：内存 LRU、圆角图缓存、磁盘缓存（48 MB）；
4. **滚动不做事**：`onBindViewHolder` 里不解析、不计算、不 new 对象。

第四件最容易被忽略。滚动时的卡顿，九成是因为在 bind 里做了本该在后台做的事。

## 六、这套架构适合谁

适合：一个人维护、用户几千、功能以读和写短文本为主的产品。

不适合：要多端同步复杂状态、要离线编辑冲突合并、团队超过三个人。

技术选型没有对错，只有「这个规模下划不划算」。五兆的包，一秒钟的冷启动，一个人三个月写完——这就是我要的划算。
