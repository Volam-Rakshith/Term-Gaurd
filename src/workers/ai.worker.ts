import type { AnalysisResult, ClauseFinding, RiskCategory, Severity } from '../types'

const EMBEDDING_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
const ONNX_WEB_VERSION = '1.22.0-dev.20250409-89f8206ba4'
const MAX_CLAUSES = 400
const EMBEDDING_BATCH_SIZE = 16

type AnalysisRequest = { type: 'analyze'; id: string; text: string; baseUrl: string }
type TranslationRequest = { type: 'translate'; id: string; lines: string[]; targetLanguage: string }
type WorkerRequest = AnalysisRequest | TranslationRequest

interface Clause {
  text: string
  start: number
  end: number
}

interface ClauseClassification {
  category: RiskCategory | null
  score: number
  probabilities: Record<RiskCategory, number>
}

interface ClassifierBundle {
  session: any
  Tensor: any
  labels: string[]
}

const CATEGORY_ORDER: RiskCategory[] = [
  'data_selling',
  'billing',
  'arbitration',
  'termination',
  'data_collection',
  'protections',
]

const CATEGORY_EXPLANATIONS: Record<RiskCategory, { title: string; explanation: string; summary: string }> = {
  data_selling: {
    title: 'Your data may be traded',
    explanation: 'This wording appears to let the company share, sell, or use personal information with outside companies. Check who receives it and whether you can opt out.',
    summary: 'Your personal information may be shared or sold to advertisers, partners, or data brokers.',
  },
  billing: {
    title: 'Billing could be hard to unwind',
    explanation: 'This clause points to automatic charges, limited refunds, or a cancellation deadline. Check the renewal date, notice window, and how cancellation works.',
    summary: 'A plan can renew automatically, while refunds or cancellation may be limited by a deadline.',
  },
  arbitration: {
    title: 'You may lose court options',
    explanation: 'The clause appears to route disputes to private arbitration or waive group claims. That can limit how you challenge a problem.',
    summary: 'Disputes may have to go through private arbitration, with group claims or jury trials waived.',
  },
  termination: {
    title: 'Account access can be cut off',
    explanation: 'This language appears to give the company broad power to suspend or close accounts. Look for a reason, notice, appeal process, and refund rules.',
    summary: 'The company may suspend or close an account with limited notice or explanation.',
  },
  data_collection: {
    title: 'The service collects personal data',
    explanation: 'This wording describes collecting, keeping, or using personal information. Check the purpose, retention period, and available controls.',
    summary: 'The service collects or keeps personal information; check why it is needed and how long it stays.',
  },
  protections: {
    title: 'A useful user protection',
    explanation: 'This clause describes a meaningful control, such as data deletion, opt-out, encryption, or a clear right to leave.',
    summary: 'The policy offers a user control such as deletion, opt-out, encryption, or no sale of data.',
  },
}

const PROTOTYPE_TEXTS: Record<RiskCategory, string[]> = {
  data_selling: [
    'The company may sell or rent your personal information to advertisers and data brokers.',
    'Your browsing history and location are shared with third parties for targeted advertising.',
    'We disclose customer data to commercial partners who may use it for their own purposes.',
  ],
  billing: [
    'The paid subscription renews automatically and the company does not offer refunds.',
    'You must cancel before a short deadline or you will be charged for another billing period.',
    'Fees are non-refundable even if you stop using the service or cancel part way through.',
  ],
  arbitration: [
    'All disputes must be resolved through binding individual arbitration instead of court.',
    'You waive your right to a jury trial and to participate in a class action lawsuit.',
    'Claims may only be brought by one user at a time in private arbitration.',
  ],
  termination: [
    'The company can suspend or terminate your account at any time without notice or reason.',
    'We may remove your access and delete your account at our sole discretion.',
    'The service may close accounts without warning and without refunding unused fees.',
  ],
  data_collection: [
    'The service collects personal data, precise location, contacts, and usage information.',
    'We retain information about your activity and use it to profile your interests.',
    'Personal information is processed and stored for analytics, advertising, and product improvement.',
  ],
  protections: [
    'You can permanently delete your personal information and opt out of data sharing.',
    'We do not sell your data, and private content is protected with end-to-end encryption.',
    'You may cancel at any time, export your information, and receive notice before changes.',
  ],
}

const NEUTRAL_PROTOTYPE_TEXTS = [
  'These terms and conditions govern your use of this website.',
  'You must be at least eighteen years old to use this website.',
  'All intellectual property rights in this website are reserved.',
  'Do not copy or redistribute material published on this website.',
  'This website is provided as is without warranties or representations.',
  'Please contact us if you have questions about these terms.',
  'You are responsible for keeping your account password confidential.',
  'Access to certain website pages may be restricted.',
  'The user agrees to follow applicable laws while using the website.',
  'These terms apply to the use of the website and its published content.',
  'You may not sell, rent, or sublicense material from this website.',
  'Automated scraping or collection of website pages is prohibited.',
  'Website use must not cause damage or impair availability.',
]

