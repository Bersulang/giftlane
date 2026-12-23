import { app, BrowserWindow, ipcMain, Menu, powerSaveBlocker, safeStorage, shell, type IpcMainInvokeEvent } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { FlowEvent, OrderStatus, Contact, SavedCard, StartRequest } from '../shared/types'
import { regionOf, REGIONS } from '../shared/regions'
import { nextCheck, readStatus } from '../shared/track'
import { cardBrand, digits, EMAIL, luhn, validateBilling, validateCard, validateGift } from '../shared/validate'
import { Store } from './db'
import { sampleAddress } from './address'
import { PageDriver } from './flow/driver'
import { macMenu } from './menu'
import { saveStop, scrub } from './log'
import { runOrder } from './flow/run'
import { lookupOrder } from './flow/track'
import { FlowStop } from './flow/stop'

// 测试时可以指向本机的模拟商店。打包后的软件忽略这些变量，只认 Apple 官网。
const testOrigin = app.isPackaged ? undefined : process.env.GIFTLANE_TEST_ORIGIN
const testData = app.isPackaged ? undefined : process.env.GIFTLANE_TEST_DATA
const testLimits = testOrigin && process.env.GIFTLANE_TEST_LIMITS ? JSON.parse(process.env.GIFTLANE_TEST_LIMITS) : {}
const testAddressApi = app.isPackaged ? undefined : process.env.GIFTLANE_TEST_ADDRESS_API
if (testData) app.setPath('userData', testData)

const STORE = testOrigin ?? 'https://www.apple.com'
const trusted = (u: URL) =>
  testOrigin ? u.origin === testOrigin : u.protocol === 'https:' && (u.hostname === 'apple.com' || u.hostname.endsWith('.apple.com'))

const mac = process.platform === 'darwin'

let main: BrowserWindow | null = null
let store: Store
interface Job {
  driver: PageDriver
  abort: AbortController
  running: boolean
  submitted: boolean
  answer?: (retry: boolean) => void
}
let job: Job | null = null

const rendererFile = join(__dirname, '../renderer/index.html')

function createWindow() {
  main = new BrowserWindow({
    width: 1160,
    height: 780,
    minWidth: 980,
    minHeight: 680,
    show: false,
    title: 'Giftlane',
    backgroundColor: '#4560c4',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    // macOS 用左上角自带的红绿灯按钮，位置和 styles.css 里 .mac .brand 对齐
    ...(mac ? { trafficLightPosition: { x: 20, y: 20 } } : { titleBarOverlay: { color: '#00000000', symbolColor: '#1a1f4b', height: 44 } }),
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true, spellcheck: false }
  })
  main.once('ready-to-show', () => main?.show())
  // 电脑很忙时 ready-to-show 可能迟迟不来，页面加载完也显示
  main.webContents.once('did-finish-load', () => main?.show())
  main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  main.webContents.on('will-navigate', (e) => e.preventDefault())
  main.on('close', (e) => {
    // 已经点了下单，这时关掉会丢失结果
    if (job?.running && job.submitted) {
      e.preventDefault()
    }
  })
  main.on('closed', () => {
    main = null
    job?.abort.abort()
    job?.driver.destroy()
    app.quit()
  })
  const dev = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && dev) void main.loadURL(dev)
  else void main.loadFile(rendererFile)
}

/** 窗口按钮在白色面板上用深色，在彩色舞台上用白色。macOS 的按钮颜色由系统决定，也没有这个方法 */
const tintControls = (onStage: boolean) => {
  if (!mac) main?.setTitleBarOverlay({ color: '#00000000', symbolColor: onStage ? '#ffffff' : '#1a1f4b' })
}

const emit = (e: FlowEvent) => main?.webContents.send('flow', e)

