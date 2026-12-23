import { app, BrowserWindow, type WebContents } from 'electron'
import kit from './kit.js?raw'
import { FlowStop, sleep } from './stop'

const WORLD = 4242

/** 一个隐藏的真实浏览器窗口，每单用全新的内存会话，关掉就什么都不剩。 */
export class PageDriver {
  readonly win: BrowserWindow
  private wc: WebContents
  private lastLoad = 0
  private pending = new Set<number>()
  private lastNet = 0
  /** 主页面打开过多少次，用来看出提交之后页面有没有换过 */
  loads = 0

  constructor(private trusted: (url: URL) => boolean, title: string) {
    this.win = new BrowserWindow({
      show: false,
      width: 1180,
      height: 860,
      title,
      autoHideMenuBar: true,
      webPreferences: {
        partition: `order-${Date.now()}`,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false
      }
    })
    this.wc = this.win.webContents
    this.wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.wc.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
    this.wc.session.on('will-download', (e) => e.preventDefault())
    // 只数请求，不看也不改内容：Apple 的表单在后台刷新时提交会被重置
    const net = this.wc.session.webRequest
    const all = { urls: ['<all_urls>'] }
    net.onBeforeRequest(all, (r, cb) => {
      if (r.resourceType === 'xhr') this.pending.add(r.id)
      cb({})
    })
    const ended = (r: { id: number }) => {
      if (this.pending.delete(r.id)) this.lastNet = Date.now()
    }
    net.onCompleted(all, ended)
    net.onErrorOccurred(all, ended)
    this.wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) {
        this.lastLoad = Date.now()
        this.pending.clear()
      }
    })
    this.wc.on('did-navigate', () => this.loads++)
    this.win.on('page-title-updated', (e) => e.preventDefault())
  }

  get alive() {
    return !this.win.isDestroyed()
  }

  get url(): URL {
    return new URL(this.wc.getURL() || 'about:blank')
  }

  /** 当前主页面是不是 Apple 官网 */
  get onTrustedPage() {
    return this.alive && this.trusted(this.url)
  }

  async open(url: string) {
    let error: unknown
    for (let i = 0; i < 3; i++) {
      try {
        await this.wc.loadURL(url)
        return
      } catch (e) {
        if (!this.alive) throw new FlowStop('closed', '页面窗口被关闭了')
        // 页面自己跳转会让 loadURL 报 ERR_ABORTED，不算失败
        if (String(e).includes('ERR_ABORTED')) return
        error = e
        await sleep(1200)
      }
    }
    throw new FlowStop('offline', '连不上 Apple 官网', String(error).replace(/'.*'/, ''))
  }

  async call<T>(name: string, ...args: unknown[]): Promise<T> {
    if (!this.alive) throw new FlowStop('closed', '页面窗口被关闭了')
    const code = `${kit}\n;__gl.${name}(${args.map((a) => JSON.stringify(a)).join(',')})`
    return this.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as Promise<T>
  }

  /** 页面正在跳转时 call 会失败，这里返回 undefined 让调用方继续等 */
  async peek<T>(name: string, ...args: unknown[]): Promise<T | undefined> {
    if (!this.alive) throw new FlowStop('closed', '页面窗口被关闭了')
    if (this.wc.isLoadingMainFrame() && Date.now() - this.lastLoad < 15_000) return undefined
    return Promise.race([this.call<T>(name, ...args).catch(() => undefined), sleep(4000).then(() => undefined)])
  }

  /** 真实的文字输入和 Tab，Apple 的表单靠它们触发校验。文字不经过页面脚本。 */
  async type(text: string) {
    this.wc.focus()
    await this.wc.insertText(text)
    await sleep(60)
    this.key('Tab')
  }

  /** 真实鼠标点击。“添加留言”等控件不理会脚本触发的 click。 */
  async tap(selector: string) {
    const p = await this.peek<{ x: number; y: number } | null>('spot', selector)
    if (!p) return false
    await sleep(80)
    const at = { ...p, button: 'left' as const, clickCount: 1 }
    this.wc.sendInputEvent({ type: 'mouseMove', ...p })
    this.wc.sendInputEvent({ type: 'mouseDown', ...at })
    this.wc.sendInputEvent({ type: 'mouseUp', ...at })
    return true
  }

  /** 页面的后台请求停下来至少 ms 毫秒 */
  isQuiet(ms: number) {
    return this.pending.size === 0 && Date.now() - this.lastNet > ms
  }

  key(keyCode: string) {
    this.wc.sendInputEvent({ type: 'keyDown', keyCode })
    this.wc.sendInputEvent({ type: 'keyUp', keyCode })
  }

  show() {
    if (!this.alive) return
    this.win.show()
    // macOS 不让后台软件抢到前面，跳动 Dock 图标提醒用户。软件已在前台时不会跳
    app.dock?.bounce('critical')
  }

  hide() {
    if (this.alive) this.win.hide()
  }

  destroy() {
    if (this.alive) {
      void this.wc.session.clearStorageData()
      this.win.destroy()
    }
  }
}
