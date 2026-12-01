import shuMagic from '../assets/ref5.png'
import shuField from '../assets/ref4.png'
import shuGlasses from '../assets/reference.png'
import swElegant from '../assets/ref2.png'
import swCyber from '../assets/ref3.png'
import swGaming from '../assets/ref6.png'

import bmwHero from '../assets/themes/bmw ix hero.png'
import bmwCarousel from '../assets/themes/bmw ix carasoul.png'
import bmwSwitcher from '../assets/themes/bmw ix switcher.png'
import lexusHero from '../assets/themes/Lexus hero.png'
import lexusCarousel from '../assets/themes/lexus carasoul.png'
import lexusSwitcher from '../assets/themes/Lexus theme switcher.png'
import mikuHero from '../assets/themes/sakura miku hero.png'
import mikuCarousel from '../assets/themes/sakura miku carasoul.png'
import mikuSwitcher from '../assets/themes/sakura miku theme swithcer.png'

import skadiHero from '../assets/themes/Skadi hero.png'
import skadiCarousel from '../assets/themes/Skadi carasoul.png'
import skadiSwitcher from '../assets/themes/Skadi theme switcher.png'
import amiyaHero from '../assets/themes/Amiya dark hero.png'
import amiyaCarousel from '../assets/themes/Amiya dark Carasoul.png'
import amiyaSwitcher from '../assets/themes/Amiya dark theme swithcer.png'
import sajunaHero from '../assets/themes/sajuna inu hero + carasoul.png'
import sajunaCarousel from '../assets/themes/Sajuna inu carasoul.png'
import sajunaSwitcher from '../assets/themes/Sajuna Inu Theme switcher.png'

import type { CSSProperties } from 'react'
import { heroFocusY, resolveSemesterArtwork } from './artwork'

// ─── Types ───────────────────────────────────────────────────────────────────

export type ThemeMode = 'light' | 'dark'
export type ThemeId = string
export type ArtRole = 'hero' | 'carousel' | 'switcher'
export const ART_ROLES: ArtRole[] = ['hero', 'carousel', 'switcher']
export const ROLE_LABEL: Record<ArtRole, string> = {
  hero: 'Hero',
  carousel: 'Carousel',
  switcher: 'Switcher',
}

/** x / y are focal-point percentages (0–100); zoom is a scale factor (1 = cover). */
export interface ArtFit {
  x: number
  y: number
  zoom: number
}

export interface ArtImage {
  id: string
  label: string
  src: string
  /**
   * 'bundled' = shipped with the project (never modified). 'custom' = user upload
   * (currently a local draft stored in this browser only).
   */
  kind: 'bundled' | 'custom'
  /** Optional per-role default crop for this image. */
  fit?: Partial<Record<ArtRole, ArtFit>>
}

export interface ThemePalette {
  background: string
  surface: string
  secondary: string
  accent: string
  text: string
  /** Optional extra accent (Sakura Miku). */
  accent2?: string
}

export interface ThemeDef {
  id: ThemeId
  name: string
  /** Long display name (tooltips, Artwork Manager); `name` stays short for the compact selector. */
  fullName?: string
  mode: ThemeMode
  /** Swatches shown in the selector. */
  swatches: string[]
  palette: ThemePalette
  /** Images this theme can use for any of its roles. */
  images: ArtImage[]
  /**
   * Original themes keep their per-semester hero/carousel artwork
   * (src/data/artwork.ts). New themes use `defaults` below.
   */
  semesterArt: boolean
  /** Default image per role (ArtImage.id). Ignored when semesterArt is true. */
  defaults: Record<ArtRole, string>
  /** Default hero overlay strength for busy artwork (falls back to DEFAULT_OVERLAY). */
  heroOverlay?: number
}

// ─── Per-role fit defaults ───────────────────────────────────────────────────

const ROLE_FIT: Record<ArtRole, ArtFit> = {
  hero: { x: 50, y: 50, zoom: 1 },
  carousel: { x: 50, y: 20, zoom: 1.1 },
  switcher: { x: 50, y: 50, zoom: 1 },
}
export const DEFAULT_OVERLAY = 50

const bundled = (id: string, label: string, src: string, fit?: ArtImage['fit']): ArtImage => ({
  id, label, src, kind: 'bundled', fit,
})

/** Same focal point for every role — a sensible start when an image is reassigned. */
const focus = (x: number, y: number): ArtImage['fit'] => ({
  hero: { x, y, zoom: 1 },
  carousel: { x, y, zoom: 1 },
  switcher: { x, y, zoom: 1 },
})