const BOILERPLATE_PATTERNS = [
  /^do not copy[-\s]?paste this terms? of service legal page/i,
  /terms?(?:\s*(?:and|&(?:amp;)?)\s*conditions)?\s+generator/i,
  /privacy.?policy.?online/i,
  /(?:if you require|if you have).{0,80}(?:questions|more information).{0,60}(?:contact|feel free)/i,
  /\b(?:copyright|intellectual property rights|screenscrapers?|iframes?)\b/i,
  /\b(?:republish|redistribute|reproduce|sub-?license)\b.{0,80}\b(?:material|content|pages?|website)\b/i,
  /\bdata extraction\b|\bdata harvesting\b|\bautomated data collection activities on\b/i,
  /\bwebsite is provided ["“]?as is["”]?\b/i,
]

const HEADING_PATTERN = /^(?:our )?(?:terms?(?: of service| (?:and|&(?:amp;)?) conditions)?|privacy policy|introduction|license to use website|acceptable use|restricted access|user content|no warranties|governing law|changes to these terms)$/i

const LEXICAL_PATTERNS: Record<RiskCategory, RegExp[]> = {
  data_selling: [
    /\b(sell|sells|selling|sold|rent|rents|rented|data broker|advertising partner|ad partner)\b.{0,75}\b(personal|user|customer|location|browsing|usage|information|data)\b/i,
    /\b(personal|user|customer|location|browsing|usage|information|data)\b.{0,75}\b(sell|sells|selling|sold|rent|rents|share|disclose|advertis|broker)\b/i,
    /\b(sell|rent|vender|vendemos|verkaufen|vendre|बेच|అమ్మ|விற்க).{0,55}(data|datos|données|Daten|जानकारी|డేటా|தரவு)/iu,
    /\b(data brokers?|third[- ]party advertisers?|ad networks?)\b/i,
  ],
  billing: [
    /\b(auto(?:matically)?[ -]?renew|renews? automatically|automatic renewal|subscription.{0,50}renew|renovación automática|renouvellement automatique|automatische verlängerung|स्वचालित नवीनीकरण)\b/iu,
    /\b(non[ -]?refundable|no refunds?|refunds?.{0,40}(?:not|never) (?:available|issued|provided)|sin reembolso|sans remboursement|keine erstattung|कोई रिफंड नहीं)\b/iu,
    /\b(cancel|cancellation).{0,45}\b(deadline|days before|notice|renewal|trial)|\b(trial|plan).{0,45}\b(charge|charged|payment|subscription)\b/i,
  ],
  arbitration: [
    /\b(binding|individual|mandatory)?\s*arbitration\b|arbitraje|arbitrage|schiedsverfahren|मध्यस्थता|మధ్యవర్తిత్వం|நடுவர்/i,
    /\b(waive|waiver).{0,50}\b(class action|jury trial|court)|\b(class action|jury trial).{0,50}\b(waive|waiver|not participate)/i,
    /\b(no|not) (?:right to|may not).{0,30}\b(class action|jury trial|court)\b/i,
  ],
  termination: [
    /\b(we|the company|the service|the provider).{0,55}\b(suspend|suspension|terminate|termination|close|disable|revoke).{0,45}\b(account|access|service|membership|profile)\b/i,
    /\b(account|access|service|membership|profile).{0,55}\b(we|the company|the service|the provider).{0,30}\b(suspend|terminate|close|disable|revoke)\b/i,
    /\b(?:we|the company|the service|the provider) may.{0,40}\b(terminate|suspend|close|disable|revoke)\b.{0,40}\b(account|access|service)\b/i,
  ],
  data_collection: [
    /\b(collect|collects|gather|track|tracking|retain|store|process).{0,65}\b(personal|location|contact|biometric|usage|device|browsing|information|data)\b/i,
    /\b(personal|location|contact|biometric|usage|device|browsing|information|data).{0,65}\b(collect|track|retain|store|process)\b/i,
    /\b(recopilamos|recoge|données personnelles|personenbezogene daten|व्यक्तिगत जानकारी|వ్యక్తిగత డేటా|தனிப்பட்ட தரவு)\b/iu,
  ],
  protections: [
    /\b(do not|don't|never|will not|won't) sell.{0,45}\b(data|information)\b|\bno sale of (?:your )?(?:personal )?(?:data|information)\b/i,
    /\b(do not|don't|never|will not|won't) (?:sell|share|collect|track|store|retain).{0,45}\b(personal|user|customer|location|information|data)\b/i,
    /\b(opt out|opt-out|delete|erase|export).{0,55}\b(data|information|account|personal)\b|\b(data|information|account).{0,55}\b(delete|erase|export)\b/i,
    /\b(end-to-end encryption|encrypted at rest|cancel at any time|at any time you can cancel)\b/i,
    /\b(you can|you may).{0,40}\b(delete|opt out|export|withdraw consent|cancel at any time)\b/i,
  ],
}

