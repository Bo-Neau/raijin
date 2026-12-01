// ============================================================================
// RAIJIN — App.tsx (enhanced storm)
// Drop this in over src/App.tsx in the Vite repo. It layers on top of the
// existing frame-swap mechanism without changing the strike scheduler logic;
// the new effects subscribe to three CustomEvents dispatched on window:
//   • 'raijin:strike-start'  { peak, frame, ts }
//   • 'raijin:strike-peak'   { peak }                 — ~80ms after start
//   • 'raijin:strike-end'    { peak }                 — when bloom drops away
//
// Companion: append the CSS at the bottom of src/index.css.
// ============================================================================

import { useEffect, useRef, useState, useCallback } from 'react'
import './index.css'
import { Fog } from './components/ui/fog'
import { RainBackground } from './components/ui/rain'
import { StormClouds } from './components/ui/storm-clouds'
import raijinLogoPng from './assets/logo-1200.png'
import raijinLogoWebp from './assets/logo-1200.webp'

import s0j from './assets/hero/s0.jpg'; import s0w from './assets/hero/s0.webp'
import s1j from './assets/hero/s1.jpg'; import s1w from './assets/hero/s1.webp'
import s2j from './assets/hero/s2.jpg'; import s2w from './assets/hero/s2.webp'
import s3j from './assets/hero/s3.jpg'; import s3w from './assets/hero/s3.webp'
import s4j from './assets/hero/s4.jpg'; import s4w from './assets/hero/s4.webp'
import s5j from './assets/hero/s5.jpg'; import s5w from './assets/hero/s5.webp'
import s6j from './assets/hero/s6.jpg'; import s6w from './assets/hero/s6.webp'

const FRAMES: Array<{ jpg: string; webp: string }> = [
  { jpg: s0j, webp: s0w },
  { jpg: s1j, webp: s1w },
  { jpg: s2j, webp: s2w },
  { jpg: s3j, webp: s3w },
  { jpg: s4j, webp: s4w },
  { jpg: s5j, webp: s5w },
  { jpg: s6j, webp: s6w },
]

const REST_FRAME = 0
const STRIKE_FRAMES = [1, 2, 3, 4, 5, 6]

type Phase = 'rest' | 'flash' | 'peak' | 'hold' | 'fade' | 'after'

/**
 * ONE definition of "mobile", used by the hook, the plain helper, and the
 * matching @media block in index.css. These used to disagree: isMobile() was
 * `(max-width: 768px), (pointer: coarse)` while useIsMobile() was width-only.
 * The consequence was that a phone in landscape or a tablet (coarse pointer,
 * width > 768) mounted the FULL desktop effect stack — canvas rain and the
 * feDisplacementMap storm clouds — while simultaneously taking the mobile
 * code path elsewhere. The width cap keeps large touch-screen desktops on the
 * full experience; it is phones and tablets we want on the light path.
 *
 * Keep this string in sync with the MOBILE RASTER BUDGET block in index.css.
 */
const MOBILE_QUERY = '(max-width: 768px), (pointer: coarse) and (max-width: 1180px)'

/**
 * Effects tier.
 *
 * The atmospheric layers are sized in percentages of the viewport (fog is
 * 200%x140%, the cloud bands 120%x75%), so the pixel area they cover — and
 * therefore their cost — scales with viewport area x DPR^2. Measured, the
 * SVG-filtered area runs about 7.4x the viewport, which means:
 *
 *     1366x768  @1x  ->    7.8 Mpx
 *     1920x1080 @1x  ->   15.3 Mpx
 *     1440x900  @2x  ->   38.4 Mpx
 *     1728x1117 @2x  ->   57.1 Mpx
 *     2560x1440 @2x  ->  109.1 Mpx
 *
 * A 14x spread across ordinary desktops, which is why the same build is
 * smooth on one machine and not on the next. feTurbulence is per-pixel Perlin
 * noise and largely CPU-bound, so a fast GPU does not rescue the big screens.
 *
 * So the tier is chosen from the actual pixel budget rather than from a
 * device category. hardwareConcurrency/deviceMemory catch the other failure
 * mode: an old, weak machine on a small, low-DPI panel, which the pixel
 * count alone would wrongly call cheap.
 */
export type FxTier = 'full' | 'reduced' | 'minimal'

/** Above this many device pixels, the %-sized SVG layers stop being viable. */
const FX_FULL_MAX_DEVICE_PX = 3.5e6

function computeFxTier(): FxTier {
  if (typeof window === 'undefined') return 'full'
  if (window.matchMedia?.(MOBILE_QUERY).matches) return 'minimal'
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const devicePx = window.innerWidth * dpr * window.innerHeight * dpr
  const nav = navigator as Navigator & { deviceMemory?: number }
  const cores = nav.hardwareConcurrency || 8
  const memGB = nav.deviceMemory ?? 8 // Chromium-only; assume fine elsewhere
  if (devicePx > FX_FULL_MAX_DEVICE_PX || cores <= 4 || memGB <= 4) return 'reduced'
  return 'full'
}