// ─── Theme registry ──────────────────────────────────────────────────────────
// Light and dark are separate collections. Adding a theme = one entry here
// (+ palette tokens in index.css under [data-palette="<id>"]).

export const THEMES: ThemeDef[] = [
  // ── Light ──
  {
    id: 'shu',
    name: 'Shu',
    mode: 'light',
    swatches: ['#F4EFE5', '#556B50', '#1E2D6B', '#C4920A'],
    palette: { background: '#F4EFE5', surface: '#FDFAF5', secondary: '#1E2D6B', accent: '#C4920A', text: '#1A1A2E' },
    images: [
      bundled('magic', 'Shu — magic', shuMagic, { hero: { x: 50, y: 30, zoom: 1 } }),
      bundled('field', 'Shu — field', shuField, { hero: { x: 50, y: 35, zoom: 1 } }),
      bundled('glasses', 'Shu — glasses', shuGlasses, { hero: { x: 50, y: 30, zoom: 1 } }),
    ],
    semesterArt: true,
    defaults: { hero: 'field', carousel: 'magic', switcher: 'magic' },
  },
  {
    id: 'sajuna-inui',
    name: 'Sajuna Inui',
    mode: 'light',
    swatches: ['#F5F0F6', '#E7D9ED', '#A78AC0', '#C58FAF', '#65506F'],
    palette: { background: '#F5F0F6', surface: '#E7D9ED', secondary: '#C58FAF', accent: '#A78AC0', text: '#65506F', accent2: '#C58FAF' },
    images: [
      // The hero file is named "hero + carasoul": it is a valid image for either role.
      bundled('hero-file', 'sajuna inu hero + carasoul.png', sajunaHero, focus(50, 50)),
      bundled('carousel-file', 'Sajuna inu carasoul.png', sajunaCarousel, focus(50, 45)),
      bundled('switcher-file', 'Sajuna Inu Theme switcher.png', sajunaSwitcher, focus(45, 40)),
    ],
    semesterArt: false,
    defaults: { hero: 'hero-file', carousel: 'carousel-file', switcher: 'switcher-file' },
    heroOverlay: 70,
  },
  {
    id: 'bmw-ix',
    name: 'BMW iX',
    mode: 'light',
    swatches: ['#F1F3F3', '#D5DADD', '#7C929F', '#397FAD', '#343F49'],
    palette: { background: '#F1F3F3', surface: '#D5DADD', secondary: '#7C929F', accent: '#397FAD', text: '#343F49' },
    images: [
      bundled('hero-file', 'bmw ix hero.png', bmwHero, { hero: { x: 50, y: 58, zoom: 1 } }),
      bundled('carousel-file', 'bmw ix carasoul.png', bmwCarousel, { carousel: { x: 50, y: 55, zoom: 1 }, hero: { x: 50, y: 58, zoom: 1 } }),
      bundled('switcher-file', 'bmw ix switcher.png', bmwSwitcher, { switcher: { x: 45, y: 55, zoom: 1 }, hero: { x: 50, y: 60, zoom: 1 } }),
    ],
    semesterArt: false,
    defaults: { hero: 'hero-file', carousel: 'carousel-file', switcher: 'switcher-file' },
  },
  {
    id: 'sakura-miku',
    name: 'Sakura Miku',
    fullName: 'Sakura Miku — Aishiteru Game version',
    mode: 'light',
    swatches: ['#FFF5F8', '#F8E4ED', '#D85B91', '#75BFB2', '#493342'],
    palette: { background: '#FFF5F8', surface: '#F8E4ED', secondary: '#75BFB2', accent: '#D85B91', text: '#493342', accent2: '#75BFB2' },
    images: [
      bundled('hero-file', 'sakura miku hero.png', mikuHero, { hero: { x: 50, y: 45, zoom: 1 } }),
      bundled('carousel-file', 'sakura miku carasoul.png', mikuCarousel, { carousel: { x: 50, y: 40, zoom: 1 }, hero: { x: 50, y: 40, zoom: 1 } }),
      bundled('switcher-file', 'sakura miku theme swithcer.png', mikuSwitcher, { switcher: { x: 50, y: 45, zoom: 1 }, hero: { x: 50, y: 42, zoom: 1 } }),
    ],
    semesterArt: false,
    defaults: { hero: 'hero-file', carousel: 'carousel-file', switcher: 'switcher-file' },
  },
  // ── Dark ──
  {
    id: 'silver-wolf',
    name: 'Silver Wolf',
    mode: 'dark',
    swatches: ['#0D0D1A', '#9480E4', '#1A0A38', '#D055A8'],
    palette: { background: '#0D0D1A', surface: '#14142A', secondary: '#1A0A38', accent: '#D055A8', text: '#DEDAD8' },
    images: [
      bundled('elegant', 'Silver Wolf — elegant', swElegant, { hero: { x: 50, y: 25, zoom: 1 } }),
      bundled('cyber', 'Silver Wolf — cyber', swCyber, { hero: { x: 50, y: 50, zoom: 1 } }),
      bundled('gaming', 'Silver Wolf — gaming', swGaming, { hero: { x: 50, y: 30, zoom: 1 } }),
    ],
    semesterArt: true,
    defaults: { hero: 'gaming', carousel: 'elegant', switcher: 'elegant' },
  },
  {
    id: 'skadi-corrupting-heart',
    name: 'Skadi',
    fullName: 'Skadi the Corrupting Heart',
    mode: 'dark',
    swatches: ['#08151D', '#102B35', '#236C75', '#B94760', '#D66A7D', '#B9D3D2'],
    palette: { background: '#08151D', surface: '#102B35', secondary: '#B94760', accent: '#236C75', text: '#B9D3D2', accent2: '#D66A7D' },
    images: [
      bundled('hero-file', 'Skadi hero.png', skadiHero, focus(48, 24)),
      bundled('carousel-file', 'Skadi carasoul.png', skadiCarousel, focus(48, 40)),
      bundled('switcher-file', 'Skadi theme switcher.png', skadiSwitcher, focus(50, 30)),
    ],
    semesterArt: false,
    defaults: { hero: 'hero-file', carousel: 'carousel-file', switcher: 'switcher-file' },
    heroOverlay: 60,
  },
  {
    id: 'lexus-is-350',
    name: 'Lexus IS 350',
    mode: 'dark',
    swatches: ['#101317', '#252B32', '#56616C', '#80AFC5', '#D1D9DF'],
    palette: { background: '#101317', surface: '#252B32', secondary: '#56616C', accent: '#80AFC5', text: '#D1D9DF' },
    images: [
      bundled('hero-file', 'Lexus hero.png', lexusHero, { hero: { x: 50, y: 62, zoom: 1 } }),
      bundled('carousel-file', 'lexus carasoul.png', lexusCarousel, { carousel: { x: 50, y: 62, zoom: 1 }, hero: { x: 50, y: 62, zoom: 1 } }),
      bundled('switcher-file', 'Lexus theme switcher.png', lexusSwitcher, { switcher: { x: 55, y: 60, zoom: 1 }, hero: { x: 50, y: 65, zoom: 1 } }),
    ],
    semesterArt: false,
    defaults: { hero: 'hero-file', carousel: 'carousel-file', switcher: 'switcher-file' },
  },
  {
    id: 'amiya-furnaces-finale',
    name: 'Amiya',
    fullName: "Amiya — Furnace's Finale",
    mode: 'dark',
    swatches: ['#0B0D14', '#1B202C', '#C5A66A', '#765B75', '#E8E2D5'],
    palette: { background: '#0B0D14', surface: '#1B202C', secondary: '#765B75', accent: '#C5A66A', text: '#E8E2D5', accent2: '#765B75' },
    images: [
      bundled('hero-file', 'Amiya dark hero.png', amiyaHero, focus(48, 60)),
      bundled('carousel-file', 'Amiya dark Carasoul.png', amiyaCarousel, focus(60, 25)),
      bundled('switcher-file', 'Amiya dark theme swithcer.png', amiyaSwitcher, focus(52, 38)),
    ],
    semesterArt: false,
    defaults: { hero: 'hero-file', carousel: 'carousel-file', switcher: 'switcher-file' },
    heroOverlay: 70,
  },
]

