import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import { db, env, origin, production, log, one, run } from './config/db.js'
import { auth, ensure, errors } from './middleware/core.js'
import { media } from './services/media.js'
import { background } from './services/notify.js'
import account from './routes/auth.js'
import users from './routes/users.js'
import posts from './routes/posts.js'
import stories from './routes/stories.js'
import messages from './routes/messages.js'
import activity from './routes/activity.js'
import admin from './routes/admin.js'
import live, { initSockets } from './sockets/live.js'
const app = express(),
  server = createServer(app)
if (Number(env.TRUST_PROXY)) app.set('trust proxy', Number(env.TRUST_PROXY))
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'", 'https://accounts.google.com'],
        'frame-src': ['https://accounts.google.com'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://accounts.google.com'],
        'connect-src': ["'self'", 'https://accounts.google.com'],
        'media-src': ["'self'", 'blob:'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'worker-src': ["'self'", 'blob:'],
        'upgrade-insecure-requests': production ? [] : null,
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }),
)
const allowedOrigin = (o?: string) =>
  !o ||
  o === origin ||
  o === 'https://instaconnect-palpatel1312rs-projects.vercel.app' ||
  /^https:\/\/instaconnect-[a-z0-9]+-palpatel1312rs-projects\.vercel\.app$/.test(o)
app.use(
  cors({ origin: (o, cb) => cb(null, allowedOrigin(o)), credentials: true }),
  cookieParser(),
  express.json({ limit: '64kb' }),
)
app.get('/health', async (req, res) => {
  await one('SELECT 1 FROM users LIMIT 1')
  res.json({ ok: true })
})
app.use(
  '/api',
  rateLimit({
    windowMs: 60000,
    limit: 1000,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.method === 'GET' && req.path.startsWith('/media/'),
    message: { error: 'Too many requests, please slow down and try again.' },
  }),
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method))
      ensure(
        req.get('X-InstaConnect') === '1' && allowedOrigin(req.get('Origin')),
        403,
        'Origin or CSRF header invalid',
      )
    next()
  },
)
app.use('/api/auth', account)
app.use('/api', auth)
app.get('/api/media/:file', media)
app.use('/api/users', users)
app.use(['/api/posts', '/api/reels'], posts)
app.use('/api/stories', stories)
app.use('/api/messages', messages)
app.use('/api/live', live)
app.use('/api/admin', admin)
app.use('/api', activity)
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Unknown endpoint' })
})
const web = resolve('../frontend/dist')
if (existsSync(web)) {
  app.use(express.static(web))
  app.get('/{*path}', (req, res) => res.sendFile(resolve(web, 'index.html')))
}
app.use(errors)
await one('SELECT 1 FROM users LIMIT 1')
await initSockets(server)
const maintenance = setInterval(() => {
  background(run('DELETE FROM tokens WHERE expires<NOW()'))
  background(
    run(
      'DELETE FROM stories WHERE expires<=NOW() AND NOT EXISTS(SELECT 1 FROM story_highlight_items h WHERE h.story_id=stories.id) LIMIT 100',
    ),
  )
  background(run('DELETE FROM notes WHERE expires<=NOW() LIMIT 100'))
  background(run('DELETE FROM posts WHERE deleted_at<NOW()-INTERVAL 30 DAY LIMIT 100'))
  background(run('DELETE FROM user_devices WHERE created_at<NOW()-INTERVAL 40 DAY LIMIT 200'))
  background(
    run(
      'UPDATE live_sessions SET ended_at=NOW() WHERE ended_at IS NULL AND heartbeat<NOW()-INTERVAL 70 SECOND',
    ),
  )
}, 60000)
server.listen(Number(env.PORT || 4100), '0.0.0.0', () =>
  log.info({ port: env.PORT || 4100 }, 'InstaConnect ready'),
)
process.on('SIGTERM', () => {
  clearInterval(maintenance)
  server.close()
  void db.end().finally(() => process.exit(0))
})
