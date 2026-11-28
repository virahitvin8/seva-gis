import { useEffect, useMemo, useRef } from 'react'
import { Compass, Droplets, HardDrive, Mountain, ShieldCheck, Sprout } from 'lucide-react'
import { useI18n } from '../lib/i18n'
import {
  CLOCKWISE_INTERVAL_MS,
  SHOWCASE_DISCIPLINES,
  computeAtomParticlePoint,
  createAtomParticles,
  getClockwiseNodePosition,
  useClockwiseEngine,
  type ShowcaseDisciplineId,
} from '../useClockwiseEngine'

const DISCIPLINE_ICONS: Record<ShowcaseDisciplineId, typeof Sprout> = {
  agri: Sprout,
  hydro: Droplets,
  terrain: Mountain,
  geology: Compass,
  hazard: ShieldCheck,
  vault: HardDrive,
}

const LOGICAL_WIDTH = 380
const LOGICAL_HEIGHT = 350
const ORBIT_RADIUS = 114
const NODE_RADIUS = 28
const TRANSITION_MS = 1750

export default function ClockwiseParticleShowcase() {
  const { t } = useI18n()
  const dial = useClockwiseEngine('seva-clockwise-showcase', SHOWCASE_DISCIPLINES.length, {
    intervalMs: CLOCKWISE_INTERVAL_MS,
  })

  const activeIndex = dial.step % SHOWCASE_DISCIPLINES.length
  const activeDiscipline = SHOWCASE_DISCIPLINES[activeIndex] || SHOWCASE_DISCIPLINES[0]
  const ActiveIcon = DISCIPLINE_ICONS[activeDiscipline.id]

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const particles = useMemo(() => createAtomParticles(64), [])
  const prevStepRef = useRef<number>(activeIndex)
  const stepStartRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0)
  const transitionRef = useRef<{
    fromStep: number
    toStep: number
    startTime: number
  }>({
    fromStep: activeIndex,
    toStep: activeIndex,
    startTime: typeof performance !== 'undefined' ? performance.now() - TRANSITION_MS : 0,
  })

  useEffect(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : 0
    stepStartRef.current = now
    if (prevStepRef.current !== activeIndex) {
      transitionRef.current = {
        fromStep: prevStepRef.current,
        toStep: activeIndex,
        startTime: now,
      }
      prevStepRef.current = activeIndex
    }
  }, [activeIndex, dial.tick])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
    canvas.width = LOGICAL_WIDTH * dpr
    canvas.height = LOGICAL_HEIGHT * dpr

    const cx = LOGICAL_WIDTH / 2
    const cy = LOGICAL_HEIGHT / 2

    const drawFrame = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT)

      const trans = transitionRef.current
      const isTransitioning =
        !dial.reducedMotion && trans.fromStep !== trans.toStep && now - trans.startTime < TRANSITION_MS
      const progress = dial.reducedMotion
        ? 1
        : isTransitioning
          ? Math.min(1, (now - trans.startTime) / TRANSITION_MS)
          : 1

      const fromDisc = SHOWCASE_DISCIPLINES[trans.fromStep] || activeDiscipline
      const toDisc = SHOWCASE_DISCIPLINES[trans.toStep] || activeDiscipline
      const activeColor = progress < 0.45 ? fromDisc.color : toDisc.color

      // Center SEVA.GIS hub circle (zero connecting lines to nodes)
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, 40, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(13, 29, 21, 0.92)'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = `${activeColor}88`
      ctx.stroke()

      ctx.fillStyle = '#f8fafc'
      ctx.font = '800 11.5px Inter, system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('SEVA.GIS', cx, cy - 6)

      ctx.fillStyle = activeColor
      ctx.font = '700 9px "JetBrains Mono", monospace'
      ctx.fillText(dial.reducedMotion ? 'STATIC' : t('clockwise.hubSubtitle', '10s CYCLE'), cx, cy + 9)
      ctx.restore()

      // 6 discrete clockwise discipline circles (NO connecting lines between nodes)
      const positions = SHOWCASE_DISCIPLINES.map((disc, idx) => {
        const pos = getClockwiseNodePosition(idx, SHOWCASE_DISCIPLINES.length, cx, cy, ORBIT_RADIUS)
        const isCurrent = idx === activeIndex

        ctx.save()
        if (isCurrent) {
          const halo = ctx.createRadialGradient(pos.x, pos.y, 4, pos.x, pos.y, NODE_RADIUS + 20)
          halo.addColorStop(0, `${disc.color}44`)
          halo.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = halo
          ctx.beginPath()
          ctx.arc(pos.x, pos.y, NODE_RADIUS + 20, 0, Math.PI * 2)
          ctx.fill()
        }

        ctx.beginPath()
        ctx.arc(pos.x, pos.y, NODE_RADIUS, 0, Math.PI * 2)
        ctx.fillStyle = isCurrent ? `${disc.color}29` : 'rgba(15, 23, 42, 0.72)'
        ctx.fill()
        ctx.lineWidth = isCurrent ? 2 : 1.25
        ctx.strokeStyle = isCurrent ? disc.color : 'rgba(148, 163, 184, 0.28)'
        ctx.stroke()

        // 10s cycle progress ring around ONLY the active node perimeter
        if (isCurrent && !dial.reducedMotion && !dial.paused) {
          const elapsed = Math.min(1, Math.max(0, (now - stepStartRef.current) / CLOCKWISE_INTERVAL_MS))
          ctx.beginPath()
          ctx.arc(
            pos.x,
            pos.y,
            NODE_RADIUS + 5,
            -Math.PI / 2,
            -Math.PI / 2 + elapsed * Math.PI * 2
          )
          ctx.strokeStyle = disc.color
          ctx.lineWidth = 2
          ctx.lineCap = 'round'
          ctx.stroke()
        }

        ctx.fillStyle = isCurrent ? '#ffffff' : 'rgba(226, 232, 240, 0.78)'
        ctx.font = isCurrent ? '800 10px Inter, system-ui, sans-serif' : '600 9.5px Inter, system-ui, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(disc.shortLabel, pos.x, pos.y)
        ctx.restore()

        return pos
      })

      // Glowing atom particles: break apart from outgoing circle, disperse, reform into next clockwise circle
      const fromPos = positions[trans.fromStep] || positions[activeIndex]
      const toPos = positions[activeIndex]
      const spinRad = dial.reducedMotion ? 0 : now * 0.0014

      ctx.save()
      for (const pt of particles) {
        const frame = computeAtomParticlePoint(
          pt,
          fromPos,
          toPos,
          NODE_RADIUS + 3,
          progress,
          spinRad
        )

        if (isTransitioning) {
          ctx.beginPath()
          ctx.arc(frame.x, frame.y, frame.radius * 2.2, 0, Math.PI * 2)
          ctx.fillStyle = activeColor
          ctx.globalAlpha = frame.alpha * 0.22
          ctx.fill()
        }

        ctx.beginPath()
        ctx.arc(frame.x, frame.y, frame.radius, 0, Math.PI * 2)
        ctx.fillStyle = activeColor
        ctx.globalAlpha = frame.alpha
        ctx.fill()
      }
      ctx.restore()
    }

    const tickLoop = (now: number) => {
      drawFrame(now)
      if (!dial.reducedMotion && !dial.paused) {
        rafId = window.requestAnimationFrame(tickLoop)
      }
    }

    drawFrame(typeof performance !== 'undefined' ? performance.now() : 0)
    if (!dial.reducedMotion && !dial.paused) {
      rafId = window.requestAnimationFrame(tickLoop)
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [activeIndex, activeDiscipline, dial.reducedMotion, dial.paused, dial.tick, particles, t])

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const clickX = ((e.clientX - rect.left) / rect.width) * LOGICAL_WIDTH
    const clickY = ((e.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT
    const cx = LOGICAL_WIDTH / 2
    const cy = LOGICAL_HEIGHT / 2

    for (let i = 0; i < SHOWCASE_DISCIPLINES.length; i++) {
      const pos = getClockwiseNodePosition(i, SHOWCASE_DISCIPLINES.length, cx, cy, ORBIT_RADIUS)
      const dist = Math.hypot(clickX - pos.x, clickY - pos.y)
      if (dist <= NODE_RADIUS + 14) {
        dial.selectStep(i)
        return
      }
    }
  }

  return (
    <div
      ref={dial.containerRef}
      style={{
        maxWidth: 1120,
        margin: '0 auto',
        background: 'linear-gradient(145deg, #07110c 0%, #0d1d15 52%, #0b1f35 100%)',
        border: `1.5px solid ${activeDiscipline.border}`,
        borderRadius: 24,
        padding: 'clamp(20px, 3vw, 32px)',
        boxShadow: '0 22px 54px rgba(7, 17, 12, 0.34)',
        color: '#f8fafc',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingBottom: 16,
          marginBottom: 20,
          borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              fontWeight: 900,
              fontSize: 16,
              letterSpacing: '-0.02em',
              color: '#ffffff',
            }}
          >
            SEVA<span style={{ color: '#b6f36a' }}>.GIS</span>
          </span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              fontFamily: 'monospace',
              padding: '2px 8px',
              borderRadius: 999,
              background: 'rgba(182, 243, 106, 0.16)',
              color: '#b6f36a',
              border: '1px solid rgba(182, 243, 106, 0.32)',
            }}
          >
            v4.7.0 · Apache-2.0
          </span>
        </div>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 700,
            padding: '4px 12px',
            borderRadius: 999,
            background: activeDiscipline.bg,
            border: `1px solid ${activeDiscipline.border}`,
            color: activeDiscipline.color,
          }}
        >
          <ActiveIcon size={14} />
          <span>
            {dial.reducedMotion
              ? t('clockwise.reducedMotionBadge', 'Reduced motion · tap a node')
              : t('clockwise.cycleBadge', '10s Clockwise Cycle')}
          </span>
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: 28,
          alignItems: 'center',
        }}
      >
        {/* Left: HTML5 Canvas Atom-Dispersion Orbit */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            role="img"
            aria-label={`${t('clockwise.sectionAria', 'SEVA.GIS 10-second clockwise geospatial showcase')}: ${t(`clockwise.discipline.${activeDiscipline.id}.name`, activeDiscipline.name)}`}
            style={{
              width: '100%',
              maxWidth: LOGICAL_WIDTH,
              aspectRatio: `${LOGICAL_WIDTH} / ${LOGICAL_HEIGHT}`,
              cursor: 'pointer',
              display: 'block',
            }}
          />

          {/* Accessible Discipline Selector Circles/Pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
            {SHOWCASE_DISCIPLINES.map((disc, idx) => {
              const Icon = DISCIPLINE_ICONS[disc.id]
              const isSelected = idx === activeIndex
              return (
                <button
                  key={disc.id}
                  type="button"
                  onClick={() => dial.selectStep(idx)}
                  aria-pressed={isSelected}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: isSelected ? disc.color : 'rgba(255, 255, 255, 0.08)',
                    color: isSelected ? '#041d13' : '#e2e8f0',
                    border: `1px solid ${isSelected ? disc.color : 'rgba(255, 255, 255, 0.16)'}`,
                    transition: dial.reducedMotion ? 'none' : 'background 0.2s ease, transform 0.2s ease',
                  }}
                >
                  <Icon size={13} />
                  <span>{t(`clockwise.discipline.${disc.id}.short`, disc.shortLabel)}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Right: Active Discipline Detail Panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 800,
                padding: '4px 12px',
                borderRadius: 999,
                background: activeDiscipline.bg,
                color: activeDiscipline.color,
                border: `1px solid ${activeDiscipline.border}`,
              }}
            >
              {t(`clockwise.discipline.${activeDiscipline.id}.tag`, activeDiscipline.tag)}
            </span>
          </div>

          <h3 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#ffffff', letterSpacing: '-0.02em' }}>
            {t(`clockwise.discipline.${activeDiscipline.id}.name`, activeDiscipline.name)}
          </h3>

          <p style={{ margin: 0, fontSize: 14, color: '#cbd5e1', lineHeight: 1.6 }}>
            {t(`clockwise.discipline.${activeDiscipline.id}.summary`, activeDiscipline.summary)}
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: 10,
              marginTop: 4,
            }}
          >
            {activeDiscipline.parameters.map(param => (
              <div
                key={param.title}
                style={{
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 12,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc' }}>{param.title}</div>
                <div style={{ fontSize: 11, color: activeDiscipline.color, fontWeight: 600 }}>
                  {param.sensor}
                </div>
                <code
                  style={{
                    fontSize: 10.5,
                    fontFamily: 'monospace',
                    color: '#94a3b8',
                    wordBreak: 'break-word',
                  }}
                >
                  {param.formula}
                </code>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div
        aria-live="polite"
        role="status"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          margin: -1,
          padding: 0,
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        {`${activeIndex + 1} / ${SHOWCASE_DISCIPLINES.length}: ${t(`clockwise.discipline.${activeDiscipline.id}.name`, activeDiscipline.name)}`}
      </div>
    </div>
  )
}
