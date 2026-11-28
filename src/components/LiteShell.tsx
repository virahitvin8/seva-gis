import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  CalendarClock,
  CircleDot,
  CloudRain,
  Compass,
  Copy,
  Droplets,
  ExternalLink,
  Footprints,
  HelpCircle,
  Info,
  Layers,
  LocateFixed,
  LogOut,
  Mail,
  Map as MapIcon,
  Menu,
  Mountain,
  Navigation,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  Smartphone,
  Sprout,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { textureClass, type Soil, type Weather } from '../lib/agro'
import { addBorewell, removeBorewell, useAssets } from '../lib/assets'
import { sendReportDirectToEmail, type DirectEmailResponse } from '../lib/directEmailService'
import { areaHa, parseBoundary, validateAoiGeometry } from '../lib/geo'
import type { FieldWaypoint } from '../lib/geodesyField'
import { humanizeAoiCondition, resolveWaypointFlagAsset, type ReferenceCitation } from '../lib/humanizeMetrics'
import { useI18n } from '../lib/i18n'
import { getNativeSmsUri, getWhatsAppUri } from '../lib/openSmsGateway'
import { openReportPrintView } from '../lib/reportPdf'
import type { Analysis, SceneOpts, WeekRec } from '../lib/seva'
import { useUIMode } from '../lib/uiMode'
import IndicatorMap from '../IndicatorMap'
import Lang from '../Lang'
import { MitraAvatar } from '../Mitra'
import Wordmark from '../Wordmark'
import { logoMark as brandLogo } from '../assets/brand'
import InlineHandyGpsBar, { loadFarmWaypoints } from './InlineHandyGpsBar'
import MobileBottomNav from './MobileBottomNav'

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

