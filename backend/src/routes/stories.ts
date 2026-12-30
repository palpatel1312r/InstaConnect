import { Router } from 'express'
import { z } from 'zod'
import { rows, run, one, tx } from '../config/db.js'
import { id, text, ensure } from '../middleware/core.js'
import { getStory, storyVisible, following, allowed, userJoin } from '../services/access.js'
import { notify, background } from '../services/notify.js'
import { upload, processFile } from '../services/media.js'
import { conversation, send } from './messages.js'
const r = Router()
export default r
r.get('/feed', async (req, res) => {
  const me = req.uid
  res.json(
    await rows(
      `SELECT st.*,u.username,pr.avatar,EXISTS(SELECT 1 FROM story_views v WHERE v.story_id=st.id AND v.user_id=?) viewed FROM stories st ${userJoin('st.user_id')} WHERE st.expires>NOW() AND ${storyVisible(me)} AND (u.id=? OR ${following(me)}) AND NOT EXISTS(SELECT 1 FROM muted_users m WHERE m.user_id=? AND m.target_id=u.id) ORDER BY u.id=? DESC,st.id DESC LIMIT 150`,
      [me, me, me, me],
    ),
  )
})
r.get('/archive', async (req, res) => {
  res.json(await rows('SELECT * FROM stories WHERE user_id=? ORDER BY id DESC LIMIT 200', [req.uid]))
})
r.get('/notes', async (req, res) => {
  res.json(
    await rows(
      `SELECT n.*,u.username,pr.avatar FROM notes n ${userJoin('n.user_id')} WHERE expires>NOW() AND ${allowed(req.uid)} AND (u.id=? OR ${following(req.uid)}) ORDER BY n.updated_at DESC LIMIT 60`,
      [req.uid],
    ),
  )
})
r.post('/notes', async (req, res) => {
  await run(
    'INSERT INTO notes(user_id,body,expires) VALUES(?,?,NOW()+INTERVAL 1 DAY) ON DUPLICATE KEY UPDATE body=VALUES(body),expires=VALUES(expires)',
    [req.uid, text(80).parse(req.body.body)],
  )
  res.json({ ok: true })
})
r.post('/', upload(), async (req, res) => {
  const b = z
    .object({ caption: z.string().max(240).default(''), close_only: z.enum(['0', '1']).optional() })
    .parse(req.body)
  const m = await processFile((req.files as Express.Multer.File[])[0], 'story')
  res.json({
    id: (
      await run(
        'INSERT INTO stories(user_id,file,caption,close_only,expires) VALUES(?,?,?,?,NOW()+INTERVAL 1 DAY)',
        [req.uid, m.file, b.caption, b.close_only === '1'],
      )
    ).insertId,
  })
})
r.get('/:id', async (req, res) => {
  res.json(await getStory(req.uid, id.parse(req.params.id)))
})
r.get('/:id/views', async (req, res) => {
  const sid = id.parse(req.params.id)
  ensure((await getStory(req.uid, sid)).user_id === req.uid, 403)
  res.json(
    await rows(
      `SELECT u.username,pr.avatar,v.created_at,a.reaction FROM story_views v ${userJoin('v.user_id')} LEFT JOIN story_reactions a ON a.story_id=v.story_id AND a.user_id=v.user_id WHERE v.story_id=? ORDER BY v.created_at DESC`,
      [sid],
    ),
  )
})
r.delete('/:id', async (req, res) => {
  ensure(
    (await run('DELETE FROM stories WHERE id=? AND user_id=?', [id.parse(req.params.id), req.uid]))
      .affectedRows,
  )
  res.json({ ok: true })
})
r.post('/:id/:action', async (req, res) => {
  const me = req.uid,
    sid = id.parse(req.params.id),
    st = await getStory(me, sid),
    a = z.enum(['view', 'react', 'highlight', 'reply']).parse(req.params.action)
  if (a === 'highlight') {
    ensure(me === st.user_id, 403)
    const name = text(60).parse(req.body.name)
    await tx(async (q) => {
      await q.run('INSERT IGNORE INTO story_highlights(user_id,name) VALUES(?,?)', [me, name])
      await q.run(
        'INSERT IGNORE INTO story_highlight_items(highlight_id,story_id) SELECT id,? FROM story_highlights WHERE user_id=? AND name=?',
        [sid, me, name],
      )
    })
  }
  if (me !== st.user_id) {
    await run('INSERT IGNORE INTO story_views(story_id,user_id) VALUES(?,?)', [sid, me])
    if (a === 'react') {
      const em = text(24).parse(req.body.reaction)
      await run(
        'INSERT INTO story_reactions(story_id,user_id,reaction) VALUES(?,?,?) ON DUPLICATE KEY UPDATE reaction=VALUES(reaction)',
        [sid, me, em],
      )
      background(notify(st.user_id, me, 'reacted to your story ' + em, '/story/' + sid))
    }
    if (a === 'reply') {
      const body = text(1600).parse(req.body.body),
        cid = await conversation(me, [st.user_id])
      await send(me, cid, { body, story_id: sid })
      background(notify(st.user_id, me, 'replied to your story', '/messages/' + cid))
    }
  }
  res.json({ ok: true })
})
