import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { STEPS, type StepId } from '../../shared/types'
import { money, type RegionId } from '../../shared/regions'

export interface Run {
  start: number
  end?: number
  step: StepId
  attention: boolean
  refused: boolean
  region: RegionId
  amount: number
  toEmail: string
  contactEmail: string
  result?: { ok: true; orderNumber: string } | { ok: false; reason: string; charged: 'no' | 'maybe'; code: string }
}

const LABELS: Record<StepId, string> = {
  open: '打开 Apple 官网',
  gift: '填写礼品卡',
  bag: '核对购物袋',
  guest: '以游客身份结账',
  billing: '填写账单和银行卡',
  place: '核对总额并下单',
  confirm: '等待 Apple 确认'
}

function Elapsed({ start, end }: { start: number; end?: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (end) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [end])
  return <>{Math.max(0, Math.round(((end ?? now) - start) / 1000))} 秒</>
}

function Copy({ text, children }: { text: string; children: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" className="btn glass" onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600) })}>
      {done ? '已复制' : children}
    </button>
  )
}

export function RunPanel({ run, onLeave }: { run: Run; onLeave: (next: 'gift' | 'pay' | 'orders') => void }) {
  const [stopping, setStopping] = useState(false)
  const at = STEPS.indexOf(run.step)
  const r = run.result
  return (
    <motion.div className="run" initial={{ opacity: 0, x: 60 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.12 }}>
      <AnimatePresence mode="wait">
        {!r ? (
          <motion.div key="steps" exit={{ opacity: 0, y: -16 }}>
            <h1>{run.refused ? 'Apple 退回了表单' : run.attention ? '银行需要你验证' : `正在买 ${money(run.amount, run.region)}`}</h1>
            <p className="run-lead" aria-live="polite">
              {run.refused ? '没有扣款。这一步偶尔会被退回，重新填写通常就能继续' : run.attention ? '在弹出的窗口里完成' : <>已用 <Elapsed start={run.start} />，你可以先去做别的</>}
            </p>
            <ol className="steps">
              {STEPS.map((s, i) => {
                const state = i < at ? 'done' : i === at ? 'now' : 'todo'
                return (
                  <li key={s} className={state} aria-current={state === 'now' ? 'step' : undefined}>
                    <span className="mark">
                      <svg viewBox="0 0 24 24" aria-hidden>
                        <circle cx="12" cy="12" r="10" />
                        {state === 'now' && <motion.circle className="spin" cx="12" cy="12" r="10" pathLength={1} strokeDasharray="0.28 0.72" animate={{ rotate: 360 }} transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }} />}
                        <motion.path d="M7.5 12.4l3 3 6-6.6" initial={false} animate={{ pathLength: state === 'done' ? 1 : 0, opacity: state === 'done' ? 1 : 0 }} transition={{ duration: 0.28 }} />
                      </svg>
                    </span>
                    {LABELS[s]}
                  </li>
                )
              })}
            </ol>
            {run.refused ? (
              <div className="row">
                <button type="button" className="btn paper-btn" autoFocus onClick={() => void window.giftlane.answer(true)}>重新填写</button>
                <button type="button" className="btn glass" onClick={() => void window.giftlane.answer(false)}>停止</button>
              </div>
            ) : run.step === 'confirm' ? (
              <p className="run-lead">订单已提交，先别关闭软件</p>
            ) : (
              <button type="button" className="btn glass" disabled={stopping} onClick={() => { setStopping(true); void window.giftlane.cancel() }}>{stopping ? '正在停止' : '停止'}</button>
            )}
          </motion.div>
        ) : r.ok ? (
          <motion.div key="ok" role="status" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
            <h1>下单成功</h1>
            <p className="order-no">{r.orderNumber}</p>
            <p className="run-lead">用了 <Elapsed start={run.start} end={run.end} />，兑换码会由 Apple 发到 {run.toEmail}</p>
            <div className="row">
              <button type="button" className="btn paper-btn" onClick={() => onLeave('gift')}>再买一张</button>
              <Copy text={r.orderNumber}>复制订单号</Copy>
              <button type="button" className="btn glass" onClick={() => onLeave('orders')}>查看订单</button>
            </div>
          </motion.div>
        ) : (
          <motion.div key="bad" role="alert" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
            <h1>{r.charged === 'maybe' ? '结果未知' : r.code === 'declined' ? '付款被拒绝' : '没有买成'}</h1>
            <p className="run-reason">{r.reason}</p>
            <p className="run-lead">{r.charged === 'maybe' ? '可能已经扣款' : r.code === 'declined' ? '订单没有成立' : '没有扣款'}</p>
            <div className="row">
              {r.charged === 'maybe'
                ? <button type="button" className="btn paper-btn" onClick={() => onLeave('orders')}>查看订单</button>
                : <button type="button" className="btn paper-btn" onClick={() => onLeave('pay')}>返回</button>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
