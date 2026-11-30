import { useEffect } from 'react'
import { FileText, MousePointer2 } from 'lucide-react'
import { CATEGORY_LABELS, type ClauseFinding } from '../types'

interface DocumentHighlighterProps {
  text: string
  findings: ClauseFinding[]
  selectedFindingId: string | null
  onSelect: (finding: ClauseFinding) => void
}

export default function DocumentHighlighter({
  text,
  findings,
  selectedFindingId,
  onSelect,
}: DocumentHighlighterProps) {
  useEffect(() => {
    if (!selectedFindingId) return
    document.getElementById(`clause-${selectedFindingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [selectedFindingId])

  const segments: Array<{ text: string; finding?: ClauseFinding }> = []
  const sorted = [...findings].sort((a, b) => a.start - b.start)
  let cursor = 0

  for (const finding of sorted) {
    const start = Math.max(cursor, Math.min(text.length, finding.start))
    const end = Math.max(start, Math.min(text.length, finding.end))
    if (start > cursor) segments.push({ text: text.slice(cursor, start) })
    if (end > start) segments.push({ text: text.slice(start, end), finding })
    cursor = end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) })

  const selected = findings.find((finding) => finding.id === selectedFindingId)

  return (
    <section className="reader-card glass-panel" aria-labelledby="reader-title">
      <div className="reader-heading">
        <div className="reader-heading-icon"><FileText size={16} /></div>
        <div>
          <div className="eyebrow">SOURCE VIEW</div>
          <h3 id="reader-title">Document reader</h3>
        </div>
        <span className="reader-count">{text.length.toLocaleString()} chars</span>
      </div>

      {selected ? (
        <div className={`reader-explanation severity-${selected.severity}`} role="status">
          <span className="explanation-category">{CATEGORY_LABELS[selected.category]}</span>
          <p>{selected.explanation}</p>
        </div>
      ) : (
        <div className="reader-hint"><MousePointer2 size={13} /> Select any highlighted sentence for its plain-English meaning.</div>
      )}

      <div className="document-scroll" tabIndex={0} aria-label="Policy text with highlighted clauses">
        <p className="document-copy">
          {segments.map((segment, index) => segment.finding ? (
            <mark
              key={segment.finding.id}
              id={`clause-${segment.finding.id}`}
              className={`document-mark severity-${segment.finding.severity} ${selectedFindingId === segment.finding.id ? 'is-selected' : ''}`}
              role="button"
              tabIndex={0}
              title={`${CATEGORY_LABELS[segment.finding.category]}: ${segment.finding.explanation}`}
              onClick={() => onSelect(segment.finding!)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelect(segment.finding!)
                }
              }}
            >
              {segment.text}
            </mark>
          ) : (
            <span key={`plain-${index}`}>{segment.text}</span>
          ))}
        </p>
      </div>

      <div className="reader-legend">
        <span><i className="legend-dot legend-high" /> Higher risk</span>
        <span><i className="legend-dot legend-medium" /> Needs a look</span>
        <span><i className="legend-dot legend-friendly" /> Protective</span>
      </div>
    </section>
  )
}
