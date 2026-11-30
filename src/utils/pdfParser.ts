import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface ParsedPolicy {
  name: string
  text: string
}

export async function parsePolicyFile(file: File): Promise<ParsedPolicy> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return parsePolicyBytes(bytes, file.name)
}

export async function parsePolicyBytes(bytes: Uint8Array, name: string): Promise<ParsedPolicy> {
  const extension = name.split('.').pop()?.toLowerCase()
  let text: string

  if (extension === 'pdf' || looksLikePdf(bytes)) {
    text = await extractPdfText(bytes)
  } else if (extension === 'txt' || extension === 'md' || extension === 'markdown') {
    text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  } else {
    throw new Error('Choose a PDF, TXT, or Markdown file.')
  }

  const normalized = text
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\t ]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  if (!normalized) {
    throw new Error('No selectable text was found. Scanned PDFs need OCR before they can be analyzed.')
  }

  return { name, text: normalized }
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const document = await getDocument({ data: bytes }).promise
  const pages: string[] = []

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const line = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean)
      .join(' ')
    pages.push(line)
  }

  return pages.join('\n\n')
}

function looksLikePdf(bytes: Uint8Array): boolean {
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
}
