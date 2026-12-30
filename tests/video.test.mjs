import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { parse } from 'dotenv'
import { randomBytes } from 'node:crypto'
const env = parse(readFileSync('backend/.env'))
test('Real video, poster and optional HLS', { skip: !process.env.TEST_VIDEO }, async () => {
  assert.notEqual(env.NODE_ENV, 'production')
  const base = 'http://127.0.0.1:' + env.PORT + '/api/'
  const password = randomBytes(16).toString('hex'),
    username = 'film_' + password.slice(0, 8)
  const headers = { 'X-InstaConnect': '1', 'Content-Type': 'application/json' }
  const res = await fetch(base + 'auth/register', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      username,
      password,
      email: username + '@demo.invalid',
      full_name: 'Video Test',
    }),
  })
  assert.ok(res.ok)
  const cookie = res.headers
    .getSetCookie()
    .map((v) => v.split(';')[0])
    .join('; ')
  try {
    const file = execFileSync(env.FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x480:rate=24',
      '-t',
      '1',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ])
    const form = new FormData()
    form.set('files', new Blob([file], { type: 'video/mp4' }), 'test.mp4')
    const upload = await fetch(base + 'reels', {
      method: 'POST',
      headers: { cookie, 'X-InstaConnect': '1' },
      body: form,
    })
    const body = await upload.json()
    assert.equal(upload.status, 201, JSON.stringify(body))
    const { media } = await (await fetch(base + 'posts/' + body.id, { headers: { cookie } })).json()
    const m = media[0]
    for (const f of [
      m.file,
      m.poster,
      ...(env.ENABLE_HLS === 'true'
        ? ['_index.m3u8', '_hi.m3u8', '_lo0000.ts'].map((k) => m.file.replace('.mp4', k))
        : []),
    ]) {
      const reply = await fetch(base + 'media/' + f, { headers: { cookie } })
      assert.equal(reply.status, 200, f)
      assert.ok((await reply.arrayBuffer()).byteLength)
    }
  } finally {
    await fetch(base + 'auth/security/delete', {
      method: 'POST',
      headers: { ...headers, cookie },
      body: JSON.stringify({ current: password }),
    })
  }
})
