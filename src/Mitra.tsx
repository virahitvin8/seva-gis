import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type React from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { mitraDp } from './assets/brand'
import { useI18n } from './lib/i18n'

export type TourStep = {
  sel: string
  title: string
  body: string
  titleKey?: string
  bodyKey?: string
  action?: () => void
  mode: 'lite' | 'pro'
}

function revealAndScroll(sel?: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('seva-tour-reveal', { detail: sel || '*' }))
  }
  if (!sel || typeof document === 'undefined') return
  const selectors = sel.split(',').map(s => s.trim()).filter(Boolean)
  for (const s of selectors) {
    const el = document.querySelector<HTMLElement>(s)
    if (el && typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } catch {
        el.scrollIntoView()
      }
      break
    }
  }
}

export const ALL_STEPS: TourStep[] = [
  // Lite / Mobile App Steps
  {
    mode: 'lite',
    sel: '[data-tour="lite-menu"]',
    title: 'Field Menu (Three Lines)',
    body: 'Open the three-line menu anytime to pick your farm, mark field boundaries with GPS, plan water or borewells, and create reports.',
    action: () => { try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch {} },
  },
  {
    mode: 'lite',
    sel: '[data-tour="lite-aoi-banner"]',
    title: 'Selected Field & Health Score',
    body: "See today's weather, overall plant vigor out of 100, and NAVI's plain-language tip for this exact area of interest.",
    action: () => revealAndScroll('[data-tour="lite-aoi-banner"]'),
  },
  {
    mode: 'lite',
    sel: '[data-tour="lite-map"]',
    title: 'Map & Layer Checkboxes',
    body: 'Switch tick boxes on or off for Plant Health, Water & Moisture, Land Cover, Soil, and Slope. Record walking GPS corners or pins live.',
    action: () => revealAndScroll('[data-tour="lite-map"]'),
  },
  {
    mode: 'lite',
    sel: '[data-tour="lite-metrics"]',
    title: 'Tap (i) to Check Data Sources',
    body: 'Every number shows its exact satellite capture date, formula, and open data source when you tap the (i) info button.',
    action: () => revealAndScroll('[data-tour="lite-metrics"]'),
  },
  {
    mode: 'lite',
    sel: '[data-tour="lite-report-btn"]',
    title: 'Simplified Field Report',
    body: 'Generate a clean visual summary with your area map, waypoints, time-lapse comparison, and share via Email, WhatsApp, or SMS.',
    action: () => revealAndScroll('[data-tour="lite-report-btn"]'),
  },
  {
    mode: 'lite',
    sel: '[data-tour="lite-signout"], .profile .logout, .profile',
    title: 'Language & Safe Sign Out',
    body: 'Switch between English, Hindi, or Telugu anytime, or sign out securely. Your fields remain stored privately on this device.',
    action: () => revealAndScroll('[data-tour="lite-signout"], .profile'),
  },

  // Pro / Website Advanced Workbench Steps (strictly unique data-tour-id targets)
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-nav"], .topbar .breadcrumb',
    title: 'Your menu & workspace',
    body: 'Overview takes you to the top, My farms to your field boundaries, Crop journal to your seasonal logs, Alerts to stressed parcels, and Reports to printable summaries.',
    action: () => { try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch {} },
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-add-area"]',
    title: 'Add a field boundary',
    body: 'Draw an area of interest on the satellite basemap, walk its boundary with mobile GPS, enter coordinates, or upload GeoJSON, KML, GPX, WKT, or Shapefiles.',
    action: () => revealAndScroll('[data-tour-id="pro-add-area"]'),
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-map"]',
    title: 'The live satellite map',
    body: 'Explore 10 m Sentinel-2 imagery with layer ticks, boundary editing, and precision terrain overlays.',
    action: () => revealAndScroll('[data-tour-id="pro-map"]'),
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-live-accuracy"], .live-accuracy-badge',
    titleKey: 'tour.pro.accuracy.title',
    bodyKey: 'tour.pro.accuracy.body',
    title: 'Live Observation Quality %',
    body: 'Displays estimated Sentinel-2 scene quality based on cloud cover and pass recency, with Sentinel-1 radar pass status under Expert details.',
    action: () => revealAndScroll('[data-tour-id="pro-live-accuracy"], .live-accuracy-badge'),
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-intelligence"]',
    titleKey: 'tour.pro.intel.title',
    bodyKey: 'tour.pro.intel.body',
    title: 'AOI Condition & Weather Cards',
    body: 'Live Sentinel-2 Area of Interest Condition (/100 score + NDVI), moisture signals, past & forecast rainfall, and soil properties.',
    action: () => revealAndScroll('[data-tour-id="pro-intelligence"]'),
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-research-lab"], [data-tour-id="pro-analysis-lab"]',
    titleKey: 'tour.pro.lab.title',
    bodyKey: 'tour.pro.lab.body',
    title: 'Research Lab Drawer',
    body: 'Open this progressive-disclosure drawer for GEE Cartographic Studio (LULC & Habitat maps), Spectral Indices, and Zonal Distributions.',
    action: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('seva-open-research-lab'))
        window.dispatchEvent(new CustomEvent('seva-set-lab-tab', { detail: 'map' }))
      }
      revealAndScroll('[data-tour-id="pro-research-lab"], [data-tour-id="pro-analysis-lab"]')
    },
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-report-btn"]',
    title: 'Field reports & sharing',
    body: 'Generate structured reports in English, Hindi, or Telugu with boundary maps, waypoints, and comparisons.',
    action: () => revealAndScroll('[data-tour-id="pro-report-btn"]'),
  },
  {
    mode: 'pro',
    sel: '[data-tour-id="pro-navi-guide"], [data-tour-id="pro-signout"]',
    title: 'NAVI Guide & Signing Out',
    body: 'Reopen this NAVI Field Guide anytime from the bottom menu beside Sign out. Your boundaries stay saved privately on your device.',
    action: () => revealAndScroll('[data-tour-id="pro-navi-guide"], [data-tour-id="pro-signout"]'),
  },
]

