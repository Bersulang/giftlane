import { AnimatePresence, motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { money, regionOf, type RegionId } from '../../shared/regions'
import { Apps } from './Apps'
import { pattern } from './pattern'
import { Mosaic, type Figure } from './Mosaic'

export interface CardView {
  amount: number
  region: RegionId
  toName: string
  side: 'front' | 'back'
  /** 只有数字的卡号和有效期（MMYY） */
  number: string
  expiry: string
  /** 在卡背上显示卡号和有效期。CVV 从不显示 */
  reveal: boolean
  cvv: number
  brand: string
  /** 下单时卡片拆成的图形；没在下单就没有 */
  figure?: Figure
}

function Roll({ value }: { value: string }) {
  return (
    <span className="roll" aria-hidden>
      <AnimatePresence mode="popLayout" initial={false}>
        {[...value].map((ch, i) => (
          <motion.span
            key={`${value.length - i}-${ch}`}
            initial={{ y: '70%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '-70%', opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28, delay: i * 0.03 }}
          >
            {ch}
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  )
}

/** 名字一个字一个字地弹出来 */
function Name({ value }: { value: string }) {
  return (
    <span className="name">
      <span className="sr-only">{value ? `给 ${value}` : '给谁？'}</span>
      <span aria-hidden>
        {value ? '给 ' : '给谁？'}
        <AnimatePresence mode="popLayout" initial={false}>
          {[...value].map((ch, i) => (
            <motion.span key={`${i}-${ch}`} initial={{ y: 12, scale: 0.3, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 520, damping: 20 }}>
              {ch === ' ' ? '\u00a0' : ch}
            </motion.span>
          ))}
        </AnimatePresence>
      </span>
    </span>
  )
}

/** 按卡面习惯分组：Amex 4-6-5，其他每四位一组 */
const group = (n: string) => (/^3[47]/.test(n) ? n.replace(/^(.{4})(.{0,6})(.*)$/, '$1 $2 $3') : n.replace(/(.{4})(?=.)/g, '$1 ')).trim()

export function GiftCard(v: CardView) {
  const still = useReducedMotion()
  const px = useMotionValue(0)
  const py = useMotionValue(0)
  const soft = { stiffness: 140, damping: 16 }
  const rx = useSpring(useTransform(py, [-0.5, 0.5], [11, -11]), soft)
  const ry = useSpring(useTransform(px, [-0.5, 0.5], [-14, 14]), soft)
  const tiles = useMemo(() => pattern(v.amount || 0), [v.amount])
  const opened = v.figure === 'card'
  const undone = v.figure === 'fall'
  const apart = !!v.figure && !opened && !undone

  const pad = useRef<HTMLDivElement>(null)
  const { presets } = regionOf(v.region)
  const level = presets.indexOf(v.amount)
  // 面额越大图标越多：三档 5、9、14 个；其他金额按大小插在中间，最多 18 个
  const share = v.amount / presets[1]
  const count = level >= 0 ? [5, 9, 14][level] : v.amount ? Math.round(Math.max(3, Math.min(18, 9 + 5 * Math.log2(share)))) : 3

  // 随鼠标移动的反光
  const lit = useSpring(0, { stiffness: 90, damping: 20 })
  const shine = useSpring(useTransform(px, [-0.5, 0.5], [85, 15]), soft)
  const foil = useMotionTemplate`${shine}% 50%`
  const shift = useSpring(useTransform(px, [-0.5, 0.5], [-7, 7]), soft)

  // 换地区时整张卡转一圈
  const [spins, setSpins] = useState(0)
  const region = useRef(v.region)
  useEffect(() => {
    if (region.current === v.region) return
    region.current = v.region
    if (!still) setSpins((n) => n + 1)
  }, [v.region, still])
  const full = !!v.brand && v.number.length >= (v.brand === 'Amex' ? 15 : 16)
  const resting = !v.figure && !still

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (still) return
    const r = e.currentTarget.getBoundingClientRect()
    px.set((e.clientX - r.left) / r.width - 0.5)
    py.set((e.clientY - r.top) / r.height - 0.5)
    lit.set(1)
  }
  const rest = () => {
    px.set(0)
    py.set(0)
    lit.set(0)
  }

  const r = regionOf(v.region)
  const amount = v.amount ? money(v.amount, r.id) : r.symbol
  return (
    <div className="card-space" onPointerMove={move} onPointerLeave={rest}>
      <motion.div
        className="card-pose"
        style={{ rotateX: rx, rotateY: ry }}
        animate={opened ? { y: [0, 0, -40, 0], rotate: [0, 0, 5, 0], scale: [1, 1, 1.09, 1] } : { y: 0, rotate: undone ? -3 : 0, scale: 1 }}
        transition={opened ? { duration: 1.9, times: [0, 0.55, 0.78, 1], ease: 'easeOut' } : { duration: 0.6, ease: 'easeOut' }}
      >
        {/* 拆成小块时藏起整张卡，拼回来之后再露出来 */}
        <motion.div
          className="card-3d" initial={false}
          animate={{ opacity: apart ? 0 : 1, scale: undone && !still ? [0.7, 1] : 1 }}
          transition={still ? { duration: 0 } : { duration: apart ? 0.12 : 0.3, delay: apart || !v.figure ? 0 : opened ? 0.95 : 0.75 }}
        >
        <motion.div
          className="card-3d"
          animate={resting ? { y: [0, -9, 0], rotateZ: [0, 0.8, 0] } : { y: 0, rotateZ: 0 }}
          transition={resting ? { duration: 5.5, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
        >
        <motion.div className="card-flip" initial={false} animate={{ rotateY: spins * 360 + (v.side === 'back' ? 180 : 0) }} transition={still ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 14 }}>
          <div className="face front">
            <div className="paper" ref={pad} />
            <div className="label">
              <motion.span className="label-amount" style={{ x: shift }}>
                <Roll value={amount} />
                <span className="sr-only">{amount}</span>
              </motion.span>
              <span className="label-to">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.b key={r.id} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }}>{r.name}区</motion.b>
                </AnimatePresence>
                <Name value={v.toName} />
              </span>
            </div>
            <motion.div className="foil" style={{ backgroundPosition: foil, opacity: lit }} />
            {!still && <motion.div key={`${amount}${opened}`} className="sweep" initial={{ x: '-130%' }} animate={{ x: '130%' }} transition={{ duration: 0.95, delay: opened ? 1.3 : 0.15, ease: [0.4, 0, 0.3, 1] }} />}
          </div>
          <Apps
            pad={pad} count={count} hop={v.toName} party={opened} paused={apart || (v.side === 'back' && !v.figure)}
            refill={`${v.region}${level}`}
          />
          <div className="face back">
            <div className="stripe">{full && !still && <motion.div className="sweep" initial={{ x: '-130%' }} animate={{ x: '130%' }} transition={{ duration: 0.8, delay: 0.1 }} />}</div>
            <div className="back-body">
              <AnimatePresence mode="popLayout" initial={false}>
              {v.reveal && v.number ? (
                <motion.div key="number" className={v.number.length > 16 ? 'pan long' : 'pan'} aria-hidden initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}>
                  <Roll value={group(v.number)} />
                </motion.div>
              ) : (
              <motion.div key="dots" className="dots" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                {Array.from({ length: 4 }, (_, g) => (
                  <span key={g}>
                    {Array.from({ length: 4 }, (_, i) => (
                      <motion.i
                        key={i} initial={false}
                        animate={v.number.length > g * 4 + i ? { y: full ? [0, -9, 0] : [-16, 2, 0], scale: full ? [1, 1.25, 1] : [0.4, 1.35, 1], opacity: 1 } : { y: 0, scale: 0.7, opacity: 0.28 }}
                        transition={{ duration: still ? 0 : full ? 0.45 : 0.3, delay: full && !still ? 0.1 + (g * 4 + i) * 0.03 : 0 }}
                      />
                    ))}
                  </span>
                ))}
              </motion.div>
              )}
              </AnimatePresence>
              <div className="back-row">
                <span className="mini">
                  有效期
                  <b><Roll value={v.reveal && v.expiry ? `${v.expiry.slice(0, 2).padEnd(2, '–')}/${v.expiry.slice(2).padEnd(2, '–')}` : '•'.repeat(v.expiry.length).padEnd(4, '–')} /></b>
                </span>
                <span className="mini">
                  CVV
                  <b><Roll value={'•'.repeat(v.cvv).padEnd(3, '–')} /></b>
                </span>
                <AnimatePresence mode="wait">
                  {v.brand && (
                    <motion.strong key={v.brand} initial={{ scale: 1.7, rotate: -10, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} exit={{ y: -10, opacity: 0, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 420, damping: 18 }}>
                      {v.brand}
                    </motion.strong>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </motion.div>
        </motion.div>
        </motion.div>
        {v.figure && <Mosaic figure={v.figure} tiles={tiles} />}
      </motion.div>
    </div>
  )
}

/** 下单成功时撒一次纸片 */
export function Paper() {
  const still = useReducedMotion()
  const bits = useMemo(
    () => Array.from({ length: 54 }, (_, i) => {
      const angle = (i / 54) * Math.PI * 2 + Math.random() * 0.4
      const far = 180 + Math.random() * 300
      return { x: Math.cos(angle) * far, y: Math.sin(angle) * far * 0.7 - 90, r: Math.random() * 720 - 360, tone: i % 3, d: 1.5 + Math.random() * 1.1 }
    }),
    []
  )
  if (still) return null
  return (
    <div className="bits" aria-hidden>
      {bits.map((b, i) => (
        <motion.i
          key={i}
          className={`tone-${b.tone}`}
          initial={{ x: 0, y: 0, scale: 0, rotate: 0, opacity: 1 }}
          animate={{ x: b.x, y: [0, b.y, b.y + 360], scale: [0, 1, 0.8], rotate: b.r, opacity: [1, 1, 0] }}
          transition={{ delay: 1.25, duration: b.d, ease: [0.15, 0.7, 0.4, 1], times: [0, 0.4, 1] }}
        />
      ))}
    </div>
  )
}
