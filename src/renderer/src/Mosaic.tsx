import { motion, useReducedMotion } from 'motion/react'
import { useMemo, useRef } from 'react'
import { COLS, type Tile } from './pattern'

/**
 * 下单时，卡面的小块散开，每走一步就重新拼成这一步的图形。
 * 形状：# 方块，a b c d 四分之一圆（圆角依次在左上、右上、右下、左下）
 * o 是方块上点一个圆点，1 2 3 4 是方块上画一个四分之一圆，圆角顺序同上；这几种的颜色表示图案
 * 颜色：w 白，y 黄，t 浅，d 深
 */
const FIGURES = {
  // 打开官网：浏览器窗口
  open: [['aooo###b', '#......#', '#..ab..#', '#..dc..#', '#......#', 'd######c'], ['wytdwwww', 'w......w', 'w..yy..w', 'w..yy..w', 'w......w', 'wwwwwwww']],
  // 填写礼品卡：礼物盒
  gift: [['.ab..ab.', '.d####c.', '########', '.######.', '.######.', '.d####c.'], ['.yy..yy.', '.yyyyyy.', 'wwwyywww', '.ttyytt.', '.wwyyww.', '.wwyyww.']],
  // 核对购物袋：会笑的购物袋
  bag: [['...ab...', '..#..#..', '.######.', '.#o##o#.', '.##43##.', '.d####c.'], ['...yy...', '..y..y..', '.wwwwww.', '.wdwwdw.', '.wwddww.', '.wwwwww.']],
  // 游客结账：小人
  guest: [['...ab...', '...dc...', '..a##b..', '.a####b.', '.######.', '.d####c.'], ['...yy...', '...yy...', '..wttw..', '.wwttww.', '.wwwwww.', '.wwwwww.']],
  // 填写账单和银行卡：银行卡
  billing: [['a######b', '########', '########', '#oo##oo#', 'd######c'], ['wwwwwwww', 'yyyyyyyy', 'wwwwwwww', 'wddwwyyw', 'wwwwwwww']],
  // 核对总额并下单：小票
  place: [['.a####b.', '.#oooo#.', '.######.', '.#oo#oo.', '.######.', '.dcdcdc.'], ['.wwwwww.', '.wttttw.', '.wwwwww.', '.wttwyy.', '.wwwwww.', '.wwwwww.']],
  // 等待 Apple 确认：火箭
  confirm: [['...ab...', '..a##b..', '..#oo#..', '..####..', '.a####b.', '.#.##.#.', '...dc...'], ['...ww...', '..wwww..', '..wddw..', '..wwww..', '.ttwwtt.', '.t.yy.t.', '...yy...']],
  // 银行验证：锁
  lock: [['..a##b..', '..#..#..', '.a####b.', '.##12##.', '.##43##.', '.d####c.'], ['..wwww..', '..w..w..', '.yyyyyy.', '.yyddyy.', '.yyddyy.', '.yyyyyy.']],
  // 结果未知，或者等用户决定
  ask: [['..a##b..', '..dc.#..', '...a#c..', '...dc...', '...ab...', '...dc...'], ['..wwww..', '..ww.w..', '...www..', '...ww...', '...yy...', '...yy...']]
} satisfies Record<string, [string[], string[]]>

export type Figure = keyof typeof FIGURES | 'card' | 'fall'
const COUNT = 40
const SIZE = 48
const PITCH = 45
const CARD_H = (SIZE * COLS) / 1.42
/** 基准形状的圆角在右下，转到其他三个角 */
const TURN: Record<string, number> = { c: 0, d: 90, a: 180, b: 270 }

/** 方块上图案的圆角 */
const MARK: Record<string, string> = { o: '50% 50% 50% 50%', 1: '100% 0% 0% 0%', 2: '0% 100% 0% 0%', 3: '0% 0% 100% 0%', 4: '0% 0% 0% 100%' }

interface Spot { x: number; y: number; z: number; scale: number; turn: number; radius: string; tone: string; wave: number; mark?: string; markTone?: string }

/** 固定的“随机”，每次重画都一样 */
const rand = (i: number, salt: number) => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return v - Math.floor(v)
}
const QUARTER = '0% 0% 100% 0%'

function spotsOf(figure: Exclude<Figure, 'card' | 'fall'>, salt: number): Spot[] {
  const [shape, tone] = FIGURES[figure]
  const spots: Spot[] = []
  shape.forEach((line, r) => [...line].forEach((ch, c) => {
    if (ch === '.') return
    const mark = MARK[ch]
    const t = mark ? (figure === 'lock' ? 'y' : 'w') : tone[r][c]
    spots.push({
      x: (c - 3.5) * PITCH, y: (r - (shape.length - 1) / 2) * PITCH, z: t === 'y' ? 34 : t === 'd' ? 16 : 0,
      scale: (PITCH + 1.2) / SIZE, turn: TURN[ch] ?? 0, radius: ch in TURN ? QUARTER : '0% 0% 0% 0%', tone: t, wave: c + r,
      mark: ch, markTone: mark && tone[r][c]
    })
  }))
  const spare = COUNT - spots.length
  for (let i = 0; i < spare; i++) {
    // 多出来的小块缩小，在图形周围漂着
    const angle = (i / spare) * Math.PI * 2 + rand(i, salt)
    const far = 205 + rand(i, salt + 1) * 38
    spots.push({ x: Math.cos(angle) * far, y: Math.sin(angle) * far * 0.86, z: -40 + rand(i, salt + 2) * 120, scale: 0.14 + rand(i, salt + 3) * 0.16, turn: rand(i, salt + 4) * 360, radius: QUARTER, tone: 'wyt'[i % 3], wave: i * 1.7 })
  }
  return spots
}

