import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui'
import { ArtworkImage } from './ArtworkImage'
import { ArtworkManager } from './ArtworkManager'
import { useTheme } from '../lib/theme'
import { artStyle } from '../data/themes'

/** Compact theme picker: lists only the active mode's collection (Light or Dark). */
export function ThemeSelector() {
  const { theme, themes, themeId, themeDef, setThemeId, resolveThemeRole, randomOnStart, setRandomOnStart } = useTheme()
  const [open, setOpen] = useState(false)
  const [manager, setManager] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Choose theme"
        className="flex items-center gap-1.5 px-2.5 h-10 md:h-auto md:py-1.5 rounded-md text-xs font-mono font-medium border border-border bg-card hover:bg-muted transition-all"
      >
        <span className="flex -space-x-1">
          {themeDef.swatches.slice(1, 4).map((c) => (
            <span key={c} className="w-3 h-3 rounded-full border border-card" style={{ background: c }} />
          ))}
        </span>
        <span className="text-muted-foreground hidden lg:inline max-w-[110px] truncate">{themeDef.name}</span>
        <Icon name="chevron-down" size={11} className="text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-[min(18rem,calc(100vw-1.5rem))] bg-card border border-border rounded-lg shadow-2xl z-50 overflow-y-auto max-h-[calc(100dvh-5rem)]">
          <p className="px-3 pt-2.5 pb-1.5 font-mono text-[9px] tracking-[0.22em] uppercase text-muted-foreground">
            {theme === 'dark' ? 'Dark themes' : 'Light themes'}
          </p>
          <ul role="listbox" aria-label="Themes" className="px-1.5 pb-1.5 space-y-1">
            {themes.map((t) => {
              const active = t.id === themeId
              const sw = resolveThemeRole(t.id, 'switcher')
              return (
                <li key={t.id}>
                  <button
                    role="option"
                    aria-selected={active}
                    title={t.fullName ?? t.name}
                    onClick={() => { setThemeId(t.id); setOpen(false) }}
                    className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md border text-left transition-colors ${
                      active ? 'border-accent/60 bg-accent/10' : 'border-transparent hover:bg-muted'
                    }`}
                  >
                    <span className="w-8 h-8 rounded overflow-hidden shrink-0 bg-muted">
                      <ArtworkImage src={sw.src} fallbackSrc={sw.fallbackSrc} label={`${t.id} switcher`} alt="" className="w-full h-full object-cover" style={artStyle(sw)} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-medium truncate">{t.name}</span>
                      <span className="flex items-center gap-1 mt-0.5">
                        {t.swatches.map((c) => (
                          <span key={c} className="w-3 h-3 rounded-full border border-foreground/15" style={{ background: c }} />
                        ))}
                      </span>
                    </span>
                    {active && <Icon name="check" size={14} className="text-accent shrink-0" />}
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="border-t border-border px-3 py-2 space-y-2">
            <label className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground cursor-pointer">
              <span>Random theme on new session</span>
              <input
                type="checkbox"
                checked={randomOnStart}
                onChange={(e) => setRandomOnStart(e.target.checked)}
                className="accent-[var(--color-accent)] w-3.5 h-3.5"
              />
            </label>
            <button
              onClick={() => { setOpen(false); setManager(true) }}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-border text-xs font-medium hover:bg-muted transition-colors"
            >
              <Icon name="layers" size={13} /> Manage artwork
            </button>
          </div>
        </div>
      )}

      <ArtworkManager open={manager} onClose={() => setManager(false)} />
    </div>
  )
}
