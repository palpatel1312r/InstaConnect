import { clearCatalog } from '../services/catalog.js'
import { Router } from 'express'
import { z } from 'zod'
import { one, rows, run, tx, env, logAction, clearSettingCache } from '../config/db.js'
import { id, text, page, ensure } from '../middleware/core.js'
import { disconnect, pushOn } from '../services/notify.js'
const r = Router()
export default r
r.use((req, res, next) => {
  ensure(req.role, 403, 'Staff only')
  next()
})
r.get('/dashboard', async (req, res) => {
  const stats =
    await one(`SELECT (SELECT COUNT(*) FROM users) users,(SELECT COUNT(*) FROM users WHERE last_active>NOW()-INTERVAL 1 DAY AND state='active') active,
 (SELECT COUNT(*) FROM posts WHERE removed=0 AND deleted_at IS NULL AND is_reel=0 AND draft=0 AND publish_at<=NOW()) posts,
 (SELECT COUNT(*) FROM posts WHERE removed=0 AND deleted_at IS NULL AND is_reel=1 AND draft=0 AND publish_at<=NOW()) reels,
 (SELECT COUNT(*) FROM stories WHERE expires>NOW()) stories,(SELECT COUNT(*) FROM comments) comments,(SELECT COUNT(*) FROM reports) reports,
 (SELECT COUNT(*) FROM post_likes) likes,(SELECT COUNT(*) FROM post_views) views`)
  res.json({
    stats,
    registrations: await rows(
      'SELECT DATE_FORMAT(created_at,"%Y-%m-%d") day, COUNT(*) total FROM users GROUP BY 1 ORDER BY 1 DESC LIMIT 30',
    ),
    integrations: {
      email: !!env.SMTP_URL,
      storage: env.S3_BUCKET ? 'S3' : 'Local',
      push: pushOn,
      redis: !!env.REDIS_URL,
    },
  })
})
r.get('/users', async (req, res) => {
  const q = z.string().max(100).default('').parse(req.query.q)
  res.json(
    await rows(
      'SELECT u.id,u.username,u.verified,u.state,p.full_name,a.role FROM users u JOIN user_profiles p ON p.user_id=u.id LEFT JOIN admin_users a ON a.user_id=u.id WHERE (u.username LIKE ? OR p.full_name LIKE ?) ' +
        (req.query.id ? 'AND u.id=' + id.parse(req.query.id) : '') +
        ' ORDER BY u.id DESC LIMIT 50 OFFSET ' +
        page(req.query.offset),
      [q + '%', '%' + q + '%'],
    ),
  )
})
r.get('/reports', async (req, res) => {
  res.json(
    await rows(
      'SELECT * FROM reports ORDER BY resolved,id DESC LIMIT 50 OFFSET ' + page(req.query.offset),
    ),
  )
})
r.put('/reports/:id', async (req, res) => {
  const rid = id.parse(req.params.id),
    action = text(240).parse(req.body.action)
  await tx(async (q) => {
    ensure((await q.run('UPDATE reports SET resolved=1 WHERE id=? AND resolved=0', [rid])).affectedRows)
    await q.run('INSERT INTO report_actions(admin_id,report_id,action) VALUES(?,?,?)', [
      req.uid,
      rid,
      action,
    ])
  })
  res.json({ ok: true })
})
r.get('/content/:kind', async (req, res) => {
  const k = z
    .enum([
      'posts',
      'reels',
      'stories',
      'comments',
      'hashtags',
      'categories',
      'report_actions',
      'platform_settings',
      'live_sessions',
    ])
    .parse(req.params.kind)
  const arg = req.query.id ? id.parse(req.query.id) : null
  const offset = page(req.query.offset)
  if (k === 'posts' || k === 'reels')
    res.json(
      await rows(
        `SELECT p.*,(SELECT file FROM post_media m WHERE m.post_id=p.id ORDER BY position LIMIT 1) file FROM posts p WHERE p.is_reel=? AND p.draft=0 AND p.publish_at<=NOW() AND p.deleted_at IS NULL AND p.removed=0 ${arg ? 'AND p.id=' + arg : ''} ORDER BY p.id DESC LIMIT 50 OFFSET ${offset}`,
        [k === 'reels'],
      ),
    )
  else
    res.json(
      await rows(
        `SELECT * FROM ${k} ${arg && k !== 'platform_settings' ? 'WHERE id=' + arg : ''} ORDER BY created_at DESC LIMIT 50 OFFSET ${offset}`,
      ),
    )
})
r.post('/action', async (req, res) => {
  const b = z
    .object({
      action: z.enum([
        'posts',
        'reels',
        'stories',
        'comments',
        'hide_tag',
        'category',
        'remove_category',
        'setting',
        'state',
        'verify',
        'role',
        'name',
      ]),
      id: id.optional(),
      value: z.string().trim().max(500).optional(),
      name: z.string().max(80).optional(),
    })
    .parse(req.body)
  const a = b.action,
    uid = b.id || 0
  if (!['posts', 'reels', 'stories', 'comments', 'hide_tag'].includes(a))
    ensure(req.role === 'admin', 403)
  if (!['category', 'setting'].includes(a)) ensure(uid, 400)
  await tx(async (q) => {
    if (a === 'posts' || a === 'reels')
      await q.run('UPDATE posts SET removed=1 WHERE id=? AND draft=0 AND publish_at<=NOW()', [uid])
    if (a === 'stories' || a === 'comments') await q.run(`DELETE FROM ${a} WHERE id=?`, [uid])
    if (a === 'hide_tag') await q.run('UPDATE hashtags SET hidden=NOT hidden WHERE id=?', [uid])
    if (a === 'category')
      await q.run('INSERT INTO categories(name) VALUES(?)', [text(60).parse(b.value)])
    if (a === 'remove_category') await q.run('DELETE FROM categories WHERE id=?', [uid])
    if (a === 'setting') {
      const name = text(80).parse(b.name)
      await q.run('UPDATE platform_settings SET setting=? WHERE name=?', [
        name === 'guidelines' ? text(500).parse(b.value) : z.enum(['on', 'off']).parse(b.value),
        name,
      ])
      clearSettingCache(name)
    }
    if (a === 'state' || a === 'role')
      ensure(uid !== req.uid, 403, 'Cannot change your own role or state')
    if (a === 'verify') await q.run('UPDATE users SET verified=NOT verified WHERE id=?', [uid])
    if (a === 'name')
      await q.run('UPDATE user_profiles SET full_name=? WHERE user_id=?', [text(80).parse(b.value), uid])
    if (a === 'state') {
      await q.run('UPDATE users SET state=? WHERE id=?', [
        z.enum(['suspended', 'active']).parse(b.value),
        uid,
      ])
      await q.run('UPDATE user_sessions SET revoked=NOW() WHERE user_id=?', [uid])
    }
    if (a === 'role') {
      if (b.value === 'user') await q.run('DELETE FROM admin_users WHERE user_id=?', [uid])
      else
        await q.run(
          'INSERT INTO admin_users(user_id,role) VALUES(?,?) ON DUPLICATE KEY UPDATE role=VALUES(role)',
          [uid, z.enum(['admin', 'moderator']).parse(b.value)],
        )
    }
    await q.run('INSERT INTO report_actions(admin_id,action,target) VALUES(?,?,?)', [
      req.uid,
      a + ' ' + (b.name || '') + ' ' + (b.value || '').slice(0, 100),
      String(uid),
    ])
  })
  if (a === 'category' || a === 'remove_category') await clearCatalog()
  if (a === 'state' || a === 'role') disconnect(uid)
  res.json({ ok: true })
})
