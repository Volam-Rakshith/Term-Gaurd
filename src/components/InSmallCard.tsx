import { useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Copy, Download, Share2, Sparkles } from 'lucide-react'
import type { ClauseFinding } from '../types'
import { copyTextToClipboard, downloadBlob, shareOrDownloadImage } from '../utils/platformBridge'

interface InSmallCardProps {
  summary: string[]
  riskScore: number
  findings: ClauseFinding[]
  isTranslated: boolean
}

export default function InSmallCard({ summary, riskScore, findings, isTranslated }: InSmallCardProps) {
  const [notice, setNotice] = useState('')
  const shareText = [
    `TermGuard policy snapshot: ${riskScore}/100 risk`,
    ...summary.map((item) => `• ${item}`),
  ].join('\n')

  async function shareCard() {
    try {
      const blob = await createSummaryCardBlob(summary, riskScore, findings.length)
      await shareOrDownloadImage(blob, 'termguard-policy-snapshot.png', shareText)
      setNotice('Share card ready')
      window.setTimeout(() => setNotice(''), 2600)
    } catch {
      setNotice('Could not prepare the share card')
      window.setTimeout(() => setNotice(''), 2600)
    }
  }

  async function downloadCard() {
    try {
      const blob = await createSummaryCardBlob(summary, riskScore, findings.length)
      downloadBlob(blob, 'termguard-policy-snapshot.png')
      setNotice('PNG downloaded')
      window.setTimeout(() => setNotice(''), 2600)
    } catch {
      setNotice('Could not render the PNG')
      window.setTimeout(() => setNotice(''), 2600)
    }
  }

  async function copySummary() {
    try {
      await copyTextToClipboard(shareText)
      setNotice('Summary copied')
      window.setTimeout(() => setNotice(''), 2600)
    } catch {
      setNotice('Clipboard access is unavailable')
      window.setTimeout(() => setNotice(''), 2600)
    }
  }

  return (
    <motion.section
      className="small-card glass-panel"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, delay: 0.08 }}
      aria-labelledby="small-title"
    >
      <div className="small-card-heading">
        <div className="small-card-mark"><Sparkles size={16} /></div>
        <div>
          <div className="eyebrow">THE SHORT VERSION</div>
          <h3 id="small-title">What it actually does <span>(in small)</span></h3>
        </div>
        <span className="summary-locale">{isTranslated ? 'Translated' : 'Plain English'}</span>
      </div>

      <ul className="summary-list">
        {summary.map((item, index) => (
          <motion.li
            key={`${index}-${item}`}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.12 + index * 0.055 }}
          >
            <span className="summary-index">0{index + 1}</span>
            <span>{item}</span>
          </motion.li>
        ))}
      </ul>

      <div className="summary-footer">
        <span className="summary-footnote">
          {findings.length > 0
            ? `${findings.length} notable clause${findings.length === 1 ? '' : 's'} found`
            : 'No strong red flags detected'}
        </span>
        <div className="summary-actions">
          <button className="icon-action" type="button" onClick={copySummary} title="Copy summary" aria-label="Copy summary">
            <Copy size={15} />
          </button>
          <button className="icon-action" type="button" onClick={downloadCard} title="Download Instagram-sized PNG" aria-label="Download summary card">
            <Download size={15} />
          </button>
          <button className="button button-share" type="button" onClick={shareCard}>
            <Share2 size={14} /> Share card
          </button>
        </div>
      </div>
      {notice && (
        <div className="copy-notice" role="status"><Check size={13} />{notice}</div>
      )}
    </motion.section>
  )
}

