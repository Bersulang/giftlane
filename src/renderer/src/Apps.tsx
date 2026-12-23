import Matter from 'matter-js'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildIcons, ICONS } from './icons'

/**
 * 卡面画面：礼品卡余额能换来的东西。立体图标从卡片上方掉进来，互相碰撞、堆在一起。
 * 坐标：卡面宽 4、高 2，中心是原点；碰撞在平面里算，画面是真三维。
 */
const PX = 100 // 碰撞引擎里 1 个单位对应的像素
/** 画布比卡面大：上面留出图标掉下来和被抛起的空间。和样式里的 .apps 对应 */
const VIEW = { left: -2.3, right: 2.3, bottom: -1.2, top: 2.7 }
const EYE = 7.5
const STAR = ICONS.findIndex((i) => i.name === '收藏')

export interface AppsProps {
  /** 接收鼠标的卡面区域 */
  pad: RefObject<HTMLElement | null>
  /** 图标个数 */
  count: number
  /** 变化时旧图标倒出去，新图标落进来 */
  refill: string
  /** 名字每变一次，有一个图标蹦一下 */
  hop: string
  /** 下单成功：一起蹦，再掉几颗星星 */
  party: boolean
  paused: boolean
}

interface Item {
  body: Matter.Body
  mesh: THREE.Mesh
  size: number
  /** 前后左右的倾斜，只影响画面 */
  rx: number; ry: number; vx: number; vy: number
  restX: number; restY: number
  lift: number
  /** 大于 0 表示正在飞走，到 0 就移除 */
  gone: number
}

