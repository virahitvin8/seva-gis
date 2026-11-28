/**
 * useClockwiseEngine — the single authoritative 10-second timer and geometry
 * model for the SEVA.GIS Clockwise Atom-Dispersion Showcase.
 *
 * Guarantees:
 * - Exactly ONE interval instance, created inside this hook and cleared in
 *   its effect cleanup. Ticks only update local UI state — never any
 *   network call.
 * - Strict clockwise order: 0 -> 1 -> ... -> N - 1 -> 0, one step every
 *   `intervalMs` (default 10000 ms / 10 seconds). `rotation` always grows
 *   clockwise for automatic ticks and direct node selection.
 * - A change of `resetKey` resets cleanly to step 0 at 12 o'clock and
 *   starts a single fresh interval.
 * - Automatically pauses when the user pauses, when the engine scrolls out
 *   of the viewport (IntersectionObserver), when the tab is hidden, when an
 *   external hold is active, or when the visitor prefers reduced motion.
 */
import { useCallback, useEffect, useState } from 'react'

export const CLOCKWISE_INTERVAL_MS = 10000
export const STEP_ANGLE = 60

export type ShowcaseDisciplineId = 'agri' | 'hydro' | 'terrain' | 'geology' | 'hazard' | 'vault'

export interface ShowcaseParameter {
  angle: string
  title: string
  sensor: string
  formula: string
  desc: string
}

export interface ShowcaseDiscipline {
  id: ShowcaseDisciplineId
  shortLabel: string
  name: string
  tag: string
  color: string
  glowColor: string
  bg: string
  border: string
  summary: string
  parameters: ShowcaseParameter[]
}

