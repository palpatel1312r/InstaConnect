import { chromium } from 'playwright'
import { parse } from 'dotenv'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const env = parse(readFileSync('backend/.env'))
const base = process.env.TEST_URL || 'http://localhost:' + env.PORT
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname) && env.NODE_ENV !== 'production')
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    '--allow-loopback-in-peer-connection',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-dev-shm-usage',
  ],
})
const pageErrors = []
async function account(login) {
  const p = await browser.newPage({ permissions: ['camera', 'microphone'] })
  p.setDefaultTimeout(15000)
  if (process.env.TRACE_RTC) {
    p.on('websocket', (ws) => {
      for (const e of ['framereceived', 'framesent'])
        ws.on(e, (f) => console.log(login, e, String(f.payload).split(',')[0].slice(0, 30)))
    })
    p.on('console', (m) => console.log(login, m.text().slice(0, 120)))
    await p.addInitScript(() => {
      const PC = window.RTCPeerConnection
      window.RTCPeerConnection = class extends PC {
        constructor(...cfg) {
          super(...cfg)
          for (const k of [
            'icegatheringstatechange',
            'connectionstatechange',
            'track',
            'icecandidate',
            'signalingstatechange',
          ])
            this.addEventListener(k, (e) =>
              console.log(k, this.connectionState, this.signalingState, e.candidate?.type || ''),
            )
        }
      }
    })
  }
  p.on('pageerror', (e) => pageErrors.push(e.message))
  const r = await p.request.post(base + '/api/auth/login', {
    headers: { 'X-InstaConnect': '1' },
    data: { login, password: env.SEED_PASSWORD },
  })
  assert.ok(r.ok(), 'Login failed. Run npm run seed on a clean test DB.')
  return p
}
try {
  const host = await account('maya'),
    viewer = await account('alex')
  await host.goto(base + '/live')
  await host.getByRole('button', { name: 'Go live', exact: true }).click()
  await host.getByLabel('Live title').fill('Studio visit')
  await host.getByText('Start live', { exact: true }).click()
  await host.waitForURL(/\/live\/\d+$/)
  await host.waitForFunction(() => document.querySelector('.broadcast')?.videoWidth > 0)
  console.log('Camera started')
  await viewer.goto(host.url())
  await viewer.waitForFunction(() => document.querySelector('.broadcast')?.videoWidth > 0)
  console.log('Remote video received')
  await viewer.getByPlaceholder('Say something…').fill('Great to be here')
  await viewer.getByPlaceholder('Say something…').press('Enter')
  await host.getByText('Great to be here').waitFor()
  await host.getByText('End live', { exact: true }).click()
  await viewer.waitForURL(base + '/')
  assert.deepEqual(pageErrors, [])
  console.log('Live chat and ending confirmed')
} finally {
  await browser.close()
}
