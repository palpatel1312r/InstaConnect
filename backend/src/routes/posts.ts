import { categories } from '../services/catalog.js'
import { Router } from 'express'
import { z } from 'zod'
import { one, rows, run, tx, logAction, type Row, type queries } from '../config/db.js'
import { ensure, id, text, page } from '../middleware/core.js'
import { blocked, following, person, userJoin, visible, getPost, connected } from '../services/access.js'
import { processFile, upload } from '../services/media.js'
import { notify, background } from '../services/notify.js'
const r = Router()
export default r
const tagNames = (s: string) =>
  [...new Set(Array.from(s.matchAll(/#([\p{L}\p{M}\p{N}_]{1,80})/gu), (m) => m[1].toLowerCase()))].slice(
    0,
    30,
  )
async function hashtags(q: ReturnType<typeof queries>, pid: number, caption: string) {
  await q.run('DELETE FROM post_hashtags WHERE post_id=?', [pid])
  for (const name of tagNames(caption)) {
    await q.run('INSERT IGNORE INTO hashtags(name) VALUES(?)', [name])
    await q.run('INSERT INTO post_hashtags(post_id,hashtag_id) SELECT ?,id FROM hashtags WHERE name=?', [
      pid,
      name,
    ])
  }
}
async function mentions(
  pid: number,
  me: number,
  caption: string,
  tags: string = '',
  collab: string = '',
) {
  const names = new Map<string, string>()
  for (const m of caption.matchAll(/@([a-zA-Z0-9_]{3,30})/g)) names.set(m[1], 'mention')
  for (const tag of tags.split(/[,\s]+/).filter(Boolean)) names.set(tag.replace(/^@/, ''), 'tag')
  if (collab) names.set(collab.replace(/^@/, ''), 'invited')
  for (const [name, kind] of [...names].slice(0, 24)) {
    const u = await one(`SELECT id FROM users u WHERE username=? AND NOT ${blocked(me)}`, [name])
    if (!u || u.id === me) continue
    const a = await run('INSERT IGNORE INTO mentions(post_id,user_id,kind) VALUES(?,?,?)', [
      pid,
      u.id,
      kind,
    ])
    if (a.affectedRows && (await getPost(u.id, pid).catch(() => null)))
      background(
        notify(
          u.id,
          me,
          kind === 'invited'
            ? 'invited you to collaborate'
            : kind === 'tag'
              ? 'tagged you'
              : 'mentioned you',
          '/post/' + pid,
        ),
      )
  }
}
async function selectPosts(
  me: number,
  filter: string,
  params: any[],
  order = 'p.publish_at DESC,p.id DESC',
  offset = 0,
) {
  const list = await rows(
    `SELECT p.*,u.username,u.verified,pr.avatar,pr.full_name,${following(me)} following,s.private,r.audio,
 (SELECT COUNT(*) FROM post_likes WHERE post_id=p.id) likes,
 (SELECT COUNT(*) FROM comments c WHERE post_id=p.id AND NOT ${blocked(me, 'c.user_id')}) comments,
 (SELECT COUNT(*) FROM post_views WHERE post_id=p.id) views,
 EXISTS(SELECT 1 FROM post_likes WHERE post_id=p.id AND user_id=${me}) liked,
 EXISTS(SELECT 1 FROM saved_posts WHERE post_id=p.id AND user_id=${me}) saved,
 (SELECT m.kind FROM mentions m WHERE m.user_id=${me} AND m.post_id=p.id) my_tag,
 (SELECT GROUP_CONCAT(CONCAT('@',x.username)) FROM mentions m JOIN users x ON x.id=m.user_id WHERE m.post_id=p.id AND m.kind IN ('tag','collab') AND NOT ${blocked(me, 'x.id')}) tags
 FROM posts p ${userJoin('p.user_id')} LEFT JOIN reels r ON r.post_id=p.id WHERE ${filter} ORDER BY ${order} LIMIT 12 OFFSET ${offset}`,
    params,
  )
  if (!list.length) return []
  const files = await rows(
    `SELECT * FROM post_media WHERE post_id IN (${list.map(() => '?')}) ORDER BY position`,
    list.map((p) => p.id),
  )
  return list.map((p) => ({ ...p, media: files.filter((f) => f.post_id === p.id) }))
}
r.get('/feed', async (req, res) => {
  const me = req.uid,
    b = z
      .object({
        user: id.optional(),
        mode: z
          .enum([
            'latest',
            'following',
            'popular',
            'personal',
            'saved',
            'tagged',
            'drafts',
            'deleted',
            'scheduled',
          ])
          .default('personal'),
        q: z.string().trim().max(100).optional(),
        category: id.optional(),
        collection: id.optional(),
      })
      .parse(req.query)
  const args: any[] = [],
    f = [visible(me)]
  let order = 'p.publish_at DESC,p.id DESC'
  if (['drafts', 'scheduled', 'deleted'].includes(b.mode)) {
    f[0] =
      `p.user_id=${me} AND p.removed=0 AND ` +
      (b.mode === 'deleted'
        ? 'p.deleted_at>NOW()-INTERVAL 30 DAY'
        : `p.deleted_at IS NULL AND ${b.mode === 'drafts' ? 'p.draft=1' : 'p.draft=0 AND p.publish_at>NOW()'}`)
  } else if (b.mode === 'saved') {
    f.push(`EXISTS(SELECT 1 FROM saved_posts sp WHERE sp.post_id=p.id AND sp.user_id=${me})`)
    if (b.collection)
      f.push(
        `EXISTS(SELECT 1 FROM saved_collection_items ci JOIN saved_collections sc ON sc.id=ci.collection_id WHERE sc.user_id=${me} AND ci.collection_id=${b.collection} AND ci.post_id=p.id)`,
      )
  } else if (b.user) {
    f.push(
      b.mode === 'tagged'
        ? `EXISTS(SELECT 1 FROM mentions m WHERE m.user_id=${b.user} AND m.post_id=p.id AND m.kind='tag')`
        : `(p.user_id=${b.user} OR EXISTS(SELECT 1 FROM mentions m WHERE m.user_id=${b.user} AND m.post_id=p.id AND m.kind='collab'))`,
    )
    order = 'p.pinned DESC,' + order
  } else {
    f.push(
      `NOT EXISTS(SELECT 1 FROM hidden_posts h WHERE h.post_id=p.id AND h.user_id=${me}) AND NOT EXISTS(SELECT 1 FROM muted_users m WHERE m.target_id=u.id AND m.user_id=${me} AND m.stories_only=0)`,
    )
    if (b.mode === 'following') f.push(`(p.user_id=${me} OR ${following(me)})`)
    if (b.mode === 'popular') order = 'likes DESC,views DESC,' + order
    if (b.mode === 'personal')
      order =
        `(${following(me)}*8+LOG(1+(SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id=p.id))-TIMESTAMPDIFF(HOUR,p.publish_at,NOW())/12) DESC,` +
        order
  }
  if (req.baseUrl.endsWith('reels')) f.push('p.is_reel=1')
  if (b.category) f.push('p.category_id=' + b.category)
  if (b.q) {
    if (b.q.startsWith('#')) {
      f.push(
        'EXISTS(SELECT 1 FROM post_hashtags ph JOIN hashtags h ON h.id=ph.hashtag_id WHERE ph.post_id=p.id AND h.name=? AND h.hidden=0)',
      )
      args.push(b.q.slice(1))
    } else {
      f.push(
        '(MATCH(p.caption,p.location) AGAINST(? IN NATURAL LANGUAGE MODE) OR p.caption LIKE ? OR p.location LIKE ? OR u.username LIKE ?)',
      )
      args.push(b.q, '%' + b.q + '%', '%' + b.q + '%', b.q + '%')
    }
  }
  res.json(await selectPosts(me, f.join(' AND '), args, order, page(req.query.offset)))
})
r.get('/discover', async (req, res) => {
  res.json({
    categories: await categories(),
    recent: await rows(
      'SELECT term FROM recent_searches WHERE user_id=? ORDER BY updated_at DESC LIMIT 10',
      [req.uid],
    ),
    trends: await rows(
      `SELECT h.name,count(*) total FROM hashtags h JOIN post_hashtags ph ON h.id=ph.hashtag_id JOIN posts p ON p.id=ph.post_id ${userJoin('p.user_id')} WHERE h.hidden=0 AND ${visible(req.uid)} GROUP BY h.id ORDER BY total DESC LIMIT 10`,
    ),
    collections: await rows('SELECT * FROM saved_collections WHERE user_id=?', [req.uid]),
  })
})
r.post('/search', async (req, res) => {
  await run(
    'INSERT INTO recent_searches(user_id,term) VALUES(?,?) ON DUPLICATE KEY UPDATE updated_at=NOW(3)',
    [req.uid, text(100).parse(req.body.term)],
  )
  res.json({ ok: true })
})
r.delete('/search', async (req, res) => {
  await run('DELETE FROM recent_searches WHERE user_id=?', [req.uid])
  res.json({ ok: true })
})
r.get('/insights', async (req, res) => {
  res.json(
    await rows(
      `SELECT p.id,p.caption,p.is_reel,p.publish_at,IFNULL(a.shares,0) shares,
 (SELECT COUNT(*) FROM post_views WHERE post_id=p.id) views,(SELECT COUNT(*) FROM post_likes WHERE post_id=p.id) likes,(SELECT COUNT(*) FROM saved_posts WHERE post_id=p.id) saves,(SELECT COUNT(*) FROM comments WHERE post_id=p.id) comments FROM posts p LEFT JOIN creator_analytics a ON a.post_id=p.id WHERE p.user_id=? AND deleted_at IS NULL AND removed=0 AND draft=0 AND publish_at<=NOW() ORDER BY p.id DESC LIMIT 100`,
      [req.uid],
    ),
  )
})
const base = z.object({
  caption: z.string().max(2200).default(''),
  location: z.string().max(120).default(''),
})
r.post('/', upload(5), async (req, res) => {
  const me = req.uid,
    b = base
      .extend({
        audio: z.string().max(150).default('Original audio'),
        category: id.optional(),
        tags: z.string().max(300).optional(),
        collab: z.string().max(31).optional(),
        remix: id.optional(),
        alt: z.string().max(200).default(''),
        publish_at: z.string().datetime().optional(),
        draft: z.enum(['1', '0']).optional(),
        branded: z.enum(['1', '0']).optional(),
      })
      .parse(req.body)
  const reel = req.baseUrl.endsWith('reels'),
    files = req.files as Express.Multer.File[]
  ensure(files?.length && (!reel || files.length === 1), 400, 'Choose media')
  if (b.remix) await getPost(me, b.remix)
  const media: Awaited<ReturnType<typeof processFile>>[] = []
  for (const file of files) media.push(await processFile(file, reel ? 'reel' : 'post'))
  const pid = await tx(async (q) => {
    const { insertId: pid } = await q.run(
      'INSERT INTO posts(user_id,caption,location,is_reel,branded,category_id,remix_id,draft,publish_at) VALUES(?,?,?,?,?,?,?,?,COALESCE(?,NOW()))',
      [
        me,
        b.caption,
        b.location,
        reel,
        b.branded === '1',
        b.category || null,
        b.remix || null,
        b.draft === '1',
        b.publish_at ? new Date(b.publish_at) : null,
      ],
    )
    for (const [i, m] of media.entries())
      await q.run('INSERT INTO post_media(post_id,file,alt,position,poster,hls) VALUES(?,?,?,?,?,?)', [
        pid,
        m.file,
        b.alt,
        i,
        m.poster,
        m.hls,
      ])
    if (reel) await q.run('INSERT INTO reels(post_id,audio) VALUES(?,?)', [pid, b.audio])
    await hashtags(q, pid, b.caption)
    return pid
  })
  await mentions(pid, me, b.caption, b.tags, b.collab)
  await logAction(me, b.draft === '1' ? 'Saved draft' : 'Created post', String(pid))
  res.status(201).json({ id: pid })
})
r.get('/:id', async (req, res) => {
  const [p] = await selectPosts(req.uid, visible(req.uid) + ' AND p.id=?', [id.parse(req.params.id)])
  ensure(p)
  res.json(p)
})
r.put('/:id', async (req, res) => {
  const pid = id.parse(req.params.id),
    b = base.parse(req.body),
    me = req.uid
  ensure(
    await one(
      "SELECT 1 FROM posts p WHERE id=? AND removed=0 AND (user_id=? OR EXISTS(SELECT 1 FROM mentions m WHERE m.user_id=? AND m.post_id=p.id AND m.kind='collab'))",
      [pid, me, me],
    ),
    403,
  )
  await tx(async (q) => {
    await q.run('UPDATE posts SET caption=?,location=? WHERE id=?', [b.caption, b.location, pid])
    await hashtags(q, pid, b.caption)
    await q.run("DELETE FROM mentions WHERE post_id=? AND kind='mention'", [pid])
  })
  await mentions(pid, me, b.caption)
  res.json({ ok: true })
})
r.delete('/:id', async (req, res) => {
  ensure(
    (
      await run('UPDATE posts SET deleted_at=NOW() WHERE id=? AND user_id=? AND deleted_at IS NULL', [
        id.parse(req.params.id),
        req.uid,
      ])
    ).affectedRows,
  )
  res.json({ ok: true })
})
r.get('/:id/comments', async (req, res) => {
  const me = req.uid,
    p = await getPost(me, id.parse(req.params.id))
  res.json(
    await rows(
      `SELECT c.*,pr.avatar,u.username,cr.parent_id,(SELECT COUNT(*) FROM comment_likes WHERE comment_id=c.id) likes,EXISTS(SELECT 1 FROM comment_likes WHERE comment_id=c.id AND user_id=?) liked FROM comments c ${userJoin('c.user_id')} LEFT JOIN comment_replies cr ON cr.comment_id=c.id WHERE c.post_id=? AND NOT ${blocked(me)} AND u.state='active' AND (c.user_id=? OR ?=? OR NOT EXISTS(SELECT 1 FROM restricted_users WHERE user_id=? AND target_id=c.user_id)) ORDER BY c.id LIMIT 100 OFFSET ${page(req.query.offset)}`,
      [me, p.id, me, p.user_id, me, p.user_id],
    ),
  )
})
r.post('/:id/comments', async (req, res) => {
  const me = req.uid,
    p = await getPost(me, id.parse(req.params.id)),
    b = z.object({ body: text(1600), parent_id: id.optional() }).parse(req.body)
  const parent =
    b.parent_id &&
    (await one(
      `SELECT user_id FROM comments WHERE id=? AND post_id=? AND NOT ${blocked(me, 'comments.user_id')}`,
      [b.parent_id, p.id],
    ))
  ensure(!b.parent_id || parent, 400)
  const cid = await tx(async (q) => {
    const c = await q.run('INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)', [p.id, me, b.body])
    if (parent)
      await q.run('INSERT INTO comment_replies(comment_id,parent_id) VALUES(?,?)', [
        c.insertId,
        b.parent_id,
      ])
    return c.insertId
  })
  background(
    notify(
      parent ? parent.user_id : p.user_id,
      me,
      parent ? 'replied to your comment' : 'commented on your post',
      '/post/' + p.id,
    ),
  )
  res.json({ id: cid })
})
r.post('/comments/:id/like', async (req, res) => {
  const cid = id.parse(req.params.id),
    c = await one('SELECT * FROM comments WHERE id=?', [cid])
  ensure(c)
  await getPost(req.uid, c.post_id)
  await connected(req.uid, c.user_id)
  if (
    !(await run('DELETE FROM comment_likes WHERE user_id=? AND comment_id=?', [req.uid, cid]))
      .affectedRows
  ) {
    await run('INSERT INTO comment_likes(user_id,comment_id) VALUES(?,?)', [req.uid, cid])
    background(notify(c.user_id, req.uid, 'liked your comment', '/post/' + c.post_id))
  }
  res.json({ ok: true })
})
r.post('/:id/:action', async (req, res) => {
  const pid = id.parse(req.params.id),
    me = req.uid,
    a = z
      .enum([
        'publish',
        'restore',
        'pin',
        'collaborate',
        'like',
        'save',
        'hide',
        'view',
        'share',
        'collect',
      ])
      .parse(req.params.action)
  if (a === 'restore' || a === 'pin' || a === 'publish') {
    const op = {
      restore: 'deleted_at=NULL',
      pin: 'pinned=NOT pinned',
      publish: 'draft=0,publish_at=NOW()',
    }[a]
    ensure(
      (
        await run(
          `UPDATE posts SET ${op} WHERE id=? AND user_id=? AND removed=0 AND (deleted_at IS NULL OR deleted_at>NOW()-INTERVAL 30 DAY)`,
          [pid, me],
        )
      ).affectedRows,
    )
  } else {
    const p = await getPost(me, pid)
    if (a === 'collaborate')
      ensure(
        (
          await run(
            "UPDATE mentions SET kind='collab' WHERE post_id=? AND user_id=? AND kind='invited'",
            [pid, me],
          )
        ).affectedRows,
      )
    if (a === 'view') await run('INSERT IGNORE INTO post_views(post_id,user_id) VALUES(?,?)', [pid, me])
    if (a === 'share')
      await run(
        'INSERT INTO creator_analytics(post_id,shares) VALUES(?,1) ON DUPLICATE KEY UPDATE shares=shares+1',
        [pid],
      )
    if (a === 'hide')
      await run('INSERT IGNORE INTO hidden_posts(post_id,user_id) VALUES(?,?)', [pid, me])
    if (a === 'collect') {
      const name = text(60).parse(req.body.name)
      await tx(async (q) => {
        await q.run('INSERT IGNORE INTO saved_posts(post_id,user_id) VALUES(?,?)', [pid, me])
        await q.run('INSERT IGNORE INTO saved_collections(user_id,name) VALUES(?,?)', [me, name])
        await q.run(
          'INSERT IGNORE INTO saved_collection_items(collection_id,post_id) SELECT id,? FROM saved_collections WHERE user_id=? AND name=?',
          [pid, me, name],
        )
      })
    }
    if (a === 'like' || a === 'save') {
      const table = a === 'like' ? 'post_likes' : 'saved_posts'
      if (!(await run(`DELETE FROM ${table} WHERE post_id=? AND user_id=?`, [pid, me])).affectedRows) {
        await run(`INSERT INTO ${table}(post_id,user_id) VALUES(?,?)`, [pid, me])
        if (a === 'like')
          background(
            notify(p.user_id, me, 'liked your ' + (p.is_reel ? 'reel' : 'post'), '/post/' + pid),
          )
      } else if (a === 'save')
        await run(
          'DELETE ci FROM saved_collection_items ci JOIN saved_collections sc ON sc.id=ci.collection_id WHERE sc.user_id=? AND ci.post_id=?',
          [me, pid],
        )
      await logAction(me, a, String(pid))
    }
  }
  res.json({ ok: true })
})
