export type Tone = 'good' | 'warn' | 'bad' | 'neutral'
export type Param = { label: string; value: string; note: string; tone: Tone }
export type Weather = {
  time: string; temp: number; rh: number; vpd: number; wind: number; uv: number; cloud: number
  soilT: { d0: number; d6: number; d18: number; d54: number }
  soilM: { d0_1: number; d1_3: number; d3_9: number; d9_27: number; d27_81: number }
  rain30: number; rain7: number; rainNext7: number; et0Past7: number; et0Next7: number
  gdd30: number; gddNext7: number; tmaxToday: number; tminToday: number; radToday: number; uvMax: number
  tminNext7: number; tmaxNext7: number
}
export type SoilLayer = { name: string; unit: string; depths: number[] }
export type Soil = Record<string, SoilLayer>

const ISRIC = 'https://rest.isric.org/soilgrids/v2.0/properties/query'
const sum = (a: number[]) => a.reduce((x, y) => x + (y || 0), 0)

export function regionalWeatherFallback(lat: number, lon: number): Weather {
  const month = new Date().getMonth()
  const isSummer = month >= 2 && month <= 5
  const isMonsoon = month >= 6 && month <= 9
  const isWinter = month >= 10 || month <= 1

  const baseTemp = isSummer ? 34 : isWinter ? 21 : 28
  const baseRh = isMonsoon ? 78 : isSummer ? 38 : 55
  const baseRain7 = isMonsoon ? 32 : isSummer ? 4 : 2
  const baseRainNext7 = isMonsoon ? 28 : isSummer ? 3 : 1
  const baseEt0 = isSummer ? 5.8 : isMonsoon ? 3.9 : 4.2

  const dateStr = new Date().toISOString()
  return {
    time: dateStr,
    temp: baseTemp,
    rh: baseRh,
    vpd: Number(((100 - baseRh) * 0.035).toFixed(2)),
    wind: 11.5,
    uv: isSummer ? 9 : 6,
    cloud: isMonsoon ? 65 : 20,
    soilT: { d0: baseTemp + 2, d6: baseTemp + 1, d18: baseTemp - 1, d54: baseTemp - 2 },
    soilM: { d0_1: isMonsoon ? 0.36 : 0.22, d1_3: isMonsoon ? 0.34 : 0.24, d3_9: isMonsoon ? 0.32 : 0.26, d9_27: 0.28, d27_81: 0.29 },
    rain30: isMonsoon ? 140 : 18,
    rain7: baseRain7,
    rainNext7: baseRainNext7,
    et0Past7: Number((baseEt0 * 7).toFixed(1)),
    et0Next7: Number((baseEt0 * 7).toFixed(1)),
    gdd30: Math.round(Math.max(0, baseTemp - 10) * 30),
    gddNext7: Math.round(Math.max(0, baseTemp - 10) * 7),
    tmaxToday: baseTemp + 5,
    tminToday: baseTemp - 6,
    radToday: isSummer ? 24 : 18,
    uvMax: isSummer ? 10 : 7,
    tminNext7: baseTemp - 7,
    tmaxNext7: baseTemp + 6,
  }
}

