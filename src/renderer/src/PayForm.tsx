import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import type { Card } from '../../shared/types'
import { cardBrand, digits, luhn, type Errors } from '../../shared/validate'
import { Check, Eye, Text } from './ui'

interface Props {
  card: Card
  onCard: (p: Partial<Card>) => void
  errors: Errors
  /** 是否显示卡号和有效期。CVV 不受影响，始终隐藏 */
  peek: boolean
  onPeek: (v: boolean) => void
  remember: boolean
  onRemember: (v: boolean) => void
  preparing: boolean
  addressError: string
  onBack: () => void
  onNext: () => void
}

export function PayForm({ card, onCard, errors, peek, onPeek, remember, onRemember, preparing, addressError, onBack, onNext }: Props) {
  // 卡号是带出来的，就直接去填 CVV
  const [filled] = useState(() => !!card.number)
  const expiry = useRef<HTMLInputElement>(null)
  const cvv = useRef<HTMLInputElement>(null)
  const hidden = peek ? 'text' : 'password'

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (!preparing) onNext() }}>
      <h1>用哪张卡付？</h1>
      <div className="grid card-grid">
        <Text
          wide label="卡号" type={hidden} inputMode="numeric" autoFocus={!filled} value={card.number} error={errors.number}
          action={<Eye on={peek} onToggle={() => onPeek(!peek)} label={peek ? '隐藏卡片信息' : '显示卡片信息'} />}
          onChange={(v) => {
            const n = digits(v).slice(0, 19)
            onCard({ number: n })
            if (n.length > card.number.length && n.length >= (cardBrand(n) === 'Amex' ? 15 : 16) && luhn(n)) expiry.current?.focus()
          }}
        />
        <Text
          label="有效期（月年）" type={hidden} inputMode="numeric" placeholder="MMYY" value={card.expiry} error={errors.expiry} inputRef={expiry}
          onChange={(v) => {
            const n = digits(v).slice(0, 4)
            onCard({ expiry: n })
            if (n.length === 4 && card.expiry.length < 4) cvv.current?.focus()
          }}
        />
        <Text label="CVV" type="password" autoFocus={filled} inputMode="numeric" value={card.cvv} error={errors.cvv} inputRef={cvv} onChange={(v) => onCard({ cvv: digits(v).slice(0, 4) })} />
      </div>
      <div className="under-card">
        <Check checked={remember} onChange={onRemember}>保存卡号和有效期</Check>
        <span>{remember ? '加密存在这台电脑，CVV 不保存' : '不保存，只用于这一单'}</span>
      </div>

      <p className="lead">账单地址会根据礼品卡所选地区自动生成并填入，无需手动填写。</p>
      <AnimatePresence>
        {addressError && <motion.p className="note error" role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{addressError}</motion.p>}
        {errors.form && <motion.p className="note error" role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{errors.form}</motion.p>}
      </AnimatePresence>
      <footer>
        <button className="btn quiet" type="button" onClick={onBack}>上一步</button>
        <button className="btn main" type="submit" disabled={preparing} aria-busy={preparing}>{preparing ? '正在准备账单地址…' : addressError ? '重试并核对订单' : '核对订单'}</button>
      </footer>
    </form>
  )
}