/** Re-evaluates on resize and on moving the window between monitors. */
function useFxTier(): FxTier {
  const [tier, setTier] = useState<FxTier>(computeFxTier)
  useEffect(() => {
    let raf = 0
    const update = () => { raf = 0; setTier(computeFxTier()) }
    const onResize = () => { if (!raf) raf = requestAnimationFrame(update) }
    const mq = window.matchMedia(MOBILE_QUERY)
    window.addEventListener('resize', onResize, { passive: true })
    mq.addEventListener('change', update)
    return () => {
      window.removeEventListener('resize', onResize)
      mq.removeEventListener('change', update)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])
  return tier
}

/** React-friendly variant of isMobile() that updates on rotation/resize. */
function useIsMobile() {
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.(MOBILE_QUERY).matches,
  )
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY)
    const handler = (e: MediaQueryListEvent) => setMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return mobile
}

// ── Mobile nav — hamburger + full-screen drawer ─────────────────────────
type NavLink = { href: string; label: string }
function MobileNav({ links }: { links: NavLink[] }) {
  const [open, setOpen] = useState(false)

  // Lock body scroll while the drawer is open
  useEffect(() => {
    if (open) document.body.style.overflow = 'hidden'
    else document.body.style.overflow = ''
    return () => { document.body.style.overflow = '' }
  }, [open])

  // Escape closes the drawer
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        className="mobile-menu-toggle"
        aria-expanded={open}
        aria-controls="mobile-nav-drawer"
        aria-label={open ? 'Close menu' : 'Open menu'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`hamburger ${open ? 'open' : ''}`} aria-hidden>
          <span /><span /><span />
        </span>
      </button>

      <div
        id="mobile-nav-drawer"
        className={`mobile-nav-drawer ${open ? 'open' : ''}`}
        aria-hidden={!open}
      >
        <ul className="mobile-nav-links">
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href} onClick={() => setOpen(false)}>{l.label}</a>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

