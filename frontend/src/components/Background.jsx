import { motion } from 'framer-motion'

/** Decorative ambient layer: grid, drifting gradient orbs and fine noise. */
export default function Background() {
  return (
    <div className="bg-decor" aria-hidden="true">
      <div className="bg-grid" />
      <motion.div
        className="orb orb--blue"
        animate={{ x: [0, 70, -40, 0], y: [0, -50, 35, 0] }}
        transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="orb orb--gold"
        animate={{ x: [0, -60, 40, 0], y: [0, 40, -30, 0] }}
        transition={{ duration: 30, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="orb orb--mint"
        animate={{ x: [0, 45, -25, 0], y: [0, 30, -45, 0] }}
        transition={{ duration: 34, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="bg-noise" />
    </div>
  )
}
