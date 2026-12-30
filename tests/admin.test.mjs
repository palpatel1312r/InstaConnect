import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'dotenv'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
const env = parse(readFileSync('backend/.env'))
test(
  'Staff permissions, verification, report resolution and suspension',
  { skip: !process.env.TEST_ADMIN },
  async () => {
    assert.notEqual(env.NODE_ENV, 'production')
    const base = 'http://127.0.0.1:' + env.PORT + '/api/'
    function session() {
      let cookie = ''
      return async (path, data, expected = 200, method = data ? 'POST' : 'GET') => {
        const r = await fetch(base + path, {
          method,
          headers: { cookie, 'X-InstaConnect': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        if (r.headers.getSetCookie().length)
          cookie = r.headers
            .getSetCookie()
            .map((h) => h.split(';')[0])
            .join('; ')
        assert.equal(r.status, expected, path)
        return r.json()
      }
    }
    const admin = session(),
      user = session(),
      username = 'qa_' + randomBytes(8).toString('hex'),
      password = randomBytes(14).toString('hex')
    const a = await admin('auth/login', { login: 'alex', password: env.SEED_PASSWORD })
    await admin('admin/dashboard')
    const { id } = await user('auth/register', {
      username,
      full_name: 'Test',
      email: username + '@example.invalid',
      password,
    })
    try {
      await admin('admin/action', { action: 'verify', id })
      assert.equal((await user('auth/me')).verified, 1)
      await user('reports', { kind: 'user', target_id: a.id, reason: 'Test item' })
      const r = (await admin('admin/reports')).find((r) => r.user_id === id)
      await admin('admin/reports/' + r.id, { action: 'Closed test item' }, 200, 'PUT')
      await admin('admin/action', { action: 'role', id, value: 'moderator' })
      await user('admin/dashboard')
      await user('admin/action', { action: 'setting', name: 'registration', value: 'off' }, 403)
      await admin('admin/action', { action: 'state', id, value: 'suspended' })
      await user('auth/me', undefined, 401, 'GET')
    } finally {
      await admin('admin/action', { action: 'state', id, value: 'active' })
      await user('auth/login', { login: username, password })
      await user('auth/security/delete', { current: password })
      await admin('auth/logout', {})
    }
  },
)
