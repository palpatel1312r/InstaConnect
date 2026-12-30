import { chromium } from 'playwright'
import { parse } from 'dotenv'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const env = parse(readFileSync('backend/.env'))
const url = process.env.TEST_URL || 'http://localhost:' + env.PORT
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname) && env.NODE_ENV !== 'production')
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--disable-dev-shm-usage'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e)
})
page.on('response', (r) => {
  if (r.status() >= 400 && r.status() !== 401) console.warn(r.status(), r.url())
})
page.setDefaultTimeout(14000)
const snap = async (name) => {
  await page.waitForTimeout(600)
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/' + name + '.jpg', quality: 80 })
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  assert.ok(w[0] <= w[1] + 1, 'Horizontal overflow ' + name + ' ' + w)
  console.log('Checked', name)
}
try {
  await page.goto(url)
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  await snap('login')
  await page.locator('[name=login]').fill('alex')
  await page.locator('[name=password]').fill(env.SEED_PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.locator('.post .carousel img').first().waitFor()
  await snap('feed')
  await page.locator('.post button[aria-label="Comments"]').first().click()
  await page.getByPlaceholder('Write a comment…').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.rail .primary').click()
  await page.getByLabel('Upload media').setInputFiles('backend/seeds/photos/10.jpg')
  await page.locator('textarea[name=caption]').fill('Browser test • draft')
  await page.getByText('Save draft', { exact: true }).click()
  await page.waitForURL('**/library')
  await page.getByText('Drafts', { exact: true }).click()
  await page.getByText('Publish now').first().waitFor()
  await page.getByRole('button', { name: 'Delete', exact: true }).first().click()
  await page.waitForTimeout(400)
  await page.goto(url + '/settings')
  await page.getByText('Save profile').waitFor()
  await page.getByText('Switch to dark mode').click()
  await snap('settings')
  await page.getByText('Switch to light mode').click()
  await page.setViewportSize({ width: 820, height: 1024 })
  await page.goto(url + '/explore')
  await page.locator('.tile img').first().waitFor()
  await snap('tablet')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  await page.locator('.post').first().waitFor()
  await snap('phone')
  await page.locator('.bottom a[href="/messages"]').click()
  await page.getByLabel('New conversation').click()
  await page.getByPlaceholder('Find people').waitFor()
  await snap('newchat')
  await page.keyboard.press('Escape')
  await page.goto(url + '/u/maya')
  await page.locator('.profile').waitFor()
  await snap('profile')
  await page.goto(
    url + '/story/' + (await (await page.request.get(url + '/api/stories/feed')).json())[0].id,
  )
  await page.locator('.viewer').waitFor()
  await snap('story')
  await page.goto(url + '/admin')
  if ((await page.locator('.rail a[href="/admin"]').count()) || process.env.TEST_ADMIN) {
    await page.locator('.stats').waitFor()
    await snap('admin')
  }
  assert.equal(errors.length, 0)
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(0, 500))
  throw e
} finally {
  await browser.close()
}
