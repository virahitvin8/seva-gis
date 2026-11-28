import type { Analysis } from './seva'
import {
  bearingDeg,
  compassCardinal16,
  geodesicDistanceM,
  relativeDirectionFromDelta,
} from './geodesyField'

export type TranslateFn = (key: string, fallback?: string) => string

export interface ReferenceCitation {
  id: string
  parameter: string
  dataset: string
  resolution: string
  formula: string
  acquisitionDate: string
  cloudPct?: number
  methodNote: string
}

export interface HumanizedAoiCondition {
  hasAnalysis: boolean
  aoiHealthScore: number | null // 0..100 derived strictly from real NDVI
  conditionLabel: string
  conditionTone: 'good' | 'warn' | 'bad' | 'neutral'
  moistureStatus: string
  moistureTone: 'good' | 'warn' | 'bad' | 'neutral'
  landCoverSummary: string
  waterAvailableMm: number | null
  waterAvailableVolumeM3: number | null
  waterAvailableVolumeL: number | null
  waterNeedMm: number | null
  waterVolumeM3: number | null
  dailyWaterMm: number | null
  dailyWaterLiters: number | null
  stressSharePct: number | null
  slopeLabel: string
  soilSummaryText: string
  weatherSummaryText: string
  naviSummary: string
  skyTheme: 'sunny' | 'rain' | 'dry' | 'harvest'
  references: ReferenceCitation[]
  referenceMap: Record<string, ReferenceCitation>
}

export interface HandyFlagSpec {
  id: string
  labelKey: string
  fallbackLabel: string
  pushpinFile: string
  color: string
  defaultType: 'corner' | 'water' | 'soil' | 'hazard' | 'camp' | 'other'
}

/**
 * Handy GPS marker taxonomy backed by open-source NASA WorldWind pushpin assets
 * under `/images/field-kit/pushpins/`. Zero proprietary binaries.
 */
export const HANDY_GPS_FLAG_TAXONOMY: HandyFlagSpec[] = [
  { id: 'flag_green', labelKey: 'lite.flag.green', fallbackLabel: 'Green Flag', pushpinFile: 'castshadow-green.png', color: '#16a34a', defaultType: 'corner' },
  { id: 'flag_red', labelKey: 'lite.flag.red', fallbackLabel: 'Red Alert Flag', pushpinFile: 'castshadow-red.png', color: '#dc2626', defaultType: 'hazard' },
  { id: 'flag_blue', labelKey: 'lite.flag.blue', fallbackLabel: 'Blue Marker Flag', pushpinFile: 'castshadow-blue.png', color: '#2563eb', defaultType: 'water' },
  { id: 'water', labelKey: 'lite.flag.water', fallbackLabel: 'Water / Borewell', pushpinFile: 'castshadow-teal.png', color: '#0284c7', defaultType: 'water' },
  { id: 'soil', labelKey: 'lite.flag.soil', fallbackLabel: 'Soil Spot', pushpinFile: 'castshadow-purple.png', color: '#7c3aed', defaultType: 'soil' },
  { id: 'pest', labelKey: 'lite.flag.pest', fallbackLabel: 'Stress / Pest Spot', pushpinFile: 'castshadow-orange.png', color: '#ea580c', defaultType: 'hazard' },
  { id: 'camp', labelKey: 'lite.flag.camp', fallbackLabel: 'Pump / Base Shed', pushpinFile: 'castshadow-brown.png', color: '#92400e', defaultType: 'camp' },
  { id: 'circle_green', labelKey: 'lite.flag.circleGreen', fallbackLabel: 'Green Circle', pushpinFile: 'plain-green.png', color: '#16a34a', defaultType: 'corner' },
  { id: 'circle_red', labelKey: 'lite.flag.circleRed', fallbackLabel: 'Red Circle', pushpinFile: 'plain-red.png', color: '#dc2626', defaultType: 'hazard' },
  { id: 'circle_blue', labelKey: 'lite.flag.circleBlue', fallbackLabel: 'Blue Circle', pushpinFile: 'plain-blue.png', color: '#2563eb', defaultType: 'water' },
  { id: 'square_yellow', labelKey: 'lite.flag.squareYellow', fallbackLabel: 'Yellow Marker', pushpinFile: 'plain-yellow.png', color: '#ca8a04', defaultType: 'other' },
  { id: 'home', labelKey: 'lite.flag.home', fallbackLabel: 'Field Gate / Entry', pushpinFile: 'push-pin-red.png', color: '#b91c1c', defaultType: 'corner' },
]