// ── FrameSequence (enhanced) ──────────────────────────────────────────────
function FrameSequence({ onFlashChange }: { onFlashChange?: (f: boolean) => void }) {
  const mobile = useIsMobile()

  /**
   * Warm the frames properly.
   *
   * The old approach rendered every frame into a hidden 1x1 `.frame-preload`
   * box, and on mobile tagged them `loading="lazy"`. Both halves were wrong:
   * lazy images inside a 1px, opacity:0, z-index:-1 box are not reliably
   * fetched at all (measured: 2 of the 7 frames never loaded), and an <img>
   * painted at 1x1 gives the browser no reason to keep a full-size decode.
   * So the scheduler would swap to a frame that had to be fetched and decoded
   * right then — a hitch in the middle of a strike.
   *
   * Decoding through Image.decode() instead guarantees both the fetch AND a
   * full-size decode, and holding the objects in a ref keeps them resident,
   * so a strike is a pure src swap with no decode on the critical path.
   */
  const warmRef = useRef<HTMLImageElement[]>([])
  useEffect(() => {
    let cancelled = false
    // Mirror what <picture> picks, so we warm the file the browser will use.
    let useWebp = true
    try {
      useWebp = document.createElement('canvas')
        .toDataURL('image/webp').startsWith('data:image/webp')
    } catch { useWebp = false }

    const wanted = [REST_FRAME, ...STRIKE_FRAMES]
    const imgs = wanted.map((i) => {
      const img = new Image()
      img.decoding = 'async'
      img.src = useWebp ? FRAMES[i].webp : FRAMES[i].jpg
      // decode() rejects if the image is replaced or the element is discarded;
      // nothing to do about it, and the <img> fallback still works.
      img.decode?.().catch(() => {})
      return img
    })
    if (!cancelled) warmRef.current = imgs
    return () => { cancelled = true; warmRef.current = [] }
  }, [])

  const [frameIdx, setFrameIdx] = useState(REST_FRAME)
  const [phase, setPhase] = useState<Phase>('rest')
  const [peak, setPeak] = useState(1.0)
  const [inView, setInView] = useState(true)
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])

  // Strike state → parent (so Fog still wires to the original "flashing" prop)
  const flashing = phase === 'flash' || phase === 'peak' || phase === 'hold'
  useEffect(() => { onFlashChange?.(flashing) }, [flashing, onFlashChange])

  // Pause scheduler when hero leaves viewport
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const el = document.querySelector('.section-hero')
    if (!el) return
    const obs = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.05 })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    if (!inView) return
    let cancelled = false
    // Handles are dropped from the list once they fire. Previously every
    // timeout was pushed and nothing was ever removed, so across a session
    // the array grew without bound (~7 entries per strike, forever) and
    // cleanup had to walk the whole history to cancel a handful of live ones.
    const queue = (ms: number, fn: () => void) => {
      const t = setTimeout(() => {
        timersRef.current = timersRef.current.filter((x) => x !== t)
        if (!cancelled) fn()
      }, ms)
      timersRef.current.push(t)
    }
    const pickStrike = () => STRIKE_FRAMES[Math.floor(Math.random() * STRIKE_FRAMES.length)]

    let isFirst = true
    const scheduleNext = () => {
      const restDelay = isFirst ? 900 : (2000 + Math.random() * 2000)
      isFirst = false
      queue(restDelay, () => {
        const peakValue = 1.125 + Math.random() * 0.315 // 10% dimmer
        const strikeFrame = pickStrike()
        setFrameIdx(strikeFrame)
        setPeak(peakValue)
        setPhase('flash')

        window.dispatchEvent(new CustomEvent('raijin:strike-start', {
          detail: { peak: peakValue, frame: strikeFrame, ts: performance.now() },
        }))

        queue(80, () => {
          setPhase('peak')
          window.dispatchEvent(new CustomEvent('raijin:strike-peak', { detail: { peak: peakValue } }))
        })

        // Mid-strike flicker
        const flickerCount = 2 + Math.floor(Math.random() * 2)
        let elapsed = 0
        for (let i = 1; i < flickerCount; i++) {
          const swapAt = elapsed + 90 + Math.random() * 50
          elapsed = swapAt
          queue(swapAt, () => setFrameIdx(pickStrike()))
        }

        queue(280, () => setPhase('hold'))
        const holdMs = elapsed + 1500 + Math.random() * 800
        queue(holdMs, () => {
          setPhase('fade')
          window.dispatchEvent(new CustomEvent('raijin:strike-end', { detail: { peak: peakValue } }))
          queue(400, () => setPhase('after'))
          queue(1700, () => {
            setFrameIdx(REST_FRAME)
            setPhase('rest')
            scheduleNext()
          })
        })
      })
    }
    scheduleNext()

    return () => {
      cancelled = true
      timersRef.current.forEach(clearTimeout)
      timersRef.current = []
    }
  }, [inView])

  /**
   * The strike is driven by OPACITY, not by `filter`.
   *
   * This used to animate `brightness()` from 0 to `peak` over 1500ms on two
   * full-bleed images — a shader pass across the whole viewport for a second
   * and a half, every few seconds, on the two largest layers on the page.
   * At rest the frame was `brightness(0)`, i.e. pure black against a black
   * page, which is exactly what `opacity: 0` gives for free. The grade
   * (contrast/desaturate) is now a static filter in CSS, rasterised once,
   * and the per-strike randomness rides on the final opacity instead.
   */
  const strikeOpacity = flashing ? Math.min(1, peak / 1.44) : 0

  const current = FRAMES[frameIdx]

  return (
    <>
      <div className={`frame-seq frame-seq-back ${flashing ? 'flashing' : ''} phase-${phase}`}>
        <div className={`parallax ${phase === 'peak' ? 'flinch' : ''}`}>
          <div className="camera-zoom">
            <picture>
              <source srcSet={current.webp} type="image/webp" />
              <img
                src={current.jpg}
                alt=""
                className="frame-seq-img"
                style={{ opacity: strikeOpacity }}
                decoding="async"
              />
            </picture>
          </div>
        </div>

        {/* Afterimage — duplicate frame, screen blend, holds 400ms then fades.
            Desktop only: it is a second full-viewport layer that blends and
            animates a filter on every strike, and it is visible for only a few
            hundred ms. On a phone that is sustained GPU work for a detail you
            barely register. */}
        {!mobile && (
          <div className="afterimage parallax">
            <picture>
              <source srcSet={current.webp} type="image/webp" />
              <img
                src={current.jpg}
                alt=""
                className="frame-seq-img"
                decoding="async"
              />
            </picture>
          </div>
        )}

        <div className="frame-seq-overlay" />

      </div>

      {/* Foreground "near clouds" — 1.08×, blurred, desat, sits BEHIND logo */}
      <div className="frame-seq frame-seq-fg">
        <picture>
          <source srcSet={current.webp} type="image/webp" />
          <img
            src={current.jpg}
            alt=""
            className="frame-seq-fg-img"
            /* Opacity only. The blur + saturate now live in CSS as a static
               filter, so this layer is rasterized once and merely composited
               at a new alpha on each strike — instead of re-running an 8px
               blur over 3.2 Mpx every time `brightness()` changed. */
            style={{ opacity: flashing ? Math.min(0.55, peak * 0.9 * 0.42) : 0 }}
            decoding="async"
          />
        </picture>
      </div>
    </>
  )
}

// ── Full-page lightning flash overlay ─────────────────────────────────────
function FlashOverlay() {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onStrike = (e: Event) => {
      const peak = (e as CustomEvent<{ peak: number }>).detail.peak
      el.classList.remove('flash-fire')
      void el.offsetWidth
      el.style.setProperty('--flash-peak', String(0.05 * Math.min(1.2, peak / 1.4)))
      el.classList.add('flash-fire')
    }
    window.addEventListener('raijin:strike-start', onStrike)
    return () => window.removeEventListener('raijin:strike-start', onStrike)
  }, [])
  return <div className="flash-overlay" ref={ref} aria-hidden />
}

// ── Cinematic logo reveal ─────────────────────────────────────────────────
function StormLogo({ className }: { className?: string }) {
  const [state, setState] = useState<'rest' | 'peak' | 'after'>('rest')
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const onStart = () => setState('peak')
    const onEnd = () => {
      setState('after')
      if (t) clearTimeout(t)
      t = setTimeout(() => setState('rest'), 1500)
    }
    window.addEventListener('raijin:strike-start', onStart)
    window.addEventListener('raijin:strike-end', onEnd)
    return () => {
      window.removeEventListener('raijin:strike-start', onStart)
      window.removeEventListener('raijin:strike-end', onEnd)
      if (t) clearTimeout(t)
    }
  }, [])
  return (
    <picture>
      <source srcSet={raijinLogoWebp} type="image/webp" />
      <img
        src={raijinLogoPng}
        alt="RAIJIN — 雷神"
        className={`${className ?? 'hero-logo-img'} logo-${state}`}
        decoding="async"
      />
    </picture>
  )
}