const LABEL_ALIASES: Record<string, RiskCategory> = {
  data_selling: 'data_selling',
  data_sale: 'data_selling',
  billing: 'billing',
  no_refund_billing: 'billing',
  arbitration: 'arbitration',
  forced_arbitration: 'arbitration',
  termination: 'termination',
  account_termination: 'termination',
  data_collection: 'data_collection',
  protections: 'protections',
  user_friendly: 'protections',
}

const EMPTY_PROBABILITIES = (): Record<RiskCategory, number> => ({
  data_selling: 0,
  billing: 0,
  arbitration: 0,
  termination: 0,
  data_collection: 0,
  protections: 0,
})

let featurePipeline: any = null
let featurePipelinePromise: Promise<any> | null = null
let translationPipeline: any = null
let translationPipelinePromise: Promise<any> | null = null
let prototypeVectors: Partial<Record<RiskCategory, number[]>> | null = null
let neutralPrototypes: number[][] = []
let activeEngine: AnalysisResult['engine'] = 'Lexical fallback'
let activeDevice: 'webgpu' | 'wasm' | null = null
let classifierBundle: ClassifierBundle | null = null
let classifierPromise: Promise<ClassifierBundle | null> | null = null

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  if (request.type === 'analyze') void analyzePolicy(request)
  if (request.type === 'translate') void translateSummary(request)
}

async function analyzePolicy(request: AnalysisRequest): Promise<void> {
  const { id, text, baseUrl } = request
  const clauses = splitIntoClauses(text)
  const truncated = clauses.length > MAX_CLAUSES
  const selectedClauses = clauses.slice(0, MAX_CLAUSES)
  const scanClauses = selectedClauses
    .map((clause, index) => ({ clause, index }))
    .filter(({ clause }) => !isBoilerplateClause(clause.text))
  const findings: ClauseFinding[] = []
  let embedding: number[] = []
  let latencyTotal = 0
  let inferredClauses = 0
  const probabilityTotals = EMPTY_PROBABILITIES()
  let probabilityCount = 0

  sendProgress(id, 'analyzing', 0, scanClauses.length, 'Running the instant local phrase scan')
  const quickResult = buildQuickResult(selectedClauses, truncated)
  if (!scanClauses.length) {
    sendProgress(id, 'complete', 0, 0, 'Boilerplate screened · no clauses needed model analysis')
    self.postMessage({ type: 'result', id, result: quickResult, provisional: false })
    return
  }

  self.postMessage({ type: 'result', id, result: quickResult, provisional: true })
  sendProgress(id, 'loading', 0, 0, 'Quick scan ready · preparing the multilingual model for a deeper pass')

  try {
    const ready = await loadEmbeddingPipeline(id)
    if (ready) {
      try {
        await loadPrototypes(id)
      } catch {
        const recovered = activeDevice === 'webgpu' && await switchToWasmFallback(id)
        if (!recovered) {
          featurePipeline = null
          activeDevice = null
          activeEngine = 'Lexical fallback'
          prototypeVectors = null
          neutralPrototypes = []
        }
      }
      if (featurePipeline) classifierBundle = classifierBundle ?? await loadCustomClassifier(baseUrl)
    }
  } catch {
    featurePipeline = null
    activeDevice = null
    activeEngine = 'Lexical fallback'
  }

  if (truncated) {
    sendProgress(id, 'analyzing', 0, scanClauses.length, `Scanning substantive clauses from the first ${MAX_CLAUSES} clauses`)
  } else if (activeEngine === 'Lexical fallback') {
    sendProgress(id, 'analyzing', 0, scanClauses.length, 'Using the built-in multilingual phrase fallback')
  } else {
    sendProgress(id, 'analyzing', 0, scanClauses.length, `Scanning substantive clauses with ${activeEngine}`)
  }

  for (let batchStart = 0; batchStart < scanClauses.length; batchStart += EMBEDDING_BATCH_SIZE) {
    const batch = scanClauses.slice(batchStart, batchStart + EMBEDDING_BATCH_SIZE)
    let vectors: number[][] = []

    if (featurePipeline) {
      let inference: { vectors: number[][]; elapsed: number } | null = null
      try {
        inference = await timeEmbedBatch(batch.map(({ clause }) => clause.text))
      } catch {
        if (activeDevice === 'webgpu' && await switchToWasmFallback(id)) {
          try {
            inference = await timeEmbedBatch(batch.map(({ clause }) => clause.text))
          } catch {
            useLexicalFallback()
          }
        } else {
          useLexicalFallback()
        }
      }

      if (inference) {
        vectors = inference.vectors
        latencyTotal += inference.elapsed
        inferredClauses += vectors.length
        embedding = vectors.at(-1) ?? embedding
      }
    }

    for (let offset = 0; offset < batch.length; offset += 1) {
      const { clause, index } = batch[offset]
      const classification = await classifyClause(clause.text, vectors[offset] ?? [])
      CATEGORY_ORDER.forEach((category) => { probabilityTotals[category] += classification.probabilities[category] })
      probabilityCount += 1
      const finding = createFinding(clause, index, classification)
      if (finding) findings.push(finding)

      sendProgress(
        id,
        'analyzing',
        batchStart + offset + 1,
        scanClauses.length,
        `Clause ${batchStart + offset + 1} of ${scanClauses.length}${classification.category ? ` · ${CATEGORY_EXPLANATIONS[classification.category].title}` : ' · no strong signal'}`,
      )
    }
  }

  const riskFindings = findings.filter((finding) => finding.category !== 'protections')
  findings.sort((left, right) => right.score - left.score || left.start - right.start)
  const riskScore = scorePolicy(riskFindings)
  const probabilities = normalizeProbabilities(probabilityTotals, probabilityCount)
  const result: AnalysisResult = {
    findings,
    riskScore,
    summary: buildSummary(findings, riskScore),
    engine: activeEngine,
    model: featurePipeline
      ? classifierBundle ? `${EMBEDDING_MODEL} + custom ONNX head` : EMBEDDING_MODEL
      : 'Multilingual phrase prototypes',
    quantization: featurePipeline ? 'q8' : 'n/a · no model weights required',
    latencyMsPerClause: inferredClauses ? round(latencyTotal / inferredClauses, 1) : 0,
    embedding,
    probabilities,
    analyzedClauses: selectedClauses.length,
    truncated,
  }

  sendProgress(id, 'complete', scanClauses.length, scanClauses.length, 'Scan complete · your policy stayed on this device')
  self.postMessage({ type: 'result', id, result, provisional: false })
}

