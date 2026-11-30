import { AnimatePresence, motion } from 'framer-motion'
import { Activity, Cpu, Gauge, Network, X, Zap } from 'lucide-react'
import { CATEGORY_LABELS, type AnalysisResult, type RiskCategory } from '../types'

interface MLXRayDrawerProps {
  open: boolean
  onClose: () => void
  result: AnalysisResult | null
}

export default function MLXRayDrawer({ open, onClose, result }: MLXRayDrawerProps) {
  const probabilities = result?.probabilities ?? emptyProbabilities
  const topProbabilities = (Object.entries(probabilities) as Array<[RiskCategory, number]>)
    .sort((a, b) => b[1] - a[1])
  const vector = result?.embedding ?? []
  const bars = vector.slice(0, 56)

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            className="drawer-scrim"
            type="button"
            aria-label="Close diagnostics"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            className="xray-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="xray-title"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
          >
            <div className="xray-topline"><span className="xray-pulse" /> LIVE MODEL TRACE <button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
            <div className="xray-title-row">
              <div className="xray-icon"><Network size={20} /></div>
              <div>
                <div className="eyebrow">TECHNICAL EVALUATION</div>
                <h2 id="xray-title">ML X-Ray</h2>
              </div>
            </div>
            <p className="xray-intro">A live look at the on-device inference path. Policy text is processed in this app and is not sent to a server.</p>

            <div className="xray-metrics">
              <Metric icon={<Zap size={14} />} label="Execution backend" value={result?.engine ?? 'Waiting for scan'} accent={result?.engine === 'WebGPU'} />
              <Metric icon={<Cpu size={14} />} label="Model" value={result?.model ?? 'Not loaded'} />
              <Metric icon={<Activity size={14} />} label="Quantization" value={result?.quantization ?? 'q8 · on demand'} />
              <Metric icon={<Gauge size={14} />} label="Inference / clause" value={result ? `${result.latencyMsPerClause.toFixed(1)} ms` : '—'} />
            </div>

            <section className="xray-section">
              <div className="xray-section-heading"><span>384-D SEMANTIC EMBEDDING</span><span>{vector.length ? `${vector.length} values` : 'No tensor yet'}</span></div>
              <div className="tensor-wave" aria-label="Embedding vector waveform">
                {Array.from({ length: 56 }, (_, index) => {
                  const value = bars[index] ?? 0
                  const height = vector.length ? Math.max(7, Math.min(100, 10 + Math.abs(value) * 250)) : 8 + ((index * 17) % 14)
                  return <motion.i key={index} animate={{ height: `${height}%`, opacity: vector.length ? 0.45 + Math.abs(value) : 0.24 }} transition={{ duration: 0.35, delay: index * 0.004 }} />
                })}
              </div>
              <div className="tensor-axis"><span>0</span><span>28</span><span>55</span><span>dimensions</span></div>
            </section>

            <section className="xray-section">
              <div className="xray-section-heading"><span>SOFTMAX CLASS PROBABILITIES</span><span>normalized</span></div>
              <div className="probability-list">
                {topProbabilities.map(([category, probability]) => (
                  <div className="probability-row" key={category}>
                    <div className="probability-label"><span>{CATEGORY_LABELS[category]}</span><span>{Math.round(probability * 100)}%</span></div>
                    <div className="probability-track"><motion.i initial={{ width: 0 }} animate={{ width: `${Math.max(2, probability * 100)}%` }} transition={{ duration: 0.6 }} /></div>
                  </div>
                ))}
              </div>
            </section>

            <div className="xray-footnote">Model downloads happen only when needed. Add a trained 384-d classifier at <code>public/models/termguard_classifier.onnx</code> to replace the multilingual prototype head.</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}

function Metric({ icon, label, value, accent = false }: { icon: React.ReactNode; label: string; value: string; accent?: boolean }) {
  return (
    <div className="xray-metric">
      <div className="metric-icon">{icon}</div>
      <div><span>{label}</span><strong className={accent ? 'metric-accent' : ''}>{value}</strong></div>
    </div>
  )
}

const emptyProbabilities: Record<RiskCategory, number> = {
  data_selling: 0,
  billing: 0,
  arbitration: 0,
  termination: 0,
  data_collection: 0,
  protections: 0,
}