// ── Ambient atmosphere ────────────────────────────────────────────────────
function BreathingVignette() { return <div className="breathing-vignette" aria-hidden /> }

// ── Thunder engine (real sample) ──────────────────────────────────────────
import thunderUrl from './assets/thunder.mp3'
const LS_AUDIO = 'raijin:audio-on'

function ThunderEngine() {
  /**
   * Why the toggle was dead on some devices — five separate causes:
   *
   * 1. `available` was switched off for `isMobile()`, which since the
   *    breakpoint unification means every phone, tablet and touch laptop up
   *    to 1180px. Those devices rendered the DISABLED button, so the control
   *    could not be clicked at all.
   * 2. It was also switched off for `prefers-reduced-motion`, which killed
   *    audio on desktops where someone had that OS setting on. Reduced
   *    motion is a motion preference, not a silence preference; it now only
   *    affects the DEFAULT, and the toggle still works.
   * 3. The AudioContext was created in an effect reacting to `enabled`,
   *    i.e. outside the user gesture. Browsers start such a context
   *    `suspended` and reject `resume()` without a gesture. For a returning
   *    visitor whose preference came back from localStorage, the context was
   *    built at page load with no gesture anywhere near it — permanently
   *    suspended, permanently silent.
   * 4. The click handler deferred the resume with `setTimeout(..., 30)`.
   *    Safari requires `resume()` to be called synchronously inside the
   *    gesture handler, so the deferred call was rejected; and at +30ms the
   *    context often did not exist yet, because the effect that created it
   *    had not run. A race on top of a policy violation.
   * 5. The 634 KB sample only began downloading after enabling, with no
   *    feedback, so even when everything worked the first strikes were
   *    silent and the button looked broken.
   *
   * The fix: availability means "the browser has the API", nothing more. The
   * context is created and resumed synchronously inside the gesture, is
   * suspended rather than closed when muted (so the decoded buffer stays
   * valid and re-enabling is instant), and a returning visitor's context is
   * armed on their first interaction anywhere on the page.
   */
  const [enabled, setEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem(LS_AUDIO) === '1' } catch { return false }
  })
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(false)
  const ctxRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const bufferRef = useRef<AudioBuffer | null>(null)
  const loadingRef = useRef(false)

  const getAC = () =>
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext

  // Availability is API support. Nothing else.
  useEffect(() => { if (!getAC()) setAvailable(false) }, [])

  useEffect(() => {
    try { localStorage.setItem(LS_AUDIO, enabled ? '1' : '0') } catch { /* private mode */ }
  }, [enabled])

  /** Synchronous on purpose: must complete inside the user gesture. */
  const startAudio = useCallback((): AudioContext | null => {
    let ctx = ctxRef.current
    if (!ctx) {
      const AC = getAC()
      if (!AC) { setAvailable(false); return null }
      try { ctx = new AC() } catch { setAvailable(false); return null }
      ctxRef.current = ctx
      const master = ctx.createGain()
      master.gain.value = 0.85
      master.connect(ctx.destination)
      masterRef.current = master
    }
    // No await, no setTimeout — Safari drops the gesture otherwise.
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    return ctx
  }, [])

  const loadBuffer = useCallback((ctx: AudioContext) => {
    if (bufferRef.current || loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    fetch(thunderUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`thunder sample HTTP ${r.status}`)
        return r.arrayBuffer()
      })
      // Older Safari only supports the callback form of decodeAudioData.
      .then((ab) => new Promise<AudioBuffer>((resolve, reject) => {
        const maybe = ctx.decodeAudioData(ab, resolve, reject)
        if (maybe && typeof maybe.then === 'function') maybe.then(resolve, reject)
      }))
      .then((buf) => { bufferRef.current = buf })
      .catch((err) => { console.warn('Thunder sample failed to load:', err) })
      .finally(() => { loadingRef.current = false; setLoading(false) })
  }, [])

  // Returning visitor: the preference is remembered, but a context may only
  // be started by a gesture — so arm it on their first interaction anywhere.
  useEffect(() => {
    if (!enabled || !available) return
    if (ctxRef.current && ctxRef.current.state === 'running') return
    const arm = () => {
      const ctx = startAudio()
      if (ctx) loadBuffer(ctx)
      detach()
    }
    const detach = () => {
      window.removeEventListener('pointerdown', arm)
      window.removeEventListener('touchstart', arm)
      window.removeEventListener('keydown', arm)
    }
    window.addEventListener('pointerdown', arm)
    window.addEventListener('touchstart', arm)
    window.addEventListener('keydown', arm)
    return detach
  }, [enabled, available, startAudio, loadBuffer])

  // Close for real only when the component goes away.
  useEffect(() => () => {
    try { ctxRef.current?.close() } catch { /* already closed */ }
    ctxRef.current = null; masterRef.current = null
  }, [])

  const fireRumble = useCallback((peak: number) => {
    const ctx = ctxRef.current, master = masterRef.current, buf = bufferRef.current
    if (!ctx || !master || !buf || ctx.state !== 'running') return
    const now = ctx.currentTime
    const rate = 0.78 + Math.random() * 0.42
    const vol  = (0.55 + Math.random() * 0.45) * Math.min(1, peak / 1.4)
    const maxStart = Math.max(0, buf.duration - 1.6)
    const startOffset = Math.random() * maxStart * 0.4
    const playableDur = Math.max(0.5, (buf.duration - startOffset) / rate)

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = rate

    const env = ctx.createGain()
    const fadeIn = 0.04, fadeOut = 0.35
    env.gain.setValueAtTime(0.0001, now)
    env.gain.exponentialRampToValueAtTime(vol, now + fadeIn)
    env.gain.setValueAtTime(vol, now + playableDur - fadeOut)
    env.gain.exponentialRampToValueAtTime(0.001, now + playableDur)

    src.connect(env).connect(master)
    src.start(now, startOffset)
    src.stop(now + playableDur + 0.05)

    // Without this every strike left a GainNode wired into master forever.
    src.onended = () => {
      try { src.disconnect(); env.disconnect() } catch { /* already gone */ }
      src.onended = null
    }
  }, [])

  useEffect(() => {
    if (!enabled || !available) return
    const onStrike = (e: Event) => {
      const peak = (e as CustomEvent<{ peak: number }>).detail?.peak ?? 1.3
      fireRumble(peak)
    }
    window.addEventListener('raijin:strike-start', onStrike)
    return () => window.removeEventListener('raijin:strike-start', onStrike)
  }, [enabled, available, fireRumble])

  if (!available) {
    return (
      <button className="thunder-toggle disabled" disabled aria-label="Thunder unavailable">
        <SpeakerIcon muted />
        <span className="thunder-label">SILENT</span>
      </button>
    )
  }

  const toggle = () => {
    if (enabled) {
      setEnabled(false)
      ctxRef.current?.suspend().catch(() => {}) // keeps the decoded buffer
      return
    }
    const ctx = startAudio() // synchronous, inside the gesture
    if (!ctx) return
    loadBuffer(ctx)
    setEnabled(true)
  }

  const label = enabled ? (loading ? 'LOADING' : 'THUNDER') : 'SILENT'
  return (
    <button
      className={`thunder-toggle ${enabled ? 'on' : 'off'}`}
      aria-pressed={enabled}
      aria-busy={loading}
      aria-label={enabled ? 'Mute thunder' : 'Enable thunder'}
      onClick={toggle}
    >
      <SpeakerIcon muted={!enabled} />
      <span className="thunder-label">{label}</span>
    </button>
  )
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 22 22" fill="none" className={`speaker-icon ${muted ? 'muted' : ''}`} aria-hidden>
      <path d="M3 8.5 V13.5 H6 L11 17.5 V4.5 L6 8.5 Z" fill="currentColor"/>
      {!muted && <>
        <path d="M14 7.5 Q16 11 14 14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none"/>
        <path d="M16.5 5.5 Q19.5 11 16.5 16.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none"/>
      </>}
      {muted && <path d="M14 7 L20 16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none"/>}
    </svg>
  )
}