function buildQuickResult(clauses: Clause[], truncated: boolean): AnalysisResult {
  const findings: ClauseFinding[] = []
  const probabilityTotals = EMPTY_PROBABILITIES()
  let probabilityCount = 0

  clauses.forEach((clause, index) => {
    const signals = scoreLexicalSignals(clause.text)
    if (isBoilerplateClause(clause.text, signals)) return
    const probabilities = softmax(CATEGORY_ORDER.map((category) => signals[category] * 8))
    probabilityCount += 1
    const classificationProbabilities = EMPTY_PROBABILITIES()
    CATEGORY_ORDER.forEach((category, categoryIndex) => {
      classificationProbabilities[category] = probabilities[categoryIndex] ?? 0
      probabilityTotals[category] += classificationProbabilities[category]
    })
    const best = CATEGORY_ORDER
      .map((category) => ({ category, score: signals[category] }))
      .sort((left, right) => right.score - left.score)[0]
    const finding = createFinding(clause, index, {
      category: best.score > 0.22 ? best.category : null,
      score: best.score,
      probabilities: classificationProbabilities,
    })
    if (finding) findings.push(finding)
  })

  findings.sort((left, right) => right.score - left.score || left.start - right.start)
  const riskScore = scorePolicy(findings.filter((finding) => finding.category !== 'protections'))
  return {
    findings,
    riskScore,
    summary: buildSummary(findings, riskScore),
    engine: 'Lexical fallback',
    model: 'Instant local phrase scan',
    quantization: 'n/a · quick pass',
    latencyMsPerClause: 0,
    embedding: [],
    probabilities: normalizeProbabilities(probabilityTotals, probabilityCount),
    analyzedClauses: clauses.length,
    truncated,
  }
}

function createFinding(clause: Clause, index: number, classification: ClauseClassification): ClauseFinding | null {
  if (!classification.category || classification.score < (classification.category === 'protections' ? 0.39 : 0.34)) return null
  const details = CATEGORY_EXPLANATIONS[classification.category]
  return {
    id: `f-${index}-${clause.start}`,
    text: clause.text,
    start: clause.start,
    end: clause.end,
    category: classification.category,
    score: round(classification.score, 3),
    severity: getSeverity(classification.category, classification.score),
    title: details.title,
    explanation: details.explanation,
  }
}

async function timeEmbedBatch(texts: string[]): Promise<{ vectors: number[][]; elapsed: number }> {
  const startedAt = performance.now()
  const vectors = await embedTexts(texts)
  return { vectors, elapsed: performance.now() - startedAt }
}

function useLexicalFallback() {
  featurePipeline = null
  activeDevice = null
  prototypeVectors = null
  neutralPrototypes = []
  activeEngine = 'Lexical fallback'
}

