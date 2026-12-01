import { indexedDbStorage } from './attachmentStorage'
import type { ThemeArtOverrides, ThemeId, ThemeMode } from '../data/themes'

/**
 * Custom theme wallpaper uploads & settings sync.
 *
 * - When signed in and `supabase/setup_required.sql` has been applied:
 *     * Image binaries upload to private Storage bucket `theme-artwork` at `<auth.uid()>/<id>`.
 *     * File metadata syncs to `public.theme_artwork_files`.
 *     * Theme/carousel overrides & settings sync to `public.theme_artwork_settings`.
 * - Local IndexedDB (`student-os-files`) + localStorage act as an instant local
 *   cache and offline/unauthenticated fallback. Image binaries are NEVER stored
 *   in localStorage or Postgres rows.
 */

export const THEME_BUCKET = 'theme-artwork'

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
  remote?: boolean
}

interface ThemeArtworkFileRow {
  id: string
  user_id: string
  theme_id: string
  file_name: string
  mime_type: string
  file_size: number
  bucket_id: string
  storage_path: string
  created_at: string
}

export interface RemoteThemeSettings {
  activeMode: ThemeMode
  lastThemes: Partial<Record<ThemeMode, ThemeId>>
  randomOnStart: boolean
  carouselInterval: number
  overrides: Record<ThemeId, ThemeArtOverrides>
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
  let remote = false

  try {
    const { supabase } = await import('./supabase')
    const { data: authData } = await supabase.auth.getUser()
    const userId = authData.user?.id
    if (userId) {
      const storagePath = `${userId}/${id}`
      const { error: upErr } = await supabase.storage
        .from(THEME_BUCKET)
        .upload(storagePath, v.blob, { contentType: v.blob.type, upsert: false })
      if (upErr) throw upErr

      const { error: rowErr } = await supabase.from('theme_artwork_files').upsert({
        id,
        user_id: userId,
        theme_id: themeId,
        file_name: v.name,
        mime_type: v.blob.type,
        file_size: v.blob.size,
        bucket_id: THEME_BUCKET,
        storage_path: storagePath,
      })
      if (rowErr) {
        await supabase.storage.from(THEME_BUCKET).remove([storagePath]).catch(() => undefined)
        throw rowErr
      }
      remote = true
    }
  } catch (e) {
    console.warn('[artwork] remote upload unavailable, kept as local draft', e)
  }

  const meta: CustomImageMeta = {
    id,
    themeId,
    name: v.name,
    type: v.blob.type,
    size: v.blob.size,
    createdAt: Date.now(),
    remote,
  }
  writeMeta([...readMeta(), meta])
  return meta
}

export async function deleteDraftImage(id: string): Promise<void> {
  await indexedDbStorage.delete(blobKey(id))
  writeMeta(readMeta().filter((m) => m.id !== id))

  try {
    const { supabase } = await import('./supabase')
    const { data: authData } = await supabase.auth.getUser()
    const userId = authData.user?.id
    if (userId) {
      await supabase.storage.from(THEME_BUCKET).remove([`${userId}/${id}`])
      await supabase.from('theme_artwork_files').delete().eq('id', id)
    }
  } catch (e) {
    console.warn('[artwork] remote delete skipped', e)
  }
}

