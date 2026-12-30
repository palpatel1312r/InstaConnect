import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { io } from 'socket.io-client'
import { TOTP } from 'otpauth'
import { parse } from 'dotenv'
const env = parse(readFileSync('backend/.env'))
const origin = process.env.TEST_URL || 'http://127.0.0.1:' + env.PORT
assert.ok(
  ['localhost', '127.0.0.1'].includes(new URL(origin).hostname) && env.NODE_ENV !== 'production',
  'Use a local test instance',
)
const password = randomBytes(16).toString('hex')
function client() {
  const cookies = new Map()
  const header = () => [...cookies].map(([k, v]) => k + '=' + v).join('; ')
  const call = async (path, method = 'GET', body, expected = 200) => {
    const form = body instanceof FormData
    const res = await fetch(origin + '/api/' + path, {
      method,
      headers: {
        cookie: header(),
        'X-InstaConnect': '1',
        ...(!form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: form ? body : JSON.stringify(body),
    })
    for (const h of res.headers.getSetCookie()) {
      const [k, v] = h.split(';')[0].split('=')
      cookies.set(k, v)
    }
    const data = res.headers.get('content-type')?.includes('json')
      ? await res.json()
      : await res.arrayBuffer()
    assert.equal(res.status, expected, method + ' ' + path + ' ' + JSON.stringify(data).slice(0, 200))
    return data
  }
  call.post = (path, body = {}, status) => call(path, 'POST', body, status)
  call.jar = header
  return call
}
const name = () => 'test_' + randomBytes(6).toString('hex')
const photo = (caption, fields = {}) => {
  const f = new FormData()
  f.set(
    'files',
    new Blob([readFileSync('backend/seeds/photos/10.jpg')], { type: 'image/jpeg' }),
    'a.jpg',
  )
  f.set('caption', caption)
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
const prefs = { private: true, messages: true, social: true, live: true, email_news: false }
test('InstaConnect with isolated users', async (t) => {
  const a = client(),
    b = client(),
    c = client(),
    names = [name(), name(), name()]
  const accounts = []
  t.after(async () => {
    for (const [x] of accounts)
      await x.post('auth/security/delete', { current: password }).catch(() => {})
  })
  await t.test('Registration, login, CSRF, session rotation and role check', async () => {
    for (const [i, x] of [a, b, c].entries()) {
      const user = await x.post('auth/register', {
        username: names[i],
        password,
        email: names[i] + '@example.invalid',
        full_name: 'Test ' + i,
      })
      accounts.push([x, user.id])
      assert.equal((await x('auth/me')).id, user.id)
    }
    await a.post('auth/logout')
    await a('auth/me', 'GET', undefined, 401)
    await a.post('auth/login', { login: names[0], password })
    const before = a.jar()
    await a.post('auth/refresh')
    assert.notEqual(before, a.jar())
    await a('admin/dashboard', 'GET', undefined, 403)
    assert.equal((await fetch(origin + '/api/auth/logout', { method: 'POST' })).status, 403)
    const setup = await a.post('auth/security/setup', { current: password })
    const code = new TOTP({ secret: setup.secret }).generate()
    await a.post('auth/security/enable', { current: password, code })
    await client().post('auth/login', { login: names[0], password }, 403)
    await a.post('auth/security/disable', { current: password, code })
  })
  const [[, alice], [, bob], [, carol]] = accounts
  let p, file
  await t.test('Private feed, protected media, pending request and approval', async () => {
    await a('users/settings', 'PUT', prefs)
    await a('users/profile', 'PUT', {
      username: names[0],
      full_name: 'Alice',
      bio: 'hi',
      website: '',
      kind: 'creator',
    })
    p = (await a.post('posts', photo('hello #testtag @' + names[1]), 201)).id
    file = (await a('posts/' + p)).media[0].file
    await b('media/' + file, 'GET', undefined, 404)
    await b.post('users/' + alice + '/follow')
    assert.equal((await a('users/requests'))[0].id, bob)
    await b('posts/' + p, 'GET', undefined, 404)
    await a.post('users/' + bob + '/accept')
    assert.ok((await b('media/' + file)).byteLength)
    assert.ok((await b('posts/feed?mode=following')).some((x) => x.id === p))
    assert.equal(
      (await b('posts/feed?q=%23testtag')).some((x) => x.id === p),
      true,
    )
    assert.ok((await b('posts/feed?q=hello')).some((x) => x.id === p))
  })
  await t.test('Engagement, comments, bookmarks, creator metrics and trash', async () => {
    await b.post('posts/' + p + '/like')
    await b.post('posts/' + p + '/view')
    await b.post('posts/' + p + '/collect', { name: 'List' })
    assert.equal((await b('posts/feed?mode=saved'))[0].id, p)
    const { id } = await b.post('posts/' + p + '/comments', { body: 'Good' })
    await a.post('posts/' + p + '/comments', { body: 'Thanks', parent_id: id })
    await a.post('posts/comments/' + id + '/like')
    assert.equal((await a('posts/' + p + '/comments')).length, 2)
    assert.equal((await a('posts/insights'))[0].likes, 1)
    await b('posts/' + p, 'DELETE', undefined, 404)
    await a('posts/' + p, 'DELETE')
    await b('media/' + file, 'GET', undefined, 404)
    await a.post('posts/' + p + '/restore')
    await a('posts/' + p, 'PUT', { caption: 'Updated #hello', location: 'Surat' })
    assert.ok((await a('posts/discover')).categories.length > 0)
    const d = (await a.post('posts', photo('draft', { draft: '1' }), 201)).id
    await b('posts/' + d, 'GET', undefined, 404)
    await a.post('posts/' + d + '/publish')
    await b('posts/' + d)
  })
  await t.test('Stories, Close Friends, highlights, reactions and notes', async () => {
    const { id } = await a.post('stories', photo('hey', { close_only: '1' }))
    await b('stories/' + id, 'GET', undefined, 404)
    await a.post('users/' + bob + '/close_friends')
    await b.post('stories/' + id + '/react', { reaction: '❤️' })
    assert.equal((await a('stories/' + id + '/views')).length, 1)
    await a.post('stories/' + id + '/highlight', { name: 'Trip' })
    assert.equal((await b('users/' + names[0])).highlights[0].story_id, id)
    await a.post('stories/notes', { body: 'New note' })
    assert.equal((await b('stories/notes'))[0].body, 'New note')
  })
  await t.test('Socket.IO, DM requests, private attachments, group permissions', async (t) => {
    const socket = io(origin, {
      transports: ['websocket'],
      extraHeaders: { Cookie: b.jar() },
      reconnection: false,
    })
    t.after(() => socket.close())
    await new Promise((ok, fail) => {
      socket.once('connect', ok)
      socket.once('connect_error', fail)
    })
    const received = new Promise((ok) => socket.once('inbox', ok))
    const { id } = await a.post('messages/conversations', { members: [bob] })
    await received
    const msg = await a.post('messages/' + id, photo('attachment'))
    const list = await b('messages/' + id)
    await c('messages/' + id, 'GET', undefined, 403)
    await c('media/' + list[0].file, 'GET', undefined, 404)
    await b.post('messages/item/' + msg.id + '/react', { reaction: '👍' })
    await a.post('messages/item/' + msg.id + '/unsend')
    assert.equal((await b('messages/' + id)).length, 0)
    const group = await a.post('messages/conversations', { members: [bob, carol], title: 'Team' })
    await c('messages/' + group.id, 'GET', undefined, 403)
    await c.post('messages/conversations/' + group.id + '/accept')
    await c.post('messages/conversations/' + group.id + '/remove', { user_id: bob }, 403)
    await a.post('messages/conversations/' + group.id + '/remove', { user_id: carol })
    await c('messages/' + group.id, 'GET', undefined, 403)
  })
  await t.test('Activity, live visibility, bans and blocks', async () => {
    const { id } = await a.post('live', { title: 'Test stream' })
    await b('live/' + id)
    await c('live/' + id, 'GET', undefined, 404)
    await a.post('live/' + id + '/ban', { user_id: bob })
    await b('live/' + id, 'GET', undefined, 404)
    await a.post('live/' + id + '/end')
    await b.post('reports', { kind: 'post', target_id: p, reason: 'Test report' })
    await b('notifications/read-all', 'PUT', {})
    await a.post('users/' + bob + '/blocks')
    await b('media/' + file, 'GET', undefined, 404)
    assert.equal((await b('messages/conversations')).length, 0)
  })
})
