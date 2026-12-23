import { motion, useReducedMotion } from 'motion/react'

/** 四分之一圆拼成的 G，和卡面花纹同一套形状。打开软件时各片转到位。 */
export function Logo({ size = 28 }: { size?: number }) {
  const still = useReducedMotion()
  const turn = (from: number, delay: number) => ({
    initial: still ? false : { rotate: from, opacity: 0 },
    animate: { rotate: 0, opacity: 1 },
    transition: { type: 'spring' as const, stiffness: 110, damping: 13, delay }
  })
  return (
    <svg className="logo" width={size} height={size} viewBox="80 80 352 352" aria-hidden>
      <motion.path {...turn(-180, 0.1)} style={{ transformBox: 'view-box', originX: '50%', originY: '50%' }} fill="#fff" d="M256 88a168 168 0 0 0 0 336v-96a72 72 0 0 1 0-144z" />
      <motion.path {...turn(180, 0.25)} style={{ transformBox: 'view-box', originX: '50%', originY: '50%' }} fill="#ffc928" d="M256 256h168a168 168 0 0 1-168 168z" />
      <motion.path {...turn(90, 0.4)} style={{ transformBox: 'view-box', originX: '50%', originY: '50%' }} fill="var(--tint, #aeb8ff)" d="M256 88h96a96 96 0 0 1-96 96z" />
    </svg>
  )
}