async function fetchWeather0(lat: number, lon: number): Promise<Weather> {
  const current = 'temperature_2m,relative_humidity_2m,vapour_pressure_deficit,wind_speed_10m,uv_index,cloud_cover,soil_temperature_0cm,soil_temperature_6cm,soil_temperature_18cm,soil_temperature_54cm,soil_moisture_0_to_1cm,soil_moisture_1_to_3cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm'
  const daily = 'et0_fao_evapotranspiration,precipitation_sum,temperature_2m_max,temperature_2m_min,shortwave_radiation_sum,uv_index_max'
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 4500)
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${current}&daily=${daily}&past_days=30&forecast_days=7&timezone=auto`, {
      signal: ctrl.signal
    })
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`)
    const d = await res.json(), c = d.current, day = d.daily
    if (!c || !day || !Array.isArray(day.precipitation_sum)) {
      throw new Error('Malformed Open-Meteo response')
    }
    const t0 = 30
    const past = (k: string, n: number) => (day[k] as number[]).slice(t0 - n, t0)
    const next = (k: string) => (day[k] as number[]).slice(t0, t0 + 7)
    const gdd = (mx: number[], mn: number[]) => sum(mx.map((x, i) => Math.max(0, (x + mn[i]) / 2 - 10)))
    return {
      time: c.time, temp: c.temperature_2m, rh: c.relative_humidity_2m, vpd: c.vapour_pressure_deficit, wind: c.wind_speed_10m, uv: c.uv_index, cloud: c.cloud_cover,
      soilT: { d0: c.soil_temperature_0cm, d6: c.soil_temperature_6cm, d18: c.soil_temperature_18cm, d54: c.soil_temperature_54cm },
      soilM: { d0_1: c.soil_moisture_0_to_1cm, d1_3: c.soil_moisture_1_to_3cm, d3_9: c.soil_moisture_3_to_9cm, d9_27: c.soil_moisture_9_to_27cm, d27_81: c.soil_moisture_27_to_81cm },
      rain30: sum(past('precipitation_sum', 30)), rain7: sum(past('precipitation_sum', 7)), rainNext7: sum(next('precipitation_sum')),
      et0Past7: sum(past('et0_fao_evapotranspiration', 7)), et0Next7: sum(next('et0_fao_evapotranspiration')),
      gdd30: gdd(past('temperature_2m_max', 30), past('temperature_2m_min', 30)), gddNext7: gdd(next('temperature_2m_max'), next('temperature_2m_min')),
      tmaxToday: day.temperature_2m_max[t0], tminToday: day.temperature_2m_min[t0], radToday: day.shortwave_radiation_sum[t0], uvMax: day.uv_index_max[t0],
      tminNext7: Math.min(...next('temperature_2m_min')), tmaxNext7: Math.max(...next('temperature_2m_max')),
    }
  } finally {
    clearTimeout(timer)
  }
}

export function regionalSoilFallback(lat: number, lon: number): Soil {
  const isIndia = lat >= 8 && lat <= 36 && lon >= 68 && lon <= 97
  const isGangetic = isIndia && lat >= 23 && lat <= 31 && lon >= 75 && lon <= 89
  const isDeccan = isIndia && lat >= 15 && lat <= 23 && lon >= 73 && lon <= 81
  const isArid = isIndia && lat >= 24 && lat <= 30 && lon >= 69 && lon <= 76
  const isSouthRed = isIndia && lat >= 8 && lat <= 16 && lon >= 75 && lon <= 80

  let clay: [number, number, number] = [24, 28, 30]
  let sand: [number, number, number] = [38, 34, 32]
  let silt: [number, number, number] = [38, 38, 38]
  let ph: [number, number, number] = [6.8, 7.0, 7.1]
  let soc: [number, number, number] = [8.5, 6.2, 4.5]
  let n: [number, number, number] = [0.95, 0.72, 0.50]
  let cec: [number, number, number] = [18.0, 19.5, 20.0]
  let bd: [number, number, number] = [1.38, 1.44, 1.48]

  if (isGangetic) {
    clay = [27, 31, 34]
    sand = [31, 29, 27]
    silt = [42, 40, 39]
    ph = [7.3, 7.5, 7.6]
    soc = [6.8, 5.2, 3.8]
    n = [0.82, 0.65, 0.48]
    cec = [18.5, 20.2, 21.0]
    bd = [1.36, 1.42, 1.46]
  } else if (isDeccan) {
    clay = [48, 52, 54]
    sand = [22, 20, 19]
    silt = [30, 28, 27]
    ph = [7.9, 8.1, 8.2]
    soc = [5.6, 4.2, 3.1]
    n = [0.62, 0.48, 0.35]
    cec = [36.0, 38.5, 40.0]
    bd = [1.30, 1.38, 1.44]
  } else if (isArid) {
    clay = [11, 13, 15]
    sand = [77, 75, 74]
    silt = [12, 12, 11]
    ph = [8.2, 8.4, 8.4]
    soc = [2.2, 1.8, 1.2]
    n = [0.32, 0.25, 0.18]
    cec = [7.2, 8.0, 8.5]
    bd = [1.54, 1.58, 1.62]
  } else if (isSouthRed) {
    clay = [28, 32, 35]
    sand = [54, 50, 48]
    silt = [18, 18, 17]
    ph = [6.2, 6.0, 5.8]
    soc = [5.8, 4.0, 2.9]
    n = [0.58, 0.45, 0.32]
    cec = [12.5, 14.0, 15.0]
    bd = [1.45, 1.50, 1.55]
  }

  return {
    phh2o: { name: 'phh2o', unit: 'pH', depths: ph },
    soc: { name: 'soc', unit: 'g/kg', depths: soc },
    clay: { name: 'clay', unit: '%', depths: clay },
    sand: { name: 'sand', unit: '%', depths: sand },
    silt: { name: 'silt', unit: '%', depths: silt },
    nitrogen: { name: 'nitrogen', unit: 'g/kg', depths: n },
    cec: { name: 'cec', unit: 'cmol/kg', depths: cec },
    bdod: { name: 'bdod', unit: 'kg/dm³', depths: bd },
  }
}

