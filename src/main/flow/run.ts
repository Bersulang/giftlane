import type { StartRequest, StepId } from '../../shared/types'
import { fieldsOf, postcode } from '../../shared/forms'
import { money, regionOf } from '../../shared/regions'
import { digits } from '../../shared/validate'
import type { PageDriver } from './driver'
import { FlowStop, sleep } from './stop'

const a = (name: string) => `[data-autom="${name}"]`
const field = (name: string) => a(`form-field-${name}`)
const same = (x: number | null | undefined, y: number) => x != null && Math.round(x * 100) === Math.round(y * 100)

export interface Hooks {
  signal: AbortSignal
  step(s: StepId): void
  /** 需要用户在 Apple 页面上操作（银行验证等） */
  attention(active: boolean): void
  /** Apple 退回了表单，问用户要不要重填。返回 false 就停止 */
  refused(): Promise<boolean>
  /** 点击下单按钮之前调用。之后任何异常都不能当作“没扣款”。 */
  submitting(): void
}

interface Status {
  place: boolean
  busy: boolean
  total: number | null
  orderNumber: string | null
  confirmed: boolean
  alerts: string[]
  challenge: boolean
  /** 正停在填银行卡的页面 */
  billing: boolean
}

interface GiftForm {
  amount: number
  toEmail: string
  fromEmail: string
  message: string
}

export interface Timeouts {
  step: number
  confirm: number
  attention: number
}
const DEFAULTS: Timeouts = { step: 25_000, confirm: 90_000, attention: 10 * 60_000 }

