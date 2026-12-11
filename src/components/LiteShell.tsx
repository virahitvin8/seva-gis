import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Droplets,
  HelpCircle,
  Info,
  Layers,
  LocateFixed,
  LogOut,
  Map as MapIcon,
  Menu,
  Navigation,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Sprout,
  Sun,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { textureClass, type Soil, type Weather } from '../lib/agro'
import { parseBoundary, validateAoiGeometry } from '../lib/geo'
import { humanizeAoiCondition, type ReferenceCitation } from '../lib/humanizeMetrics'
import { useI18n } from '../lib/i18n'
import { computeObservationQuality } from '../lib/observationQuality'
import { getWhatsAppUri } from '../lib/openSmsGateway'
import type { Analysis, SceneOpts, WeekRec } from '../lib/seva'
import { buildStageAdvisory, type CropLifecycleStage, type StageAdvisoryOutput } from '../lib/cropStageAdvisor'
import IndicatorMap from '../IndicatorMap'
import Lang from '../Lang'
import { MitraAvatar } from '../Mitra'
import Wordmark from '../Wordmark'
import { logoMark as brandLogo } from '../assets/brand'
import MobileBottomNav from './MobileBottomNav'

export const MAX_MOBILE_FARMS = 5

export interface LiteFarm {
  id: string
  name: string
  location: string
  crop: string
  area: number
  lat: number
  lon: number
  status: string
  ndvi?: number
  moisture?: number
  rain?: number
  elevation?: number
  sample: boolean
  analysis?: Analysis
  polygon?: [number, number][]
  passes?: WeekRec[]
}

export interface LiteShellProps {
  farms: LiteFarm[]
  farm: LiteFarm | null
  selectedId: string
  loading: boolean
  opts: SceneOpts
  who: { id: string; name: string; email: string; isGoogle?: boolean; picture?: string }
  driveConnected: boolean
  onSelectFarm: (id: string) => void
  onRemoveFarm: (farm: LiteFarm) => void
  onRefresh: (farm?: LiteFarm, nextOpts?: SceneOpts) => void
  onOpenAdd: () => void
  onDetectGps: () => void
  onOpenRemoteScout?: () => void
  onOpenModal: (modal: string) => void
  onConnectGoogle: () => void
  onSignOut: () => void
  onSaveWalkedBoundary: (ring: [number, number][], name: string, measuredHa: number) => void
}

const CROP_STAGES = [
  { id: 'land_prep', labelKey: 'lite.stage.landPrep', fallback: 'Land Prep', stagePrompt: 'Land Preparation' },
  { id: 'sowing', labelKey: 'lite.stage.sowing', fallback: 'Sowing', stagePrompt: 'Sowing & Germination' },
  { id: 'vegetative', labelKey: 'lite.stage.vegetative', fallback: 'Growing', stagePrompt: 'Vegetative Growth' },
  { id: 'flowering', labelKey: 'lite.stage.flowering', fallback: 'Flowering', stagePrompt: 'Flowering & Grain Fill' },
  { id: 'harvesting', labelKey: 'lite.stage.harvesting', fallback: 'Harvest', stagePrompt: 'Maturity & Harvesting' },
] as const

const SKY_PALETTES: Record<'sunny' | 'rain' | 'dry' | 'harvest', {
  bg: string
  text: string
  subBg: string
  hillBack: string
  hillFront: string
  sunColor: string
}> = {
  sunny: {
    bg: 'linear-gradient(155deg, #bae6fd 0%, #7dd3fc 42%, #bbf7d0 100%)',
    text: '#082f49',
    subBg: 'rgba(255,255,255,0.92)',
    hillBack: 'rgba(16, 185, 129, 0.34)',
    hillFront: 'rgba(5, 150, 105, 0.45)',
    sunColor: '#fef08a',
  },
  rain: {
    bg: 'linear-gradient(155deg, #1e293b 0%, #334155 55%, #475569 100%)',
    text: '#f8fafc',
    subBg: 'rgba(255,255,255,0.95)',
    hillBack: 'rgba(15, 118, 110, 0.42)',
    hillFront: 'rgba(6, 78, 59, 0.55)',
    sunColor: '#bae6fd',
  },
  dry: {
    bg: 'linear-gradient(155deg, #bae6fd 0%, #fde68a 58%, #fef3c7 100%)',
    text: '#0f172a',
    subBg: 'rgba(255,255,255,0.93)',
    hillBack: 'rgba(217, 119, 6, 0.28)',
    hillFront: 'rgba(180, 83, 9, 0.36)',
    sunColor: '#fde047',
  },
  harvest: {
    bg: 'linear-gradient(155deg, #a7f3d0 0%, #fef3c7 52%, #fed7aa 100%)',
    text: '#0f172a',
    subBg: 'rgba(255,255,255,0.93)',
    hillBack: 'rgba(245, 158, 11, 0.34)',
    hillFront: 'rgba(180, 83, 9, 0.42)',
    sunColor: '#fef08a',
  },
}

interface RealWeatherState {
  weather: Weather
  weatherCode: number
}

const sumNums = (arr: unknown[]): number =>
  arr.reduce<number>((acc, val) => acc + (typeof val === 'number' && Number.isFinite(val) ? val : 0), 0)

