import { useEffect, useRef, useState } from 'react'
import { Button, Icon, Modal } from './ui'
import { ArtworkImage } from './ArtworkImage'
import { useTheme } from '../lib/theme'
import {
  ACCEPT_ATTR, ACCEPTED_TYPES, MAX_BYTES, fmtBytes, getCloudSyncStatus, readAndValidate,
} from '../lib/artworkUpload'
import type { CloudSyncStatus, ValidatedImage } from '../lib/artworkUpload'
import {
  ART_ROLES, ROLE_LABEL, THEMES, artStyle, getTheme, heroOverlayBackground, libraryFor,
} from '../data/themes'
import type { ArtFit, ArtRole, CarouselItemOverride, ResolvedCarouselSlide, ThemeId } from '../data/themes'

const ROLE_HINT: Record<ArtRole, string> = {
  hero: 'Dashboard banner behind the greeting.',
  carousel: 'Sidebar identity card carousel. Upload multiple images, reorder them, or choose which shows first.',
  switcher: 'Thumbnail in the theme selector.',
}

interface Pending {
  tempId: string
  v: ValidatedImage
  url: string
  fit: ArtFit
  overlay: number
}
type Status =
  | { stage: 'idle' }
  | { stage: 'reading'; pct: number; detail?: string }
  | { stage: 'saving' }
  | { stage: 'done'; msg: string }
  | { stage: 'error'; msg: string }

function Slider({ label, value, min, max, step, suffix = '', onChange }: {
  label: string; value: number; min: number; max: number; step: number; suffix?: string
  onChange: (v: number) => void
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
        <span>{label}</span>
        <span className="font-mono">{Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}{suffix}</span>
      </span>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--color-accent)]"
      />
    </label>
  )
}

const toItemOverride = (s: Pick<ResolvedCarouselSlide, 'imageId' | 'x' | 'y' | 'zoom'>): CarouselItemOverride => ({
  imageId: s.imageId,
  x: s.x,
  y: s.y,
  zoom: s.zoom,
})

/**
 * Per-theme artwork roles (hero / carousel / switcher), each independently
 * configurable. Images come from the theme's bundled library or from the
 * user's own uploads. Uploads are LOCAL DRAFTS (this browser only) until a
 * secure, signed-in Supabase Storage path exists — see src/lib/artworkUpload.ts.
 */