export const DEFAULT_THEME_ID: Record<ThemeMode, ThemeId> = { light: 'shu', dark: 'silver-wolf' }

export const themesForMode = (mode: ThemeMode) => THEMES.filter((t) => t.mode === mode)
export const getTheme = (id: ThemeId | undefined): ThemeDef | undefined => THEMES.find((t) => t.id === id)

// ─── Image library ───────────────────────────────────────────────────────────

/**
 * User-uploaded images per theme. Filled by ThemeProvider from the interim
 * local-draft store (this browser only). A future Supabase Storage source
 * would populate the same cache — see src/lib/artworkUpload.ts.
 */
const customImages = new Map<ThemeId, ArtImage[]>()
export function setCustomImages(themeId: ThemeId, images: ArtImage[]) {
  customImages.set(themeId, images)
}
export function customImagesFor(themeId: ThemeId): ArtImage[] {
  return customImages.get(themeId) ?? []
}

export const libraryFor = (def: ThemeDef): ArtImage[] => [...def.images, ...customImagesFor(def.id)]

// ─── Resolution ──────────────────────────────────────────────────────────────

/** One slide in a theme's multi-image carousel collection. */
export interface CarouselItemOverride {
  imageId: string
  x?: number
  y?: number
  zoom?: number
}

/** User-adjusted values for one role of one theme. Anything undefined = bundled default. */
export interface RoleOverride {
  imageId?: string
  x?: number
  y?: number
  zoom?: number
  /** Hero only: overlay strength 0–100. */
  overlay?: number
  /** Carousel only: ordered collection of slides for this theme. */
  items?: CarouselItemOverride[]
}
export type ThemeArtOverrides = Partial<Record<ArtRole, RoleOverride>>

