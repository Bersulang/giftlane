import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** 自己画的 App 风格图标：一块圆角底板，上面凸起一个图案。坐标都在 -1 到 1 之间。 */
type Draw = (s: THREE.Shape) => void
interface Part { shapes: THREE.Shape[]; color: string; lift?: number }
interface Icon { name: string; from: string; to: string; parts: Part[] }

const shape = (draw: Draw) => {
  const s = new THREE.Shape()
  draw(s)
  return s
}
const circle = (x: number, y: number, r: number, ry = r) => shape((s) => s.absellipse(x, y, r, ry, 0, Math.PI * 2, false, 0))
const box = (x: number, y: number, w: number, h: number, r: number) => shape((s) => {
  const [l, b] = [x - w / 2, y - h / 2]
  s.moveTo(l + r, b)
  s.lineTo(l + w - r, b).absarc(l + w - r, b + r, r, -Math.PI / 2, 0, false)
  s.lineTo(l + w, b + h - r).absarc(l + w - r, b + h - r, r, 0, Math.PI / 2, false)
  s.lineTo(l + r, b + h).absarc(l + r, b + h - r, r, Math.PI / 2, Math.PI, false)
  s.lineTo(l, b + r).absarc(l + r, b + r, r, Math.PI, Math.PI * 1.5, false)
})
const poly = (...points: [number, number][]) => shape((s) => {
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)))
  s.closePath()
})
const star = (r: number, x = 0, y = 0) => poly(...Array.from({ length: 10 }, (_, i): [number, number] => {
  const a = Math.PI / 2 + (i * Math.PI) / 5
  const d = i % 2 ? r * 0.5 : r
  return [x + Math.cos(a) * d, y + Math.sin(a) * d]
}))
const arc = (r: number, w: number, a0: number, a1: number) => shape((s) => {
  s.absarc(0, -0.08, r, a0, a1, false)
  s.absarc(0, -0.08, r - w, a1, a0, true)
})
const WHITE = '#ffffff'