// ── Logo (nav / footer use original) ─────────────────────────────────────
function Logo({ className, alt = 'RAIJIN — 雷神' }: { className?: string; alt?: string }) {
  return (
    <picture>
      <source srcSet={raijinLogoWebp} type="image/webp" />
      <img src={raijinLogoPng} alt={alt} className={className} decoding="async" />
    </picture>
  )
}

// Social — update when the accounts are live.
const FACEBOOK_URL  = 'https://www.facebook.com/'
const INSTAGRAM_URL = 'https://www.instagram.com/'

function Marquee() {
  // Service categories, not brand slogans — how agencies actually use a ticker.
  // (Instrument: "Brand · Marketing · Product"; Ramotion: "Branding · Web
  //  design · UX design · Design systems · Web app development".)
  const items = ['BRAND IDENTITY','PRODUCT DESIGN','WEB DEVELOPMENT','DESIGN SYSTEMS','雷神','ECOMMERCE','AI INTEGRATION','GO-TO-MARKET','EST. MMXXVI']
  const list = [...items, ...items, ...items]
  return (
    <div className="marquee" aria-hidden="true">
      <div className="marquee-track">
        {list.map((t, i) => (
          <span key={i} className="marquee-item">
            <span className="marquee-text">{t}</span>
            <span className="marquee-dot">✦</span>
          </span>
        ))}
      </div>
    </div>
  )
}

// ── Reveal-on-scroll (Functional Fluidity + Kinetic Precision) ────────────
// Single IntersectionObserver shared across all .reveal nodes; once a node
// is past 12% visibility we flip .visible. Reveal-once (no thrash).
function useRevealObserver() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('.reveal')
    if (!('IntersectionObserver' in window)) {
      // Graceful degradation: just reveal everything
      els.forEach((el) => el.classList.add('visible'))
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('visible')
            io.unobserve(e.target)
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
}