/** 走完一单，返回订单号。任何对不上的地方都抛 FlowStop，绝不重复点下单。 */
export async function runOrder(d: PageDriver, o: StartRequest, origin: string, h: Hooks, limits: Partial<Timeouts> = {}): Promise<string> {
  const T = { ...DEFAULTS, ...limits }
  const region = regionOf(o.region)
  const cash = (n: number) => money(n, region.id)

  const check = () => {
    if (h.signal.aborted) throw new FlowStop('cancelled', '你停止了这一单')
    // 会话被 Apple 作废时会跳到 404，不用干等
    if (d.alive && /\/shop\/404/.test(d.url.pathname)) throw new FlowStop('refused', 'Apple 没有接受这次结账')
  }
  const until = async (test: () => Promise<unknown>, ms = T.step) => {
    const end = Date.now() + ms
    for (;;) {
      check()
      if (await test()) return true
      if (Date.now() > end) return false
      await sleep(140)
    }
  }
  const need = async (test: () => Promise<unknown>, code: string, message: string, ms?: number) => {
    if (!(await until(test, ms))) {
      const s = await d.peek<Status>('status')
      throw new FlowStop(code, s?.alerts.length ? `${message}：${s.alerts[0]}` : message)
    }
  }
  /** 点选并确认生效。页面还在加载时点击会被吞掉，所以没生效就再点；只用于可重复的选项。 */
  const choose = async (selector: string, ok: () => Promise<unknown>, what: string, wait = 2500) => {
    for (let i = 0; i < 6; i++) {
      await until(() => d.peek('enabled', selector), T.step / 3)
      // 先用真实鼠标，不行再直接触发
      if (i % 2 || !(await d.tap(selector))) await d.peek('click', selector)
      if (await until(ok, wait)) return
    }
    throw new FlowStop('choose', `页面没有响应“${what}”的选择`)
  }
  /** 输入并回读。Apple 的页面会在异步更新后清空输入框，所以隔一会儿再确认一次。 */
  const fill = async (selector: string, value: string, what: string, secret = false) => {
    const norm = (s: string) => s.replace(/[\s()+,-]/g, '').toLowerCase()
    const good = async () =>
      secret
        ? (await d.peek<number>('digitCount', selector)) === value.length
        : norm((await d.peek<string>('value', selector)) ?? '').endsWith(norm(value))
    await need(() => d.peek('enabled', selector), 'field', `没有等到“${what}”输入框`)
    for (let i = 0; i < 5; i++) {
      check()
      if (secret && !d.onTrustedPage) throw new FlowStop('origin', '当前页面不是 Apple 官网，已停止填写银行卡')
      if (await d.peek('focus', selector)) {
        await d.type(value)
        await sleep(180)
        if (await good()) {
          await sleep(220)
          if (await good()) return
        }
      }
      await sleep(350)
    }
    throw new FlowStop('field', `“${what}”填不进去`)
  }
  /** 去掉地区路径后的页面路径。跑到别的地区去了就不算 */
  const path = () => {
    const p = d.url.pathname
    if (!d.onTrustedPage || !p.startsWith(`${region.path}/shop/`)) return ''
    return p.slice(region.path.length)
  }
  const onPage = (re: RegExp) => async () => re.test(path())

  /** 银行验证：亮出窗口，等用户做完 */
  const settle = async () => {
    const pending = async () => !d.onTrustedPage || !!(await d.peek<Status>('status'))?.challenge
    if (!(await pending())) return
    await sleep(1200) // 正常跳转也会闪一下，确认还在才打扰用户
    if (!(await pending())) return
    h.attention(true)
    d.show()
    const end = Date.now() + T.attention
    while (await pending()) {
      if (Date.now() > end) throw new FlowStop('attention', '银行验证一直没有完成')
      await sleep(500)
    }
    d.hide()
    h.attention(false)
  }

  /** 等页面后台刷新停下来；一直有请求也不死等 */
  const quiet = () => until(async () => d.isQuiet(600), 8000)

  for (let tries = 0; ; tries++) {
    // 1. 打开官网
    h.step('open')
    const byMail = a('send-giftcard-via-electronic')
    const design = '[name="dimensionGiftCardTheme"]'
    const toReady = () => d.peek('enabled', a('toName'))
    const openGift = async () => {
      await d.open(`${origin}${region.path}/shop/buy-giftcard/giftcard`)
      await need(async () => (await d.peek('exists', byMail)) || (await d.peek('exists', design)), 'layout', '没有找到礼品卡选项')
      // 重填时 Apple 会自己恢复上次的选择。恢复完之前去点，页面会卡住不再出现收件人一栏。
      if (await d.peek('checked', design)) await until(toReady, 8000)
    }
    const box = a('choose-amount-custom-text')
    const preset = region.presets.includes(o.amount)
    const wanted = a(preset ? `choose-amount-${o.amount}` : 'choose-amount-custom')
    // 退回后的页面通常已经恢复好了，直接接着填，比重新打开可靠
    const restored = tries > 0 && (await until(async () => (await d.peek('checked', wanted)) && (await toReady()), 6000))
    if (!restored) await openGift()

    // 2. 礼品卡内容
    h.step('gift')
    // 美国和加拿大先选寄送方式；其他地区只有电子卡，先选款式
    const first = (await d.peek('exists', byMail)) ? byMail : design
    if (!restored) await choose(first, () => d.peek('enabled', a(`choose-amount-${region.presets[0]}`)), '电子礼品卡')
    await quiet()
    for (let i = 0; !restored; i++) {
      await choose(wanted, () => d.peek('checked', wanted), cash(o.amount))
      if (await until(preset ? toReady : () => d.peek('enabled', box), 6000)) break
      if (i === 2) throw new FlowStop('choose', `页面没有响应“${cash(o.amount)}”的选择`)
      await openGift() // 页面卡住了，重新打开
      await quiet()
    }
    if (!preset && !restored) {
      for (let i = 0; ; i++) {
        await fill(box, Number.isInteger(o.amount) ? String(o.amount) : o.amount.toFixed(2), '金额')
        if (await until(toReady, 4000)) break
        if (i === 3) throw new FlowStop('amount', `Apple 不接受 ${cash(o.amount)} 这个面额`)
      }
    }
    await quiet()
    await fill(a('toName'), o.toName, '收件人姓名')
    await fill(a('toEmail'), o.toEmail, '收件人邮箱')
    await fill(a('fromName'), o.fromName, '发件人姓名')
    await fill(a('fromEmail'), o.fromEmail, '发件人邮箱')
    await need(() => d.peek('enabled', a('no-message')), 'gift', 'Apple 没有接受收件或发件信息')
    await quiet()
    if (o.message) {
      const box = a('giftcard-msg-textarea')
      await choose(a('add-message'), () => d.peek('exists', box), '添加留言')
      await fill(box, o.message, '留言')
      // 保存后弹窗会带着动画留一会儿，以表单里的内容为准
      await choose(a('giftcard-msg-save'), async () => (await d.peek<GiftForm>('giftForm'))?.message === o.message, '保存留言')
      await sleep(900)
    } else {
      await choose(a('no-message'), () => d.peek('checked', a('no-message')), '不留言')
    }
    await need(() => d.peek('enabled', a('add-to-cart')), 'gift', '“加入购物袋”一直不可用')
    await quiet()
    const matches = async () => {
      const f = await d.peek<GiftForm>('giftForm')
      return f && f.message === o.message && same(f.amount, o.amount) && f.toEmail.toLowerCase() === o.toEmail.toLowerCase() && f.fromEmail.toLowerCase() === o.fromEmail.toLowerCase()
    }
    await need(matches, 'mismatch', '页面上的金额、邮箱或留言和你填的不一致', 6000)
    check()
    const loads = d.loads
    if (!(await d.tap(a('add-to-cart')))) throw new FlowStop('bag', '“加入购物袋”按钮没有响应')
    const inBag = onPage(/^\/shop\/bag\/?$/)
    // 又打开了礼品卡页并停在那里，就是被退回了，不用等满时间
    let back = 0
    await until(async () => {
      if (await inBag()) return true
      if (d.loads === loads || !/\/buy-giftcard\//.test(path())) back = 0
      else back ||= Date.now()
      return back > 0 && Date.now() - back > 2000
    }, T.step / 2)
    if (await inBag()) break
    // Apple 有时会不给原因地把表单退回空白页。不伪装、不自动重来，由用户决定要不要再填一次。
    if (tries === 2 || !(await h.refused())) throw new FlowStop('refused', 'Apple 没有接受这次提交')
  }

  // 3. 购物袋
  h.step('bag')
  type Bag = { ready: boolean; count: number; name: string; qty: string; total: number | null }
  let bag: Bag | undefined
  await need(async () => (bag = await d.peek<Bag>('bag'))?.ready && bag.count > 0 && bag.total != null, 'bag', '购物袋没有加载出来')
  if (bag!.count !== 1 || bag!.qty !== '1' || !/gift\s?card|ギフトカード/i.test(bag!.name)) throw new FlowStop('mismatch', '购物袋里不是一张礼品卡')
  if (!same(bag!.total, o.amount)) throw new FlowStop('mismatch', `购物袋总额是 ${cash(bag!.total!)}，和你填的不一致`)
  const leftBag = async () => !/\/shop\/bag/.test(d.url.pathname)
  await choose(a('checkout'), leftBag, '结账', 15_000)

  // 4. 游客结账
  h.step('guest')
  await need(onPage(/^\/shop\/(signIn|checkout)/i), 'guest', '没有进入结账页')
  if (/signIn/i.test(path())) {
    await choose(a('guest-checkout-btn'), onPage(/^\/shop\/checkout/), '以游客身份继续', 15_000)
  }

  // 5. 账单和银行卡
  h.step('billing')
  const card = a('card-number-input')
  await choose(a('checkout-billingOptions-CREDIT'), () => d.peek('enabled', card), '银行卡付款')
  const b = o.billing
  if (b.form === 'CN') {
    const china = region.china!
    const isChina = async () => (await d.peek('value', field('countryCode'))) === china && (await d.peek('exists', field('district')))
    for (let i = 0; !(await isChina()); i++) {
      if (i === 5) throw new FlowStop('country', '账单国家切换不到中国')
      await d.peek('focus', field('countryCode'))
      d.win.webContents.focus()
      d.key('Down')
      await sleep(500)
      await d.peek('option', china)
      await until(isChina, 3500)
    }
    await quiet()
  } else {
    // 有些地区默认按邮编查地址，换成手动填写
    const manual = field('enterAddressManually')
    await need(async () => (await d.peek('exists', field('street'))) || (await d.peek('exists', manual)), 'address', '没有等到账单地址表单')
    if (await d.peek('exists', manual)) await choose(manual, () => d.peek('enabled', field('street')), '手动填写地址')
    await quiet()
  }
  for (const f of fieldsOf(b.form)) {
    const v = b.values[f.id]?.trim()
    if (!v) continue
    const label = f.label.replace(/（.*/, '')
    if (f.options || f.id === 'zipLookupCityState') {
      await need(() => d.peek('select', field(f.id), v), 'address', `${label}里没有“${v}”`, 10_000)
      await sleep(300)
    } else if (f.id === 'mobilePhone' && (await d.peek('exists', field('mobilePhoneAreaCode')))) {
      const n = digits(v).slice(-10)
      await fill(field('mobilePhoneAreaCode'), n.slice(0, 3), label)
      await fill(field('mobilePhone'), n.slice(3), label)
    } else await fill(field(f.id), f.id.endsWith('Phone') ? digits(v) : f.id === 'postalCode' ? postcode(b.form, v) : v, label)
  }
  await fill(field('emailAddress'), o.contactEmail, '联系邮箱')
  // 银行卡最后填，在页面上停留的时间最短
  await fill(card, digits(o.card.number), '卡号', true)
  await fill(a('expiration-input'), digits(o.card.expiry), '有效期', true)
  await fill(a('security-code-input'), o.card.cvv, 'CVV', true)
  check()
  await d.call('click', a('continue-button-review'))

  // 6. 核对并下单
  h.step('place')
  let s: Status | undefined
  let since = Date.now()
  for (;;) {
    check()
    const before = Date.now()
    await settle()
    since += Date.now() - before // 用户做验证的时间不算超时
    s = await d.peek<Status>('status')
    if (s?.place) break
    if (s?.alerts.length && Date.now() - since > 2500) throw new FlowStop('billing', `Apple 没有接受账单或卡信息：${s.alerts[0]}`)
    if (Date.now() - since > T.step * 2) throw new FlowStop('review', '没有等到订单核对页')
    await sleep(200)
  }
  await need(async () => (s = await d.peek<Status>('status'))?.total != null, 'mismatch', '核对页上读不到订单总额', 8000)
  if (!same(s!.total, o.amount)) throw new FlowStop('mismatch', `订单总额是 ${cash(s!.total!)}，和你填的 ${cash(o.amount)} 不一致`)
  await d.peek('acceptTerms')
  await sleep(500)
  if (await d.peek('termsPending')) throw new FlowStop('terms', '销售条款没有勾选成功')
  await need(async () => (s = await d.peek<Status>('status'))?.place && !s.busy, 'place', '下单按钮不可用')
  check()

  // 从这里开始可能扣款：只点一次，之后不能取消，也不重试
  h.submitting()
  const clicked = await d.call<boolean>('place').catch(() => true)
  if (!clicked) throw new FlowStop('place', '下单按钮没有响应')

  // 7. 等结果
  h.step('confirm')
  since = Date.now()
  let billing = 0
  while (Date.now() - since < T.confirm) {
    const before = Date.now()
    await settle()
    since += Date.now() - before
    s = await d.peek<Status>('status')
    if (s?.orderNumber) return s.orderNumber
    if (s?.alerts.length && Date.now() - since > 1500) {
      const said = s.alerts[0]
      if (/declin|not authorized|authorization failed|unable to (process|authorize)|different (card|form of payment)/i.test(said)) {
        throw new FlowStop('declined', said)
      }
      // 退回了可以再次下单的页面并给出提示。其他语言认不出是不是拒付，按结果未知处理
      if (s.place && !s.busy && Date.now() - since > 8000) throw new FlowStop('unknown', said)
    }
    // 官网不一定弹提示，付款没通过时会直接退回填银行卡的页面。停稳了才算，避免把中途的刷新当成拒付
    if (!s?.billing || s.confirmed) billing = 0
    else billing ||= Date.now()
    if (billing && Date.now() - billing > 4000 && d.isQuiet(600)) {
      const said = await d.peek<string>('refusal')
      throw new FlowStop('declined', `Apple 退回了填银行卡的页面，付款没有通过。可能是余额不足、超过限额，或被银行拦截，具体以银行通知为准${said ? `。Apple 提示：${said}` : ''}`)
    }
    await sleep(250)
  }
  const hint = s?.alerts.length ? `：${s.alerts[0]}` : ''
  throw new FlowStop('unknown', (s?.confirmed ? 'Apple 显示已下单，但没读到订单号' : '点了下单，但没有等到 Apple 的结果') + hint)
}