export function Apps(props: AppsProps) {
  const still = !!useReducedMotion()
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef(props)
  live.current = props
  const act = useRef({ refill: () => {}, adjust: () => {}, hop: () => {}, party: () => {} })

  useEffect(() => {
    const cv = canvas.current!
    const pad = live.current.pad.current!
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, powerPreference: 'low-power' })
    } catch {
      return // 没有显卡加速时，只显示下面的纯色渐变
    }
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2))
    renderer.setSize(cv.clientWidth, cv.clientHeight, false)
    renderer.toneMapping = THREE.NeutralToneMapping // 保住图标的鲜艳
    renderer.toneMappingExposure = 0.98
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    scene.environment = pmrem.fromScene(room, 0.03).texture
    scene.environmentIntensity = 0.42
    const sun = new THREE.DirectionalLight('#ffffff', 2.05)
    sun.position.set(-2.4, 4.2, 5)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    Object.assign(sun.shadow.camera, { left: -3.2, right: 3.2, top: 3.4, bottom: -3, near: 0.5, far: 14 })
    sun.shadow.radius = 5
    sun.shadow.bias = -0.0006
    scene.add(sun)
    // 卡面本身透明，只接影子
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.ShadowMaterial({ opacity: 0.42 }))
    wall.position.z = -0.3
    wall.receiveShadow = true
    scene.add(wall)

    const geometry = buildIcons()
    const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.16 })
    const camera = new THREE.PerspectiveCamera()
    const look = (ex: number, ey: number) => {
      // 眼睛偏移时，卡面这一层不动，前后的东西有视差
      const near = 1
      const k = near / EYE
      camera.position.set(ex, ey, EYE)
      camera.projectionMatrix.makePerspective((VIEW.left - ex) * k, (VIEW.right - ex) * k, (VIEW.top - ey) * k, (VIEW.bottom - ey) * k, near, 30)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }

    const engine = Matter.Engine.create({ enableSleeping: false, positionIterations: 8 })
    const fixed = (x: number, y: number, w: number, h: number) => Matter.Bodies.rectangle(x * PX, -y * PX, w * PX, h * PX, { isStatic: true, friction: 0.5, restitution: 0.3 })
    Matter.Composite.add(engine.world, [fixed(0, -2, 12, 2), fixed(-3, 3, 2, 12), fixed(3, 3, 2, 12), fixed(0, 5.6, 12, 2)])

    let items: Item[] = []
    const later: { at: number; run: () => void }[] = []
    let time = 0
    let bag: number[] = []
    /** 每种图标轮着来，不会一次掉下好几个一样的 */
    const pick = () => {
      if (!bag.length) bag = ICONS.map((_, i) => i).sort(() => Math.random() - 0.5)
      return bag.pop()!
    }
    const drop = (kind = pick()) => {
      const size = 0.255 + Math.random() * 0.075
      const x = (Math.random() - 0.5) * 2.9
      const body = Matter.Bodies.rectangle(x * PX, -(2.5 + Math.random() * 0.9) * PX, size * 2 * PX, size * 2 * PX, {
        chamfer: { radius: size * 0.52 * PX }, restitution: 0.42, friction: 0.35, frictionAir: 0.006, density: 0.0012, angle: (Math.random() - 0.5) * 1.6
      })
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 3, y: 5 })
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.16)
      const mesh = new THREE.Mesh(geometry[kind], material)
      mesh.castShadow = mesh.receiveShadow = true
      scene.add(mesh)
      Matter.Composite.add(engine.world, body)
      items.push({ body, mesh, size, rx: Math.random() * 2 - 1, ry: Math.random() * 2 - 1, vx: 0, vy: 0, restX: (Math.random() - 0.5) * 0.3, restY: (Math.random() - 0.5) * 0.36, lift: 0, gone: 0 })
    }
    const toss = (it: Item) => {
      if (it.gone) return
      it.gone = 0.5
      it.body.collisionFilter.mask = 0 // 不再和别的东西相撞
      Matter.Body.setVelocity(it.body, { x: (it.body.position.x / PX) * 1.6 + (Math.random() - 0.5) * 4, y: -14 - Math.random() * 5 })
      Matter.Body.setAngularVelocity(it.body, (Math.random() - 0.5) * 0.5)
    }
    const kick = (it: Item, power: number) => {
      Matter.Body.setVelocity(it.body, { x: it.body.velocity.x + (Math.random() - 0.5) * power * 0.7, y: -power * (0.75 + Math.random() * 0.5) })
      Matter.Body.setAngularVelocity(it.body, (Math.random() - 0.5) * 0.22)
      it.vx += (Math.random() - 0.5) * 9
      it.vy += (Math.random() - 0.5) * 9
    }
    const waiting = { n: 0 }
    const rain = (n: number, from: number) => {
      for (let i = 0; i < n; i++) {
        waiting.n++
        later.push({ at: time + from + i * 0.065, run: () => { waiting.n--; drop() } })
      }
    }
    const staying = () => items.filter((i) => !i.gone)
    act.current = {
      refill: () => {
        later.length = 0
        waiting.n = 0
        staying().forEach(toss)
        rain(live.current.count, 0.22)
      },
      adjust: () => {
        const have = staying().length + waiting.n
        const want = live.current.count
        if (want > have) rain(want - have, 0)
        else staying().slice(0, have - want).forEach(toss)
      },
      hop: () => {
        const all = staying()
        if (all.length) kick(all[Math.floor(Math.random() * all.length)], 7)
      },
      party: () => {
        for (const at of [1, 1.65, 2.3]) later.push({ at: time + at, run: () => staying().forEach((i) => kick(i, 9)) })
        for (let i = 0; i < 4; i++) later.push({ at: time + 1.2 + i * 0.18, run: () => drop(STAR) })
      }
    }

    const mouse = { x: 0, y: 0, inside: false, held: null as Item | null, ex: 0, ey: 0, moved: 0 }
    const place = (e: PointerEvent) => {
      mouse.x = (e.offsetX / pad.clientWidth - 0.5) * 4
      mouse.y = (0.5 - e.offsetY / pad.clientHeight) * 2
      mouse.inside = true
      mouse.moved = time
    }
    const under = () => {
      let best: Item | null = null
      let far = Infinity
      for (const it of items) {
        if (it.gone) continue
        const d = Math.hypot(it.body.position.x / PX - mouse.x, -it.body.position.y / PX - mouse.y)
        if (d < it.size * 1.25 && d < far) [best, far] = [it, d]
      }
      return best
    }
    const press = (e: PointerEvent) => {
      place(e)
      mouse.held = under()
      if (mouse.held) pad.setPointerCapture(e.pointerId) // 拖到卡片外面也抓得住
      else {
        // 点在空处：把周围的图标震开
        for (const it of staying()) {
          const dx = it.body.position.x / PX - mouse.x
          const dy = -it.body.position.y / PX - mouse.y
          const d = Math.hypot(dx, dy) + 0.15
          const push = 13 / (1 + d * 1.6)
          Matter.Body.setVelocity(it.body, { x: (dx / d) * push, y: -(dy / d) * push * 0.7 - 5 / (1 + d) })
          Matter.Body.setAngularVelocity(it.body, (Math.random() - 0.5) * 0.3)
          it.vx += (dy / d) * push * 0.5
          it.vy += (dx / d) * push * 0.5
        }
      }
    }
    const release = () => {
      if (!mouse.held) return
      const { body } = mouse.held
      const v = Math.hypot(body.velocity.x, body.velocity.y)
      if (v > 24) Matter.Body.setVelocity(body, { x: (body.velocity.x / v) * 24, y: (body.velocity.y / v) * 24 })
      mouse.held = null
    }
    const leave = () => { if (!mouse.held) mouse.inside = false }
    pad.addEventListener('pointermove', place)
    pad.addEventListener('pointerleave', leave)
    pad.addEventListener('pointerdown', press)
    pad.addEventListener('pointerup', release)
    pad.addEventListener('pointercancel', release)
    pad.addEventListener('lostpointercapture', release) // 切走窗口之类的情况，别让图标一直粘在手上

    const TICK = 1 / 120
    const tick = () => {
      time += TICK
      for (let i = later.length - 1; i >= 0; i--) if (later[i].at <= time) later.splice(i, 1)[0].run()
      // 卡片往哪边歪，图标就往哪边滚
      engine.gravity.x = mouse.inside && !mouse.held ? mouse.x * 0.2 : 0
      engine.gravity.y = 1.15
      const hovered = mouse.inside && !mouse.held ? under() : null
      if (mouse.held) {
        const { body, size } = mouse.held
        const tx = Math.max(-2 + size, Math.min(2 - size, mouse.x)) * PX
        const ty = -Math.max(-1 + size, Math.min(2.4, mouse.y)) * PX
        const limit = (n: number) => Math.max(-30, Math.min(30, n))
        Matter.Body.setVelocity(body, { x: limit((tx - body.position.x) * 0.3), y: limit((ty - body.position.y) * 0.3) })
        Matter.Body.setAngularVelocity(body, body.angularVelocity * 0.9 - Math.sin(body.angle) * 0.012)
      }
      Matter.Engine.update(engine, TICK * 1000)
      for (const it of items) {
        const { velocity } = it.body
        // 飞的时候跟着速度翻，落稳了回到微微倾斜
        const wantX = it === mouse.held ? velocity.y * 0.05 : it.restX + Math.max(-0.75, Math.min(0.75, velocity.y * 0.07))
        const wantY = it === mouse.held ? velocity.x * 0.05 : it.restY + Math.max(-0.75, Math.min(0.75, velocity.x * 0.07))
        it.vx = (it.vx + (wantX - it.rx) * 90 * TICK) * Math.exp(-7 * TICK)
        it.vy = (it.vy + (wantY - it.ry) * 90 * TICK) * Math.exp(-7 * TICK)
        it.rx = Math.max(-1.1, Math.min(1.1, it.rx + it.vx * TICK))
        it.ry = Math.max(-1.1, Math.min(1.1, it.ry + it.vy * TICK))
        it.lift += ((it === mouse.held ? 0.75 : it === hovered ? 0.2 : 0) - it.lift) * (1 - Math.exp(-14 * TICK))
        if (it.gone) it.gone = Math.max(0.0001, it.gone - TICK)
      }
      items = items.filter((it) => {
        if (it.gone !== 0.0001) return true
        scene.remove(it.mesh)
        Matter.Composite.remove(engine.world, it.body)
        return false
      })
      const ease = 1 - Math.exp(-6 * TICK)
      mouse.ex += ((mouse.inside ? Math.max(-2, Math.min(2, mouse.x)) * 0.7 : 0) - mouse.ex) * ease
      mouse.ey += ((mouse.inside ? Math.max(-1, Math.min(1, mouse.y)) * 0.5 : 0) + 0.35 - mouse.ey) * ease
      pad.style.cursor = mouse.held ? 'grabbing' : hovered ? 'grab' : 'pointer'
    }
    const spin = new THREE.Quaternion()
    const tilt = new THREE.Quaternion()
    const euler = new THREE.Euler()
    const Z = new THREE.Vector3(0, 0, 1)
    const draw = () => {
      for (const it of items) {
        it.mesh.position.set(it.body.position.x / PX, -it.body.position.y / PX, it.lift)
        it.mesh.quaternion.copy(tilt.setFromEuler(euler.set(it.rx, it.ry, 0))).multiply(spin.setFromAxisAngle(Z, -it.body.angle))
        it.mesh.scale.setScalar(it.size * (1 + it.lift * 0.1) * (it.gone ? Math.min(1, it.gone * 5) : 1))
      }
      look(mouse.ex, mouse.ey)
      renderer.render(scene, camera)
    }

    if (still) {
      // 系统关了动画：算到落稳，直接画最后的样子
      const settle = () => {
        for (let i = 0; i < 420; i++) tick()
        draw()
      }
      act.current.hop = act.current.party = () => {}
      const { refill, adjust } = act.current
      act.current.refill = () => { refill(); settle() }
      act.current.adjust = () => { adjust(); settle() }
      rain(live.current.count, 0)
      settle()
    } else rain(live.current.count, 0.35)

    let frame = 0
    let last = performance.now()
    let debt = 0
    let calm = 0
    let slow = 0
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      const gap = (now - last) / 1000
      last = now
      if (live.current.paused || still) return
      debt = Math.min(debt + gap, 0.05)
      while (debt >= TICK) {
        tick()
        debt -= TICK
      }
      // 都停稳了、也没人碰，就不再重画，省电
      const busy = later.length > 0 || mouse.held || time - mouse.moved < 1.2 || items.some((i) => i.gone || i.body.speed > 0.12 || Math.abs(i.vx) + Math.abs(i.vy) > 0.02)
      calm = busy ? 0 : calm + gap
      if (calm < 0.6) draw()
      slow = gap > 0.024 && gap < 0.2 ? slow + 1 : Math.max(0, slow - 0.5)
      if (slow > 30 && renderer.getPixelRatio() > 1) {
        // 显卡吃力就降低画质
        renderer.setPixelRatio(1)
        renderer.setSize(cv.clientWidth, cv.clientHeight, false)
        slow = 0
      }
    }
    frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame)
      pad.removeEventListener('pointermove', place)
      pad.removeEventListener('pointerleave', leave)
      pad.removeEventListener('pointerdown', press)
      pad.removeEventListener('pointerup', release)
      pad.removeEventListener('pointercancel', release)
      pad.removeEventListener('lostpointercapture', release)
      Matter.Engine.clear(engine)
      geometry.forEach((g) => g.dispose())
      material.dispose()
      room.dispose()
      pmrem.dispose()
      renderer.dispose()
    }
  }, [still])

  // 先于下面几个执行，跳过首次渲染
  const ready = useRef(false)
  useEffect(() => { if (ready.current) act.current.refill() }, [props.refill])
  useEffect(() => { if (ready.current) act.current.adjust() }, [props.count])
  useEffect(() => { if (ready.current) act.current.hop() }, [props.hop])
  useEffect(() => { if (ready.current && props.party) act.current.party() }, [props.party])
  useEffect(() => { ready.current = true }, [])

  return <canvas ref={canvas} className="apps" aria-hidden />
}
