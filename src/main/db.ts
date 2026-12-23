import { DatabaseSync } from 'node:sqlite'
import type { FormId, Values } from '../shared/forms'
import type { Addresses, OrderInput, OrderRow, OrderStatus, Contact, SavedCard } from '../shared/types'

/** 用系统密钥加解密（Windows 上是 DPAPI，macOS 上是钥匙串）。测试里可以换成假的。 */
export interface Vault {
  encrypt(text: string): Buffer
  decrypt(data: Buffer): string
}

const ORDER_COLS = `id, created_at AS createdAt, region, amount, to_name AS toName, to_email AS toEmail,
  contact_email AS contactEmail, brand, status, order_number AS orderNumber, reason, duration_ms AS durationMs,
  apple_status AS appleStatus, checked_at AS checkedAt`

/** 本机数据库。用户勾选后可以加密保存卡号和有效期；CVV 和兑换码没有、也不应该有地方存。 */
export class Store {
  private db: DatabaseSync

  constructor(path: string, private vault: Vault) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS addresses (form TEXT PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS saved_card (id INTEGER PRIMARY KEY CHECK (id = 1), data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY, mine INTEGER NOT NULL, name TEXT NOT NULL,
        email TEXT NOT NULL COLLATE NOCASE, used_at INTEGER NOT NULL, UNIQUE (mine, email));
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL, region TEXT NOT NULL, amount REAL NOT NULL, to_name TEXT NOT NULL,
        to_email TEXT NOT NULL, contact_email TEXT NOT NULL, brand TEXT NOT NULL, status TEXT NOT NULL,
        order_number TEXT, reason TEXT, duration_ms INTEGER, apple_status TEXT, checked_at INTEGER);
    `)
    this.upgrade()
    // 0.2.x 早期的订单表没有这两列
    const cols = (this.db.prepare('PRAGMA table_info(orders)').all() as { name: string }[]).map((c) => c.name)
    if (!cols.includes('apple_status')) this.db.exec('ALTER TABLE orders ADD COLUMN apple_status TEXT; ALTER TABLE orders ADD COLUMN checked_at INTEGER')
    // 上次运行中途退出：点过下单的结果未知，没点过的没有扣款
    this.db.exec(`
      UPDATE orders SET status = 'unknown', reason = '等待结果时软件被关闭' WHERE status = 'submitting';
      UPDATE orders SET status = 'failed', reason = '下单前软件被关闭，没有扣款' WHERE status = 'running';
    `)
  }

  /** 0.1.0 只存一份地址，字段名也不同。搬到新表后删掉旧表。 */
  private upgrade() {
    if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'billing'").get()) return
    const row = this.db.prepare('SELECT data FROM billing').get() as { data: Uint8Array } | undefined
    if (row) {
      try {
        const { country, zip, phone, city, ...rest } = JSON.parse(this.vault.decrypt(Buffer.from(row.data))) as Values
        if (country === 'CN') this.saveAddress('CN', { ...rest, city, fullDaytimePhone: phone })
        else this.saveAddress('us', { firstName: rest.firstName, lastName: rest.lastName, street: rest.street, street2: rest.street2, postalCode: zip, zipLookupCityState: city, fullDaytimePhone: phone })
      } catch {
        // 解不开就当没有
      }
    }
    this.db.exec('DROP TABLE billing')
  }

  loadAddresses(): Addresses {
    const all: Addresses = {}
    for (const row of this.db.prepare('SELECT form, data FROM addresses').all() as unknown as { form: FormId; data: Uint8Array }[]) {
      try {
        all[row.form] = JSON.parse(this.vault.decrypt(Buffer.from(row.data)))
      } catch {
        // 换了电脑或系统账户，解不开就当没有
      }
    }
    return all
  }

  saveAddress(form: FormId, values: Values | null) {
    if (!values) this.db.prepare('DELETE FROM addresses WHERE form = ?').run(form)
    else
      this.db
        .prepare('INSERT INTO addresses (form, data) VALUES (?, ?) ON CONFLICT (form) DO UPDATE SET data = excluded.data')
        .run(form, this.vault.encrypt(JSON.stringify(values)))
  }

  listContacts(): Contact[] {
    const rows = this.db.prepare('SELECT id, mine, name, email FROM contacts ORDER BY used_at DESC, id DESC').all() as unknown as (Omit<Contact, 'mine'> & { mine: number })[]
    return rows.map((r) => ({ ...r, mine: !!r.mine }))
  }

  saveContact(c: Omit<Contact, 'id'> & { id?: number }) {
    const mine = c.mine ? 1 : 0
    if (c.id) {
      this.db.prepare('DELETE FROM contacts WHERE mine = ? AND email = ? AND id <> ?').run(mine, c.email, c.id)
      this.db.prepare('UPDATE contacts SET mine = ?, name = ?, email = ? WHERE id = ?').run(mine, c.name, c.email, c.id)
    } else
      this.db
        .prepare(`INSERT INTO contacts (mine, name, email, used_at) VALUES (?, ?, ?, ?)
                  ON CONFLICT (mine, email) DO UPDATE SET name = excluded.name, used_at = excluded.used_at`)
        .run(mine, c.name, c.email, Date.now())
  }

  deleteContact(id: number) {
    this.db.prepare('DELETE FROM contacts WHERE id = ?').run(id)
  }

  createOrder(o: OrderInput, brand: string): number {
    const r = this.db
      .prepare(`INSERT INTO orders (created_at, region, amount, to_name, to_email, contact_email, brand, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'running')`)
      .run(Date.now(), o.region, o.amount, o.toName, o.toEmail, o.contactEmail, brand)
    return Number(r.lastInsertRowid)
  }

  updateOrder(id: number, status: OrderStatus, extra: { orderNumber?: string; reason?: string; durationMs?: number } = {}) {
    this.db
      .prepare(`UPDATE orders SET status = ?, order_number = COALESCE(?, order_number), reason = COALESCE(?, reason),
                duration_ms = COALESCE(?, duration_ms) WHERE id = ?`)
      .run(status, extra.orderNumber ?? null, extra.reason ?? null, extra.durationMs ?? null, id)
  }

  /** 记下官网查到的结果。status 不传就只更新文字 */
  noteOrder(id: number, appleStatus: string, status?: OrderStatus) {
    this.db
      .prepare('UPDATE orders SET apple_status = ?, checked_at = ?, status = COALESCE(?, status) WHERE id = ?')
      .run(appleStatus, Date.now(), status ?? null, id)
  }

  listOrders(): OrderRow[] {
    return this.db.prepare(`SELECT ${ORDER_COLS} FROM orders ORDER BY id DESC LIMIT 500`).all() as unknown as OrderRow[]
  }

  loadCard(): SavedCard | null {
    const row = this.db.prepare('SELECT data FROM saved_card').get() as { data: Uint8Array } | undefined
    if (!row) return null
    try {
      const { number, expiry } = JSON.parse(this.vault.decrypt(Buffer.from(row.data))) as SavedCard
      return { number, expiry }
    } catch {
      return null // 换了电脑或系统账户，解不开就当没有
    }
  }

  saveCard(c: SavedCard | null) {
    if (!c) {
      // 顺带清掉预写日志里的旧密文
      this.db.exec('DELETE FROM saved_card; PRAGMA wal_checkpoint(TRUNCATE)')
      return
    }
    // 逐项挑出来存，传进来多余的东西（比如 CVV）也不会落盘
    const data = this.vault.encrypt(JSON.stringify({ number: c.number, expiry: c.expiry }))
    this.db.prepare('INSERT INTO saved_card (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(data)
  }

  wipe() {
    this.db.exec('DELETE FROM addresses; DELETE FROM saved_card; DELETE FROM contacts; DELETE FROM orders; PRAGMA wal_checkpoint(TRUNCATE); VACUUM;')
  }

  close() {
    this.db.close()
  }
}
