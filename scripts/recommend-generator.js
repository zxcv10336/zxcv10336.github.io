/* 生成 /recommend.json：客户端首页「推荐」直接读这个文件，
 * 数据和网页上的推荐区同源（source/_data/recommend.json），不必带令牌 */
hexo.extend.generator.register('recommend_json', function (locals) {
  const data = (locals.data && locals.data.recommend) || null
  const items = (data && Array.isArray(data.items)) ? data.items : []
  const pool = locals.posts.toArray()

  const out = items.map((it) => {
    // 说说只带一份正文快照，读者端不用再向后端要数据；文章照旧按 path 找
    if (it.type === 'moment') {
      const id = String(it.id || '')
      if (!id) return null
      return {
        type: 'moment',
        id: id,
        text: String(it.text || ''),
        url: '/moments/#' + id,
        by: it.by || '',
        at: it.at || '',
        avatar: it.avatar || '',
        images: Array.isArray(it.images) ? it.images.slice(0, 3) : []
      }
    }
    const want = String(it.path || '').replace(/^source\//, '')
    const post = pool.find((p) => p.source === want)
    if (!post) return null
    return {
      type: 'post',
      path: String(it.path || ''),
      title: post.title || '',
      url: '/' + String(post.path || '').replace(/^\/+/, ''),
      by: it.by || '',
      at: it.at || ''
    }
  }).filter(Boolean)

  return {
    path: 'recommend.json',
    data: JSON.stringify({
      updatedAt: (data && data.updatedAt) || '',
      items: out
    }, null, 2)
  }
})