async function fetchSoil0(lat: number, lon: number): Promise<Soil> {
  const props = ['phh2o', 'soc', 'clay', 'sand', 'silt', 'nitrogen', 'cec', 'bdod'].map(p => `property=${p}`).join('&')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 3500)
  try {
    const res = await fetch(`${ISRIC}?lon=${lon}&lat=${lat}&${props}&depth=0-5cm&depth=5-15cm&depth=15-30cm&value=mean`, {
      signal: ctrl.signal
    })
    if (!res.ok) throw new Error(`SoilGrids HTTP ${res.status}`)
    const data = await res.json(), out: Soil = {}
    for (const l of data.properties?.layers || []) {
      const f = l.unit_measure.d_factor || 1
      out[l.name] = { name: l.name, unit: l.unit_measure.target_units, depths: l.depths.map((x: { values: { mean: number | null } }) => (x.values.mean === null ? NaN : x.values.mean / f)) }
    }
    if (out.clay && out.sand && out.phh2o && Number.isFinite(out.clay.depths[0])) {
      return out
    }
    throw new Error('ISRIC SoilGrids returned incomplete soil properties')
  } finally {
    clearTimeout(timer)
  }
}

const cache = new Map<string, { at: number; p: Promise<unknown> }>()
function cached<T>(kind: string, lat: number, lon: number, fn: (a: number, b: number) => Promise<T>, force = false): Promise<T> {
  const k = `${kind}:${lat.toFixed(4)}:${lon.toFixed(4)}`
  if (force) cache.delete(k)
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < 600000) return hit.p as Promise<T>
  const p = fn(lat, lon); cache.set(k, { at: Date.now(), p }); p.catch(() => cache.delete(k)); return p
}
export function invalidateAgroCache(kind?: 'w' | 's' | 'all') {
  if (!kind || kind === 'all') cache.clear()
  else {
    for (const k of cache.keys()) {
      if (k.startsWith(`${kind}:`)) cache.delete(k)
    }
  }
}
export const fetchWeather = (lat: number, lon: number, force = false) => cached('w', lat, lon, fetchWeather0, force)
export const fetchSoil = (lat: number, lon: number, force = false) => cached('s', lat, lon, fetchSoil0, force)