async function runJob(req: StartRequest, id: number) {
  const t0 = Date.now()
  const driver = new PageDriver(trusted, 'Apple 官网')
  const abort = new AbortController()
  const mine: Job = { driver, abort, running: true, submitted: false }
  job = mine
  // macOS 会让退到后台的软件打盹，拖慢甚至卡住下单
  const awake = mac ? powerSaveBlocker.start('prevent-app-suspension') : undefined
  // 失败时写进日志：每一步什么时候开始、去过哪些页面
  const trail: string[] = []
  const note = (what: string) => trail.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`)
  driver.win.webContents.on('did-navigate', (_e, url, code) => {
    const u = new URL(url)
    note(`  页面 ${code} ${u.host}${u.pathname.replace(/\d{4,}/g, '#')}`)
  })
  // 只记状态码和路径，看得出提交后是进了购物袋还是被退回
  driver.win.webContents.session.webRequest.onBeforeRedirect({ urls: ['<all_urls>'] }, (r) => {
    if (r.resourceType !== 'mainFrame') return
    const u = new URL(r.redirectURL)
    note(`  ${r.method} ${r.statusCode} 转到 ${u.host}${u.pathname.replace(/\d{4,}/g, '#')}`)
  })
  // 用户手动关掉了页面窗口，等同于停止
  driver.win.on('closed', () => abort.abort())
  try {
    const orderNumber = await runOrder(driver, req, STORE, {
      signal: abort.signal,
      step: (step) => {
        note(`步骤 ${step}`)
        emit({ type: 'step', step })
      },
      attention: (active) => emit({ type: 'attention', active }),
      refused: async () => {
        note('Apple 退回了表单')
        emit({ type: 'refused', active: true })
        // 两分钟没人理就停下，不让银行卡信息一直留在内存里
        const retry = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), 120_000)
          mine.answer = (v) => {
            clearTimeout(timer)
            resolve(v)
          }
          abort.signal.addEventListener('abort', () => mine.answer?.(false), { once: true })
        })
        emit({ type: 'refused', active: false })
        return retry
      },
      submitting: () => {
        note('点击下单')
        mine.submitted = true
        store.updateOrder(id, 'submitting')
      }
    }, testLimits)
    store.updateOrder(id, 'placed', { orderNumber, durationMs: Date.now() - t0 })
    emit({ type: 'done', orderNumber })
  } catch (e) {
    const stop = e instanceof FlowStop ? e : new FlowStop('internal', '流程意外中断', String((e as Error)?.message ?? e).slice(0, 200))
    const maybe = mine.submitted && stop.code !== 'declined'
    // 点了下单之后窗口被关，不能沿用“没有扣款”的说法
    const reason = maybe && ['cancelled', 'closed'].includes(stop.code) ? '点了下单后页面被关闭，不确定是否已经下单' : stop.message
    store.updateOrder(id, maybe ? 'unknown' : 'failed', { reason, durationMs: Date.now() - t0 })
    const outline = driver.alive ? await driver.peek<string>('outline').catch(() => '') : ''
    const seen = driver.alive ? await driver.peek<{ alerts: string[] }>('status').catch(() => undefined) : undefined
    const diagnostics = [
      `Giftlane ${app.getVersion()} / Chromium ${process.versions.chrome}`,
      `地区: ${req.region}`,
      `停止原因: ${stop.code} ${scrub(`${stop.message} ${stop.detail}`)}`.trim(),
      `点过下单: ${mine.submitted ? '是' : '否'}`,
      `页面: ${driver.alive ? driver.url.host + driver.url.pathname : '已关闭'}`,
      `Apple 提示: ${seen?.alerts.length ? seen.alerts.map(scrub).join(' / ') : '无'}`,
      '', '经过:', ...trail, '', '页面结构:', outline ?? ''
    ].join('\n')
    // 不含卡号和个人信息。界面上不显示，反馈问题时可以附上
    void saveStop(join(app.getPath('userData'), 'logs'), diagnostics).catch(() => {})
    emit({ type: 'stopped', code: stop.code, reason, charged: maybe ? 'maybe' : 'no' })
  } finally {
    // 卡信息只活到这里
    req.card = { number: '', expiry: '', cvv: '' }
    mine.running = false
    if (awake !== undefined) powerSaveBlocker.stop(awake)
    driver.destroy()
  }
}

/** 正在查的订单，避免同一单同时查两次 */
const checking = new Set<number>()

/** 到官网查一单，结果写进订单 */
async function checkOrder(id: number) {
  const o = store.listOrders().find((x) => x.id === id)
  if (!o?.orderNumber || checking.has(id)) return
  checking.add(id)
  const driver = new PageDriver(trusted, 'Apple 订单')
  try {
    const r = await lookupOrder(driver, o, STORE, testLimits.step)
    if (r.state === 'found') {
      // 文字没变就不动状态，免得把用户手动改过的又改回去
      const next = r.text !== o.appleStatus && ['placed', 'unknown'].includes(o.status) ? readStatus(r.text) : null
      store.noteOrder(id, r.text, next ?? undefined)
    } else if (r.state === 'missing') store.noteOrder(id, '官网暂时查不到这一单')
    else {
      store.noteOrder(id, '查到了订单，但没读出状态')
      // 只有页面结构，没有订单内容，用来适配官网的写法
      const outline = await driver.peek<string>('outline').catch(() => '')
      await writeFile(join(app.getPath('userData'), 'last-check.txt'), `Giftlane ${app.getVersion()}\n${outline ?? ''}`).catch(() => {})
    }
  } catch (e) {
    store.noteOrder(id, e instanceof FlowStop ? e.message : '没查成')
  } finally {
    checking.delete(id)
    driver.destroy()
  }
}

/** 软件开着的时候，按时间自动查还没到账的订单。一次只查一单，正在下单时不查。 */
function watchOrders() {
  const every: number = testLimits.track ?? 60_000
  if (testOrigin && !testLimits.track) return
  setInterval(() => {
    if (job?.running || checking.size) return
    const due = store.listOrders().find((o) => (nextCheck(o, Date.now(), testLimits.track) ?? Infinity) <= Date.now())
    if (due) void checkOrder(due.id).then(() => main?.webContents.send('orders', store.listOrders()))
  }, every)
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R) {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args) => {
    // 只接受软件自己的界面
    const from = event.senderFrame?.url ?? ''
    const own = from.startsWith(pathToFileURL(rendererFile).href) || (!app.isPackaged && !!process.env.ELECTRON_RENDERER_URL && from.startsWith(process.env.ELECTRON_RENDERER_URL))
    if (!own || event.sender !== main?.webContents) throw new Error('blocked')
    return fn(...(args as A))
  })
}

function registerIpc() {
  handle('billing:generate', async (region: string) => {
    const r = REGIONS.find((x) => x.id === region)
    if (!r) return { ok: false, error: '不支持的礼品卡地区' }
    try {
      const sample = await sampleAddress(r.id, r.id, testAddressApi)
      return { ok: true, billing: { form: r.id, values: sample.values } }
    } catch (e) {
      return { ok: false, error: (e as Error)?.message || '地址服务暂时不可用' }
    }
  })
  handle('contacts:list', () => store.listContacts())
  handle('contacts:save', (c: Omit<Contact, 'id'> & { id?: number }) => {
    const name = String(c.name).trim().slice(0, 50)
    const email = String(c.email).trim().slice(0, 70)
    if (name && EMAIL.test(email)) store.saveContact({ id: c.id, mine: !!c.mine, name, email })
    return store.listContacts()
  })
  handle('contacts:delete', (id: number) => (store.deleteContact(id), store.listContacts()))
  handle('orders:list', () => store.listOrders())
  handle('orders:mark', (id: number, status: OrderStatus) => {
    if (!['placed', 'delivered', 'cancelled', 'failed'].includes(status)) throw new Error('bad status')
    store.updateOrder(id, status)
    return store.listOrders()
  })
  handle('orders:check', async (id: number) => {
    await checkOrder(id)
    return store.listOrders()
  })
  handle('card:load', () => store.loadCard())
  handle('card:save', (c: SavedCard | null) => {
    if (!c) store.saveCard(null)
    else {
      const number = digits(String(c.number))
      const expiry = digits(String(c.expiry))
      if (!safeStorage.isEncryptionAvailable() || !luhn(number) || expiry.length !== 4) return false
      try {
        store.saveCard({ number, expiry })
      } catch {
        return false // macOS 上用户可以拒绝访问钥匙串，这时不保存，照常付款
      }
    }
    return true
  })
  handle('data:wipe', () => {
    if (job?.running) throw new Error('busy')
    store.wipe()
  })
  handle('flow:start', (req: StartRequest) => {
    if (job?.running) return { ok: false, errors: { form: '上一单还没有结束' } }
    const errors = { ...validateGift(req), ...validateBilling(req.billing, req.region), ...validateCard(req.card) }
    if (Object.keys(errors).length) return { ok: false, errors }
    tintControls(true)
    void runJob(req, store.createOrder(req, cardBrand(req.card.number)))
    return { ok: true }
  })
  handle('flow:answer', (retry: boolean) => job?.answer?.(retry === true))
  handle('flow:cancel', () => {
    if (job && !job.submitted) job.abort.abort()
  })
  handle('flow:finish', () => {
    if (job && !job.running) {
      tintControls(false)
      job = null
    }
  })
  handle('terms', (region: string) => shell.openExternal(`https://www.apple.com${regionOf(region).path}/shop/open/salespolicies`))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (main?.isMinimized()) main.restore()
    main?.focus()
  })
  void app.whenReady().then(() => {
    // macOS 的复制、粘贴、退出等快捷键都靠菜单，不能去掉
    Menu.setApplicationMenu(mac ? macMenu() : null)
    store = new Store(join(app.getPath('userData'), 'giftlane.db'), {
      encrypt: (t) => safeStorage.encryptString(t),
      decrypt: (b) => safeStorage.decryptString(b)
    })
    registerIpc()
    watchOrders()
    createWindow()
  })
  // Command+Q 会先关掉银行验证窗口再轮到主窗口，所以要在这里就拦住
  app.on('before-quit', (e) => {
    if (job?.running && job.submitted) e.preventDefault()
  })
  // 点 Dock 图标时还原最小化的窗口
  app.on('activate', () => {
    if (main?.isMinimized()) main.restore()
  })
  app.on('window-all-closed', () => app.quit())
}
