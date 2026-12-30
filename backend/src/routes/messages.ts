import { Router } from 'express'
import { z } from 'zod'
import { one, rows, run, tx } from '../config/db.js'
import { ensure, id, text, page } from '../middleware/core.js'
import { blocked, member, connected, userJoin, person, getPost, getStory } from '../services/access.js'
import { processFile, upload, store } from '../services/media.js'
import { notify, background, signal } from '../services/notify.js'
const r = Router()
export default r
export async function recipients(cid: number) {
  return (await rows('SELECT user_id FROM conversation_members WHERE conversation_id=?', [cid])).map(
    (x) => x.user_id as number,
  )
}
async function update(cid: number) {
  for (const uid of await recipients(cid)) signal(uid, 'inbox', { id: cid })
}
export async function conversation(me: number, ids: number[], title = '') {
  const members = [...new Set(ids)].filter((x) => x !== me)
  ensure(
    members.length && members.length <= 30 && (!!title || members.length === 1),
    400,
    'Select recipients and name group chats',
  )
  for (const uid of members) await connected(me, uid)
  const key = title ? null : [me, ...members].sort((a, b) => a - b).join(':')
  const cid = await tx(async (q) => {
    if (key) {
      const old = await q.one('SELECT id FROM conversations WHERE pair_key=?', [key])
      if (old) {
        await q.run('UPDATE conversation_members SET approved=1 WHERE conversation_id=? AND user_id=?', [
          old.id,
          me,
        ])
        return old.id
      }
    }
    const { insertId: cid } = await q.run('INSERT INTO conversations(title,pair_key) VALUES(?,?)', [
      title || null,
      key,
    ])
    await q.run(
      'INSERT INTO conversation_members(conversation_id,user_id,is_admin,approved) VALUES(?,?,?,1)',
      [cid, me, !!title],
    )
    for (const uid of members)
      await q.run(
        `INSERT INTO conversation_members(conversation_id,user_id,approved) VALUES(?,?,EXISTS(SELECT 1 FROM follows WHERE user_id=? AND target_id=?) AND NOT EXISTS(SELECT 1 FROM restricted_users WHERE user_id=? AND target_id=?))`,
        [cid, uid, uid, me, uid, me],
      )
    return cid
  })
  await update(cid)
  return cid
}
export async function send(
  me: number,
  cid: number,
  b: { body?: string; post_id?: number; story_id?: number; reply_id?: number },
  file?: string,
) {
  await member(me, cid)
  ensure(b.body || file || b.post_id || b.story_id, 400, 'Message is empty')
  if (b.post_id) await getPost(me, b.post_id)
  if (b.story_id) await getStory(me, b.story_id)
  if (b.reply_id)
    ensure(
      await one('SELECT id FROM messages WHERE conversation_id=? AND id=? AND unsent=0', [
        cid,
        b.reply_id,
      ]),
    )
  const mid = await tx(async (q) => {
    const { insertId } = await q.run(
      'INSERT INTO messages(conversation_id,user_id,body,post_id,story_id,reply_id) VALUES(?,?,?,?,?,?)',
      [cid, me, b.body || '', b.post_id || null, b.story_id || null, b.reply_id || null],
    )
    if (file)
      await q.run('INSERT INTO message_attachments(message_id,file) VALUES(?,?)', [insertId, file])
    await q.run('UPDATE conversations SET updated_at=NOW(3) WHERE id=?', [cid])
    return insertId
  })
  await update(cid)
  for (const uid of await recipients(cid))
    if (uid !== me) background(notify(uid, me, 'sent a message', '/messages/' + cid, '', 'messages'))
  return mid
}
r.get('/conversations', async (req, res) => {
  const me = req.uid
  const list = await rows(
    `SELECT c.id,c.title,c.updated_at,m.approved,m.is_admin,
 (SELECT COUNT(*) FROM messages msg WHERE msg.conversation_id=c.id AND msg.id>m.last_read AND msg.user_id<>? AND msg.unsent=0) unread
 FROM conversation_members m JOIN conversations c ON c.id=m.conversation_id WHERE m.user_id=? AND NOT EXISTS(SELECT 1 FROM conversation_members x WHERE x.conversation_id=c.id AND ${blocked(me, 'x.user_id')}) ORDER BY c.updated_at DESC LIMIT 100 OFFSET ${page(req.query.offset)}`,
    [me, me],
  )
  if (list.length) {
    const people = await rows(
      `SELECT ${person},cm.conversation_id,cm.is_admin,cm.last_read,cm.approved FROM conversation_members cm ${userJoin('cm.user_id')} WHERE cm.conversation_id IN (${list.map(() => '?')}) AND u.state='active'`,
      list.map((c) => c.id),
    )
    for (const c of list) c.people = people.filter((u) => u.conversation_id === c.id)
  }
  res.json(list)
})
r.post('/conversations', async (req, res) => {
  const b = z
    .object({ members: z.array(id).max(30), title: z.string().trim().max(80).optional() })
    .parse(req.body)
  res.json({ id: await conversation(req.uid, b.members, b.title) })
})
r.post('/conversations/:id/:action', async (req, res) => {
  const me = req.uid,
    cid = id.parse(req.params.id),
    a = z.enum(['accept', 'leave', 'add', 'remove', 'admin']).parse(req.params.action)
  if (a === 'accept')
    await run('UPDATE conversation_members SET approved=1 WHERE user_id=? AND conversation_id=?', [
      me,
      cid,
    ])
  else if (a === 'leave') {
    await tx(async (q) => {
      const old = await q.one(
        'SELECT * FROM conversation_members WHERE user_id=? AND conversation_id=? FOR UPDATE',
        [me, cid],
      )
      ensure(old)
      if ((await q.one('SELECT pair_key FROM conversations WHERE id=?', [cid]))?.pair_key)
        await q.run('UPDATE conversation_members SET approved=0 WHERE user_id=? AND conversation_id=?', [
          me,
          cid,
        ])
      else {
        await q.run('DELETE FROM conversation_members WHERE user_id=? AND conversation_id=?', [me, cid])
        if (old.is_admin)
          await q.run(
            'UPDATE conversation_members SET is_admin=1 WHERE conversation_id=? ORDER BY approved DESC LIMIT 1',
            [cid],
          )
      }
    })
  } else {
    const m = await member(me, cid),
      uid = id.parse(req.body.user_id)
    ensure(m.is_admin && !m.pair_key && uid !== me, 403)
    if (a === 'add') {
      await connected(me, uid)
      await run('INSERT INTO conversation_members(user_id,conversation_id) VALUES(?,?)', [uid, cid])
    }
    if (a === 'remove')
      await run('DELETE FROM conversation_members WHERE user_id=? AND conversation_id=?', [uid, cid])
    if (a === 'admin')
      await run('UPDATE conversation_members SET is_admin=1 WHERE user_id=? AND conversation_id=?', [
        uid,
        cid,
      ])
    signal(uid, 'inbox')
  }
  await update(cid)
  res.json({ ok: true })
})
r.get('/:id', async (req, res) => {
  const cid = id.parse(req.params.id),
    me = req.uid,
    m = await member(me, cid)
  const msgs = await rows(
    `SELECT m.*,u.username,pr.avatar,a.file,
 (SELECT GROUP_CONCAT(reaction) FROM message_reactions mr WHERE mr.message_id=m.id) reactions
 FROM messages m ${userJoin('m.user_id')} LEFT JOIN message_attachments a ON a.message_id=m.id
 WHERE m.conversation_id=? AND m.unsent=0 AND NOT EXISTS(SELECT 1 FROM deleted_messages d WHERE d.message_id=m.id AND d.user_id=?) AND m.id<? ORDER BY m.id DESC LIMIT 80`,
    [cid, me, req.query.before ? id.parse(req.query.before) : Number.MAX_SAFE_INTEGER],
  )
  if (msgs[0]?.id > m.last_read) {
    await run(
      'UPDATE conversation_members SET last_read=GREATEST(last_read,?) WHERE user_id=? AND conversation_id=?',
      [msgs[0].id, me, cid],
    )
    await update(cid)
  }
  res.json(msgs.reverse())
})
r.post('/:id', upload(), async (req, res) => {
  const b = z
    .object({
      body: z.string().trim().max(4000).optional(),
      post_id: id.optional(),
      reply_id: id.optional(),
      story_id: id.optional(),
    })
    .parse(req.body)
  const cid = id.parse(req.params.id)
  await member(req.uid, cid)
  const f = (req.files as Express.Multer.File[])?.[0]
  res.json({ id: await send(req.uid, cid, b, f ? (await processFile(f, 'chat')).file : undefined) })
})
r.post('/item/:id/:action', async (req, res) => {
  const me = req.uid,
    mid = id.parse(req.params.id),
    a = z.enum(['react', 'delete', 'unsend', 'forward']).parse(req.params.action)
  const m = await one(
    'SELECT * FROM messages WHERE id=? AND unsent=0 AND NOT EXISTS(SELECT 1 FROM deleted_messages WHERE message_id=? AND user_id=?)',
    [mid, mid, me],
  )
  ensure(m)
  await member(me, m.conversation_id)
  if (a === 'react')
    await run(
      'INSERT INTO message_reactions(message_id,user_id,reaction) VALUES(?,?,?) ON DUPLICATE KEY UPDATE reaction=VALUES(reaction)',
      [mid, me, text(20).parse(req.body.reaction)],
    )
  if (a === 'delete')
    await run('INSERT IGNORE INTO deleted_messages(message_id,user_id) VALUES(?,?)', [mid, me])
  if (a === 'unsend') {
    ensure(m.user_id === me, 403)
    await run("UPDATE messages SET body='',unsent=1,post_id=NULL,story_id=NULL WHERE id=?", [mid])
  }
  if (a === 'forward') {
    const file = await one('SELECT file FROM message_attachments WHERE message_id=?', [mid])
    const to = id.parse(req.body.to)
    await member(me, to)
    const forwarded = file
      ? await (await import('../services/media.js')).duplicate(file.file)
      : undefined
    await send(me, to, { body: m.body, post_id: m.post_id, story_id: m.story_id }, forwarded)
  }
  await update(m.conversation_id)
  res.json({ ok: true })
})