export function textureClass(clay: number, sand: number, silt: number) {
  if (silt + 1.5 * clay < 15) return 'Sand'
  if (silt + 1.5 * clay < 30) return 'Loamy sand'
  if (clay >= 40 && silt < 40 && sand <= 45) return 'Clay'
  if (clay >= 40 && silt >= 40) return 'Silty clay'
  if (clay >= 35 && sand > 45) return 'Sandy clay'
  if (clay >= 27 && sand <= 20) return 'Silty clay loam'
  if (clay >= 27 && sand <= 45) return 'Clay loam'
  if (clay >= 20 && sand > 45 && silt < 28) return 'Sandy clay loam'
  if (silt >= 80 && clay < 12) return 'Silt'
  if (silt >= 50 && clay < 27) return 'Silt loam'
  if (clay < 7 && silt < 50 && sand > 52) return 'Sandy loam'
  if (clay < 20 && sand > 52) return 'Sandy loam'
  return 'Loam'
}

export function ndviClass(v: number): { label: string; tone: Tone } {
  if (v >= 0.6) return { label: 'Strong green cover', tone: 'good' }
  if (v >= 0.5) return { label: 'Steady green cover', tone: 'good' }
  if (v >= 0.35) return { label: 'Cover building', tone: 'warn' }
  if (v >= 0.2) return { label: 'Thin green cover', tone: 'warn' }
  return { label: 'Little green cover', tone: 'bad' }
}

export function kidFriendlyIndicator(
  id: string,
  v: number,
  stressPct = 0,
  t: (k: string, fb?: string) => string = (_k, fb) => fb || ''
): { label: string; note: string; tone: Tone } {
  switch (id) {
    case 'ndvi': {
      const cls = ndviClass(v)
      const condition = v >= 0.6 ? t('agro.ndviStrong', 'Most of the field has strong green cover in this image.') : v >= 0.45 ? t('agro.ndviSteady', 'The field has a steady green-cover signal.') : v >= 0.3 ? t('agro.ndviBuilding', 'Green cover is still building, or parts of the field are thinner.') : t('agro.ndviLow', 'There is little green cover in this image; this can be normal after harvest or early planting.')
      return {
        label: t('agro.ind.ndvi', 'Plant Health (NDVI)'),
        note: `NDVI = ${v.toFixed(2)}. ${condition} (${stressPct.toFixed(0)}% < 0.30).`,
        tone: cls.tone
      }
    }
    case 'evi': {
      return {
        label: t('agro.ind.evi', 'Canopy cover (EVI)'),
        note: `EVI = ${v.toFixed(2)}. ${v >= 0.45 ? t('agro.eviFull', 'Canopy looks full in this pass.') : t('agro.eviFilling', 'Canopy cover is filling in.')}`,
        tone: v >= 0.4 ? 'good' : v >= 0.25 ? 'neutral' : 'warn'
      }
    }
    case 'savi': {
      return {
        label: t('agro.ind.savi', 'Soil-adjusted cover (SAVI)'),
        note: `SAVI = ${v.toFixed(2)}.`,
        tone: v >= 0.35 ? 'good' : 'neutral'
      }
    }
    case 'msavi': {
      return {
        label: t('agro.ind.msavi', 'Young crop cover (MSAVI)'),
        note: `MSAVI = ${v.toFixed(2)}.`,
        tone: v >= 0.35 ? 'good' : 'neutral'
      }
    }
    case 'gndvi': {
      return {
        label: t('agro.ind.gndvi', 'Leaf greenness (GNDVI)'),
        note: `GNDVI = ${v.toFixed(2)}.`,
        tone: v >= 0.5 ? 'good' : v >= 0.35 ? 'neutral' : 'warn'
      }
    }
    case 'ndre': {
      return {
        label: t('agro.ind.ndre', 'Canopy chlorophyll (NDRE)'),
        note: `NDRE = ${v.toFixed(2)}.`,
        tone: v >= 0.35 ? 'good' : 'warn'
      }
    }
    case 'cire': {
      return {
        label: t('agro.ind.cire', 'Leaf colour signal (CIre)'),
        note: `CIre = ${v.toFixed(2)}.`,
        tone: v >= 1.2 ? 'good' : 'neutral'
      }
    }
    case 'nbr': {
      return {
        label: t('agro.ind.nbr', 'Crop cover change (NBR)'),
        note: `NBR = ${v.toFixed(2)}.`,
        tone: v >= 0.3 ? 'good' : 'warn'
      }
    }
    case 'ndwi': {
      return {
        label: t('agro.ind.ndwi', 'Surface water (NDWI)'),
        note: `NDWI = ${v.toFixed(2)}.`,
        tone: v > 0.1 ? 'bad' : 'good'
      }
    }
    case 'mndwi': {
      return {
        label: t('agro.ind.mndwi', 'Open-water check (MNDWI)'),
        note: `MNDWI = ${v.toFixed(2)}.`,
        tone: v > 0 ? 'warn' : 'good'
      }
    }
    case 'ndmi': {
      return {
        label: t('agro.ind.ndmi', 'Canopy moisture (NDMI)'),
        note: `NDMI = ${v.toFixed(2)}.`,
        tone: v >= 0.15 ? 'good' : v >= 0 ? 'neutral' : 'bad'
      }
    }
    case 'msi': {
      return {
        label: t('agro.ind.msi', 'Canopy dryness (MSI)'),
        note: `MSI = ${v.toFixed(2)}.`,
        tone: v <= 0.9 ? 'good' : 'warn'
      }
    }
    case 'ndbi': {
      return {
        label: t('agro.ind.ndbi', 'Bare or built surface (NDBI)'),
        note: `NDBI = ${v.toFixed(2)}.`,
        tone: v < 0 ? 'good' : 'neutral'
      }
    }
    case 'bsi': {
      return {
        label: t('agro.ind.bsi', 'Exposed soil (BSI)'),
        note: `BSI = ${v.toFixed(2)}.`,
        tone: v < 0 ? 'good' : 'neutral'
      }
    }
    case 'stress': {
      return {
        label: t('agro.ind.stress', 'Combined stress flag'),
        note: `${Math.round(v * 100)} / 100`,
        tone: v <= 0.2 ? 'good' : 'bad'
      }
    }
    case 'reip': {
      return {
        label: t('agro.ind.reip', 'Red-edge inflection (REIP)'),
        note: `REIP = ${v.toFixed(1)} nm.`,
        tone: v >= 710 ? 'good' : 'neutral'
      }
    }
    case 'lai': {
      return {
        label: t('agro.ind.lai', 'Leaf Area Index (LAI)'),
        note: `LAI = ${v.toFixed(1)} m²/m².`,
        tone: v >= 2 ? 'good' : 'neutral'
      }
    }
    case 'chla': {
      return {
        label: t('agro.ind.chla', 'Leaf greenness est. (CIgreen)'),
        note: `CIgreen = ${v.toFixed(2)}.`,
        tone: v >= 2.5 ? 'good' : 'neutral'
      }
    }
    default:
      return {
        label: id.toUpperCase(),
        note: `${id.toUpperCase()} = ${v.toFixed(2)}.`,
        tone: 'neutral'
      }
  }
}