export const SHOWCASE_DISCIPLINES: readonly ShowcaseDiscipline[] = [
  {
    id: 'agri',
    shortLabel: 'Agri',
    name: 'Precision Agriculture',
    tag: 'Sentinel-2 L2A BOA · Red-Edge',
    color: '#10b981',
    glowColor: 'rgba(16, 185, 129, 0.45)',
    bg: 'rgba(16, 185, 129, 0.14)',
    border: 'rgba(16, 185, 129, 0.35)',
    summary:
      'Masks clouds with SCL, tracks NDVI and SAVI vigor across dates, and maps intra-field stress zones in your browser.',
    parameters: [
      {
        angle: '12:00',
        title: 'Multi-Spectral Scene Acquisition',
        sensor: 'Sentinel-2 L2A · B02–B11',
        formula: 'Align B02 · B03 · B04 · B08 · B11',
        desc: 'Reads recent low-cloud Sentinel-2 scenes over your boundary and aligns bands consistently.',
      },
      {
        angle: '02:00',
        title: 'SCL Cloud & Shadow Masking',
        sensor: 'Scene Classification Layer',
        formula: 'Mask = SCL ∉ {cloud, cirrus, shadow}',
        desc: 'Excludes cloud, cirrus, and shadow pixels before index math so results reflect clear ground.',
      },
      {
        angle: '04:00',
        title: 'Canopy Vigor Index (NDVI)',
        sensor: 'Sentinel-2 Red & NIR · 10 m',
        formula: '(B08 - B04) / (B08 + B04)',
        desc: 'Tracks relative canopy greenness across observation dates inside the selected polygon.',
      },
      {
        angle: '06:00',
        title: 'Soil-Adjusted Vigor (SAVI / EVI)',
        sensor: 'Sentinel-2 VNIR',
        formula: 'SAVI = [(1 + L)(B08 - B04)] / (B08 + B04 + L)',
        desc: 'Reduces bare-soil reflectance in early or sparse canopy cover.',
      },
      {
        angle: '08:00',
        title: 'Intra-Field Variability Zoning',
        sensor: 'Browser pixel quantiles',
        formula: 'Quantile classes on valid AOI pixels',
        desc: 'Highlights weak-vigor patches inside the boundary as candidate field-walk targets.',
      },
      {
        angle: '10:00',
        title: 'Field Scouting & GIS Export',
        sensor: 'GeoTIFF · GeoJSON · Report',
        formula: 'Clipped layers + waypoint pins',
        desc: 'Pairs satellite zones with GPS waypoints and printable reports.',
      },
    ],
  },
  {
    id: 'hydro',
    shortLabel: 'Hydro',
    name: 'Hydrology & Drainage',
    tag: 'Copernicus DEM · D8 Routing · NDWI',
    color: '#06b6d4',
    glowColor: 'rgba(6, 182, 212, 0.45)',
    bg: 'rgba(6, 182, 212, 0.14)',
    border: 'rgba(6, 182, 212, 0.35)',
    summary:
      'Maps standing surface water, terrain drainage direction, and topographic wetness to locate ponding and runoff paths.',
    parameters: [
      {
        angle: '12:00',
        title: 'Surface Water & Moisture (NDWI)',
        sensor: 'Sentinel-2 B03 & B08 · 10 m',
        formula: '(B03 - B08) / (B03 + B08)',
        desc: 'Highlights open surface water and wet ground edges inside your area of interest.',
      },
      {
        angle: '02:00',
        title: 'Canopy Moisture Index (NDMI)',
        sensor: 'Sentinel-2 NIR & SWIR',
        formula: '(B08 - B11) / (B08 + B11)',
        desc: 'Tracks foliage water status alongside local Open-Meteo precipitation and ET₀.',
      },
      {
        angle: '04:00',
        title: 'DEM Terrain Conditioning',
        sensor: 'Copernicus GLO-30 DEM',
        formula: 'Pit fill + micro-relief conditioning',
        desc: 'Prepares 30 m elevation cells so overland flow paths trace realistic drainage.',
      },
      {
        angle: '06:00',
        title: 'Flow Direction & Accumulation (D8)',
        sensor: 'D8 routing kernel',
        formula: 'Dir = argmax_i [(Z_0 - Z_i) / d_i]',
        desc: 'Traces convergent runoff channels where rainwater gathers across the field.',
      },
      {
        angle: '08:00',
        title: 'Topographic Wetness Index (TWI)',
        sensor: 'Slope & contributing area',
        formula: 'ln(α / tan β)',
        desc: 'Flags low-lying zones prone to waterlogging and ponding.',
      },
      {
        angle: '10:00',
        title: 'Focused Water Requirement Plan',
        sensor: 'Open-Meteo + AOI area',
        formula: 'Available mm · Volume m³/L · Daily need',
        desc: 'Summarises water available, estimated volume, and daily water requirement in plain numbers.',
      },
    ],
  },
  {
    id: 'terrain',
    shortLabel: 'Terrain',
    name: 'Terrain & Topography',
    tag: 'Copernicus GLO-30 · Horn Slope · Hillshade',
    color: '#f59e0b',
    glowColor: 'rgba(245, 158, 11, 0.45)',
    bg: 'rgba(245, 158, 11, 0.14)',
    border: 'rgba(245, 158, 11, 0.35)',
    summary:
      'Computes 30 m elevation slope, aspect, hillshade relief, and catchment sinks from Copernicus DEM.',
    parameters: [
      {
        angle: '12:00',
        title: 'Copernicus GLO-30 Elevation',
        sensor: 'Copernicus GLO-30 DSM',
        formula: 'Z(x, y) [EPSG:4326]',
        desc: 'Provides 30 m baseline elevation across the selected polygon.',
      },
      {
        angle: '02:00',
        title: 'Horn Slope Gradient (%)',
        sensor: '3×3 finite-difference kernel',
        formula: 'arctan √[(∂z/∂x)² + (∂z/∂y)²]',
        desc: 'Classifies gentle, moderate, and steeper slopes for drainage and machinery planning.',
      },
      {
        angle: '04:00',
        title: 'Hillshade Surface Relief',
        sensor: 'Lambertian solar model',
        formula: 'cos(θ_z)cos(S) + sin(θ_z)sin(S)cos(φ_s - A)',
        desc: 'Visualizes ridges, bunds, and depressions under directional illumination.',
      },
      {
        angle: '06:00',
        title: 'Slope Aspect & Exposure',
        sensor: 'Gradient orientation',
        formula: '180° - atan2(∂z/∂y, -∂z/∂x)',
        desc: 'Identifies compass facing of terrain slopes affecting sun and wind exposure.',
      },
      {
        angle: '08:00',
        title: 'Ridge & Divide Delineation',
        sensor: 'Elevation curvature',
        formula: '∇²Z = 0',
        desc: 'Separates upslope crests from downslope drainage corridors.',
      },
      {
        angle: '10:00',
        title: 'Topographic Convergence Sinks',
        sensor: 'Depression depth check',
        formula: 'Sink = Z_fill - Z_raw',
        desc: 'Locates natural low spots where surface runoff collects after heavy rain.',
      },
    ],
  },
  {
    id: 'geology',
    shortLabel: 'Geology',
    name: 'Geology & Minerals',
    tag: 'Sentinel-2 SWIR Spectroscopy',
    color: '#a855f7',
    glowColor: 'rgba(168, 85, 247, 0.45)',
    bg: 'rgba(168, 85, 247, 0.14)',
    border: 'rgba(168, 85, 247, 0.35)',
    summary:
      'Uses SWIR and VNIR band ratios to indicate likely surface iron-oxide, clay, carbonate, and silica alteration zones.',
    parameters: [
      {
        angle: '12:00',
        title: 'Likely Ferrous Iron Ratio',
        sensor: 'Sentinel-2 B12 & B8A',
        formula: 'B12 / B08A (threshold pixel share)',
        desc: 'Indicates likely surface ferrous silicate exposure as share of pixels above threshold.',
      },
      {
        angle: '02:00',
        title: 'Likely Iron Oxide Ratio',
        sensor: 'Sentinel-2 B04 & B02',
        formula: 'B04 / B02 (Red / Blue)',
        desc: 'Highlights likely hematite or lateritic iron-oxide surface staining where bare ground is visible.',
      },
      {
        angle: '04:00',
        title: 'Likely Clay & Hydroxyl Ratio',
        sensor: 'Sentinel-2 B11 & B12',
        formula: 'B11 / B12 (SWIR1 / SWIR2)',
        desc: 'Indicates likely clay-rich alteration zones from 2.2 µm SWIR absorption contrast.',
      },
      {
        angle: '06:00',
        title: 'Likely Carbonate Index',
        sensor: 'Sentinel-2 B11, B04 & B08A',
        formula: '(B11 + B04) / B08A',
        desc: 'Flags likely calcareous or kankar-rich bare surfaces (never a lab confirmation).',
      },
      {
        angle: '08:00',
        title: 'Likely Silica & Quartz Ratio',
        sensor: 'Sentinel-2 B11 & B04',
        formula: 'B11 / B04',
        desc: 'Indicates likely quartzose sandy surfaces across unmasked bare ground pixels.',
      },
      {
        angle: '10:00',
        title: 'SWIR False-Color Lithology',
        sensor: 'RGB: B12 / B11 / B02',
        formula: 'R=B12 · G=B11 · B02',
        desc: 'Distinguishes exposed soil units and outcrop textures for field verification.',
      },
    ],
  },
  {
    id: 'hazard',
    shortLabel: 'Soil',
    name: 'Soil Health & Hazard',
    tag: 'Salinity · Burn Scars · Erosion',
    color: '#ef4444',
    glowColor: 'rgba(239, 68, 68, 0.45)',
    bg: 'rgba(239, 68, 68, 0.14)',
    border: 'rgba(239, 68, 68, 0.35)',
    summary:
      'Identifies bare soil exposure, surface salinity indices, burn scars, and slope-driven erosion risk zones.',
    parameters: [
      {
        angle: '12:00',
        title: 'Combined Stress Flag',
        sensor: 'NDRE + NDMI consensus',
        formula: '0.6(0.35 - NDRE) + 0.4(0.25 - NDMI)',
        desc: 'Flags zones where both canopy pigment and moisture signals drop together.',
      },
      {
        angle: '02:00',
        title: 'Normalized Burn Ratio (NBR)',
        sensor: 'Sentinel-2 B08 & B12',
        formula: '(B08 - B12) / (B08 + B12)',
        desc: 'Detects likely stubble burning or surface fire scars within the boundary.',
      },
      {
        angle: '04:00',
        title: 'Surface Salinity Index (NDSI)',
        sensor: 'Sentinel-2 Red & Green',
        formula: '(B04 - B03) / (B04 + B03)',
        desc: 'Indicates likely salt-crust patches on bare topsoil for ground testing.',
      },
      {
        angle: '06:00',
        title: 'Sheet Erosion Vulnerability',
        sensor: 'Slope × Flow proxy',
        formula: 'Slope(%) × ln(Flow_Acc + 1)',
        desc: 'Highlights steeper runoff paths where topsoil wash risk increases.',
      },
      {
        angle: '08:00',
        title: 'Ponding & Flood Risk',
        sensor: 'Sinks ∩ Water index',
        formula: 'Sinks(>10 cm) ∩ (MNDWI > 0)',
        desc: 'Pinpoints low-lying depressions susceptible to standing water.',
      },
      {
        angle: '10:00',
        title: 'Bare Soil Index (BSI)',
        sensor: 'Sentinel-2 B11, B04, B08 & B02',
        formula: '[(B11 + B04) - (B08 + B02)] / [(B11 + B04) + (B08 + B02)]',
        desc: 'Measures exposed bare ground share versus vegetated cover.',
      },
    ],
  },
  {
    id: 'vault',
    shortLabel: 'Vault',
    name: 'Device Vault & Cartography',
    tag: 'Local-First · Float32 GeoTIFF · Print Maps',
    color: '#3b82f6',
    glowColor: 'rgba(59, 130, 246, 0.45)',
    bg: 'rgba(59, 130, 246, 0.14)',
    border: 'rgba(59, 130, 246, 0.35)',
    summary:
      'Keeps boundaries and exports on your device in IndexedDB, with Float32 GeoTIFF and printable layouts (plus Drive sync when connected).',
    parameters: [
      {
        angle: '12:00',
        title: 'Local-First IndexedDB Vault',
        sensor: 'Browser OPFS & IndexedDB',
        formula: 'Boundaries stay on device by default',
        desc: 'Stores farm polygons, GPS waypoints, and credentials locally without forced cloud upload.',
      },
      {
        angle: '02:00',
        title: 'High-DPI Map Layouts',
        sensor: 'In-browser map composer',
        formula: 'Scale bar · North arrow · Legend',
        desc: 'Formats readable map views and citations for field teams and researchers.',
      },
      {
        angle: '04:00',
        title: 'Float32 GeoTIFF Export',
        sensor: 'Client-side GeoTIFF writer',
        formula: 'EPSG:4326 Float32 raster',
        desc: 'Saves real pixel grids locally for direct use in QGIS or desktop GIS.',
      },
      {
        angle: '06:00',
        title: 'Offline Device Fallback',
        sensor: 'Direct blob download',
        formula: 'Zero silent failures offline',
        desc: 'Always saves reports and spatial exports directly to your phone or computer.',
      },
      {
        angle: '08:00',
        title: 'Farmer Advisory Dispatch',
        sensor: 'WhatsApp · SMS · Email relay',
        formula: 'EN / తెలుగు / हिन्दी advisories',
        desc: 'Shares concise area condition and water estimates in the farmer’s chosen language.',
      },
      {
        angle: '10:00',
        title: 'Optional Google Drive Sync',
        sensor: 'Google OAuth (when configured)',
        formula: 'SEVA GIS / [TIFF, Images, Reports, Data]',
        desc: 'Syncs backups to your own Google Drive folder only when OAuth is connected.',
      },
    ],
  },
] as const