export const ICONS: Icon[] = [
  { name: '游戏', from: '#8f6bff', to: '#5a2be8', parts: [
    { color: WHITE, shapes: [shape((s) => {
      s.moveTo(-0.34, 0.36)
      s.bezierCurveTo(-0.78, 0.42, -0.84, 0, -0.86, -0.3)
      s.bezierCurveTo(-0.86, -0.62, -0.56, -0.56, -0.34, -0.2)
      s.lineTo(0.34, -0.2)
      s.bezierCurveTo(0.56, -0.56, 0.86, -0.62, 0.86, -0.3)
      s.bezierCurveTo(0.84, 0, 0.78, 0.42, 0.34, 0.36)
      s.closePath()
    })] },
    { color: '#5a2be8', lift: 0.1, shapes: [box(-0.4, 0.08, 0.34, 0.11, 0.03), box(-0.4, 0.08, 0.11, 0.34, 0.03), circle(0.32, 0.02, 0.08), circle(0.52, 0.16, 0.08)] }
  ] },
  { name: '音乐', from: '#ff6f91', to: '#f0224f', parts: [{ color: WHITE, shapes: [circle(-0.4, -0.46, 0.24, 0.19), circle(0.36, -0.32, 0.24, 0.19), poly([-0.27, -0.46], [-0.16, -0.46], [-0.16, 0.5], [-0.27, 0.5]), poly([0.49, -0.32], [0.6, -0.32], [0.6, 0.66], [0.49, 0.66]), poly([-0.27, 0.32], [0.6, 0.48], [0.6, 0.74], [-0.27, 0.58])] }] },
  { name: '电影票', from: '#ffd24a', to: '#ff9d0a', parts: [
    { color: WHITE, shapes: [shape((s) => {
      s.moveTo(-0.8, -0.46)
      s.lineTo(0.8, -0.46)
      s.lineTo(0.8, -0.17)
      s.absarc(0.8, 0, 0.17, -Math.PI / 2, Math.PI / 2, true)
      s.lineTo(0.8, 0.46)
      s.lineTo(-0.8, 0.46)
      s.lineTo(-0.8, 0.17)
      s.absarc(-0.8, 0, 0.17, Math.PI / 2, -Math.PI / 2, true)
      s.closePath()
    })] },
    { color: '#ff9d0a', lift: 0.1, shapes: [star(0.27, 0, -0.01)] }
  ] },
  { name: '云存储', from: '#6fd3ff', to: '#1b8dff', parts: [{ color: WHITE, shapes: [circle(-0.4, -0.12, 0.3), circle(0.02, 0.12, 0.42), circle(0.46, -0.1, 0.32), box(0.02, -0.26, 1.05, 0.32, 0.15)] }] },
  { name: '收藏', from: '#ffe25a', to: '#ffb300', parts: [{ color: WHITE, shapes: [star(0.82, 0, -0.05)] }] },
  { name: '图书', from: '#ffa04d', to: '#f4640d', parts: [{ color: WHITE, shapes: [
    shape((s) => { s.moveTo(-0.05, -0.5); s.bezierCurveTo(-0.3, -0.34, -0.6, -0.34, -0.82, -0.42); s.lineTo(-0.82, 0.44); s.bezierCurveTo(-0.6, 0.54, -0.3, 0.52, -0.05, 0.36); s.closePath() }),
    shape((s) => { s.moveTo(0.05, -0.5); s.lineTo(0.05, 0.36); s.bezierCurveTo(0.3, 0.52, 0.6, 0.54, 0.82, 0.44); s.lineTo(0.82, -0.42); s.bezierCurveTo(0.6, -0.34, 0.3, -0.34, 0.05, -0.5) })
  ] }] },
  { name: '视频', from: '#4a4f73', to: '#1b1e3d', parts: [{ color: WHITE, shapes: [poly([-0.42, -0.62], [0.68, 0], [-0.42, 0.62])] }] },
  { name: '健康', from: '#ffffff', to: '#e6e9f7', parts: [{ color: '#ff3b62', shapes: [shape((s) => {
    s.moveTo(0, -0.68)
    s.bezierCurveTo(-0.95, -0.08, -0.82, 0.62, -0.38, 0.62)
    s.bezierCurveTo(-0.16, 0.62, -0.04, 0.46, 0, 0.32)
    s.bezierCurveTo(0.04, 0.46, 0.16, 0.62, 0.38, 0.62)
    s.bezierCurveTo(0.82, 0.62, 0.95, -0.08, 0, -0.68)
  })] }] },
  { name: '聊天', from: '#6ff08a', to: '#12bf4c', parts: [
    { color: WHITE, shapes: [box(0, 0.1, 1.44, 0.96, 0.4), poly([-0.5, -0.2], [-0.1, -0.34], [-0.56, -0.72])] },
    { color: '#12bf4c', lift: 0.1, shapes: [circle(-0.36, 0.1, 0.1), circle(0, 0.1, 0.1), circle(0.36, 0.1, 0.1)] }
  ] },
  { name: '相机', from: '#dfe4f5', to: '#a9b2d3', parts: [
    { color: '#2b3052', shapes: [box(0, -0.06, 1.5, 0.96, 0.2), box(0, 0.42, 0.62, 0.34, 0.1)] },
    { color: WHITE, lift: 0.1, shapes: [circle(0, -0.06, 0.34)] },
    { color: '#3d7bff', lift: 0.17, shapes: [circle(0, -0.06, 0.2)] }
  ] },
  { name: '听歌', from: '#38e0d0', to: '#0798a8', parts: [{ color: WHITE, shapes: [arc(0.74, 0.17, 0, Math.PI), box(-0.58, -0.26, 0.32, 0.6, 0.13), box(0.58, -0.26, 0.32, 0.6, 0.13)] }] }
]

/** 每种图标做成一份几何体：底板带上浅下深的渐变，图案凸起，全部合并成一次绘制 */
export function buildIcons(): THREE.BufferGeometry[] {
  const plate = new THREE.ExtrudeGeometry(box(0, 0, 1.84, 1.84, 0.46), { depth: 0.44, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 5, curveSegments: 14 })
  plate.translate(0, 0, -0.3)
  const paint = (g: THREE.BufferGeometry, color: (y: number) => THREE.Color) => {
    const at = g.getAttribute('position')
    const rgb = new Float32Array(at.count * 3)
    for (let i = 0; i < at.count; i++) color(at.getY(i)).toArray(rgb, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
    return g
  }
  const mix = new THREE.Color()
  return ICONS.map((icon) => {
    const [top, low] = [new THREE.Color(icon.from), new THREE.Color(icon.to)]
    const pieces = [paint(plate.clone(), (y) => mix.copy(low).lerp(top, (y + 1) / 2))]
    for (const part of icon.parts) {
      const c = new THREE.Color(part.color)
      for (const s of part.shapes) {
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.035, bevelSegments: 3, curveSegments: 18 })
        g.scale(0.78, 0.78, 1)
        g.translate(0, 0, 0.24 + (part.lift ?? 0))
        pieces.push(paint(g, () => c))
      }
    }
    return mergeGeometries(pieces)
  })
}
