#!/usr/bin/env node
/**
 * 生成 /admin-console/ —— 与主题无关的后台页。
 *
 * 后台原本是 dreamlandbook 的一个 layout 片段（themes/dreamlandbook/layout/admin.ejs），
 * 切到别的主题后这个片段就没地方渲染了。这里把它包成一张独立的静态页，
 * 样式也一并搬到站点级 source/assets/console/，于是两套主题下 /admin/ 都能用。
 *
 * 用法：node tools/gen-console.js
 * dreamlandbook 的后台界面改动后，重新跑一次即可。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'themes/dreamlandbook/layout/admin.ejs');
const OUT_DIR = path.join(ROOT, 'source/admin-console');

if (!fs.existsSync(SRC)) {
  console.error('找不到 themes/dreamlandbook/layout/admin.ejs');
  process.exit(1);
}

const frag = fs.readFileSync(SRC, 'utf8');
fs.mkdirSync(OUT_DIR, { recursive: true });

const html = `---
layout: false
---
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#18181b">
<meta name="color-scheme" content="light dark">
<title>后台 · 升卿</title>
<link rel="icon" href="/icons/icon-192.png">
<link rel="stylesheet" href="/fonts/notoserifsc/notoserifsc.css">
<link rel="stylesheet" href="/fonts/longcang/longcang.css">
<link rel="stylesheet" href="/assets/console/heti/heti.css">
<link rel="stylesheet" href="/assets/console/main.css">
<link rel="stylesheet" href="/assets/console/refine.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/remixicon@4.2.0/fonts/remixicon.css">
<style>
  /* 独立页要自己兜一点壳：内边距、居中、暗色底 */
  html,body{margin:0;padding:0;background:#FBFAF6}
  html[data-theme="ink"],html[data-theme="ink"] body{background:#141416}
  body{min-height:100vh}
  #content-inner{display:block}
  @media (prefers-color-scheme:dark){
    html,body{background:#141416}
  }
</style>
</head>
<body class="heti--sans bg-white dark:bg-zinc-900 text-gray-700 dark:text-gray-200">
${frag}
</body>
</html>
`;

fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html, 'utf8');
console.log('写入 source/admin-console/index.html（' + Math.round(html.length / 1024) + ' KB，片段 ' + frag.split('\n').length + ' 行）');