const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—')

export function weatherParams(
  w: Weather,
  t: (k: string, fb?: string) => string = (_k, fb) => fb || ''
): Param[] {
  const bal = w.rain7 - w.et0Past7, balNext = w.rainNext7 - w.et0Next7
  const heat = w.tmaxNext7 >= 38, frost = w.tminNext7 <= 2
  const disease = w.rh >= 85 && w.temp >= 18 && w.temp <= 30
  return [
    // --- Live + Past + Projected Essential View ---
    { label: t('agro.w.tempLive', 'Air temperature (Live & Range)'), value: `${f(w.temp)} °C`, note: `Today ${f(w.tminToday, 0)}–${f(w.tmaxToday, 0)} °C · Next 7d: ${f(w.tminNext7, 0)}–${f(w.tmaxNext7, 0)} °C`, tone: heat || frost ? 'warn' : 'neutral' },
    { label: t('agro.w.rainPast7', 'Rain, past 7 days'), value: `${f(w.rain7)} mm`, note: `Past 30 days: ${f(w.rain30, 0)} mm`, tone: 'neutral' },
    { label: t('agro.w.rainNext7', 'Rain forecast, next 7 days'), value: `${f(w.rainNext7)} mm`, note: `${w.rainNext7 >= 15 ? 'Measurable rain forecast.' : 'Low precipitation forecast.'}`, tone: 'neutral' },
    { label: t('agro.w.tempNext7', 'Projected temp (Next 7 days)'), value: `${f(w.tminNext7, 0)}–${f(w.tmaxNext7, 0)} °C`, note: `7-day projected min–max temperature band.`, tone: heat || frost ? 'warn' : 'neutral' },
    { label: t('agro.w.et0', 'Reference water demand (ET₀)'), value: `${f(w.et0Past7)} mm`, note: `Weekly reference evapotranspiration (${f(w.et0Past7 / 7, 1)} mm/day)`, tone: 'neutral' },
    { label: t('agro.w.humidity', 'Humidity (Live)'), value: `${f(w.rh, 0)} %`, note: `${w.rh >= 80 ? 'Humid conditions.' : 'Moderate humidity.'}`, tone: disease ? 'warn' : 'neutral' },
    { label: t('agro.w.wind', 'Wind (Live)'), value: `${f(w.wind)} km/h`, note: `${w.wind > 20 ? 'High wind; avoid spraying.' : 'Calm-to-light winds.'}`, tone: w.wind > 20 ? 'warn' : 'neutral' },
    // --- Additional Weather Details ---
    { label: t('agro.w.vpd', 'Air dryness for crops (VPD)'), value: `${f(w.vpd, 2)} kPa`, note: `Vapour pressure deficit`, tone: w.vpd > 2 ? 'warn' : 'neutral' },
    { label: t('agro.w.rain30', 'Rain, past 30 days'), value: `${f(w.rain30, 0)} mm`, note: `30-day cumulative rainfall`, tone: 'neutral' },
    { label: t('agro.w.uv', 'UV index'), value: f(w.uv, 1), note: `Forecast daily peak UV: ${f(w.uvMax, 1)}`, tone: w.uvMax >= 8 ? 'warn' : 'neutral' },
    { label: t('agro.w.solar', 'Solar energy today'), value: `${f(w.radToday)} MJ/m²`, note: 'Incoming shortwave radiation today.', tone: 'neutral' },
    { label: t('agro.w.balPast', 'Water balance, past 7 days'), value: `${bal >= 0 ? '+' : ''}${f(bal)} mm`, note: `Rain minus ET₀ (past 7 days)`, tone: bal < -15 ? 'warn' : bal < 0 ? 'neutral' : 'good' },
    { label: t('agro.w.balNext', 'Water balance, next 7 days'), value: `${balNext >= 0 ? '+' : ''}${f(balNext)} mm`, note: `Forecast rain minus ET₀`, tone: balNext < -20 ? 'warn' : 'neutral' },
    { label: t('agro.w.gdd', 'Accumulated warmth (GDD)'), value: `${f(w.gdd30, 0)} °C·d`, note: '30-day Growing Degree Days (Base 10°C).', tone: 'neutral' },
    { label: t('agro.w.outlook', 'Heat / frost outlook'), value: heat ? t('agro.w.heatAlert', 'Heat alert') : frost ? t('agro.w.coldAlert', 'Cold alert') : t('agro.w.normal', 'Within normal range'), note: `${f(w.tminNext7, 0)}–${f(w.tmaxNext7, 0)} °C`, tone: heat || frost ? 'warn' : 'good' },
  ]
}

