import '@fontsource-variable/unbounded'
import '@fontsource-variable/noto-sans-sc'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
    <App />
  </MotionConfig>
)