export function resolveWaypointFlagAsset(symbolOrFlagId?: string): HandyFlagSpec {
  const key = (symbolOrFlagId || '').trim()
  const exact = HANDY_GPS_FLAG_TAXONOMY.find(
    (item) => item.id === key || item.pushpinFile === key
  )
  return exact || HANDY_GPS_FLAG_TAXONOMY[0]
}

export interface LocateNavigationCue {
  targetLabel: string
  distanceM: number
  distanceLabel: string
  bearingDeg: number
  cardinal: string
  relativeTurnDeg: number | null
  turnCue: string
  arrived: boolean
}

export function buildLocateNavigationCue(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
  headingDeg: number | null = null,
  langCode: 'en' | 'te' | 'hi' = 'en',
  targetLabel = 'Target'
): LocateNavigationCue {
  const distanceM = geodesicDistanceM(fromLat, fromLon, toLat, toLon)
  const bearing = bearingDeg(fromLat, fromLon, toLat, toLon)
  const cardinal = compassCardinal16(bearing)
  const hasHeading = typeof headingDeg === 'number' && Number.isFinite(headingDeg)
  const relativeTurnDeg = hasHeading
    ? Number((((bearing - headingDeg + 540) % 360) - 180).toFixed(1))
    : null
  const turnCue =
    relativeTurnDeg !== null
      ? relativeDirectionFromDelta(relativeTurnDeg, langCode)
      : `${Math.round(bearing)}° ${cardinal}`

  const distanceLabel =
    distanceM >= 1000
      ? `${(distanceM / 1000).toFixed(2)} km`
      : `${Math.round(distanceM)} m`

  return {
    targetLabel,
    distanceM,
    distanceLabel,
    bearingDeg: Number(bearing.toFixed(1)),
    cardinal,
    relativeTurnDeg,
    turnCue,
    arrived: distanceM <= 5,
  }
}

function fmtTpl(template: string, vars: Record<string, string | number>): string {
  let out = template
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(String(v))
  }
  return out
}

/**
 * Translates raw spectral, meteorological, soil, and terrain telemetry into calm,
 * neutral plain-language Area of Interest (AOI) summaries without inventing missing values
 * or assuming a specific crop.
 */
