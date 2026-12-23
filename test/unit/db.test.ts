import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Store } from '../../src/main/db'
import { saveStop, scrub } from '../../src/main/log'
import type { OrderInput } from '../../src/shared/types'

const vault = { encrypt: (t: string) => Buffer.from(t).map((b) => b ^ 0x5a) as Buffer, decrypt: (b: Buffer) => Buffer.from(b.map((x) => x ^ 0x5a)).toString() }
const values = { lastName: 'Zhang', firstName: 'San', state: 'Shanghai', city: 'Shanghai', street: 'Secret Lu 1', fullDaytimePhone: '13800000000' }
const billing = { form: 'CN' as const, values }
const order: OrderInput = { region: 'uk', amount: 25, toName: '小明', toEmail: 'a@b.co', fromName: '我', fromEmail: 'me@b.co', message: '', contactEmail: 'me@b.co', billing }

let dir: string
let store: Store
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'giftlane-db-'))
  store = new Store(join(dir, 't.db'), vault)
})
afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

it('每种账单地址各存一份，加密落盘，可以单独删除', () => {
  store.saveAddress('CN', values)
  store.saveAddress('de', { city: 'Berlin' })
  expect(store.loadAddresses()).toEqual({ CN: values, de: { city: 'Berlin' } })
  store.close()
  expect(readFileSync(join(dir, 't.db')).includes('Secret Lu')).toBe(false)
  store = new Store(join(dir, 't.db'), vault)
  store.saveAddress('CN', null)
  expect(store.loadAddresses()).toEqual({ de: { city: 'Berlin' } })
})

it('旧版订单表升级后，订单还在，也能记下 Apple 的状态', () => {
  const id = store.createOrder(order, 'Visa')
  store.updateOrder(id, 'placed', { orderNumber: 'W1' })
  store.close()
  const db = new DatabaseSync(join(dir, 't.db'))
  db.exec('ALTER TABLE orders DROP COLUMN apple_status; ALTER TABLE orders DROP COLUMN checked_at')
  db.close()
  store = new Store(join(dir, 't.db'), vault)
  expect(store.listOrders()[0]).toMatchObject({ orderNumber: 'W1', status: 'placed', appleStatus: null, checkedAt: null })
  store.noteOrder(id, 'Processing')
  expect(store.listOrders()[0]).toMatchObject({ status: 'placed', appleStatus: 'Processing' })
  store.noteOrder(id, 'Delivered', 'delivered')
  expect(store.listOrders()[0]).toMatchObject({ status: 'delivered', appleStatus: 'Delivered' })
})

it('0.1.0 存下的地址升级后还在', () => {
  store.close()
  const db = new DatabaseSync(join(dir, 't.db'))
  db.exec('CREATE TABLE billing (id INTEGER PRIMARY KEY, data BLOB NOT NULL)')
  db.prepare('INSERT INTO billing VALUES (1, ?)').run(vault.encrypt(JSON.stringify({ country: 'CN', lastName: 'Zhang', firstName: 'San', state: 'Shanghai', city: 'Shanghai', district: '', street: 'Secret Lu 1', street2: '', zip: '', phone: '13800000000' })))
  db.close()
  store = new Store(join(dir, 't.db'), vault)
  expect(store.loadAddresses()).toEqual({ CN: { ...values, district: '', street2: '' } })
})

it('保存卡号：加密落盘，多传的 CVV 也不会存，可以删除和清空', () => {
  store.saveCard({ number: '4242424242424242', expiry: '1234', cvv: '737' } as never)
  expect(store.loadCard()).toEqual({ number: '4242424242424242', expiry: '1234' })
  const raw = new DatabaseSync(join(dir, 't.db'))
  const data = Buffer.from((raw.prepare('SELECT data FROM saved_card').get() as { data: Uint8Array }).data)
  raw.close()
  expect(vault.decrypt(data)).not.toContain('737')
  store.close()
  expect(readFileSync(join(dir, 't.db')).includes('4242424242424242')).toBe(false)
  store = new Store(join(dir, 't.db'), vault)
  store.saveCard(null)
  expect(store.loadCard()).toBeNull()
  store.saveCard({ number: '4242424242424242', expiry: '1234' })
  store.wipe()
  expect(store.loadCard()).toBeNull()
})

it('数据库里没有 CVV、兑换码或明文卡号的列', () => {
  const db = new DatabaseSync(join(dir, 't.db'))
  const cols = (db.prepare("SELECT group_concat(sql) AS s FROM sqlite_master WHERE type = 'table'").get() as { s: string }).s
  db.close()
  expect(cols).not.toMatch(/cvv|expir|card_number|last4|redeem/i)
})

it('中途关闭后重新打开：点过下单的算未知，没点过的算没扣款', () => {
  const a = store.createOrder(order, 'Visa')
  const b = store.createOrder(order, 'Visa')
  store.updateOrder(a, 'submitting')
  store.close()
  store = new Store(join(dir, 't.db'), vault)
  const status = Object.fromEntries(store.listOrders().map((o) => [o.id, o.status]))
  expect(status).toEqual({ [a]: 'unknown', [b]: 'failed' })
})

it('邮箱簿：同一邮箱只记一次，可以改和删，清空后什么都不剩', () => {
  store.saveContact({ mine: false, name: '小明', email: 'a@b.co' })
  store.saveContact({ mine: false, name: '明明', email: 'A@b.co' })
  store.saveContact({ mine: true, name: '我', email: 'a@b.co' })
  const other = () => store.listContacts().filter((c) => !c.mine)
  expect(other()).toMatchObject([{ name: '明明' }])
  store.saveContact({ mine: false, name: '小红', email: 'c@b.co' })
  const hong = other().find((c) => c.name === '小红')!
  store.saveContact({ ...hong, email: 'a@b.co' }) // 改成已有的邮箱，合并成一条
  expect(other()).toEqual([{ ...hong, email: 'a@b.co' }])
  store.deleteContact(hong.id)
  expect(store.listContacts()).toMatchObject([{ mine: true, name: '我' }])
  store.createOrder(order, '')
  expect(store.listOrders()[0].region).toBe('uk')
  store.saveAddress('CN', values)
  store.wipe()
  expect([store.listContacts(), store.listOrders(), store.loadAddresses()]).toEqual([[], [], {}])
})

it('失败日志：同一秒也不覆盖，只留最近 30 份，不碰别的文件', async () => {
  const logs = join(dir, 'logs')
  const at = (s: number) => new Date(2026, 11, 23, 22, 0, s)
  await saveStop(logs, 'a', at(0))
  await saveStop(logs, 'b', at(0))
  expect(readdirSync(logs).sort()).toEqual(['stop-20261223-220000-2.txt', 'stop-20261223-220000.txt'])
  writeFileSync(join(logs, 'mine.txt'), 'x')
  for (let i = 1; i <= 35; i++) await saveStop(logs, String(i), at(i))
  const left = readdirSync(logs)
  expect(left).toContain('mine.txt')
  expect(left.filter((f) => f.startsWith('stop-'))).toHaveLength(30)
  expect(left).toContain('stop-20261223-220035.txt')
  expect(scrub('城市里没有“Reston”，a@b.co 4242 4242')).toBe('城市里没有“…”，<email> #### ####')
})