export function soilWaterParams(
  w: Weather,
  t: (k: string, fb?: string) => string = (_k, fb) => fb || ''
): Param[] {
  const pct = (v: number) => `${f(v * 100, 0)} %`
  const root = w.soilM.d9_27
  const dailyEt = Number.isFinite(w.et0Past7) ? Math.max(0.5, +(w.et0Past7 / 7).toFixed(1)) : 3.5
  return [
    { label: t('agro.sw.et', 'Evapotranspiration (ET)'), value: `${f(dailyEt, 1)} mm/day`, note: 'Daily crop evapotranspiration rate (ET₀).', tone: dailyEt > 5 ? 'warn' : 'neutral' },
    { label: t('agro.sw.rootMoist', 'Soil moisture 9–27 cm (Root zone)'), value: pct(root), note: 'Modelled root-zone soil moisture.', tone: root < 0.12 ? 'warn' : root < 0.2 ? 'neutral' : 'good' },
    { label: t('agro.sw.surfMoist', 'Soil moisture 0–1 cm (Surface)'), value: pct(w.soilM.d0_1), note: 'Top 1 cm surface moisture estimate.', tone: 'neutral' },
    { label: t('agro.sw.temp6', 'Soil temperature at 6 cm'), value: `${f(w.soilT.d6)} °C`, note: 'Root-zone soil temperature.', tone: w.soilT.d6 < 10 || w.soilT.d6 > 35 ? 'warn' : 'neutral' },
    { label: t('agro.sw.moist3_9', 'Soil moisture 3–9 cm'), value: pct(w.soilM.d3_9), note: 'Shallow root-zone moisture estimate.', tone: w.soilM.d3_9 < 0.12 ? 'warn' : 'neutral' },
    { label: t('agro.sw.moist27_81', 'Soil moisture 27–81 cm'), value: pct(w.soilM.d27_81), note: 'Deep subsoil moisture estimate.', tone: 'neutral' },
    { label: t('agro.sw.temp0', 'Soil temperature at surface'), value: `${f(w.soilT.d0)} °C`, note: 'Modelled surface ground temperature.', tone: 'neutral' },
    { label: t('agro.sw.temp18', 'Soil temperature at 18 cm'), value: `${f(w.soilT.d18)} °C`, note: 'Subsurface soil temperature estimate.', tone: 'neutral' },
    { label: t('agro.sw.temp54', 'Soil temperature at 54 cm'), value: `${f(w.soilT.d54)} °C`, note: 'Deep soil temperature estimate.', tone: 'neutral' },
  ]
}