/** Loads local cached wallpapers and merges/migrates remote wallpapers when signed in. */
export async function loadDraftImages(): Promise<{ meta: CustomImageMeta; blob: Blob }[]> {
  const localMetas = readMeta()
  const byId = new Map<string, { meta: CustomImageMeta; blob: Blob }>()

  for (const meta of localMetas) {
    const blob = await indexedDbStorage.get(blobKey(meta.id))
    if (blob) byId.set(meta.id, { meta, blob })
  }

  try {
    const { supabase } = await import('./supabase')
    const { data: authData } = await supabase.auth.getUser()
    const userId = authData.user?.id
    if (userId) {
      const { data: rows, error } = await supabase
        .from('theme_artwork_files')
        .select('*')
        .order('created_at')
      if (!error && rows) {
        const remoteIds = new Set<string>()
        for (const r of rows as ThemeArtworkFileRow[]) {
          remoteIds.add(r.id)
          let blob = byId.get(r.id)?.blob ?? (await indexedDbStorage.get(blobKey(r.id)))
          if (!blob) {
            const dl = await supabase.storage.from(r.bucket_id || THEME_BUCKET).download(r.storage_path)
            if (!dl.error && dl.data) {
              blob = dl.data
              await indexedDbStorage.save(blobKey(r.id), blob).catch(() => undefined)
            }
          }
          if (blob) {
            byId.set(r.id, {
              meta: {
                id: r.id,
                themeId: r.theme_id,
                name: r.file_name,
                type: r.mime_type,
                size: Number(r.file_size),
                createdAt: new Date(r.created_at).getTime() || Date.now(),
                remote: true,
              },
              blob,
            })
          }
        }

        // Migrate any local-only drafts up to Supabase once signed in and table exists
        for (const [id, entry] of byId.entries()) {
          if (remoteIds.has(id)) continue
          const storagePath = `${userId}/${id}`
          const up = await supabase.storage
            .from(THEME_BUCKET)
            .upload(storagePath, entry.blob, { contentType: entry.meta.type, upsert: true })
          if (!up.error) {
            const ins = await supabase.from('theme_artwork_files').upsert({
              id,
              user_id: userId,
              theme_id: entry.meta.themeId,
              file_name: entry.meta.name,
              mime_type: entry.meta.type,
              file_size: entry.meta.size,
              bucket_id: THEME_BUCKET,
              storage_path: storagePath,
            })
            if (!ins.error) {
              entry.meta = { ...entry.meta, remote: true }
              byId.set(id, entry)
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn('[artwork] remote wallpaper sync unavailable, using local cache', e)
  }

  const out = [...byId.values()]
  writeMeta(out.map((o) => o.meta))
  return out
}

export async function fetchRemoteThemeSettings(): Promise<RemoteThemeSettings | null> {
  try {
    const { supabase } = await import('./supabase')
    const { data: authData } = await supabase.auth.getUser()
    if (!authData.user) return null

    const { data, error } = await supabase
      .from('theme_artwork_settings')
      .select('*')
      .eq('user_id', authData.user.id)
      .maybeSingle()
    if (error || !data) return null

    return {
      activeMode: data.active_mode === 'dark' ? 'dark' : 'light',
      lastThemes: (data.last_themes as Partial<Record<ThemeMode, ThemeId>>) ?? {},
      randomOnStart: Boolean(data.random_on_start),
      carouselInterval: Number(data.carousel_interval) || 5000,
      overrides: (data.overrides as Record<ThemeId, ThemeArtOverrides>) ?? {},
    }
  } catch {
    return null
  }
}

export async function saveRemoteThemeSettings(settings: RemoteThemeSettings): Promise<void> {
  try {
    const { supabase } = await import('./supabase')
    const { data: authData } = await supabase.auth.getUser()
    if (!authData.user) return

    await supabase.from('theme_artwork_settings').upsert(
      {
        user_id: authData.user.id,
        active_mode: settings.activeMode,
        last_themes: settings.lastThemes,
        random_on_start: settings.randomOnStart,
        carousel_interval: settings.carouselInterval,
        overrides: settings.overrides,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
  } catch {
    /* ignore if offline or table not created yet */
  }
}

export interface CloudSyncStatus {
  signedIn: boolean
  cloudUploadEnabled: boolean
  message: string
}

/** Read-only probe checking auth session and whether wallpaper tables exist. */
export async function getCloudSyncStatus(): Promise<CloudSyncStatus> {
  try {
    const { supabase } = await import('./supabase')
    const { data } = await supabase.auth.getSession()
    if (data.session) {
      const probe = await supabase.from('theme_artwork_files').select('id').limit(1)
      if (!probe.error) {
        return {
          signedIn: true,
          cloudUploadEnabled: true,
          message: 'Synced with Supabase Storage (`theme-artwork`) across your signed-in devices.',
        }
      }
      return {
        signedIn: true,
        cloudUploadEnabled: false,
        message: 'Signed in — run `supabase/setup_required.sql` in Supabase SQL Editor to enable cloud wallpaper sync (using local cache until then).',
      }
    }
  } catch {
    /* fall through to the signed-out message */
  }
  return {
    signedIn: false,
    cloudUploadEnabled: false,
    message: 'Not signed in — saving locally in this browser until you sign in.',
  }
}
