import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { GROUPS, regionOf, UNAVAILABLE, type RegionId } from '../../shared/regions'

const spring = { type: 'spring', stiffness: 420, damping: 36 } as const

export function RegionPicker({ value, onChange }: { value: RegionId; onChange: (r: RegionId) => void }) {
  const [open, setOpen] = useState(false)
  const [others, setOthers] = useState(false)
  const r = regionOf(value)
  return (
    <div className={open ? 'region open' : 'region'} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button type="button" className="region-now" aria-expanded={open} aria-label={`地区：${r.name}，点击更换`} onClick={() => setOpen(!open)}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.b key={r.id} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={spring}>{r.name}</motion.b>
        </AnimatePresence>
        <motion.svg viewBox="0 0 20 20" aria-hidden animate={{ rotate: open ? 180 : 0 }} transition={spring}><path d="M5 8l5 5 5-5" /></motion.svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="region-list" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }}>
            <div role="radiogroup" aria-label="地区">
              {GROUPS.map(([name, list]) => (
                <div key={name} className="region-group">
                  <span>{name}</span>
                  <div>
                    {list.map((x) => (
                      <label key={x.id} className={x.id === value ? 'on' : ''}>
                        {/* 方向键只移动选择，点击或回车才收起 */}
                        <input type="radio" name="region" checked={x.id === value} onChange={() => onChange(x.id)} onClick={(e) => e.detail > 0 && setOpen(false)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpen(false) } }} />
                        {x.name}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="link" aria-expanded={others} onClick={() => setOthers(!others)}>没有我的地区</button>
            <AnimatePresence initial={false}>
              {others && (
                <motion.dl className="cannot" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                  {UNAVAILABLE.map(([name, why]) => <div key={name}><dt>{why}</dt><dd>{name}</dd></div>)}
                </motion.dl>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
