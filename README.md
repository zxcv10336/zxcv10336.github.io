# 升卿 · zxcv10336 的博客

个人站点：安卓折腾记录 + AI 写作工具链。技术栈为 **Hexo 7 + [DreamlandBook](https://github.com/ROYIANS/hexo-theme-dreamlandbook)**（Apache-2.0），书架式目录、手写体站名、深浅色切换。

- 线上地址：<https://zxcv10336.github.io>
- 文章路径：`/blog/<slug>/`，书架：`/books/`，标签：`/tags/`，关于：`/about/`

## 本地开发

```bash
npm install
npm run dev      # http://localhost:4000
npm run build    # 产物在 public/
```

## 内容结构

文章按「书」分组：`source/_posts/<book>/index.md` 是书的信息（`title` / `category` / `order`），同目录下的 `*.md` 就是这本书的章节。主题的 `scripts/generator/booker.js` 会自动扫描并生成 `/books/<book>/` 目录页。

## 说明

- 字体全部本地化（`themes/dreamlandbook/source/fonts/`）：站名用 Long Cang，正文衬线用 Noto Serif SC，避免 Google Fonts 在国内加载失败。
- 第三方前端库（remixicon / nprogress / jquery / heti）放在 `themes/dreamlandbook/source/pluginsSrc/`，不走 CDN。
- 主题 CSS 由 `postcss.config.js` + `tailwind.config.js` 在 `hexo generate` 时编译（`hexo-renderer-postcss`）。
