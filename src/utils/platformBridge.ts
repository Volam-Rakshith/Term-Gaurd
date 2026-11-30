export interface PickedPolicyFile {
  name: string
  bytes: Uint8Array
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown
  }
}

export function isNativeApp(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function pickPolicyFile(): Promise<PickedPolicyFile | null> {
  if (isNativeApp()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const { readFile } = await import('@tauri-apps/plugin-fs')
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'Policy documents', extensions: ['pdf', 'txt', 'md', 'markdown'] }],
    })

    if (!selected || Array.isArray(selected)) return null

    const bytes = await readFile(selected)
    const name = selected.split(/[\\/]/).pop() || 'policy.txt'
    return { name, bytes }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown'
    input.style.position = 'fixed'
    input.style.left = '-10000px'
    let settled = false
    const finish = (file: PickedPolicyFile | null) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(file)
    }
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) {
        finish(null)
        return
      }
      try {
        finish({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
      } catch {
        finish(null)
      }
    }
    input.oncancel = () => finish(null)
    document.body.appendChild(input)
    input.click()
  })
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (isNativeApp()) {
    try {
      const { writeText } = await import('@tauri-apps/plugin-clipboard-manager')
      await writeText(text)
      return
    } catch {
      // Fall back to the Web Clipboard API if the native plugin is unavailable.
    }
  }

  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  field.select()
  const copied = document.execCommand('copy')
  field.remove()
  if (!copied) throw new Error('Clipboard access is unavailable in this browser.')
}

export async function readTextFromClipboard(): Promise<string> {
  if (isNativeApp()) {
    try {
      const { readText } = await import('@tauri-apps/plugin-clipboard-manager')
      return (await readText()) ?? ''
    } catch {
      // Use the browser API in webviews where native clipboard access is unavailable.
    }
  }

  if (navigator.clipboard?.readText) return navigator.clipboard.readText()
  throw new Error('Clipboard access is unavailable in this browser.')
}

export async function exportTextFile(text: string, filename: string): Promise<void> {
  if (isNativeApp()) {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const { writeTextFile } = await import('@tauri-apps/plugin-fs')
      const path = await save({
        defaultPath: filename,
        filters: [{ name: 'Text file', extensions: ['txt'] }],
      })
      if (path) {
        await writeTextFile(path, text)
        return
      }
    } catch {
      // Fall through to a browser download when the native save dialog is unavailable.
    }
  }

  downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename)
}

export async function shareOrDownloadImage(blob: Blob, filename: string, shareText: string): Promise<void> {
  const file = new File([blob], filename, { type: 'image/png' })
  const shareNavigator = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean
  }

  if (navigator.share && (!shareNavigator.canShare || shareNavigator.canShare({ files: [file], text: shareText }))) {
    try {
      await navigator.share({ files: [file], text: shareText, title: 'TermGuard policy snapshot' })
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }

  if (isNativeApp()) {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const { writeFile } = await import('@tauri-apps/plugin-fs')
      const path = await save({
        defaultPath: filename,
        filters: [{ name: 'PNG image', extensions: ['png'] }],
      })
      if (path) {
        await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
        return
      }
    } catch {
      // A web download remains the last-resort path in restricted native webviews.
    }
  }

  downloadBlob(blob, filename)
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