export function resolveActiveSteps(): TourStep[] {
  if (typeof document !== 'undefined' && document.getElementById('lite-shell-root')) {
    return ALL_STEPS.filter(s => s.mode === 'lite')
  }
  return ALL_STEPS.filter(s => s.mode === 'pro')
}

type Rect = { x: number; y: number; w: number; h: number }

function findVisibleTarget(sel: string): HTMLElement | null {
  if (typeof document === 'undefined' || !sel) return null
  const selectors = sel.split(',').map(s => s.trim()).filter(Boolean)
  for (const s of selectors) {
    const found = document.querySelector<HTMLElement>(s)
    if (!found) continue
    const r = found.getBoundingClientRect()
    if ((found.offsetWidth > 0 && found.offsetHeight > 0) || (r.width > 0 && r.height > 0)) {
      return found
    }
  }
  return null
}

function useTarget(step: TourStep | undefined, stepIdx: number) {
  const sel = step?.sel ?? null
  const [rect, setRect] = useState<Rect | null>(null)
  const scrollAttemptsRef = useRef<number>(0)

  const measure = useCallback((canScroll = false) => {
    if (!sel) {
      setRect(null)
      return false
    }
    const el = findVisibleTarget(sel)
    if (!el) {
      setRect(null)
      return false
    }
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768
    let r = el.getBoundingClientRect()
    const isOffscreen = !(r.top <= 48 && r.bottom >= vh - 48) && (r.bottom < 48 || r.top > vh - 48)
    if (canScroll && (scrollAttemptsRef.current === 0 || (isOffscreen && scrollAttemptsRef.current < 4))) {
      scrollAttemptsRef.current += 1
      if (typeof el.scrollIntoView === 'function') {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        } catch {
          el.scrollIntoView()
        }
      }
      r = el.getBoundingClientRect()
    }
    if (r.width === 0 || r.height === 0) {
      setRect(null)
      return false
    }
    setRect({ x: r.left, y: r.top, w: r.width, h: r.height })
    return true
  }, [sel])

  useLayoutEffect(() => {
    if (!sel || !step) return
    scrollAttemptsRef.current = 0
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('seva-tour-reveal', { detail: sel }))
    }
    if (step.action) step.action()

    measure(true)
    const timers = [80, 200, 420, 750, 1100].map(ms => setTimeout(() => measure(true), ms))

    let observer: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
      observer = new MutationObserver(() => {
        measure(scrollAttemptsRef.current === 0)
      })
      observer.observe(document.body, { childList: true, subtree: true })
    }

    const onScrollOrResize = () => measure(false)
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', onScrollOrResize, { passive: true })
      window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true })
    }

    return () => {
      timers.forEach(clearTimeout)
      observer?.disconnect()
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onScrollOrResize)
        window.removeEventListener('scroll', onScrollOrResize, true)
      }
    }
  }, [sel, step, stepIdx, measure])

  return rect
}

