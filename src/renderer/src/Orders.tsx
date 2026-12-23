import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import type { OrderRow, OrderStatus } from '../../shared/types'
import { money, regionOf } from '../../shared/regions'
import { statusName } from '../../shared/track'

const STATUS: Record<OrderStatus, string> = {
  running: '进行中', submitting: '等待结果', placed: '已下单', delivered: '已到账', cancelled: '被取消', failed: '未成功', unknown: '结果未知'
}
const ACTIONS: Partial<Record<OrderStatus, [OrderStatus, string][]>> = {
  placed: [['delivered', '到账了'], ['cancelled', '被取消了']],
  unknown: [['placed', '已下单'], ['failed', '没下单']],
  delivered: [['placed', '改回已下单']],
  cancelled: [['placed', '改回已下单']]
}

const when = (t: number) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function Orders({ orders, onChange, onWipe }: { orders: OrderRow[]; onChange: (o: OrderRow[]) => void; onWipe: () => Promise<void> }) {
  const [sure, setSure] = useState(false)
  const [asking, setAsking] = useState<number[]>([])
  const check = (id: number) => {
    setAsking((l) => [...l, id])
    void window.giftlane.checkOrder(id).then(onChange).finally(() => setAsking((l) => l.filter((x) => x !== id)))
  }
  useEffect(() => {
    if (!sure) return
    const t = setTimeout(() => setSure(false), 4000)
    return () => clearTimeout(t)
  }, [sure])

  const brands = useMemo(() => {
    const m = new Map<string, { ok: number; all: number }>()
    for (const o of orders) {
      if (!['placed', 'delivered', 'cancelled', 'failed'].includes(o.status)) continue
      const b = m.get(o.brand || '其他卡') ?? { ok: 0, all: 0 }
      b.all++
      if (o.status === 'placed' || o.status === 'delivered') b.ok++
      m.set(o.brand || '其他卡', b)
    }
    return [...m]
  }, [orders])

  return (
    <div className="orders">
      <h1>订单</h1>
      {orders.length === 0 ? (
        <p className="lead">还没有订单。买过的礼品卡会记在这里，方便你看哪张卡更容易成功。</p>
      ) : (
        <>
          {brands.length > 0 && (
            <ul className="brands" aria-label="各卡种成功情况">
              {brands.map(([name, b]) => (
                <li key={name}>
                  <span>{name}</span>
                  <span className="bar"><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: b.ok / b.all }} transition={{ duration: 0.6, ease: 'easeOut' }} /></span>
                  <span>{b.all} 单成 {b.ok} 单</span>
                </li>
              ))}
            </ul>
          )}
          <ul className="list">
            <AnimatePresence initial={false}>
              {orders.map((o) => (
                <motion.li key={o.id} layout>
                  <span className="o-amount">{money(o.amount, o.region)}</span>
                  <div className="o-body">
                    <b>{o.toName}</b>
                    <span>{regionOf(o.region).name}区，{when(o.createdAt)}{o.orderNumber && `，${o.orderNumber}`}</span>
                    {o.orderNumber && (
                      <span className="apple" aria-live="polite">
                        {asking.includes(o.id) ? '正在向 Apple 查询…' : o.appleStatus ? <>{/没|查不到/.test(o.appleStatus) ? '' : 'Apple 显示：'}<b>{statusName(o.appleStatus) ? `${statusName(o.appleStatus)}（${o.appleStatus}）` : o.appleStatus}</b>，{when(o.checkedAt!)}查的</> : '还没向 Apple 查过'}
                        <button type="button" className="link" disabled={asking.includes(o.id)} onClick={() => check(o.id)}>查一下</button>
                      </span>
                    )}
                    {o.reason && ['failed', 'unknown'].includes(o.status) && <span>{o.reason}</span>}
                  </div>
                  <div className="o-side">
                    <span className={`chip ${o.status}`}>{STATUS[o.status]}</span>
                    <span className="o-actions">
                      {ACTIONS[o.status]?.map(([s, label]) => (
                        <button key={s} type="button" className="link" onClick={() => void window.giftlane.markOrder(o.id, s).then(onChange)}>{label}</button>
                      ))}
                    </span>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
      <section className="data">
        <h2>本机数据</h2>
        <p className="lead">邮箱和订单只存在这台电脑。银行卡默认不保存，在付款页勾选后才加密保存卡号和有效期。CVV 和兑换码从不保存。</p>
        <button type="button" className={sure ? 'btn danger' : 'btn quiet'} onClick={() => (sure ? void onWipe().then(() => setSure(false)) : setSure(true))}>
          {sure ? '再点一次，全部删除' : '清空本机数据'}
        </button>
      </section>
    </div>
  )
}
