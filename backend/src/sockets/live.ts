import { registerCatalog } from '../services/catalog.js'
import { Server } from 'socket.io'
import { Router } from 'express'
import type { Server as Http } from 'node:http'
import { createClient } from 'redis'
import { createAdapter } from '@socket.io/redis-adapter'
import { env, origin, one, rows, run, log } from '../config/db.js'
import { verify, active, ensure, id, text } from '../middleware/core.js'
import { member, allowed, userJoin, blocked, connected } from '../services/access.js'
import { background, notify, bind, room, signal } from '../services/notify.js'
import { recipients } from '../routes/messages.js'
const live = Router()
export default live
let sockets: Server
const channel = (sid: number) => 'live:' + sid
const running = 'l.ended_at IS NULL AND l.heartbeat>NOW()-INTERVAL 70 SECOND'
async function admission(me: number, sid: number) {
  const s = await one(
    `SELECT l.*,u.username FROM live_sessions l ${userJoin('l.user_id')} WHERE l.id=? AND ${running} AND ${allowed(me)} AND NOT EXISTS(SELECT 1 FROM live_bans WHERE session_id=l.id AND user_id=?)`,
    [sid, me],
  )
  ensure(s)
  return s
}
async function close(sid: number) {
  await run('UPDATE live_sessions SET ended_at=NOW() WHERE id=?', [sid])
  sockets.to(channel(sid)).emit('ended')
  sockets.in(channel(sid)).socketsLeave(channel(sid))
}
live.get('/', async (req, res) => {
  res.json(
    await rows(
      `SELECT l.*,u.username,pr.avatar FROM live_sessions l ${userJoin('l.user_id')} WHERE ${running} AND ${allowed(req.uid)} AND NOT EXISTS(SELECT 1 FROM live_bans WHERE session_id=l.id AND user_id=?)`,
      [req.uid],
    ),
  )
})
live.post('/', async (req, res) => {
  const title = text(100).parse(req.body.title)
  for (const s of await rows('SELECT id FROM live_sessions WHERE user_id=? AND ended_at IS NULL', [
    req.uid,
  ]))
    await close(s.id)
  const { insertId: sid } = await run('INSERT INTO live_sessions(user_id,title) VALUES(?,?)', [
    req.uid,
    title,
  ])
  for (const f of await rows('SELECT user_id FROM follows WHERE target_id=?', [req.uid]))
    background(notify(f.user_id, req.uid, 'started a live video', '/live/' + sid, '', 'live'))
  res.json({ id: sid })
})
live.get('/:id', async (req, res) => {
  const s = await admission(req.uid, id.parse(req.params.id))
  res.json({
    ...s,
    iceServers: JSON.parse(env.ICE_SERVERS || '[]'),
    comments: await rows(
      `SELECT c.*,u.username FROM live_comments c JOIN users u ON u.id=c.user_id WHERE c.session_id=? AND NOT ${blocked(req.uid)} ORDER BY c.id DESC LIMIT 50`,
      [s.id],
    ),
  })
})
live.post('/:id/:action', async (req, res) => {
  const sid = id.parse(req.params.id),
    s = await admission(req.uid, sid)
  ensure(s.user_id === req.uid || req.role, 403)
  if (req.params.action === 'end') await close(sid)
  else if (req.params.action === 'ban') {
    const uid = id.parse(req.body.user_id)
    ensure(uid !== s.user_id, 400)
    await run('INSERT IGNORE INTO live_bans(session_id,user_id) VALUES(?,?)', [sid, uid])
    for (const socket of await sockets.in(channel(sid)).fetchSockets())
      if (socket.data.uid === uid) {
        socket.emit('ended')
        sockets.to(channel(sid)).emit('left', socket.id)
        await socket.leave(channel(sid))
      }
  } else ensure(false, 400)
  res.json({ ok: true })
})
export async function initSockets(server: Http) {
  const io = (sockets = new Server(server, {
    maxHttpBufferSize: 128000,
    allowRequest: (req, cb) => cb(null, !req.headers.origin || req.headers.origin === origin),
  }))
  bind(io)
  const redis = env.REDIS_URL ? createClient({ url: env.REDIS_URL }) : null
  if (redis) {
    const sub = redis.duplicate()
    for (const c of [redis, sub]) c.on('error', () => log.warn('Redis error'))
    await Promise.all([redis.connect(), sub.connect()])
    io.adapter(createAdapter(redis, sub))
    registerCatalog(redis)
  }
  io.use(async (s, next) => {
    try {
      const token = s.handshake.headers.cookie?.match(/(?:^|;\s*)access=([^;]+)/)?.[1] || ''
      const a = verify(token)
      await active(a.uid, a.sid)
      Object.assign(s.data, a)
      next()
    } catch {
      next(new Error('Sign in'))
    }
  })
  io.on('connection', (s) => {
    const me = s.data.uid
    s.join(room(me))
    s.join('session:' + s.data.sid)
    let count = 0
    const limit = setInterval(() => {
      count = 0
    }, 5000)
    const expiry = setTimeout(() => s.disconnect(true), Math.max(1, s.data.exp * 1000 - Date.now()))
    function on(name: string, fn: (data: any) => Promise<void>) {
      s.on(name, async (data: any) => {
        try {
          if (++count > 80) return
          await active(me, s.data.sid)
          await fn(data)
        } catch {
          s.emit('denied', name)
        }
      })
    }
    on('typing', async (data) => {
      const cid = id.parse(data)
      await member(me, cid)
      for (const uid of await recipients(cid))
        if (uid !== me) signal(uid, 'typing', { id: cid, user_id: me })
    })
    on('presence', async (data) => {
      const cid = id.parse(data)
      await member(me, cid)
      const online = []
      for (const uid of await recipients(cid))
        if ((await io.in(room(uid)).fetchSockets()).length) online.push(uid)
      s.emit('online', { id: cid, online })
    })
    async function leave() {
      const sid = s.data.live
      if (!sid) return
      delete s.data.live
      await s.leave(channel(sid))
      io.to(channel(sid)).emit('left', s.id)
      io.to(channel(sid)).emit(
        'viewers',
        Math.max(0, (await io.in(channel(sid)).fetchSockets()).length - 1),
      )
    }
    on('leave', leave)
    on('watch', async (data) => {
      const sid = id.parse(data),
        l = await admission(me, sid)
      await leave()
      s.data.live = sid
      s.data.host = l.user_id === me
      await s.join(channel(sid))
      const peers = await io.in(channel(sid)).fetchSockets()
      if (s.data.host) {
        for (const p of peers) if (!p.data.host) s.emit('viewer', p.id)
      } else for (const p of peers) if (p.data.host) p.emit('viewer', s.id)
      io.to(channel(sid)).emit('viewers', Math.max(0, peers.length - 1))
    })
    on('heartbeat', async () => {
      if (s.data.host && s.data.live)
        await run(
          'UPDATE live_sessions SET heartbeat=NOW() WHERE id=? AND user_id=? AND ended_at IS NULL',
          [s.data.live, me],
        )
    })
    on('signal', async (d) => {
      const sid = id.parse(s.data.live)
      await admission(me, sid)
      const target = (await io.in(channel(sid)).fetchSockets()).find((p) => p.id === d.to)
      if (target && target.data.host !== s.data.host)
        target.emit('signal', { from: s.id, payload: d.payload })
    })
    on('liveChat', async (d) => {
      const sid = id.parse(s.data.live)
      await admission(me, sid)
      const body = text(500).parse(d.body)
      const u = await one('SELECT username FROM users WHERE id=?', [me])
      if (!d.reaction)
        await run('INSERT INTO live_comments(session_id,user_id,body) VALUES(?,?,?)', [sid, me, body])
      io.to(channel(sid)).emit('liveChat', {
        body,
        username: u!.username,
        user_id: me,
        reaction: !!d.reaction,
      })
    })
    s.on('disconnect', () => {
      clearInterval(limit)
      clearTimeout(expiry)
      background(leave())
    })
  })
}
