import { indexedDbStorage } from './attachmentStorage'

/**
 * Custom artwork uploads — INTERIM "local draft" implementation.
 *
 * - Binaries go to IndexedDB through the existing `indexedDbStorage` adapter
 *   (never localStorage, never database rows).
 * - Only small metadata (id, theme, name, size) is kept in localStorage.
 * - Drafts exist in THIS browser only. They are not cross-device.
 *
 * Future secure path (NOT implemented — needs a signed-in Supabase user):
 *   upload to a private Storage bucket under `<auth.uid()>/artwork/<id>` via
 *   `remoteFileStorage`-style adapter, and store the path + role settings in
 *   an RLS-protected table keyed by `auth.uid()`. See getCloudSyncStatus().
 */

export const ACCEPTED_TYPES: Record<string, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
}
export const ACCEPT_ATTR = Object.keys(ACCEPTED_TYPES).join(',')
export const MAX_BYTES = 8 * 1024 * 1024
export const MIN_SIDE = 160

export interface CustomImageMeta {
  id: string
  themeId: string
  name: string
  type: string
  size: number
  createdAt: number
}

const META_KEY = 'sos-artwork-custom-v1'
const blobKey = (id: string) => `artwork/${id}`

export const fmtBytes = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

function readMeta(): CustomImageMeta[] {
  try {
    const raw = localStorage.getItem(META_KEY)
    return raw ? (JSON.parse(raw) as CustomImageMeta[]) : []
  } catch {
    return []
  }
}
function writeMeta(list: CustomImageMeta[]) {
  localStorage.setItem(META_KEY, JSON.stringify(list))
}

/** Detects the real image type from magic bytes (the MIME type alone can be wrong). */
function sniffType(b: Uint8Array): string | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif'
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp'
  return null
}

export interface ValidatedImage {
  blob: Blob
  name: string
  width: number
  height: number
}

/** Reads (with real progress), type-checks, size-checks and decodes a picked file. Throws user-readable errors. */
export async function readAndValidate(file: File, onProgress: (pct: number) => void): Promise<ValidatedImage> {
  if (file.size === 0) throw new Error('That file is empty.')
  if (file.size > MAX_BYTES) throw new Error(`File is ${fmtBytes(file.size)}. The limit is ${fmtBytes(MAX_BYTES)}.`)

  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.readAsArrayBuffer(file)
  })
  onProgress(100)

  const type = sniffType(new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength)))
  if (!type) {
    throw new Error(`Unsupported or corrupted image. Use ${Object.values(ACCEPTED_TYPES).join(', ')}.`)
  }
  const blob = new Blob([buffer], { type })

  const url = URL.createObjectURL(blob)
  try {
    const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
      img.onerror = () => reject(new Error('That image could not be decoded.'))
      img.src = url
    })
    if (Math.min(dims.w, dims.h) < MIN_SIDE) {
      throw new Error(`Image is ${dims.w}×${dims.h}px. Each side must be at least ${MIN_SIDE}px.`)
    }
    return { blob, name: file.name, width: dims.w, height: dims.h }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function saveDraftImage(themeId: string, v: ValidatedImage): Promise<CustomImageMeta> {
  const id = `custom-${crypto.randomUUID()}`
  await indexedDbStorage.save(blobKey(id), v.blob)
  const meta: CustomImageMeta = { id, themeId, name: v.name, type: v.blob.type, size: v.blob.size, createdAt: Date.now() }
  writeMeta([...readMeta(), meta])
  return meta
}

export async function deleteDraftImage(id: string): Promise<void> {
  await indexedDbStorage.delete(blobKey(id))
  writeMeta(readMeta().filter((m) => m.id !== id))
}

/** Loads every saved draft; entries whose binary is missing are dropped from the metadata. */
export async function loadDraftImages(): Promise<{ meta: CustomImageMeta; blob: Blob }[]> {
  const metas = readMeta()
  const out: { meta: CustomImageMeta; blob: Blob }[] = []
  for (const meta of metas) {
    const blob = await indexedDbStorage.get(blobKey(meta.id))
    if (blob) out.push({ meta, blob })
  }
  if (out.length !== metas.length) writeMeta(out.map((o) => o.meta))
  return out
}

export interface CloudSyncStatus {
  signedIn: boolean
  /** Always false in this build: no remote write path exists yet. */
  cloudUploadEnabled: false
  message: string
}

/** Read-only probe. Never uploads and never creates a session. */
export async function getCloudSyncStatus(): Promise<CloudSyncStatus> {
  try {
    const { supabase } = await import('./supabase')
    const { data } = await supabase.auth.getSession()
    if (data.session) {
      return { signedIn: true, cloudUploadEnabled: false, message: 'A Supabase session exists, but secure cloud upload is not enabled in this build yet.' }
    }
  } catch {
    /* fall through to the signed-out message */
  }
  return {
    signedIn: false,
    cloudUploadEnabled: false,
    message: 'Cloud sync unavailable: there is no signed-in Supabase session, so Storage writes would be rejected.',
  }
}
