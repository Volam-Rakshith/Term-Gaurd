import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, MouseEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardPaste,
  FileText,
  FileUp,
  Fingerprint,
  Globe2,
  LoaderCircle,
  LockKeyhole,
  Moon,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react'
import DocumentHighlighter from './components/DocumentHighlighter'
import InSmallCard from './components/InSmallCard'
import MLXRayDrawer from './components/MLXRayDrawer'
import RiskGauge from './components/RiskGauge'
import { POLICY_SAMPLES } from './data/policies'
import {
  CATEGORY_FILTERS,
  CATEGORY_LABELS,
  type AnalysisPhase,
  type AnalysisProgress,
  type AnalysisResult,
  type ClauseFinding,
  type PolicySample,
  type RiskCategory,
} from './types'
import { exportTextFile, pickPolicyFile, readTextFromClipboard } from './utils/platformBridge'

type Theme = 'dark' | 'light' | 'neon'
type FilterId = 'all' | RiskCategory

type WorkerReply =
  | { type: 'progress'; id: string; phase: AnalysisPhase; current: number; total: number; message: string }
  | { type: 'result'; id: string; result: AnalysisResult; provisional: boolean }
  | { type: 'translation'; id: string; lines: string[]; targetLanguage: string; warning: string | null }

const MAX_POLICY_CHARACTERS = 200_000

const INITIAL_PROGRESS: AnalysisProgress = {
  phase: 'starting',
  current: 0,
  total: 0,
  message: 'Ready when you are',
}