export async function createSummaryCardBlob(summary: string[], riskScore: number, findingCount: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable in this browser.')

  const gradient = context.createLinearGradient(60, 0, 1020, 1350)
  gradient.addColorStop(0, '#111c20')
  gradient.addColorStop(0.55, '#0d111a')
  gradient.addColorStop(1, '#172120')
  context.fillStyle = gradient
  roundedRect(context, 0, 0, 1080, 1350, 56)
  context.fill()

  context.strokeStyle = 'rgba(140, 241, 199, 0.26)'
  context.lineWidth = 2
  roundedRect(context, 22, 22, 1036, 1306, 42)
  context.stroke()

  const glow = context.createRadialGradient(880, 125, 20, 880, 125, 520)
  glow.addColorStop(0, 'rgba(85, 232, 186, 0.2)')
  glow.addColorStop(1, 'rgba(85, 232, 186, 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, 1080, 620)

  context.fillStyle = '#82edc5'
  context.beginPath()
  context.arc(96, 100, 27, 0, Math.PI * 2)
  context.fill()
  context.strokeStyle = '#10322b'
  context.lineWidth = 4
  context.beginPath()
  context.moveTo(84, 100)
  context.lineTo(93, 109)
  context.lineTo(109, 90)
  context.stroke()

  context.fillStyle = '#eaf5f0'
  context.font = '700 36px Inter, Arial, sans-serif'
  context.fillText('TERMGUARD', 142, 111)
  context.fillStyle = '#82edc5'
  context.font = '600 24px Inter, Arial, sans-serif'
  context.fillText('POLICY SNAPSHOT', 65, 206)

  const riskColor = riskScore >= 56 ? '#ff7881' : riskScore >= 26 ? '#f6c46f' : '#82edc5'
  context.fillStyle = '#eef4f1'
  context.font = '700 164px Inter, Arial, sans-serif'
  context.fillText(String(riskScore), 65, 392)
  context.fillStyle = '#8da29a'
  context.font = '500 36px Inter, Arial, sans-serif'
  context.fillText('/ 100 RISK SCORE', 72 + context.measureText(String(riskScore)).width, 388)
  context.fillStyle = riskColor
  context.font = '600 27px Inter, Arial, sans-serif'
  context.fillText(riskScore >= 56 ? 'HIGH RISK' : riskScore >= 26 ? 'WORTH A CLOSER LOOK' : 'LOOKING GOOD', 72, 448)

  context.strokeStyle = 'rgba(198, 221, 211, 0.16)'
  context.beginPath()
  context.moveTo(65, 505)
  context.lineTo(1015, 505)
  context.stroke()

  context.fillStyle = '#eef4f1'
  context.font = '700 34px Inter, Arial, sans-serif'
  context.fillText('THE SMALL PRINT, MADE SMALLER', 65, 578)

  let y = 658
  const visibleSummary = summary.slice(0, 4)
  visibleSummary.forEach((item, index) => {
    context.fillStyle = 'rgba(130, 237, 197, 0.12)'
    roundedRect(context, 65, y - 34, 47, 47, 16)
    context.fill()
    context.fillStyle = '#82edc5'
    context.font = '700 20px Inter, Arial, sans-serif'
    context.fillText(String(index + 1).padStart(2, '0'), 75, y - 3)
    context.fillStyle = '#d7e2dc'
    context.font = '400 28px Inter, Arial, sans-serif'
    const lines = wrapCanvasText(context, item, 850)
    lines.slice(0, 2).forEach((line, lineIndex) => context.fillText(line, 138, y + lineIndex * 38))
    y += Math.max(128, Math.min(lines.length, 2) * 39 + 64)
  })

  context.fillStyle = '#8da29a'
  context.font = '500 21px Inter, Arial, sans-serif'
  context.fillText(`${findingCount} notable clause${findingCount === 1 ? '' : 's'} · analyzed on your device`, 65, 1248)
  context.fillStyle = '#60756c'
  context.font = '400 19px Inter, Arial, sans-serif'
  context.fillText('A helpful signal, not legal advice. TermGuard', 65, 1290)

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not render the summary image.')), 'image/png')
  })
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath()
  context.roundRect(x, y, width, height, radius)
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines
}
