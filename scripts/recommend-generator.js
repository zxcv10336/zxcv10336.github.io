/* 生成 /recommend.json：客户端首页「推荐」直接读这个文件，
 * 数据和网页上的推荐区同源（source/_data/recommend.json），不必带令牌 */
hexo.extend.generator.register('recommend_json', function (locals) {
  const data = (locals.data && locals.data.recommend) || null
  const items = (data && Array.isArray(data.items)) ? data.items : []
  const pool = locals.posts.toArray()

  const out = items.map((it) => {
    const want = String(it.path || '').replace(/^source\//, '')
    const post = pool.find((p) => p.source === want)
    return {
      path: String(it.path || ''),
      title: post ? (post.title || '') : String(it.title || ''),
      url: post ? '/' + String(post.path || '').replace(/^\/+/, '') : '',
      by: it.by || '',
      at: it.at || ''
    }
  }).filter((x) => x.path)

  return {
    path: 'recommend.json',
    data: JSON.stringify({
      updatedAt: (data && data.updatedAt) || '',
      items: out
    }, null, 2)
  }
})