export interface ResolvedRole extends ArtFit {
  imageId: string
  src: string
  overlay: number
  /** True when the user changed anything for this role. */
  customized: boolean
  /** This theme's OWN bundled default for the role — what to show if `src` cannot load. */
  fallbackSrc: string
}

export interface ResolvedCarouselSlide extends ArtFit {
  imageId: string
  label: string
  src: string
  kind: 'bundled' | 'custom'
  fallbackSrc: string
}

export interface ResolvedCarousel {
  slides: ResolvedCarouselSlide[]
  customized: boolean
  fallbackSrc: string
}

function defaultFitFor(def: ThemeDef, role: ArtRole, img: ArtImage): ArtFit {
  if (def.semesterArt && role === 'hero') return { x: 50, y: heroFocusY(img.src), zoom: 1 }
  return img.fit?.[role] ?? ROLE_FIT[role]
}

/** Bundled default carousel collection: semester set for Shu/Silver Wolf, single carousel image for others. */
export function defaultCarouselImages(def: ThemeDef, semesterId: string | undefined): ArtImage[] {
  if (def.semesterArt) {
    const srcs = resolveSemesterArtwork(semesterId, def.mode).carousel
    const matched = srcs.map((src) => def.images.find((i) => i.src === src)).filter((i): i is ArtImage => !!i)
    if (matched.length > 0) return matched
  }
  const first = def.images.find((i) => i.id === def.defaults.carousel) ?? def.images[0]
  return [first]
}

/** Image used by default for a role (semester-driven for the original themes). */
function defaultImageFor(def: ThemeDef, role: ArtRole, semesterId: string | undefined): ArtImage {
  const lib = libraryFor(def)
  if (def.semesterArt) {
    const art = resolveSemesterArtwork(semesterId, def.mode)
    const src = role === 'hero' ? art.hero : art.carousel[0]
    const hit = lib.find((i) => i.src === src)
    if (hit) return hit
  }
  return lib.find((i) => i.id === def.defaults[role]) ?? lib[0]
}

const num = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined

function cleanCarouselItems(raw: unknown, lib: ArtImage[]): CarouselItemOverride[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: CarouselItemOverride[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const imageId = typeof e.imageId === 'string' && e.imageId ? e.imageId : undefined
    if (!imageId || seen.has(imageId) || !lib.some((i) => i.id === imageId)) continue
    seen.add(imageId)
    out.push({
      imageId,
      x: num(e.x, 0, 100),
      y: num(e.y, 0, 100),
      zoom: num(e.zoom, 1, 3),
    })
  }
  return out
}

/** Drops malformed values from stored overrides so bad localStorage data can never break a role. */
function cleanOverride(ov: unknown): RoleOverride | undefined {
  if (!ov || typeof ov !== 'object') return undefined
  const o = ov as Record<string, unknown>
  return {
    imageId: typeof o.imageId === 'string' && o.imageId ? o.imageId : undefined,
    x: num(o.x, 0, 100),
    y: num(o.y, 0, 100),
    zoom: num(o.zoom, 1, 3),
    overlay: num(o.overlay, 0, 100),
  }
}

/**
 * Resolves the full ordered carousel slide collection for a theme.
 * Preserves Shu / Silver Wolf semester carousels by default, starts other themes
 * with their single bundled carousel image, and upgrades legacy single-image overrides.
 */