export function MitraAvatar({ size = 38 }: { size?: number }) {
  return <span className="mi-av" style={{ width: size, height: size }} aria-hidden="true"><img src={mitraDp} alt="" width={size} height={size} draggable={false} /></span>
}

function Tour({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const [steps] = useState<TourStep[]>(resolveActiveSteps)
  const [i, setI] = useState(0)
  const step = steps[i] || steps[0]
  const rect = useTarget(step, i)

  const finishAndPersist = useCallback(() => {
    try {
      localStorage.setItem('seva-mitra-choice', 'done')
      sessionStorage.setItem('seva-mitra-choice', 'done')
    } catch {}
    onClose()
  }, [onClose])

  const next = useCallback((e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    if (!steps.length || i >= steps.length - 1) {
      finishAndPersist()
    } else {
      setI(v => Math.min(steps.length - 1, v + 1))
    }
  }, [i, steps.length, finishAndPersist])

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        finishAndPersist()
      }
      if (e.key === 'ArrowRight') next()
      if (e.key === 'ArrowLeft') setI(v => Math.max(0, v - 1))
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [finishAndPersist, next])

  const pop = useRef<HTMLDivElement>(null)
  const [ph, setPh] = useState(220)

  useLayoutEffect(() => {
    if (pop.current) setPh(pop.current.offsetHeight || 220)
  }, [i, rect])

  if (!step) return null

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768
  const pad = 10
  const W = Math.min(360, Math.max(260, vw - 28))
  let left = vw / 2 - W / 2
  let top = vh / 2 - 110

  if (rect) {
    const isSidebar = rect.x < 340 && (rect.x + rect.w) < 420
    if (isSidebar && rect.x + rect.w + pad + 16 + W < vw) {
      left = rect.x + rect.w + pad + 16
      top = Math.max(14, Math.min(vh - ph - 14, rect.y + 10))
    } else {
      left = Math.min(Math.max(14, rect.x + rect.w / 2 - W / 2), vw - W - 14)
      const below = rect.y + rect.h + pad + 14
      const above = rect.y - pad - 14 - ph
      if (below + ph < vh - 14) {
        top = below
      } else if (above > 14) {
        top = above
      } else {
        top = Math.max(14, Math.min(vh - ph - 14, vh / 2 - ph / 2))
      }
    }
  }

  const handleSkipAll = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    finishAndPersist()
  }

  const handleSkipStep = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    next()
  }

  return (
    <div className="mi-tour" role="dialog" aria-modal="true" aria-label="SEVA.GIS quick tour">
      {rect ? (
        <div
          className="mi-spot"
          style={{
            left: Math.max(4, rect.x - pad),
            top: Math.max(4, rect.y - pad),
            width: Math.max(24, rect.w + pad * 2),
            height: Math.max(24, rect.h + pad * 2),
          }}
        />
      ) : (
        <div className="mi-dim" />
      )}
      <div
        className="mi-pop modal-card-white"
        ref={pop}
        style={{ left, top, width: W, background: '#ffffff', color: '#0f172a' }}
        onClick={e => e.stopPropagation()}
      >
        <header>
          <MitraAvatar size={30} />
          <b>NAVI</b>
          <span>{i + 1} / {steps.length}</span>
          <button type="button" aria-label={t('tour.close', 'Close tour')} onClick={handleSkipAll}>
            <X size={15} />
          </button>
        </header>
        <h4>{step.titleKey ? t(step.titleKey, step.title) : step.title}</h4>
        <p>{step.bodyKey ? t(step.bodyKey, step.body) : step.body}</p>
        <div className="mi-dots">
          {steps.map((_, k) => (
            <button type="button" key={k} aria-label={`Step ${k + 1}`} className={k === i ? 'on' : ''} onClick={() => setI(k)} />
          ))}
        </div>
        <footer style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 }}>
          <button
            type="button"
            className="mi-ghost"
            style={{ background: '#f1f5f9', border: '1.5px solid #cbd5e1', color: '#334155', fontWeight: 700, padding: '7px 12px', borderRadius: 8 }}
            onClick={handleSkipAll}
          >
            {t('tour.skipAll', 'Skip all')}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="mi-ghost"
              style={{ padding: '7px 10px', borderRadius: 8 }}
              onClick={handleSkipStep}
            >
              {t('tour.skipStep', 'Skip step')}
            </button>
            <button
              type="button"
              className="mi-ghost"
              disabled={i === 0}
              onClick={() => setI(v => Math.max(0, v - 1))}
              aria-label={t('tour.back', 'Back')}
              style={{ padding: '7px 8px', borderRadius: 8 }}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="mi-go"
              onClick={next}
              style={{ background: '#10b981', borderColor: '#10b981', color: '#fff', fontWeight: 700, padding: '7px 14px', borderRadius: 8 }}
            >
              {i >= steps.length - 1 ? t('tour.finish', 'Finish') : t('tour.next', 'Next')}
              <ChevronRight size={15} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}