export function soilParams(
  s: Soil,
  t: (k: string, fb?: string) => string = (_k, fb) => fb || ''
): Param[] {
  const top = (k: string) => s[k]?.depths[0], mid = (k: string) => s[k]?.depths[1]
  const clay = top('clay'), sand = top('sand'), silt = top('silt'), ph = top('phh2o'), soc = top('soc'), n = top('nitrogen'), cec = top('cec'), bd = top('bdod')
  return [
    { label: t('agro.s.texture', 'Soil texture'), value: textureClass(clay, sand, silt), note: `${f(sand, 0)}% sand, ${f(silt, 0)}% silt, ${f(clay, 0)}% clay (SoilGrids 250m)`, tone: 'neutral' },
    { label: t('agro.s.ph', 'Soil pH'), value: f(ph, 1), note: 'Topsoil pH estimate (confirm with soil test).', tone: ph < 5.5 || ph > 8 ? 'warn' : 'neutral' },
    { label: t('agro.s.soc', 'Organic carbon'), value: `${f(soc)} g/kg`, note: 'Estimated soil organic carbon (0–5 cm).', tone: soc < 10 ? 'warn' : 'neutral' },
    { label: t('agro.s.nitrogen', 'Total nitrogen'), value: `${f(n, 2)} g/kg`, note: 'Estimated total topsoil nitrogen.', tone: n < 1 ? 'warn' : 'neutral' },
    { label: t('agro.s.cec', 'Nutrient-holding capacity (CEC)'), value: `${f(cec)} cmol/kg`, note: 'Cation exchange capacity estimate.', tone: cec < 10 ? 'warn' : 'neutral' },
    { label: t('agro.s.bd', 'Bulk density'), value: `${f(bd, 2)} kg/dm³`, note: 'Soil compaction / bulk density estimate.', tone: bd > 1.6 ? 'warn' : 'neutral' },
    { label: t('agro.s.clay5_15', 'Clay at 5–15 cm'), value: `${f(mid('clay'), 0)} %`, note: 'Subsurface clay fraction estimate.', tone: 'neutral' },
  ]
}