export function resolveCarousel(
  def: ThemeDef,
  semesterId: string | undefined,
  rawOv?: RoleOverride,
): ResolvedCarousel {
  const lib = libraryFor(def)
  const defaults = defaultCarouselImages(def, semesterId)
  const fallbackSrc = defaults[0].src
  const toSlide = (img: ArtImage, fitOv?: { x?: number; y?: number; zoom?: number }): ResolvedCarouselSlide => {
    const fit = defaultFitFor(def, 'carousel', img)
    return {
      imageId: img.id,
      label: img.label,
      src: img.src,
      kind: img.kind,
      x: fitOv?.x ?? fit.x,
      y: fitOv?.y ?? fit.y,
      zoom: fitOv?.zoom ?? fit.zoom,
      fallbackSrc,
    }
  }

  if (rawOv && typeof rawOv === 'object' && Array.isArray((rawOv as RoleOverride).items)) {
    const items = cleanCarouselItems((rawOv as RoleOverride).items, lib)
    if (items.length > 0) {
      return {
        slides: items.map((it) => toSlide(lib.find((i) => i.id === it.imageId)!, it)),
        customized: true,
        fallbackSrc,
      }
    }
  }

  // Legacy single-image override compatibility
  const ov = cleanOverride(rawOv)
  const chosen = ov?.imageId ? lib.find((i) => i.id === ov.imageId) : undefined
  const hasFit = ov?.x !== undefined || ov?.y !== undefined || ov?.zoom !== undefined
  if (chosen || hasFit) {
    if (def.semesterArt) {
      const ordered = chosen ? [chosen, ...defaults.filter((d) => d.id !== chosen.id)] : defaults
      return {
        slides: ordered.map((img, idx) => toSlide(img, idx === 0 ? ov : undefined)),
        customized: true,
        fallbackSrc,
      }
    }
    return {
      slides: [toSlide(chosen ?? defaults[0], ov)],
      customized: true,
      fallbackSrc,
    }
  }

  return {
    slides: defaults.map((img) => toSlide(img)),
    customized: false,
    fallbackSrc,
  }
}

/**
 * Resolution order:
 *  1. a valid image the user chose (bundled library or their own upload) for this theme + role
 *  2. otherwise this theme's own bundled default for the role.
 * A stale override (image no longer exists) is ignored, along with the crop that belonged to it.
 */
export function resolveRole(
  def: ThemeDef,
  role: ArtRole,
  semesterId: string | undefined,
  rawOv?: RoleOverride,
): ResolvedRole {
  if (role === 'carousel') {
    const car = resolveCarousel(def, semesterId, rawOv)
    const first = car.slides[0]
    return {
      imageId: first.imageId,
      src: first.src,
      x: first.x,
      y: first.y,
      zoom: first.zoom,
      overlay: def.heroOverlay ?? DEFAULT_OVERLAY,
      customized: car.customized,
      fallbackSrc: car.fallbackSrc,
    }
  }
  const lib = libraryFor(def)
  let ov = cleanOverride(rawOv)
  const chosen = ov?.imageId ? lib.find((i) => i.id === ov!.imageId) : undefined
  if (ov?.imageId && !chosen) ov = { overlay: ov.overlay } // stale image id → back to defaults
  const base = defaultImageFor(def, role, semesterId)
  const img = chosen ?? base
  const fit = defaultFitFor(def, role, img)
  return {
    imageId: img.id,
    src: img.src,
    x: ov?.x ?? fit.x,
    y: ov?.y ?? fit.y,
    zoom: ov?.zoom ?? fit.zoom,
    overlay: ov?.overlay ?? def.heroOverlay ?? DEFAULT_OVERLAY,
    customized: !!ov && Object.values(ov).some((v) => v !== undefined),
    fallbackSrc: base.src,
  }
}

/** Carousel source list derived from the theme's resolved carousel slides. */
export function resolveCarouselSources(
  def: ThemeDef,
  semesterId: string | undefined,
  ov?: RoleOverride,
): string[] {
  return resolveCarousel(def, semesterId, ov).slides.map((s) => s.src)
}

// ─── Style helpers ───────────────────────────────────────────────────────────

export function artStyle(fit: ArtFit): CSSProperties {
  return {
    objectPosition: `${fit.x}% ${fit.y}%`,
    transform: fit.zoom === 1 ? undefined : `scale(${fit.zoom})`,
    transformOrigin: `${fit.x}% ${fit.y}%`,
  }
}

/** Left-to-right hero scrim; strength 50 matches the original gradient. */
export function heroOverlayBackground(strength: number): string {
  const k = strength / DEFAULT_OVERLAY
  const a = Math.min(100, Math.round(80 * k))
  const b = Math.min(100, Math.round(45 * k))
  return `linear-gradient(to right, color-mix(in srgb, var(--color-secondary) ${a}%, transparent), color-mix(in srgb, var(--color-secondary) ${b}%, transparent), transparent)`
}