export interface NodePoint {
  x: number
  y: number
  angleRad: number
}

export interface AtomParticle {
  angle: number
  radialOffset: number
  scatterX: number
  scatterY: number
  size: number
  speedMul: number
}

export interface AtomParticleFrame {
  x: number
  y: number
  alpha: number
  radius: number
}

/**
 * Computes exact clockwise coordinates starting from 12 o'clock (-90°).
 */
export function getClockwiseNodePosition(
  index: number,
  total: number,
  cx: number,
  cy: number,
  orbitRadius: number
): NodePoint {
  const safeTotal = Math.max(1, total)
  const normalized = ((index % safeTotal) + safeTotal) % safeTotal
  const angleRad = -Math.PI / 2 + (normalized / safeTotal) * Math.PI * 2
  return {
    x: cx + Math.cos(angleRad) * orbitRadius,
    y: cy + Math.sin(angleRad) * orbitRadius,
    angleRad,
  }
}

/**
 * Generates deterministic particle parameters distributed evenly around a
 * discipline circle so atom dispersion is smooth and reproducible.
 */
export function createAtomParticles(count = 64): AtomParticle[] {
  const safeCount = Math.max(8, count)
  const goldenAngle = 2.399963229728653
  const particles: AtomParticle[] = []
  for (let i = 0; i < safeCount; i++) {
    const baseAngle = (i / safeCount) * Math.PI * 2
    const phase = i * goldenAngle
    const scatterRadius = 34 + ((i * 19) % 44)
    particles.push({
      angle: baseAngle,
      radialOffset: Math.sin(phase) * 5.5,
      scatterX: Math.cos(phase) * scatterRadius,
      scatterY: Math.sin(phase) * scatterRadius,
      size: 1.8 + ((i * 7) % 10) * 0.22,
      speedMul: 0.75 + ((i * 11) % 7) * 0.08,
    })
  }
  return particles
}

