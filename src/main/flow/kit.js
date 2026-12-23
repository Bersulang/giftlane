// 注入到页面隔离环境里的小工具。只看和点 Apple 自己的元素，不改请求，不碰页面脚本。
globalThis.__gl ??= (() => {
  const all = (s, root = document) => [...root.querySelectorAll(s)]
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
  const text = (e) => (e?.innerText ?? e?.textContent ?? '').replace(/\s+/g, ' ').trim()
  // 同一个 data-autom 可能有隐藏的副本，优先取看得见的
  const pick = (s) => all(s).find(shown) ?? document.querySelector(s)
  // 各地写法不同：$1,000.00、25,00 €、3,000円、kr 1 000,00、CHF 1’000.00
  const money = (s) => {
    const n = (s ?? '').match(/\d(?:[\d.,'’\s]*\d)?/g)?.at(-1)?.replace(/[\s'’]/g, '')
    if (!n) return null
    const cents = /[.,](\d{1,2})$/.exec(n)
    return Number((cents ? n.slice(0, cents.index) : n).replace(/[.,]/g, '') + (cents ? `.${cents[1]}` : ''))
  }
  /** 核对页“Your Total”下面合计那一行。读到几个不同的数就当没读到，宁可停下也不猜 */
  const reviewTotal = () => {
    const rows = all('.rs-summary-total').filter(shown).map((row) => money(text(row.querySelector('.rs-summary-value') ?? row)))
    const found = [...new Set(rows.filter((n) => n != null))]
    return found.length === 1 ? found[0] : null
  }
  const PLACE = /^(place (your )?order|submit order)$/i
  const placers = () => {
    const known = all('[data-autom="continue-button-placeOrder"]').filter(shown)
    return known.length ? known : buttons().filter((b) => PLACE.test(text(b) || b.value))
  }
  // 付款没通过时的说法。只找最里面的一小段文字，按钮和选项不算
  const REFUSAL = /declin|insufficient|not authorized|authoriz\w* (has )?failed|(couldn.t|could not|unable to|can.t|cannot) (be )?(process|authoriz|complet)\w*|(problem|issue) with your (payment|card)/i
  const refusal = () => {
    const found = all('body *').filter((e) => REFUSAL.test(e.textContent ?? '') && shown(e) && !e.closest('button, a, label, select, script, style, nav, footer') && text(e).length <= 240)
    return text(found.find((e) => !found.some((x) => x !== e && e.contains(x))))
  }
  const buttons = () => all('button, input[type=submit]').filter(shown)

  return {
    money,
    exists: (s) => !!document.querySelector(s),
    enabled: (s) => { const e = pick(s); return !!e && !e.disabled },
    checked: (s) => !!pick(s)?.checked,
    value: (s) => pick(s)?.value ?? null,
    digitCount: (s) => (pick(s)?.value ?? '').replace(/\D/g, '').length,
    text: (s) => text(pick(s)),
    focus(s) {
      const e = pick(s)
      if (!e || e.disabled) return false
      e.scrollIntoView({ block: 'center' })
      e.focus()
      e.select?.()
      return document.activeElement === e
    },
    click(s) {
      const e = pick(s)
      if (!e || e.disabled) return false
      e.scrollIntoView({ block: 'center' })
      e.click()
      return true
    },
    /** 元素中心的坐标，给真实鼠标点击用。单选框本身常被隐藏，取它的标签。 */
    spot(s) {
      const e = pick(s)
      if (!e || e.disabled) return null
      const t = e.labels?.[0] && shown(e.labels[0]) ? e.labels[0] : e
      if (!shown(t)) return null
      t.scrollIntoView({ block: 'center' })
      const r = t.getBoundingClientRect()
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }
    },
    select(s, want) {
      const e = pick(s)
      if (!e || e.disabled) return false
      const w = want.toLowerCase()
      const o = [...e.options].find((x) => x.value.trim().toLowerCase() === w) ?? [...e.options].find((x) => x.value.toLowerCase().startsWith(w + ','))
      if (!o) return false
      e.focus()
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, o.value)
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
      return e.value === o.value
    },
    option(label) {
      const o = all('[role=option]').find((x) => text(x) === label)
      o?.click()
      return !!o
    },
    /** 即将提交的礼品卡表单 */
    giftForm() {
      const f = pick('[data-autom="add-to-cart"]')?.closest('form')
      if (!f) return null
      const v = (n) => all(`input[name="${n}"]`, f).map((x) => x.value).find(Boolean) ?? ''
      return { amount: money(v('amount')), toEmail: v('toEmail'), fromEmail: v('fromEmail'), message: v('giftMsg') }
    },
    bag() {
      const items = all('[data-autom="bag-items"] > li')
      return {
        ready: !!document.querySelector('[data-autom="bag-header"]'),
        count: items.length,
        name: text(items[0]?.querySelector('[data-autom="bag-item-name"]')),
        qty: items[0]?.querySelector('[data-autom="item-quantity-dropdown"]')?.value ?? '',
        total: money(text(document.querySelector('[data-autom="bagtotalvalue"]')))
      }
    },
    status() {
      const body = document.body?.innerText ?? ''
      const alerts = all('[role=alert], .form-message-error, [data-autom$="-error"], .rs-error').filter(shown).map(text).filter(Boolean)
      const place = placers()
      const number = place.length ? null : (/\b(W\d{8,12})\b/.exec(body)?.[1] ?? null)
      const confirmed = !!number || /thank you for your order|thank you,? your order|your order (has been|is) (placed|confirmed)|we.ve received your order/i.test(body)
      const challenge = all('iframe').some((f) => {
        const r = f.getBoundingClientRect()
        return shown(f) && r.width > 240 && r.height > 180
      })
      return {
        place: place.length > 0,
        busy: place.some((b) => b.disabled),
        total: reviewTotal(),
        orderNumber: number,
        confirmed,
        alerts: [...new Set(alerts)].slice(0, 4),
        challenge,
        billing: !place.length && ['card-number-input', 'continue-button-review'].every((n) => all(`[data-autom="${n}"]`).some(shown))
      }
    },
    refusal,
    /** 游客订单页上的状态文字。不在订单页就返回 null */
    orderPage() {
      if (!/\/shop\/order\/(?!list)|\/vieworder\//.test(location.pathname)) return null
      const tidy = (e) => text(e).slice(0, 80)
      const good = (e) => shown(e) && !e.closest('button, a, nav, footer, #globalnav') && tidy(e).length > 1 && text(e).length <= 80
      const KNOWN = /^((order )?(placed|received)|payment received|processing|preparing (to ship|for shipment)|(partially )?shipped|(electronically )?delivered|cancell?ed|action required)$/i
      const pick = (list) => {
        // 外层容器会连着别的字，只看最里面的一层
        const leaves = list.filter((e) => !list.some((x) => x !== e && e.contains(x)))
        const names = [...new Set(leaves.map(tidy))]
        if (names.length < 2) return names[0] ?? ''
        // 页面可能把每个阶段都列出来：只信标了“当前”的那个，否则宁可说没读出来
        const now = leaves.find((e) => e.closest('[aria-current]:not([aria-current=false]), [class*="current" i], [class*="active" i]'))
        return now ? tidy(now) : names.some((n) => KNOWN.test(n)) ? '' : names[0]
      }
      const named = all('[data-autom*="status" i], [class*="status" i]').filter(good)
      return { status: pick(named) || pick(all('body *').filter((e) => good(e) && KNOWN.test(tidy(e)))) }
    },
    acceptTerms() {
      const boxes = all('input[type=checkbox]').filter((b) => /terms/i.test(b.id + ' ' + b.name + ' ' + (b.dataset.autom ?? '')))
      boxes.forEach((b) => b.checked || b.click())
      return boxes.length
    },
    termsPending: () => all('input[type=checkbox]').some((b) => /terms/i.test(b.id + ' ' + b.name + ' ' + (b.dataset.autom ?? '')) && !b.checked),
    place() {
      const found = placers().filter((b) => !b.disabled)
      if (!found.length) return false
      found[0].click()
      return true
    },
    /** 只有结构，没有任何填写内容 */
    outline() {
      const clean = (s) => s.replace(/\S+@\S+/g, '<email>').replace(/\d/g, '#').slice(0, 50)
      return [
        ...new Set(all('main [data-autom], [id^="checkout"] , button').filter(shown).map((e) =>
          `${e.tagName.toLowerCase()} ${clean(e.dataset.autom ?? e.id ?? '')}${e.tagName === 'BUTTON' ? ` "${clean(text(e))}"` : ''}${e.disabled ? ' disabled' : ''}`))
      ].slice(0, 80).concat(
        // 提示类元素的写法，用来适配官网的报错
        [...new Set(all('[class*="error" i], [class*="alert" i], [class*="notif" i], [role=status]').filter((e) => shown(e) && text(e)).map((e) => `${e.tagName.toLowerCase()} .${clean(String(e.className))} "${clean(text(e))}"`))].slice(0, 12),
        // 核对页金额区的结构，数字已抹掉
        [...new Set(all('.rs-review-summary [class*="summary"], .rs-summary-total').filter(shown).map((e) => `${e.tagName.toLowerCase()} .${clean(String(e.className))} "${clean(text(e))}"`))].slice(0, 25)
      ).join('\n')
    }
  }
})()