export function Mosaic({ figure, tiles }: { figure: Figure; tiles: Tile[] }) {
  const still = !!useReducedMotion()
  const round = useRef(0)
  const before = useRef<Figure | null>(null)
  if (before.current !== figure) {
    before.current = figure
    round.current++
  }
  const n = round.current

  /** 卡面上第 i 块的位置。多出来的八块藏在卡片中间 */
  const onCard = (i: number, neat: boolean): Spot => {
    const t = tiles[i]
    return {
      x: t ? ((i % COLS) - 3.5) * SIZE : 0, y: t ? -CARD_H / 2 + (Math.floor(i / COLS) + 0.5) * SIZE : 0, z: 0, scale: t ? 1 : 0,
      turn: 0, radius: '0% 0% 0% 0%', tone: t ? (neat ? 'yd'[(i + Math.floor(i / COLS)) % 2] : 'hdy'[t.tone]) : 'y', wave: 0
    }
  }
  const spots = useMemo<Spot[]>(() => {
    const all = Array.from({ length: COUNT }, (_, i) => i)
    if (figure === 'card') return all.map((i) => onCard(i, true))
    if (figure === 'fall') return all.map((i) => ({ x: (rand(i, 5) - 0.5) * 520, y: 620 + rand(i, 6) * 200, z: 0, scale: 0.8, turn: rand(i, 7) * 720, radius: QUARTER, tone: 'wyt'[i % 3], wave: 0 }))
    // 打乱顺序，让小块互相穿插着飞过去
    const order = all.toSorted((a, b) => rand(a, n) - rand(b, n))
    const list = spotsOf(figure, n)
    return all.map((i) => list[order[i]])
  }, [figure, n, tiles])

  const alive = figure !== 'card' && figure !== 'fall'
  return (
    <div className={alive && !still ? `mosaic alive is-${figure}` : 'mosaic'} aria-hidden>
      <motion.div
        className="mosaic-sway"
        animate={still || !alive ? { rotateY: 0, rotateX: 0, y: 0 } : figure === 'confirm' ? { rotateY: [-10, 10, -10], rotateX: 0, y: [0, -18, 0] } : { rotateY: [-17, 17, -17], rotateX: [7, -5, 7], y: 0 }}
        transition={alive ? { duration: figure === 'confirm' ? 2.4 : 6.5, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.5 }}
      >
        {spots.map((s, i) => {
          const first = onCard(i, false)
          const spin = (i % 2 ? 1 : -1) * 360 * (n - 1)
          const delay = still ? 0 : figure === 'fall' ? rand(i, 8) * 0.25 : rand(i, n + 20) * 0.32
          const fly = figure === 'fall' ? { duration: 0.95, ease: [0.5, 0, 0.9, 0.5] as const, delay } : { type: 'spring' as const, stiffness: 70, damping: 12.5, delay }
          return (
            <motion.div
              key={i} className="bit"
              initial={{ x: first.x, y: first.y, z: 0, scale: first.scale, rotate: first.turn, opacity: 1 }}
              animate={{ x: s.x, y: s.y, z: s.z, scale: s.scale, rotate: s.turn + spin, opacity: figure === 'card' ? [1, 1, 0] : 1 }}
              transition={still ? { duration: 0 } : { ...fly, opacity: { duration: 1.25, times: [0, 0.88, 1] } }}
            >
              <motion.i
                className={`ink-${s.tone}`} style={{ animationDelay: `${s.wave * 0.09}s` }}
                initial={{ borderRadius: first.radius }} animate={{ borderRadius: s.radius }} transition={{ duration: still ? 0 : 0.45, delay: delay + 0.12 }}
              />
              {s.markTone && (
                <motion.b
                  key={`${n}`} className={`inlay ink-${s.markTone}${s.mark === 'o' ? ' dot' : ''}`} style={{ borderRadius: MARK[s.mark!], animationDelay: `${s.wave * 0.09}s` }}
                  initial={{ scale: 0 }} animate={{ scale: s.mark === 'o' ? 0.6 : 1 }} transition={still ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 14, delay: delay + 0.45 }}
                />
              )}
            </motion.div>
          )
        })}
      </motion.div>
    </div>
  )
}

/** 火箭升空时向下掠过的纸片 */
export function Rush() {
  const still = useReducedMotion()
  const bits = useMemo(
    () => Array.from({ length: 22 }, (_, i) => {
      const near = Math.random()
      return { left: `${(i * 37) % 100}%`, size: 6 + near * 16, time: 1.9 - near * 1.1, delay: Math.random() * 1.8, turn: Math.random() * 360, tone: i % 3 }
    }),
    []
  )
  if (still) return null
  return (
    <motion.div className="rush" aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6 }}>
      {bits.map((b, i) => (
        <motion.i
          key={i} className={`tone-${b.tone}`} style={{ left: b.left, width: b.size, height: b.size }}
          initial={{ y: '-10vh', rotate: b.turn }} animate={{ y: '110vh', rotate: b.turn + 120 }}
          transition={{ duration: b.time, delay: b.delay, repeat: Infinity, ease: 'linear' }}
        />
      ))}
    </motion.div>
  )
}
