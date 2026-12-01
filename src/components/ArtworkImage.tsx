import { useEffect, useState } from 'react'

type Props = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string
  /** The owning theme's OWN bundled default for this role (never another theme's artwork). */
  fallbackSrc?: string
  /** Shown in the console if loading fails, e.g. "bmw-ix hero". */
  label?: string
}

// 1×1 transparent GIF: a failed image leaves the parent's background, not someone else's artwork.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

type Stage = 'primary' | 'retry' | 'fallback' | 'blank'

/**
 * <img> with a safe failure chain:
 *   src → one cache-busted retry → the theme's own bundled default → blank.
 * It never substitutes another theme's artwork, and the chain resets whenever src changes.
 */
export function ArtworkImage({ src, fallbackSrc, label, alt = '', onError, ...rest }: Props) {
  const [stage, setStage] = useState<Stage>('primary')
  useEffect(() => setStage('primary'), [src, fallbackSrc])

  const retrySrc = src.startsWith('blob:') || src.startsWith('data:') ? src : `${src}${src.includes('?') ? '&' : '?'}retry=1`
  const shown =
    stage === 'primary' ? src
    : stage === 'retry' ? retrySrc
    : stage === 'fallback' ? (fallbackSrc as string)
    : BLANK

  return (
    <img
      {...rest}
      alt={alt}
      src={shown}
      onError={(e) => {
        console.error(`[artwork] failed to load ${label ?? 'image'} (${stage}): ${shown}`)
        setStage((s) => {
          if (s === 'primary' && retrySrc !== src) return 'retry'
          if ((s === 'primary' || s === 'retry') && fallbackSrc && fallbackSrc !== src) return 'fallback'
          return 'blank'
        })
        onError?.(e)
      }}
    />
  )
}