async function loadEmbeddingPipeline(id: string): Promise<boolean> {
  if (featurePipeline) return true
  if (featurePipelinePromise) {
    featurePipeline = await featurePipelinePromise
    return Boolean(featurePipeline)
  }

  featurePipelinePromise = (async () => {
    sendProgress(id, 'loading', 0, 0, 'Checking for WebGPU, then preparing a WASM fallback')
    try {
      const transformers: any = await import('@huggingface/transformers')
      transformers.env.allowRemoteModels = true
      transformers.env.allowLocalModels = true
      transformers.env.useBrowserCache = true

      const nav = self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown | null> } }
      let gpuAvailable = false
      try {
        gpuAvailable = Boolean(await nav.gpu?.requestAdapter())
      } catch {
        gpuAvailable = false
      }

      const devices = gpuAvailable ? ['webgpu', 'wasm'] : ['wasm']
      for (const device of devices) {
        try {
          sendProgress(id, 'loading', 0, 0, `Loading multilingual MiniLM on ${device === 'webgpu' ? 'WebGPU' : 'WASM'} · first run may download model weights`)
          const created = await transformers.pipeline('feature-extraction', EMBEDDING_MODEL, {
            dtype: 'q8',
            device,
            progress_callback: (progress: { status?: string; progress?: number; file?: string }) => {
              if (progress.status === 'progress') {
                const percent = typeof progress.progress === 'number' ? Math.round(progress.progress) : 0
                sendProgress(id, 'loading', percent, 100, `Caching model weights · ${progress.file?.split('/').pop() ?? 'model'} ${percent}%`)
              }
            },
          })
          activeDevice = device as 'webgpu' | 'wasm'
          activeEngine = device === 'webgpu' ? 'WebGPU' : 'WASM'
          return created
        } catch {
          if (device === 'webgpu') sendProgress(id, 'loading', 0, 0, 'WebGPU did not initialize; retrying with WASM')
        }
      }
      activeDevice = null
      activeEngine = 'Lexical fallback'
      return null
    } catch {
      activeDevice = null
      activeEngine = 'Lexical fallback'
      return null
    }
  })()

  featurePipeline = await featurePipelinePromise
  featurePipelinePromise = null
  if (!featurePipeline) {
    activeDevice = null
    activeEngine = 'Lexical fallback'
  }
  return Boolean(featurePipeline)
}

async function switchToWasmFallback(id: string): Promise<boolean> {
  try {
    const transformers: any = await import('@huggingface/transformers')
    sendProgress(id, 'loading', 0, 0, 'WebGPU inference failed; switching to the WASM runtime')
    featurePipeline = await transformers.pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8', device: 'wasm' })
    featurePipelinePromise = null
    activeDevice = 'wasm'
    activeEngine = 'WASM'
    prototypeVectors = null
    await loadPrototypes(id)
    return true
  } catch {
    featurePipeline = null
    featurePipelinePromise = null
    activeDevice = null
    prototypeVectors = null
    neutralPrototypes = []
    activeEngine = 'Lexical fallback'
    return false
  }
}

async function loadPrototypes(id: string): Promise<void> {
  if (!featurePipeline || prototypeVectors) return
  const entries = CATEGORY_ORDER.flatMap((category) => PROTOTYPE_TEXTS[category].map((text) => ({ category, text })))
  sendProgress(id, 'loading', 0, entries.length, 'Building multilingual semantic reference vectors')
  const vectors = await embedTexts([...entries.map((entry) => entry.text), ...NEUTRAL_PROTOTYPE_TEXTS])
  if (!vectors.length || vectors[0].length !== 384) throw new Error('Unexpected embedding dimensions')

  const grouped: Partial<Record<RiskCategory, number[][]>> = {}
  entries.forEach((entry, index) => {
    ;(grouped[entry.category] ??= []).push(vectors[index])
  })

  prototypeVectors = {}
  for (const category of CATEGORY_ORDER) {
    const vectors = grouped[category] ?? []
    if (vectors.length) prototypeVectors[category] = normalizeVector(meanVectors(vectors))
  }
  neutralPrototypes = vectors.slice(entries.length).map(normalizeVector)
}

