import type { Analysis } from './seva'

export interface ObservationQuality {
  hasPolygon: boolean
  hasLivePass: boolean
  /** Radiometric clear-sky & temporal freshness quality estimate (15–99%), or null when no pass is loaded */
  accuracyPct: number | null
  clearSkyPct: number | null
  cloudPct: number | null
  passAgeDays: number | null
  passDateIso: string | null
  nextExpectedPassIso: string | null
  validPixels: number | null
  sceneId: string | null
  gapFilledPasses: number
  needsSarFusion: boolean
  tone: 'good' | 'warn' | 'bad' | 'neutral'
  methodName: string
  formula: string
  dataset: string
}

/**
 * Computes an honest, reproducible Live Satellite Observation Quality estimate (%)
 * strictly from real Sentinel-2 L2A STAC scene metadata and clear-pixel counts.
 *
 * Named Method: CS-TFI (Clear-Sky & Temporal Freshness Index — radiometric observation estimate)
 * - 85% weight: Clear-sky atmospheric transmittance (100 - STAC eo:cloud_cover / SCL cloud%)
 * - 15% weight: Orbital revisit recency relative to Sentinel-2A/2B 5-day constellation cycle
 * - Small-parcel mixed-pixel adjustment: -3% when valid interior 10 m pixels < 25
 * - Clamped to [15, 99]% when a real pass exists (never claims 100% ground-truth certainty from orbit)
 * - Returns null when no polygon or no live Sentinel-2 scene has been acquired.
 */
export function computeObservationQuality(params: {
  analysis?: Analysis
  polygonLength?: number
  nowMs?: number
}): ObservationQuality {
  const { analysis, polygonLength = 0, nowMs = Date.now() } = params
  const hasPolygon = polygonLength >= 3
  const scene = analysis?.scene

  const baseMeta = {
    methodName: 'CS-TFI (Sentinel-2 L2A SCL Clear-Sky & Temporal Freshness Estimate)',
    formula: 'round(0.85 × (100 − Cloud%) + 0.15 × RecencyScore − MixedPixelPenalty)',
    dataset: 'ESA Copernicus Sentinel-2 L2A BOA (Microsoft Planetary Computer STAC)',
  }

  if (!hasPolygon || !scene || !scene.datetime) {
    return {
      hasPolygon,
      hasLivePass: false,
      accuracyPct: null,
      clearSkyPct: null,
      cloudPct: null,
      passAgeDays: null,
      passDateIso: null,
      nextExpectedPassIso: null,
      validPixels: null,
      sceneId: null,
      gapFilledPasses: 0,
      needsSarFusion: false,
      tone: 'neutral',
      ...baseMeta,
    }
  }

  const parsedMs = Date.parse(scene.datetime)
  const validTimestamp = Number.isFinite(parsedMs)
  const passAgeDays = validTimestamp ? Math.max(0, Math.floor((nowMs - parsedMs) / 86_400_000)) : null
  const passDateIso = validTimestamp ? new Date(parsedMs).toISOString().slice(0, 10) : scene.datetime.slice(0, 10)
  const nextExpectedPassIso = validTimestamp
    ? new Date(parsedMs + 5 * 86_400_000).toISOString().slice(0, 10)
    : null

  const rawCloud = typeof scene.cloud === 'number' && Number.isFinite(scene.cloud) ? scene.cloud : 0
  const cloudPct = Math.max(0, Math.min(100, Math.round(rawCloud * 10) / 10))
  const clearSkyPct = Math.max(0, Math.min(100, Math.round((100 - cloudPct) * 10) / 10))

  // Temporal recency score: 100 within the 5-day Sentinel-2A/2B revisit cycle,
  // decaying by 1.5 pts/day afterward down to a floor of 40 for archived scenes.
  const extraDays = passAgeDays !== null ? Math.max(0, passAgeDays - 5) : 0
  const recencyScore = Math.max(40, 100 - extraDays * 1.5)

  const validPixels = typeof analysis?.ndvi?.n === 'number' && Number.isFinite(analysis.ndvi.n)
    ? analysis.ndvi.n
    : null
  const mixedPixelPenalty = validPixels !== null && validPixels > 0 && validPixels < 25 ? 3 : 0

  const rawQuality = 0.85 * clearSkyPct + 0.15 * recencyScore - mixedPixelPenalty
  const accuracyPct = Math.round(Math.max(15, Math.min(99, rawQuality)))

  const tone: ObservationQuality['tone'] =
    accuracyPct >= 82 ? 'good' : accuracyPct >= 62 ? 'warn' : 'bad'

  return {
    hasPolygon,
    hasLivePass: true,
    accuracyPct,
    clearSkyPct,
    cloudPct,
    passAgeDays,
    passDateIso,
    nextExpectedPassIso,
    validPixels,
    sceneId: scene.id || null,
    gapFilledPasses: scene.filled ?? 0,
    needsSarFusion: cloudPct > 20,
    tone,
    ...baseMeta,
  }
}