export default function App() {
  const [content, setContent] = useState('')
  const [fileName, setFileName] = useState('')
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = window.localStorage.getItem('termguard-theme')
      return saved === 'light' || saved === 'neon' ? saved : 'dark'
    } catch {
      return 'dark'
    }
  })
  const [targetLanguage, setTargetLanguage] = useState('en')
  const [translationLines, setTranslationLines] = useState<string[] | null>(null)
  const [translationWarning, setTranslationWarning] = useState<string | null>(null)
  const [translationLoading, setTranslationLoading] = useState(false)
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [isProvisional, setIsProvisional] = useState(false)
  const [progress, setProgress] = useState<AnalysisProgress>(INITIAL_PROGRESS)
  const [isScanning, setIsScanning] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isLoadingFile, setIsLoadingFile] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showXray, setShowXray] = useState(false)
  const [activeFilter, setActiveFilter] = useState<FilterId>('all')
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const activeJobIdRef = useRef('')
  const translationJobIdRef = useRef('')
  const sequenceRef = useRef(0)
  const resultsRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem('termguard-theme', theme)
    } catch {
      // Theme choice remains active for this session when storage is blocked.
    }
  }, [theme])

  useEffect(() => {
    const worker = new Worker(new URL('./workers/ai.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker

    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const message = event.data
      if (message.type === 'progress') {
        if (message.id === activeJobIdRef.current) {
          setProgress({ phase: message.phase, current: message.current, total: message.total, message: message.message })
        } else if (message.id === translationJobIdRef.current && message.phase === 'loading') {
          setTranslationLoading(true)
        }
        return
      }

      if (message.type === 'result' && message.id === activeJobIdRef.current) {
        setResult(message.result)
        setIsProvisional(message.provisional)
        setIsScanning(message.provisional)
        setSelectedFindingId(message.result.findings[0]?.id ?? null)
        setActiveFilter('all')
        if (!message.provisional && message.result.riskScore < 20) {
          void import('canvas-confetti').then(({ default: confetti }) => {
            confetti({
              particleCount: 46,
              spread: 62,
              startVelocity: 24,
              origin: { y: 0.72 },
              colors: ['#80efc4', '#d5ffec', '#b8dcff'],
              disableForReducedMotion: true,
            })
          })
        }
        return
      }

      if (message.type === 'translation' && message.id === translationJobIdRef.current) {
        setTranslationLines(message.lines)
        setTranslationWarning(message.warning)
        setTranslationLoading(false)
      }
    }

    worker.onerror = () => {
      setError('The local analysis worker stopped unexpectedly. Try the scan again.')
      setIsScanning(false)
      setIsProvisional(false)
      setTranslationLoading(false)
    }

    return () => {
      worker.terminate()
      workerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!result || isProvisional || targetLanguage === 'en') {
      setTranslationLines(null)
      setTranslationWarning(null)
      setTranslationLoading(false)
      return
    }

    const worker = workerRef.current
    if (!worker) return
    const id = `translate-${Date.now()}-${++sequenceRef.current}`
    translationJobIdRef.current = id
    setTranslationLines(null)
    setTranslationWarning(null)
    setTranslationLoading(true)
    worker.postMessage({ type: 'translate', id, lines: result.summary, targetLanguage })
  }, [isProvisional, result, targetLanguage])

  useEffect(() => {
    if (result) resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [result])

  function startScan(sourceText = content, sourceName = fileName) {
    const trimmed = sourceText.trim()
    if (isScanning) return
    if (!trimmed) {
      setError('Paste a policy or choose a sample to start your scan.')
      return
    }
    if (sourceText.length > MAX_POLICY_CHARACTERS) {
      setError(`This scan supports up to ${MAX_POLICY_CHARACTERS.toLocaleString()} characters at a time. Trim the document and try again.`)
      return
    }
    const worker = workerRef.current
    if (!worker) {
      setError('The analysis worker is still starting. Try again in a moment.')
      return
    }

    const id = `scan-${Date.now()}-${++sequenceRef.current}`
    activeJobIdRef.current = id
    setContent(sourceText)
    if (sourceName) setFileName(sourceName)
    setResult(null)
    setIsProvisional(false)
    setError('')
    setNotice('')
    setSelectedFindingId(null)
    setIsScanning(true)
    setProgress({ phase: 'starting', current: 0, total: 0, message: 'Starting a private, on-device scan' })
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href).href
    worker.postMessage({ type: 'analyze', id, text: sourceText, baseUrl })
  }

  async function loadSample(sample: PolicySample) {
    if (isScanning || isLoadingFile) return
    setContent(sample.text)
    setFileName(`${sample.title}.txt`)
    setError('')
    startScan(sample.text, `${sample.title}.txt`)
  }

  async function openFilePicker() {
    setError('')
    setIsLoadingFile(true)
    try {
      const picked = await pickPolicyFile()
      if (!picked) return
      const { parsePolicyBytes } = await import('./utils/pdfParser')
      const parsed = await parsePolicyBytes(picked.bytes, picked.name)
      setContent(parsed.text)
      setFileName(parsed.name)
      setResult(null)
      setSelectedFindingId(null)
      setNotice(`${parsed.name} is ready to scan`)
      window.setTimeout(() => setNotice(''), 2800)
    } catch (cause) {
      setError(errorMessage(cause, 'Could not read that file.'))
    } finally {
      setIsLoadingFile(false)
    }
  }

  async function handleDroppedFile(file?: File) {
    if (!file) return
    setError('')
    setIsLoadingFile(true)
    try {
      const { parsePolicyFile } = await import('./utils/pdfParser')
      const parsed = await parsePolicyFile(file)
      setContent(parsed.text)
      setFileName(parsed.name)
      setResult(null)
      setSelectedFindingId(null)
      setNotice(`${parsed.name} is ready to scan`)
      window.setTimeout(() => setNotice(''), 2800)
    } catch (cause) {
      setError(errorMessage(cause, 'Could not read that file.'))
    } finally {
      setIsLoadingFile(false)
      setIsDragging(false)
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (isScanning || isLoadingFile) {
      setIsDragging(false)
      return
    }
    void handleDroppedFile(event.dataTransfer.files[0])
  }

  async function pasteFromClipboard() {
    setError('')
    try {
      const text = await readTextFromClipboard()
      if (!text.trim()) {
        setError('Your clipboard is empty. Copy a policy first, or paste directly into the text area.')
        return
      }
      setContent((current) => current ? `${current}\n\n${text}` : text)
      setFileName('')
      setResult(null)
      setNotice('Clipboard text added')
      window.setTimeout(() => setNotice(''), 2400)
    } catch {
      setError('Clipboard permission was blocked. Tap the text area and paste normally instead.')
    }
  }

  async function exportReport() {
    if (!result) return
    const report = [
      'TERMGUARD · POLICY SNAPSHOT',
      `Risk score: ${result.riskScore}/100 (${result.engine})`,
      '',
      'WHAT IT ACTUALLY DOES (IN SMALL)',
      ...result.summary.map((item) => `- ${item}`),
      '',
      'FLAGGED CLAUSES',
      ...(result.findings.length
        ? result.findings.map((finding) => `- [${CATEGORY_LABELS[finding.category]} · ${Math.round(finding.score * 100)}%] ${finding.text}\n  ${finding.explanation}`)
        : ['No notable clauses were flagged.']),
      '',
      'This automated scan is informational and is not legal advice.',
    ].join('\n')

    try {
      await exportTextFile(report, 'termguard-policy-report.txt')
      setNotice('Report exported')
      window.setTimeout(() => setNotice(''), 2600)
    } catch {
      setError('The report could not be exported from this environment.')
    }
  }

  function handleTextChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setContent(event.currentTarget.value)
    setFileName('')
    setResult(null)
    setSelectedFindingId(null)
    setError('')
  }

  function spotlight(event: MouseEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--spot-x', `${event.clientX - bounds.left}px`)
    event.currentTarget.style.setProperty('--spot-y', `${event.clientY - bounds.top}px`)
  }

  function trackAmbient(event: MouseEvent<HTMLDivElement>) {
    event.currentTarget.style.setProperty('--cursor-x', `${event.clientX}px`)
    event.currentTarget.style.setProperty('--cursor-y', `${event.clientY}px`)
  }

  const clauseEstimate = content.trim()
    ? content.split(/(?<=[.!?。！？])\s+|[\n;；]+/u).filter((part) => part.trim().length >= 12).length
    : 0
  const progressPercent = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 8
  const filteredFindings = result?.findings.filter((finding) => activeFilter === 'all' || finding.category === activeFilter) ?? []
  const displaySummary = translationLines ?? result?.summary ?? []
  const isTranslated = targetLanguage !== 'en' && translationLines !== null && translationWarning === null

  return (
    <div className="app-shell" onMouseMove={trackAmbient}>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <div className="grid-wash" />

      <header className="topbar">
        <a className="brand" href="#top" aria-label="TermGuard home">
          <span className="brand-mark"><ShieldCheck size={19} strokeWidth={2.2} /></span>
          <span className="brand-word">termguard</span>
          <span className="brand-divider" />
          <span className="brand-caption">POLICY INTELLIGENCE</span>
        </a>
        <div className="topbar-right">
          <div className="privacy-badge"><span /> PRIVATE BY DESIGN</div>
          <label className="theme-picker">
            {theme === 'light' ? <Sun size={14} /> : theme === 'neon' ? <Sparkles size={14} /> : <Moon size={14} />}
            <select value={theme} onChange={(event) => setTheme(event.currentTarget.value as Theme)} aria-label="Choose appearance">
              <option value="dark">Dark studio</option>
              <option value="light">Soft light</option>
              <option value="neon">Midnight neon</option>
            </select>
            <ChevronDown size={12} />
          </label>
          <button className="xray-trigger" type="button" onClick={() => setShowXray(true)}>
            <ScanLine size={15} /><span>ML X-Ray</span>
          </button>
        </div>
      </header>

      <main id="top" className="page-wrap">
        <section className="hero-section">
          <motion.div
            className="hero-copy"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <div className="hero-kicker"><span className="kicker-dot" /> YOUR TERMS, DECODED ON DEVICE <span className="kicker-line" /></div>
            <h1><motion.span className="hero-title-line" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1, duration: 0.55 }}>Read the fine print.</motion.span><br /><motion.span className="hero-title-line hero-title-accent" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.22, duration: 0.65 }}>Keep the upper hand.</motion.span></h1>
            <p className="hero-description">
              Paste a policy. Get the parts that matter in plain English.
              <br className="desktop-break" /> No account, no upload, no legalese degree required.
            </p>
            <div className="hero-proof-row">
              <span><LockKeyhole size={13} /> Policy stays on this device</span>
              <span><Globe2 size={14} /> 50+ languages</span>
              <span><Fingerprint size={14} /> No tracking</span>
            </div>
          </motion.div>

          <motion.div
            className="hero-orbit-card"
            initial={{ opacity: 0, scale: 0.94, x: 12 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            whileHover={{ rotateX: -3, rotateY: 4, scale: 1.025 }}
            style={{ transformPerspective: 900 }}
            onMouseMove={spotlight}
            transition={{ duration: 0.7, delay: 0.14 }}
          >
            <div className="orbit-ring ring-back" />
            <div className="orbit-ring ring-front" />
            <motion.div className="orbit-trace" animate={{ rotate: 360 }} transition={{ duration: 18, repeat: Infinity, ease: 'linear' }}><span className="orbit-beam" /></motion.div>
            <motion.div className="orbit-core" animate={{ scale: [0.96, 1.045, 0.96], boxShadow: ['0 0 28px rgba(67, 219, 165, 0.11)', '0 0 50px rgba(67, 219, 165, 0.22)', '0 0 28px rgba(67, 219, 165, 0.11)'] }} transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}>
              <ShieldCheck size={31} strokeWidth={1.6} />
            </motion.div>
            <motion.span className="orbit-node node-one" animate={{ y: [0, -5, 0] }} transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}><LockKeyhole size={14} /></motion.span>
            <motion.span className="orbit-node node-two" animate={{ y: [0, 5, 0] }} transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut' }}><ScanLine size={14} /></motion.span>
            <div className="orbit-caption"><span>LOCAL INFERENCE</span><strong>Nothing leaves your device</strong></div>
            <div className="orbit-spark spark-a" /><div className="orbit-spark spark-b" />
          </motion.div>
        </section>

        <section className="sample-section" aria-labelledby="sample-heading">
          <div className="section-overline"><span id="sample-heading">ONE-TAP POLICY DECK</span><span>See how it works, no upload needed</span></div>
          <div className="sample-grid">
            {POLICY_SAMPLES.map((sample, index) => (
              <motion.button
                key={sample.id}
                className={`sample-card sample-${sample.tone}`}
                type="button"
                disabled={isScanning || isLoadingFile}
                onClick={() => void loadSample(sample)}
                onMouseMove={spotlight}
                whileHover={{ y: -4, scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12 + index * 0.07, duration: 0.42 }}
              >
                <span className="sample-icon">{sample.tone === 'danger' ? <ShieldAlert size={17} /> : sample.tone === 'safe' ? <ShieldCheck size={17} /> : <Sparkles size={17} />}</span>
                <span className="sample-copy"><strong>{sample.title}</strong><small>{sample.subtitle}</small></span>
                <span className={`sample-badge ${sample.tone}`}>{sample.badge}</span>
                <ArrowUpRight className="sample-arrow" size={15} />
              </motion.button>
            ))}
          </div>
        </section>

        <section className={`input-dock glass-panel spotlight-card ${isDragging ? 'is-dragging' : ''}`} onMouseMove={spotlight} onDragEnter={(event) => { event.preventDefault(); if (!isScanning && !isLoadingFile) setIsDragging(true) }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setIsDragging(false) }} onDrop={onDrop} aria-labelledby="input-title">
          <div className="dock-heading">
            <div className="dock-title-group">
              <span className="dock-step">01</span>
              <div><div className="eyebrow">START WITH A POLICY</div><h2 id="input-title">Bring the fine print.</h2></div>
            </div>
            <div className="dock-heading-actions">
              {fileName && <span className="file-chip"><FileText size={13} />{fileName}<button type="button" disabled={isScanning || isLoadingFile} onClick={() => { setFileName(''); setContent(''); setResult(null) }} aria-label="Remove loaded file"><X size={12} /></button></span>}
              <span className="on-device-chip"><span /> ON-DEVICE ANALYSIS</span>
            </div>
          </div>

          <div className="input-toolbar">
            <div className="input-mode-label"><span className="mode-dot" /> PASTE TEXT OR DROP A FILE</div>
              <button className="text-button" type="button" onClick={() => void openFilePicker()} disabled={isLoadingFile || isScanning}>
              {isLoadingFile ? <LoaderCircle className="spin" size={15} /> : <FileUp size={15} />}
              {isLoadingFile ? 'Reading file…' : 'Choose PDF / TXT / MD'}
            </button>
          </div>

          <div className="textarea-wrap">
            <textarea
              value={content}
              onChange={handleTextChange}
              disabled={isScanning || isLoadingFile}
              placeholder="Paste the Terms of Service or Privacy Policy here…\n\nYour text is analyzed locally and never uploaded. Try a sample above if you just want to see the experience."
              aria-label="Paste terms of service or privacy policy"
              spellCheck={false}
            />
            <AnimatePresence>
              {isDragging && (
                <motion.div className="drop-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <div className="drop-icon"><FileUp size={22} /></div><strong>Drop it like a contract</strong><span>PDF, TXT, or Markdown · parsed on this device</span>
                </motion.div>
              )}
            </AnimatePresence>
            {isLoadingFile && <div className="reading-overlay"><LoaderCircle className="spin" size={16} /> Reading policy locally…</div>}
          </div>

          <div className="dock-bottom-row">
            <div className="input-stats">
              <span>{content.length.toLocaleString()} <i>characters</i></span><b />
              <span>~{clauseEstimate} <i>clauses</i></span>
              <span className="input-local-note"><LockKeyhole size={12} /> never uploaded</span>
            </div>
            <div className="dock-actions">
              <button className="button button-quiet" type="button" onClick={() => void pasteFromClipboard()} disabled={isScanning || isLoadingFile}>
                <ClipboardPaste size={15} /> <span>Paste from clipboard</span>
              </button>
              <button className="button button-primary" type="button" onClick={() => startScan()} disabled={isScanning || isLoadingFile || !content.trim()}>
                {isScanning ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={15} />}
                {isScanning ? 'Scanning…' : 'Analyze policy'}
                {!isScanning && <ArrowRight size={15} />}
              </button>
            </div>
          </div>
          <div className="dock-model-note"><span className="model-dot" /> First scan may download the multilingual model from Hugging Face. Your policy text stays local.</div>
        </section>

        <AnimatePresence>
          {error && (
            <motion.div className="error-banner" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}>
              <ShieldAlert size={16} /><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="Dismiss message"><X size={15} /></button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {notice && (
            <motion.div className="toast-notice" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}><Check size={14} />{notice}</motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {isScanning && (
            <motion.section className="scan-console glass-panel" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} aria-live="polite" aria-busy="true">
              <div className="scan-console-left">
                <div className="scan-reactor" aria-hidden="true">
                  <motion.span className="reactor-ring reactor-ring-one" animate={{ rotate: 360 }} transition={{ duration: 7, repeat: Infinity, ease: 'linear' }} />
                  <motion.span className="reactor-ring reactor-ring-two" animate={{ rotate: -360 }} transition={{ duration: 11, repeat: Infinity, ease: 'linear' }} />
                  <motion.span className="reactor-orbit-dot" animate={{ rotate: 360 }} transition={{ duration: 5, repeat: Infinity, ease: 'linear' }} />
                  <motion.div className="reactor-core" animate={{ scale: [0.92, 1.06, 0.92] }} transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut' }}><ScanLine size={17} /></motion.div>
                </div>
                <div><div className="eyebrow">NEURAL CLAUSE SCAN</div><h3>{progress.phase === 'loading' ? 'Warming up the model' : 'Reading between the lines'}</h3><p>{progress.message}</p></div>
              </div>
              <div className="scan-console-right">
                <div className="scan-progress-meta"><span>{progress.current} / {progress.total || '…'} clauses</span><span>{progressPercent}%</span></div>
                <div className="scan-progress-track"><motion.i animate={{ width: `${progressPercent}%` }} transition={{ duration: 0.35 }} /></div>
                <div className="scan-telemetry">
                  <div className="scan-stages"><span className="scan-stage done"><Check size={10} /> QUICK PASS</span><span className="scan-stage current"><i /> SEMANTIC MAP</span><span className="scan-stage next">PLAIN ENGLISH</span></div>
                  <div className="scan-waveform" aria-hidden="true">
                    {Array.from({ length: 28 }, (_, index) => (
                      <motion.i key={index} animate={{ scaleY: [0.18, 0.32 + ((index * 13) % 53) / 100, 0.22] }} transition={{ duration: 0.72 + (index % 5) * 0.14, repeat: Infinity, repeatType: 'mirror', delay: index * 0.018, ease: 'easeInOut' }} />
                    ))}
                  </div>
                </div>
                <div className="scan-ticker"><motion.span animate={{ x: ['-10%', '115%'] }} transition={{ duration: 2.1, repeat: Infinity, ease: 'linear' }} />PRIVATE WORKER THREAD · NO NETWORK REQUESTS WITH YOUR TEXT</div>
              </div>
              <div className="laser-sweep" />
            </motion.section>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {result && (
            <motion.section ref={resultsRef} className="results-section" initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} aria-labelledby="result-title">
              <div className="results-header">
                <div><div className="hero-kicker result-kicker"><span className="kicker-dot" /> {isProvisional ? 'QUICK PASS · ML REFINEMENT RUNNING' : 'SCAN COMPLETE'} <span className="kicker-line" /></div><h2 id="result-title">Your policy, <span>decoded.</span></h2><p>{isProvisional ? `${result.analyzedClauses} clauses quick-checked · score may update when multilingual analysis finishes` : `${result.analyzedClauses} clauses reviewed · ${result.engine} · text stayed on your device`}</p></div>
                <div className="result-header-actions">
                  <label className="language-picker"><Globe2 size={14} /><select value={targetLanguage} onChange={(event) => setTargetLanguage(event.currentTarget.value)} aria-label="Translate summary"><option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option><option value="ta">தமிழ்</option><option value="es">Español</option><option value="de">Deutsch</option><option value="fr">Français</option></select><ChevronDown size={12} /></label>
                  <button className="button button-quiet export-button" type="button" onClick={() => void exportReport()}><ArrowDownToLine size={15} /> Export report</button>
                  <button className="icon-action diagnostics-button" type="button" onClick={() => setShowXray(true)} title="Open ML X-Ray" aria-label="Open ML X-Ray diagnostics"><ScanLine size={16} /></button>
                </div>
              </div>

              {result.truncated && <div className="result-caveat"><ShieldAlert size={14} /> The scan reviewed the first {result.analyzedClauses} clauses to keep the local run responsive.</div>}
              {translationLoading && <div className="translation-status"><LoaderCircle className="spin" size={14} /> Translating the summary on this device…</div>}
              {translationWarning && <div className="translation-status warning"><Globe2 size={14} /> {translationWarning}</div>}

              <div className="result-overview">
                <motion.div className="risk-panel glass-panel spotlight-card" onMouseMove={spotlight} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 }}>
                  <div className="risk-panel-top"><div><div className="eyebrow">YOUR POLICY SCORE</div><strong className="risk-panel-title">{isProvisional ? 'Preliminary signal; score may change.' : 'A useful signal, not a verdict.'}</strong></div><span className={`risk-state ${result.riskScore >= 56 ? 'state-high' : result.riskScore >= 26 ? 'state-mid' : 'state-low'}`}>{result.riskScore >= 56 ? 'REVIEW CLOSELY' : result.riskScore >= 26 ? 'A FEW WATCH-OUTS' : 'LOW SIGNAL'}</span></div>
                  <div className="risk-gauge-row"><RiskGauge score={result.riskScore} /><div className="risk-context"><div className="risk-context-number">{result.findings.filter((finding) => finding.category !== 'protections').length}<span>risk flags</span></div><div className="risk-context-divider" /><div className="risk-context-number">{result.findings.filter((finding) => finding.category === 'protections').length}<span>protections found</span></div></div></div>
                  <div className="risk-panel-foot"><span><span className="risk-foot-dot" /> Severity-weighted clause score</span><span>Not legal advice</span></div>
                </motion.div>

                {translationLoading ? (
                  <div className="summary-loading glass-panel"><LoaderCircle className="spin" size={18} /><span>Preparing your plain-language summary…</span></div>
                ) : (
                  <InSmallCard summary={displaySummary} riskScore={result.riskScore} findings={result.findings} isTranslated={isTranslated} />
                )}
              </div>

              <div className="analysis-split">
                <section className="flags-panel glass-panel" aria-labelledby="flags-title">
                  <div className="flags-heading">
                    <div><div className="eyebrow">CLAUSE-BY-CLAUSE</div><h3 id="flags-title">Red flags <span>&</span> good signs <em>{result.findings.length}</em></h3></div>
                    <span className="flags-sort"><Sparkles size={12} /> Severity-ranked</span>
                  </div>
                  <div className="filter-row" role="tablist" aria-label="Filter policy clauses">
                    {CATEGORY_FILTERS.map((filter) => (
                      <button key={filter.id} role="tab" aria-selected={activeFilter === filter.id} className={activeFilter === filter.id ? 'filter-pill active' : 'filter-pill'} type="button" onClick={() => setActiveFilter(filter.id)}>{filter.label}</button>
                    ))}
                  </div>
                  <div className="finding-list">
                    {filteredFindings.length ? filteredFindings.map((finding, index) => (
                      <FindingCard key={finding.id} finding={finding} index={index} selected={finding.id === selectedFindingId} onClick={() => setSelectedFindingId(finding.id)} />
                    )) : (
                      <div className="empty-findings"><div className="empty-check"><Check size={17} /></div><strong>{result.findings.length ? 'No clauses in this filter' : 'Nothing loud surfaced.'}</strong><p>{result.findings.length ? 'Pick another category or show all clauses.' : 'No strong red flags were detected in the reviewed text. Read the complete policy before you agree.'}</p>{activeFilter !== 'all' && <button type="button" onClick={() => setActiveFilter('all')}>Show all clauses <ArrowRight size={13} /></button>}</div>
                    )}
                  </div>
                  <div className="finding-footer"><span><span className="footer-spark" /> Click a clause to sync it to the document</span><span>{result.findings.length} total</span></div>
                </section>

                <DocumentHighlighter text={content} findings={result.findings} selectedFindingId={selectedFindingId} onSelect={(finding) => setSelectedFindingId(finding.id)} />
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {!result && !isScanning && (
          <section className="how-strip">
            <div className="how-item"><span className="how-number">01</span><div><strong>Drop or paste</strong><small>PDF, TXT, Markdown, or raw text.</small></div></div>
            <span className="how-connector"><i /></span>
            <div className="how-item"><span className="how-number">02</span><div><strong>Scan privately</strong><small>A local worker finds clauses that matter.</small></div></div>
            <span className="how-connector"><i /></span>
            <div className="how-item"><span className="how-number">03</span><div><strong>Know before you agree</strong><small>Plain-English signals, linked to the source.</small></div></div>
          </section>
        )}

        <footer className="app-footer">
          <div className="footer-brand"><span className="footer-logo"><ShieldCheck size={14} /></span><span>Built for people who actually read the fine print.</span></div>
          <div className="footer-links"><span><span className="footer-status" /> ALL PROCESSING LOCAL</span><span>TermGuard <i>v1.0</i></span><span className="footer-divider" /><span>Not legal advice</span></div>
        </footer>
      </main>

      <MLXRayDrawer open={showXray} onClose={() => setShowXray(false)} result={result} />
    </div>
  )
}

function FindingCard({ finding, index, selected, onClick }: { finding: ClauseFinding; index: number; selected: boolean; onClick: () => void }) {
  return (
    <motion.button
      className={`finding-card severity-${finding.severity} ${selected ? 'is-selected' : ''}`}
      type="button"
      onClick={onClick}
      layout
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.045, 0.2) }}
    >
      <span className="finding-index">{String(index + 1).padStart(2, '0')}</span>
      <span className="finding-main"><span className="finding-title-row"><strong>{finding.title}</strong><span className={`finding-severity-pill severity-${finding.severity}`}>{finding.severity === 'friendly' ? 'GOOD SIGN' : finding.severity.toUpperCase()}</span></span><span className="finding-quote">“{finding.text}”</span><span className="finding-translation">{finding.explanation}</span><span className="finding-category">{CATEGORY_LABELS[finding.category]}</span></span>
      <span className="finding-score">{Math.round(finding.score * 100)}<i>%</i></span>
      <ArrowUpRight className="finding-open" size={14} />
    </motion.button>
  )
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}