async function fetchRealOpenMeteoWeather(lat: number, lon: number, signal?: AbortSignal): Promise<RealWeatherState> {
  const current =
    'temperature_2m,relative_humidity_2m,vapour_pressure_deficit,wind_speed_10m,uv_index,cloud_cover,weather_code,soil_moisture_9_to_27cm'
  const daily = 'et0_fao_evapotranspiration,precipitation_sum,temperature_2m_max,temperature_2m_min'
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${current}&daily=${daily}&past_days=7&forecast_days=7&timezone=auto`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true })
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`)
    const data = await res.json()
    const c = data?.current
    const day = data?.daily
    if (!c || !day || !Array.isArray(day.precipitation_sum)) {
      throw new Error('Malformed Open-Meteo response')
    }
    const splitIdx = Math.max(0, day.precipitation_sum.length - 7)
    const pastRain = day.precipitation_sum.slice(0, splitIdx)
    const nextRain = day.precipitation_sum.slice(splitIdx)
    const pastEt0 = Array.isArray(day.et0_fao_evapotranspiration) ? day.et0_fao_evapotranspiration.slice(0, splitIdx) : []
    const nextEt0 = Array.isArray(day.et0_fao_evapotranspiration) ? day.et0_fao_evapotranspiration.slice(splitIdx) : []
    const nextTmax = Array.isArray(day.temperature_2m_max) ? day.temperature_2m_max.slice(splitIdx).filter(Number.isFinite) : []
    const nextTmin = Array.isArray(day.temperature_2m_min) ? day.temperature_2m_min.slice(splitIdx).filter(Number.isFinite) : []

    const rainNext7 = sumNums(nextRain)
    const rain7 = sumNums(pastRain)
    const et0Next7 = sumNums(nextEt0)
    const et0Past7 = sumNums(pastEt0)
    const soil9_27 =
      typeof c.soil_moisture_9_to_27cm === 'number' && Number.isFinite(c.soil_moisture_9_to_27cm)
        ? c.soil_moisture_9_to_27cm
        : 0

    return {
      weatherCode: typeof c.weather_code === 'number' ? c.weather_code : 0,
      weather: {
        time: String(c.time || ''),
        temp: Number(c.temperature_2m ?? NaN),
        rh: Number(c.relative_humidity_2m ?? NaN),
        vpd: Number(c.vapour_pressure_deficit ?? NaN),
        wind: Number(c.wind_speed_10m ?? NaN),
        uv: Number(c.uv_index ?? NaN),
        cloud: Number(c.cloud_cover ?? NaN),
        soilT: { d0: NaN, d6: NaN, d18: NaN, d54: NaN },
        soilM: { d0_1: soil9_27, d1_3: soil9_27, d3_9: soil9_27, d9_27: soil9_27, d27_81: soil9_27 },
        rain30: rain7,
        rain7,
        rainNext7,
        et0Past7,
        et0Next7,
        gdd30: 0,
        gddNext7: 0,
        tmaxToday: nextTmax[0] ?? Number(c.temperature_2m ?? NaN),
        tminToday: nextTmin[0] ?? Number(c.temperature_2m ?? NaN),
        radToday: NaN,
        uvMax: Number(c.uv_index ?? NaN),
        tminNext7: nextTmin.length ? Math.min(...nextTmin) : Number(c.temperature_2m ?? NaN),
        tmaxNext7: nextTmax.length ? Math.max(...nextTmax) : Number(c.temperature_2m ?? NaN),
      },
    }
  } finally {
    clearTimeout(timer)
  }
}

