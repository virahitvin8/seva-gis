import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import LogoLoader from './LogoLoader'
import PopTheTeamModal from './PopTheTeamModal'
import SecurityBreachAuditModal from './components/SecurityBreachAuditModal'
import { recordPortalAccessTelemetry, recordUserLogin } from './services/securityAuditService'
import { AlertTriangle, ArrowDownToLine, ArrowUpRight, Bell, BookOpen, Check, ChevronDown, ChevronRight, CloudSun, Droplets, ExternalLink, FlaskConical, Globe2, HelpCircle, Info, Layers, Leaf, MapPinned, Mountain, Navigation, Plus, Radar, RefreshCw, Trash2, Search, Settings2, LogOut, ShieldCheck, Sprout, X, Maximize2, Minimize2, LocateFixed, Pencil, Upload } from 'lucide-react'

import { mergeWeekly, weeklyRecords, type WeekRec } from './lib/seva'
import AddFarm, { type NewFarm } from './AddFarm'
import { areaHa, centroid, orderRing, validateAoiGeometry } from './lib/geo'
import { useUIMode } from './lib/uiMode'
import Contact from './Contact'
import Reveal from './Reveal'
import SectionBoundary from './SectionBoundary'
import Credits from './Credits'
import Wordmark from './Wordmark'
import { useAccount } from './Auth'
import { NumbersGuide } from './Scale'
import { farmBBox, farmRing } from './lib/seva'
import { createGeoTiffBlob } from './lib/geoTiffWriter'
import FieldHealthScore from './FieldHealthScore'
import InsightPlayingCardModal, { type InsightCardData } from './InsightPlayingCardModal'
import {
  authenticateWithGoogle,
  disconnectGoogle,
  dispatchExport,
  isGoogleDriveConnected
} from './lib/googleDriveVault'

function lazyWithRetry<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await factory()
    } catch (err: any) {
      if (typeof window !== 'undefined' && /Failed to fetch dynamically imported module|ChunkLoadError/i.test(err?.message || '')) {
        const key = 'chunk_reload_' + window.location.pathname
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1')
          window.location.reload()
        }
      }
      throw err
    }
  })
}

const AgroPanel = lazyWithRetry(() => import('./AgroPanel'))
const CropJournal = lazyWithRetry(() => import('./CropJournal'))
const IndicatorMap = lazyWithRetry(() => import('./IndicatorMap'))
const WaterPanel = lazyWithRetry(() => import('./WaterPanel'))
const Intelligence = lazyWithRetry(() => import('./Intelligence'))
const WeeklyRecords = lazyWithRetry(() => import('./WeeklyRecords'))
const GeoTools = lazyWithRetry(() => import('./GeoTools'))
const Guide = lazyWithRetry(() => import('./Guide'))
const DataManager = lazyWithRetry(() => import('./DataManager'))
const ReportPanel = lazyWithRetry(() => import('./ReportPanel'))
const ProGisExport = lazyWithRetry(() => import('./ProGisExport'))
const VillageView = lazyWithRetry(() => import('./VillageView'))
const DronePrecisionStudio = lazyWithRetry(() => import('./DronePrecisionStudio'))
const DroneReportDossier = lazyWithRetry(() => import('./DroneReportDossier'))
const ResponsivelyStudio = lazyWithRetry(() => import('./components/ResponsivelyStudio'))
const AppStoreScreenshotStudio = lazyWithRetry(() => import('./components/AppStoreScreenshotStudio'))
import LiteShell from './components/LiteShell'
import MobileBottomNav from './components/MobileBottomNav'
import { computeObservationQuality } from './lib/observationQuality'
import { fetchSentinel1Sar, type SarPass } from './lib/sar'

