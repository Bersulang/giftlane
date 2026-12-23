import { AnimatePresence, motion } from 'motion/react'
import { money, regionOf, type RegionId } from '../../shared/regions'
import type { Contact } from '../../shared/types'
import type { Errors } from '../../shared/validate'
import { PickContact } from './Contacts'
import { RegionPicker } from './RegionPicker'
import { Check, Pills, Text } from './ui'

export interface Gift {
  region: RegionId
  /** 0 表示其他金额 */
  preset: number
  custom: string
  self: boolean
  toName: string
  toEmail: string
  fromName: string
  fromEmail: string
  message: string
}

interface Props {
  gift: Gift
  onChange: (p: Partial<Gift>) => void
  errors: Errors
  contacts: Contact[]
  onAdd: (kind: 'mine' | 'other') => void
  remember: boolean
  onRemember: (v: boolean) => void
  onNext: () => void
}

const reveal = { initial: { height: 0, opacity: 0 }, animate: { height: 'auto', opacity: 1 }, exit: { height: 0, opacity: 0 }, style: { overflow: 'hidden' } }

export function GiftForm({ gift, onChange, errors, contacts, onAdd, remember, onRemember, onNext }: Props) {
  const r = regionOf(gift.region)
  const mine = contacts.filter((c) => c.mine)
  const toList = gift.self ? mine : contacts.filter((c) => !c.mine)
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); onNext() }}>
      <h1>买哪个区的卡？</h1>
      <RegionPicker value={gift.region} onChange={(region) => onChange({ region })} />
      <p className="region-note">要和兑换用的 Apple 账户同一个地区</p>

      <h2 className="with-hint">面额<span>{money(r.min, r.id)} 到 {money(r.max, r.id)}</span></h2>
      <Pills label="面额" value={gift.preset} onChange={(preset) => onChange({ preset })} options={[...r.presets.map((n) => ({ value: n, label: money(n, r.id) })), { value: 0, label: '其他金额' }]} />
      <AnimatePresence initial={false}>
        {gift.preset === 0 && (
          <motion.div {...reveal}>
            <div className="reveal-pad">
              <Text label={`金额（${r.symbol.trim()}）`} inputMode={r.cents ? 'decimal' : 'numeric'} autoFocus value={gift.custom} error={errors.amount}
                onChange={(v) => (r.cents ? /^\d{0,4}(\.\d{0,2})?$/ : /^\d{0,6}$/).test(v) && onChange({ custom: v })} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <h2>给谁</h2>
      <Pills label="用途" value={gift.self ? 'self' : 'gift'} onChange={(v) => onChange({ self: v === 'self' })} options={[{ value: 'self', label: '给自己充值' }, { value: 'gift', label: '送给别人' }]} />
      <PickContact label={gift.self ? '我的邮箱' : '保存过的收件人'} list={toList} email={gift.toEmail} onPick={(c) => onChange({ toName: c.name, toEmail: c.email })} onAdd={() => onAdd(gift.self ? 'mine' : 'other')} />
      <div className="grid">
        <Text label={gift.self ? '你的名字' : '收件人名字'} value={gift.toName} error={errors.toName} onChange={(toName) => onChange({ toName })} maxLength={50} />
        <Text label={gift.self ? '收卡邮箱' : '收件人邮箱'} type="email" value={gift.toEmail} error={errors.toEmail} onChange={(toEmail) => onChange({ toEmail })} />
      </div>
      <AnimatePresence initial={false}>
        {!gift.self && (
          <motion.div {...reveal}>
            <h2>谁送的</h2>
            <PickContact label="我的邮箱" list={mine} email={gift.fromEmail} onPick={(c) => onChange({ fromName: c.name, fromEmail: c.email })} onAdd={() => onAdd('mine')} />
            <div className="grid reveal-pad">
              <Text label="你的名字" value={gift.fromName} error={errors.fromName} onChange={(fromName) => onChange({ fromName })} maxLength={50} />
              <Text label="你的邮箱" type="email" value={gift.fromEmail} error={errors.fromEmail} hint="订单通知发到这里" onChange={(fromEmail) => onChange({ fromEmail })} />
              <Text wide label="留言（可以不写）" value={gift.message} error={errors.message} onChange={(message) => onChange({ message })} maxLength={200} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="split">
        <Check checked={remember} onChange={onRemember}>保存用到的邮箱</Check>
        <button className="btn main" type="submit">填写付款信息</button>
      </footer>
    </form>
  )
}