async function fetchRealSoilGrids(lat: number, lon: number, signal?: AbortSignal): Promise<Soil> {
  const params = 'property=sand&property=clay&property=silt&property=phh2o&depth=0-5cm&depth=5-15cm&depth=15-30cm&value=mean'
  const url = `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}&${params}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8500)
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true })
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`SoilGrids HTTP ${res.status}`)
    const data = await res.json()
    const layers = data?.properties?.layers
    if (!Array.isArray(layers) || layers.length === 0) throw new Error('No SoilGrids layers at coordinate')
    const out: Soil = {}
    for (const layer of layers) {
      const name = String(layer.name || '')
      const conv = Number(layer?.unit_measure?.d_factor || 10)
      const depths = Array.isArray(layer.depths)
        ? layer.depths.map((d: { values?: { mean?: number } }) => {
            const raw = d?.values?.mean
            return typeof raw === 'number' && Number.isFinite(raw) ? raw / conv : NaN
          })
        : []
      if (name) out[name] = { name, unit: String(layer?.unit_measure?.target_units || ''), depths }
    }
    if (!out.sand || !out.clay || !out.silt) throw new Error('Incomplete SoilGrids fractions')
    return out
  } finally {
    clearTimeout(timer)
  }
}

export default function LiteShell({
  farms,
  farm,
  selectedId,
  loading,
  opts,
  who,
  driveConnected,
  onSelectFarm,
  onRemoveFarm,
  onRefresh,
  onOpenAdd,
  onDetectGps,
  onOpenModal,
  onConnectGoogle,
  onSignOut,
  onSaveWalkedBoundary,
}: LiteShellProps) {
  const { t, lang, setLang } = useI18n()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [healthOverlayOn, setHealthOverlayOn] = useState(true)
  const [weatherState, setWeatherState] = useState<RealWeatherState | null>(null)
  const [weatherErr, setWeatherErr] = useState('')
  const [soil, setSoil] = useState<Soil | null>(null)
  const [soilErr, setSoilErr] = useState('')
  const [activeRef, setActiveRef] = useState<ReferenceCitation | null>(null)
  const [mapFocus, setMapFocus] = useState(false)
  const [drawerUploadErr, setDrawerUploadErr] = useState('')
  const [farmCapToast, setFarmCapToast] = useState('')
  const drawerFileRef = useRef<HTMLInputElement | null>(null)

  // Scrolling Banner Carousel index
  const [bannerIdx, setBannerIdx] = useState(0)

  // Open-source, zero-API-key Stage-by-Stage Crop Advisor
  const [selectedStageId, setSelectedStageId] = useState<CropLifecycleStage>('vegetative')
  const [aiResult, setAiResult] = useState<StageAdvisoryOutput | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [speaking, setSpeaking] = useState(false)

  const quality = useMemo(
    () => computeObservationQuality({ analysis: farm?.analysis, polygonLength: farm?.polygon?.length ?? 0 }),
    [farm?.analysis, farm?.polygon?.length]
  )

  const tryOpenAdd = () => {
    if (farms.length >= MAX_MOBILE_FARMS) {
      setFarmCapToast(
        t('lite.maxFarmsError', `You can monitor up to ${MAX_MOBILE_FARMS} farms in the mobile app. Remove an old plot to add a new one.`)
      )
      setTimeout(() => setFarmCapToast(''), 4500)
      return
    }
    onOpenAdd()
  }

  // Respect prefers-reduced-motion when advancing trust/live carousel
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return
    const timer = window.setInterval(() => {
      setBannerIdx(i => (i + 1) % 3)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [])

  // Stop speech cleanly on unmount or farm switch
  useEffect(() => {
    return () => {
      try {
        window.speechSynthesis?.cancel()
      } catch {}
    }
  }, [farm?.id])

  // Escape dismissal for Reference Modal & Drawer
  useEffect(() => {
    if (!activeRef && !drawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeRef) setActiveRef(null)
        else if (drawerOpen) setDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeRef, drawerOpen])

  // Ensure clipped AOI & simplified NDVI Red/Green overlay stay active in Mobile mode
  useEffect(() => {
    if (!farm) return
    window.dispatchEvent(new CustomEvent('seva-set-aoi-clip', { detail: { clipped: true } }))
    window.dispatchEvent(new CustomEvent('seva-apply-indicator-layer', { detail: { layerId: 'ndvi', enabled: healthOverlayOn } }))
  }, [farm?.id, healthOverlayOn])

  const loadWeatherAndSoil = useCallback(
    (lat: number, lon: number, ctrl?: AbortController) => {
      setWeatherErr('')
      setSoilErr('')
      setWeatherState(null)
      setSoil(null)
      fetchRealOpenMeteoWeather(lat, lon, ctrl?.signal)
        .then(res => setWeatherState(res))
        .catch((err: unknown) => {
          if (ctrl?.signal.aborted) return
          setWeatherErr(err instanceof Error ? err.message : t('lite.err.weather', 'Open-Meteo unavailable'))
        })
      fetchRealSoilGrids(lat, lon, ctrl?.signal)
        .then(res => setSoil(res))
        .catch((err: unknown) => {
          if (ctrl?.signal.aborted) return
          setSoilErr(err instanceof Error ? err.message : t('lite.err.soil', 'SoilGrids unavailable'))
        })
    },
    [t]
  )

  useEffect(() => {
    if (!farm) {
      setWeatherState(null)
      setSoil(null)
      setAiResult(null)
      return
    }
    const ctrl = new AbortController()
    loadWeatherAndSoil(farm.lat, farm.lon, ctrl)
    return () => ctrl.abort()
  }, [farm?.id, farm?.lat, farm?.lon, loadWeatherAndSoil])

  const soilSummary = useMemo(() => {
    if (!soil) return null
    const avg = (k: string) => {
      const vals = (soil[k]?.depths ?? []).slice(0, 3).filter(Number.isFinite)
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN
    }
    const sand = avg('sand'), clay = avg('clay'), silt = avg('silt'), ph = avg('phh2o')
    if (![sand, clay, silt].every(Number.isFinite)) return null
    return {
      texture: textureClass(clay, sand, silt),
      sand: Math.round(sand),
      clay: Math.round(clay),
      silt: Math.round(silt),
      ph: Number.isFinite(ph) ? ph.toFixed(1) : '—',
    }
  }, [soil])

  const weather = weatherState?.weather ?? null

  const cond = useMemo(
    () =>
      humanizeAoiCondition({
        areaHa: farm?.area,
        analysis: farm?.analysis,
        rain7dMm: weather?.rain7 ?? farm?.rain,
        rainNext7Mm: weather?.rainNext7,
        et0Next7Mm: weather?.et0Next7,
        et0Past7Mm: weather?.et0Past7,
        soilMoisturePct: weather ? Math.round(weather.soilM.d9_27 * 100) : undefined,
        elevationM: farm?.analysis?.elevMean ?? farm?.elevation,
        tempC: weather && Number.isFinite(weather.temp) ? weather.temp : undefined,
        weatherCode: weatherState?.weatherCode,
        weatherDate: weather?.time,
        cloudPct: weather && Number.isFinite(weather.cloud) ? weather.cloud : undefined,
        soilTexture: soilSummary?.texture,
        soilPh: soilSummary?.ph,
        t,
      }),
    [farm, weather, weatherState?.weatherCode, soilSummary, t]
  )

  const runStageAdvisor = useCallback(
    (stageId: CropLifecycleStage) => {
      if (!farm) return
      setSelectedStageId(stageId)
      setAiBusy(true)
      try {
        const res = buildStageAdvisory({
          farmName: farm.name,
          cropName: farm.crop || undefined,
          stage: stageId,
          locale: lang,
          ndvi: farm.analysis?.ndvi?.mean ?? null,
          ndmi: farm.analysis?.ndmi?.mean ?? null,
          ndre: farm.analysis?.means?.ndre ?? null,
          bsi: farm.analysis?.means?.bsi ?? null,
          rain7Past: weather?.rain7 ?? farm.rain ?? null,
          rain7Next: weather?.rainNext7 ?? null,
          et0Week: weather?.et0Next7 ?? null,
          tempMax: weather?.temp ?? null,
          tempMin: null,
          soilPh: soilSummary?.ph ? (Number.isFinite(parseFloat(soilSummary.ph)) ? parseFloat(soilSummary.ph) : null) : null,
          slopeDeg: farm.analysis?.slopeDeg ?? null,
          sarCount: 0,
        })
        setAiResult(res)
      } finally {
        setAiBusy(false)
      }
    },
    [farm, weather, soilSummary?.ph, lang]
  )

  // Refresh stage advice cleanly whenever active farm, satellite analysis, stage or language changes
  useEffect(() => {
    if (!farm) return
    runStageAdvisor(selectedStageId)
  }, [farm?.id, farm?.analysis?.scene?.id, selectedStageId, lang, runStageAdvisor])

  const localizedAiText = aiResult ? aiResult.voiceText : ''

  const toggleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !localizedAiText) return
    if (speaking) {
      window.speechSynthesis.cancel()
      setSpeaking(false)
      return
    }
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(localizedAiText)
    utter.lang = lang === 'te' ? 'te-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN'
    utter.rate = 0.95
    utter.onend = () => setSpeaking(false)
    utter.onerror = () => setSpeaking(false)
    setSpeaking(true)
    window.speechSynthesis.speak(utter)
  }

  const handleDrawerFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (farms.length >= MAX_MOBILE_FARMS) {
      setDrawerUploadErr(t('lite.maxFarmsError', `Maximum ${MAX_MOBILE_FARMS} farms allowed.`))
      return
    }
    setDrawerUploadErr('')
    try {
      const ring = await parseBoundary(file)
      const valid = validateAoiGeometry(ring)
      if (!valid.valid) {
        setDrawerUploadErr(valid.error || t('lite.gps.uploadNoGeom', 'No valid field boundary polygon found in file.'))
        return
      }
      const fieldName = file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Field'
      onSaveWalkedBoundary(valid.closedRing, fieldName, valid.areaHa)
      setDrawerOpen(false)
    } catch (err: unknown) {
      setDrawerUploadErr(err instanceof Error ? err.message : t('lite.gps.uploadErr', 'Could not read boundary file.'))
    }
  }

  const bannerSlides = useMemo(() => {
    const passDate = farm?.analysis?.scene?.datetime?.slice(0, 10)
    return [
      {
        badge: t('lite.banner.liveTag', 'LIVE SATELLITE & CONFIDENCE'),
        title: quality.hasLivePass && quality.accuracyPct !== null
          ? `${t('lite.banner.qualityPrefix', 'Live Pass Quality')}: ~${quality.accuracyPct}% (${t('quality.estimateTag', 'estimate')})`
          : t('lite.banner.awaitingPass', 'Live ESA Sentinel-2 Passes · Every 5 Days'),
        body: passDate
          ? `${t('lite.banner.latestPass', 'Latest clear observation')}: ${passDate} · ${t('lite.banner.cloudLabel', 'Cloud')}: ${quality?.cloudPct ?? 0}%`
          : t('lite.banner.liveSub', '100% real Copernicus satellite telemetry paired with Open-Meteo weather and SoilGrids.'),
        bg: 'linear-gradient(135deg, #065f46 0%, #047857 100%)',
      },
      {
        badge: t('lite.banner.groundTag', 'GROUND TRUTHING FIRST'),
        title: t('lite.banner.groundTitle', 'Always Check Red Patches With Your Own Eyes'),
        body: t('lite.banner.groundBody', 'Satellites flag where canopy differs; walking those spots ensures right water and urea dosing.'),
        bg: 'linear-gradient(135deg, #0369a1 0%, #0284c7 100%)',
      },
      {
        badge: t('lite.banner.trustTag', 'FARMER TRUST & OPEN SCIENCE'),
        title: t('lite.banner.quote', '"Clear science in your hand — where satellites meet soil."'),
        body: t('lite.banner.privacyBody', 'Free open-source farmer companion · Boundaries stay safely on your device.'),
        bg: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
      },
    ]
  }, [quality, farm?.analysis?.scene?.datetime, t])

  const palette = SKY_PALETTES[cond.skyTheme]
  const currentBanner = bannerSlides[bannerIdx % bannerSlides.length]

  return (
    <div id="lite-shell-root" style={{ minHeight: '100vh', background: '#f1f5f9', color: '#0f172a', paddingBottom: 96 }}>
      {/* Clean Farmer App Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 900,
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            data-tour="lite-menu"
            onClick={() => setDrawerOpen(true)}
            aria-label={t('shell.openNav', 'Open menu')}
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: '#f8fafc',
              border: '1.5px solid #cbd5e1',
              color: '#0f172a',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <Menu size={20} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <img
              src={brandLogo}
              alt="SEVA.GIS"
              style={{ width: 28, height: 28, objectFit: 'contain' }}
              onError={e => { e.currentTarget.src = '/logo.png' }}
            />
            <Wordmark variant="pro" />
            <span
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: 999,
                background: '#dcfce7',
                color: '#166534',
              }}
            >
              {farms.length}/{MAX_MOBILE_FARMS}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Lang />
          <button
            type="button"
            onClick={() => (driveConnected ? onOpenModal('settings') : onConnectGoogle())}
            title={driveConnected ? t('top.driveConnected', 'Google Connected') : t('top.googleSignIn', 'Google')}
            style={{
              height: 36,
              padding: '0 10px',
              borderRadius: 9,
              border: driveConnected ? '1px solid #86efac' : '1px solid #cbd5e1',
              background: driveConnected ? '#ecfdf5' : '#fff',
              color: driveConnected ? '#15803d' : '#334155',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {driveConnected ? t('top.driveConnected', 'Google') : 'Google'}
          </button>
          <span
            title={who?.name || 'Guest'}
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: '#059669',
              color: '#fff',
              fontWeight: 800,
              fontSize: 13,
              display: 'grid',
              placeItems: 'center',
            }}
          >
            {(who?.name || 'G')[0].toUpperCase()}
          </span>
        </div>
      </header>

      {/* Navigation Drawer */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(15, 23, 42, 0.48)', display: 'flex' }}
        >
          <aside
            onClick={e => e.stopPropagation()}
            aria-label={t('lite.drawer.ariaLabel', 'Farmer Field Menu')}
            style={{
              width: 'min(340px, 88vw)',
              height: '100%',
              background: '#ffffff',
              color: '#0f172a',
              display: 'flex',
              flexDirection: 'column',
              padding: 18,
              boxShadow: '12px 0 40px rgba(15, 23, 42, 0.22)',
              overflowY: 'auto',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <img src={brandLogo} alt="" width={28} height={28} onError={e => { e.currentTarget.src = '/logo.png' }} />
                <div>
                  <strong style={{ display: 'block', fontSize: 15 }}>SEVA·GIS</strong>
                  <small style={{ fontSize: 11.5, color: '#059669', fontWeight: 700 }}>{who?.name || t('lite.guestUser', 'Farmer')}</small>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label={t('common.close', 'Close')}
                style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, width: 36, height: 36, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0f172a' }}
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: 8 }}>
                {t('nav.farms', 'My Farms')} ({farms.length} / {MAX_MOBILE_FARMS})
              </div>
              {farms.length === 0 ? (
                <button
                  type="button"
                  onClick={() => { setDrawerOpen(false); tryOpenAdd() }}
                  style={{ width: '100%', padding: 12, borderRadius: 10, border: '1.5px dashed #059669', background: '#f0fdf4', color: '#166534', fontWeight: 700, fontSize: 13, cursor: 'pointer', textAlign: 'left' }}
                >
                  + {t('empty.addFirstField', 'Add Your First Field')}
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 210, overflowY: 'auto' }}>
                  {farms.map(f => (
                    <div
                      key={f.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: f.id === selectedId ? '#ecfdf5' : '#f8fafc',
                        border: f.id === selectedId ? '2px solid #059669' : '1px solid #e2e8f0',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => { onSelectFarm(f.id); setDrawerOpen(false) }}
                        style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: '#0f172a' }}
                      >
                        <strong style={{ display: 'block', fontSize: 13 }}>{f.name}</strong>
                        <small style={{ fontSize: 11, color: '#475569' }}>
                          {f.area.toFixed(2)} ha · {(f.area * 2.471).toFixed(2)} ac
                        </small>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveFarm(f)}
                        aria-label={`${t('lite.removeFarm', 'Remove')} ${f.name}`}
                        style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', padding: 4 }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {farms.length < MAX_MOBILE_FARMS && (
              <div style={{ padding: 10, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                  {t('lite.drawer.addField', 'Add Field')}
                </div>
                <button
                  type="button"
                  onClick={() => { setDrawerOpen(false); onDetectGps() }}
                  style={{ minHeight: 40, padding: '0 10px', borderRadius: 9, background: '#059669', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                >
                  <LocateFixed size={15} /> {t('onboard.detectGps', 'Use Current GPS Location')}
                </button>
                <button
                  type="button"
                  onClick={() => { setDrawerOpen(false); tryOpenAdd() }}
                  style={{ minHeight: 40, padding: '0 10px', borderRadius: 9, background: '#ffffff', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                >
                  <Pencil size={15} color="#0284c7" /> {t('lite.drawer.tapMap', 'Draw / Trace Farm on Map')}
                </button>
                <button
                  type="button"
                  onClick={() => drawerFileRef.current?.click()}
                  style={{ minHeight: 40, padding: '0 10px', borderRadius: 9, background: '#ffffff', color: '#0369a1', border: '1px solid #7dd3fc', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                >
                  <Upload size={15} /> {t('lite.drawer.uploadBoundary', 'Import Field Boundary')}
                </button>
                <input ref={drawerFileRef} type="file" accept=".geojson,.json,.kml,.gpx,.zip,.shp,.csv,.wkt" onChange={handleDrawerFileUpload} style={{ display: 'none' }} />
                {drawerUploadErr && <div style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 600 }}>{drawerUploadErr}</div>}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <button
                type="button"
                onClick={() => { setDrawerOpen(false); document.getElementById('my-farms')?.scrollIntoView({ behavior: 'smooth' }) }}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <MapIcon size={16} color="#059669" /> {t('lite.drawer.fieldMap', 'Field Map')}
              </button>
              <button
                type="button"
                onClick={() => { setDrawerOpen(false); document.getElementById('lite-ai-mentor')?.scrollIntoView({ behavior: 'smooth' }) }}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Sparkles size={16} color="#059669" /> {t('lite.aiMentorTitle', 'Live AI Stage Advisor')}
              </button>
              <button
                type="button"
                onClick={() => { setDrawerOpen(false); window.dispatchEvent(new Event('seva-tour')) }}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <HelpCircle size={16} /> {t('shell.mitraTour', 'NAVI Field Guide')}
              </button>
            </div>

            <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: '#64748b' }}>{t('lite.drawer.language', 'Language')}</span>
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  {(['en', 'te', 'hi'] as const).map(code => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setLang(code)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 7,
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                        border: lang === code ? '1.5px solid #059669' : '1px solid #cbd5e1',
                        background: lang === code ? '#dcfce7' : '#ffffff',
                        color: '#0f172a',
                      }}
                    >
                      {code === 'en' ? 'EN' : code === 'te' ? 'తెలుగు' : 'हिन्दी'}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setDrawerOpen(false); onOpenModal('sources') }}
                style={{ minHeight: 40, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <ShieldCheck size={16} color="#0284c7" /> {t('shell.dataSources', 'Data Sources')}
              </button>
              <button
                type="button"
                onClick={() => { setDrawerOpen(false); onOpenModal('settings') }}
                style={{ minHeight: 40, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Settings2 size={16} /> {t('lite.drawer.settings', 'Language & Settings')}
              </button>
              <button
                type="button"
                data-tour="lite-signout"
                onClick={() => { setDrawerOpen(false); onSignOut() }}
                style={{ minHeight: 44, padding: '0 12px', borderRadius: 10, background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontWeight: 800, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <LogOut size={16} /> {t('shell.logout', 'Sign Out')}
              </button>
            </div>
          </aside>
        </div>
      )}

      <main style={{ maxWidth: 960, margin: '0 auto', padding: '12px 14px' }}>
        {farmCapToast && (
          <div role="status" style={{ marginBottom: 10, padding: '10px 14px', borderRadius: 12, background: '#fef3c7', border: '1.5px solid #f59e0b', color: '#92400e', fontSize: 12.5, fontWeight: 700 }}>
            {farmCapToast}
          </div>
        )}

        {/* Scrolling SEVA.GIS Live Confidence, Ground Truthing & Trust Carousel */}
        <section
          aria-label={t('lite.banner.aria', 'Live accuracy and SEVA.GIS field trust banner')}
          style={{
            borderRadius: 16,
            background: currentBanner.bg,
            color: '#ffffff',
            padding: '13px 15px',
            marginBottom: 12,
            boxShadow: '0 8px 22px rgba(15, 23, 42, 0.16)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <button
            type="button"
            aria-label={t('common.previous', 'Previous')}
            onClick={() => setBannerIdx(i => (i - 1 + bannerSlides.length) % bannerSlides.length)}
            style={{ width: 30, height: 30, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.16)', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer', flexShrink: 0 }}
          >
            <ChevronLeft size={16} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.6, padding: '2px 7px', borderRadius: 999, background: 'rgba(255,255,255,0.2)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Radar size={11} /> {currentBanner.badge}
              </span>
              <span style={{ fontSize: 10.5, opacity: 0.85 }}>{(bannerIdx % bannerSlides.length) + 1}/{bannerSlides.length}</span>
            </div>
            <div style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.3 }}>{currentBanner.title}</div>
            <div style={{ fontSize: 12, opacity: 0.92, marginTop: 2 }}>{currentBanner.body}</div>
          </div>
          <button
            type="button"
            aria-label={t('common.next', 'Next')}
            onClick={() => setBannerIdx(i => (i + 1) % bannerSlides.length)}
            style={{ width: 30, height: 30, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.16)', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer', flexShrink: 0 }}
          >
            <ChevronRight size={16} />
          </button>
        </section>

        {/* Farmer Sky & Crop Condition Banner */}
        <section
          data-tour="lite-aoi-banner"
          style={{
            position: 'relative',
            borderRadius: 20,
            overflow: 'hidden',
            background: palette.bg,
            padding: '18px 16px',
            color: palette.text,
            marginBottom: 14,
            boxShadow: '0 10px 28px rgba(2, 132, 199, 0.14)',
            border: '1.5px solid rgba(255,255,255,0.7)',
          }}
        >
          <svg viewBox="0 0 800 180" preserveAspectRatio="none" aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
            <circle cx="670" cy="48" r="56" fill={palette.sunColor} opacity={cond.skyTheme === 'rain' ? 0.22 : 0.42} />
            <circle cx="670" cy="48" r="28" fill="#ffffff" opacity={cond.skyTheme === 'rain' ? 0.25 : 0.72} />
            <path d="M0 142 Q180 105 370 138 T800 125 L800 180 L0 180 Z" fill={palette.hillBack} />
            <path d="M0 160 Q240 128 490 155 T800 145 L800 180 L0 180 Z" fill={palette.hillFront} />
          </svg>

          <div style={{ position: 'relative', zIndex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
            <div style={{ maxWidth: 620 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: palette.subBg, fontSize: 11.5, fontWeight: 800, color: '#0369a1' }}>
                  {cond.skyTheme === 'rain' ? <CloudRain size={13} /> : <Sun size={13} />}
                  <span>{farm ? farm.name : t('empty.noFieldsSaved', 'No farm added yet')}</span>
                </span>
                {farm && weather && Number.isFinite(weather.temp) && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: palette.subBg, fontSize: 11.5, fontWeight: 800, color: '#0f172a' }}>
                    {weather.temp.toFixed(1)} °C · {weather.rainNext7.toFixed(1)} mm / 7d
                  </span>
                )}
              </div>

              <h1 style={{ margin: '0 0 6px', fontSize: 'clamp(20px, 3vw, 26px)', fontWeight: 900, color: cond.skyTheme === 'rain' ? '#ffffff' : '#082f49' }}>
                {farm ? cond.conditionLabel : t('empty.title', 'Welcome Farmer Friend')}
              </h1>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 8, padding: '10px 12px', borderRadius: 14, background: palette.subBg }}>
                <MitraAvatar size={34} />
                <div style={{ fontSize: 13, lineHeight: 1.45, color: '#1e293b' }}>
                  <strong style={{ color: '#059669' }}>NAVI: </strong>
                  <span>{cond.naviSummary}</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: '50%',
                  background: '#ffffff',
                  border: `4px solid ${
                    cond.conditionTone === 'good'
                      ? '#059669'
                      : cond.conditionTone === 'warn'
                        ? '#d97706'
                        : cond.conditionTone === 'bad'
                          ? '#dc2626'
                          : '#0284c7'
                  }`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
                }}
              >
                <span style={{ fontSize: 27, fontWeight: 900, lineHeight: 1, color: '#0f172a' }}>
                  {cond.aoiHealthScore !== null ? cond.aoiHealthScore : '—'}
                </span>
                <span style={{ fontSize: 10.5, fontWeight: 800, color: '#64748b' }}>/ 100</span>
              </div>
              {farm && (
                <button
                  type="button"
                  onClick={() => setActiveRef(cond.referenceMap.ndvi)}
                  style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, border: '1px solid rgba(255,255,255,0.8)', background: 'rgba(255,255,255,0.9)', color: '#0369a1', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Info size={11} /> {t('lite.verifyScore', 'Verify Source')}
                </button>
              )}
            </div>
          </div>
        </section>

        {!farm ? (
          <section style={{ background: '#ffffff', borderRadius: 18, padding: 28, border: '1.5px solid #cbd5e1', textAlign: 'center', marginBottom: 16 }}>
            <Sprout size={40} color="#059669" style={{ margin: '0 auto 10px', display: 'block' }} />
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900 }}>{t('empty.title', 'Add your farm (up to 5 plots)')}</h2>
            <p style={{ margin: '0 auto 18px', maxWidth: 440, fontSize: 13.5, color: '#475569' }}>
              {t('empty.body', 'Tap + below to mark your farm on the map using your GPS or by drawing its boundary.')}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={tryOpenAdd}
                style={{ minHeight: 48, padding: '0 22px', borderRadius: 999, background: '#059669', color: '#fff', border: 'none', fontWeight: 800, fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', boxShadow: '0 6px 18px rgba(5,150,105,0.3)' }}
              >
                <Plus size={19} /> {t('action.add', 'Add Farm')} (0/{MAX_MOBILE_FARMS})
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Farm Switcher Pills (up to 5 farms) */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {farms.slice(0, MAX_MOBILE_FARMS).map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSelectFarm(f.id)}
                    style={{
                      minHeight: 38,
                      padding: '6px 12px',
                      borderRadius: 10,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: f.id === selectedId ? '#059669' : '#ffffff',
                      color: f.id === selectedId ? '#ffffff' : '#0f172a',
                      border: f.id === selectedId ? '1.5px solid #059669' : '1px solid #cbd5e1',
                    }}
                  >
                    {f.name} ({f.area.toFixed(1)} ha)
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={tryOpenAdd}
                  style={{
                    minHeight: 38,
                    padding: '6px 12px',
                    borderRadius: 10,
                    background: '#fff',
                    border: '1.5px solid #059669',
                    color: '#065f46',
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    opacity: farms.length >= MAX_MOBILE_FARMS ? 0.6 : 1,
                  }}
                >
                  <Plus size={14} /> {t('lite.addBoundary', 'Add Farm')} ({farms.length}/{MAX_MOBILE_FARMS})
                </button>
                <button
                  type="button"
                  onClick={() => onRefresh(farm)}
                  disabled={loading}
                  style={{ minHeight: 38, padding: '6px 12px', borderRadius: 10, background: '#0f172a', border: 'none', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} /> {loading ? t('action.updating', 'Updating…') : t('action.refresh', 'Refresh')}
                </button>
              </div>
            </div>

            {/* Simplified Farm Health Overlay Map (Green / Red · 38% Opacity Clipped Layer Only) */}
            <section
              id="my-farms"
              data-tour="lite-map"
              className={`map-card ${mapFocus ? 'map-focus' : ''}`}
              style={{
                background: '#ffffff',
                borderRadius: 18,
                border: '1.5px solid #cbd5e1',
                overflow: 'hidden',
                marginBottom: 14,
                boxShadow: '0 6px 20px rgba(15, 23, 42, 0.05)',
              }}
            >
              <div style={{ padding: '12px 14px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 15, display: 'block', color: '#0f172a' }}>{farm.name}</strong>
                  <span style={{ fontSize: 12, color: '#475569' }}>
                    {farm.area.toFixed(2)} ha ({(farm.area * 2.471).toFixed(2)} ac) · {t('lite.healthTintNote', 'Green = strong crop · Red = needs field check (38% transparent)')}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      borderRadius: 9,
                      background: healthOverlayOn ? '#dcfce7' : '#f8fafc',
                      border: healthOverlayOn ? '1.5px solid #059669' : '1px solid #cbd5e1',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={healthOverlayOn}
                      onChange={e => setHealthOverlayOn(e.target.checked)}
                      style={{ accentColor: '#059669' }}
                    />
                    <Layers size={13} color="#059669" />
                    <span>{t('lite.healthOverlayToggle', 'Health Tint (38%)')}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${farm.lat},${farm.lon}`, '_blank', 'noopener,noreferrer')}
                    style={{ padding: '6px 11px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <Navigation size={13} /> {t('farm.viewLocation', 'Maps')}
                  </button>
                </div>
              </div>

              <div className="map-wrap" style={{ minHeight: 340 }}>
                <IndicatorMap
                  farm={farm as any}
                  loading={loading}
                  panelTarget={null}
                  sceneOpts={opts}
                  defaultAoiClipped={true}
                  liteMode={true}
                />
              </div>
            </section>

            {/* Open-Source Stage-by-Stage Farmer Crop Advisor (Zero API Keys) */}
            <section
              id="lite-ai-mentor"
              style={{
                background: '#ffffff',
                borderRadius: 18,
                border: '2px solid #059669',
                padding: 16,
                marginBottom: 14,
                boxShadow: '0 10px 26px rgba(5, 150, 105, 0.12)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <span style={{ padding: 8, borderRadius: 10, background: '#ecfdf5', color: '#059669', display: 'inline-flex' }}>
                    <Sparkles size={19} />
                  </span>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 900, color: '#0f172a' }}>
                      {t('lite.aiMentorTitle', 'Live Stage-by-Stage Crop Advisor')}
                    </h2>
                    <span style={{ fontSize: 12, color: '#475569' }}>
                      {t('lite.aiMentorSub', 'Select your current crop stage for live satellite, weather & soil guidance — 100% open-source, zero API keys')}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <button
                    type="button"
                    onClick={toggleSpeak}
                    disabled={!localizedAiText}
                    style={{
                      minHeight: 36,
                      padding: '0 12px',
                      borderRadius: 999,
                      border: '1.5px solid #0284c7',
                      background: speaking ? '#0284c7' : '#eff6ff',
                      color: speaking ? '#ffffff' : '#0369a1',
                      fontWeight: 700,
                      fontSize: 12,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                    }}
                  >
                    {speaking ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    <span>{speaking ? t('lite.stopSpeak', 'Stop Voice') : t('lite.speakAdvice', 'Listen')}</span>
                  </button>
                </div>
              </div>

              {/* 5 Lifecycle Stage Selector Pills */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                {CROP_STAGES.map((stage, idx) => {
                  const active = selectedStageId === stage.id
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => runStageAdvisor(stage.id as CropLifecycleStage)}
                      style={{
                        minHeight: 38,
                        padding: '6px 12px',
                        borderRadius: 999,
                        border: active ? '2px solid #059669' : '1px solid #cbd5e1',
                        background: active ? '#059669' : '#f8fafc',
                        color: active ? '#ffffff' : '#0f172a',
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {idx + 1}. {t(stage.labelKey, stage.fallback)}
                    </button>
                  )
                })}
              </div>

              {aiBusy ? (
                <div style={{ padding: 14, borderRadius: 12, background: '#f8fafc', fontSize: 13, color: '#334155', fontWeight: 600 }}>
                  {t('lite.aiThinking', 'Preparing stage guidance from live satellite and weather readings…')}
                </div>
              ) : aiResult ? (
                <div style={{ padding: 14, borderRadius: 14, background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: '#065f46', marginBottom: 6 }}>
                    {aiResult.headline}
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: 14, lineHeight: 1.55, color: '#0f172a', fontWeight: 600 }}>
                    {aiResult.summary}
                  </p>
                  {aiResult.actions.length > 0 && (
                    <ul style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 12.5, color: '#1e293b', lineHeight: 1.55 }}>
                      {aiResult.actions.map(act => (
                        <li key={act.id}><b>{act.title}:</b> {act.detail}</li>
                      ))}
                    </ul>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingTop: 8, borderTop: '1px solid #bbf7d0', fontSize: 11.5, color: '#475569' }}>
                    <span>{aiResult.methodNote}</span>
                    <button
                      type="button"
                      onClick={() => window.open(getWhatsAppUri('', `*SEVA.GIS — ${farm.name}*\n${localizedAiText}`), '_blank', 'noopener,noreferrer')}
                      style={{ padding: '4px 10px', borderRadius: 8, background: '#16a34a', color: '#fff', border: 'none', fontWeight: 700, fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
                    >
                      <Share2 size={12} /> WhatsApp
                    </button>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Plain-Number Live Conditions (Zero Raw GIS Exports / No Complex Jargon) */}
            <section id="lite-water-weather" data-tour="lite-metrics" style={{ marginBottom: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#059669' }}>{t('lite.vegTitle', 'Crop Health Score')}</span>
                    <button type="button" onClick={() => setActiveRef(cond.referenceMap.ndvi)} style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 26, height: 26, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}>
                      <Info size={13} />
                    </button>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#0f172a' }}>
                    {cond.aoiHealthScore !== null ? `${cond.aoiHealthScore}/100` : '—'}
                  </div>
                  <div style={{ fontSize: 12, color: '#475569' }}>{cond.conditionLabel}</div>
                </article>

                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#0284c7', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Droplets size={14} /> {t('lite.waterTitle', 'Water & Rain (7d)')}
                    </span>
                    <button type="button" onClick={() => setActiveRef(cond.referenceMap.weather)} style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 26, height: 26, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}>
                      <Info size={13} />
                    </button>
                  </div>
                  {weatherErr ? (
                    <div style={{ fontSize: 12, color: '#b91c1c' }}>
                      {t('lite.dataUnavailable', 'Data unavailable')}{' '}
                      <button type="button" onClick={() => loadWeatherAndSoil(farm.lat, farm.lon)} style={{ textDecoration: 'underline', border: 'none', background: 'none', color: '#0284c7', cursor: 'pointer', fontWeight: 700 }}>
                        {t('lite.retry', 'Retry')}
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#0f172a', lineHeight: 1.6 }}>
                      <div>{t('lite.waterAvail', 'Water Available')}: <b>{cond.waterAvailableMm !== null ? `${cond.waterAvailableMm} mm` : '—'}</b></div>
                      <div>{t('lite.pastRain7d', 'Past 7d Rain')}: <b>{weather ? `${weather.rain7.toFixed(1)} mm` : '—'}</b></div>
                      <div>{t('lite.weatherRain7d', 'Next 7d Rain')}: <b>{weather ? `${weather.rainNext7.toFixed(1)} mm` : '—'}</b></div>
                    </div>
                  )}
                </article>

                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#b45309' }}>{t('lite.soilTitle', 'Soil & Temp')}</span>
                    <button type="button" onClick={() => setActiveRef(cond.referenceMap.soil)} style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 26, height: 26, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}>
                      <Info size={13} />
                    </button>
                  </div>
                  {soilErr ? (
                    <div style={{ fontSize: 12, color: '#b91c1c' }}>{t('lite.dataUnavailable', 'Data unavailable')}</div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#0f172a', lineHeight: 1.6 }}>
                      <div><b>{soilSummary ? soilSummary.texture : t('lite.loadingSoil', 'Loading soil…')}</b></div>
                      <div>pH: <b>{soilSummary ? soilSummary.ph : '—'}</b></div>
                      <div>{t('lite.weatherTemp', 'Temp')}: <b>{weather ? `${weather.tminNext7.toFixed(0)}–${weather.tmaxNext7.toFixed(0)} °C` : '—'}</b></div>
                    </div>
                  )}
                </article>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Source Reference Modal */}
      {activeRef && (
        <div
          onClick={() => setActiveRef(null)}
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(15, 23, 42, 0.48)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <div onClick={e => e.stopPropagation()} style={{ maxWidth: 440, width: '100%', background: '#ffffff', color: '#0f172a', borderRadius: 18, padding: 20, border: '2px solid #0284c7' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 15 }}>{activeRef.parameter}</strong>
              <button type="button" onClick={() => setActiveRef(null)} aria-label={t('common.close', 'Close')} style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, width: 32, height: 32, display: 'grid', placeItems: 'center', cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6, color: '#334155' }}>
              <div><b>{t('lite.ref.datasetLabel', 'Dataset')}:</b> {activeRef.dataset}</div>
              <div><b>{t('lite.ref.dateLabel', 'Pass Date')}:</b> {activeRef.acquisitionDate}</div>
              <p style={{ margin: '4px 0 0', padding: 9, borderRadius: 8, background: '#f8fafc', fontSize: 12 }}>{activeRef.methodNote}</p>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation with Floating (+) Add Farm */}
      <MobileBottomNav
        currentNav="Overview"
        onNavChange={target => {
          if (target === 'My farms') setDrawerOpen(true)
          else if (target === 'Alerts') onOpenModal('alerts')
          else if (target === 'Crop journal') {
            document.getElementById('lite-ai-mentor')?.scrollIntoView({ behavior: 'smooth' })
          } else {
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }
        }}
        onQuickAdd={tryOpenAdd}
        isMapFocused={mapFocus}
        onToggleMapFocus={() => {
          setMapFocus(v => !v)
          document.getElementById('my-farms')?.scrollIntoView({ behavior: 'smooth' })
        }}
        unreadAlertsCount={0}
      />
    </div>
  )
}
