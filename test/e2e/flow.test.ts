import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it as base } from 'vitest'
import { confirm, fillCard, fillGift, fillPay, holdPay, launch, pickRegion, TEST_CARD } from './harness'
import type { Scenario } from './mock-store'

// 每条测试各开一个软件和一个模拟商店，互不影响，可以同时跑
const it = base.extend<{ open: (s: Scenario, env?: Record<string, string>) => ReturnType<typeof opened> }>({
  open: async ({}, use) => {
    const all: Awaited<ReturnType<typeof opened>>[] = []
    await use(async (s, env) => {
      const c = await opened(s, env)
      all.push(c)
      return c
    })
    await Promise.all(all.map((c) => c.close()))
  }
})
async function opened(scenario: Scenario, env?: Record<string, string>) {
  const c = await launch(scenario, env)
  return {
    ...c,
    heading: (name: string, timeout = 50_000) => c.page.getByRole('heading', { name }).waitFor({ timeout }).catch(async () => {
      throw new Error(`没有等到“${name}”，界面上是：${(await c.page.locator('.run').innerText().catch(() => '（不在运行页）')).replace(/\s+/g, ' ')}`)
    }),
    /** 主窗口可能被用户最小化，所以分别报告每个窗口 */
    visibleWindows: () => c.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => `${w.getTitle()} ${w.isVisible() ? '可见' : '隐藏'}${w.isMinimized() ? ' 最小化' : ''}`).sort()),
    async buy(amount: 25 | 50 | 100 | string = 50) {
      await fillGift(c.page, amount)
      await fillPay(c.page)
      await confirm(c.page)
    }
  }
}

describe.concurrent('完整下单流程', () => {
it.runIf(process.platform === 'darwin')('macOS：菜单里有复制粘贴和退出，品牌不被红绿灯按钮挡住', async ({ open, expect }) => {
  const { app, page } = await open('ok')
  const roles = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.flatMap((m) => m.submenu?.items.map((i) => i.role?.toLowerCase()) ?? []) ?? [])
  expect(roles).toEqual(expect.arrayContaining(['cut', 'copy', 'paste', 'selectall', 'quit', 'close']))
  const lights = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getWindowButtonPosition())
  const brand = await page.locator('.brand').boundingBox()
  expect(brand!.x).toBeGreaterThan(lights!.x + 60)
})

