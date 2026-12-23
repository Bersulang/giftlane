import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { mockStore, type Scenario } from './mock-store'

const root = resolve(import.meta.dirname, '../..')

export async function launch(scenario: Scenario, env: Record<string, string> = {}) {
  const store = await mockStore(scenario)
  const data = mkdtempSync(join(tmpdir(), 'giftlane-e2e-'))
  const app: ElectronApplication = await _electron.launch({
    executablePath: process.env.GIFTLANE_ELECTRON ?? (createRequire(import.meta.url)('electron') as string),
    args: [root],
    env: { ...(process.env as Record<string, string>), GIFTLANE_TEST_ORIGIN: store.origin, GIFTLANE_TEST_DATA: data, GIFTLANE_TEST_ADDRESS_API: `${store.origin}/address`, GIFTLANE_TEST_LIMITS: '{"step":9000,"confirm":4000}', ...env }
  })
  const page = await app.firstWindow()
  await page.waitForSelector('h1')
  return {
    app, page, store, data,
    async close() {
      await app.close()
      await store.close()
      rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

/** Stripe 公布的测试卡号，只发给本机的模拟商店 */
export const TEST_CARD = { number: '4242424242424242', expiry: '1234', cvv: '737' }

export async function fillGift(page: Page, amount: 25 | 50 | 100 | string = 50, other?: { message: string }) {
  if (typeof amount === 'number') await page.getByRole('radio', { name: `$${amount}`, exact: true }).check({ force: true })
  else {
    await page.getByText('其他金额').click()
    await page.getByLabel('金额（$）').fill(amount)
  }
  if (other) await page.getByText('送给别人').click()
  await page.getByLabel(other ? '收件人名字' : '你的名字').fill('小明')
  await page.getByLabel(other ? '收件人邮箱' : '收卡邮箱').fill('ming@example.com')
  if (other) {
    await page.getByLabel('你的名字').fill('老王')
    await page.getByLabel('你的邮箱').fill('wang@example.com')
    await page.getByLabel('留言（可以不写）').fill(other.message)
  }
  await page.getByRole('button', { name: '填写付款信息' }).click()
}

export async function fillCard(page: Page) {
  await page.getByLabel('卡号', { exact: true }).fill(TEST_CARD.number)
  await page.getByLabel('有效期（月年）').fill(TEST_CARD.expiry)
  await page.getByLabel('CVV').fill(TEST_CARD.cvv)
}

export async function fillPay(page: Page) {
  await fillCard(page)
  // 付款页不再出现任何地址输入框
  if (await page.getByLabel('街道和门牌号').count() || await page.getByLabel('街道').count() || await page.getByLabel('姓', { exact: true }).count()) {
    throw new Error('付款页仍然显示了地址输入框')
  }
}

export async function holdPay(page: Page) {
  const hold = page.getByRole('button', { name: /按住付款/ })
  await hold.waitFor({ timeout: 10_000 }).catch(async () => {
    throw new Error(`没有等到核对弹窗，页面是：${(await page.locator('body').innerText()).replace(/\s+/g, ' ')}`)
  })
  await page.waitForTimeout(500)
  // 测试窗口会显示在桌面上，真实鼠标扫过时会打断“按住”，和用户自己松手一样。被打断就重新按，最多五次。
  for (let i = 0; ; i++) {
    await hold.hover()
    await page.mouse.down()
    const done = await hold.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false)
    await page.mouse.up()
    if (done) return
    if (i === 4) throw new Error('按住付款一直没有完成')
  }
}

export async function confirm(page: Page) {
  await page.getByRole('button', { name: '核对订单' }).click()
  await holdPay(page)
}

/** 展开地区列表并选一个 */
export async function pickRegion(page: Page, name: string) {
  await page.getByRole('button', { name: /^地区：/ }).click()
  await page.locator('.region-list label', { hasText: new RegExp(`^${name}$`) }).click()
  await page.locator('.region-list').waitFor({ state: 'detached' })
}
