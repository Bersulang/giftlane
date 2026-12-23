/** 包装纸花纹：每格一个四分之一圆，转动角度决定图案。 */
export const COLS = 8
export const ROWS = 4

export interface Tile {
  turn: number
  tone: 0 | 1 | 2
  /** 理好之后的朝向：每四格拼成一个整圆 */
  neat: number
}

/** 面额不同，花纹不同；同一面额每次都一样 */
export function pattern(seed: number): Tile[] {
  let x = (Math.round(seed * 100) + 7919) >>> 0
  const next = () => {
    x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x9e3779b9) >>> 0
    return x / 2 ** 32
  }
  return Array.from({ length: COLS * ROWS }, (_, i) => {
    const c = i % COLS
    const r = Math.floor(i / COLS)
    const right = c % 2
    const bottom = r % 2
    return { turn: Math.floor(next() * 4), tone: Math.floor(next() * 3) as Tile['tone'], neat: bottom ? (right ? 0 : 1) : right ? 3 : 2 }
  })
}

export interface Hue {
  name: string
  base: string
  deep: string
  tint: string
}
// 都压低了饱和度，久看不刺眼；白字放在上面仍然清楚（对比度不低于 4.5）
const HUES: Hue[] = [
  { name: 'lake', base: '#2b7a96', deep: '#1b5a72', tint: '#b2dcea' },
  { name: 'blue', base: '#4560c4', deep: '#30469a', tint: '#bccaf5' },
  { name: 'sage', base: '#2f7a66', deep: '#1f5a4b', tint: '#a9d9ca' }
]
const OTHER: Hue = { name: 'lavender', base: '#6d5fb3', deep: '#50448c', tint: '#cfc7f2' }
/** 三档面额各一种颜色，其他金额用第四种 */
export const hueFor = (amount: number, presets: number[]): Hue => HUES[presets.indexOf(amount)] ?? OTHER
