# Supabase 后端（在用的那套）

- 函数入口：`index.ts`（Deno），已部署在 `functions/v1/comments`
- 存储：`schema.sql`，一张 `docs` 表存所有集合（评论、账号、会话、私信、浏览量…），
  `docapi()` 复刻了原来 CloudBase 的 documents 命令接口，所以上层逻辑没动
- 返回体、动作名和 CloudBase 版完全一致，App 与网页端换地址即可

重部署：

```bash
supabase functions deploy comments --project-ref tfbnqvhtevkaimsewnbt --no-verify-jwt
```
