import { motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import type { OrderInput, OrderRow } from '../../shared/types'
import { money, regionOf } from '../../shared/regions'
import { HoldButton } from './ui'

interface Props {
  order: OrderInput
  tail: string
  brand: string
  pending?: OrderRow
  onCancel: () => void
  onConfirm: () => void
}

export function ConfirmSheet({ order: o, tail, brand, pending, onCancel, onConfirm }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const rows: [string, string][] = [
    ['收卡人', `${o.toName}，${o.toEmail}`],
    ...(o.contactEmail === o.toEmail ? [] : ([['订单通知', o.contactEmail]] as [string, string][])),
    ...(o.message ? ([['留言', o.message]] as [string, string][]) : []),
    ['付款卡', `${brand || '银行卡'}，尾号 ${tail}`]
  ]
  return (
    <motion.dialog
      ref={ref} aria-labelledby="confirm-title" className="sheet"
      onCancel={(e) => { e.preventDefault(); onCancel() }}
      onClick={(e) => e.target === ref.current && onCancel()}
      initial={{ opacity: 0, y: 60, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30, scale: 0.97, transition: { duration: 0.15 } }}
    >
      <div className="sheet-in">
        <h2 id="confirm-title">付 {money(o.amount, o.region)}，买一张{regionOf(o.region).name}区礼品卡</h2>
        <dl>
          {rows.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        {pending && (
          <p className="warn">
            {new Date(pending.createdAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit', month: 'numeric', day: 'numeric' })} 有一单 {money(pending.amount, pending.region)} 结果未知，可能已经扣款。
          </p>
        )}
        <p className="lead">
          确认后会真实扣款，中途不再询问。同时代表你同意 Apple 的
          <button type="button" className="link" onClick={() => void window.giftlane.openTerms(o.region)}>销售条款</button>。
        </p>
        <footer>
          <button type="button" className="btn quiet" onClick={onCancel}>返回修改</button>
          <HoldButton onDone={onConfirm}>按住付款 {money(o.amount, o.region)}</HoldButton>
        </footer>
      </div>
    </motion.dialog>
  )
}