it('自定义面额从头走到订单号，后台完成，只下一次单，磁盘上没有卡号', async ({ open, expect }) => {
  const { buy, heading, visibleWindows, page, store, data } = await open('ok')
  await buy('30.5')
  await heading('正在买 $30.50')
  expect((await visibleWindows()).filter((w) => w.startsWith('Apple') && w.includes('可见'))).toEqual([])
  await heading('下单成功')
  await page.getByText('W1234567890').waitFor()
  expect(store.placed).toEqual([{ terms: 'true' }])
  expect(store.posts).toHaveLength(1)
  expect(store.posts[0]).toMatchObject({
    'card-number-input': TEST_CARD.number, 'expiration-input': '12/34', 'security-code-input': TEST_CARD.cvv,
    'form-field-countryCode': 'United States', 'form-field-lastName': 'Smith', 'form-field-firstName': 'John',
    'form-field-street': '1 Infinite Loop', 'form-field-postalCode': '95014', 'form-field-emailAddress': 'ming@example.com', 'form-field-fullDaytimePhone': '4085550100'
  })
  expect(store.address.calls).toEqual(['/'])
  await page.getByRole('button', { name: '查看订单' }).click()
  await page.getByText('到账了').click()
  await page.getByText('已到账').waitFor()
  const files = readdirSync(data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  for (const f of files) {
    let raw: Buffer
    try { raw = readFileSync(join(f.parentPath, f.name)) } catch { continue } // 被 Chromium 占用的锁文件
    expect(raw.includes(TEST_CARD.number), f.name).toBe(false)
    expect(raw.includes('Infinite Loop'), f.name).toBe(false)
  }
})

it('送人：留言送达，通知发给送礼的人；第二单也不用填地址，重新自动生成', async ({ open, expect }) => {
  const { heading, page, store } = await open('ok')
  await fillGift(page, 25, { message: '生日快乐' })
  await fillPay(page)
  await confirm(page)
  await heading('下单成功')
  expect(store.carts[0]).toMatchObject({ amount: '25', giftMsg: '生日快乐', toEmail: 'ming@example.com', fromEmail: 'wang@example.com' })
  expect(store.posts[0]).toMatchObject({ 'form-field-emailAddress': 'wang@example.com', 'form-field-zipLookupCityState': 'Cupertino, CA' })
  await page.getByRole('button', { name: '再买一张' }).click()
  await page.getByRole('button', { name: '填写付款信息' }).click()
  expect(await page.getByLabel('卡号', { exact: true }).inputValue()).toBe('')
  await fillPay(page)
  await confirm(page)
  await heading('下单成功')
  expect(store.placed).toHaveLength(2)
  expect(store.address.calls).toEqual(['/', '/'])
})

it('自动生成账单地址失败时保留卡信息并允许重试，核对弹窗也不展示地址', async ({ open, expect }) => {
  const { heading, page, store } = await open('ok')
  await fillGift(page, 50)
  await fillCard(page)
  store.address.fail = true
  await page.getByRole('button', { name: '核对订单' }).click()
  await page.getByRole('alert').filter({ hasText: '自动生成账单地址失败' }).waitFor()
  expect(store.placed).toHaveLength(0)
  expect(await page.getByLabel('卡号', { exact: true }).inputValue()).toBe(TEST_CARD.number)
  expect(await page.getByLabel('CVV').inputValue()).toBe(TEST_CARD.cvv)
  store.address.fail = false
  await page.getByRole('button', { name: '重试并核对订单' }).click()
  await page.getByRole('button', { name: /按住付款/ }).waitFor()
  expect(await page.locator('dialog dt', { hasText: '账单地址' }).count()).toBe(0)
  await holdPay(page)
  await heading('下单成功')
  expect(store.address.calls).toEqual(['/', '/'])
})

it('英国区：从邮箱簿选人，走英国网址，用英镑，不弹出任何页面', async ({ open, expect }) => {
  const { heading, page, store, visibleWindows } = await open('ok')
  await page.getByRole('button', { name: '邮箱', exact: true }).click()
  const add = async (group: string, name: string, email: string) => {
    const box = page.getByRole('region', { name: group })
    await box.getByRole('button', { name: '添加' }).click()
    await box.getByLabel('名字').fill(name)
    await box.getByLabel('邮箱', { exact: true }).fill(email)
    await box.getByRole('button', { name: '保存' }).click()
    await box.getByText(email).waitFor()
  }
  await add('我的邮箱', '老王', 'wang@example.com')
  await add('其他收件人', '小红', 'wrong@example.com')
  await page.getByRole('button', { name: '修改 wrong@example.com' }).click()
  await page.getByRole('region', { name: '其他收件人' }).getByLabel('邮箱', { exact: true }).fill('hong@example.com')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByText('wrong@example.com').waitFor({ state: 'detached' })
  await page.getByText('hong@example.com').click()
  expect(await page.getByLabel('收件人邮箱').inputValue()).toBe('hong@example.com')
  await page.getByRole('button', { name: /老王/ }).click()
  await pickRegion(page, '英国')
  await page.getByRole('radio', { name: '£25' }).check({ force: true })
  await page.getByRole('button', { name: '填写付款信息' }).click()
  await fillPay(page)
  await confirm(page)
  await heading('正在买 £25')
  await heading('下单成功')
  expect((await visibleWindows()).filter((w) => w.startsWith('Apple') && w.includes('可见'))).toEqual([])
  expect(store.carts[0]).toMatchObject({ amount: '25', toEmail: 'hong@example.com', fromEmail: 'wang@example.com' })
  expect(store.posts[0]).toMatchObject({ 'form-field-countryCode': 'United Kingdom', 'form-field-postalCode': 'SW1A 1AA', 'form-field-city': 'London' })
  expect(store.address.calls).toEqual(['/uk-address'])
  expect(store.visits.length).toBeGreaterThan(3)
  expect(store.visits.filter((v) => !v.startsWith('/uk/shop/'))).toEqual([])
  await page.getByRole('button', { name: '查看订单' }).click()
  await page.getByText(/英国区/).last().waitFor()
})

for (const [name, preset, base, path, expected] of [
  ['德国', '€25', '/de', '/de-address', { countryCode: 'Deutschland', lastName: 'Mueller', city: 'Berlin', postalCode: '10115', mobilePhone: '015123456789' }],
  ['日本', '¥5,000', '/jp', '/jp-address', { countryCode: '日本', firstName: '花子', lastName: '山田', state: '東京都', city: '千代田区', postalCode: '100-0001', mobilePhone: '09012345678' }],
  ['英国', '£100', '/uk', '/uk-address', { countryCode: 'United Kingdom', lastName: 'Smith', street: '10 Downing St', postalCode: 'SW1A 1AA', mobilePhone: '07400123456' }],
  ['加拿大', 'C$50', '/ca', '/ca-address', { countryCode: 'Canada', state: 'ON', postalCode: 'M5V 2T6', mobilePhoneAreaCode: '416', mobilePhone: '5550100' }]
] as [string, string, string, string, Record<string, string>][]) it(`${name}区：自动生成当地账单地址并填入，走当地网址和币种`, async ({ open, expect }) => {
  const { heading, page, store } = await open('ok')
  await pickRegion(page, name)
  await page.getByRole('radio', { name: preset, exact: true }).check({ force: true })
  await page.getByLabel('你的名字').fill('小明')
  await page.getByLabel('收卡邮箱').fill('ming@example.com')
  await page.getByRole('button', { name: '填写付款信息' }).click()
  await fillPay(page)
  await confirm(page)
  await heading('下单成功')
  expect(store.visits.every((v) => v.startsWith(`${base}/shop/`))).toBe(true)
  expect(store.address.calls).toEqual([path])
  expect(store.posts[0]).toMatchObject(Object.fromEntries(Object.entries(expected).map(([k, v]) => [`form-field-${k}`, v])))
  expect(store.placed).toHaveLength(1)
})

it('法国区自动生成法国账单地址；看不懂的拒绝提示按结果未知处理', async ({ open, expect }) => {
  const { heading, page, store } = await open('foreign-error')
  await pickRegion(page, '法国')
  await page.getByLabel('你的名字').fill('小明')
  await page.getByLabel('收卡邮箱').fill('ming@example.com')
  await page.getByRole('button', { name: '填写付款信息' }).click()
  await fillPay(page)
  await confirm(page)
  await heading('结果未知')
  await page.getByText('Une erreur est survenue').waitFor()
  expect(store.address.calls).toEqual(['/fr-address'])
  expect(store.posts[0]).toMatchObject({ 'form-field-countryCode': 'France', 'form-field-city': 'Paris', 'form-field-postalCode': '75001' })
  expect(store.placed).toHaveLength(1)
})

it('向 Apple 查订单：显示原文，送达后自动改成已到账；手动改回后不会被覆盖', async ({ open, expect }) => {
  const { buy, heading, page, store, visibleWindows } = await open('ok')
  await buy()
  await heading('下单成功')
  await page.getByRole('button', { name: '查看订单' }).click()
  const row = page.locator('.list li').first()
  const check = async (text: string) => {
    await row.getByRole('button', { name: '查一下' }).click()
    await row.getByText('正在向 Apple 查询').waitFor({ state: 'detached' })
    await row.getByText(text, { exact: true }).first().waitFor()
  }
  await row.getByText('还没向 Apple 查过').waitFor()
  await check('处理中（Processing）')
  await row.locator('.chip', { hasText: '已下单' }).waitFor()
  expect(store.lookups).toEqual([{ number: 'W1234567890', email: 'ming@example.com' }])
  // 官网若把所有阶段都列出来，只认标了当前的那个；没标就不猜
  store.tracking.status = 'Order Placed>Processing>*Preparing to Ship>Shipped>Delivered'
  await check('准备发送（Preparing to Ship）')
  store.tracking.status = 'Order Placed>Processing>Shipped>Delivered'
  await check('查到了订单，但没读出状态')
  await row.locator('.chip', { hasText: '已下单' }).waitFor()
  store.tracking.status = 'Delivered'
  await check('已送达（Delivered）')
  await row.locator('.chip', { hasText: '已到账' }).waitFor()
  await row.getByRole('button', { name: '改回已下单' }).click()
  await check('已送达（Delivered）')
  await row.locator('.chip', { hasText: '已下单' }).waitFor()
  store.tracking.status = ''
  await check('官网暂时查不到这一单')
  expect((await visibleWindows()).filter((w) => w.startsWith('Apple') && w.includes('可见'))).toEqual([])
  expect(store.placed).toHaveLength(1)
})

it('软件开着时自动查订单，被取消会自己标出来', async ({ open }) => {
  const { buy, heading, page, store } = await open('ok', { GIFTLANE_TEST_LIMITS: '{"step":9000,"confirm":4000,"track":1500}' })
  store.tracking.status = 'Canceled'
  await buy()
  await heading('下单成功')
  await page.getByRole('button', { name: '查看订单' }).click()
  await page.locator('.list .chip', { hasText: '被取消' }).waitFor()
})

it('连续失败两次，日志各存一份，里面没有卡号、邮箱和地址', async ({ open, expect }) => {
  const { buy, heading, page, data } = await open('no-total')
  await buy()
  await heading('没有买成')
  await page.getByRole('button', { name: '返回' }).click()
  await fillCard(page)
  await confirm(page)
  await heading('没有买成')
  const logs = () => { try { return readdirSync(join(data, 'logs')) } catch { return [] } }
  await expect.poll(() => logs().length).toBe(2)
  for (const f of logs()) {
    const log = readFileSync(join(data, 'logs', f), 'utf8')
    expect(log).toContain('停止原因: mismatch')
    expect(log).toContain('步骤 place')
    expect(log).toContain('点过下单: 否')
    expect(log).toContain('rs-summary-total')
    for (const secret of [TEST_CARD.number, 'ming@example.com', 'Ceshi', 'Zhang', '13800000000']) expect(log.includes(secret), secret).toBe(false)
  }
})

it('保存卡号：默认不存；勾选后重开还在，CVV 不存；取消勾选马上删除', async ({ open, expect }) => {
  const { page, data } = await open('ok')
  const cardBox = page.getByLabel('卡号', { exact: true })
  const onDisk = () => readdirSync(data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).some((f) => { try { return readFileSync(join(f.parentPath, f.name)).includes(TEST_CARD.number) } catch { return false } })
  const saved = () => page.evaluate(() => window.giftlane.loadCard())
  await fillGift(page, 25)
  await fillCard(page)
  const keep = page.getByRole('checkbox', { name: '保存卡号和有效期' })
  expect(await keep.isChecked()).toBe(false)
  await page.getByRole('button', { name: '核对订单' }).click()
  await page.getByRole('button', { name: '返回修改' }).click()
  await page.locator('dialog').waitFor({ state: 'detached' }) // 弹窗收起前会挡住后面的点击
  expect(await saved()).toBeNull()
  await keep.check({ force: true })
  await page.getByRole('button', { name: '核对订单' }).click()
  await page.getByRole('button', { name: '返回修改' }).click()
  await page.locator('dialog').waitFor({ state: 'detached' }) // 弹窗收起前会挡住后面的点击
  expect(await saved()).toEqual({ number: TEST_CARD.number, expiry: TEST_CARD.expiry })
  expect(onDisk()).toBe(false)
  // 重新载入界面，相当于重开软件
  await page.reload()
  await fillGift(page, 25)
  expect([await cardBox.inputValue(), await page.getByLabel('有效期（月年）').inputValue(), await page.getByLabel('CVV').inputValue()]).toEqual([TEST_CARD.number, TEST_CARD.expiry, ''])
  // 眼睛只管卡号和有效期，左边卡片同步
  const types = () => Promise.all([cardBox, page.getByLabel('有效期（月年）'), page.getByLabel('CVV')].map((b) => b.getAttribute('type')))
  expect(await types()).toEqual(['password', 'password', 'password'])
  expect(await page.locator('.pan').count()).toBe(0)
  await page.getByLabel('CVV').fill('737')
  await page.getByRole('button', { name: '显示卡片信息' }).click()
  expect(await types()).toEqual(['text', 'text', 'password'])
  await expect.poll(async () => (await page.locator('.face.back').innerText()).replace(/\s/g, '')).toContain('4242424242424242')
  expect((await page.locator('.face.back').innerText()).replace(/\s/g, '')).toContain('12/34')
  expect((await page.locator('.face.back').innerText()).replace(/\s/g, '')).not.toContain('737')
  await page.getByRole('button', { name: '隐藏卡片信息' }).click()
  await page.locator('.pan').waitFor({ state: 'detached' })
  await keep.uncheck({ force: true })
  await expect.poll(saved).toBeNull()
})

it('银行拒绝：说明原因，不重试', async ({ open, expect }) => {
  const { buy, heading, page, store } = await open('declined')
  await buy()
  await heading('付款被拒绝')
  await page.getByText(/card was declined/).waitFor()
  await page.waitForTimeout(1500)
  expect(store.placed).toHaveLength(1)
})

for (const scenario of ['bounced', 'bounced-text'] as const) {
it(`${scenario}：付款后退回填卡页，提示付款没有通过，不重试`, async ({ open, expect }) => {
  const { buy, heading, page, store } = await open(scenario, { GIFTLANE_TEST_LIMITS: '{"step":9000,"confirm":15000}' })
  await buy()
  await heading('付款被拒绝')
  await page.getByText(/可能是余额不足/).waitFor()
  expect(await page.getByText(/could not be authorized/).count()).toBe(scenario === 'bounced-text' ? 1 : 0)
  expect(store.placed).toHaveLength(1)
})
}

it('点了下单但没结果：标为未知，不重试，下次购买时提醒', async ({ open, expect }) => {
  const { buy, heading, page, store } = await open('silent')
  await buy()
  await heading('结果未知')
  expect(store.placed).toHaveLength(1)
  await page.getByRole('button', { name: '查看订单' }).click()
  await page.getByText('结果未知').first().waitFor()
  await page.getByRole('button', { name: '买礼品卡' }).click()
  await page.getByRole('button', { name: '填写付款信息' }).click()
  await fillCard(page)
  await page.getByRole('button', { name: '核对订单' }).click()
  await page.getByText(/结果未知，可能已经扣款/).waitFor()
})

for (const [scenario, reason] of [
  ['wrong-total', /订单总额是 \$55/],
  ['no-total', /核对页上读不到订单总额/],
  ['bag-mismatch', /不是一张礼品卡/],
  ['bad-card', /Enter a valid card number/],
  ['layout-changed', /没有找到礼品卡选项/]
] as [Scenario, RegExp][]) it(`${scenario}：下单前停下，绝不点下单`, async ({ open, expect }) => {
  const { buy, heading, page, store } = await open(scenario)
  await buy()
  await heading('没有买成')
  await page.getByText(reason).waitFor()
  expect(store.placed).toHaveLength(0)
})

for (const scenario of ['bank-frame', 'bank-redirect'] as Scenario[]) it(`${scenario}：弹出页面给用户验证，完成后自动继续`, async ({ open, expect }) => {
  const { buy, heading, visibleWindows, store } = await open(scenario)
  await buy()
  await heading('银行需要你验证')
  expect(await visibleWindows()).toContain('Apple 官网 可见')
  await heading('下单成功')
  expect((await visibleWindows()).filter((w) => w.startsWith('Apple') && w.includes('可见'))).toEqual([])
  expect(store.placed).toHaveLength(1)
})

it('Apple 退回表单：先问用户，选重新填写才继续', async ({ open, expect }) => {
  const { buy, heading, page, store } = await open('refused-once')
  await buy()
  await heading('Apple 退回了表单')
  await page.waitForTimeout(1500)
  expect(store.carts).toHaveLength(0)
  await page.getByRole('button', { name: '重新填写' }).click()
  await heading('下单成功')
  expect(store.placed).toHaveLength(1)
})

it('Apple 退回表单：选停止就结束', async ({ open, expect }) => {
  const { buy, heading, page, store } = await open('refused')
  await buy()
  await heading('Apple 退回了表单')
  await page.getByRole('button', { name: '停止' }).click()
  await heading('没有买成')
  expect(store.placed).toHaveLength(0)
})

it('下单前可以停止', async ({ open, expect }) => {
  const { buy, heading, page, store } = await open('ok')
  await buy()
  await page.getByRole('button', { name: '停止' }).click()
  await heading('没有买成')
  expect(store.placed).toHaveLength(0)
})
})