/**
 * Evaluates a particle's position as an active discipline circle breaks apart,
 * disperses into glowing atoms, travels clockwise, and reforms into the target circle.
 */
export function computeAtomParticlePoint(
  particle: AtomParticle,
  from: { x: number; y: number },
  to: { x: number; y: number },
  ringRadius: number,
  progress: number,
  spinRad: number
): AtomParticleFrame {
  const t = Math.max(0, Math.min(1, progress))
  const eased = t * t * (3 - 2 * t)
  const disperse = Math.sin(t * Math.PI)
  const a = particle.angle + spinRad * particle.speedMul + eased * Math.PI * 0.5
  const r = ringRadius + particle.radialOffset

  const fx = from.x + Math.cos(a) * r
  const fy = from.y + Math.sin(a) * r
  const tx = to.x + Math.cos(a) * r
  const ty = to.y + Math.sin(a) * r

  return {
    x: fx + (tx - fx) * eased + particle.scatterX * disperse,
    y: fy + (ty - fy) * eased + particle.scatterY * disperse,
    alpha: 0.92 - disperse * 0.22,
    radius: particle.size * (1 + disperse * 0.48),
  }
}

export interface ClockwiseEngine {
  /** Active step index, 0-based (0 = Step 1 at 12 o'clock). */
  step: number
  /** Cumulative clockwise rotation in degrees for the orbiting indicator. */
  rotation: number
  /** Monotonic restart counter, bumped on every manual action and domain reset. */
  tick: number
  /** True when the visitor prefers reduced motion (auto-cycle disabled). */
  reducedMotion: boolean
  /** True when the user paused via the transport bar. */
  userPaused: boolean
  /** True when an automatic reason pauses the cycle (or the user paused). */
  paused: boolean
  /** True only for automatic pauses: reduced motion, hidden tab, off-screen, externalHold. */
  autoPaused: boolean
  /** Attach to the engine container for off-screen pause detection. */
  containerRef: (node: HTMLDivElement | null) => void
  /** Select a step directly; the dial always travels clockwise to reach it. */
  selectStep: (index: number) => void
  /** Advance one step clockwise and restart the interval. */
  next: () => void
  /** Step one node counter-clockwise (manual transport only). */
  prev: () => void
  /** Toggle the manual pause. */
  toggleUserPause: () => void
}

