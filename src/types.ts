export type RiskCategory =
  | 'data_selling'
  | 'billing'
  | 'arbitration'
  | 'termination'
  | 'data_collection'
  | 'protections'

export type Severity = 'high' | 'medium' | 'low' | 'friendly'

export interface ClauseFinding {
  id: string
  text: string
  start: number
  end: number
  category: RiskCategory
  score: number
  severity: Severity
  title: string
  explanation: string
}

export interface AnalysisResult {
  findings: ClauseFinding[]
  riskScore: number
  summary: string[]
  engine: 'WebGPU' | 'WASM' | 'Lexical fallback'
  model: string
  quantization: string
  latencyMsPerClause: number
  embedding: number[]
  probabilities: Record<RiskCategory, number>
  analyzedClauses: number
  truncated: boolean
}

export type AnalysisPhase = 'starting' | 'loading' | 'analyzing' | 'complete'

export interface AnalysisProgress {
  phase: AnalysisPhase
  current: number
  total: number
  message: string
}

export interface PolicySample {
  id: string
  title: string
  subtitle: string
  badge: string
  text: string
  tone: 'danger' | 'caution' | 'safe'
}

export const CATEGORY_LABELS: Record<RiskCategory, string> = {
  data_selling: 'Data selling',
  billing: 'Billing & refunds',
  arbitration: 'Forced arbitration',
  termination: 'Account termination',
  data_collection: 'Data collection',
  protections: 'User-friendly',
}

export const CATEGORY_FILTERS: Array<{ id: 'all' | RiskCategory; label: string }> = [
  { id: 'all', label: 'All clauses' },
  { id: 'data_selling', label: 'Data selling' },
  { id: 'billing', label: 'No-refund / billing' },
  { id: 'arbitration', label: 'Forced arbitration' },
  { id: 'termination', label: 'Account termination' },
  { id: 'protections', label: 'User-friendly' },
]