export function ArtworkManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    themeId: activeId,
    setArtworkIndex,
    resolveThemeRole,
    resolveThemeCarousel,
    setRoleOverride,
    setCarouselItems,
    resetRole,
    saveCustomImage,
    deleteCustomImage,
  } = useTheme()
  const [themeId, setThemeId] = useState<ThemeId>(activeId)
  const [role, setRole] = useState<ArtRole>('hero')
  const [selectedSlideId, setSelectedSlideId] = useState<string>('')
  const [pendingQueue, setPendingQueue] = useState<Pending[]>([])
  const [pendingIdx, setPendingIdx] = useState(0)
  const [status, setStatus] = useState<Status>({ stage: 'idle' })
  const [cloud, setCloud] = useState<CloudSyncStatus | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingUrls = useRef<Set<string>>(new Set())

  const busy = status.stage === 'reading' || status.stage === 'saving'
  const hasPending = pendingQueue.length > 0
  const locked = busy || hasPending
  const activePending = hasPending ? pendingQueue[Math.min(pendingIdx, pendingQueue.length - 1)] : null

  const discardPending = () => {
    pendingUrls.current.forEach((u) => URL.revokeObjectURL(u))
    pendingUrls.current.clear()
    setPendingQueue([])
    setPendingIdx(0)
  }

  useEffect(() => {
    if (!open) { discardPending(); setStatus({ stage: 'idle' }); return }
    setThemeId(activeId)
    getCloudSyncStatus().then(setCloud)
  }, [open, activeId])
  useEffect(
    () => () => {
      pendingUrls.current.forEach((u) => URL.revokeObjectURL(u))
      pendingUrls.current.clear()
    },
    [],
  )

  const def = getTheme(themeId)!
  const resolved = resolveThemeRole(themeId, role)
  const carousel = resolveThemeCarousel(themeId)
  const library = libraryFor(def)

  // Keep selectedSlideId valid as theme or carousel collection changes
  const activeSlide =
    carousel.slides.find((s) => s.imageId === selectedSlideId) ?? carousel.slides[0]
  useEffect(() => {
    if (activeSlide && activeSlide.imageId !== selectedSlideId) {
      setSelectedSlideId(activeSlide.imageId)
    }
  }, [activeSlide, selectedSlideId])

  const fit: ArtFit = activePending
    ? activePending.fit
    : role === 'carousel'
      ? { x: activeSlide.x, y: activeSlide.y, zoom: activeSlide.zoom }
      : resolved
  const overlay = activePending ? activePending.overlay : resolved.overlay
  const previewSrc = activePending
    ? activePending.url
    : role === 'carousel'
      ? activeSlide.src
      : resolved.src
  const isRoleCustomized = role === 'carousel' ? carousel.customized : resolved.customized

  const setFit = (patch: Partial<ArtFit>) => {
    if (activePending) {
      setPendingQueue((q) =>
        q.map((item, idx) =>
          idx === Math.min(pendingIdx, q.length - 1) ? { ...item, fit: { ...item.fit, ...patch } } : item,
        ),
      )
      return
    }
    if (role === 'carousel') {
      const next = carousel.slides.map((s) =>
        s.imageId === activeSlide.imageId ? toItemOverride({ ...s, ...patch }) : toItemOverride(s),
      )
      setCarouselItems(themeId, next)
      return
    }
    setRoleOverride(themeId, role, patch)
  }

  const setOverlay = (v: number) => {
    if (activePending) {
      setPendingQueue((q) =>
        q.map((item, idx) => (idx === Math.min(pendingIdx, q.length - 1) ? { ...item, overlay: v } : item)),
      )
      return
    }
    setRoleOverride(themeId, role, { overlay: v })
  }

  async function onPickFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    const list = role === 'carousel' ? Array.from(files) : [files[0]]
    if (role !== 'carousel') discardPending()

    const added: Pending[] = []
    const errors: string[] = []
    for (let i = 0; i < list.length; i++) {
      const file = list[i]
      const detail = list.length > 1 ? `(${i + 1}/${list.length}: ${file.name})` : undefined
      setStatus({ stage: 'reading', pct: 0, detail })
      try {
        const v = await readAndValidate(file, (pct) => setStatus({ stage: 'reading', pct, detail }))
        const url = URL.createObjectURL(v.blob)
        pendingUrls.current.add(url)
        added.push({
          tempId: `pending-${crypto.randomUUID()}`,
          v,
          url,
          fit: role === 'carousel' ? { x: 50, y: 45, zoom: 1 } : { x: 50, y: 50, zoom: 1 },
          overlay: resolved.overlay,
        })
      } catch (e) {
        errors.push(`${file.name}: ${e instanceof Error ? e.message : 'Upload failed.'}`)
      }
    }

    if (added.length > 0) {
      setPendingQueue((prev) => {
        const next = role === 'carousel' ? [...prev, ...added] : added
        setPendingIdx(role === 'carousel' ? prev.length : 0)
        return next
      })
    }

    if (errors.length > 0) {
      setStatus({ stage: 'error', msg: errors.join(' ') })
    } else {
      setStatus({ stage: 'idle' })
    }
  }

  function removePendingAt(index: number) {
    setPendingQueue((prev) => {
      const target = prev[index]
      if (target) {
        URL.revokeObjectURL(target.url)
        pendingUrls.current.delete(target.url)
      }
      const next = prev.filter((_, i) => i !== index)
      setPendingIdx((cur) => Math.max(0, Math.min(cur, next.length - 1)))
      return next
    })
  }

  async function onSave() {
    if (!hasPending) return
    setStatus({ stage: 'saving' })
    try {
      if (role === 'carousel') {
        const existing = carousel.slides.map(toItemOverride)
        const appended: CarouselItemOverride[] = []
        for (const item of pendingQueue) {
          const img = await saveCustomImage(themeId, item.v)
          appended.push({ imageId: img.id, x: item.fit.x, y: item.fit.y, zoom: item.fit.zoom })
        }
        setCarouselItems(themeId, [...existing, ...appended])
        if (appended[0]) setSelectedSlideId(appended[0].imageId)
        const n = appended.length
        discardPending()
        const nextCloud = await getCloudSyncStatus()
        setCloud(nextCloud)
        setStatus({
          stage: 'done',
          msg: nextCloud.cloudUploadEnabled
            ? `Added ${n} ${n === 1 ? 'image' : 'images'} to ${def.name} carousel and synced to Supabase.`
            : `Added ${n} ${n === 1 ? 'image' : 'images'} to ${def.name} carousel as local ${n === 1 ? 'draft' : 'drafts'} (this browser only).`,
        })
        return
      }

      const item = pendingQueue[0]
      const img = await saveCustomImage(themeId, item.v)
      setRoleOverride(themeId, role, {
        imageId: img.id, x: item.fit.x, y: item.fit.y, zoom: item.fit.zoom,
        ...(role === 'hero' ? { overlay: item.overlay } : {}),
      })
      discardPending()
      const nextCloud = await getCloudSyncStatus()
      setCloud(nextCloud)
      setStatus({
        stage: 'done',
        msg: nextCloud.cloudUploadEnabled
          ? `${ROLE_LABEL[role]} image saved and synced to Supabase.`
          : `${ROLE_LABEL[role]} image saved as a local draft (this browser only).`,
      })
    } catch (e) {
      setStatus({ stage: 'error', msg: e instanceof Error ? `Could not save: ${e.message}` : 'Could not save the image locally.' })
    }
  }

  function onCancel() {
    discardPending()
    setStatus({ stage: 'idle' })
  }

  // ─── Carousel collection actions ────────────────────────────────────────────
  function selectCarouselSlide(imageId: string, index: number) {
    setSelectedSlideId(imageId)
    if (themeId === activeId) setArtworkIndex(index)
  }

  function moveSlide(from: number, delta: -1 | 1) {
    const to = from + delta
    if (to < 0 || to >= carousel.slides.length) return
    const next = carousel.slides.map(toItemOverride)
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setCarouselItems(themeId, next)
    if (themeId === activeId && to === 0) setArtworkIndex(0)
  }

  function makeSlideFirst(index: number) {
    if (index <= 0 || index >= carousel.slides.length) return
    const next = carousel.slides.map(toItemOverride)
    const [picked] = next.splice(index, 1)
    next.unshift(picked)
    setCarouselItems(themeId, next)
    setSelectedSlideId(picked.imageId)
    if (themeId === activeId) setArtworkIndex(0)
  }

  function removeSlide(imageId: string) {
    if (carousel.slides.length <= 1) return
    const next = carousel.slides.filter((s) => s.imageId !== imageId).map(toItemOverride)
    setCarouselItems(themeId, next)
    if (selectedSlideId === imageId && next[0]) setSelectedSlideId(next[0].imageId)
  }

  function addLibraryImageToCarousel(imageId: string) {
    if (carousel.slides.some((s) => s.imageId === imageId)) return
    const next = [...carousel.slides.map(toItemOverride), { imageId }]
    setCarouselItems(themeId, next)
    setSelectedSlideId(imageId)
  }

  const frame =
    role === 'hero' ? 'h-36 w-full'
    : role === 'carousel' ? 'h-28 w-full max-w-[14rem]'
    : 'h-20 w-20'

  const preview = (cls: string, small = false) => (
    <div className={`relative overflow-hidden border border-border bg-muted ${small ? 'rounded' : 'rounded-lg'} ${cls}`}>
      <ArtworkImage
        src={previewSrc}
        fallbackSrc={resolved.fallbackSrc}
        label={`${themeId} ${role} preview`}
        alt={`${def.name} ${role} preview`}
        className={`absolute inset-0 w-full h-full object-cover ${role === 'hero' ? 'brightness-[0.88]' : ''}`}
        style={artStyle(fit)}
      />
      {role === 'hero' && !small && (
        <>
          <div className="absolute inset-0" style={{ background: heroOverlayBackground(overlay) }} />
          <div className="absolute inset-0 flex items-end px-4 pb-3">
            <div className="min-w-0">
              <p className="font-mono text-[8px] tracking-[0.28em] uppercase text-accent/90 mb-1">Year 1 · Semester 1</p>
              <p className="font-display text-base font-semibold text-white leading-tight drop-shadow-sm">Good evening, 0UNKLORDE.</p>
              <p className="text-[9px] text-white/60 mt-0.5 font-mono">Preview of hero text</p>
            </div>
          </div>
        </>
      )}
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Artwork Manager"
      className="max-w-xl"
      actions={<Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Done</Button>}
    >
      <div className="space-y-4">
        <label className="block">
          <span className="text-[11px] text-muted-foreground">Theme</span>
          <select
            value={themeId}
            disabled={locked}
            onChange={(e) => { setThemeId(e.target.value); setStatus({ stage: 'idle' }) }}
            className="mt-1 w-full bg-card border border-border rounded px-2.5 py-1.5 text-sm disabled:opacity-60"
          >
            {(['light', 'dark'] as const).map((m) => (
              <optgroup key={m} label={m === 'light' ? 'Light' : 'Dark'}>
                {THEMES.filter((t) => t.mode === m).map((t) => <option key={t.id} value={t.id}>{t.fullName ?? t.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>

        <div role="tablist" className="grid grid-cols-3 gap-1 p-1 bg-muted rounded-md">
          {ART_ROLES.map((r) => (
            <button
              key={r} role="tab" aria-selected={role === r} disabled={locked}
              onClick={() => { setRole(r); setStatus({ stage: 'idle' }) }}
              className={`px-2 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-60 ${
                role === r ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {ROLE_LABEL[r]}
              {resolveThemeRole(themeId, r).customized && <span className="ml-1 text-accent">•</span>}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground -mt-2">
          {ROLE_HINT[role]} {locked && hasPending && 'Save or cancel staged uploads to switch role or theme.'}
        </p>

        {/* Preview (shows the pending upload when there is one) */}
        <div className="space-y-1.5">
          <div className="flex items-end gap-3">
            {preview(frame)}
            {role === 'switcher' && (
              <div className="space-y-1">
                {preview('h-8 w-8', true)}
                <p className="text-[9px] text-muted-foreground">in list</p>
              </div>
            )}
            {role === 'carousel' && !hasPending && activeSlide && (
              <div className="text-[11px] text-muted-foreground min-w-0 space-y-0.5 pb-0.5">
                <p className="font-medium text-foreground truncate">{activeSlide.label}</p>
                <p className="text-[10px] font-mono">
                  Slide {carousel.slides.findIndex((s) => s.imageId === activeSlide.imageId) + 1} of {carousel.slides.length}
                  {carousel.slides[0]?.imageId === activeSlide.imageId ? ' · FIRST' : ''}
                </p>
              </div>
            )}
          </div>
          {activePending && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] text-muted-foreground">
                Previewing unsaved upload{pendingQueue.length > 1 ? ` ${Math.min(pendingIdx, pendingQueue.length - 1) + 1} of ${pendingQueue.length}` : ''}:{' '}
                <span className="font-medium text-foreground">{activePending.v.name}</span> · {activePending.v.width}×{activePending.v.height}px · {fmtBytes(activePending.v.blob.size)}
              </p>
              {role === 'carousel' && pendingQueue.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {pendingQueue.map((item, idx) => {
                    const selected = idx === Math.min(pendingIdx, pendingQueue.length - 1)
                    return (
                      <div key={item.tempId} className="relative">
                        <button
                          type="button"
                          onClick={() => setPendingIdx(idx)}
                          aria-pressed={selected}
                          title={item.v.name}
                          className={`block w-14 h-10 rounded overflow-hidden border-2 transition-colors ${
                            selected ? 'border-accent' : 'border-transparent hover:border-border'
                          }`}
                        >
                          <img src={item.url} alt={item.v.name} className="w-full h-full object-cover" style={artStyle(item.fit)} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove unsaved ${item.v.name}`}
                          onClick={() => removePendingAt(idx)}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-card border border-border text-muted-foreground hover:text-destructive flex items-center justify-center"
                        >
                          <Icon name="x" size={9} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Upload / save / cancel / reset */}
        <div className="space-y-2">
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT_ATTR}
            multiple={role === 'carousel'}
            className="hidden"
            onChange={(e) => { onPickFiles(e.target.files); e.target.value = '' }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {hasPending ? (
              <>
                <Button size="sm" icon="check" onClick={onSave} disabled={busy}>
                  {role === 'carousel'
                    ? `Add ${pendingQueue.length} ${pendingQueue.length === 1 ? 'image' : 'images'} to carousel`
                    : `Save ${ROLE_LABEL[role].toLowerCase()} image`}
                </Button>
                {role === 'carousel' && (
                  <Button size="sm" variant="outline" icon="plus" onClick={() => fileRef.current?.click()} disabled={busy}>
                    Add more…
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
              </>
            ) : (
              <Button size="sm" variant="outline" icon="upload" onClick={() => fileRef.current?.click()} disabled={busy}>
                {role === 'carousel' ? 'Add carousel images…' : `Upload ${role} image…`}
              </Button>
            )}
            <Button
              size="sm" variant="outline" className="ml-auto"
              disabled={!isRoleCustomized || locked}
              onClick={() => { resetRole(themeId, role); setStatus({ stage: 'idle' }) }}
            >
              Reset to bundled default
            </Button>
          </div>

          {status.stage === 'reading' && (
            <div role="status" className="space-y-1">
              <div className="h-1.5 rounded bg-muted overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${status.pct}%` }} /></div>
              <p className="text-[11px] text-muted-foreground">Reading and checking file{status.detail ? ` ${status.detail}` : ''}… {status.pct}%</p>
            </div>
          )}
          {status.stage === 'saving' && (
            <div role="status" className="space-y-1">
              <div className="h-1.5 rounded bg-muted overflow-hidden"><div className="h-full w-full bg-accent animate-pulse" /></div>
              <p className="text-[11px] text-muted-foreground">Saving to this browser…</p>
            </div>
          )}
          {status.stage === 'done' && (
            <p role="status" className="text-[11px] text-success flex items-center gap-1"><Icon name="check" size={12} />{status.msg}</p>
          )}
          {status.stage === 'error' && (
            <p role="alert" className="text-[11px] text-destructive flex items-start gap-1"><Icon name="alert-circle" size={12} className="mt-px shrink-0" />{status.msg}</p>
          )}
          <p className="text-[10px] text-muted-foreground">
            {Object.values(ACCEPTED_TYPES).join(' · ')} · up to {fmtBytes(MAX_BYTES)}. Bundled images are never overwritten.
          </p>
        </div>

        {role === 'carousel' ? (
          <div className="space-y-3">
            {/* Ordered multi-image carousel collection */}
            <div>
              <p className="text-[11px] text-muted-foreground mb-1.5">
                Active carousel collection · {carousel.slides.length} {carousel.slides.length === 1 ? 'image' : 'images'}
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                {carousel.slides.map((slide, idx) => {
                  const selected = !hasPending && slide.imageId === activeSlide.imageId
                  return (
                    <div
                      key={slide.imageId}
                      className={`flex items-center gap-2.5 p-1.5 rounded-md border transition-colors ${
                        selected ? 'border-accent/60 bg-accent/8' : 'border-border bg-card'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => selectCarouselSlide(slide.imageId, idx)}
                        className="flex items-center gap-2.5 flex-1 min-w-0 text-left disabled:opacity-60"
                      >
                        <span className="w-5 text-[10px] font-mono text-muted-foreground text-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="w-12 h-8 rounded overflow-hidden bg-muted shrink-0 relative border border-border">
                          <ArtworkImage
                            src={slide.src}
                            fallbackSrc={slide.fallbackSrc}
                            alt={slide.label}
                            className="w-full h-full object-cover"
                            style={artStyle(slide)}
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium truncate">{slide.label}</span>
                          <span className="flex items-center gap-1 mt-0.5">
                            {idx === 0 && (
                              <span className="px-1 py-px rounded bg-accent/15 text-accent text-[9px] font-mono uppercase">
                                First
                              </span>
                            )}
                            {slide.kind === 'custom' && (
                              <span className="px-1 py-px rounded bg-muted text-muted-foreground text-[9px] font-mono uppercase">
                                Local draft
                              </span>
                            )}
                          </span>
                        </span>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {idx > 0 && (
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => makeSlideFirst(idx)}
                            aria-label={`Set ${slide.label} as first carousel image`}
                            title="Set as first / default slide"
                            className="px-1.5 py-1 rounded border border-border text-[10px] font-mono text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 transition-colors"
                          >
                            Set first
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={locked || idx === 0}
                          onClick={() => moveSlide(idx, -1)}
                          aria-label={`Move ${slide.label} earlier`}
                          title="Move earlier"
                          className="w-6 h-6 rounded border border-border text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none"
                        >
                          <Icon name="chevron-up" size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={locked || idx === carousel.slides.length - 1}
                          onClick={() => moveSlide(idx, 1)}
                          aria-label={`Move ${slide.label} later`}
                          title="Move later"
                          className="w-6 h-6 rounded border border-border text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none"
                        >
                          <Icon name="chevron-down" size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={locked || carousel.slides.length <= 1}
                          onClick={() => removeSlide(slide.imageId)}
                          aria-label={`Remove ${slide.label} from carousel`}
                          title={carousel.slides.length <= 1 ? 'Carousel must keep at least one image' : 'Remove from carousel'}
                          className="w-6 h-6 rounded border border-border text-muted-foreground hover:text-destructive hover:bg-muted flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none"
                        >
                          <Icon name="x" size={12} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Unused library images for this theme (can be added to carousel or deleted if custom draft) */}
            {library.some((img) => !carousel.slides.some((s) => s.imageId === img.id) || img.kind === 'custom') && (
              <div>
                <p className="text-[11px] text-muted-foreground mb-1.5">
                  {def.name} image library · click unused image to add to carousel
                </p>
                <div className="flex flex-wrap gap-2">
                  {library.map((img) => {
                    const inCarousel = carousel.slides.some((s) => s.imageId === img.id)
                    return (
                      <div key={img.id} className="relative">
                        <button
                          type="button"
                          disabled={locked || inCarousel}
                          onClick={() => addLibraryImageToCarousel(img.id)}
                          title={inCarousel ? `${img.label} (in carousel)` : `Add ${img.label} to carousel`}
                          className={`block w-16 h-12 rounded overflow-hidden border transition-colors ${
                            inCarousel
                              ? 'border-accent/40 opacity-55 cursor-default'
                              : 'border-border hover:border-accent'
                          } disabled:pointer-events-none`}
                        >
                          <ArtworkImage src={img.src} alt={img.label} className="w-full h-full object-cover" />
                        </button>
                        {!inCarousel && (
                          <span className="absolute right-0.5 bottom-0.5 px-1 rounded-sm bg-black/65 text-[8px] font-mono text-white pointer-events-none">
                            +ADD
                          </span>
                        )}
                        {img.kind === 'custom' && (
                          <>
                            <span className="absolute left-0.5 bottom-0.5 px-1 rounded-sm bg-black/60 text-[8px] font-mono text-white pointer-events-none">
                              DRAFT
                            </span>
                            <button
                              type="button"
                              aria-label={`Delete draft ${img.label}`}
                              disabled={locked}
                              onClick={() => {
                                if (window.confirm(`Delete "${img.label}" from this browser? It will be removed from any roles using it.`)) {
                                  deleteCustomImage(themeId, img.id)
                                }
                              }}
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-card border border-border text-muted-foreground hover:text-destructive flex items-center justify-center disabled:opacity-60"
                            >
                              <Icon name="x" size={10} />
                            </button>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Hero & Switcher: single-image library picker (independent from carousel) */
          <div>
            <p className="text-[11px] text-muted-foreground mb-1.5">Image for {ROLE_LABEL[role].toLowerCase()} · {def.name} library</p>
            <div className="flex flex-wrap gap-2">
              {library.map((img) => {
                const on = !hasPending && img.id === resolved.imageId
                return (
                  <div key={img.id} className="relative">
                    <button
                      type="button"
                      onClick={() => setRoleOverride(themeId, role, { imageId: img.id })}
                      disabled={locked}
                      aria-pressed={on}
                      title={img.kind === 'custom' ? `${img.label} (local draft)` : img.label}
                      className={`block w-16 h-12 rounded overflow-hidden border-2 transition-colors disabled:opacity-60 ${on ? 'border-accent' : 'border-transparent hover:border-border'}`}
                    >
                      <ArtworkImage src={img.src} alt={img.label} className="w-full h-full object-cover" />
                    </button>
                    {img.kind === 'custom' && (
                      <>
                        <span className="absolute left-0.5 bottom-0.5 px-1 rounded-sm bg-black/60 text-[8px] font-mono text-white pointer-events-none">DRAFT</span>
                        <button
                          type="button"
                          aria-label={`Delete ${img.label}`}
                          disabled={locked}
                          onClick={() => {
                            if (window.confirm(`Delete "${img.label}" from this browser? Roles using it return to their bundled default.`)) {
                              deleteCustomImage(themeId, img.id)
                            }
                          }}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-card border border-border text-muted-foreground hover:text-destructive flex items-center justify-center disabled:opacity-60"
                        >
                          <Icon name="x" size={10} />
                        </button>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Position / zoom / overlay */}
        <div className="grid sm:grid-cols-2 gap-x-5 gap-y-3">
          <Slider label="Horizontal position" value={fit.x} min={0} max={100} step={1} suffix="%" onChange={(x) => setFit({ x })} />
          <Slider label="Vertical position" value={fit.y} min={0} max={100} step={1} suffix="%" onChange={(y) => setFit({ y })} />
          <Slider label="Zoom" value={fit.zoom} min={1} max={2.5} step={0.05} suffix="×" onChange={(zoom) => setFit({ zoom })} />
          {role === 'hero' && (
            <Slider label="Overlay strength" value={overlay} min={0} max={100} step={1} onChange={setOverlay} />
          )}
        </div>

        {/* Persistence honesty */}
        <div className="rounded-md border border-border bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground flex gap-2">
          <Icon name="info" size={13} className="mt-px shrink-0" />
          <p>
            <span className="font-medium text-foreground">
              {cloud?.cloudUploadEnabled ? 'Cloud wallpaper sync active.' : 'Local cache mode.'}
            </span>{' '}
            {cloud?.message}
          </p>
        </div>
      </div>
    </Modal>
  )
}