export function useClockwiseEngine(
  resetKey: string,
  stepCount: number,
  options?: { intervalMs?: number; externalHold?: boolean; onCycleComplete?: () => void }
): ClockwiseEngine {
  const intervalMs = options?.intervalMs ?? CLOCKWISE_INTERVAL_MS
  const externalHold = Boolean(options?.externalHold)
  const onCycleComplete = options?.onCycleComplete
  const stepAngle = stepCount > 0 ? 360 / stepCount : STEP_ANGLE

  const [step, setStep] = useState(0)
  const [rotation, setRotation] = useState(0)
  const [tick, setTick] = useState(0)
  const [userPaused, setUserPaused] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [offscreen, setOffscreen] = useState(false)
  const [container, setContainer] = useState<HTMLDivElement | null>(null)

  // Visitors who prefer reduced motion never get an auto-cycling engine.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReducedMotion(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Pause while the tab is hidden.
  useEffect(() => {
    if (typeof document === 'undefined') return
    const sync = () => setHidden(document.visibilityState === 'hidden')
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  // Pause while the engine is scrolled out of the viewport.
  useEffect(() => {
    if (!container || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      entries => setOffscreen(!entries[0]?.isIntersecting),
      { threshold: 0.15 }
    )
    io.observe(container)
    return () => io.disconnect()
  }, [container])

  const autoPaused = reducedMotion || hidden || offscreen || externalHold
  const paused = autoPaused || userPaused

  // A resetKey change clears the old interval in the cleanup below, resets to
  // step 0, and starts one fresh 10-second interval.
  useEffect(() => {
    setStep(0)
    setRotation(r => r + ((0 - (r % 360) + 360) % 360))
    setTick(t => t + 1)
  }, [resetKey])

  // Single authoritative interval (10000 ms default). Cleanup is deterministic.
  useEffect(() => {
    if (paused || stepCount <= 1) return
    const id = window.setInterval(() => {
      setStep(s => {
        const nextStep = (s + 1) % stepCount
        if (nextStep === 0 && onCycleComplete) {
          onCycleComplete()
        }
        return nextStep
      })
      setRotation(r => r + stepAngle)
    }, intervalMs)
    return () => window.clearInterval(id)
  }, [paused, stepCount, stepAngle, intervalMs, tick, onCycleComplete])

  const selectStep = useCallback(
    (index: number) => {
      if (stepCount <= 0) return
      const i = ((index % stepCount) + stepCount) % stepCount
      setStep(i)
      setRotation(r => r + ((i * stepAngle - (r % 360) + 360) % 360))
      setTick(t => t + 1)
    },
    [stepCount, stepAngle]
  )

  const next = useCallback(() => {
    if (stepCount <= 0) return
    setStep(s => (s + 1) % stepCount)
    setRotation(r => r + stepAngle)
    setTick(t => t + 1)
  }, [stepCount, stepAngle])

  const prev = useCallback(() => {
    if (stepCount <= 0) return
    setStep(s => (s - 1 + stepCount) % stepCount)
    setRotation(r => r - stepAngle)
    setTick(t => t + 1)
  }, [stepCount, stepAngle])

  const toggleUserPause = useCallback(() => setUserPaused(p => !p), [])

  return {
    step,
    rotation,
    tick,
    reducedMotion,
    userPaused,
    paused,
    autoPaused,
    containerRef: setContainer,
    selectStep,
    next,
    prev,
    toggleUserPause,
  }
}