// ── Services (editorial row layout) ───────────────────────────────────────
const SERVICES = [
  {
    n: '01',
    label: 'Brand, web & app',
    title: 'Product Design',
    body:
      'Identity systems, marketing sites, and end-to-end product UX. From blank page to shipped surface in 4–6 weeks.',
    deliverables: ['Brand & identity', 'Marketing site', 'Product UX'],
  },
  {
    n: '02',
    label: 'Frontend, infra, AI',
    title: 'Engineering',
    body:
      'Frontend, backend, and AI integration. Production-grade work from a team that has shipped at scale before.',
    deliverables: ['Frontend builds', 'Cloud + infra', 'AI integration'],
  },
  {
    n: '03',
    label: 'Vision, GTM, hiring',
    title: 'Strategy',
    body:
      'Product strategy, go-to-market, and team design. Fractional senior leadership for teams scaling fast.',
    deliverables: ['Fractional CTO', 'GTM strategy', 'Hiring + team design'],
  },
]

function Services() {
  return (
    <section className="section-services-v2" id="services">
      <header className="services-v2-header reveal">
        <div className="section-label" style={{ justifyContent: 'center' }}>What we do</div>
        <h2 className="section-heading-display">
          Three practices.<br />One outcome.
        </h2>
      </header>

      <div className="service-rows">
        {SERVICES.map((s, i) => (
          <article
            key={s.n}
            className="service-row reveal"
            style={{ transitionDelay: `${i * 90}ms` }}
          >
            <div className="service-row-num" aria-hidden>{s.n}</div>
            <div className="service-row-body">
              <div className="service-row-label">{s.label}</div>
              <h3 className="service-row-title">{s.title}</h3>
              <p className="service-row-desc">{s.body}</p>
              <ul className="service-row-list">
                {s.deliverables.map((d) => (
                  <li key={d}><span aria-hidden>—</span> {d}</li>
                ))}
              </ul>
            </div>
            <a className="service-row-link" href="#contact" aria-label={`Engage ${s.title}`}>
              <span>Engage</span>
              <span className="cta-arrow" aria-hidden>→</span>
            </a>
          </article>
        ))}
      </div>
    </section>
  )
}

// ── Selected Work — real work only, honest labeling ────────────────────
// One entry to start (Raijin itself). Adding more later = push another item
// to the array; the grid + link scaffolding already handles it.
const SELECTED_WORK = [
  {
    slug: 'manussa',
    kind: 'Fashion House',
    year: '2026',
    title: 'Manussa — Art You Can Wear',
    summary:
      'Editorial site for a Myanmar fashion house that translates paintings into wearable garments. Gallery-grade presentation for collections, artists, and the atelier.',
  },
  {
    slug: 'raijin',
    kind: 'Studio Brand',
    year: '2026',
    title: 'Raijin — Studio Identity & Site',
    summary:
      'Brand system, kanji wordmark, and interactive storm landing built end-to-end. The studio we launched with.',
  },
]