export function humanizeAoiCondition(input: {
  areaHa?: number
  analysis?: Analysis
  rain7dMm?: number
  rainNext7Mm?: number
  et0Next7Mm?: number
  et0Past7Mm?: number
  soilMoisturePct?: number
  elevationM?: number
  tempC?: number
  weatherCode?: number
  weatherDate?: string
  cloudPct?: number
  soilTexture?: string
  soilPh?: string | number
  t?: TranslateFn
}): HumanizedAoiCondition {
  const tr: TranslateFn = input.t ?? ((_k, fb) => fb ?? _k)
  const a = input.analysis
  const ndvi = a?.ndvi?.mean
  const ndmi = a?.ndmi?.mean
  const ndwi = a?.means?.ndwi
  const ndbi = a?.means?.ndbi
  const slopePct = a?.slopePct
  const stressPct = a?.stressPct
  const sceneDate = a?.scene?.datetime
    ? a.scene.datetime.slice(0, 10)
    : tr('lite.hum.refUnavailable', 'Unavailable')
  const cloudPct = a?.scene?.cloud
  const weatherDate = input.weatherDate
    ? input.weatherDate.slice(0, 10)
    : tr('lite.hum.refUnavailable', 'Unavailable')

  const hasAnalysis = typeof ndvi === 'number' && Number.isFinite(ndvi)
  const aoiHealthScore = hasAnalysis
    ? Math.max(0, Math.min(100, Math.round(((ndvi + 0.1) / 0.95) * 100)))
    : null

  let conditionLabel = tr('lite.hum.awaiting', 'Awaiting Sentinel-2 acquisition')
  let conditionTone: 'good' | 'warn' | 'bad' | 'neutral' = 'neutral'
  if (hasAnalysis) {
    if (ndvi >= 0.55) {
      conditionLabel = tr('lite.hum.condGood', 'Strong vegetation cover across selected AOI')
      conditionTone = 'good'
    } else if (ndvi >= 0.3) {
      conditionLabel = tr('lite.hum.condWarn', 'Moderate vegetation / mixed ground cover')
      conditionTone = 'warn'
    } else {
      conditionLabel = tr('lite.hum.condBad', 'Low greenness or sparse vegetation signal')
      conditionTone = 'bad'
    }
  }

  let moistureStatus = tr('lite.hum.moisturePending', 'Canopy moisture pending scene')
  let moistureTone: 'good' | 'warn' | 'bad' | 'neutral' = 'neutral'
  if (typeof ndmi === 'number' && Number.isFinite(ndmi)) {
    if (ndmi >= 0.2) {
      moistureStatus = tr('lite.hum.moistureGood', 'Adequate canopy moisture')
      moistureTone = 'good'
    } else if (ndmi >= 0.0) {
      moistureStatus = tr('lite.hum.moistureWarn', 'Moderate moisture — check topsoil')
      moistureTone = 'warn'
    } else {
      moistureStatus = tr('lite.hum.moistureBad', 'Dry canopy / moisture deficit signal')
      moistureTone = 'bad'
    }
  }

  let landCoverSummary = tr('lite.hum.landPending', 'Awaiting land cover classification')
  if (typeof ndwi === 'number' && ndwi > 0.1) {
    landCoverSummary = tr('lite.hum.landWater', 'Surface water or flooded pockets indicated (NDWI > 0.10)')
  } else if (typeof ndbi === 'number' && ndbi > 0.1 && (!hasAnalysis || ndvi < 0.25)) {
    landCoverSummary = tr('lite.hum.landBuilt', 'Built-up, rock, or bare compacted surface indicated')
  } else if (hasAnalysis) {
    landCoverSummary =
      ndvi >= 0.45
        ? tr('lite.hum.landVeg', 'Dominated by active vegetative canopy')
        : tr('lite.hum.landOpen', 'Open ground / light vegetative cover')
  }

  // Strictly real water inputs — never hardcode ET0 when meteorology is unavailable
  const rainVal =
    typeof input.rainNext7Mm === 'number' && Number.isFinite(input.rainNext7Mm)
      ? input.rainNext7Mm
      : typeof input.rain7dMm === 'number' && Number.isFinite(input.rain7dMm)
        ? input.rain7dMm
        : null
  const soilM =
    typeof input.soilMoisturePct === 'number' && Number.isFinite(input.soilMoisturePct)
      ? input.soilMoisturePct
      : null
  const et0Weekly =
    typeof input.et0Next7Mm === 'number' && Number.isFinite(input.et0Next7Mm)
      ? Math.max(0, input.et0Next7Mm)
      : typeof input.et0Past7Mm === 'number' && Number.isFinite(input.et0Past7Mm)
        ? Math.max(0, input.et0Past7Mm)
        : null
  const area = typeof input.areaHa === 'number' && Number.isFinite(input.areaHa) && input.areaHa > 0
    ? input.areaHa
    : null

  // Water available in top 270 mm root zone above 8% wilting baseline + 75% effective 7-day rain
  let waterAvailableMm: number | null = null
  if (rainVal !== null || soilM !== null) {
    const rainEff = rainVal !== null ? 0.75 * Math.max(0, rainVal) : 0
    const rootReserve = soilM !== null ? Math.max(0, (soilM / 100 - 0.08) * 270) : 0
    waterAvailableMm = Number((rainEff + rootReserve).toFixed(1))
  }

  const waterAvailableVolumeM3 =
    waterAvailableMm !== null && area !== null ? Math.round(waterAvailableMm * area * 10) : null
  const waterAvailableVolumeL =
    waterAvailableVolumeM3 !== null ? waterAvailableVolumeM3 * 1000 : null

  const dailyWaterMm =
    et0Weekly !== null ? Number((et0Weekly / 7).toFixed(1)) : null
  const dailyWaterLiters =
    dailyWaterMm !== null && area !== null ? Math.round(dailyWaterMm * area * 10000) : null

  const waterNeedMm =
    et0Weekly !== null && rainVal !== null
      ? Number(Math.max(0, et0Weekly - 0.75 * Math.max(0, rainVal)).toFixed(1))
      : null
  const waterVolumeM3 =
    waterNeedMm !== null && area !== null ? Math.round(waterNeedMm * area * 10) : null

  const slopeLabel =
    typeof slopePct === 'number' && Number.isFinite(slopePct)
      ? slopePct < 2
        ? fmtTpl(tr('lite.hum.slopeFlat', 'Flat ({pct}% grade)'), { pct: slopePct.toFixed(1) })
        : slopePct <= 6
          ? fmtTpl(tr('lite.hum.slopeGentle', 'Gentle ({pct}% grade)'), { pct: slopePct.toFixed(1) })
          : fmtTpl(tr('lite.hum.slopeSteep', 'Steep ({pct}% grade)'), { pct: slopePct.toFixed(1) })
      : tr('lite.hum.slopePending', 'Copernicus GLO-30 DEM pending')

  const soilSummaryText = input.soilTexture
    ? input.soilPh !== undefined && input.soilPh !== '—'
      ? `${input.soilTexture} · pH ${input.soilPh}`
      : input.soilTexture
    : tr('lite.hum.soilPending', 'ISRIC SoilGrids profile pending')

  const weatherSummaryText =
    rainVal !== null && typeof input.tempC === 'number' && Number.isFinite(input.tempC)
      ? `${input.tempC.toFixed(1)} °C · ${rainVal.toFixed(1)} mm / 7d`
      : rainVal !== null
        ? `${rainVal.toFixed(1)} mm / 7d`
        : tr('lite.hum.weatherPending', 'Open-Meteo forecast pending')

  const wmo = input.weatherCode
  const wmoRain =
    typeof wmo === 'number' && ((wmo >= 51 && wmo <= 67) || (wmo >= 80 && wmo <= 99))

  let skyTheme: HumanizedAoiCondition['skyTheme'] = 'sunny'
  if (wmoRain || (rainVal !== null && rainVal >= 18)) {
    skyTheme = 'rain'
  } else if (
    (typeof input.tempC === 'number' && input.tempC >= 34 && (rainVal === null || rainVal < 5)) ||
    (typeof ndmi === 'number' && ndmi < 0.05)
  ) {
    skyTheme = 'dry'
  } else if (hasAnalysis && ndvi >= 0.3 && ndvi < 0.5) {
    skyTheme = 'harvest'
  }

  const naviSummary = !hasAnalysis
    ? tr(
        'lite.hum.naviPending',
        'Select or trace your Area of Interest on the map to stream real Sentinel-2 satellite values.'
      )
    : typeof stressPct === 'number' && stressPct > 15
      ? fmtTpl(
          tr(
            'lite.hum.naviHotspot',
            'Overall AOI Health Score is {score}/100. About {pct}% of clear pixels show low greenness (NDVI < 0.30) — walk those marked spots to verify.'
          ),
          { score: aoiHealthScore ?? 0, pct: stressPct.toFixed(0) }
        )
      : fmtTpl(
          tr(
            'lite.hum.naviOk',
            'Overall AOI Health Score is {score}/100. {moisture}. Tap any (i) badge to inspect the exact data source, date, and formula.'
          ),
          { score: aoiHealthScore ?? 0, moisture: moistureStatus }
        )

  const references: ReferenceCitation[] = [
    {
      id: 'ndvi',
      parameter: tr('lite.hum.refNdviParam', 'Vegetative Vigor & AOI Score (NDVI)'),
      dataset: tr(
        'lite.hum.refNdviDataset',
        'ESA Sentinel-2 L2A Bottom-of-Atmosphere (Microsoft Planetary Computer STAC)'
      ),
      resolution: tr('lite.hum.refNdviRes', '10 m optical pixels (SCL cloud/shadow masked inside AOI)'),
      formula: 'NDVI = (B08 - B04) / (B08 + B04); Score = clamp(((NDVI + 0.10) / 0.95) * 100, 0, 100)',
      acquisitionDate: sceneDate,
      cloudPct,
      methodNote: tr(
        'lite.hum.refNdviNote',
        'Computed strictly inside the selected AOI boundary in-browser; pixels below NDVI 0.30 indicate sparse greenness.'
      ),
    },
    {
      id: 'moisture',
      parameter: tr('lite.hum.refWaterParam', 'Water Available, Volume & Daily ET0 Requirement'),
      dataset: tr(
        'lite.hum.refWaterDataset',
        'Open-Meteo FAO-56 ET0 & Soil Moisture + ESA Sentinel-2 L2A NDMI/NDWI'
      ),
      resolution: tr('lite.hum.refWaterRes', 'Open-Meteo hourly/daily grid + 20 m SWIR canopy moisture'),
      formula:
        'Available (mm) = 0.75 * P_7d + max(0, (theta_9-27cm - 0.08) * 270); Vol (m3) = mm * ha * 10; Daily Req = ET0_7d / 7',
      acquisitionDate: weatherDate !== tr('lite.hum.refUnavailable', 'Unavailable') ? weatherDate : sceneDate,
      cloudPct,
      methodNote: tr(
        'lite.hum.refWaterNote',
        'Combines real Open-Meteo effective precipitation and 9–27 cm root-zone soil moisture against live FAO-56 reference evapotranspiration.'
      ),
    },
    {
      id: 'landcover',
      parameter: tr('lite.hum.refLandParam', 'Land Cover Classification'),
      dataset: tr('lite.hum.refLandDataset', 'ESA Sentinel-2 L2A Spectral Classification (NDWI / NDBI / NDVI)'),
      resolution: tr('lite.hum.refLandRes', '10–20 m clipped strictly to AOI boundary'),
      formula: 'NDWI = (B03 - B08) / (B03 + B08); NDBI = (B11 - B08) / (B11 + B08)',
      acquisitionDate: sceneDate,
      cloudPct,
      methodNote: tr(
        'lite.hum.refLandNote',
        'Distinguishes surface water, exposed rock/built surfaces, open soil, and active vegetation without guessing a specific crop.'
      ),
    },
    {
      id: 'soil',
      parameter: tr('lite.hum.refSoilParam', 'Soil Texture & Chemistry Profile'),
      dataset: tr('lite.hum.refSoilDataset', 'ISRIC SoilGrids v2.0 (0–30 cm depth-averaged)'),
      resolution: tr('lite.hum.refSoilRes', '250 m predicted soil property grid'),
      formula: 'USDA textural triangle from sand / silt / clay (g/kg -> %) and pH (H2O * 10)',
      acquisitionDate: 'ISRIC SoilGrids v2.0',
      methodNote: tr(
        'lite.hum.refSoilNote',
        'Provides modeled topsoil sand/silt/clay fractions and pH; confirm on the ground with local auger or lab tests.'
      ),
    },
    {
      id: 'terrain',
      parameter: tr('lite.hum.refTerrainParam', 'Elevation, Slope, Drainage & Borewell Suitability'),
      dataset: tr('lite.hum.refTerrainDataset', 'Copernicus DEM GLO-30'),
      resolution: tr('lite.hum.refTerrainRes', '30 m global digital elevation model'),
      formula: 'Horn 3x3 gradient kernel (slope %) + D8 flow accumulation / recharge corridor',
      acquisitionDate: 'Copernicus GLO-30 Reference',
      methodNote: tr(
        'lite.hum.refTerrainNote',
        'Identifies slope grade, natural runoff flow paths, and low-slope accumulation zones for drainage and recharge planning.'
      ),
    },
    {
      id: 'weather',
      parameter: tr('lite.hum.refWeatherParam', 'Local Rainfall, Temperature & Sky Condition'),
      dataset: tr('lite.hum.refWeatherDataset', 'Open-Meteo Forecast & Recent History API'),
      resolution: tr('lite.hum.refWeatherRes', 'Site-coordinate meteorology (temperature, rain, WMO code, ET0)'),
      formula: 'Direct site-coordinate API query at centroid latitude/longitude',
      acquisitionDate: weatherDate,
      cloudPct: input.cloudPct,
      methodNote: tr(
        'lite.hum.refWeatherNote',
        'Drives the weather-reactive sky header and 7-day field water calculations using live observations and forecasts.'
      ),
    },
    {
      id: 'stress',
      parameter: tr('lite.hum.refStressParam', 'Low-Vigor / Stress & Pest Risk Hotspots'),
      dataset: tr('lite.hum.refStressDataset', 'ESA Sentinel-2 L2A Threshold Pixel Share'),
      resolution: tr('lite.hum.refStressRes', '10 m AOI-clipped clear optical pixels'),
      formula: 'Low-vigor share (%) = 100 * count(NDVI < 0.30) / count(valid clear AOI pixels)',
      acquisitionDate: sceneDate,
      cloudPct,
      methodNote: tr(
        'lite.hum.refStressNote',
        'Percent shows the share of clear AOI pixels below threshold, not proven damage cause. Walk marked spots with 1-to-1 Locate to inspect.'
      ),
    },
  ]

  const referenceMap: Record<string, ReferenceCitation> = {}
  for (const r of references) referenceMap[r.id] = r

  return {
    hasAnalysis,
    aoiHealthScore,
    conditionLabel,
    conditionTone,
    moistureStatus,
    moistureTone,
    landCoverSummary,
    waterAvailableMm,
    waterAvailableVolumeM3,
    waterAvailableVolumeL,
    waterNeedMm,
    waterVolumeM3,
    dailyWaterMm,
    dailyWaterLiters,
    stressSharePct: typeof stressPct === 'number' && Number.isFinite(stressPct) ? Number(stressPct.toFixed(0)) : null,
    slopeLabel,
    soilSummaryText,
    weatherSummaryText,
    naviSummary,
    skyTheme,
    references,
    referenceMap,
  }
}
