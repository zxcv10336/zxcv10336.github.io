'use strict'

// 这一套主题的 CSS 是手写的普通样式，不需要 postcss / tailwind 处理。
// 站点装了 hexo-renderer-postcss 但没配 plugins，会让 .css 渲染直接报错，
// 所以这里给本主题注册一个原样输出的渲染器，跟经典主题的处理方式互不影响。
hexo.extend.renderer.register('css', 'css', function (data) {
  return data.text
})
