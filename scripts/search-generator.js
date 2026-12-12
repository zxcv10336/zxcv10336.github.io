/* 生成 /search.json：给站内搜索页用的轻量索引 */
hexo.extend.generator.register('search_json', function (locals) {
  const strip = (html) => String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const posts = locals.posts.sort('-date').toArray().map((post) => ({
    title: post.title || '',
    url: '/' + String(post.path || '').replace(/^\/+/, ''),
    date: post.date ? post.date.format('YYYY-MM-DD') : '',
    tags: (post.tags || []).toArray().map((t) => t.name),
    categories: (post.categories || []).toArray().map((c) => c.name),
    text: strip(post.content).slice(0, 600)
  }));

  return {
    path: 'search.json',
    data: JSON.stringify(posts)
  };
});