const LITE_LAYER_CHECKBOXES = [
  { id: 'ndvi', labelKey: 'lite.layer.veg', fallback: 'Vegetative Vigour (NDVI)', defaultOn: true },
  { id: 'ndmi', labelKey: 'lite.layer.water', fallback: 'Water / Moisture (NDMI/NDWI)', defaultOn: false },
  { id: 'agri', labelKey: 'lite.layer.land', fallback: 'Land Cover', defaultOn: false },
  { id: 'slope', labelKey: 'lite.layer.slope', fallback: 'Slope / Elevation', defaultOn: false },
  { id: 'soil', labelKey: 'lite.layer.soil', fallback: 'Soil Profile', defaultOn: false },
  { id: 'weather', labelKey: 'lite.layer.weather', fallback: 'Weather (Rain / Temp)', defaultOn: false },
  { id: 'timelapse', labelKey: 'lite.layer.timelapse', fallback: 'Time-Lapse', defaultOn: false },
] as const

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const SKY_PALETTES: Record<'sunny' | 'rain' | 'dry' | 'harvest', {
  bg: string
  text: string
  subBg: string
  accent: string
  hillBack: string
  hillFront: string
  sunColor: string
}> = {
  sunny: {
    bg: 'linear-gradient(155deg, #bae6fd 0%, #7dd3fc 42%, #bbf7d0 100%)',
    text: '#082f49',
    subBg: 'rgba(255,255,255,0.92)',
    accent: '#059669',
    hillBack: 'rgba(16, 185, 129, 0.34)',
    hillFront: 'rgba(5, 150, 105, 0.45)',
    sunColor: '#fef08a',
  },
  rain: {
    bg: 'linear-gradient(155deg, #1e293b 0%, #334155 55%, #475569 100%)',
    text: '#f8fafc',
    subBg: 'rgba(255,255,255,0.95)',
    accent: '#38bdf8',
    hillBack: 'rgba(15, 118, 110, 0.42)',
    hillFront: 'rgba(6, 78, 59, 0.55)',
    sunColor: '#bae6fd',
  },
  dry: {
    bg: 'linear-gradient(155deg, #bae6fd 0%, #fde68a 58%, #fef3c7 100%)',
    text: '#0f172a',
    subBg: 'rgba(255,255,255,0.93)',
    accent: '#d97706',
    hillBack: 'rgba(217, 119, 6, 0.28)',
    hillFront: 'rgba(180, 83, 9, 0.36)',
    sunColor: '#fde047',
  },
  harvest: {
    bg: 'linear-gradient(155deg, #a7f3d0 0%, #fef3c7 52%, #fed7aa 100%)',
    text: '#0f172a',
    subBg: 'rgba(255,255,255,0.93)',
    accent: '#b45309',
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
  if (signal) {
    signal.addEventListener('abort', () => ctrl.abort(), { once: true })
  }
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
    const pastEt0 = Array.isArray(day.et0_fao_evapotranspiration)
      ? day.et0_fao_evapotranspiration.slice(0, splitIdx)
      : []
    const nextEt0 = Array.isArray(day.et0_fao_evapotranspiration)
      ? day.et0_fao_evapotranspiration.slice(splitIdx)
      : []
    const nextTmax = Array.isArray(day.temperature_2m_max)
      ? day.temperature_2m_max.slice(splitIdx).filter(Number.isFinite)
      : []
    const nextTmin = Array.isArray(day.temperature_2m_min)
      ? day.temperature_2m_min.slice(splitIdx).filter(Number.isFinite)
      : []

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
        soilM: {
          d0_1: soil9_27,
          d1_3: soil9_27,
          d3_9: soil9_27,
          d9_27: soil9_27,
          d27_81: soil9_27,
        },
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
  const params =
    'property=sand&property=clay&property=silt&property=phh2o&depth=0-5cm&depth=5-15cm&depth=15-30cm&value=mean'
  const url = `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}&${params}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8500)
  if (signal) {
    signal.addEventListener('abort', () => ctrl.abort(), { once: true })
  }
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`SoilGrids HTTP ${res.status}`)
    const data = await res.json()
    const layers = data?.properties?.layers
    if (!Array.isArray(layers) || layers.length === 0) {
      throw new Error('No SoilGrids layers at coordinate')
    }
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
      if (name) {
        out[name] = { name, unit: String(layer?.unit_measure?.target_units || ''), depths }
      }
    }
    if (!out.sand || !out.clay || !out.silt) {
      throw new Error('Incomplete SoilGrids fractions')
    }
    return out
  } finally {
    clearTimeout(timer)
  }
}

async function shareViaCapacitorOrNative(title: string, text: string): Promise<'capacitor' | 'webshare' | 'clipboard'> {
  if (typeof window !== 'undefined') {
    const cap = (window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean
        Plugins?: { Share?: { share: (opts: { title: string; text: string; dialogTitle?: string }) => Promise<void> } }
      }
    }).Capacitor
    if (cap?.Plugins?.Share?.share) {
      await cap.Plugins.Share.share({ title, text, dialogTitle: title })
      return 'capacitor'
    }
    if (cap?.isNativePlatform?.()) {
      try {
        const modId = '@capacitor/share'
        const mod = await import(/* @vite-ignore */ modId)
        if (mod?.Share?.share) {
          await mod.Share.share({ title, text, dialogTitle: title })
          return 'capacitor'
        }
      } catch {
        // Fallback cleanly to web share or clipboard
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text })
        return 'webshare'
      } catch {
        // User cancelled or unsupported desktop host
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    }
  }
  return 'clipboard'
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
  const { mode, setMode, isApp, canSwitchMode } = useUIMode()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [layersTarget, setLayersTarget] = useState<HTMLDivElement | null>(null)
  const [checkedLayers, setCheckedLayers] = useState<Record<string, boolean>>({
    ndvi: true,
    ndmi: false,
    agri: false,
    slope: false,
    soil: false,
    weather: false,
    timelapse: false,
  })
  const [weatherState, setWeatherState] = useState<RealWeatherState | null>(null)
  const [weatherErr, setWeatherErr] = useState<string>('')
  const [soil, setSoil] = useState<Soil | null>(null)
  const [soilErr, setSoilErr] = useState<string>('')
  const [activeRef, setActiveRef] = useState<ReferenceCitation | null>(null)
  const [waypoints, setWaypoints] = useState<FieldWaypoint[]>(() => (farm ? loadFarmWaypoints(farm.id) : []))
  const [mapFocus, setMapFocus] = useState(false)
  const [drawerUploadErr, setDrawerUploadErr] = useState('')
  const drawerFileRef = useRef<HTMLInputElement | null>(null)

  // Field Planning toggles on clipped map
  const [planDrainage, setPlanDrainage] = useState(false)
  const [planBorewell, setPlanBorewell] = useState(false)
  const [planHotspots, setPlanHotspots] = useState(false)
  const [weakSpotCoord, setWeakSpotCoord] = useState<{ lat: number; lon: number; label?: string } | null>(null)

  // Simplified Report state & share channels
  const [reportOpen, setReportOpen] = useState(false)
  const [sharePhone, setSharePhone] = useState('')
  const [shareNotice, setShareNotice] = useState('')
  const [reportEmail, setReportEmail] = useState(who?.email || '')
  const [reportMailBusy, setReportMailBusy] = useState(false)
  const [reportMailRes, setReportMailRes] = useState<DirectEmailResponse | null>(null)
  const [reportMailErr, setReportMailErr] = useState('')

  const assets = useAssets()
  const farmBorewells = useMemo(
    () => (farm ? assets.borewells.filter((b) => b.farmId === farm.id) : []),
    [assets.borewells, farm]
  )

  useEffect(() => {
    if (who?.email && !reportEmail) {
      setReportEmail(who.email)
    }
  }, [who?.email, reportEmail])

  // Escape key dismissal for Reference Popover & Drawer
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

  // Open ☰ drawer automatically when NAVI tour highlights [data-tour="lite-signout"], and close on other steps
  useEffect(() => {
    const onTourReveal = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail
      const sel = typeof detail === 'string' ? detail : ''
      if (sel.includes('lite-signout')) {
        setDrawerOpen(true)
      } else if (sel) {
        setDrawerOpen(false)
      }
    }
    const onTourClose = () => setDrawerOpen(false)
    window.addEventListener('seva-tour-reveal', onTourReveal)
    window.addEventListener('seva-tour-close', onTourClose)
    return () => {
      window.removeEventListener('seva-tour-reveal', onTourReveal)
      window.removeEventListener('seva-tour-close', onTourClose)
    }
  }, [])

  // Ensure clipped AOI mask is active whenever a farm is displayed in Lite Mode
  useEffect(() => {
    if (!farm) return
    window.dispatchEvent(new CustomEvent('seva-set-aoi-clip', { detail: { clipped: true } }))
    setWeakSpotCoord(null)
  }, [farm?.id])

  // Listen for real lowest-vigor pixel coordinate detected by IndicatorMap S2 grid
  useEffect(() => {
    const onWeakSpot = (e: Event) => {
      const d = (e as CustomEvent<{ farmId?: string; lat?: number; lon?: number; ndvi?: number }>).detail
      if (!d || !farm || (d.farmId && d.farmId !== farm.id)) return
      if (typeof d.lat === 'number' && typeof d.lon === 'number') {
        setWeakSpotCoord({
          lat: d.lat,
          lon: d.lon,
          label:
            typeof d.ndvi === 'number'
              ? `${t('lite.plan.weakSpot', 'Low-Vigor Spot')} (NDVI ${d.ndvi.toFixed(2)})`
              : t('lite.plan.weakSpot', 'Low-Vigor Spot'),
        })
      }
    }
    window.addEventListener('seva-computed-weakspot', onWeakSpot)
    return () => window.removeEventListener('seva-computed-weakspot', onWeakSpot)
  }, [farm?.id, t])

  const loadWeatherAndSoil = useCallback(
    (lat: number, lon: number, ctrl?: AbortController) => {
      setWeatherErr('')
      setSoilErr('')
      setWeatherState(null)
      setSoil(null)
      fetchRealOpenMeteoWeather(lat, lon, ctrl?.signal)
        .then((res) => setWeatherState(res))
        .catch((err: unknown) => {
          if (ctrl?.signal.aborted) return
          setWeatherErr(err instanceof Error ? err.message : t('lite.err.weather', 'Open-Meteo unavailable'))
        })
      fetchRealSoilGrids(lat, lon, ctrl?.signal)
        .then((res) => setSoil(res))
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
      setWaypoints([])
      setWeatherErr('')
      setSoilErr('')
      return
    }
    setWaypoints(loadFarmWaypoints(farm.id))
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

  const timelapse = useMemo(() => {
    const passes = [...(farm?.passes || [])].sort((a, b) => a.date.localeCompare(b.date))
    if (passes.length < 2) return null
    const first = passes[0]
    const latest = passes[passes.length - 1]
    return {
      first,
      latest,
      ndviDelta: Number((latest.ndvi - first.ndvi).toFixed(2)),
      ndmiDelta: Number((latest.ndmi - first.ndmi).toFixed(2)),
      stressDelta: Math.round(latest.stressPct - first.stressPct),
      count: passes.length,
    }
  }, [farm?.passes])

  // Broadcast planning & virtual overlay badges to IndicatorMap whenever toggles or telemetry update
  useEffect(() => {
    if (!farm) return
    window.dispatchEvent(
      new CustomEvent('seva-field-planning-overlay', {
        detail: {
          farmId: farm.id,
          showDrainage: planDrainage,
          showBorewell: planBorewell,
          showHotspots: planHotspots,
          weatherText:
            checkedLayers.weather && weather
              ? `${weather.temp.toFixed(1)} °C · ${weather.rainNext7.toFixed(1)} mm / 7d`
              : checkedLayers.weather && weatherErr
                ? `${t('lite.dataUnavailable', 'Data unavailable')}: ${weatherErr}`
                : undefined,
          soilText:
            checkedLayers.soil && soilSummary
              ? `${soilSummary.texture} · pH ${soilSummary.ph}`
              : checkedLayers.soil && soilErr
                ? `${t('lite.dataUnavailable', 'Data unavailable')}: ${soilErr}`
                : undefined,
          timelapseText:
            checkedLayers.timelapse && timelapse
              ? `${timelapse.first.date} -> ${timelapse.latest.date} (NDVI ${timelapse.ndviDelta >= 0 ? '+' : ''}${timelapse.ndviDelta})`
              : checkedLayers.timelapse
                ? t('lite.tl.needTwo', 'Need 2+ scenes for Time-Lapse')
                : undefined,
        },
      })
    )
  }, [farm, planDrainage, planBorewell, planHotspots, checkedLayers, weather, weatherErr, soilSummary, soilErr, timelapse, t])

  const toggleLayerCheckbox = (id: string) => {
    setCheckedLayers((prev) => {
      const nextVal = !prev[id]
      window.dispatchEvent(
        new CustomEvent('seva-apply-indicator-layer', {
          detail: { layerId: id, enabled: nextVal },
        })
      )
      return { ...prev, [id]: nextVal }
    })
  }

  // Polygon + Waypoint preview coordinates for Simplified Report Generator
  const aoiPreviewGeometry = useMemo(() => {
    const ring = farm?.polygon && farm.polygon.length >= 3 ? farm.polygon : null
    if (!ring && (!farm || waypoints.length === 0)) return null
    const allLons = [
      ...(ring ? ring.map((p) => p[0]) : [farm!.lon]),
      ...waypoints.map((w) => w.lon),
    ]
    const allLats = [
      ...(ring ? ring.map((p) => p[1]) : [farm!.lat]),
      ...waypoints.map((w) => w.lat),
    ]
    const minLon = Math.min(...allLons)
    const maxLon = Math.max(...allLons)
    const minLat = Math.min(...allLats)
    const maxLat = Math.max(...allLats)
    const spanX = Math.max(maxLon - minLon, 1e-5)
    const spanY = Math.max(maxLat - minLat, 1e-5)
    const project = (lon: number, lat: number) => ({
      x: ((lon - minLon) / spanX) * 170 + 15,
      y: ((maxLat - lat) / spanY) * 100 + 15,
    })
    return {
      polyPoints: ring
        ? ring.map(([lon, lat]) => {
            const p = project(lon, lat)
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`
          }).join(' ')
        : null,
      wpDots: waypoints.map((w) => {
        const p = project(w.lon, w.lat)
        const spec = resolveWaypointFlagAsset(w.symbol)
        return { id: w.id, label: w.label, x: p.x, y: p.y, color: spec.color }
      }),
    }
  }, [farm, waypoints])

  const shareSummaryText = useMemo(() => {
    if (!farm) return t('lite.rep.emptyShare', 'SEVA.GIS Area Report')
    const lines = [
      `*SEVA.GIS Simplified Area Report — ${farm.name}*`,
      `${t('lite.rep.area', 'Area')}: ${farm.area.toFixed(2)} ha (${(farm.area * 2.471).toFixed(2)} ac)`,
      `${t('lite.rep.coords', 'Coordinates')}: ${farm.lat.toFixed(5)}°, ${farm.lon.toFixed(5)}°`,
      `${t('lite.rep.score', 'AOI Condition Score')}: ${cond.aoiHealthScore !== null ? `${cond.aoiHealthScore}/100` : t('lite.dataUnavailable', 'Unavailable')}`,
      `${t('lite.vegTitle', 'Vegetative Vigor')}: ${cond.conditionLabel}`,
      `${t('lite.waterTitle', 'Water Summary')}: ${
        cond.waterAvailableMm !== null
          ? `${cond.waterAvailableMm} mm avail · ${cond.waterAvailableVolumeM3 ?? '—'} m³ · ${cond.dailyWaterMm ?? '—'} mm/day req`
          : t('lite.dataUnavailable', 'Data unavailable')
      }`,
      `${t('lite.gps.markTitle', 'Waypoints')}: ${waypoints.length}${waypoints.length ? ' (' + waypoints.map((w) => w.label).slice(0, 8).join(', ') + ')' : ''}`,
    ]
    return lines.join('\n')
  }, [farm, cond, waypoints, t])

  const buildReportHtml = () => {
    if (!farm) return ''
    const wpRows = waypoints.length
      ? waypoints
          .map(
            (w) =>
              `<li><b>${escapeHtml(w.label)}</b> (${escapeHtml(w.type)}) — ${w.lat.toFixed(5)}°, ${w.lon.toFixed(5)}°</li>`
          )
          .join('')
      : `<li>${escapeHtml(t('lite.rep.noPins', 'No field waypoints marked yet.'))}</li>`
    const wpDotsSvg = aoiPreviewGeometry?.wpDots
      .map(
        (d) =>
          `<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="4.5" fill="${escapeHtml(d.color)}" stroke="#ffffff" stroke-width="1.5" />`
      )
      .join('') || ''
    const polySvg = aoiPreviewGeometry
      ? `<svg viewBox="0 0 200 130" width="240" height="150" style="background:#0f172a;border-radius:10px">${
          aoiPreviewGeometry.polyPoints
            ? `<polygon points="${aoiPreviewGeometry.polyPoints}" fill="rgba(16,185,129,0.35)" stroke="#34d399" stroke-width="3"/>`
            : '<circle cx="100" cy="65" r="14" fill="#34d399"/>'
        }${wpDotsSvg}</svg>`
      : ''
    const safeFarmName = escapeHtml(farm.name)
    const safeLoc = escapeHtml(farm.location)
    const unavail = escapeHtml(t('lite.dataUnavailable', 'Unavailable'))
    return `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:0 auto;color:#0f172a;padding:16px">
        <h2 style="color:#059669;margin-bottom:4px">SEVA·GIS ${escapeHtml(t('lite.reportBtn', 'Simplified Area Report'))} — ${safeFarmName}</h2>
        <p style="color:#475569;margin-top:0">${safeLoc} · <b>${farm.area.toFixed(2)} ha (${(farm.area * 2.471).toFixed(2)} ac)</b> · ${farm.lat.toFixed(5)}°, ${farm.lon.toFixed(5)}° · Sentinel-2: ${farm.analysis?.scene?.datetime?.slice(0, 10) || unavail}</p>
        ${polySvg}
        <h3>${escapeHtml(t('lite.rep.score', 'AOI Condition Score'))}: ${cond.aoiHealthScore !== null ? `${cond.aoiHealthScore} / 100` : unavail}</h3>
        <p>${escapeHtml(cond.naviSummary)}</p>
        <ul>
          <li><b>${escapeHtml(t('lite.vegTitle', 'Vegetative Vigor'))}</b>: ${escapeHtml(cond.conditionLabel)}${farm.analysis?.ndvi?.mean !== undefined ? ` (NDVI ${farm.analysis.ndvi.mean.toFixed(2)})` : ''}</li>
          <li><b>${escapeHtml(t('lite.waterAvail', 'Water available (mm)'))}</b>: ${cond.waterAvailableMm !== null ? `${cond.waterAvailableMm} mm` : unavail}</li>
          <li><b>${escapeHtml(t('lite.waterVol', 'Estimated Volume'))}</b>: ${cond.waterAvailableVolumeM3 !== null ? `${cond.waterAvailableVolumeM3.toLocaleString()} m³ (${cond.waterAvailableVolumeL?.toLocaleString()} L)` : unavail}</li>
          <li><b>${escapeHtml(t('lite.waterDaily', 'Estimated Water Required / Day'))}</b>: ${cond.dailyWaterMm !== null ? `${cond.dailyWaterMm} mm/day (${cond.dailyWaterLiters?.toLocaleString()} L/day)` : unavail}</li>
          <li><b>${escapeHtml(t('lite.soilTitle', 'Land Cover & Soil Profile'))}</b>: ${escapeHtml(cond.landCoverSummary)} · ${escapeHtml(cond.slopeLabel)} · ${escapeHtml(cond.soilSummaryText)}</li>
          <li><b>${escapeHtml(t('lite.plan.title', 'Field Planning'))}</b>: ${farmBorewells.length} borewells · ${escapeHtml(t('lite.pestTitle', 'Stress & Pest Hotspots'))}: ${cond.stressSharePct !== null ? `${cond.stressSharePct}%` : unavail}</li>
        </ul>
        <h3>${escapeHtml(t('lite.gps.markTitle', 'Field Waypoints'))} (${waypoints.length})</h3>
        <ul>${wpRows}</ul>
        ${timelapse ? `<h3>${escapeHtml(t('lite.timelapseTitle', 'Time-Lapse Comparison'))} (${timelapse.first.date} - ${timelapse.latest.date})</h3><p>NDVI: ${timelapse.ndviDelta >= 0 ? '+' : ''}${timelapse.ndviDelta} · NDMI: ${timelapse.ndmiDelta >= 0 ? '+' : ''}${timelapse.ndmiDelta}</p>` : ''}
      </div>
    `
  }

  const handleSendReportEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!farm) return
    setReportMailErr('')
    setReportMailRes(null)
    setReportMailBusy(true)
    try {
      const res = await sendReportDirectToEmail({
        recipientEmail: reportEmail.trim(),
        farmName: farm.name,
        reportId: `lite-${farm.id}-${Date.now()}`,
        areaHa: farm.area,
        ndvi: farm.analysis?.ndvi?.mean ?? 0,
        ndmi: farm.analysis?.ndmi?.mean ?? 0,
        format: 'pdf',
        filename: `${farm.name.replace(/\W+/g, '_')}_simple_report.html`,
        htmlContent: buildReportHtml(),
      })
      setReportMailRes(res)
    } catch (err: unknown) {
      setReportMailErr(err instanceof Error ? err.message : t('lite.rep.emailErr', 'Unable to send email.'))
    } finally {
      setReportMailBusy(false)
    }
  }

  const handleDrawerFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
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

  const handleNativeOrCopyShare = async () => {
    if (!farm) return
    try {
      const channel = await shareViaCapacitorOrNative(`SEVA.GIS — ${farm.name}`, shareSummaryText)
      setShareNotice(
        channel === 'clipboard'
          ? t('lite.rep.copied', 'Report summary copied to clipboard.')
          : t('lite.rep.sharedOk', 'Shared via device share sheet.')
      )
      setTimeout(() => setShareNotice(''), 3000)
    } catch {
      setShareNotice(t('lite.rep.shareErr', 'Could not launch share sheet; use WhatsApp, SMS or Print PDF.'))
    }
  }

  const jumpToSection = (elementId: string) => {
    setDrawerOpen(false)
    setTimeout(() => document.getElementById(elementId)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  const palette = SKY_PALETTES[cond.skyTheme]

  return (
    <div id="lite-shell-root" style={{ minHeight: '100vh', background: '#f1f5f9', color: '#0f172a', paddingBottom: 92 }}>
      {/* Clean Top Header with ☰ Drawer Trigger & Website Mode Toggle */}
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
              width: 44,
              height: 44,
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

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img
              src={brandLogo}
              alt="SEVA.GIS"
              style={{ width: 28, height: 28, objectFit: 'contain' }}
              onError={(e) => {
                e.currentTarget.src = '/logo.png'
              }}
            />
            <Wordmark variant="pro" />
            <span
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '2px 7px',
                borderRadius: 999,
                background: '#dcfce7',
                color: '#166534',
                textTransform: 'uppercase',
              }}
            >
              {t('lite.badge', 'Lite')}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {/* Website Mode Toggle: strictly hidden in APK (isApp) */}
          {canSwitchMode && !isApp && (
            <div
              role="group"
              className="mode-toggle-pill"
              aria-label={t('mode.toggleLabel', 'Experience Mode')}
              style={{
                display: 'inline-flex',
                padding: 3,
                borderRadius: 999,
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
              }}
            >
              <button
                type="button"
                className={mode === 'lite' ? 'active' : ''}
                onClick={() => setMode('lite')}
                style={{
                  padding: '5px 11px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  border: 'none',
                  background: mode === 'lite' ? '#059669' : 'transparent',
                  color: mode === 'lite' ? '#ffffff' : '#475569',
                }}
              >
                🌱 {t('mode.lite', 'Simple')}
              </button>
              <button
                type="button"
                className={mode === 'pro' ? 'active' : ''}
                onClick={() => setMode('pro')}
                style={{
                  padding: '5px 11px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  border: 'none',
                  background: mode === 'pro' ? '#0f172a' : 'transparent',
                  color: mode === 'pro' ? '#ffffff' : '#475569',
                }}
              >
                🛰️ {t('mode.pro', 'Pro')}
              </button>
            </div>
          )}

          <Lang />

          <button
            type="button"
            onClick={() => (driveConnected ? onOpenModal('settings') : onConnectGoogle())}
            title={driveConnected ? t('top.driveConnected', 'Drive Connected') : t('top.googleSignIn', 'Connect Google')}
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
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <span>{driveConnected ? t('top.driveConnected', 'Drive Connected') : 'Google'}</span>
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

      {/* Three-Lines (☰) Navigation Drawer */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(15, 23, 42, 0.48)', display: 'flex' }}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            aria-label={t('lite.drawer.ariaLabel', 'Simplified Field Menu')}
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
                <img
                  src={brandLogo}
                  alt=""
                  width={28}
                  height={28}
                  onError={(e) => {
                    e.currentTarget.src = '/logo.png'
                  }}
                />
                <div>
                  <strong style={{ display: 'block', fontSize: 15 }}>SEVA·GIS</strong>
                  <small style={{ fontSize: 11.5, color: '#059669', fontWeight: 700 }}>{who?.name || t('lite.guestUser', 'Field User')}</small>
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

            {/* 1. My Farms (Selecting displays ONLY that farm's map, clipped layers, metrics & planning) */}
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: 8 }}>
                {t('nav.farms', 'My Farms')} ({farms.length})
              </div>
              {farms.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false)
                    onOpenAdd()
                  }}
                  style={{ width: '100%', padding: 12, borderRadius: 10, border: '1.5px dashed #059669', background: '#f0fdf4', color: '#166534', fontWeight: 700, fontSize: 13, cursor: 'pointer', textAlign: 'left' }}
                >
                  + {t('empty.addFirstField', 'Add Your First Field')}
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                  {farms.map((f) => (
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
                        onClick={() => {
                          onSelectFarm(f.id)
                          setDrawerOpen(false)
                        }}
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

            {/* 2. Add Field (Walk GPS / Tap Map / Upload GeoJSON-KML-GPX-SHP) */}
            <div style={{ padding: 10, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                {t('lite.drawer.addField', 'Add Field')}
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false)
                  onDetectGps()
                }}
                style={{ minHeight: 40, padding: '0 10px', borderRadius: 9, background: '#059669', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Footprints size={15} /> {t('lite.drawer.walkGps', 'Walk GPS Boundary')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false)
                  onOpenAdd()
                }}
                style={{ minHeight: 40, padding: '0 10px', borderRadius: 9, background: '#ffffff', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Pencil size={15} color="#0284c7" /> {t('lite.drawer.tapMap', 'Tap Map to Draw AOI')}
              </button>
              <button
                type="button"
                onClick={() => drawerFileRef.current?.click()}
                style={{ minHeight: 40, padding: '0 10px', borderRadius: 9, background: '#ffffff', color: '#0369a1', border: '1px solid #7dd3fc', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Upload size={15} /> {t('lite.drawer.uploadBoundary', 'Upload GeoJSON / KML / GPX / SHP')}
              </button>
              <input
                ref={drawerFileRef}
                type="file"
                accept=".geojson,.json,.kml,.gpx,.zip,.shp,.csv,.wkt"
                onChange={handleDrawerFileUpload}
                style={{ display: 'none' }}
              />
              {drawerUploadErr && <div style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 600 }}>{drawerUploadErr}</div>}
            </div>

            {/* 3. Field Navigation Sections */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                {t('shell.workspace', 'Workspace')}
              </div>
              <button
                type="button"
                onClick={() => jumpToSection('my-farms')}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <MapIcon size={16} color="#059669" /> {t('lite.drawer.fieldMap', 'Field Map')}
              </button>
              <button
                type="button"
                onClick={() => jumpToSection('lite-water-weather')}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Droplets size={16} color="#0284c7" /> {t('lite.drawer.waterWeather', 'Water & Weather')}
              </button>
              <button
                type="button"
                onClick={() => jumpToSection('lite-field-planning')}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Compass size={16} color="#d97706" /> {t('lite.drawer.fieldPlanning', 'Field Planning')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setReportOpen(true)
                  jumpToSection('lite-report-card')
                }}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <ArrowDownToLine size={16} color="#059669" /> {t('lite.reportBtn', 'Simplified Area Report')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false)
                  window.dispatchEvent(new Event('seva-tour'))
                }}
                style={{ minHeight: 42, padding: '0 12px', borderRadius: 10, background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <HelpCircle size={16} /> {t('shell.mitraTour', 'NAVI Field Guide')}
              </button>
            </div>

            {/* 4. Language / Settings / Data Sources / Sign Out */}
            <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: '#64748b' }}>
                  {t('lite.drawer.language', 'Language')}
                </span>
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  {(['en', 'te', 'hi'] as const).map((code) => (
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
                onClick={() => {
                  setDrawerOpen(false)
                  onOpenModal('sources')
                }}
                style={{ minHeight: 40, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <ShieldCheck size={16} color="#0284c7" /> {t('shell.dataSources', 'Data Sources')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false)
                  onOpenModal('settings')
                }}
                style={{ minHeight: 40, padding: '0 12px', borderRadius: 10, background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Settings2 size={16} /> {t('lite.drawer.settings', 'Language & Settings')}
              </button>

              <button
                type="button"
                data-tour="lite-signout"
                onClick={() => {
                  setDrawerOpen(false)
                  onSignOut()
                }}
                style={{ minHeight: 44, padding: '0 12px', borderRadius: 10, background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontWeight: 800, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <LogOut size={16} /> {t('shell.logout', 'Sign Out')}
              </button>
            </div>
          </aside>
        </div>
      )}

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '14px' }}>
        {/* Weather-Reactive Realistic-Anime Sky Header & Neutral AOI Health Score */}
        <section
          data-tour="lite-aoi-banner"
          style={{
            position: 'relative',
            borderRadius: 22,
            overflow: 'hidden',
            background: palette.bg,
            padding: '20px 18px',
            color: palette.text,
            marginBottom: 14,
            boxShadow: '0 14px 32px rgba(2, 132, 199, 0.16)',
            border: '1.5px solid rgba(255,255,255,0.68)',
          }}
        >
          {/* Painterly Realistic-Anime Sky Scenery SVG */}
          <svg
            viewBox="0 0 800 180"
            preserveAspectRatio="none"
            aria-hidden="true"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
          >
            {/* Solar halo / Moonlit cloud diffusion */}
            <circle cx="670" cy="48" r="56" fill={palette.sunColor} opacity={cond.skyTheme === 'rain' ? 0.22 : 0.42} />
            <circle cx="670" cy="48" r="28" fill="#ffffff" opacity={cond.skyTheme === 'rain' ? 0.25 : 0.72} />

            {/* Soft rim-lit cumulus cloud billows */}
            <path
              d="M360 112 C395 66, 470 58, 515 92 C558 46, 650 42, 706 86 C742 54, 785 60, 815 95 L815 180 L360 180 Z"
              fill="#ffffff"
              opacity={cond.skyTheme === 'rain' ? 0.22 : 0.46}
            />
            {/* Distant & foreground terraced hills */}
            <path
              d="M0 142 Q180 105 370 138 T800 125 L800 180 L0 180 Z"
              fill={palette.hillBack}
            />
            <path
              d="M0 160 Q240 128 490 155 T800 145 L800 180 L0 180 Z"
              fill={palette.hillFront}
            />

            {/* Monsoon rain streaks when real weather triggers rain theme */}
            {cond.skyTheme === 'rain' && (
              <g stroke="#e0f2fe" strokeWidth="1.4" opacity="0.55">
                <line x1="95" y1="12" x2="72" y2="78" />
                <line x1="185" y1="24" x2="162" y2="96" />
                <line x1="305" y1="10" x2="282" y2="80" />
                <line x1="435" y1="20" x2="412" y2="90" />
                <line x1="560" y1="14" x2="538" y2="85" />
                <line x1="690" y1="18" x2="668" y2="88" />
              </g>
            )}
          </svg>

          <div style={{ position: 'relative', zIndex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
            <div style={{ maxWidth: 680 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: palette.subBg, fontSize: 11, fontWeight: 800, color: '#0369a1' }}>
                  {cond.skyTheme === 'rain' ? <CloudRain size={13} /> : <Sun size={13} />}
                  <span>{t('lite.aoiTitle', 'Area of Interest (AOI) Condition')} · {farm ? farm.name : t('empty.noFieldsSaved', 'No field selected')}</span>
                </span>

                {farm && weather && Number.isFinite(weather.temp) && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: palette.subBg, fontSize: 11, fontWeight: 800, color: '#0f172a' }}>
                    {weather.temp.toFixed(1)} °C · {weather.rainNext7.toFixed(1)} mm / 7d · {weather.rh.toFixed(0)}% RH
                  </span>
                )}
              </div>

              <h1 style={{ margin: '0 0 6px', fontSize: 'clamp(20px, 3vw, 28px)', fontWeight: 900, color: cond.skyTheme === 'rain' ? '#ffffff' : '#082f49' }}>
                {farm ? cond.conditionLabel : t('empty.title', 'Welcome to SEVA.GIS Lite')}
              </h1>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 10, padding: '10px 12px', borderRadius: 14, background: palette.subBg, border: '1px solid rgba(255,255,255,0.9)' }}>
                <MitraAvatar size={36} />
                <div style={{ fontSize: 13, lineHeight: 1.45, color: '#1e293b' }}>
                  <strong style={{ color: '#059669' }}>NAVI: </strong>
                  <span>{cond.naviSummary}</span>
                </div>
              </div>
            </div>

            {/* Score Circle Badge */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div
                style={{
                  width: 98,
                  height: 98,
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
                <span style={{ fontSize: 28, fontWeight: 900, lineHeight: 1, color: '#0f172a' }}>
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

        {/* Empty State vs Active Farm Dashboard */}
        {!farm ? (
          <section style={{ background: '#ffffff', borderRadius: 18, padding: 28, border: '1.5px solid #cbd5e1', textAlign: 'center', marginBottom: 16 }}>
            <Sprout size={38} color="#059669" style={{ margin: '0 auto 10px', display: 'block' }} />
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900 }}>{t('empty.title', 'Add your field Area of Interest')}</h2>
            <p style={{ margin: '0 auto 18px', maxWidth: 460, fontSize: 13.5, color: '#475569' }}>
              {t('empty.body', 'Walk around your perimeter with GPS, tap corners on the map, or upload a GeoJSON / KML / GPX / SHP file.')}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={onDetectGps}
                style={{ minHeight: 48, padding: '0 18px', borderRadius: 12, background: '#059669', color: '#fff', border: 'none', fontWeight: 800, fontSize: 13.5, display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}
              >
                <LocateFixed size={17} /> {t('onboard.detectGps', 'Detect GPS Location')}
              </button>
              <button
                type="button"
                onClick={onOpenAdd}
                style={{ minHeight: 48, padding: '0 18px', borderRadius: 12, background: '#fff', color: '#0f172a', border: '1.5px solid #059669', fontWeight: 800, fontSize: 13.5, display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}
              >
                <Plus size={17} /> {t('lite.addBoundary', 'Draw or Upload Boundary')}
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Quick Farm Switcher + Action Pills */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {farms.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSelectFarm(f.id)}
                    style={{
                      minHeight: 40,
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
                  onClick={onOpenAdd}
                  style={{ minHeight: 40, padding: '6px 12px', borderRadius: 10, background: '#fff', border: '1.5px solid #059669', color: '#065f46', fontWeight: 700, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Plus size={14} /> {t('lite.addBoundary', 'Add Field')}
                </button>
                <button
                  type="button"
                  onClick={() => onRefresh(farm)}
                  disabled={loading}
                  style={{ minHeight: 40, padding: '6px 12px', borderRadius: 10, background: '#0f172a', border: 'none', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} /> {loading ? t('action.updating', 'Updating…') : t('action.refresh', 'Refresh')}
                </button>
              </div>
            </div>

            {/* Strictly Clipped AOI Map + All 7 Checkbox Layer Toggles */}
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
                    {farm.location} · {farm.area.toFixed(2)} ha ({(farm.area * 2.471).toFixed(2)} ac) · {t('lite.clippedBadge', 'Clipped strictly to selected AOI')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    window.open(`https://www.google.com/maps/search/?api=1&query=${farm.lat},${farm.lon}`, '_blank', 'noopener,noreferrer')
                  }
                  style={{ padding: '6px 11px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Navigation size={13} /> {t('farm.viewLocation', 'Open Maps')}
                </button>
              </div>

              {/* 7 Checkbox Layer Toggles (☑ / ☐) */}
              <div style={{ padding: '10px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Layers size={14} color="#059669" /> {t('lite.layers', 'Clipped Layers')}:
                </span>
                {LITE_LAYER_CHECKBOXES.map((layer) => (
                  <label
                    key={layer.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      borderRadius: 9,
                      background: checkedLayers[layer.id] ? '#dcfce7' : '#ffffff',
                      border: checkedLayers[layer.id] ? '1.5px solid #059669' : '1px solid #cbd5e1',
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#0f172a',
                      cursor: 'pointer',
                      minHeight: 34,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(checkedLayers[layer.id])}
                      onChange={() => toggleLayerCheckbox(layer.id)}
                      style={{ accentColor: '#059669', width: 15, height: 15 }}
                    />
                    <span>{t(layer.labelKey, layer.fallback)}</span>
                  </label>
                ))}
              </div>

              <div className="map-wrap" style={{ minHeight: 350 }}>
                <IndicatorMap
                  farm={farm as any}
                  loading={loading}
                  panelTarget={layersTarget}
                  sceneOpts={opts}
                  defaultAoiClipped={true}
                  liteMode={true}
                />
              </div>

              <div ref={setLayersTarget} style={{ padding: '4px 12px', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }} />
            </section>

            {/* Inline Handy GPS Bar */}
            <InlineHandyGpsBar
              farm={farm}
              onSaveWalkedBoundary={onSaveWalkedBoundary}
              onWaypointsChange={setWaypoints}
              weakSpotCoord={weakSpotCoord}
              onImportFieldBoundary={(ring, name, ha) => onSaveWalkedBoundary(ring, name, ha)}
            />

            {/* Area of Interest (AOI) Condition Cards with Clickable (i) Reference Badges */}
            <section id="lite-water-weather" data-tour="lite-metrics" style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: '#0f172a' }}>
                  {t('lite.aoiCondition', 'Area of Interest (AOI) Condition')}
                </h2>
                <button
                  type="button"
                  data-tour="lite-report-btn"
                  onClick={() => {
                    setReportOpen(true)
                    setTimeout(() => document.getElementById('lite-report-card')?.scrollIntoView({ behavior: 'smooth' }), 60)
                  }}
                  style={{
                    minHeight: 40,
                    padding: '0 14px',
                    borderRadius: 10,
                    background: '#0284c7',
                    color: '#fff',
                    border: 'none',
                    fontWeight: 800,
                    fontSize: 12.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <ArrowDownToLine size={15} /> {t('lite.reportBtn', 'Simplified Area Report')}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                {/* Card 1: Neutral AOI Condition & NDVI */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#059669', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Sprout size={15} /> {t('lite.vegTitle', 'Vegetative Vigor (AOI)')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveRef(cond.referenceMap.ndvi)}
                      aria-label={t('lite.ref.vegAria', 'Verify vegetative source')}
                      style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                    >
                      <Info size={14} />
                    </button>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#0f172a', marginBottom: 4 }}>
                    {cond.aoiHealthScore !== null ? `${cond.aoiHealthScore}/100` : t('lite.dataUnavailable', 'Data unavailable')}
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
                    {cond.conditionLabel}{' '}
                    {farm.analysis?.ndvi?.mean !== undefined ? `(NDVI ${farm.analysis.ndvi.mean.toFixed(2)})` : ''}
                  </p>
                </article>

                {/* Card 2: Simplified Water Card (STRICTLY ONLY Water available, Estimated Volume, Daily Requirement) */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#0284c7', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Droplets size={15} /> {t('lite.waterTitle', 'Water Summary')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveRef(cond.referenceMap.moisture)}
                      aria-label={t('lite.ref.waterAria', 'Verify water calculation source')}
                      style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                    >
                      <Info size={14} />
                    </button>
                  </div>
                  {weatherErr ? (
                    <div style={{ fontSize: 12, color: '#b91c1c' }}>
                      {t('lite.dataUnavailable', 'Data unavailable')} ({weatherErr}){' '}
                      <button
                        type="button"
                        onClick={() => loadWeatherAndSoil(farm.lat, farm.lon)}
                        style={{ textDecoration: 'underline', border: 'none', background: 'none', color: '#0284c7', cursor: 'pointer', fontWeight: 700 }}
                      >
                        {t('lite.retry', 'Retry')}
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: '#0f172a' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ color: '#475569' }}>{t('lite.waterAvail', 'Water available (mm)')}</span>
                        <b>{cond.waterAvailableMm !== null ? `${cond.waterAvailableMm} mm` : '—'}</b>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ color: '#475569' }}>{t('lite.waterVol', 'Estimated Volume')}</span>
                        <b>
                          {cond.waterAvailableVolumeM3 !== null
                            ? `${cond.waterAvailableVolumeM3.toLocaleString()} m³ (${cond.waterAvailableVolumeL?.toLocaleString()} L)`
                            : '—'}
                        </b>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ color: '#475569' }}>{t('lite.waterDaily', 'Estimated Water Required / Day')}</span>
                        <b>
                          {cond.dailyWaterMm !== null
                            ? `${cond.dailyWaterMm} mm/d${cond.dailyWaterLiters !== null ? ` (${cond.dailyWaterLiters.toLocaleString()} L)` : ''}`
                            : weather === null
                              ? t('lite.waterLoadingShort', 'Loading ET0…')
                              : '—'}
                        </b>
                      </div>
                    </div>
                  )}
                </article>

                {/* Card 3: Land Cover & Soil Profile */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#b45309', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Layers size={15} /> {t('lite.soilTitle', 'Land Cover & Soil Profile')}
                    </span>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => setActiveRef(cond.referenceMap.landcover)}
                        aria-label={t('lite.ref.landAria', 'Verify land cover source')}
                        style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#059669' }}
                      >
                        <Info size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveRef(cond.referenceMap.soil)}
                        aria-label={t('lite.ref.soilAria', 'Verify soil source')}
                        style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                      >
                        <Info size={14} />
                      </button>
                    </div>
                  </div>
                  {soilErr ? (
                    <div style={{ fontSize: 12, color: '#b91c1c', marginBottom: 4 }}>
                      {t('lite.dataUnavailable', 'Data unavailable')} ({soilErr}){' '}
                      <button
                        type="button"
                        onClick={() => loadWeatherAndSoil(farm.lat, farm.lon)}
                        style={{ textDecoration: 'underline', border: 'none', background: 'none', color: '#0284c7', cursor: 'pointer', fontWeight: 700 }}
                      >
                        {t('lite.retry', 'Retry')}
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: 17, fontWeight: 900, color: '#0f172a', marginBottom: 4 }}>
                      {soilSummary ? soilSummary.texture : t('lite.loadingSoil', 'Loading SoilGrids…')}
                    </div>
                  )}
                  <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
                    {cond.landCoverSummary}
                    {soilSummary ? ` · pH ${soilSummary.ph} (${soilSummary.sand}% sand, ${soilSummary.clay}% clay)` : ''}
                  </p>
                </article>

                {/* Card 4: Slope, Elevation & Open-Meteo Weather */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#0f766e', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Mountain size={15} /> {t('lite.slopeWeatherTitle', 'Slope & Weather')}
                    </span>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => setActiveRef(cond.referenceMap.terrain)}
                        aria-label={t('lite.ref.terrainAria', 'Verify terrain source')}
                        style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0f766e' }}
                      >
                        <Info size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveRef(cond.referenceMap.weather)}
                        aria-label={t('lite.ref.weatherAria', 'Verify weather and terrain source')}
                        style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                      >
                        <Info size={14} />
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 900, color: '#0f172a', marginBottom: 4 }}>
                    {cond.slopeLabel}
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
                    {weather
                      ? `${t('lite.weatherRain7d', '7d Rain')}: ${weather.rainNext7.toFixed(1)} mm · ${t('lite.weatherTemp', 'Temp')}: ${weather.tminNext7.toFixed(0)}–${weather.tmaxNext7.toFixed(0)} °C`
                      : weatherErr
                        ? `${t('lite.dataUnavailable', 'Data unavailable')} (${weatherErr})`
                        : t('lite.loadingWeather', 'Open-Meteo weather loading…')}
                  </p>
                </article>
              </div>
            </section>

            {/* Field Planning Section (Drainage path, Borewell suitability, Stress/Pest Hotspots + Walk To) */}
            <section id="lite-field-planning" style={{ marginBottom: 16 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: 17, fontWeight: 900, color: '#0f172a' }}>
                {t('lite.plan.title', 'Field Planning')}
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                {/* Drainage Path Card */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#0369a1', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Droplets size={15} /> {t('lite.plan.drainageTitle', 'Drainage Path')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveRef(cond.referenceMap.terrain)}
                      aria-label={t('lite.ref.terrainAria', 'Verify terrain source')}
                      style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                    >
                      <Info size={14} />
                    </button>
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#475569' }}>
                    {cond.slopeLabel}
                    {typeof farm.analysis?.elevMean === 'number' ? ` · ${t('lite.plan.elevMean', 'Mean elev')}: ${Math.round(farm.analysis.elevMean)} m` : ''}
                  </p>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer', color: '#0f172a' }}>
                    <input
                      type="checkbox"
                      checked={planDrainage}
                      onChange={(e) => setPlanDrainage(e.target.checked)}
                      style={{ accentColor: '#0284c7', width: 15, height: 15 }}
                    />
                    <span>{t('lite.plan.showDrainage', 'Show drainage path on clipped map')}</span>
                  </label>
                </article>

                {/* Borewell Suitability & Supply Card */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#0369a1', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <CircleDot size={15} /> {t('lite.borewellTitle', 'Borewell Suitability & Supply')}
                    </span>
                    <div style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() =>
                          addBorewell({
                            farmId: farm.id,
                            name: `${t('lite.plan.borewellPrefix', 'Borewell')} ${farmBorewells.length + 1}`,
                            lat: farm.lat,
                            lon: farm.lon,
                            depth: 90,
                            level: 25,
                            yieldM3h: 5,
                            hours: 6,
                          })
                        }
                        style={{ padding: '4px 8px', borderRadius: 7, background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
                      >
                        + {t('lite.plan.addBorewell', 'Borewell')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveRef(cond.referenceMap.terrain)}
                        aria-label={t('lite.ref.terrainAria', 'Verify terrain source')}
                        style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                      >
                        <Info size={14} />
                      </button>
                    </div>
                  </div>

                  <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a', marginBottom: 6 }}>
                    {farmBorewells.length} {t('lite.plan.activeBorewells', 'active borewells logged')}
                  </div>

                  {farmBorewells.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
                      {farmBorewells.slice(0, 3).map((b) => (
                        <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#334155' }}>
                          <span>
                            {b.name}: <b>{b.yieldM3h * b.hours} m³/day</b>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeBorewell(b.id)}
                            aria-label={t('lite.plan.removeBorewell', 'Remove borewell')}
                            style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer', color: '#0f172a' }}>
                    <input
                      type="checkbox"
                      checked={planBorewell}
                      onChange={(e) => setPlanBorewell(e.target.checked)}
                      style={{ accentColor: '#0284c7', width: 15, height: 15 }}
                    />
                    <span>{t('lite.plan.showBorewellZone', 'Show recharge zone on map')}</span>
                  </label>
                </article>

                {/* Low-Vigor / Stress & Pest Risk Hotspots Card */}
                <article style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#dc2626', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <AlertTriangle size={15} /> {t('lite.pestTitle', 'Stress & Pest Hotspots')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveRef(cond.referenceMap.stress)}
                      aria-label={t('lite.ref.stressAria', 'Verify hotspot pixel source')}
                      style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                    >
                      <Info size={14} />
                    </button>
                  </div>
                  <div style={{ fontSize: 21, fontWeight: 900, color: '#0f172a', marginBottom: 4 }}>
                    {cond.stressSharePct !== null ? `${cond.stressSharePct}% ${t('lite.plan.pixelsShare', 'of clear pixels')}` : t('lite.dataUnavailable', 'Data unavailable')}
                  </div>
                  <p style={{ margin: '0 0 8px', fontSize: 12, color: '#475569' }}>
                    {t('lite.plan.hotspotNote', 'Satellites flag low NDVI patches; inspect on foot to tell pest, dryness, or thin cover.')}
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer', color: '#0f172a' }}>
                      <input
                        type="checkbox"
                        checked={planHotspots}
                        onChange={(e) => setPlanHotspots(e.target.checked)}
                        style={{ accentColor: '#dc2626', width: 15, height: 15 }}
                      />
                      <span>{t('lite.plan.showHotspots', 'Highlight on map')}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const target = weakSpotCoord || { lat: farm.lat, lon: farm.lon, label: t('lite.plan.fieldCheckTarget', 'Field Inspection Center') }
                        window.dispatchEvent(
                          new CustomEvent('seva-locate-target', {
                            detail: { farmId: farm.id, lat: target.lat, lon: target.lon, label: target.label || 'Target', panTo: true },
                          })
                        )
                        setPlanHotspots(true)
                        document.getElementById('my-farms')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                      style={{
                        padding: '5px 9px',
                        borderRadius: 7,
                        border: '1px solid #f97316',
                        background: '#fff7ed',
                        color: '#c2410c',
                        fontSize: 11.5,
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                      }}
                    >
                      <Navigation size={12} /> {t('lite.gps.walkWeakSpot', 'Locate / Walk To')}
                    </button>
                  </div>
                </article>
              </div>
            </section>

            {/* Time-Lapse Before / After Comparison */}
            <section style={{ background: '#fff', borderRadius: 16, border: '1.5px solid #cbd5e1', padding: 16, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CalendarClock size={16} color="#0284c7" />
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 900, color: '#0f172a' }}>
                    {t('lite.timelapseTitle', 'Time-Lapse Comparison')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRef(cond.referenceMap.ndvi)}
                  aria-label={t('lite.ref.vegAria', 'Verify vegetative source')}
                  style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0284c7' }}
                >
                  <Info size={14} />
                </button>
              </div>
              {!timelapse ? (
                <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>
                  {t('lite.tl.empty', 'At least 2 cloud-free Sentinel-2 passes are required for a before/after comparison. Refresh when new scenes are available.')}
                </p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, fontSize: 12.5 }}>
                  <div style={{ padding: 10, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <span style={{ color: '#64748b', display: 'block', fontSize: 11 }}>
                      {t('lite.tl.earlier', 'Earlier')} ({timelapse.first.date})
                    </span>
                    <strong>NDVI {timelapse.first.ndvi.toFixed(2)} · NDMI {timelapse.first.ndmi.toFixed(2)}</strong>
                  </div>
                  <div style={{ padding: 10, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <span style={{ color: '#64748b', display: 'block', fontSize: 11 }}>
                      {t('lite.tl.latest', 'Latest')} ({timelapse.latest.date})
                    </span>
                    <strong>NDVI {timelapse.latest.ndvi.toFixed(2)} · NDMI {timelapse.latest.ndmi.toFixed(2)}</strong>
                  </div>
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      background: timelapse.ndviDelta >= 0 ? '#f0fdf4' : '#fef2f2',
                      border: `1px solid ${timelapse.ndviDelta >= 0 ? '#bbf7d0' : '#fecaca'}`,
                    }}
                  >
                    <span style={{ color: '#475569', display: 'block', fontSize: 11 }}>
                      {t('lite.tl.change', 'Net Change')} ({timelapse.count} {t('lite.tl.scenes', 'scenes')})
                    </span>
                    <strong style={{ color: timelapse.ndviDelta >= 0 ? '#15803d' : '#b91c1c' }}>
                      NDVI {timelapse.ndviDelta >= 0 ? '+' : ''}{timelapse.ndviDelta} · NDMI {timelapse.ndmiDelta >= 0 ? '+' : ''}{timelapse.ndmiDelta}
                    </strong>
                  </div>
                </div>
              )}
            </section>

            {/* Simplified Area Report Generator */}
            <section
              id="lite-report-card"
              style={{
                background: '#ffffff',
                borderRadius: 18,
                border: '2px solid #0284c7',
                padding: 18,
                boxShadow: '0 10px 28px rgba(2, 132, 199, 0.10)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: reportOpen ? 14 : 0 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: '#0f172a' }}>
                    {t('lite.reportBtn', 'Simplified Area Report')}
                  </h3>
                  <span style={{ fontSize: 12, color: '#475569' }}>
                    {t('lite.rep.subtitle', 'Clipped AOI view, acreage, named waypoints, AOI score/100, water summary, PDF & instant share')}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => openReportPrintView(buildReportHtml(), `${farm.name} - SEVA.GIS`)}
                    style={{ padding: '7px 12px', borderRadius: 9, background: '#059669', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <Printer size={14} /> {t('lite.rep.printPdf', 'Print / Save PDF')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportOpen((v) => !v)}
                    style={{ padding: '7px 12px', borderRadius: 9, background: '#f1f5f9', border: '1px solid #cbd5e1', fontSize: 12, fontWeight: 700, cursor: 'pointer', color: '#0f172a' }}
                  >
                    {reportOpen ? t('lite.rep.collapse', 'Collapse Report') : t('lite.rep.expand', 'Open Full Report')}
                  </button>
                </div>
              </div>

              {reportOpen && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(275px, 1fr))', gap: 14, marginTop: 6 }}>
                  {/* AOI Mini-Map + Dimensions + Parameter Summary */}
                  <div style={{ padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <strong style={{ fontSize: 12.5, display: 'block', marginBottom: 8 }}>
                      {t('lite.rep.mapSummary', 'AOI Map, Dimensions & Waypoints')} ({waypoints.length})
                    </strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                      <svg viewBox="0 0 200 130" width={132} height={86} style={{ background: '#0f172a', borderRadius: 9, flexShrink: 0 }}>
                        {aoiPreviewGeometry?.polyPoints ? (
                          <polygon points={aoiPreviewGeometry.polyPoints} fill="rgba(16,185,129,0.35)" stroke="#34d399" strokeWidth="3" />
                        ) : (
                          <circle cx="100" cy="65" r="14" fill="#34d399" />
                        )}
                        {aoiPreviewGeometry?.wpDots.map((dot) => (
                          <g key={dot.id}>
                            <circle cx={dot.x} cy={dot.y} r="4.5" fill={dot.color} stroke="#ffffff" strokeWidth="1.5" />
                          </g>
                        ))}
                      </svg>
                      <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.55 }}>
                        <div>
                          <b>{farm.area.toFixed(2)} ha</b> ({(farm.area * 2.471).toFixed(2)} ac)
                        </div>
                        <div>
                          {t('lite.rep.scoreShort', 'AOI Score')}:{' '}
                          <b>{cond.aoiHealthScore !== null ? `${cond.aoiHealthScore}/100` : '—'}</b>
                        </div>
                        <div>
                          {t('lite.gps.markTitle', 'Waypoints')}: <b>{waypoints.length}</b>
                        </div>
                        <div>
                          {t('lite.waterAvail', 'Water')}:{' '}
                          <b>{cond.waterAvailableMm !== null ? `${cond.waterAvailableMm} mm` : '—'}</b>
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: 11.5, color: '#334155', lineHeight: 1.55, borderTop: '1px solid #e2e8f0', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div><strong>{t('lite.rep.paramMeanings', 'Parameter Maps & Plain Meanings')}:</strong></div>
                      <div><b>{t('lite.vegTitle', 'Vegetative Vigor')}:</b> {cond.conditionLabel}{farm.analysis?.ndvi?.mean !== undefined ? ` (NDVI ${farm.analysis.ndvi.mean.toFixed(2)})` : ''}</div>
                      <div><b>{t('lite.waterTitle', 'Water Summary')}:</b> {cond.moistureStatus}{cond.waterAvailableVolumeM3 !== null ? ` · ${cond.waterAvailableMm} mm (${cond.waterAvailableVolumeM3.toLocaleString()} m³)` : ''}</div>
                      <div><b>{t('lite.soilTitle', 'Land Cover & Soil')}:</b> {cond.landCoverSummary} · {cond.soilSummaryText}</div>
                      <div><b>{t('lite.slopeWeatherTitle', 'Slope & Weather')}:</b> {cond.slopeLabel} · {cond.weatherSummaryText}</div>
                      {timelapse && (
                        <div>
                          <b>{t('lite.timelapseTitle', 'Time-Lapse')}:</b> {timelapse.first.date} → {timelapse.latest.date} (NDVI {timelapse.ndviDelta >= 0 ? '+' : ''}{timelapse.ndviDelta})
                        </div>
                      )}
                    </div>

                    {waypoints.length > 0 && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {waypoints.map((w) => {
                          const spec = resolveWaypointFlagAsset(w.symbol)
                          return (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => {
                                window.dispatchEvent(
                                  new CustomEvent('seva-locate-target', {
                                    detail: { farmId: farm.id, lat: w.lat, lon: w.lon, label: w.label, panTo: true },
                                  })
                                )
                                document.getElementById('my-farms')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '3px 7px',
                                borderRadius: 6,
                                border: '1px solid #cbd5e1',
                                background: '#ffffff',
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer',
                                color: '#0f172a',
                              }}
                              title={t('lite.rep.locatePinTitle', 'Locate / Walk To this waypoint')}
                            >
                              <img src={`/images/field-kit/pushpins/${spec.pushpinFile}`} alt="" width={12} height={12} />
                              <span>{w.label}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Direct Share Channels: Native Share / WhatsApp / SMS / Email */}
                  <div style={{ padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 9 }}>
                    <strong style={{ fontSize: 12.5 }}>{t('lite.rep.shareTitle', 'Share via PDF, WhatsApp, SMS or Email')}</strong>

                    <input
                      type="tel"
                      value={sharePhone}
                      onChange={(e) => setSharePhone(e.target.value)}
                      placeholder={t('lite.rep.phonePlaceholder', 'Optional WhatsApp / SMS phone number')}
                      style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff', color: '#0f172a' }}
                    />

                    <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => window.open(getWhatsAppUri(sharePhone, shareSummaryText), '_blank', 'noopener,noreferrer')}
                        style={{ flex: 1, minHeight: 40, borderRadius: 9, background: '#16a34a', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' }}
                      >
                        <Share2 size={14} /> WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          window.location.href = getNativeSmsUri(sharePhone, shareSummaryText)
                        }}
                        style={{ flex: 1, minHeight: 40, borderRadius: 9, background: '#0f172a', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' }}
                      >
                        <Smartphone size={14} /> {t('lite.rep.smsBtn', 'Phone SMS')}
                      </button>
                      <button
                        type="button"
                        onClick={handleNativeOrCopyShare}
                        style={{ flex: 1, minHeight: 40, borderRadius: 9, background: '#ffffff', color: '#0369a1', border: '1px solid #7dd3fc', fontWeight: 700, fontSize: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' }}
                      >
                        <Copy size={13} /> {t('lite.rep.copyShare', 'Share / Copy')}
                      </button>
                    </div>

                    {shareNotice && (
                      <div style={{ fontSize: 11.5, color: '#047857', fontWeight: 700 }}>{shareNotice}</div>
                    )}

                    <form onSubmit={handleSendReportEmail} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <input
                        type="email"
                        required
                        value={reportEmail}
                        onChange={(e) => setReportEmail(e.target.value)}
                        placeholder={t('lite.rep.emailPlaceholder', 'Recipient email (e.g. name@gmail.com)')}
                        style={{ flex: 1, minWidth: 160, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, background: '#fff', color: '#0f172a' }}
                      />
                      <button
                        type="submit"
                        disabled={reportMailBusy}
                        style={{ minHeight: 38, padding: '0 12px', borderRadius: 8, background: '#0284c7', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
                      >
                        <Send size={13} /> {reportMailBusy ? t('lite.rep.sending', 'Sending…') : t('lite.rep.emailBtn', 'Email')}
                      </button>
                    </form>

                    {reportMailErr && <div style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 600 }}>{reportMailErr}</div>}
                    {reportMailRes && (
                      <div style={{ fontSize: 11.5, background: '#fff', border: '1px solid #bae6fd', borderRadius: 8, padding: 8 }}>
                        <div style={{ fontWeight: 700, color: reportMailRes.delivered ? '#15803d' : '#0369a1', marginBottom: 4 }}>{reportMailRes.message}</div>
                        {reportMailRes.packageData && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <a href={reportMailRes.packageData.gmailWebUrl} target="_blank" rel="noreferrer" style={{ color: '#1d4ed8', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <ExternalLink size={12} /> {t('lite.rep.gmailWeb', 'Gmail Web')}
                            </a>
                            <a href={reportMailRes.packageData.mailtoUrl} style={{ color: '#047857', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Mail size={12} /> {t('lite.rep.mailApp', 'Mail App')}
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                const url = URL.createObjectURL(reportMailRes.packageData!.emlBlob)
                                const a = document.createElement('a')
                                a.href = url
                                a.download = reportMailRes.packageData!.emlFilename
                                a.click()
                                URL.revokeObjectURL(url)
                              }}
                              style={{ background: 'none', border: 'none', padding: 0, color: '#334155', fontWeight: 700, cursor: 'pointer' }}
                            >
                              .eml
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Reference / Source Verification Modal (Crisp white card, X / ESC / backdrop dismiss) */}
      {activeRef && (
        <div
          onClick={() => setActiveRef(null)}
          role="dialog"
          aria-modal="true"
          aria-label={t('lite.ref.modalAria', 'Data Reference and Source')}
          style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(15, 23, 42, 0.48)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="modal-card-white"
            style={{ maxWidth: 460, width: '100%', background: '#ffffff', color: '#0f172a', borderRadius: 18, padding: 22, border: '2px solid #0284c7', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 16 }}>{activeRef.parameter}</strong>
              <button
                type="button"
                onClick={() => setActiveRef(null)}
                aria-label={t('common.close', 'Close')}
                style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, width: 32, height: 32, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#0f172a' }}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <div>
                <b style={{ color: '#0369a1' }}>{t('lite.ref.datasetLabel', 'Dataset')}:</b> {activeRef.dataset}
              </div>
              <div>
                <b style={{ color: '#0369a1' }}>{t('lite.ref.resolutionLabel', 'Resolution')}:</b> {activeRef.resolution}
              </div>
              <div>
                <b style={{ color: '#0369a1' }}>{t('lite.ref.formulaLabel', 'Formula')}:</b> <code>{activeRef.formula}</code>
              </div>
              <div>
                <b style={{ color: '#0369a1' }}>{t('lite.ref.dateLabel', 'Observation Date')}:</b> {activeRef.acquisitionDate}
                {activeRef.cloudPct !== undefined ? ` (${activeRef.cloudPct}% ${t('lite.ref.cloudPct', 'cloud')})` : ''}
              </div>
              {farm && (
                <div>
                  <b style={{ color: '#0369a1' }}>{t('lite.ref.locationLabel', 'AOI Center')}:</b> {farm.lat.toFixed(5)}°, {farm.lon.toFixed(5)}°
                </div>
              )}
              <p style={{ margin: '4px 0 0', padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12, color: '#475569' }}>
                {activeRef.methodNote}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <MobileBottomNav
        currentNav="Overview"
        onNavChange={(target) => {
          if (target === 'My farms') setDrawerOpen(true)
          else if (target === 'Alerts') onOpenModal('alerts')
          else if (target === 'Crop journal') {
            document.getElementById('lite-field-planning')?.scrollIntoView({ behavior: 'smooth' })
          } else if (target === 'Reports') {
            setReportOpen(true)
            document.getElementById('lite-report-card')?.scrollIntoView({ behavior: 'smooth' })
          } else {
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }
        }}
        onQuickAdd={onDetectGps}
        isMapFocused={mapFocus}
        onToggleMapFocus={() => {
          setMapFocus((v) => !v)
          document.getElementById('my-farms')?.scrollIntoView({ behavior: 'smooth' })
        }}
        unreadAlertsCount={0}
      />
    </div>
  )
}
