import { createElement, createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'

import {
  DEFAULT_THEME_ID,
  getTheme,
  resolveCarousel,
  resolveRole,
  setCustomImages,
  customImagesFor,
  themesForMode,
} from '../data/themes'
import type {
  ArtFit,
  ArtImage,
  ArtRole,
  CarouselItemOverride,
  ResolvedCarousel,
  ResolvedCarouselSlide,
  ResolvedRole,
  RoleOverride,
  ThemeArtOverrides,
  ThemeDef,
  ThemeId,
  ThemeMode,
} from '../data/themes'
import { useStore } from './store'
import {
  deleteDraftImage,
  fetchRemoteThemeSettings,
  loadDraftImages,
  saveDraftImage,
  saveRemoteThemeSettings,
} from './artworkUpload'
import type { ValidatedImage } from './artworkUpload'

/** Light / dark mode. Kept as `Theme` so existing `theme === 'dark'` checks keep working. */
export type Theme = ThemeMode

// Storage keys
const MODE_KEY = 'sos-theme' // persisted light/dark mode (unchanged)
const SESSION_KEY = 'sos-session-themes' // sessionStorage: theme chosen per mode for THIS session
const LAST_KEY = 'sos-theme-last' // localStorage: last manual choice per mode (used when random is off)
const RANDOM_KEY = 'sos-theme-random' // localStorage: 'off' disables random-on-new-session
const ART_KEY = 'sos-artwork-v1' // localStorage: per-theme artwork overrides
const INTERVAL_KEY = 'sos-carousel-interval' // localStorage: rotation interval in ms

export const CAROUSEL_INTERVALS = [3000, 5000, 8000] as const

type ThemeIds = Record<ThemeMode, ThemeId>

function readJSON<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
function writeJSON(storage: Storage, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable — selection just won't persist */
  }
}

const validFor = (mode: ThemeMode, id: unknown): id is ThemeId =>
  typeof id === 'string' && getTheme(id)?.mode === mode

/**
 * Picks the theme for each mode ONCE per browser session. Random selection
 * happens only here (new session) and only from the matching collection, so
 * nothing changes while the user is using the app.
 */
function initThemeIds(): ThemeIds {
  const session = readJSON<Partial<ThemeIds>>(sessionStorage, SESSION_KEY)
  if (session && validFor('light', session.light) && validFor('dark', session.dark)) {
    return { light: session.light, dark: session.dark }
  }
  const randomOn = localStorage.getItem(RANDOM_KEY) !== 'off'
  const last = readJSON<Partial<ThemeIds>>(localStorage, LAST_KEY)
  const pick = (mode: ThemeMode): ThemeId => {
    if (randomOn) {
      const pool = themesForMode(mode)
      return pool[Math.floor(Math.random() * pool.length)].id
    }
    return validFor(mode, last?.[mode]) ? last![mode]! : DEFAULT_THEME_ID[mode]
  }
  const ids: ThemeIds = { light: pick('light'), dark: pick('dark') }
  writeJSON(sessionStorage, SESSION_KEY, ids)
  return ids
}

interface ThemeContextType {
  /** Light/dark mode. */
  theme: Theme
  /** Switch mode; applies that mode's theme for this session. */
  setTheme: (t: Theme) => void
  themeId: ThemeId
  themeDef: ThemeDef
  /** Manually select a theme (switches mode if needed). Applies immediately. */
  setThemeId: (id: ThemeId) => void
  /** Themes of the ACTIVE mode only. */
  themes: ThemeDef[]
  randomOnStart: boolean
  setRandomOnStart: (v: boolean) => void

  /** Active theme's hero (image + crop + overlay). */
  hero: ResolvedRole
  heroArtwork: string
  switcher: ResolvedRole
  carouselSlides: ResolvedCarouselSlide[]
  currentSlide: ResolvedCarouselSlide
  artworks: string[]
  artworkIndex: number
  setArtworkIndex: (index: number) => void
  currentArtwork: string
  carouselFit: ArtFit
  /** Active theme's own bundled carousel default (failure fallback). */
  carouselFallback: string
  nextArtwork: () => void
  prevArtwork: () => void
  autoCarousel: boolean
  setAutoCarousel: (v: boolean) => void
  carouselInterval: number
  setCarouselInterval: (ms: number) => void
  pauseCarousel: () => void
  resumeCarousel: () => void
  motionEnabled: boolean
  setMotionEnabled: (v: boolean) => void

