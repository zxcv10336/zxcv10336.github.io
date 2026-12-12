/* 构建期优化：正文图片懒加载 + 解码异步，减少首屏阻塞 */
hexo.extend.filter.register('after_render:html', function (str, data) {
  if (!data || !data.path || !/\.html$/i.test(data.path)) return str
  return str.replace(/<img\b(?![^>]*\bloading=)([^>]*)>/gi, '<img loading="lazy" decoding="async"$1>')
})