async function loadCustomClassifier(baseUrl: string): Promise<ClassifierBundle | null> {
  if (classifierBundle) return classifierBundle
  if (classifierPromise) return classifierPromise

  classifierPromise = (async () => {
    try {
      const labelsUrl = new URL('models/labels.json', baseUrl)
      const labelsResponse = await fetch(labelsUrl)
      if (!labelsResponse.ok) return null
      const labelsData = await labelsResponse.json() as { labels?: unknown }
      const labels = Array.isArray(labelsData.labels) ? labelsData.labels.map(String) : []
      if (!labels.length) return null

      const modelUrl = new URL('models/termguard_classifier.onnx', baseUrl)
      const modelResponse = await fetch(modelUrl, { method: 'HEAD' })
      if (!modelResponse.ok) return null

      const ort: any = await import('onnxruntime-web')
      ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ONNX_WEB_VERSION}/dist/`
      const session = await ort.InferenceSession.create(modelUrl.href, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      })
      return { session, Tensor: ort.Tensor, labels }
    } catch {
      return null
    } finally {
      classifierPromise = null
    }
  })()

  classifierBundle = await classifierPromise
  return classifierBundle
}

async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!featurePipeline) return []
  const output = await featurePipeline(texts, { pooling: 'mean', normalize: true })
  const data = Array.from(output.data as ArrayLike<number>)
  const dimension = Number(output.dims?.at(-1) ?? 384)
  if (dimension !== 384 || data.length < texts.length * dimension) throw new Error('Unexpected embedding dimensions')
  return texts.map((_, index) => data.slice(index * dimension, (index + 1) * dimension))
}

async function classifyClause(text: string, vector: number[]): Promise<ClauseClassification> {
  const lexical = scoreLexicalSignals(text)
  const lexicalBest = highestScore(lexical)

  if (classifierBundle && vector.length) {
    try {
      const inputName = classifierBundle.session.inputNames[0]
      const outputName = classifierBundle.session.outputNames[0]
      const inputTensor = new classifierBundle.Tensor('float32', Float32Array.from(vector), [1, vector.length])
      const output = await classifierBundle.session.run({ [inputName]: inputTensor })
      const logits = Array.from(output[outputName].data as ArrayLike<number>)
      const scores = softmax(logits)
      const probabilities = EMPTY_PROBABILITIES()
      classifierBundle.labels.forEach((label, index) => {
        const category = LABEL_ALIASES[label.toLowerCase().replace(/[^a-z0-9_]/g, '_')]
        if (category) probabilities[category] = Math.max(probabilities[category], scores[index] ?? 0)
      })
      const ranked = CATEGORY_ORDER.map((category) => ({ category, score: probabilities[category] })).sort((left, right) => right.score - left.score)
      if (lexicalBest.score >= 0.43) {
        return { category: lexicalBest.category, score: Math.max(lexicalBest.score, probabilities[lexicalBest.category] * 0.65), probabilities }
      }
      if (ranked[0].score >= 0.62 && ranked[0].score - ranked[1].score >= 0.16) {
        return { category: ranked[0].category, score: ranked[0].score, probabilities }
      }
    } catch {
      // The semantic prototype classifier remains available if an optional custom head is invalid.
    }
  }

  const semantic = vector.length && prototypeVectors ? scoreSemanticSignals(vector) : EMPTY_PROBABILITIES()
  const evidence = EMPTY_PROBABILITIES()
  for (const category of CATEGORY_ORDER) {
    evidence[category] = Math.max(lexical[category], semantic[category])
  }
  const probabilities = softmax(CATEGORY_ORDER.map((category) => evidence[category] * 8)) as number[]
  const normalizedProbabilities = EMPTY_PROBABILITIES()
  CATEGORY_ORDER.forEach((category, index) => { normalizedProbabilities[category] = probabilities[index] ?? 0 })

  const semanticRanked = CATEGORY_ORDER.map((category) => ({ category, score: semantic[category] })).sort((left, right) => right.score - left.score)
  if (lexicalBest.score >= 0.43) {
    return {
      category: lexicalBest.category,
      score: Math.max(lexicalBest.score, semantic[lexicalBest.category] * 0.65),
      probabilities: normalizedProbabilities,
    }
  }

  const semanticHasMargin = semanticRanked[0].score - semanticRanked[1].score >= 0.12
  if (semanticRanked[0].score >= 0.52 && semanticHasMargin) {
    return { category: semanticRanked[0].category, score: semanticRanked[0].score, probabilities: normalizedProbabilities }
  }

  return { category: null, score: 0, probabilities: normalizedProbabilities }
}

function scoreLexicalSignals(text: string): Record<RiskCategory, number> {
  const scores = EMPTY_PROBABILITIES()
  for (const category of CATEGORY_ORDER) {
    const hits = LEXICAL_PATTERNS[category].reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0)
    scores[category] = Math.min(0.96, hits === 0 ? 0 : 0.43 + (hits - 1) * 0.2)
  }

  const positiveAfterContrast = /\b(?:but|however|although|except|instead)\b.{0,90}\b(?:sell|rent|share|disclose|collect|track|retain|store|process)\b/i.test(text)
  const negatedSale = /\b(?:do not|don't|never|cannot|can't|will not|won't)\s+(?:sell|rent|share|disclose)\b/i.test(text)
  const negatedCollection = /\b(?:do not|don't|never|cannot|can't|will not|won't)\s+(?:collect|track|retain|store|process)\b/i.test(text)
  if (!positiveAfterContrast && negatedSale) scores.data_selling = 0
  if (!positiveAfterContrast && negatedCollection) scores.data_collection = 0
  return scores
}

function isBoilerplateClause(text: string, signals = scoreLexicalSignals(text)): boolean {
  if (Object.values(signals).some((score) => score >= 0.43)) return false
  const normalized = text.replace(/\s+/g, ' ').trim()
  const wordCount = normalized.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
  if (wordCount <= 3 || HEADING_PATTERN.test(normalized)) return true
  if (/^(?:www\.)?[\w.-]+\.(?:com|org|net|io|co)$/i.test(normalized)) return true
  return BOILERPLATE_PATTERNS.some((pattern) => pattern.test(normalized))
}

function scoreSemanticSignals(vector: number[]): Record<RiskCategory, number> {
  const scores = EMPTY_PROBABILITIES()
  if (!prototypeVectors) return scores
  const neutralSimilarity = neutralPrototypes.length
    ? Math.max(...neutralPrototypes.map((prototype) => cosineSimilarity(vector, prototype)))
    : 0.42
  for (const category of CATEGORY_ORDER) {
    const prototype = prototypeVectors[category]
    if (!prototype) continue
    const similarity = cosineSimilarity(vector, prototype)
    const margin = similarity - neutralSimilarity
    scores[category] = clamp((margin - 0.045) / 0.19, 0, category === 'protections' ? 0.64 : 0.72)
  }
  return scores
}

async function translateSummary(request: TranslationRequest): Promise<void> {
  const { id, lines, targetLanguage } = request
  const target = LANGUAGE_CODES[targetLanguage]
  if (!target || targetLanguage === 'en') {
    self.postMessage({ type: 'translation', id, lines, targetLanguage, warning: null })
    return
  }

  try {
    const translatorApi = (self as typeof self & {
      Translator?: { create: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<{ translate: (text: string) => Promise<string> }> }
    }).Translator
    if (translatorApi?.create) {
      const translator = await translatorApi.create({ sourceLanguage: 'en', targetLanguage })
      const translated = await Promise.all(lines.map((line) => translator.translate(line)))
      self.postMessage({ type: 'translation', id, lines: translated, targetLanguage, warning: null })
      return
    }
  } catch {
    // Continue to the on-device multilingual translation model when the browser API is unavailable.
  }

  try {
    self.postMessage({ type: 'progress', id, phase: 'loading', current: 0, total: 0, message: 'Loading the optional on-device translation fallback' })
    if (!translationPipeline) {
      if (!translationPipelinePromise) {
        translationPipelinePromise = (async () => {
          const transformers: any = await import('@huggingface/transformers')
          return transformers.pipeline('translation', 'Xenova/nllb-200-distilled-600M', { dtype: 'q8', device: 'wasm' })
        })()
      }
      translationPipeline = await translationPipelinePromise
      translationPipelinePromise = null
    }
    const translatedLines: string[] = []
    for (const line of lines) {
      const output = await translationPipeline(line, { src_lang: 'eng_Latn', tgt_lang: NLLB_CODES[targetLanguage] })
      translatedLines.push(String(output?.[0]?.translation_text ?? line))
    }
    self.postMessage({ type: 'translation', id, lines: translatedLines, targetLanguage, warning: null })
  } catch {
    translationPipelinePromise = null
    self.postMessage({
      type: 'translation',
      id,
      lines,
      targetLanguage,
      warning: 'Translation is unavailable in this browser right now. The English summary is still shown.',
    })
  }
}

function splitIntoClauses(text: string): Clause[] {
  const clauses: Clause[] = []
  const expression = /[^.!?。！？\n;；]+[.!?。！？;；]?/gu
  let match: RegExpExecArray | null

  while ((match = expression.exec(text)) !== null) {
    const raw = match[0]
    const leading = raw.search(/\S/u)
    if (leading < 0) continue
    const clauseText = raw.trim()
    if (clauseText.length < 12) continue
    const start = match.index + leading
    clauses.push({ text: clauseText, start, end: start + clauseText.length })
  }
  return clauses
}

function scorePolicy(findings: ClauseFinding[]): number {
  if (!findings.length) return 4
  const weighted = findings.reduce((sum, finding) => {
    const weight = finding.category === 'data_selling' ? 1.15 : finding.category === 'billing' || finding.category === 'arbitration' ? 1.05 : 0.88
    return sum + finding.score * weight
  }, 0)
  const totalWeight = findings.reduce((sum, finding) => sum + (finding.category === 'data_selling' ? 1.15 : finding.category === 'billing' || finding.category === 'arbitration' ? 1.05 : 0.88), 0)
  const strongest = Math.max(...findings.map((finding) => finding.score))
  const average = weighted / (totalWeight || 1)
  const categoryBreadth = new Set(findings.map((finding) => finding.category)).size / 5
  const frequency = Math.min(1, findings.length / 6)
  return Math.round(clamp((strongest * 0.52 + average * 0.28 + categoryBreadth * 0.12 + frequency * 0.08) * 100, 0, 100))
}

function buildSummary(findings: ClauseFinding[], riskScore: number): string[] {
  const candidates = findings.map((finding) => ({
    finding,
    text: CATEGORY_EXPLANATIONS[finding.category].summary,
    relevance: finding.score * (finding.severity === 'high' ? 1.25 : finding.severity === 'friendly' ? 0.9 : 1),
  }))
  const chosen: typeof candidates = []

  while (chosen.length < 3 && candidates.length) {
    let bestIndex = 0
    let bestValue = -Infinity
    candidates.forEach((candidate, index) => {
      if (chosen.some((selected) => selected.finding.category === candidate.finding.category)) return
      const redundancy = chosen.reduce((maximum, selected) => Math.max(maximum, tokenOverlap(candidate.finding.text, selected.finding.text)), 0)
      const value = 0.72 * candidate.relevance - 0.28 * redundancy
      if (value > bestValue) {
        bestValue = value
        bestIndex = index
      }
    })
    const selected = candidates.splice(bestIndex, 1)[0]
    if (!selected) break
    chosen.push(selected)
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      if (candidates[index].finding.category === selected.finding.category) candidates.splice(index, 1)
    }
  }

  const bulletPoints = chosen.map((candidate) => candidate.text)
  if (!bulletPoints.length) {
    bulletPoints.push('The scan did not surface strong data-sale, hard-to-cancel billing, or forced-arbitration wording.')
    bulletPoints.push('A scan can miss details hidden in definitions, linked documents, or exceptions.')
  }
  if (riskScore < 20 && findings.some((finding) => finding.category === 'protections')) {
    bulletPoints.push('Some clauses describe helpful controls, such as deletion, opt-out, or encryption.')
  }
  bulletPoints.push(`This first-pass scan surfaced ${findings.length} notable clause${findings.length === 1 ? '' : 's'}; it is a signal, not a legal opinion.`)
  bulletPoints.push('Before accepting, check the policy’s effective date, data-retention rules, and how terms can change.')
  return bulletPoints.slice(0, 5)
}

function normalizeProbabilities(totals: Record<RiskCategory, number>, count: number): Record<RiskCategory, number> {
  const probabilities = EMPTY_PROBABILITIES()
  if (!count) {
    CATEGORY_ORDER.forEach((category) => { probabilities[category] = 1 / CATEGORY_ORDER.length })
    return probabilities
  }

  CATEGORY_ORDER.forEach((category) => { probabilities[category] = totals[category] / count })
  const sum = Object.values(probabilities).reduce((total, value) => total + value, 0) || 1
  CATEGORY_ORDER.forEach((category) => { probabilities[category] /= sum })
  return probabilities
}

function sendProgress(id: string, phase: string, current: number, total: number, message: string) {
  self.postMessage({ type: 'progress', id, phase, current, total, message })
}

function getSeverity(category: RiskCategory, score: number): Severity {
  if (category === 'protections') return 'friendly'
  if (score >= 0.7) return 'high'
  if (score >= 0.48) return 'medium'
  return 'low'
}

function highestScore(probabilities: Record<RiskCategory, number>) {
  return CATEGORY_ORDER
    .map((category) => ({ category, score: probabilities[category] }))
    .sort((a, b) => b.score - a.score)[0]
}

function meanVectors(vectors: number[][]): number[] {
  const output = new Array(vectors[0]?.length ?? 0).fill(0)
  vectors.forEach((vector) => vector.forEach((value, index) => { output[index] += value / vectors.length }))
  return output
}

function normalizeVector(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1
  return vector.map((value) => value / magnitude)
}

function cosineSimilarity(left: number[], right: number[]): number {
  const length = Math.min(left.length, right.length)
  let dot = 0
  let leftMagnitude = 0
  let rightMagnitude = 0
  for (let index = 0; index < length; index += 1) {
    dot += left[index] * right[index]
    leftMagnitude += left[index] * left[index]
    rightMagnitude += right[index] * right[index]
  }
  return dot / (Math.sqrt(leftMagnitude * rightMagnitude) || 1)
}

function softmax(values: number[]): number[] {
  if (!values.length) return []
  const maximum = Math.max(...values)
  const exponents = values.map((value) => Math.exp(value - maximum))
  const total = exponents.reduce((sum, value) => sum + value, 0) || 1
  return exponents.map((value) => value / total)
}

function tokenOverlap(left: string, right: string): number {
  const leftTokens = new Set(left.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
  const rightTokens = new Set(right.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
  return intersection / (leftTokens.size + rightTokens.size - intersection || 1)
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}

function round(value: number, places: number): number {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

const LANGUAGE_CODES: Record<string, string> = {
  hi: 'hi',
  te: 'te',
  ta: 'ta',
  es: 'es',
  de: 'de',
  fr: 'fr',
}

const NLLB_CODES: Record<string, string> = {
  hi: 'hin_Deva',
  te: 'tel_Telu',
  ta: 'tam_Taml',
  es: 'spa_Latn',
  de: 'deu_Latn',
  fr: 'fra_Latn',
}