  // Artwork manager API (works for any theme, not only the active one)
  resolveThemeRole: (themeId: ThemeId, role: ArtRole) => ResolvedRole
  resolveThemeCarousel: (themeId: ThemeId) => ResolvedCarousel
  setRoleOverride: (themeId: ThemeId, role: ArtRole, patch: RoleOverride) => void
  setCarouselItems: (themeId: ThemeId, items: CarouselItemOverride[]) => void
  resetRole: (themeId: ThemeId, role: ArtRole) => void
  /** Stores an upload as a LOCAL DRAFT (this browser only) and returns it. */
  saveCustomImage: (themeId: ThemeId, image: ValidatedImage) => Promise<ArtImage>
  deleteCustomImage: (themeId: ThemeId, imageId: string) => Promise<void>
}

const ThemeCtx = createContext<ThemeContextType | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Theme>(() => (localStorage.getItem(MODE_KEY) === 'dark' ? 'dark' : 'light'))
  const [themeIds, setThemeIds] = useState<ThemeIds>(initThemeIds)
  const [randomOnStart, setRandomState] = useState(() => localStorage.getItem(RANDOM_KEY) !== 'off')
  const [overrides, setOverrides] = useState<Record<ThemeId, ThemeArtOverrides>>(
    () => readJSON<Record<ThemeId, ThemeArtOverrides>>(localStorage, ART_KEY) ?? {},
  )
  const { state } = useStore()
  const semesterId = state.activeSemesterId
  const [customRev, setCustomRev] = useState(0) // bumps when uploaded images change
  const [artworkIndex, setArtworkIndex] = useState(0)
  const [autoCarousel, setAutoCarouselState] = useState(true)
  const [carouselInterval, setCarouselIntervalState] = useState<number>(() => {
    const saved = Number(localStorage.getItem(INTERVAL_KEY))
    return CAROUSEL_INTERVALS.includes(saved as (typeof CAROUSEL_INTERVALS)[number]) ? saved : 5000
  })
  const [paused, setPaused] = useState(false)
  const [motionEnabled, setMotionEnabledState] = useState(true)

  const themeId = themeIds[mode]
  const themeDef = getTheme(themeId) ?? getTheme(DEFAULT_THEME_ID[mode])!

  // Layout effect: apply tokens before first paint so there is no flash of the wrong palette.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', mode)
    root.setAttribute('data-palette', themeDef.id)
    localStorage.setItem(MODE_KEY, mode)
  }, [mode, themeDef.id])

  // Load locally saved draft uploads (binaries live in IndexedDB, not localStorage).
  useEffect(() => {
    let alive = true
    let unsub: (() => void) | undefined

    const hydrateArtAndSettings = async () => {
      try {
        const [items, remoteSettings] = await Promise.all([
          loadDraftImages(),
          fetchRemoteThemeSettings(),
        ])
        if (!alive) return

        const byTheme = new Map<ThemeId, ArtImage[]>()
        for (const { meta, blob } of items) {
          const img: ArtImage = { id: meta.id, label: meta.name, src: URL.createObjectURL(blob), kind: 'custom' }
          byTheme.set(meta.themeId, [...(byTheme.get(meta.themeId) ?? []), img])
        }
        byTheme.forEach((imgs, id) => setCustomImages(id, imgs))

        if (remoteSettings) {
          if (Object.keys(remoteSettings.overrides).length > 0) {
            setOverrides((prev) => {
              const merged = { ...prev, ...remoteSettings.overrides }
              writeJSON(localStorage, ART_KEY, merged)
              return merged
            })
          }
          if (CAROUSEL_INTERVALS.includes(remoteSettings.carouselInterval as (typeof CAROUSEL_INTERVALS)[number])) {
            setCarouselIntervalState(remoteSettings.carouselInterval)
            localStorage.setItem(INTERVAL_KEY, String(remoteSettings.carouselInterval))
          }
          setRandomState(remoteSettings.randomOnStart)
          localStorage.setItem(RANDOM_KEY, remoteSettings.randomOnStart ? 'on' : 'off')
        }

        setCustomRev((r) => r + 1)
      } catch (e) {
        console.warn('[artwork] wallpaper hydration failed', e)
      }
    }

    void hydrateArtAndSettings()

    import('./supabase')
      .then(({ supabase }) => {
        if (!alive) return
        const { data } = supabase.auth.onAuthStateChange((event) => {
          if (event === 'SIGNED_IN') void hydrateArtAndSettings()
        })
        unsub = () => data.subscription.unsubscribe()
      })
      .catch(() => undefined)

    return () => {
      alive = false
      unsub?.()
    }
  }, [])

  const resolveThemeRole = useCallback(
    (id: ThemeId, role: ArtRole): ResolvedRole => {
      const def = getTheme(id) ?? themeDef
      return resolveRole(def, role, semesterId, overrides[def.id]?.[role])
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overrides, semesterId, themeDef, customRev],
  )

  const resolveThemeCarousel = useCallback(
    (id: ThemeId): ResolvedCarousel => {
      const def = getTheme(id) ?? themeDef
      return resolveCarousel(def, semesterId, overrides[def.id]?.carousel)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overrides, semesterId, themeDef, customRev],
  )

  const hero = useMemo(() => resolveThemeRole(themeDef.id, 'hero'), [resolveThemeRole, themeDef.id])
  const switcher = useMemo(() => resolveThemeRole(themeDef.id, 'switcher'), [resolveThemeRole, themeDef.id])
  const activeCarousel = useMemo(() => resolveThemeCarousel(themeDef.id), [resolveThemeCarousel, themeDef.id])
  const carouselSlides = activeCarousel.slides
  const artworks = useMemo(() => carouselSlides.map((s) => s.src), [carouselSlides])

  useEffect(() => {
    setArtworkIndex(0)
  }, [themeDef.id, semesterId])

  const count = carouselSlides.length
  useEffect(() => {
    if (artworkIndex >= count) setArtworkIndex(0)
  }, [artworkIndex, count])

  const safeIndex = artworkIndex % count
  const currentSlide = carouselSlides[safeIndex]
  const currentArtwork = currentSlide.src
  const carouselFit: ArtFit = { x: currentSlide.x, y: currentSlide.y, zoom: currentSlide.zoom }

  const nextArtwork = useCallback(() => setArtworkIndex((i) => (i + 1) % count), [count])
  const prevArtwork = useCallback(() => setArtworkIndex((i) => (i - 1 + count) % count), [count])
  const selectSlide = useCallback(
    (index: number) => {
      if (count > 0) setArtworkIndex(((index % count) + count) % count)
    },
    [count],
  )

  const setCarouselInterval = useCallback((ms: number) => {
    setCarouselIntervalState(ms)
    try {
      localStorage.setItem(INTERVAL_KEY, String(ms))
    } catch {
      /* storage unavailable */
    }
    void saveRemoteThemeSettings({
      activeMode: mode,
      lastThemes: themeIds,
      randomOnStart,
      carouselInterval: ms,
      overrides,
    })
  }, [mode, overrides, randomOnStart, themeIds])

  useEffect(() => {
    if (!autoCarousel || paused || count < 2) return
    const id = setInterval(nextArtwork, carouselInterval)
    return () => clearInterval(id)
  }, [autoCarousel, paused, nextArtwork, count, carouselInterval])

  const animateSwitch = () => {
    document.documentElement.classList.add('theme-switching')
    setTimeout(() => document.documentElement.classList.remove('theme-switching'), 280)
  }

  function setTheme(next: Theme) {
    animateSwitch()
    setMode(next)
    void saveRemoteThemeSettings({
      activeMode: next,
      lastThemes: themeIds,
      randomOnStart,
      carouselInterval,
      overrides,
    })
  }

  function setThemeId(id: ThemeId) {
    const def = getTheme(id)
    if (!def) return
    animateSwitch()
    const next = { ...themeIds, [def.mode]: def.id }
    setThemeIds(next)
    setMode(def.mode)
    writeJSON(sessionStorage, SESSION_KEY, next) // manual choice holds for this session
    writeJSON(localStorage, LAST_KEY, next) // remembered if random-on-start is turned off
    void saveRemoteThemeSettings({
      activeMode: def.mode,
      lastThemes: next,
      randomOnStart,
      carouselInterval,
      overrides,
    })
  }

  function setRandomOnStart(v: boolean) {
    setRandomState(v)
    localStorage.setItem(RANDOM_KEY, v ? 'on' : 'off')
    if (!v) writeJSON(localStorage, LAST_KEY, themeIds) // keep the current themes as the fixed choice
    void saveRemoteThemeSettings({
      activeMode: mode,
      lastThemes: themeIds,
      randomOnStart: v,
      carouselInterval,
      overrides,
    })
  }

  const persistOverrides = (next: Record<ThemeId, ThemeArtOverrides>) => {
    setOverrides(next)
    writeJSON(localStorage, ART_KEY, next)
    void saveRemoteThemeSettings({
      activeMode: mode,
      lastThemes: themeIds,
      randomOnStart,
      carouselInterval,
      overrides: next,
    })
  }

  const setRoleOverride = useCallback(
    (id: ThemeId, role: ArtRole, patch: RoleOverride) => {
      const prev = overrides[id]?.[role] ?? {}
      // Choosing a different image drops the old crop so the new image starts from its own default.
      const imageChanged = patch.imageId !== undefined && patch.imageId !== prev.imageId
      const base: RoleOverride = imageChanged ? { overlay: prev.overlay } : prev
      persistOverrides({ ...overrides, [id]: { ...overrides[id], [role]: { ...base, ...patch } } })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overrides],
  )

  const setCarouselItems = useCallback(
    (id: ThemeId, items: CarouselItemOverride[]) => {
      persistOverrides({ ...overrides, [id]: { ...overrides[id], carousel: { items } } })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overrides],
  )

  const resetRole = useCallback(
    (id: ThemeId, role: ArtRole) => {
      const rest = { ...overrides[id] }
      delete rest[role]
      persistOverrides({ ...overrides, [id]: rest })
      if (role === 'carousel' && id === themeDef.id) setArtworkIndex(0)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overrides, themeDef.id],
  )

  const saveCustomImage = useCallback(async (id: ThemeId, image: ValidatedImage): Promise<ArtImage> => {
    const meta = await saveDraftImage(id, image)
    const img: ArtImage = { id: meta.id, label: meta.name, src: URL.createObjectURL(image.blob), kind: 'custom' }
    setCustomImages(id, [...customImagesFor(id), img])
    setCustomRev((r) => r + 1)
    return img
  }, [])

  const deleteCustomImage = useCallback(
    async (id: ThemeId, imageId: string) => {
      await deleteDraftImage(imageId)
      const gone = customImagesFor(id).find((i) => i.id === imageId)
      if (gone) URL.revokeObjectURL(gone.src)
      setCustomImages(id, customImagesFor(id).filter((i) => i.id !== imageId))
      // Remove only references to this image; preserve remaining carousel slides and other themes.
      const roles = { ...overrides[id] }
      for (const r of ['hero', 'switcher'] as const) {
        if (roles[r]?.imageId === imageId) delete roles[r]
      }
      if (Array.isArray(roles.carousel?.items)) {
        const kept = roles.carousel.items.filter((it) => it.imageId !== imageId)
        if (kept.length > 0) roles.carousel = { ...roles.carousel, items: kept }
        else delete roles.carousel
      } else if (roles.carousel?.imageId === imageId) {
        delete roles.carousel
      }
      persistOverrides({ ...overrides, [id]: roles })
      setCustomRev((r) => r + 1)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overrides],
  )

  const value: ThemeContextType = {
    theme: mode,
    setTheme,
    themeId: themeDef.id,
    themeDef,
    setThemeId,
    themes: themesForMode(mode),
    randomOnStart,
    setRandomOnStart,
    hero,
    heroArtwork: hero.src,
    switcher,
    carouselSlides,
    currentSlide,
    artworks,
    artworkIndex: safeIndex,
    setArtworkIndex: selectSlide,
    currentArtwork,
    carouselFit,
    carouselFallback: activeCarousel.fallbackSrc,
    nextArtwork,
    prevArtwork,
    autoCarousel,
    setAutoCarousel: setAutoCarouselState,
    carouselInterval,
    setCarouselInterval,
    pauseCarousel: useCallback(() => setPaused(true), []),
    resumeCarousel: useCallback(() => setPaused(false), []),
    motionEnabled,
    setMotionEnabled: setMotionEnabledState,
    resolveThemeRole,
    resolveThemeCarousel,
    setRoleOverride,
    setCarouselItems,
    resetRole,
    saveCustomImage,
    deleteCustomImage,
  }

  return createElement(ThemeCtx.Provider, { value, children })
}

export function useTheme(): ThemeContextType {
  const ctx = useContext(ThemeCtx)
  if (!ctx) throw new Error('useTheme must be inside ThemeProvider')
  return ctx
}
