import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Billing, Card, FlowEvent, OrderRow, OrderInput, Contact } from '../../shared/types'
import { cardBrand, digits, validateCard, validateGift, type Errors } from '../../shared/validate'
import { regionOf, REGIONS, type RegionId } from '../../shared/regions'
import { ConfirmSheet } from './ConfirmSheet'
import { Contacts } from './Contacts'
import { GiftCard, Paper } from './GiftCard'
import { Rush, type Figure } from './Mosaic'
import { GiftForm, type Gift } from './GiftForm'
import { Logo } from './Logo'
import { Orders } from './Orders'
import { PayForm } from './PayForm'
import { RunPanel, type Run } from './RunPanel'
import { hueFor } from './pattern'

const LAST_REGION = 'region'
const EMPTY_CARD: Card = { number: '', expiry: '', cvv: '' }
const EMPTY_GIFT: Gift = { region: 'us', preset: 50, custom: '', self: true, toName: '', toEmail: '', fromName: '', fromEmail: '', message: '' }

const pickErrors = (all: Errors, keys: string[]) => Object.fromEntries(Object.entries(all).filter(([k]) => keys.includes(k)))

export function App() {
  const [view, setView] = useState<'buy' | 'contacts' | 'orders'>('buy')
  const [adding, setAdding] = useState<'mine' | 'other' | null>(null)
  const [step, setStep] = useState<'gift' | 'pay'>('gift')
  const [gift, setGift] = useState<Gift>(() => {
    const last = localStorage.getItem(LAST_REGION) as RegionId
    return REGIONS.some((r) => r.id === last) ? { ...EMPTY_GIFT, region: last, preset: regionOf(last).presets[1] } : EMPTY_GIFT
  })
  const [billing, setBilling] = useState<{ region: RegionId; value: Billing } | null>(null)
  const [card, setCard] = useState<Card>(EMPTY_CARD)
  const [rememberCard, setRememberCard] = useState(false)
  const [peek, setPeek] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [addressError, setAddressError] = useState('')
  const requestId = useRef(0)
  const [rememberContacts, setRememberContacts] = useState(true)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [errors, setErrors] = useState<Errors>({})
  const [confirming, setConfirming] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const panel = useRef<HTMLDivElement>(null)

  const use = (c: Contact) => setGift((g) => (c.mine ? { ...g, self: true, toName: c.name, toEmail: c.email } : { ...g, self: false, toName: c.name, toEmail: c.email }))

  useEffect(() => {
    void window.giftlane.listContacts().then((list) => {
      setContacts(list)
      const me = list.find((c) => c.mine)
      if (me) setGift((g) => ({ ...g, toName: me.name, toEmail: me.email, fromName: me.name, fromEmail: me.email }))
    })
    void window.giftlane.loadCard().then((c) => {
      if (!c) return
      setCard({ ...c, cvv: '' })
      setRememberCard(true)
    })
    void window.giftlane.listOrders().then(setOrders)
    const offOrders = window.giftlane.onOrders(setOrders)
    const offFlow = window.giftlane.onFlow((e: FlowEvent) => {
      setRun((r) => {
        if (!r) return r
        if (e.type === 'step') return { ...r, step: e.step }
        if (e.type === 'refused') return { ...r, refused: e.active }
        if (e.type === 'attention') return { ...r, attention: e.active }
        if (e.type === 'done') return { ...r, attention: false, end: Date.now(), result: { ok: true, orderNumber: e.orderNumber } }
        return { ...r, attention: false, end: Date.now(), result: { ok: false, reason: e.reason, charged: e.charged, code: e.code } }
      })
      if (e.type === 'done' || e.type === 'stopped') void window.giftlane.listOrders().then(setOrders)
    })
    return () => {
      offOrders()
      offFlow()
    }
  }, [])

  const amount = gift.preset || Number(gift.custom) || 0
  const order: OrderInput = useMemo(() => {
    const from = gift.self ? { fromName: gift.toName, fromEmail: gift.toEmail } : { fromName: gift.fromName, fromEmail: gift.fromEmail }
    const t = (s: string) => s.trim()
    return {
      region: gift.region,
      amount,
      toName: t(gift.toName), toEmail: t(gift.toEmail),
      fromName: t(from.fromName), fromEmail: t(from.fromEmail),
      message: t(gift.message),
      contactEmail: t(from.fromEmail),
      billing: billing?.region === gift.region ? billing.value : { form: gift.region, values: {} }
    }
  }, [gift, billing, amount])

  const hue = hueFor(amount, regionOf(gift.region).presets)
  const busy = !!run && !run.result

  const focusError = () => requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus())
  const change = <T extends object>(set: (f: (o: T) => T) => void) => (patch: Partial<T>) => {
    set((o) => ({ ...o, ...patch }))
    setErrors((e) => (Object.keys(patch).some((k) => k in e) || 'preset' in patch || 'custom' in patch ? pickErrors(e, Object.keys(e).filter((k) => !(k in patch) && k !== 'amount')) : e))
  }

  const changeGift = (p: Partial<Gift>) => {
    // 自己和别人的邮箱不混用：切换用途时换成对应的第一个
    if (p.self !== undefined && p.self !== gift.self) {
      const c = contacts.find((x) => x.mine === p.self)
      const mine = p.self ? { name: gift.fromName, email: gift.fromEmail } : { name: gift.toName, email: gift.toEmail }
      p = p.self
        ? { ...p, toName: mine.name || c?.name || '', toEmail: mine.email || c?.email || '' }
        : { ...p, fromName: mine.name, fromEmail: mine.email, toName: c?.name ?? '', toEmail: c?.email ?? '' }
    }
    if (p.region) {
      // 面额按档位对应过去：选的是中间档，换地区后还是中间档
      const at = regionOf(gift.region).presets.indexOf(gift.preset)
      p = { ...p, preset: at < 0 ? 0 : regionOf(p.region).presets[at], custom: '' }
      localStorage.setItem(LAST_REGION, p.region!)
      setBilling(null)
      setAddressError('')
    }
    change(setGift)(p)
  }
  const openContacts = (kind: 'mine' | 'other' | null) => {
    setAdding(kind)
    setView('contacts')
  }

  const toPay = () => {
    const e = validateGift(order)
    setErrors(e)
    if (Object.keys(e).length) focusError()
    else setStep('pay')
  }
  const keepCard = (on: boolean) => {
    setRememberCard(on)
    if (!on) void window.giftlane.saveCard(null) // 取消勾选就马上删掉，不等下一单
  }
  const toConfirm = async () => {
    if (preparing) return
    const e = validateCard(card)
    setErrors(e)
    if (Object.keys(e).length) { focusError(); return }
    if (rememberCard && !(await window.giftlane.saveCard({ number: card.number, expiry: card.expiry }))) setRememberCard(false)
    const id = ++requestId.current
    setPreparing(true)
    setAddressError('')
    try {
      const res = await window.giftlane.generateBilling(order.region)
      if (id !== requestId.current) return
      if (res.ok) {
        setBilling({ region: order.region, value: res.billing })
        setConfirming(true)
      } else setAddressError(`自动生成账单地址失败：${res.error}。请检查网络后重试。`)
    } catch (err) {
      if (id === requestId.current) setAddressError(`自动生成账单地址失败：${(err as Error)?.message || '请稍后重试'}`)
    } finally {
      if (id === requestId.current) setPreparing(false)
    }
  }

  const backToGift = () => {
    requestId.current += 1
    setPreparing(false)
    setAddressError('')
    setConfirming(false)
    setPeek(false)
    setStep('gift')
  }

  const start = async () => {
    setConfirming(false)
    const sent = card
    setPeek(false)
    // 交给主进程后，界面这边不再留；选了保存的只留卡号和有效期，CVV 每次重填
    setCard(rememberCard ? { ...card, cvv: '' } : EMPTY_CARD)
    const res = await window.giftlane.start({ ...order, card: sent })
    if (!res.ok) {
      setErrors(res.errors)
      if (Object.keys(validateGift(order)).length) setStep('gift')
      return
    }
    setRun({ start: Date.now(), step: 'open', attention: false, refused: false, region: order.region, amount, toEmail: order.toEmail, contactEmail: order.contactEmail })
    if (rememberContacts) {
      if (!gift.self) await window.giftlane.saveContact({ mine: true, name: order.fromName, email: order.fromEmail })
      setContacts(await window.giftlane.saveContact({ mine: gift.self, name: order.toName, email: order.toEmail }))
    }
  }

  const leave = (next: 'gift' | 'pay' | 'orders') => {
    void window.giftlane.finish()
    setRun(null)
    if (next === 'orders') {
      setView('orders')
      setStep('gift')
    } else setStep(next)
  }

  const wipe = async () => {
    await window.giftlane.wipe()
    setOrders([])
    setContacts([])
    setCard(EMPTY_CARD)
    setRememberCard(false)
    setPeek(false)
    setBilling(null)
    setGift(EMPTY_GIFT)
    localStorage.clear()
  }

  const figure: Figure | undefined = !run ? undefined
    : run.result ? (run.result.ok ? 'card' : run.result.charged === 'maybe' ? 'ask' : 'fall')
    : run.refused ? 'ask' : run.attention ? 'lock' : run.step
  const pendingUnknown = orders.find((o) => o.status === 'unknown' && Date.now() - o.createdAt < 864e5)

  return (
    <div className="app" style={{ '--hue': hue.base, '--deep': hue.deep, '--tint': hue.tint } as CSSProperties}>
      <div className="drag" />
      <motion.section className="stage" initial={false} animate={{ width: run ? '100%' : '43%' }} transition={{ type: 'spring', stiffness: 170, damping: 26 }} aria-label="礼品卡预览">
        <AnimatePresence>{figure === 'confirm' && <Rush />}</AnimatePresence>
        <div className="brand"><Logo /><b>Giftlane</b><span>{__APP_VERSION__}</span></div>
        <div className={run ? 'stage-in running' : 'stage-in'}>
          <motion.div layout className="card-slot" transition={{ type: 'spring', stiffness: 170, damping: 26 }}>
            <GiftCard
              amount={amount}
              region={gift.region}
              toName={gift.toName.trim()}
              side={!run && step === 'pay' && view === 'buy' ? 'back' : 'front'}
              number={digits(card.number)}
              expiry={digits(card.expiry)}
              reveal={peek}
              cvv={card.cvv.length}
              brand={cardBrand(card.number)}
              figure={figure}
            />
            {run?.result?.ok && <Paper />}
          </motion.div>
          {run && <RunPanel run={run} onLeave={leave} />}
        </div>
      </motion.section>

      <main className="panel" ref={panel} inert={!!run}>
        <nav aria-label="主导航">
          {(['buy', 'contacts', 'orders'] as const).map((v) => (
            <button key={v} type="button" className={view === v ? 'on' : ''} aria-current={view === v ? 'page' : undefined} onClick={() => (v === 'contacts' ? openContacts(null) : setView(v))} disabled={busy}>
              {v === 'buy' ? '买礼品卡' : v === 'contacts' ? '邮箱' : '订单'}
              {view === v && <motion.span layoutId="nav" className="nav-line" />}
            </button>
          ))}
        </nav>
        <div className="scroll">
          <AnimatePresence mode="wait" initial={false}>
            {view === 'orders' ? (
              <motion.div key="orders" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.18 }}>
                <Orders orders={orders} onChange={setOrders} onWipe={wipe} />
              </motion.div>
            ) : view === 'contacts' ? (
              <motion.div key="contacts" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.18 }}>
                <Contacts
                  contacts={contacts} adding={adding} onChange={setContacts}
                  onUse={(c) => { use(c); setErrors({}); setStep('gift'); setView('buy') }}
                />
              </motion.div>
            ) : step === 'gift' ? (
              <motion.div key="gift" initial={{ opacity: 0, x: -40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.18 }}>
                <GiftForm
                  gift={gift} onChange={changeGift} errors={errors} contacts={contacts} onAdd={openContacts}
                  remember={rememberContacts} onRemember={setRememberContacts} onNext={toPay}
                />
              </motion.div>
            ) : (
              <motion.div key="pay" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.18 }}>
                <PayForm
                  card={card} onCard={change(setCard)} errors={errors}
                  peek={peek} onPeek={setPeek} remember={rememberCard} onRemember={keepCard}
                  preparing={preparing} addressError={addressError}
                  onBack={backToGift} onNext={() => void toConfirm()}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      <AnimatePresence>
        {confirming && <ConfirmSheet order={order} tail={digits(card.number).slice(-4)} brand={cardBrand(card.number)} pending={pendingUnknown} onCancel={() => setConfirming(false)} onConfirm={() => void start()} />}
      </AnimatePresence>
    </div>
  )
}