function SelectedWork() {
  return (
    <section className="section-work" id="work">
      <header className="work-header reveal">
        <div className="section-label" style={{ justifyContent: 'center' }}>Selected Work</div>
        <h2 className="section-heading-display">
          The proof<br />is in the shipping.
        </h2>
      </header>

      <div className="work-grid">
        {SELECTED_WORK.map((w, i) => (
          <a
            key={w.slug}
            href={`?work=${w.slug}`}
            className="work-card reveal"
            style={{ transitionDelay: `${i * 110}ms` }}
          >
            <div className="work-card-meta">
              <span className="work-card-kind">{w.kind}</span>
              <span className="work-card-year">{w.year}</span>
            </div>
            <h3 className="work-card-title">{w.title}</h3>
            <p className="work-card-summary">{w.summary}</p>
            <span className="work-card-link">
              <span>View case study</span>
              <span className="cta-arrow" aria-hidden>→</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}

// ── Practices — replaces the fake "how clients see us" testimonials ────
// Answers the question "How do you actually work?" — the second thing every
// serious prospect asks after "what do you do?"
function Practices() {
  const steps = [
    {
      n: '01',
      title: 'Intake',
      body: 'A 30-minute call. We ask about the problem, the deadline, and who owns the outcome. If we can help, we say so. If we can\'t, we say that too.',
    },
    {
      n: '02',
      title: 'Sprint',
      body: 'One or two focused sprints, 2–4 weeks each. Daily progress in a shared channel. No agency theatre — you see what we\'re building as we build it.',
    },
    {
      n: '03',
      title: 'Ship',
      body: 'We hand off a system, not a deliverable. Codebase, design tokens, and the doctrine to keep it moving after we\'ve left.',
    },
  ]
  return (
    <section className="section-practices" id="practices">
      <header className="practices-header reveal">
        <div className="section-label" style={{ justifyContent: 'center' }}>How We Work</div>
        <h2 className="section-heading-display">
          A cadence you can<br />actually plan around.
        </h2>
      </header>
      <ol className="practice-steps">
        {steps.map((s, i) => (
          <li key={s.n} className="practice-step reveal" style={{ transitionDelay: `${i * 110}ms` }}>
            <div className="practice-step-num">{s.n}</div>
            <h3 className="practice-step-title">{s.title}</h3>
            <p className="practice-step-body">{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

// CountUp — animates a number from 0 → target over `duration` ms with ease-out
// when the host element enters the viewport. Single IntersectionObserver per
// instance; fires once and disconnects.
function CountUp({
  to,
  duration = 1400,
  suffix = '',
  className = '',
}: { to: number; duration?: number; suffix?: string; className?: string }) {
  const [val, setVal] = useState(0)
  const ref = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) {
      setVal(to)
      return
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        io.disconnect()
        const start = performance.now()
        let raf = 0
        const tick = (t: number) => {
          const p = Math.min(1, (t - start) / duration)
          // ease-out cubic
          const eased = 1 - Math.pow(1 - p, 3)
          setVal(Math.round(to * eased))
          if (p < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
      },
      { threshold: 0.4 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [to, duration])

  return (
    <span ref={ref} className={className}>
      {val.toLocaleString()}{suffix}
    </span>
  )
}

// ── Scroll progress hairline (top of page) ─────────────────────────────
function ScrollProgress() {
  const [pct, setPct] = useState(0)
  useEffect(() => {
    let raf = 0
    // `scrollHeight` is cached, because reading it forces a synchronous
    // layout — doing that inside the scroll handler meant a forced reflow on
    // every scroll frame. It is re-measured by a ResizeObserver rather than
    // only at mount: at mount the hero is still collapsed (the `loaded` class
    // lands 40ms later) and reveal sections have not expanded, so the height
    // measured then is wrong and would stick.
    let max = 0
    const measure = () => {
      max = document.documentElement.scrollHeight - window.innerHeight
    }
    const update = () => {
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      setPct(p * 100)
      raf = 0
    }
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(update)
    }
    const remeasure = () => { measure(); onScroll() }
    remeasure()
    // Fires only when the document actually changes height (reveals, fonts,
    // images), not per frame.
    const ro = new ResizeObserver(remeasure)
    ro.observe(document.documentElement)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', remeasure, { passive: true })
    return () => {
      ro.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', remeasure)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])
  return (
    <div className="scroll-progress" aria-hidden>
      <div className="scroll-progress-fill" style={{ transform: `scaleX(${pct / 100})` }} />
    </div>
  )
}

function Stats() {
  return (
    <section className="stats-strip">
      <div className="stats-grid stats-grid-3">
        <div className="stat reveal">
          <div className="stat-num"><CountUp to={12} suffix="+" /></div>
          <div className="stat-label">Years in market</div>
        </div>
        <div className="stat-divider" />
        <div className="stat reveal" style={{ transitionDelay: '90ms' }}>
          <div className="stat-num"><CountUp to={120} suffix="+" /></div>
          <div className="stat-label">Products shipped</div>
        </div>
        <div className="stat-divider" />
        <div className="stat reveal" style={{ transitionDelay: '180ms' }}>
          <div className="stat-num">48<span>hr</span></div>
          <div className="stat-label">Response time</div>
        </div>
      </div>
    </section>
  )
}

// ── App ──────────────────────────────────────────────────────────────────
const NAV_LINKS: NavLink[] = [
  { href: '#about',    label: 'About' },
  { href: '#services', label: 'Services' },
  { href: '#work',     label: 'Work' },
  { href: '#contact',  label: 'Contact' },
]

export default function App() {
  const [loaded, setLoaded] = useState(false)
  const [isFlashing, setIsFlashing] = useState(false)
  const fx = useFxTier()
  useRevealObserver()
  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 40)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className={`site ${loaded ? 'loaded' : ''}`} data-fx={fx}>
      <div className="grain" aria-hidden />
      <ScrollProgress />

      {/* Full-page lightning flash overlay (5% peak, 80ms ramp, 600ms decay) */}
      <FlashOverlay />

      <nav className="site-nav">
        <a href="#" className="nav-logo" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
          <Logo className="nav-logo-img" alt="RAIJIN home" />
        </a>
        <ul className="nav-links">
          {NAV_LINKS.map((l) => (
            <li key={l.href}><a href={l.href}>{l.label}</a></li>
          ))}
        </ul>
        <MobileNav links={NAV_LINKS} />
      </nav>

      <section className="section-hero">
        <FrameSequence onFlashChange={setIsFlashing} />

        <Fog active={isFlashing} intensity={0.55} speed={1.2} />

        {/* Heavy atmospheric effects, gated on the measured pixel budget.
            StormClouds runs two feDisplacementMap filters over ~1.8x the
            viewport, so it is reserved for the 'full' tier. Fog stays mounted
            at every tier but switches to a gradient bloom below 'full' (see
            index.css) — it is the single most expensive layer, at ~5.6x the
            viewport of turbulence plus a 14-22px blur. */}
        {fx === 'full' && <StormClouds />}

        {fx !== 'minimal' && (
          <RainBackground
            // Fewer drops once the canvas is backing a large/high-DPI
            // surface: the per-frame clearRect alone scales with that area.
            intensity={fx === 'full' ? 260 : 150}
            speed={0.9}
            angle={10}
            color="rgba(174, 194, 224, 0.55)"
            dropSize={{ min: 0.8, max: 1.6 }}
            dropLength={{ min: 12, max: 24 }}
            className="rain-overlay"
          />
        )}

        <BreathingVignette />

        <div className="hero-content">
          <div className="hero-logo-wrap">
            <StormLogo />
          </div>
          <p className="hero-eyebrow-v2">雷神 · Design + Engineering</p>
          <p className="hero-value">The product partner for ambitious teams.</p>
          <p className="hero-subtitle">We help founders and Series-A teams ship products people remember.</p>
          <button className="hero-cta" onClick={() => document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' })}>
            <span>Start a project</span>
            <span className="cta-arrow" aria-hidden>→</span>
          </button>
        </div>
      </section>

      <div className="storm-divider" />

      <section className="section-about" id="about">
        <div className="about-grid">
          <div>
            <div className="section-label reveal">Our Origin</div>
            <h2 className="section-heading reveal" style={{ transitionDelay: '60ms' }}>
              Built to strike.<br />Not to pitch.
            </h2>
            <div className="section-body reveal" style={{ transitionDelay: '120ms' }}>
              <p>Raijin is the studio for teams who'd rather build than wait. We design and engineer products fast — without losing the discipline that makes them last.</p>
              <p>Brand. Product. Engineering. From blank page to shipped surface in weeks — not quarters.</p>
            </div>
            <ul className="about-principles reveal" style={{ transitionDelay: '200ms' }}>
              <li>
                <span className="principle-num">01</span>
                <span className="principle-text">Strike first. Speed is leverage.</span>
              </li>
              <li>
                <span className="principle-num">02</span>
                <span className="principle-text">Build doctrine, not features.</span>
              </li>
              <li>
                <span className="principle-num">03</span>
                <span className="principle-text">Every choice is a deletion.</span>
              </li>
            </ul>
          </div>
          <div className="about-side reveal" style={{ transitionDelay: '160ms' }}>
            <Logo className="about-logo-img" alt="" />
          </div>
        </div>
      </section>

      <Stats />
      <div className="storm-divider" />

      <Services />

      <div className="storm-divider" />

      <SelectedWork />

      <div className="storm-divider" />

      <Practices />

      <div className="storm-divider" />

      <section className="section-contact-v2" id="contact">
        <div className="contact-v2-inner">
          <div className="section-label reveal" style={{ justifyContent: 'center' }}>Summon the storm</div>
          <h2 className="contact-v2-heading reveal" style={{ transitionDelay: '90ms' }}>
            When you’re ready to<br />
            <em>call the thunder</em>,<br />
            we’re already moving.
          </h2>
          <p className="contact-v2-sub reveal" style={{ transitionDelay: '180ms' }}>
            Strategy intakes open this quarter · Engagements begin within 14 days
          </p>
          <div className="contact-v2-actions reveal" style={{ transitionDelay: '260ms' }}>
            <a className="cta-button-v2" href="mailto:hello@raijinstudio.co">
              <span>Start a project</span>
              <span className="cta-arrow" aria-hidden>→</span>
            </a>
            <a className="cta-link" href="mailto:hello@raijinstudio.co">hello@raijinstudio.co</a>
          </div>
        </div>
      </section>

      {/* Final horizon — the Peak-End beat. Quiet, declarative, ends with a single
          action. The last impression a visitor leaves with. */}
      <section className="section-horizon" aria-label="Final beat">
        <div className="horizon-line" aria-hidden />
        <div className="horizon-content reveal">
          <picture>
            <source srcSet={raijinLogoWebp} type="image/webp" />
            <img src={raijinLogoPng} alt="" className="horizon-logo-img" />
          </picture>
          <p className="horizon-line-text">When the storm is needed, you already know who to call.</p>
          <a className="horizon-link" href="mailto:hello@raijinstudio.co">
            <span>hello@raijinstudio.co</span>
            <span className="cta-arrow" aria-hidden>→</span>
          </a>
        </div>
        <div className="horizon-line" aria-hidden />
      </section>

      <Marquee />

      <footer className="site-footer">
        <div className="footer-grid">
          <div className="footer-col">
            <Logo className="footer-logo-img" alt="RAIJIN" />
            <p className="footer-tag">雷神 · Raijin Studio.<br />Design and engineering for ambitious teams.</p>
          </div>
          <div className="footer-col">
            <div className="footer-label">Navigate</div>
            <ul className="footer-links">
              <li><a href="#about">About</a></li>
              <li><a href="#services">Services</a></li>
              <li><a href="#work">Work</a></li>
              <li><a href="#contact">Contact</a></li>
            </ul>
          </div>
          <div className="footer-col">
            <div className="footer-label">Connect</div>
            <ul className="footer-links">
              <li><a href="mailto:hello@raijinstudio.co">hello@raijinstudio.co</a></li>
              <li><a href={FACEBOOK_URL} target="_blank" rel="noreferrer">Facebook</a></li>
              <li><a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">Instagram</a></li>
            </ul>
          </div>
          <div className="footer-col">
            <div className="footer-label">Legal</div>
            <ul className="footer-links">
              <li><a href="?page=privacy">Privacy</a></li>
              <li><a href="?page=terms">Terms</a></li>
              <li><a href="?page=imprint">Imprint</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© MMXXVI · RAIJIN</span>
          <span>Built under the storm.</span>
        </div>
      </footer>

      {/* Thunder toggle (Apple-style speaker, bottom-right) */}
      <ThunderEngine />
    </div>
  )
}
