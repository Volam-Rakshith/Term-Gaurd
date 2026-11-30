import { motion } from 'framer-motion'

interface RiskGaugeProps {
  score: number
}

export default function RiskGauge({ score }: RiskGaugeProps) {
  const safeScore = Math.max(0, Math.min(100, Math.round(score)))
  const circumference = 2 * Math.PI * 47
  const color = safeScore >= 56 ? '#ff6b77' : safeScore >= 26 ? '#f6bf68' : '#74e9bb'
  const label = safeScore >= 56 ? 'High risk' : safeScore >= 26 ? 'Needs a look' : 'Looking good'

  return (
    <div className="risk-gauge" aria-label={`Policy risk score ${safeScore} out of 100, ${label}`}>
      <svg viewBox="0 0 120 120" role="img" aria-hidden="true">
        <circle className="gauge-track" cx="60" cy="60" r="47" />
        <motion.circle
          className="gauge-value"
          cx="60"
          cy="60"
          r="47"
          style={{ stroke: color, filter: `drop-shadow(0 0 8px ${color}66)` }}
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference * (1 - safeScore / 100) }}
          transition={{ type: 'spring', stiffness: 38, damping: 13, mass: 0.9 }}
        />
      </svg>
      <div className="gauge-copy">
        <motion.span
          key={safeScore}
          className="gauge-number"
          initial={{ opacity: 0, y: 7, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 240, damping: 20 }}
        >
          {safeScore}
        </motion.span>
        <span className="gauge-out-of">/ 100</span>
      </div>
      <span className="gauge-status" style={{ color }}>{label}</span>
    </div>
  )
}