export function MitraGuide({ name, guest }: { name: string; guest: boolean }) {
  const [state, setState] = useState<'ask' | 'tour' | 'off'>(() => {
    try {
      const choice = localStorage.getItem('seva-mitra-choice') || sessionStorage.getItem('seva-mitra-choice')
      if (choice === 'done') return 'off'
    } catch {}
    return 'ask'
  })

  const handleSkip = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    try {
      localStorage.setItem('seva-mitra-choice', 'done')
      sessionStorage.setItem('seva-mitra-choice', 'done')
    } catch {}
    setState('off')
  }

  const handleTour = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    try {
      localStorage.setItem('seva-mitra-choice', 'done')
      sessionStorage.setItem('seva-mitra-choice', 'done')
    } catch {}
    setState('tour')
  }

  const handleCloseTour = useCallback(() => {
    try {
      localStorage.setItem('seva-mitra-choice', 'done')
      sessionStorage.setItem('seva-mitra-choice', 'done')
    } catch {}
    try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch {}
    setState('off')
  }, [])

  useEffect(() => {
    const open = () => setState('tour')
    const close = () => setState('off')
    window.addEventListener('seva-tour', open)
    window.addEventListener('seva-tour-close', close)
    return () => {
      window.removeEventListener('seva-tour', open)
      window.removeEventListener('seva-tour-close', close)
    }
  }, [])

  useEffect(() => {
    if (state !== 'ask') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleSkip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state])

  if (state === 'tour') return <Tour onClose={handleCloseTour} />
  const who = guest ? 'there' : name.split(' ')[0]
  return <>
    {state === 'ask' && (
      <div className="mi-ask-backdrop" role="dialog" aria-modal="true" aria-label="NAVI Quick Tour" onClick={handleSkip}>
        <aside className="mi-ask-card modal-card-white" style={{ background: '#ffffff', color: '#0f172a' }} onClick={e => e.stopPropagation()}>
          <div className="mi-ask-avatar-wrap">
            <MitraAvatar size={52} />
            <span className="mi-ask-badge">NAVI Agritech Assistant</span>
          </div>
          <div className="mi-ask-content">
            <h3>Welcome to SEVA·GIS, {who}!</h3>
            <p>
              Your open-access precision agriculture &amp; satellite GIS portal is ready. Would you like a 60-second interactive tour of your farm tools, 10m Sentinel-2 layers, and crop analytics?
            </p>
            <div className="mi-ask-chips">
              <span>🛰️ Sentinel-2 10m</span>
              <span>🌱 14 Spectral Indices</span>
              <span>🚜 Swath Robotics</span>
            </div>
            <div className="mi-ask-row">
              <button type="button" className="mi-ask-btn-continue" onClick={handleTour}>
                Continue Quick Tour with NAVI →
              </button>
              <button type="button" className="mi-ask-btn-skip" onClick={handleSkip}>
                Skip all · Explore on my own
              </button>
            </div>
            <small className="mi-ask-footnote">Your choice is remembered. You can reopen NAVI anytime from the bottom menu beside Sign out.</small>
          </div>
        </aside>
      </div>
    )}
  </>
}

export function MitraBye() {
  const [show, setShow] = useState(true)
  useEffect(() => { const t = setTimeout(() => { setShow(false); sessionStorage.removeItem('seva-bye') }, 5000); return () => clearTimeout(t) }, [])
  if (!show) return null
  return <div className="mi-bye" role="status"><MitraAvatar size={30} /><div><b>NAVI:</b><p>Happy mapping! Come back anytime. 🌍</p></div></div>
}