function AoiShape({ farm }: { farm: Parameters<typeof farmRing>[0]; good?: boolean }) {
  const ring = farmRing(farm), k = Math.cos((ring[0][1] * Math.PI) / 180)
  const lons = ring.map(p => p[0]), lats = ring.map(p => p[1])
  const cx = (Math.min(...lons) + Math.max(...lons)) / 2, cy = (Math.min(...lats) + Math.max(...lats)) / 2
  const span = Math.max((Math.max(...lons) - Math.min(...lons)) * k, Math.max(...lats) - Math.min(...lats), 1e-6) * 1.5
  const w = span / k, h = span
  const bbox = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
  const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=${bbox.join(',')}&bboxSR=4326&imageSR=4326&size=96,96&format=jpg&f=image`
  const pts = ring.map(p => `${(((p[0] - bbox[0]) / w) * 48).toFixed(1)},${(((bbox[3] - p[1]) / h) * 48).toFixed(1)}`).join(' ')
  return <svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true"><image href={url} width="48" height="48" preserveAspectRatio="none"/><polygon points={pts} fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round"/><polygon points={pts} fill="none" stroke="#0008" strokeWidth=".5" strokeLinejoin="round"/></svg>
}
import SceneBar from './SceneBar'
import { analyze, barsFromStat, classify, farmNeedsAttention, farmStatus, type Analysis, type SceneOpts } from './lib/seva'

type Farm = { id: string; name: string; location: string; crop: string; area: number; lat: number; lon: number; status: string; ndvi?: number; moisture?: number; rain?: number; elevation?: number; sample: boolean; analysis?: Analysis; polygon?: [number, number][]; passes?: WeekRec[] }
type Zone = { lat: number; lon: number; ndvi?: number; ndmi?: number }
const mappedBoundaryAreaHa = (farm?: Pick<Farm, 'polygon'>) => farm?.polygon && farm.polygon.length >= 3 ? areaHa(farm.polygon) : 0

export const UNCONFIGURED_FIELD: Farm = {
  id: 'unassigned-field',
  name: 'No Field Selected',
  location: 'Delineate or Search Boundary',
  crop: 'Unspecified',
  area: 0,
  lat: 20.5937,
  lon: 78.9629,
  polygon: [],
  status: 'Awaiting boundary definition',
  sample: false
}
export const DEFAULT_FARM = UNCONFIGURED_FIELD
const initialFarms: Farm[] = []
import Lang from './Lang'
import { useI18n } from './lib/i18n'
import { MitraGuide } from './Mitra'
import { pickGreeting, todayLabel } from './lib/greet'
import { logoMark as brandLogo } from './assets/brand'
const DEFAULT_SECTION_ORDER = [
  'crop-journal',
  'health-score',
  'field-intelligence',
  'agro-water',
  'village-view',
  'measurement-tools',
  'gis-export',
  'research-lab',
]

function BrandLogo() {
  const { t } = useI18n()
  return <img className="brand-logo-image" src={brandLogo} alt={t('shell.logoAlt')} onError={(e) => { e.currentTarget.src = '/logo.png' }} />
}

const MAX_MOBILE_FARMS = 5

export default function App() {
  const { who, signOut } = useAccount()
  const { lang, t } = useI18n()
  const { mode, isApp } = useUIMode()
  const effectiveMode = isApp ? 'lite' : mode
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('seva-tour-close'))
  }, [effectiveMode])

  const [farms, setFarms] = useState<Farm[]>(() => {
    try {
      const saved = localStorage.getItem('seva-farms')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter(
            (x: Farm) => x && typeof x === 'object' && x.id && !x.sample && x.id !== 'chanderi-farm-1' && x.name !== 'My GPS Field Boundary'
          )
          if (valid.length > 0) return valid
        }
      }
    } catch {}
    return initialFarms
  })
  const [selected, setSelected] = useState(farms[0]?.id || '')
  const [parcelFilter, setParcelFilter] = useState<'all' | 'healthy' | 'review'>('all')
  const [gpsAddCenter, setGpsAddCenter] = useState<{ lat: number; lon: number } | null>(null)
  const [showAccuracyDetails, setShowAccuracyDetails] = useState(false)
  const [researchLabOpen, setResearchLabOpen] = useState(false)
  const [sarPasses, setSarPasses] = useState<SarPass[]>([])
  const [sarUnavailable, setSarUnavailable] = useState<string>('')

  const handleDetectCurrentLocation = () => {
    if (!navigator.geolocation) {
      setModal('add')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6))
        const lon = Number(pos.coords.longitude.toFixed(6))
        setGpsAddCenter({ lat, lon })
        setModal('add')
        setMessage(t('gps.centeredAdd', `Centered boundary map at your live GPS (${lat.toFixed(4)}°, ${lon.toFixed(4)}°). Draw or walk your real field boundary.`))
      },
      (err) => {
        console.warn('GPS location lookup notice:', err.message)
        setGpsAddCenter(null)
        setModal('add')
      },
      { timeout: 8000, enableHighAccuracy: true }
    )
  }
  const [layersPanelTarget, setLayersPanelTarget] = useState<HTMLDivElement | null>(null)
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const [modal, setModal] = useState('')
  const [showDroneStudio, setShowDroneStudio] = useState(false)
  const [showDroneDossier, setShowDroneDossier] = useState(false)
  const [showResponsively, setShowResponsively] = useState(false)
  const [showMarketingStudio, setShowMarketingStudio] = useState(false)
  const [showSecurityAudit, setShowSecurityAudit] = useState(false)

  useEffect(() => {
    if (!modal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModal('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal])

  const logoTapCountRef = useRef(0)
  const lastLogoTapRef = useRef(0)
  const handleStealthLogoTap = () => {
    const now = Date.now()
    if (now - lastLogoTapRef.current < 600) {
      logoTapCountRef.current += 1
      if (logoTapCountRef.current >= 5) {
        logoTapCountRef.current = 0
        setShowSecurityAudit(prev => !prev)
      }
    } else {
      logoTapCountRef.current = 1
    }
    lastLogoTapRef.current = now
  }

  const [sectionOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('seva-dashboard-layout')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length) {
          const merged = parsed.filter((k: string) => DEFAULT_SECTION_ORDER.includes(k))
          DEFAULT_SECTION_ORDER.forEach(k => {
            if (!merged.includes(k)) merged.push(k)
          })
          return merged
        }
      }
    } catch {}
    return DEFAULT_SECTION_ORDER
  })

  const [query, setQuery] = useState('')
  const [loadingFarmIds, setLoadingFarmIds] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [driveConnected, setDriveConnected] = useState<boolean>(isGoogleDriveConnected)
  const [nav, setNav] = useState('Overview')
  const [menu, setMenu] = useState(false)
  const [mapFocus, setMapFocus] = useState(false)
  const selectedFarmOrNull = (farms.find(item => item.id === selected) || farms[0] || null) as Farm | null
  const farm = (selectedFarmOrNull || DEFAULT_FARM) as Farm
  const loading = !!farm && loadingFarmIds.includes(farm.id)
  const hi = useMemo(() => pickGreeting(who?.name || 'Guest', who?.id === 'guest' || who?.name === 'Guest', lang), [who?.name, who?.id, lang])
  const observationQuality = useMemo(
    () => computeObservationQuality({ analysis: farm?.analysis, polygonLength: farm?.polygon?.length ?? 0 }),
    [farm?.analysis, farm?.polygon?.length]
  )
  useEffect(() => { localStorage.setItem('seva-farms', JSON.stringify(farms)) }, [farms])

  useEffect(() => {
    if (!farm || !farm.polygon || farm.polygon.length < 3 || isApp) {
      setSarPasses([])
      setSarUnavailable('')
      return
    }
    const ctrl = new AbortController()
    fetchSentinel1Sar(farm, ctrl.signal)
      .then(res => {
        if (ctrl.signal.aborted) return
        setSarPasses(res.passes)
        setSarUnavailable(res.unavailableReason || '')
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setSarPasses([])
          setSarUnavailable('Sentinel-1 GRD endpoint unreachable')
        }
      })
    return () => ctrl.abort()
  }, [farm?.id, farm?.polygon?.length, isApp])

  useEffect(() => {
    const handleOpenLab = () => setResearchLabOpen(true)
    window.addEventListener('seva-open-research-lab', handleOpenLab)
    return () => window.removeEventListener('seva-open-research-lab', handleOpenLab)
  }, [])

  useEffect(() => {
    const handleAuthChange = () => setDriveConnected(isGoogleDriveConnected())
    const handleToast = (e: any) => {
      if (e.detail?.message) setMessage(e.detail.message)
    }
    const handleOpenDroneStudio = () => setShowDroneStudio(true)
    const handleOpenDroneDossier = () => setShowDroneDossier(true)
    const handleOpenResponsively = () => setShowResponsively(true)
    const handleOpenMarketingStudio = () => setShowMarketingStudio(true)

    window.addEventListener('seva-google-auth-change', handleAuthChange)
    window.addEventListener('seva-toast', handleToast)
    window.addEventListener('seva-open-drone-studio', handleOpenDroneStudio)
    window.addEventListener('seva-open-drone-dossier', handleOpenDroneDossier)
    window.addEventListener('seva-open-responsively', handleOpenResponsively)
    window.addEventListener('seva-open-marketing-studio', handleOpenMarketingStudio)
    const handleOpenSecurityAudit = () => setShowSecurityAudit(true)
    window.addEventListener('seva-open-security-audit', handleOpenSecurityAudit)
    // Secret hotkey for site administrator: Ctrl + Shift + S to reveal forensic audit
    const handleAdminSecretKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'S' || e.key === 's')) {
        e.preventDefault()
        setShowSecurityAudit(prev => !prev)
      }
    }
    window.addEventListener('keydown', handleAdminSecretKey)

    if (window.location.hash === '#security-audit' || window.location.hash === '#forensics' || window.location.search.includes('security-audit') || window.location.search.includes('forensics')) {
      setShowSecurityAudit(true)
    }
    void recordPortalAccessTelemetry()

    return () => {
      window.removeEventListener('seva-google-auth-change', handleAuthChange)
      window.removeEventListener('seva-toast', handleToast)
      window.removeEventListener('seva-open-drone-studio', handleOpenDroneStudio)
      window.removeEventListener('seva-open-drone-dossier', handleOpenDroneDossier)
      window.removeEventListener('seva-open-responsively', handleOpenResponsively)
      window.removeEventListener('seva-open-marketing-studio', handleOpenMarketingStudio)
      window.removeEventListener('seva-open-security-audit', handleOpenSecurityAudit)
      window.removeEventListener('keydown', handleAdminSecretKey)
    }
  }, [])

  async function handleConnectGoogle() {
    try {
      const res = await authenticateWithGoogle(who?.email, { includeDriveScope: true })
      if (res.success && res.user) {
        setDriveConnected(true)
        setMessage(`Google Drive connected (${res.user.email}). New exports will sync to the "SEVA GIS" Drive folder.`)
        void recordUserLogin({ id: res.user.id || res.user.email, name: res.user.name, email: res.user.email, provider: 'google' })
      } else if (res.error && res.error !== 'Sign-in cancelled') {
        setMessage(res.error)
      }
    } catch (err: any) {
      setMessage(err?.message || 'Could not connect Google Drive')
    }
  }

  function handleDisconnectGoogle() {
    disconnectGoogle()
    setDriveConnected(false)
    setMessage('Disconnected from Google Drive. Outputs will save directly to this device.')
  }

  useEffect(() => {
    if (!mapFocus) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMapFocus(false) }
    const resizeMap = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 150)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.clearTimeout(resizeMap)
      window.removeEventListener('keydown', closeOnEscape)
      document.body.style.overflow = previousOverflow
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 80)
    }
  }, [mapFocus])

  // Scroll-spy: highlight sidebar nav as user scrolls dashboard
  useEffect(() => {
    const targets = [
      { id: 'Overview', getEl: () => document.querySelector('.page-heading') },
      { id: 'My farms', getEl: () => document.getElementById('my-farms') },
      { id: 'Crop journal', getEl: () => document.getElementById('section-crop-journal') }
    ]

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const match = targets.find(t => t.getEl() === entry.target)
          if (match) setNav(match.id)
        }
      }
    }, { rootMargin: '-20% 0px -60% 0px', threshold: 0.1 })

    targets.forEach(t => {
      const el = t.getEl()
      if (el) observer.observe(el)
    })

    return () => observer.disconnect()
  }, [selected])

  const [showPopTeam, setShowPopTeam] = useState(false)
  const [popTeamError, setPopTeamError] = useState<Error | string | null>(null)
  const [popTeamReason, setPopTeamReason] = useState<string>('')

  useEffect(() => {
    const handleOpenModal = (e: any) => { if (e.detail) setModal(e.detail) }
    const handlePopTeamEvent = (e: any) => {
      if (e?.detail) {
        setPopTeamError(e.detail.error || null)
        setPopTeamReason(e.detail.reason || '')
      }
      setShowPopTeam(true)
    }
    const handleUnhandledRejection = (e: PromiseRejectionEvent) => {
      const msg = e.reason?.message || String(e.reason || '')
      if (/ResizeObserver|not a child|removeChild|AbortError/i.test(msg)) return
      console.warn('[SEVA] Captured unhandled promise rejection:', e.reason)
      setPopTeamError(e.reason instanceof Error ? e.reason : new Error(msg))
      setPopTeamReason('Async promise rejection in session')
    }
    window.addEventListener('seva-open-modal', handleOpenModal)
    window.addEventListener('seva:pop-the-team', handlePopTeamEvent)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)
    return () => {
      window.removeEventListener('seva-open-modal', handleOpenModal)
      window.removeEventListener('seva:pop-the-team', handlePopTeamEvent)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])
  const [zone, setZone] = useState<Zone | null>(null)
  const attempted = useRef(new Set<string>())
  const refreshRun = useRef(new Map<string, number>())
  const inFlightAbortRef = useRef<Map<string, AbortController>>(new Map())

  useEffect(() => {
    // When active farm switches, abort in-flight requests for any other parcel
    inFlightAbortRef.current.forEach((ctrl, farmId) => {
      if (farmId !== selected) {
        ctrl.abort()
        inFlightAbortRef.current.delete(farmId)
      }
    })
  }, [selected])

  useEffect(() => {
    return () => {
      inFlightAbortRef.current.forEach(ctrl => ctrl.abort())
      inFlightAbortRef.current.clear()
    }
  }, [])

  async function loadWeather(target: Farm, externalSignal?: AbortSignal) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const onAbort = () => controller.abort()
    if (externalSignal) externalSignal.addEventListener('abort', onAbort, { once: true })
    try {
      const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${target.lat}&longitude=${target.lon}&daily=precipitation_sum&hourly=soil_moisture_0_to_1cm&forecast_days=7&timezone=auto`, { signal: controller.signal })
      if (!response.ok) throw new Error('Weather provider unavailable')
      const data = await response.json()
      const precipitation = Array.isArray(data.daily?.precipitation_sum) ? data.daily.precipitation_sum.filter((value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)) : []
      const moisture = Array.isArray(data.hourly?.soil_moisture_0_to_1cm) ? data.hourly.soil_moisture_0_to_1cm.find((value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)) : undefined
      return { rain: precipitation.length ? precipitation.reduce((sum: number, value: number) => sum + value, 0) : undefined, moisture: typeof moisture === 'number' ? Math.round(moisture * 100) : undefined, elevation: typeof data.elevation === 'number' && Number.isFinite(data.elevation) ? data.elevation : undefined }
    } catch (error) {
      throw error
    } finally {
      clearTimeout(timer)
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort)
    }
  }
  const [opts, setOpts] = useState<SceneOpts>({ mode: 'latest', maxCloud: 30 })
  const [spinningCard, setSpinningCard] = useState<string | null>(null)
  const [activeInsightCard, setActiveInsightCard] = useState<InsightCardData | null>(null)

  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY
      const journalEl = document.querySelector('.crop-journal')
      const myFarmsEl = document.getElementById('my-farms')
      if (journalEl) {
        const rect = journalEl.getBoundingClientRect()
        if (rect.top <= 200 && rect.bottom >= 100) {
          setNav('Crop journal')
          return
        }
      }
      if (myFarmsEl) {
        const rect = myFarmsEl.getBoundingClientRect()
        if (rect.top <= 200 && rect.bottom >= 100) {
          setNav('My farms')
          return
        }
      }
      if (scrollY < 300) {
        setNav('Overview')
      }
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])
  async function refreshCard(id: string, displayTitle?: string) {
    if (!farm) return
    setSpinningCard(id)
    const cardCtrl = new AbortController()
    const timer = setTimeout(() => cardCtrl.abort(), 16000)
    try {
      if (id === 'veg') {
        const satellite = await analyze(farm, opts, cardCtrl.signal)
        setFarms(current => current.map(item => item.id === farm.id ? { ...item, analysis: satellite, ndvi: Number(satellite.ndvi.mean.toFixed(2)), status: farmStatus(satellite) } : item))
        setMessage('Vegetation health updated from Sentinel-2.')
      } else {
        const w = await loadWeather(farm, cardCtrl.signal)
        setFarms(current => current.map(item => item.id === farm.id ? { ...item, ...w } : item))
        setMessage(`${displayTitle || id} updated.`)
      }
    } catch (e) {
      if (cardCtrl.signal.aborted) return
      console.warn(`Failed refreshing ${id}:`, e)
      setMessage(`Could not refresh ${displayTitle || id}.`)
    } finally {
      clearTimeout(timer)
      setTimeout(() => setSpinningCard(null), 700)
    }
  }
  async function refresh(target = farm, o: SceneOpts = opts) {
    if (!target) return
    // Cancel previous in-flight requests for this target parcel
    const prevCtrl = inFlightAbortRef.current.get(target.id)
    if (prevCtrl) {
      prevCtrl.abort()
      inFlightAbortRef.current.delete(target.id)
    }
    const controller = new AbortController()
    inFlightAbortRef.current.set(target.id, controller)

    try {
      const runId = (refreshRun.current.get(target.id) ?? 0) + 1
      refreshRun.current.set(target.id, runId)
      attempted.current.add(target.id)
      weeklyTried.current.delete(target.id)
      setLoadingFarmIds(current => current.includes(target.id) ? current : [...current, target.id])
      if (selectedRef.current === target.id) setMessage('Searching Sentinel-2 scenes that cover your whole farm…')
      const [weather, satellite] = await Promise.allSettled([
        loadWeather(target, controller.signal),
        analyze(target, o, controller.signal)
      ])
      if (refreshRun.current.get(target.id) !== runId || controller.signal.aborted) return
      setFarms(current => current.map(item => {
        if (item.id !== target.id) return item
        const next: Farm = { ...item }
        if (weather.status === 'fulfilled') Object.assign(next, weather.value)
        if (satellite.status === 'fulfilled') {
          const a = satellite.value
          Object.assign(next, { analysis: a, ndvi: Number(a.ndvi.mean.toFixed(2)), status: farmStatus(a) })
        }
        return next
      }))
      const reason = satellite.status === 'rejected' ? (satellite.reason instanceof Error ? satellite.reason.message : 'Satellite service unavailable') : ''
      if (selectedRef.current === target.id && !controller.signal.aborted) {
        setMessage(satellite.status === 'fulfilled' ? `Live Sentinel-2 analysis complete (${new Date(satellite.value.scene?.datetime || Date.now()).toLocaleDateString()}, ${satellite.value.scene?.cloud ?? 0}% cloud${satellite.value.scene?.filled ? `, gaps filled from ${satellite.value.scene.filled} other pass${satellite.value.scene.filled > 1 ? 'es' : ''}` : ''}).${weather.status === 'rejected' ? ' Weather could not be fetched.' : ''}` : `Satellite analysis failed: ${reason}. Existing values are unchanged.`)
      }
    } finally {
      // Ensure controller is cleaned up from map (but only if it's still the current controller for this farm)
      if (inFlightAbortRef.current.get(target.id) === controller) {
        inFlightAbortRef.current.delete(target.id)
      }
      setLoadingFarmIds(current => current.filter(id => id !== target.id))
    }
  }

  useEffect(() => { if (farm && !farm.analysis && !attempted.current.has(farm.id)) refresh(farm) }, [farm?.id])
  const weeklyTried = useRef(new Set<string>())
  useEffect(() => {
    if (!farm || farm.passes?.length || weeklyTried.current.has(farm.id)) return
    const target = farm
    weeklyTried.current.add(target.id)
    const timer = setTimeout(async () => {
      try {
        const records = await weeklyRecords(target)
        if (records.length) {
          setFarms(current => current.map(x => x.id === target.id ? { ...x, passes: mergeWeekly(x.passes, records) } : x))
        }
      } catch (e) {
        console.warn('Could not fetch weekly records for farm:', target.name, e)
      }
    }, 1200)
    return () => clearTimeout(timer)
  }, [farm?.id])
  function removeFarm(target: Farm) {
    if (!window.confirm(`Remove "${target.name}" from this device?`)) return
    const rest = farms.filter(item => item.id !== target.id)
    setFarms(rest)
    if (selected === target.id) setSelected(rest[0]?.id ?? '')
    setMessage(`Removed ${target.name}.`)
  }
  function updateFarm(updated: Farm) {
    setFarms(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item))
    refresh(updated)
    setMessage(`Updated parcel coordinates for "${updated.name}".`)
  }
  useEffect(() => {
    const handleUpdate = (e: any) => {
      if (e.detail && e.detail.id) {
        setFarms(current => current.map(item => item.id === e.detail.id ? { ...item, ...e.detail } : item))
        refresh(e.detail)
        setMessage(`Relocated parcel "${e.detail.name || ''}" to ${e.detail.location || 'new coordinates'}.`)
      }
    }
    window.addEventListener('seva-update-farm', handleUpdate)
    return () => window.removeEventListener('seva-update-farm', handleUpdate)
  }, [])
  function addBoundary({ name, crop, ring, measuredHa }: NewFarm & { measuredHa?: number }) {
    if (isApp && farms.length >= MAX_MOBILE_FARMS) {
      setModal('')
      setMessage(t('lite.maxFarmsError', 'You can monitor up to 5 farms in the mobile app. Remove a saved plot to add a new one.'))
      return
    }
    const isPolygon = ring.length >= 3
    if (isPolygon) {
      let v = validateAoiGeometry(ring)
      if (!v.valid && v.isSelfIntersecting) {
        const ordered = orderRing(ring)
        const recheck = validateAoiGeometry(ordered)
        if (recheck.valid) {
          ring = ordered
          v = recheck
        }
      }
      if (!v.valid) {
        setMessage(v.error || 'Invalid area of interest geometry.')
        return
      }
      ring = v.closedRing
    }
    const { lat, lon } = centroid(ring)
    const farmName = name?.trim() || `${crop || 'Parcel'} (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`
    const next: Farm = {
      id: crypto.randomUUID(),
      name: farmName,
      location: `${lat.toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${lon.toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`,
      crop: crop || 'Paddy',
      area: isPolygon ? (measuredHa && measuredHa > 0 ? measuredHa : areaHa(ring)) : 4.0,
      lat,
      lon,
      polygon: isPolygon ? ring : undefined,
      status: 'Awaiting satellite data',
      sample: false
    }
    setFarms(current => {
      const updated = [...current, next]
      try { localStorage.setItem('seva-farms', JSON.stringify(updated)) } catch {}
      return updated
    })
    setSelected(next.id)
    setModal('')
    setMessage(`Added new Area of Interest "${farmName}". Streaming Sentinel-2 satellite data...`)
    refresh(next)
  }

  function handleSaveWalkedBoundary(ring: [number, number][], name: string, measuredHa?: number) {
    if (!ring || ring.length < 3) return
    addBoundary({
      name: name || 'Walked GPS Boundary',
      crop: farm?.crop && farm.crop !== 'Unspecified' ? farm.crop : 'Paddy',
      ring,
      measuredHa,
    })
  }

  function go(text: string) {
    setNav(text); setMenu(false)
    if (text === 'Alerts') return setModal('alerts')
    if (text === 'Reports') return setModal('reports')
    const id = text === 'Overview' ? 'top' : text === 'My farms' ? 'my-farms' : 'crop-journal'
    requestAnimationFrame(() => (id === 'top' ? window.scrollTo({ top: 0, behavior: 'smooth' }) : document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })))
  }
  function exportReport() {
    const data = {
      ...farm,
      observationQuality,
      disclosure: 'Satellite indices come from Sentinel-2 L2A via Microsoft Planetary Computer and are cloud/shadow-masked with the SCL layer and clipped to the farm boundary. Weather comes from Open-Meteo and soil estimates from ISRIC SoilGrids.',
      exported: new Date().toISOString()
    }
    const json = JSON.stringify(data, null, 2)
    void dispatchExport({
      category: 'data',
      fileName: `seva-${(farm?.name || 'field').toLowerCase().replace(/\s+/g, '-')}.json`,
      blob: json,
      mimeType: 'application/json',
      customToast: `Saved farm record to device & Google Drive: SEVA GIS / User Data & Cache`
    })
  }
  function addBatchFarms(newItems: { name: string; crop: string; lat: number; lon: number; area: number }[]) {
    const added: Farm[] = newItems.map(item => ({
      id: crypto.randomUUID(),
      name: item.name,
      crop: item.crop,
      lat: item.lat,
      lon: item.lon,
      area: item.area,
      location: `${item.lat.toFixed(4)}° N, ${item.lon.toFixed(4)}° E`,
      status: 'Awaiting satellite data',
      sample: false,
    }))
    setFarms(curr => [...curr, ...added])
    if (added[0]) {
      setSelected(added[0].id)
      refresh(added[0])
    }
  }

  const sharedOverlays = (
    <>
      {message && (
        <div className="toast" role="status">
          <ShieldCheck size={19} />
          {message}
          <button type="button" aria-label="Dismiss" onClick={() => setMessage('')}>
            <X size={17} />
          </button>
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1050,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => setModal('')}
        >
          <section
            className="modal modal-card-white"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            style={{ background: '#ffffff', color: '#0f172a', position: 'relative' }}
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label={t('common.close', 'Close')}
              onClick={() => setModal('')}
              style={{
                position: 'absolute',
                top: 14,
                right: 14,
                width: 34,
                height: 34,
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#f1f5f9',
                color: '#0f172a',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>
            <span className="modal-icon"><BrandLogo /></span>
            <div className="eyebrow">{t('shell.wordmark')}</div>
            <h2 id="modal-title" style={{ color: '#0f172a' }}>
              {modal === 'add'
                ? 'Set up an Area of Interest for remote analysis.'
                : modal === 'zone'
                  ? 'Understand this spot.'
                  : modal === 'sources'
                    ? 'Open data. Transparent limits.'
                    : modal === 'alerts'
                      ? 'Area advisories.'
                      : modal === 'reports'
                        ? 'Take your insights with you.'
                        : modal === 'data'
                          ? 'Your account and data.'
                          : modal === 'settings'
                            ? 'Your personal workspace.'
                            : 'From coordinates to clarity.'}
            </h2>
            {modal === 'data' ? (
              <Suspense fallback={<div className="reveal-loading">{t('load.dataManager')}</div>}><DataManager /></Suspense>
            ) : modal === 'add' ? (
              <AddFarm onAdd={addBoundary} onError={setMessage} initialCenter={gpsAddCenter} />
            ) : modal === 'zone' ? (() => {
              const verdict = classify(zone ? zone.ndvi : farm?.analysis?.ndvi?.mean)
              return (
                <>
                  <span className={`status ${verdict.level === 'good' ? 'good' : verdict.level === 'neutral' ? 'neutral' : 'warning'}`}><i />{verdict.label}</span>
                  <p>{zone ? `Pixel at ${zone.lat.toFixed(5)}°, ${zone.lon.toFixed(5)}° from the ${farm?.analysis?.scene?.datetime ? new Date(farm.analysis.scene.datetime).toLocaleDateString() : ''} Sentinel-2 scene.` : 'Area average from the latest Sentinel-2 scene.'}</p>
                  <div className="advisory-facts">
                    <span>NDVI<strong>{(zone ? zone.ndvi : farm?.analysis?.ndvi?.mean)?.toFixed(2) ?? '—'}</strong></span>
                    <span>NDMI<strong>{(zone ? zone.ndmi : farm?.analysis?.ndmi?.mean)?.toFixed(2) ?? '—'}</strong></span>
                    <span>Cloud<strong>{farm?.analysis?.scene?.cloud !== undefined ? `${farm.analysis.scene.cloud}%` : '—'}</strong></span>
                  </div>
                  <h3>{t('advice.title')}</h3>
                  <p>{verdict.advice}</p>
                  <div className="privacy-note"><ShieldCheck size={18} />{t('src.note')}</div>
                </>
              )
            })() : modal === 'sources' ? (
              <>
                <p>{t('src.intro')}</p>
                {[
                  ['Satellite imagery', 'Sentinel-2 L2A preview from Microsoft Planetary Computer. Native band resolution varies.'],
                  ['Google Earth Engine tiles', 'Optional Cloud Run rendering for the selected spectral layer. Summary values and terrain models remain labelled by their own source until separately migrated and checked.'],
                  ['Vegetation indices', 'Calculated in the browser from available Sentinel-2 preview bands. Cloud and shadow masking uses the scene classification layer when available.'],
                  ['Weather & soil', 'Open-Meteo forecast data and SoilGrids estimates. Soil moisture is modeled at coarse resolution, not measured by an in-situ probe.'],
                  ['Terrain', 'Copernicus GLO-30 digital elevation data for elevation, slope, aspect and hillshade. This is not an engineering survey.'],
                ].map(([title, description]) => (
                  <div className="source-item" key={title}><Check size={17} /><div><h3>{title}</h3><p>{description}</p></div></div>
                ))}
                <a className="external-link" href="https://open-meteo.com/" target="_blank" rel="noreferrer">{t('src.openMeteo')}<ExternalLink size={15} /></a>
              </>
            ) : modal === 'alerts' ? (
              <>
                {farms.filter(farmNeedsAttention).map(item => (
                  <button className="alert-row" key={item.id} onClick={() => { startTransition(() => setSelected(item.id)); setZone(null); setModal('zone') }}>
                    <Droplets size={21} />
                    <div><h3>{item.name}</h3><p>{item.status} · {item.analysis?.stressPct?.toFixed(0) ?? 0}% of pixels stressed</p></div>
                    <ChevronRight size={18} />
                  </button>
                ))}
                {!farms.some(farmNeedsAttention) && <p>{t('alert.none')}</p>}
                <p>{t('alert.note')}</p>
              </>
            ) : modal === 'reports' ? (
              <Suspense fallback={<div className="reveal-loading">{t('load.report')}</div>}><ReportPanel farm={(farm || DEFAULT_FARM) as any} /></Suspense>
            ) : modal === 'guide' ? (
              <Suspense fallback={<div className="reveal-loading">{t('load.fieldGuide')}</div>}><Guide /></Suspense>
            ) : modal === 'settings' ? (
              <>
                <p>{t('privacy.storage')}</p>
                <p>{t('privacy.payment')}</p>
                {driveConnected ? (
                  <div style={{ padding: 12, background: 'rgba(34, 197, 94, 0.08)', border: '1px solid rgba(34, 197, 94, 0.3)', borderRadius: 10, margin: '14px 0' }}>
                    <h3 style={{ margin: '0 0 6px', fontSize: 14, color: '#15803d', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Check size={16} /> Google Drive Cloud Vault Active
                    </h3>
                    <p style={{ margin: '0 0 10px', fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                      All downloaded GeoTIFFs, CartoMap PNGs, reports, and farm cache are automatically organized inside your Google Drive folder: <b>SEVA GIS</b> (subfolders: <code>TIFF Files</code>, <code>Images</code>, <code>Reports</code>, <code>User Data &amp; Cache</code>). If offline, everything saves directly to your device.
                    </p>
                    <button type="button" className="outline compact" onClick={handleDisconnectGoogle} style={{ fontSize: 12 }}>
                      Disconnect Google Drive
                    </button>
                  </div>
                ) : (
                  <div style={{ padding: 12, background: '#f8fafd', border: '1.5px solid #cbd5e1', borderRadius: 10, margin: '14px 0' }}>
                    <h3 style={{ margin: '0 0 6px', fontSize: 14, color: '#0f172a' }}>Google Drive Cloud Sync</h3>
                    <p style={{ margin: '0 0 10px', fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                      Connect your Google Account to automatically create a <b>SEVA GIS</b> folder in your Google Drive. All your exported TIFFs, maps, and reports will be organized automatically.
                    </p>
                    <button
                      type="button"
                      className="outline"
                      onClick={handleConnectGoogle}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 12 }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                      </svg>
                      Sign in with Google / Connect Drive
                      <ArrowUpRight size={14} />
                    </button>
                  </div>
                )}
                <button type="button" className="outline" onClick={signOut}><LogOut size={16} />Log out of {who?.name || 'Workspace'}</button>
              </>
            ) : (
              <>
                <p>1. Add or select an Area of Interest (AOI) boundary.<br />2. Inspect acquisition date and cloud masking of satellite and DEM passes.<br />3. Switch between spectral and hydrological layers to assess spatial variability.<br />4. Query any point or cluster to review zonal values and uncertainty.<br />5. Generate and export structured reports or GIS rasters for remote verification.</p>
                <div className="privacy-note"><ShieldCheck size={20} />{t('ground.note')}</div>
              </>
            )}
          </section>
        </div>
      )}
      {showDroneStudio && (
        <Suspense fallback={<LogoLoader text="Calibrating UAV Orthomosaic..." />}>
          <DronePrecisionStudio
            farm={farm}
            onClose={() => setShowDroneStudio(false)}
            onExportDossier={() => {
              setShowDroneStudio(false)
              setShowDroneDossier(true)
            }}
          />
        </Suspense>
      )}
      {showDroneDossier && (
        <Suspense fallback={<LogoLoader text="Generating Drone Precision Dossier..." />}>
          <DroneReportDossier farm={farm} onClose={() => setShowDroneDossier(false)} />
        </Suspense>
      )}
      {showResponsively && (
        <Suspense fallback={<LogoLoader text="Calibrating Multi-Device Viewports..." />}>
          <ResponsivelyStudio farm={farm} onClose={() => setShowResponsively(false)} />
        </Suspense>
      )}
      {showMarketingStudio && (
        <Suspense fallback={<LogoLoader text="Initializing Marketing Showcase Studio..." />}>
          <AppStoreScreenshotStudio farm={farm} onClose={() => setShowMarketingStudio(false)} />
        </Suspense>
      )}
      <SecurityBreachAuditModal isOpen={showSecurityAudit} onClose={() => setShowSecurityAudit(false)} />
      <PopTheTeamModal
        isOpen={showPopTeam}
        onClose={() => setShowPopTeam(false)}
        error={popTeamError}
        initialReason={popTeamReason}
        farmName={farm?.name}
        farmLocation={farm?.location}
        userEmail={who?.email}
        userName={who?.name}
      />
      <InsightPlayingCardModal
        card={activeInsightCard}
        onClose={() => setActiveInsightCard(null)}
        onDownloadGeoTiff={(card) => {
          try {
            if (!farm) return
            const [w, s, e, n] = farmBBox(farm)
            const canvas = document.createElement('canvas')
            canvas.width = 256
            canvas.height = 256
            const ctx = canvas.getContext('2d')
            if (!ctx) return
            ctx.fillStyle = '#0f172a'
            ctx.fillRect(0, 0, 256, 256)

            const ring = farmRing(farm)
            ctx.beginPath()
            ring.forEach(([lon, lat], i) => {
              const cx = ((lon - w) / (e - w || 0.001)) * 256
              const cy = ((n - lat) / (n - s || 0.001)) * 256
              if (i === 0) ctx.moveTo(cx, cy)
              else ctx.lineTo(cx, cy)
            })
            ctx.closePath()
            ctx.fillStyle = card.status === 'good' ? '#16a34a' : card.status === 'warn' ? '#d97706' : '#2563eb'
            ctx.fill()
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 2
            ctx.stroke()

            const imgData = ctx.getImageData(0, 0, 256, 256)
            const blob = createGeoTiffBlob(256, 256, [w, s, e, n], imgData.data)
            void dispatchExport({
              category: 'tiff',
              fileName: `${farm.name.replace(/\W+/g, '_')}_${card.acronym || 'PARAM'}_GeoTIFF.tif`,
              blob,
              mimeType: 'image/tiff',
              customToast: `Exported ${card.acronym || 'PARAM'} GeoTIFF · Saved to device & organized in Google Drive: SEVA GIS / TIFF Files`,
            })
          } catch (err) {
            console.warn('GeoTIFF download error:', err)
          }
        }}
      />
    </>
  )

  if (effectiveMode === 'lite') {
    return (
      <>
        <LiteShell
          farms={farms}
          farm={selectedFarmOrNull}
          selectedId={selected}
          loading={loading}
          opts={opts}
          who={who || { id: 'guest', name: 'Guest', email: '' }}
          driveConnected={driveConnected}
          onSelectFarm={id => startTransition(() => setSelected(id))}
          onRemoveFarm={removeFarm}
          onRefresh={(targetFarm, nextOpts) => {
            if (nextOpts) setOpts(nextOpts)
            refresh(targetFarm, nextOpts)
          }}
          onOpenAdd={() => setModal('add')}
          onDetectGps={handleDetectCurrentLocation}
          onOpenRemoteScout={() => {}}
          onOpenModal={m => setModal(m)}
          onConnectGoogle={handleConnectGoogle}
          onSignOut={signOut}
          onSaveWalkedBoundary={handleSaveWalkedBoundary}
        />
        <MitraGuide name={who?.name || 'Guest'} guest={who?.name === 'Guest' || !who} />
        {sharedOverlays}
      </>
    )
  }

  return <div className="app-shell seva-premium enterprise-theme">
    <aside className={`sidebar ${menu ? 'mobile-open' : ''}`}>
      <a className="brand notranslate" translate="no" href="#"><span className="brand-icon"><BrandLogo/></span><Wordmark variant="pro"/></a>
      <div className="workspace"><span className="workspace-avatar">A</span><div>{t('shell.myWorkspace')}<small>{t('shell.planBadge')}</small></div><ChevronDown size={16}/></div>
      <div className="nav-label">{t('shell.workspace').toUpperCase()}</div>
      <nav data-tour-id="pro-nav">{[{ id: 'Overview', label: t('nav.overview'), icon: Layers }, { id: 'My farms', label: t('nav.farms'), icon: MapPinned }, { id: 'Crop journal', label: t('nav.journal'), icon: Sprout }, { id: 'Alerts', label: t('nav.alerts'), icon: Bell }, { id: 'Reports', label: t('nav.reports'), icon: ArrowDownToLine }].map(({id,label,icon: Icon}) => <button key={id} className={nav === id ? 'active' : ''} onClick={() => go(id)}><Icon size={19}/>{label}{id === 'Alerts' && farms.some(farmNeedsAttention) && <span className="nav-count">{farms.filter(farmNeedsAttention).length}</span>}</button>)}</nav>
      <div className="nav-label resources-label">{t('shell.resources').toUpperCase()}</div><nav><button onClick={() => setModal('sources')}><Globe2 size={19}/>{t('shell.dataSources')}<ArrowUpRight size={14}/></button><button onClick={() => setModal('data')}><ShieldCheck size={19}/>{t('shell.dataManager')}</button></nav>
      <div className="sidebar-bottom"><div className="service-card"><BrandLogo/><h4>{t('hero.line1')}<br/>{t('hero.openToEveryone')}</h4><p>{t('hero.line2')}</p><span>{t('hero.eyebrow')} <ArrowUpRight size={14}/></span></div><button className="help notranslate" onClick={() => { setPopTeamError(null); setPopTeamReason('User clicked Pop the Team from sidebar'); setShowPopTeam(true) }} style={{ color: '#fca5a5', border: '1px solid #7f1d1d', background: 'rgba(127, 29, 29, 0.2)' }}><AlertTriangle size={17} color="#f87171"/>{t('shell.popTeamAlt')}</button><div className="bottom-nav"><button type="button" className="help" onClick={() => setModal('guide')}><BookOpen size={17}/>{t('shell.fieldGuide')}</button><div className="profile"><div className="user-avatar">{(who?.name || 'G')[0].toUpperCase()}</div><div className="profile-name">{who?.name || 'Guest'}<small>{who?.email || 'Saved on this device'}</small></div><button type="button" aria-label="Settings" onClick={() => setModal('settings')}><Settings2 size={18}/></button></div><span className="open-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 10, color: '#b9cabe', margin: '10px 2px 6px' }}><span style={{ width: 5, height: 5, borderRadius: '50%', background: '#669853' }} /> {t('shell.poweredBy')}</span><div className="bottom-nav-actions" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}><button type="button" className="help navi-guide-btn" data-tour-id="pro-navi-guide" onClick={() => window.dispatchEvent(new Event('seva-tour'))} style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><HelpCircle size={16}/><span>{t('shell.naviFieldGuide', 'NAVI Field Guide')}</span></button><button type="button" className="logout" data-tour-id="pro-signout" aria-label="Log out" title={t('shell.logout')} onClick={signOut}><LogOut size={16}/>{t('shell.logout')}</button></div></div></div>
    </aside>
    <div className="main-shell"><header className="topbar"><div className="breadcrumb"><button className="mobile-menu" aria-label={t('shell.openNav')} onClick={() => setMenu(!menu)}><i className="fa-solid fa-bars-staggered"/></button><span className="top-brand notranslate" onClick={handleStealthLogoTap} style={{ cursor: 'pointer' }} translate="no"><img src={brandLogo} alt="" onError={(e) => { e.currentTarget.src = '/logo.png' }}/><Wordmark variant="pro"/><i className="fa-solid fa-satellite top-sat" aria-hidden="true"/></span><span className="crumb-text">{t('shell.workspace')}</span><ChevronRight size={14} className="crumb-text"/><strong>{nav === 'Overview' ? t('nav.overview') : nav === 'My farms' ? t('nav.farms') : nav === 'Crop journal' ? t('nav.journal') : nav}</strong></div><div className="topbar-right"><Lang/><button aria-label="Notifications" className="notification" onClick={() => setModal('alerts')}><Bell size={19}/><i/></button><button type="button" className={`top-drive-btn notranslate ${driveConnected ? 'connected' : ''}`} title={driveConnected ? 'Google Drive connected · Files organize into SEVA GIS' : 'Sign in with Google to auto-organize outputs in Google Drive'} onClick={() => { if (driveConnected) setModal('settings'); else void handleConnectGoogle() }} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: driveConnected ? 'rgba(34, 197, 94, 0.12)' : '#ffffff', border: driveConnected ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid #cbd5e1', color: driveConnected ? '#15803d' : '#334155', padding: '4px 10px', height: '30px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s ease' }}><svg width="12" height="12" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg><span>{driveConnected ? t('top.driveConnected') : t('top.googleSignIn')}</span></button><span className="top-avatar" title={who?.name || 'Guest'}>{(who?.name || 'G')[0].toUpperCase()}</span></div></header>
      <main>
        <div className="page-heading">
          <div style={{ flex: 1, minWidth: 260 }}>
            <div className="eyebrow">{todayLabel(lang)}</div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <h1 style={{ margin: 0 }}>{hi.text}{hi.dot && <span>.</span>}</h1>
              <div
                data-tour-id="pro-live-accuracy"
                style={{
                  position: 'relative',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: observationQuality.hasLivePass
                    ? (observationQuality.tone === 'good' ? '#ecfdf5' : observationQuality.tone === 'warn' ? '#fffbeb' : '#fef2f2')
                    : '#f1f5f9',
                  border: observationQuality.hasLivePass
                    ? (observationQuality.tone === 'good' ? '1px solid #86efac' : observationQuality.tone === 'warn' ? '1px solid #fcd34d' : '1px solid #fca5a5')
                    : '1px solid #cbd5e1',
                  color: '#0f172a',
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                <Radar size={15} color={observationQuality.hasLivePass ? (observationQuality.tone === 'good' ? '#059669' : observationQuality.tone === 'warn' ? '#d97706' : '#dc2626') : '#475569'} />
                <span>
                  {observationQuality.hasLivePass
                    ? `${t('quality.label', 'Live Observation Quality')}: ~${observationQuality.accuracyPct}% (${t('quality.estimateTag', 'estimate')})`
                    : t('quality.awaitingPass', 'Awaiting AOI / Live Pass')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAccuracyDetails(v => !v)}
                  aria-label={t('quality.expertDetails', 'Expert details')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 8px',
                    borderRadius: 999,
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#334155',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Info size={12} />
                  <span>{t('quality.expertDetails', 'Expert details')}</span>
                </button>
                {selectedFarmOrNull && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => refresh(selectedFarmOrNull, { ...opts, mode: 'latest' })}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '2px 8px',
                      borderRadius: 999,
                      border: 'none',
                      background: '#059669',
                      color: '#ffffff',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: loading ? 'wait' : 'pointer',
                    }}
                  >
                    <RefreshCw size={11} className={loading ? 'spin' : ''} />
                    <span>{t('quality.livePassBtn', 'Live Pass')}</span>
                  </button>
                )}
              </div>
            </div>
            {showAccuracyDetails && (
              <div
                style={{
                  marginTop: 10,
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  boxShadow: '0 8px 24px rgba(15,23,42,0.08)',
                  fontSize: 12,
                  color: '#334155',
                  lineHeight: 1.5,
                  maxWidth: 740,
                }}
              >
                {observationQuality.hasLivePass ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ color: '#0f172a' }}>{observationQuality.methodName}</strong>
                      <button type="button" onClick={() => setShowAccuracyDetails(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }}>
                        <X size={14} />
                      </button>
                    </div>
                    <div>{observationQuality.formula}</div>
                    <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                      <span><b>{t('quality.sceneId', 'Scene')}:</b> {observationQuality.sceneId}</span>
                      <span><b>{t('quality.passDate', 'Acquired')}:</b> {observationQuality.passDateIso ? new Date(observationQuality.passDateIso).toLocaleDateString() : '—'} ({observationQuality.passAgeDays ?? 0}d ago)</span>
                      <span><b>{t('quality.clearPixels', 'Clear sky')}:</b> {observationQuality.clearSkyPct}% ({observationQuality.validPixels ?? 0} px)</span>
                      <span><b>{t('quality.cloudCover', 'Scene cloud')}:</b> {observationQuality.cloudPct}%</span>
                      <span><b>{t('quality.nextPass', 'Next 5-day pass')}:</b> {observationQuality.nextExpectedPassIso || '—'}</span>
                    </div>
                    <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #e2e8f0', color: '#475569' }}>
                      <b>Sentinel-1 SAR (All-Weather):</b>{' '}
                      {sarPasses.length > 0
                        ? `${sarPasses.length} recent C-band IW passes (${sarPasses[0].datetime.slice(0, 10)}, ${sarPasses[0].orbit})`
                        : (sarUnavailable || t('quality.sarChecking', 'Querying Planetary Computer Sentinel-1 GRD catalog…'))}
                    </div>
                  </>
                ) : (
                  <div>{t('quality.noAoiNote', 'Draw or select an Area of Interest polygon to stream live Sentinel-2 L2A & Sentinel-1 SAR telemetry and calculate observation quality.')}</div>
                )}
              </div>
            )}
            <p>{hi.line}</p>
          </div>
          <button className="primary" data-tour-id="pro-add-area" onClick={() => { setGpsAddCenter(null); setModal('add') }}><Plus size={18}/>{t('action.add')}</button>
        </div>
      <Guide/>
      {!farm ? <div className="empty-farms"><i className="fa-solid fa-seedling"/><h2>{t('empty.title')}</h2><p>{t('empty.body')}</p><button className="primary" onClick={() => setModal('add')}><Plus size={18}/>{t('action.add')}</button></div> : <>
      {farms.length === 0 && (
        <section className="pro-field-onboarding-card" style={{
          background: 'linear-gradient(135deg, rgba(7, 17, 12, 0.95), rgba(13, 29, 21, 0.92))',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.45)',
          borderRadius: 16,
          padding: '24px',
          marginBottom: 20,
          color: '#e2e8f0'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
            <div style={{ maxWidth: 640 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 10px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.35)', color: '#86efac', fontSize: 12, fontWeight: 700, marginBottom: 12 }}>
                <ShieldCheck size={14} /> {t('onboard.badge')}
              </div>
              <h2 style={{ fontFamily: 'Manrope, sans-serif', fontSize: 24, fontWeight: 800, margin: '0 0 8px', color: '#f8fafc', letterSpacing: '-0.02em' }}>
                {t('onboard.title')}
              </h2>
              <p style={{ fontSize: 13.5, lineHeight: 1.5, color: '#94a3b8', margin: 0 }}>
                {t('onboard.desc')}
              </p>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                className="primary"
                onClick={handleDetectCurrentLocation}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#10b981', color: '#07110c', fontWeight: 700, padding: '10px 18px', borderRadius: 999, border: 'none', cursor: 'pointer', boxShadow: '0 4px 14px rgba(16, 185, 129, 0.35)' }}
              >
                <LocateFixed size={16} /> {t('onboard.detectGps')}
              </button>
              <button
                className="outline"
                onClick={() => setModal('add')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 999, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.2)', color: '#f1f5f9', background: 'rgba(255,255,255,0.05)' }}
              >
                <Pencil size={15} /> {t('onboard.delineateMap')}
              </button>
              <button
                className="outline"
                onClick={() => setModal('add')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 999, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.2)', color: '#f1f5f9', background: 'rgba(255,255,255,0.05)' }}
              >
                <Upload size={15} /> {t('onboard.importGeo')}
              </button>
            </div>
          </div>
        </section>
      )}
      <div className="summary-grid" role="group" aria-label={t('dash.filterAria', 'Filter parcel workspace')}>
        <button
          type="button"
          className="summary-card"
          onClick={() => setParcelFilter('all')}
          aria-pressed={parcelFilter === 'all'}
          style={{
            textAlign: 'left',
            cursor: 'pointer',
            outline: parcelFilter === 'all' ? '2px solid #059669' : 'none',
            outlineOffset: '-2px',
          }}
        >
          <span className="metric-icon"><MapPinned size={21}/></span>
          <div><span>{t('dash.totalFarms')}</span><strong>{farms.length}<small>{new Set(farms.map(item => item.location)).size} {t('dash.acrossLocations')}</small></strong></div>
        </button>
        <button
          type="button"
          className="summary-card"
          onClick={() => setParcelFilter('all')}
          style={{ textAlign: 'left', cursor: 'pointer' }}
        >
          <span className="metric-icon"><Sprout size={21}/></span>
          <div><span>{t('dash.mappedArea')}</span><strong>{farms.reduce((sum,item) => sum + mappedBoundaryAreaHa(item), 0).toFixed(1)} <em>ha</em><small>{(farms.reduce((sum,item) => sum + mappedBoundaryAreaHa(item), 0) * 2.47105381).toFixed(1)} {t('dash.acresOnly')}</small></strong></div>
        </button>
        <button
          type="button"
          className="summary-card"
          onClick={() => setParcelFilter(f => (f === 'healthy' ? 'all' : 'healthy'))}
          aria-pressed={parcelFilter === 'healthy'}
          style={{
            textAlign: 'left',
            cursor: 'pointer',
            outline: parcelFilter === 'healthy' ? '2px solid #16a34a' : 'none',
            outlineOffset: '-2px',
          }}
        >
          <span className="metric-icon healthy"><Leaf size={21}/></span>
          <div><span>{t('dash.strongCover')}</span><strong>{farms.filter(item => item.status === 'Healthy').length}<small><i className="dot green"/>{t('dash.strongSignal')}</small></strong></div>
        </button>
        <button
          type="button"
          className="summary-card"
          onClick={() => setParcelFilter(f => (f === 'review' ? 'all' : 'review'))}
          aria-pressed={parcelFilter === 'review'}
          style={{
            textAlign: 'left',
            cursor: 'pointer',
            outline: parcelFilter === 'review' ? '2px solid #d97706' : 'none',
            outlineOffset: '-2px',
          }}
        >
          <span className="metric-icon attention"><Droplets size={21}/></span>
          <div><span>{t('dash.toReview')}</span><strong>{farms.filter(farmNeedsAttention).length}<small><i className="dot amber"/>{t('dash.reviewFlagged')}</small></strong></div>
          <ArrowUpRight size={17}/>
        </button>
      </div>
      <div className={`farm-workspace ${mapFocus ? 'map-focus' : ''}`} id="my-farms"><section className="farm-list"><div className="section-top"><h2>{t('farms.title')} <span>{farms.length}</span></h2><button aria-label={t('farm.add')} onClick={() => setModal('add')}><Plus size={18}/></button></div><label className="search"><Search size={16}/><input placeholder={t('farms.search')} value={query} onChange={event => setQuery(event.target.value)}/><span>⌘ K</span></label><div className="farm-items">{farms.filter(item => {
        if (!(`${item.name} ${item.location}`.toLowerCase().includes(query.toLowerCase()))) return false
        if (parcelFilter === 'healthy') return item.status === 'Healthy'
        if (parcelFilter === 'review') return farmNeedsAttention(item)
        return true
      }).map((item) => <button key={item.id} className={`farm-item ${item.id === selected ? 'selected' : ''}`} onClick={() => startTransition(() => setSelected(item.id))}><div className="farm-thumb aoi" title={t('farm.thumbTitle')}><AoiShape farm={item}/></div><div><h3>{item.name}</h3><p>{item.location}</p><span className="farm-meta">{item.polygon && item.polygon.length >= 3 ? `${mappedBoundaryAreaHa(item).toFixed(2)} ha · ${(mappedBoundaryAreaHa(item) * 2.47105381).toFixed(2)} ac` : t('farm.pinOnly')}<b>·</b>{item.crop}</span><div className="farm-badges-row"><span className={`status ${item.status === 'Healthy' ? 'good' : item.analysis ? 'warning' : 'neutral'}`}><i/>{item.status}</span><span role="button" tabIndex={0} className="farm-maps-btn" title={`View this field location in Google Maps: ${item.name} (${item.lat.toFixed(4)}°, ${item.lon.toFixed(4)}°)`} onClick={event => { event.stopPropagation(); window.open(`https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lon}`, '_blank', 'noopener,noreferrer') }} onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); window.open(`https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lon}`, '_blank', 'noopener,noreferrer') } }}><Navigation size={11} className="maps-symbol-icon"/><span>{t('farm.viewLocation')}</span></span></div></div><span role="button" tabIndex={0} aria-label={`Remove ${item.name}`} className="farm-remove" onClick={event => { event.stopPropagation(); removeFarm(item) }} onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); removeFarm(item) } }}><Trash2 size={15}/></span></button>)}{farms.length === 0 && (
        <div className="empty-farms-state" style={{ padding: '24px 14px', textAlign: 'center', background: 'rgba(255,255,255,0.02)', borderRadius: 10, border: '1px dashed rgba(255,255,255,0.12)', margin: '8px 0' }}>
          <MapPinned size={26} style={{ color: '#10b981', margin: '0 auto 8px', display: 'block' }} />
          <strong style={{ display: 'block', color: '#f8fafc', fontSize: '13px', marginBottom: 4 }}>{t('empty.noFieldsSaved')}</strong>
          <p style={{ fontSize: '11.5px', lineHeight: 1.4, margin: '0 0 10px', color: '#94a3b8' }}>
            {t('empty.drawBoundary')}
          </p>
          <button className="primary compact" onClick={() => setModal('add')} style={{ margin: '0 auto', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12px' }}>
            <Plus size={14} /> {t('empty.addFirstField')}
          </button>
        </div>
      )}</div><button className="add-another" onClick={() => setModal('add')}><Plus size={17}/>{t('action.addAnother')}</button><div ref={setLayersPanelTarget} className="ix-panel-dock" aria-label="Layers and symbology controls"/><div className="list-note"><ShieldCheck size={16}/><span>{t('shell.privacy')}</span></div></section>
       <section className="map-card" data-tour-id="pro-map"><div className="map-header"><div><h2>{farm?.polygon && farm.polygon.length >= 3 ? farm.name : t('map.canvasTitle')}<ChevronDown size={16}/></h2><span><MapPinned size={13}/>{farm?.polygon && farm.polygon.length >= 3 ? farm.location : t('map.clickHint')}<b>·</b>{farm?.polygon && farm.polygon.length >= 3 ? `${mappedBoundaryAreaHa(farm).toFixed(2)} ha · ${(mappedBoundaryAreaHa(farm) * 2.47105381).toFixed(2)} acres` : t('map.reflectanceStream')}</span></div>{farm?.polygon && farm.polygon.length >= 3 && <button className="outline compact farm-header-maps-btn" title={`View this field location in Google Maps: ${farm?.name || 'Field'} (${(farm?.lat ?? 24.6404).toFixed(4)}°, ${(farm?.lon ?? 78.0524).toFixed(4)}°)`} onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${farm?.lat ?? 24.6404},${farm?.lon ?? 78.0524}`, '_blank', 'noopener,noreferrer')}><Navigation size={13} color="#2563eb"/><span>{t('farm.viewLocation')}</span></button>}<button className="outline compact" title={mapFocus ? 'Exit focused map view (Esc)' : 'Expand the map and controls'} aria-label={mapFocus ? 'Exit map focus' : 'Focus map'} onClick={() => setMapFocus(value => !value)}>{mapFocus ? <Minimize2 size={13}/> : <Maximize2 size={13}/>}<span>{mapFocus ? t('map.exitFocus') : t('map.focus')}</span></button>{farms.length > 0 && <button className="outline compact" onClick={() => removeFarm(farm)}><Trash2 size={14}/>{t('farm.remove')}</button>}<button className="outline compact" disabled={loading} onClick={() => refresh()}><RefreshCw size={14} className={loading ? 'spin' : ''}/>{loading ? t('action.updating') : t('action.refresh')}</button></div><div className="map-wrap"><SectionBoundary name="Farm map"><Suspense fallback={<div className="reveal-loading map-loading" role="status">{t('load.map')}</div>}><IndicatorMap farm={farm || DEFAULT_FARM} loading={loading} panelTarget={layersPanelTarget} sceneOpts={opts}/></Suspense></SectionBoundary></div><SceneBar opts={opts} onApply={o => { setOpts(o); refresh(farm, o) }} busy={loading} scene={farm?.analysis?.scene}/><div className="map-footer"><span><ShieldCheck size={14}/>{farm?.analysis ? t('map.ready') : t('map.pending')}<b>·</b>{farm?.polygon && farm.polygon.length >= 3 ? 'Preview from Microsoft Planetary Computer · Copernicus DEM GLO-30 terrain · clipped to your outline' : 'Sentinel-2 preview around canvas view · parcel area not measured'}</span><button onClick={() => setModal('sources')}>{t('shell.aboutData')}<ArrowUpRight size={13}/></button></div></section></div>

      {sectionOrder.map((secId, idx) => {
        let content = null
        switch (secId) {
          case 'crop-journal':
          case 'journal':
            content = (
              <Reveal defer>
                <SectionBoundary name="Crop journal">
                  <Suspense fallback={<div className="reveal-loading" role="status">{t('load.satelliteHistory')}</div>}>
                    <CropJournal farms={farms as any} selected={farm.id} onSelect={setSelected} onRefresh={() => refresh()} loading={loading}/>
                  </Suspense>
                </SectionBoundary>
              </Reveal>
            )
            break
          case 'health-score':
          case 'health':
            content = <FieldHealthScore farm={farm}/>
            break
          case 'field-intelligence':
          case 'intelligence':
            content = (
              <>
                <div className="intelligence-heading">
                  <h2>{t('fieldIntel.title')}<span>{farm?.analysis ? t('fieldIntel.liveMetrics', 'Live Sentinel-2 metrics') : t('fieldIntel.awaiting', 'Awaiting satellite analysis')}</span></h2>
                  <button id="create-report-button" data-tour-id="pro-report-btn" onClick={() => setModal('reports')}><ArrowDownToLine size={15}/>{t('action.createReport')}</button>
                </div>
                <div className="intelligence-grid" data-tour-id="pro-intelligence">
                  {(() => {
                    const hasPolygon = Boolean(farm?.polygon && farm.polygon.length >= 3)
                    const ndviVal = farm?.analysis?.ndvi?.mean
                    const moistVal = hasPolygon ? farm.moisture : undefined
                    const rainVal = hasPolygon ? farm.rain : undefined
                    const slopeVal = hasPolygon ? farm.analysis?.slopePct : undefined

                    const cardsData = [
                      {
                        id: 'veg' as const,
                        title: t('intel.vegTitle', 'Vegetation health'),
                        icon: Leaf,
                        value: ndviVal !== undefined ? ndviVal.toFixed(2) : '—',
                        unit: 'NDVI',
                        label: hasPolygon && farm.analysis && ndviVal !== undefined ? classify(ndviVal).label : (hasPolygon ? t('intel.inProgress', 'Satellite analysis in progress') : t('intel.awaitingPoly', 'Awaiting field delineation')),
                        color: hasPolygon && ndviVal !== undefined ? (ndviVal >= 0.5 ? 'green' : ndviVal >= 0.3 ? 'amber' : 'red') : 'neutral',
                        bars: Boolean(hasPolygon && farm.analysis?.ndvi),
                        stat: farm.analysis?.ndvi,
                        lo: -0.2,
                        hi: 1,
                        benchmarks: t('intel.vegBench', 'Guide: Vigorous ≥ 0.50 · Moderate 0.30–0.50 · Stressed < 0.30'),
                        reasoning: hasPolygon && farm.analysis
                          ? `${(farm.analysis.stressPct ?? 0).toFixed(0)}% of pixels show NDVI < 0.30.`
                          : t('intel.vegEmptyReason', 'Delineate a field polygon to compute Sentinel-2 10 m reflectance.')
                      },
                      {
                        id: 'moisture' as const,
                        title: t('intel.moistTitle', 'Surface soil moisture model'),
                        icon: Droplets,
                        value: moistVal !== undefined ? moistVal : '—',
                        unit: '%',
                        label: moistVal !== undefined ? (moistVal >= 25 && moistVal <= 38 ? t('intel.moistOpt', 'Optimal Available Moisture') : moistVal < 25 ? t('intel.moistLow', 'Moisture Deficit (Dry)') : t('intel.moistHigh', 'Excess Moisture')) : t('intel.awaitingLoc', 'Awaiting field location'),
                        color: moistVal !== undefined ? (moistVal >= 25 && moistVal <= 38 ? 'blue' : moistVal < 25 ? 'amber' : 'red') : 'neutral',
                        bars: Boolean(hasPolygon && farm.analysis?.ndmi),
                        stat: farm.analysis?.ndmi,
                        lo: -0.3,
                        hi: 0.5,
                        benchmarks: t('intel.moistBench', 'Limits: Wilting ≈ 14% · Optimal 25%–38% · Saturation > 44%'),
                        reasoning: moistVal !== undefined
                          ? `${moistVal}% estimated root-zone capillary water.`
                          : t('intel.moistEmptyReason', 'NDMI (B8-B11) and SoilGrids require a defined field location.')
                      },
                      {
                        id: 'rain' as const,
                        title: t('intel.rainTitle', 'Rainfall outlook (Next 7 days)'),
                        icon: CloudSun,
                        value: rainVal !== undefined ? rainVal.toFixed(1) : '—',
                        unit: 'mm',
                        label: rainVal !== undefined ? (rainVal < 5 ? t('intel.rainDeficit', 'Low rainfall outlook') : t('intel.rainOk', 'Sufficient Precipitation')) : t('intel.rainPending', 'Open-Meteo forecast pending'),
                        color: rainVal !== undefined ? (rainVal < 5 ? 'amber' : 'blue') : 'neutral',
                        bars: false,
                        benchmarks: rainVal !== undefined ? `${rainVal.toFixed(1)} mm (7-day forecast)` : 'Open-Meteo API',
                        reasoning: rainVal !== undefined
                          ? `${rainVal.toFixed(1)} mm total precipitation forecast over 7 days.`
                          : t('intel.rainEmptyReason', 'Coordinates needed to query Open-Meteo precipitation.')
                      },
                      {
                        id: 'terrain' as const,
                        title: t('intel.terrainTitle', 'Terrain & elevation'),
                        icon: Mountain,
                        value: farm?.elevation !== undefined ? farm.elevation.toFixed(1) : '—',
                        unit: 'm',
                        label: slopeVal !== undefined ? `${slopeVal.toFixed(1)}% Surface Slope (GLO-30)` : 'Copernicus GLO-30 DEM',
                        color: 'brown',
                        bars: false,
                        benchmarks: t('intel.terrainBench', 'Grade: Gentle (0%–3%) · Moderate (3%–8%) · Steep (> 8%)'),
                        reasoning: slopeVal !== undefined
                          ? `${slopeVal.toFixed(1)}% gradient from Copernicus GLO-30 DEM.`
                          : t('intel.terrainEmptyReason', 'Elevation and slope compute from Copernicus GLO-30 DEM.')
                      }
                    ]

                    return cardsData.map(({ id, title, icon: Icon, value, unit, label, color, bars, stat, lo, hi, benchmarks, reasoning }) => (
                      <div
                        className={`intelligence-card ${color}`}
                        key={id}
                        onClick={() => setActiveInsightCard({
                          title,
                          acronym: id === 'veg' ? 'NDVI' : id === 'moisture' ? 'NDMI' : id === 'rain' ? 'RAIN' : 'DEM',
                          value: String(value ?? '—'),
                          status: color === 'green' ? 'good' : color === 'red' ? 'bad' : color === 'amber' ? 'warn' : 'neutral',
                          category: id === 'veg' ? 'Spectral Index' : id === 'moisture' ? 'Soil Water' : id === 'rain' ? 'Weather & Atmosphere' : 'Terrain',
                          formula: id === 'veg' ? 'NDVI = (NIR - Red) / (NIR + Red)' : id === 'moisture' ? 'NDMI = (NIR - SWIR) / (NIR + SWIR)' : undefined,
                          thresholds: benchmarks,
                          meaning: reasoning,
                          highImpact: id === 'veg' ? 'Dense canopy' : id === 'moisture' ? 'High moisture / runoff risk' : id === 'rain' ? 'Heavy rain' : 'Steep slope',
                          lowImpact: id === 'veg' ? 'Sparse canopy' : id === 'moisture' ? 'Low moisture / dry soil' : id === 'rain' ? 'Dry spell' : 'Level terrain',
                          actionRecommendation: reasoning
                        })}
                        style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', cursor: 'pointer', transition: 'transform 0.15s ease, box-shadow 0.15s ease' }}
                        title={t('insight.openTitle')}
                      >
                        <div>
                          <div className="intelligence-title">
                            <span>{title}</span>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <button className={`card-refresh-btn ${spinningCard === id ? 'spinning' : ''}`} title={`Refresh ${title}`} aria-label={`Refresh ${title}`} onClick={e => { e.stopPropagation(); refreshCard(id, title); }}><RefreshCw size={12}/></button>
                              <Icon size={18}/>
                            </div>
                          </div>
                          <div className="intelligence-value" style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '8px', marginBottom: '4px' }}>
                            <span style={{ fontSize: '26px', fontWeight: 700, lineHeight: 1 }}>{value ?? '—'}</span>
                            <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748b' }}>{unit}</span>
                            {id === 'veg' && farm.analysis && <span className="trend" style={{ marginLeft: 'auto' }}>{(farm.analysis.stressPct ?? 0).toFixed(0)}% <small>{t('intel.stressedWord', 'stressed')}</small></span>}
                          </div>
                          <div className="mini-chart" style={{ height: 'auto', minHeight: '26px', margin: '4px 0 8px', display: 'flex', alignItems: 'center' }}>
                            {bars ? (
                              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', width: '100%', height: '24px' }}>
                                {(stat && lo !== undefined && hi !== undefined ? barsFromStat(stat, lo, hi) : Array<number>(24).fill(0)).map((height, index) => <span key={index} className={`bar-height-${height}`}/>)}
                              </div>
                            ) : id === 'rain' ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', background: '#eff6ff', borderRadius: 6, border: '1px solid #bfdbfe' }}>
                                <CloudSun size={14} color="#2563eb" />
                                <span style={{ fontSize: '11px', fontWeight: 600, color: '#1d4ed8' }}>{rainVal !== undefined ? `${rainVal.toFixed(1)} mm` : t('intel.pendingShort', 'Pending')}</span>
                              </div>
                            ) : (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', background: '#fefce8', borderRadius: 6, border: '1px solid #fef08a' }}>
                                <Mountain size={14} color="#b45309" />
                                <span style={{ fontSize: '11px', fontWeight: 600, color: '#854d0e' }}>{slopeVal !== undefined ? `${slopeVal.toFixed(1)}% slope` : 'GLO-30 DEM'}</span>
                              </div>
                            )}
                          </div>
                          <div className="metric-description">
                            <b>{label}</b>
                            <div style={{ fontSize: '11px', color: '#166534', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '4px', padding: '3px 6px', margin: '4px 0' }}>
                              {benchmarks}
                            </div>
                          </div>
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#475569', borderTop: '1px solid #e2e8f0', paddingTop: '6px', marginTop: '6px', lineHeight: 1.4 }}>
                          <b>{t('insight.scientific')}</b> {reasoning}
                        </div>
                      </div>
                    ))
                  })()}
                </div>
              </>
            )
            break
          case 'research-lab':
          case 'intelligence-lab':
          case 'lab':
            content = (
              <section
                data-tour-id="pro-research-lab"
                style={{
                  border: '1px solid #cbd5e1',
                  borderRadius: 16,
                  background: '#ffffff',
                  padding: 16,
                  boxShadow: '0 4px 18px rgba(15,23,42,0.05)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ padding: 9, borderRadius: 10, background: '#ecfdf5', color: '#059669', display: 'inline-flex' }}>
                      <FlaskConical size={20} />
                    </span>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0f172a' }}>
                        {t('lab.drawerTitle', 'Research Lab · GeoAI, Spectral Indices & Time-Series')}
                      </h2>
                      <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#475569' }}>
                        {t('lab.drawerSubtitle', 'Progressive disclosure for GEE Publication Studio, Sentinel-2 multi-temporal curves, and spectral band formulas')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="outline"
                    onClick={() => setResearchLabOpen(v => !v)}
                    aria-expanded={researchLabOpen}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 14px',
                      borderRadius: 10,
                      border: '1px solid #059669',
                      background: researchLabOpen ? '#059669' : '#ffffff',
                      color: researchLabOpen ? '#ffffff' : '#059669',
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{researchLabOpen ? t('lab.collapseBtn', 'Hide Research Lab') : t('lab.expandBtn', 'Open Research Lab')}</span>
                    <ChevronDown size={15} style={{ transform: researchLabOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                  </button>
                </div>

                {researchLabOpen && (
                  <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 18 }}>
                    <div data-tour-id="pro-analysis-lab">
                      <Reveal defer>
                        <SectionBoundary name="Analysis lab">
                          <Suspense fallback={<div className="reveal-loading" role="status">{t('load.analysisLab')}</div>}>
                            <Intelligence farm={farm}/>
                          </Suspense>
                        </SectionBoundary>
                      </Reveal>
                    </div>
                    <NumbersGuide/>
                    <Reveal defer>
                      <SectionBoundary name="Satellite history">
                        <Suspense fallback={<div className="reveal-loading" role="status">{t('load.satHistory')}</div>}>
                          <WeeklyRecords farms={farms} farm={farm} onSelect={setSelected}/>
                        </Suspense>
                      </SectionBoundary>
                    </Reveal>
                  </div>
                )}
              </section>
            )
            break
          case 'measurement-tools':
          case 'geo':
            content = (
              <Reveal defer>
                <SectionBoundary name="Measurement tools">
                  <Suspense fallback={<div className="reveal-loading" role="status">{t('load.measureTools')}</div>}>
                    <GeoTools farm={farm} farms={farms}/>
                  </Suspense>
                </SectionBoundary>
              </Reveal>
            )
            break
          default:
            return null
        }

        return (
          <div key={secId} id={`section-${secId}`} data-section={secId} className="dashboard-section-wrapper">
            {content}
          </div>
        )
      })}
      </>}
      <Contact/>
      <MitraGuide name={who?.name || 'Guest'} guest={who?.name === 'Guest' || !who}/>
      <Credits/>
      <footer className="page-footer"><span><BrandLogo/>{t('shell.tagline')}</span><span>{t('shell.credit')}<span className="footer-dot">●</span>seva.gis</span></footer>
      </main>
    </div>
    {sharedOverlays}
    <MobileBottomNav
      currentNav={nav}
      onNavChange={(target) => go(target)}
      onQuickAdd={() => { setGpsAddCenter(null); setModal('add') }}
      isMapFocused={mapFocus}
      onToggleMapFocus={() => setMapFocus(v => !v)}
      unreadAlertsCount={farms.filter(farmNeedsAttention).length}
    />
  </div>
}
