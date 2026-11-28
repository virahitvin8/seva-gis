import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Crosshair,
  Download,
  Flag,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  Save,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  CoordinateAverager,
  bearingDeg,
  compassCardinal16,
  computeOrthometricAltitudeM,
  computeTrackStats,
  estimateMagneticDeclinationDeg,
  exportWaypointsAndTrackGpx,
  exportWaypointsAndTrackKml,
  exportWaypointsCsv,
  geodesicDistanceM,
  parseGpxOrKml,
  projectWaypoint,
  toDdm,
  toMgrs,
  toUtm,
  type FieldWaypoint,
  type TrackPoint,
} from '../lib/geodesyField'
import { encodeDigipin, toDms } from '../lib/digipin'
import { areaHa, parseBoundary, perimeterM, validateAoiGeometry } from '../lib/geo'
import { useI18n } from '../lib/i18n'
import {
  HANDY_GPS_FLAG_TAXONOMY,
  buildLocateNavigationCue,
  resolveWaypointFlagAsset,
} from '../lib/humanizeMetrics'

export interface InlineHandyGpsBarProps {
  farm: {
    id: string
    name: string
    lat: number
    lon: number
    crop?: string
    area?: number
    polygon?: [number, number][]
  }
  onSaveWalkedBoundary?: (ring: [number, number][], name: string, measuredHa: number) => void
  onWaypointsChange?: (waypoints: FieldWaypoint[]) => void
  defaultExpanded?: boolean
  onImportFieldBoundary?: (
    ring: [number, number][],
    name: string,
    measuredHa: number,
    importedWaypoints?: FieldWaypoint[]
  ) => void
  weakSpotCoord?: { lat: number; lon: number; label?: string } | null
  onLocateTargetChange?: (target: { lat: number; lon: number; label: string } | null) => void
}

export function loadFarmWaypoints(farmId: string): FieldWaypoint[] {
  if (!farmId || typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(`seva-gps-waypoints-${farmId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveFarmWaypoints(farmId: string, wps: FieldWaypoint[]) {
  if (!farmId || typeof window === 'undefined') return
  try {
    localStorage.setItem(`seva-gps-waypoints-${farmId}`, JSON.stringify(wps))
    window.dispatchEvent(
      new CustomEvent('seva-waypoints-updated', { detail: { farmId, waypoints: wps } })
    )
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

interface GeoWatchPosition {
  coords: {
    latitude: number
    longitude: number
    accuracy?: number | null
    altitude?: number | null
    heading?: number | null
    speed?: number | null
  }
}

async function resolveNativeCapacitorGeolocation(): Promise<{
  requestPermissions?: () => Promise<unknown>
  watchPosition: (
    opts: { enableHighAccuracy: boolean; maximumAge: number; timeout: number },
    cb: (pos: GeoWatchPosition | null, err?: { message?: string } | null) => void
  ) => Promise<string>
  clearWatch: (opts: { id: string }) => Promise<void>
} | null> {
  if (typeof window === 'undefined') return null
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> } }).Capacitor
  const pluginGeo = cap?.Plugins?.Geolocation as ReturnType<typeof resolveNativeCapacitorGeolocation> extends Promise<infer T> ? T : never
  if (pluginGeo && typeof pluginGeo.watchPosition === 'function') {
    return pluginGeo
  }
  if (cap?.isNativePlatform?.()) {
    try {
      const modId = '@capacitor/geolocation'
      const mod = await import(/* @vite-ignore */ modId)
      if (mod?.Geolocation && typeof mod.Geolocation.watchPosition === 'function') {
        return mod.Geolocation
      }
    } catch {
      return null
    }
  }
  return null
}

function extractGeoJsonWaypoints(text: string, farmId: string): FieldWaypoint[] {
  try {
    const parsed = JSON.parse(text)
    const feats =
      parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)
        ? parsed.features
        : parsed?.type === 'Feature'
          ? [parsed]
          : []
    const pts: FieldWaypoint[] = []
    feats.forEach((f: { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }, i: number) => {
      if (f?.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates)) {
        const [lon, lat, alt] = f.geometry.coordinates as number[]
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const props = f.properties || {}
          const label = String(props.name || props.label || `Pin ${i + 1}`)
          const symbol = typeof props.symbol === 'string' ? props.symbol : 'castshadow-blue.png'
          pts.push({
            id: `imp-gj-${Date.now()}-${i}`,
            label,
            lat: Number(lat.toFixed(6)),
            lon: Number(lon.toFixed(6)),
            altM: Number.isFinite(alt) ? alt : null,
            type: String(props.type || 'imported'),
            symbol,
            farmId,
            createdAt: new Date().toISOString(),
          })
        }
      }
    })
    return pts
  } catch {
    return []
  }
}

export default function InlineHandyGpsBar({
  farm,
  onSaveWalkedBoundary,
  onWaypointsChange,
  defaultExpanded = false,
  onImportFieldBoundary,
  weakSpotCoord = null,
  onLocateTargetChange,
}: InlineHandyGpsBarProps) {
  const { t, lang } = useI18n()
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [watching, setWatching] = useState(false)
  const [gpsSource, setGpsSource] = useState<'capacitor' | 'browser' | null>(null)
  const [gpsError, setGpsError] = useState('')
  const [liveFix, setLiveFix] = useState<{
    lat: number
    lon: number
    accuracyM: number
    altitudeM: number | null
    headingDeg: number | null
    speedMs: number | null
    timestamp: number
  } | null>(null)

  const [waypoints, setWaypoints] = useState<FieldWaypoint[]>(() => loadFarmWaypoints(farm.id))
  const [pinName, setPinName] = useState('')
  const [pinFlagId, setPinFlagId] = useState('flag_green')

  // Walking boundary track points
  const [walking, setWalking] = useState(false)
  const [trackPoints, setTrackPoints] = useState<TrackPoint[]>([])

  // Map interactive modes: Tap-to-draw polygon, Draw measurement line, Drop pin on tap
  const [gpsMode, setGpsMode] = useState<'none' | 'tap-poly' | 'draw-line' | 'drop-pin'>('none')
  const [tapVertices, setTapVertices] = useState<[number, number][]>([]) // [lon, lat]
  const [measureLine, setMeasureLine] = useState<[number, number][]>([]) // [lon, lat]
  const [importStatus, setImportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // 1-to-1 Locate / Walk To target
  const [locateTarget, setLocateTarget] = useState<{ lat: number; lon: number; label: string } | null>(null)

  // Averaging & Target Projection
  const averagerRef = useRef(new CoordinateAverager(60))
  const [averaging, setAveraging] = useState(false)
  const [avgInfo, setAvgInfo] = useState<{ count: number; lat: number; lon: number; cep95M: number } | null>(null)
  const [projDistM, setProjDistM] = useState('50')
  const [projBearingDeg, setProjBearingDeg] = useState('90')
  const [copiedFmt, setCopiedFmt] = useState<string | null>(null)

  const watchCleanupRef = useRef<(() => void) | null>(null)
  const activeFlagSpec = useMemo(() => resolveWaypointFlagAsset(pinFlagId), [pinFlagId])

  // Reload farm-specific state cleanly when selected farm changes
  useEffect(() => {
    const loaded = loadFarmWaypoints(farm.id)
    setWaypoints(loaded)
    onWaypointsChange?.(loaded)
    setTrackPoints([])
    setTapVertices([])
    setMeasureLine([])
    setGpsMode('none')
    setLocateTarget(null)
    setImportStatus(null)
    window.dispatchEvent(new CustomEvent('seva-waypoints-updated', { detail: { farmId: farm.id, waypoints: loaded } }))
  }, [farm.id])

  // Sync interactive overlays cleanly to IndicatorMap
  useEffect(() => {
    if (typeof window === 'undefined') return
    window.dispatchEvent(
      new CustomEvent('seva-gps-overlay-sync', {
        detail: {
          farmId: farm.id,
          mode: gpsMode,
          tapVertices,
          measureLine,
          trackPoints,
          liveFix: liveFix
            ? {
                lat: liveFix.lat,
                lon: liveFix.lon,
                accuracyM: liveFix.accuracyM,
                headingDeg: liveFix.headingDeg,
              }
            : null,
          locateTarget,
        },
      })
    )
  }, [farm.id, gpsMode, tapVertices, measureLine, trackPoints, liveFix, locateTarget])

  // Listen to external Locate triggers (e.g. Field Planning hotspots or Simplified Report pins)
  useEffect(() => {
    const onExternalLocate = (e: Event) => {
      const detail = (e as CustomEvent<{ farmId?: string; lat?: number; lon?: number; label?: string }>).detail
      if (!detail || (detail.farmId && detail.farmId !== farm.id)) return
      if (typeof detail.lat === 'number' && typeof detail.lon === 'number') {
        const next = { lat: detail.lat, lon: detail.lon, label: detail.label || t('lite.gps.locateTarget', 'Marked Target') }
        setLocateTarget(next)
        onLocateTargetChange?.(next)
        setExpanded(true)
        setWatching(true)
      }
    }
    window.addEventListener('seva-locate-target', onExternalLocate)
    return () => window.removeEventListener('seva-locate-target', onExternalLocate)
  }, [farm.id, onLocateTargetChange, t])

  const triggerGpsRetry = () => {
    setGpsError('')
    setWatching(false)
    setTimeout(() => setWatching(true), 60)
  }

  useEffect(() => {
    const onCmd = (e: Event) => {
      const d = (e as CustomEvent<{ farmId?: string; action?: string }>).detail
      if (!d || (d.farmId && d.farmId !== farm.id)) return
      if (d.action === 'walk') {
        setWalking(true)
        setWatching(true)
        setExpanded(true)
      } else if (d.action === 'tap-poly') {
        setGpsMode('tap-poly')
      } else if (d.action === 'draw-line') {
        setGpsMode('draw-line')
      } else if (d.action === 'drop-pin') {
        setGpsMode('drop-pin')
      } else if (d.action === 'upload') {
        fileInputRef.current?.click()
      }
    }
    window.addEventListener('seva-gps-command', onCmd)
    return () => window.removeEventListener('seva-gps-command', onCmd)
  }, [farm.id])

  const onMapTapLatestRef = useRef<(lat: number, lon: number) => void>(() => {})

  // Listen to map click coordinates when Tap-to-Draw / Draw-Line / Drop-Pin is active
  useEffect(() => {
    const onMapTap = (e: Event) => {
      const detail = (e as CustomEvent<{ farmId?: string; lat?: number; lon?: number }>).detail
      if (!detail || typeof detail.lat !== 'number' || typeof detail.lon !== 'number') return
      onMapTapLatestRef.current(detail.lat, detail.lon)
    }
    window.addEventListener('seva-map-tap-point', onMapTap)
    return () => window.removeEventListener('seva-map-tap-point', onMapTap)
  }, [])

  // Watch live GNSS via @capacitor/geolocation when native, else navigator.geolocation
  useEffect(() => {
    if (!watching && !walking && !averaging && !locateTarget) {
      watchCleanupRef.current?.()
      watchCleanupRef.current = null
      setGpsSource(null)
      return
    }

    let cancelled = false

    const handleIncomingFix = (pos: GeoWatchPosition | null, err?: { message?: string } | null) => {
      if (cancelled) return
      if (err) {
        setGpsError(err.message || t('lite.gps.waitingSignal', 'Waiting for clear sky GPS signal.'))
        return
      }
      if (!pos) return
      const fix = {
        lat: Number(pos.coords.latitude.toFixed(6)),
        lon: Number(pos.coords.longitude.toFixed(6)),
        accuracyM: Math.round((pos.coords.accuracy || 10) * 10) / 10,
        altitudeM: pos.coords.altitude != null ? Math.round(pos.coords.altitude * 10) / 10 : null,
        headingDeg:
          pos.coords.heading != null && Number.isFinite(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : null,
        speedMs:
          pos.coords.speed != null && Number.isFinite(pos.coords.speed)
            ? pos.coords.speed
            : null,
        timestamp: Date.now(),
      }
      setGpsError('')
      setLiveFix(fix)

      if (averaging) {
        const res = averagerRef.current.addSample({
          lat: fix.lat,
          lon: fix.lon,
          accuracyM: fix.accuracyM,
          altitudeM: fix.altitudeM,
          timestamp: fix.timestamp,
        })
        if (res) {
          setAvgInfo({
            count: averagerRef.current.getCount(),
            lat: res.lat,
            lon: res.lon,
            cep95M: res.estimatedCep95M,
          })
        }
      }

      if (walking) {
        setTrackPoints((prev) => {
          const last = prev[prev.length - 1]
          if (last && geodesicDistanceM(last.lat, last.lon, fix.lat, fix.lon) < 2.5) {
            return prev
          }
          return [
            ...prev,
            {
              lat: fix.lat,
              lon: fix.lon,
              altM: fix.altitudeM,
              accuracyM: fix.accuracyM,
              timestamp: fix.timestamp,
            },
          ]
        })
      }
    }

    ;(async () => {
      const capGeo = await resolveNativeCapacitorGeolocation()
      if (cancelled) return
      if (capGeo) {
        try {
          await capGeo.requestPermissions?.().catch(() => null)
          const watchId = await capGeo.watchPosition(
            { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 },
            (pos, err) => handleIncomingFix(pos, err)
          )
          if (cancelled) {
            await capGeo.clearWatch({ id: watchId }).catch(() => null)
            return
          }
          setGpsSource('capacitor')
          watchCleanupRef.current = () => {
            void capGeo.clearWatch({ id: watchId }).catch(() => null)
          }
          return
        } catch {
          // Fall back cleanly to Web Geolocation API
        }
      }

      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setGpsError(t('lite.gps.unavailable', 'Device GPS unavailable in this browser.'))
        return
      }
      setGpsError('')
      setGpsSource('browser')
      const webId = navigator.geolocation.watchPosition(
        (pos) => handleIncomingFix(pos, null),
        (err) => handleIncomingFix(null, err),
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 }
      )
      watchCleanupRef.current = () => {
        navigator.geolocation.clearWatch(webId)
      }
    })()

    return () => {
      cancelled = true
      watchCleanupRef.current?.()
      watchCleanupRef.current = null
    }
  }, [watching, walking, averaging, locateTarget])

  const activeLat = liveFix?.lat ?? farm.lat
  const activeLon = liveFix?.lon ?? farm.lon
  const digipin = useMemo(() => {
    try {
      return encodeDigipin(activeLat, activeLon)
    } catch {
      return '—'
    }
  }, [activeLat, activeLon])
  const utm = useMemo(() => toUtm(activeLat, activeLon), [activeLat, activeLon])
  const mgrs = useMemo(() => toMgrs(activeLat, activeLon, 5), [activeLat, activeLon])
  const declination = useMemo(() => estimateMagneticDeclinationDeg(activeLat, activeLon), [activeLat, activeLon])

  // Fixed signature: computeOrthometricAltitudeM(ellipsoidAltM, lat, lon)
  const orthoAltM = useMemo(
    () =>
      liveFix?.altitudeM != null
        ? computeOrthometricAltitudeM(liveFix.altitudeM, liveFix.lat, liveFix.lon)
        : null,
    [liveFix]
  )

  const trackStats = useMemo(() => computeTrackStats(trackPoints), [trackPoints])
  const walkedAreaHa = useMemo(() => {
    if (trackPoints.length < 3) return 0
    return areaHa(trackPoints.map((p) => [p.lon, p.lat] as [number, number]))
  }, [trackPoints])

  const tapPolygonStats = useMemo(() => {
    if (tapVertices.length < 2) return { ha: 0, perimM: 0 }
    const closed: [number, number][] = tapVertices.length >= 3 ? [...tapVertices, tapVertices[0]] : tapVertices
    return {
      ha: tapVertices.length >= 3 ? areaHa(closed) : 0,
      perimM: perimeterM(closed),
    }
  }, [tapVertices])

  const measureLineLengthM = useMemo(() => {
    if (measureLine.length < 2) return 0
    let total = 0
    for (let i = 1; i < measureLine.length; i++) {
      total += geodesicDistanceM(
        measureLine[i - 1][1],
        measureLine[i - 1][0],
        measureLine[i][1],
        measureLine[i][0]
      )
    }
    return total
  }, [measureLine])

  const navCue = useMemo(() => {
    if (!locateTarget) return null
    const safeLang: 'en' | 'te' | 'hi' = lang === 'hi' || lang === 'te' ? lang : 'en'
    return buildLocateNavigationCue(
      activeLat,
      activeLon,
      locateTarget.lat,
      locateTarget.lon,
      liveFix?.headingDeg ?? null,
      safeLang,
      locateTarget.label
    )
  }, [locateTarget, activeLat, activeLon, liveFix?.headingDeg, lang])

  const handleCopy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text)
    setCopiedFmt(label)
    setTimeout(() => setCopiedFmt(null), 1800)
  }

  const addWaypointAt = (lat: number, lon: number, customLabel?: string) => {
    const spec = resolveWaypointFlagAsset(pinFlagId)
    const nextNum = waypoints.length + 1
    const wp: FieldWaypoint = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: (customLabel || pinName).trim() || `${t(spec.labelKey, spec.fallbackLabel)} #${nextNum}`,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      altM: orthoAltM?.mslM ?? liveFix?.altitudeM ?? null,
      type: spec.defaultType,
      symbol: spec.pushpinFile,
      farmId: farm.id,
      crop: farm.crop,
      createdAt: new Date().toISOString(),
    }
    const updated = [...waypoints, wp]
    setWaypoints(updated)
    saveFarmWaypoints(farm.id, updated)
    onWaypointsChange?.(updated)
    setPinName('')
  }

  onMapTapLatestRef.current = (lat: number, lon: number) => {
    if (gpsMode === 'tap-poly') {
      setTapVertices((prev) => [...prev, [Number(lon.toFixed(6)), Number(lat.toFixed(6))]])
    } else if (gpsMode === 'draw-line') {
      setMeasureLine((prev) => [...prev, [Number(lon.toFixed(6)), Number(lat.toFixed(6))]])
    } else if (gpsMode === 'drop-pin') {
      addWaypointAt(lat, lon)
      setGpsMode('none')
    }
  }

  const removeWaypoint = (id: string) => {
    const updated = waypoints.filter((w) => w.id !== id)
    setWaypoints(updated)
    saveFarmWaypoints(farm.id, updated)
    onWaypointsChange?.(updated)
  }

  const startLocateTarget = (lat: number, lon: number, label: string) => {
    const next = { lat, lon, label }
    setLocateTarget(next)
    onLocateTargetChange?.(next)
    setWatching(true)
    window.dispatchEvent(
      new CustomEvent('seva-locate-target', {
        detail: { farmId: farm.id, lat, lon, label, panTo: true },
      })
    )
  }

  // Fixed signature: projectWaypoint(lat, lon, bearingDegrees, distanceM)
  const handleProjectPoint = () => {
    const dist = Math.max(1, Number(projDistM) || 0)
    const brg = Number(projBearingDeg) || 0
    const projected = projectWaypoint(activeLat, activeLon, brg, dist)
    addWaypointAt(projected.lat, projected.lon, pinName.trim() || `Proj ${dist}m @ ${brg}°`)
  }

  const handleAddManualWalkPoint = () => {
    setTrackPoints((prev) => [
      ...prev,
      {
        lat: activeLat,
        lon: activeLon,
        altM: orthoAltM?.mslM ?? liveFix?.altitudeM ?? null,
        accuracyM: liveFix?.accuracyM ?? 5,
        timestamp: Date.now(),
      },
    ])
  }

  const handleSaveWalkBoundary = () => {
    if (trackPoints.length < 3 || !onSaveWalkedBoundary) return
    const rawRing: [number, number][] = trackPoints.map((p) => [p.lon, p.lat])
    const validated = validateAoiGeometry(rawRing)
    if (!validated.valid) {
      setImportStatus({ kind: 'err', text: validated.error || t('lite.gps.invalidPoly', 'Walked boundary must be a non-overlapping closed field polygon.') })
      return
    }
    const ha = validated.areaHa || areaHa(validated.closedRing)
    onSaveWalkedBoundary(validated.closedRing, `${farm.name || 'GPS'} Walk`, ha)
    setWalking(false)
    setImportStatus({ kind: 'ok', text: `${t('lite.gps.savedPoly', 'Saved field boundary')} (${ha.toFixed(2)} ha)` })
  }

  const handleSaveTapPolygon = () => {
    if (tapVertices.length < 3 || !onSaveWalkedBoundary) return
    const validated = validateAoiGeometry(tapVertices)
    if (!validated.valid) {
      setImportStatus({ kind: 'err', text: validated.error || t('lite.gps.invalidPoly', 'Tap at least 3 non-overlapping corners.') })
      return
    }
    const ha = validated.areaHa || areaHa(validated.closedRing)
    onSaveWalkedBoundary(validated.closedRing, `${farm.name || 'Tapped'} AOI`, ha)
    setTapVertices([])
    setGpsMode('none')
    setImportStatus({ kind: 'ok', text: `${t('lite.gps.savedPoly', 'Saved field boundary')} (${ha.toFixed(2)} ha)` })
  }

  const handleUploadGeoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImportStatus(null)
    try {
      const lower = file.name.toLowerCase()
      const text = lower.endsWith('.zip') || lower.endsWith('.shp') ? '' : await file.text()
      let importedWps: FieldWaypoint[] = []
      if (text) {
        if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
          importedWps = extractGeoJsonWaypoints(text, farm.id)
        } else if (lower.endsWith('.gpx') || lower.endsWith('.kml')) {
          const parsed = parseGpxOrKml(text)
          importedWps = parsed.waypoints.map((w) => ({
            ...w,
            farmId: farm.id,
            symbol: w.symbol || 'castshadow-blue.png',
          }))
          if (parsed.track.length >= 2) {
            setTrackPoints(parsed.track)
          }
        }
      }

      let importedRing: [number, number][] | null = null
      let measuredHa = 0
      try {
        const ring = await parseBoundary(file)
        if (ring && ring.length >= 3) {
          const v = validateAoiGeometry(ring)
          if (v.valid) {
            importedRing = v.closedRing
            measuredHa = v.areaHa
          } else if (importedWps.length === 0) {
            setImportStatus({
              kind: 'err',
              text: v.error || t('lite.gps.invalidPoly', 'Uploaded polygon has invalid or self-intersecting edges.'),
            })
            return
          }
        }
      } catch {
        // Point-only GPX/KML/GeoJSON files may have waypoints without a polygon
      }

      if (importedWps.length > 0) {
        const merged = [...waypoints, ...importedWps]
        setWaypoints(merged)
        saveFarmWaypoints(farm.id, merged)
        onWaypointsChange?.(merged)
      }

      if (importedRing && measuredHa > 0) {
        const baseName = file.name.replace(/\.[^/.]+$/, '')
        if (onImportFieldBoundary) {
          onImportFieldBoundary(importedRing, baseName, measuredHa, importedWps)
        } else {
          onSaveWalkedBoundary?.(importedRing, baseName, measuredHa)
        }
        setImportStatus({
          kind: 'ok',
          text: `${file.name}: ${measuredHa.toFixed(2)} ha${importedWps.length ? ` · +${importedWps.length} pins` : ''}`,
        })
      } else if (importedWps.length > 0) {
        setImportStatus({
          kind: 'ok',
          text: `${file.name}: +${importedWps.length} ${t('lite.gps.pinsImported', 'waypoints loaded onto map')}`,
        })
      } else {
        setImportStatus({
          kind: 'err',
          text: t('lite.gps.uploadNoGeom', 'No valid polygon or waypoint coordinates found in that file.'),
        })
      }
    } catch (err) {
      setImportStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : t('lite.gps.uploadErr', 'Could not read boundary file.'),
      })
    }
  }

  return (
    <section
      className="inline-handy-gps"
      aria-label={t('lite.gps.ariaConsole', 'Field Handy GPS & Waypoint Console')}
      style={{
        margin: '10px 0 14px',
        borderRadius: 16,
        background: '#ffffff',
        border: '1.5px solid #cbd5e1',
        boxShadow: '0 4px 16px rgba(15, 23, 42, 0.06)',
        color: '#0f172a',
        overflow: 'hidden',
      }}
    >
      {/* Always-Visible Live HUD Ribbon & Core Handy GPS Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          padding: '10px 14px',
          background: 'linear-gradient(90deg, #f8fafc 0%, #f0fdf4 100%)',
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 800,
              background: liveFix ? '#dcfce7' : '#e0f2fe',
              color: liveFix ? '#166534' : '#0369a1',
              border: `1px solid ${liveFix ? '#86efac' : '#7dd3fc'}`,
            }}
          >
            <LocateFixed size={13} />
            {liveFix
              ? `${t('lite.gps.liveHud', 'Live GPS')} ±${liveFix.accuracyM}m${gpsSource === 'capacitor' ? ' · Native' : ''}`
              : t('lite.gps.readyHud', 'Field GPS Ready')}
          </span>

          <code style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', fontFamily: 'monospace' }}>
            {activeLat.toFixed(5)}°, {activeLon.toFixed(5)}°
            {' · '}
            {t('lite.gps.elevShort', 'Elev')}: {orthoAltM != null ? `${orthoAltM.mslM.toFixed(0)}m` : '—'}
          </code>

          <span style={{ fontSize: 11.5, color: '#475569', fontWeight: 600 }}>
            DIGIPIN: <strong style={{ color: '#0284c7' }}>{digipin}</strong> · UTM {utm.zoneNumber}{utm.hemisphere}
          </span>

          <span style={{ fontSize: 11.5, color: '#059669', fontWeight: 700 }}>
            📌 {waypoints.length} {t('lite.gps.pinsCount', 'pins')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setWatching((w) => !w)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              minHeight: 34,
              padding: '5px 10px',
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              background: watching ? '#dc2626' : '#059669',
              color: '#fff',
              border: 'none',
            }}
          >
            <Crosshair size={13} />
            <span>{watching ? t('lite.gps.stopGps', 'Stop GPS') : t('lite.gps.trackGps', 'Track Standing GPS')}</span>
          </button>

          <button
            type="button"
            onClick={() => addWaypointAt(activeLat, activeLon)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              minHeight: 34,
              padding: '5px 10px',
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              background: '#fff',
              color: '#0f172a',
              border: '1.5px solid #059669',
            }}
          >
            <img src={`/images/field-kit/pushpins/${activeFlagSpec.pushpinFile}`} alt="" width={14} height={14} />
            <span>{t('lite.gps.dropPin', 'Drop Pin Here')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWalking((w) => !w)
              setWatching(true)
              setExpanded(true)
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              minHeight: 34,
              padding: '5px 9px',
              borderRadius: 8,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              background: walking ? '#f59e0b' : '#ffffff',
              color: walking ? '#ffffff' : '#0f172a',
              border: walking ? 'none' : '1px solid #cbd5e1',
            }}
          >
            <Footprints size={13} />
            <span>{walking ? t('lite.gps.pauseWalk', 'Pause Walk') : t('lite.gps.walkBoundary', 'Walk Boundary')}</span>
          </button>

          <button
            type="button"
            onClick={() => setGpsMode((m) => (m === 'tap-poly' ? 'none' : 'tap-poly'))}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              minHeight: 34,
              padding: '5px 9px',
              borderRadius: 8,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              background: gpsMode === 'tap-poly' ? '#059669' : '#ffffff',
              color: gpsMode === 'tap-poly' ? '#ffffff' : '#0f172a',
              border: '1px solid #cbd5e1',
            }}
          >
            <Pencil size={12} />
            <span>{t('lite.gps.tapPoly', 'Tap-to-Draw AOI')}</span>
          </button>

          <button
            type="button"
            onClick={() => setGpsMode((m) => (m === 'draw-line' ? 'none' : 'draw-line'))}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              minHeight: 34,
              padding: '5px 9px',
              borderRadius: 8,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              background: gpsMode === 'draw-line' ? '#0284c7' : '#ffffff',
              color: gpsMode === 'draw-line' ? '#ffffff' : '#0f172a',
              border: '1px solid #cbd5e1',
            }}
          >
            <Ruler size={12} />
            <span>{t('lite.gps.measureLine', 'Draw Line')}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              minHeight: 34,
              padding: '5px 9px',
              borderRadius: 8,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              background: '#ffffff',
              color: '#0369a1',
              border: '1px solid #7dd3fc',
            }}
          >
            <Upload size={12} />
            <span>{t('lite.gps.uploadShort', 'Upload Boundary')}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.json,.kml,.gpx,.zip,.shp,.csv,.wkt"
            onChange={handleUploadGeoFile}
            style={{ display: 'none' }}
          />

          {(weakSpotCoord || waypoints.length > 0) && (
            <button
              type="button"
              onClick={() => {
                if (weakSpotCoord) {
                  startLocateTarget(
                    weakSpotCoord.lat,
                    weakSpotCoord.lon,
                    weakSpotCoord.label || t('lite.gps.weakSpot', 'Low-Vigor Hotspot')
                  )
                } else if (waypoints[0]) {
                  startLocateTarget(waypoints[0].lat, waypoints[0].lon, waypoints[0].label)
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                minHeight: 34,
                padding: '5px 10px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: '#fff7ed',
                color: '#c2410c',
                border: '1px solid #fdba74',
              }}
            >
              <Navigation size={13} />
              <span>{t('lite.gps.walkWeakSpot', 'Locate / Walk To Spot')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              minHeight: 34,
              padding: '5px 10px',
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              background: '#f1f5f9',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
            }}
          >
            <span>{expanded ? t('lite.gps.hideTools', 'Hide Handy GPS') : t('lite.gps.allTools', 'All Handy GPS Tools')}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {!expanded && gpsError && (
        <div
          style={{
            padding: '8px 14px',
            background: '#fef2f2',
            borderBottom: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: 12,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span>{t('lite.dataUnavailable', 'Data unavailable')}: {gpsError}</span>
          <button
            type="button"
            onClick={triggerGpsRetry}
            style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid #f87171', background: '#fff', color: '#b91c1c', fontWeight: 700, cursor: 'pointer', fontSize: 11.5 }}
          >
            {t('lite.retry', 'Retry')}
          </button>
        </div>
      )}

      {!expanded && importStatus && (
        <div
          style={{
            padding: '8px 14px',
            background: importStatus.kind === 'ok' ? '#f0fdf4' : '#fef2f2',
            borderBottom: `1px solid ${importStatus.kind === 'ok' ? '#86efac' : '#fecaca'}`,
            color: importStatus.kind === 'ok' ? '#166534' : '#b91c1c',
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          {importStatus.text}
        </div>
      )}

      {/* 1-to-1 Active Navigation Banner */}
      {navCue && locateTarget && (
        <div
          style={{
            padding: '10px 14px',
            background: navCue.arrived ? '#dcfce7' : '#eff6ff',
            borderBottom: '1px solid #cbd5e1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: navCue.arrived ? '#16a34a' : '#0284c7',
                color: '#fff',
                display: 'grid',
                placeItems: 'center',
                transform: `rotate(${navCue.relativeTurnDeg ?? navCue.bearingDeg}deg)`,
                transition: 'transform 0.25s ease',
              }}
              aria-hidden="true"
            >
              <Navigation size={18} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
                {t('lite.gps.navigatingTo', 'Walk To')}: {navCue.targetLabel} · {navCue.distanceLabel} ({navCue.bearingDeg}° {navCue.cardinal})
              </div>
              <div style={{ fontSize: 12, color: navCue.arrived ? '#166534' : '#0369a1', fontWeight: 700 }}>
                {navCue.arrived
                  ? t('lite.gps.arrivedTarget', 'Within 5 m of target point — inspect ground now.')
                  : `${t('lite.gps.cuePrefix', 'Heading cue')}: ${navCue.turnCue}`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLocateTarget(null)
              onLocateTargetChange?.(null)
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 10px',
              borderRadius: 8,
              border: '1px solid #94a3b8',
              background: '#fff',
              color: '#0f172a',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <X size={13} /> {t('lite.gps.stopNav', 'Stop Locate')}
          </button>
        </div>
      )}

      {/* Active Map Draw Mode Helper Strip */}
      {gpsMode !== 'none' && (
        <div
          style={{
            padding: '9px 14px',
            background: '#fefce8',
            borderBottom: '1px solid #fde047',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            fontSize: 12,
          }}
        >
          {gpsMode === 'tap-poly' && (
            <>
              <div>
                <strong>{t('lite.gps.tapPolyPrompt', 'Tap map corners to outline your field')}</strong> ·{' '}
                {tapVertices.length} {t('lite.gps.corners', 'corners')}
                {tapVertices.length >= 3 && ` · ${tapPolygonStats.ha.toFixed(2)} ha (${Math.round(tapPolygonStats.perimM)} m)`}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setTapVertices((p) => p.slice(0, -1))}
                  disabled={tapVertices.length === 0}
                  style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 11.5, fontWeight: 700 }}
                >
                  {t('lite.gps.undo', 'Undo')}
                </button>
                {onSaveWalkedBoundary && (
                  <button
                    type="button"
                    disabled={tapVertices.length < 3}
                    onClick={handleSaveTapPolygon}
                    style={{ padding: '4px 10px', borderRadius: 6, border: 'none', background: tapVertices.length >= 3 ? '#059669' : '#94a3b8', color: '#fff', cursor: 'pointer', fontSize: 11.5, fontWeight: 800 }}
                  >
                    {t('lite.gps.saveBoundary', 'Save AOI Polygon')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGpsMode('none')
                    setTapVertices([])
                  }}
                  style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 11.5 }}
                >
                  {t('lite.gps.cancel', 'Cancel')}
                </button>
              </div>
            </>
          )}

          {gpsMode === 'draw-line' && (
            <>
              <div>
                <strong>{t('lite.gps.drawLinePrompt', 'Tap map points to measure length')}</strong> ·{' '}
                {measureLine.length} {t('lite.gps.pts', 'pts')} · <b>{measureLineLengthM >= 1000 ? `${(measureLineLengthM / 1000).toFixed(2)} km` : `${Math.round(measureLineLengthM)} m`}</b>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setMeasureLine((p) => p.slice(0, -1))}
                  disabled={measureLine.length === 0}
                  style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 11.5, fontWeight: 700 }}
                >
                  {t('lite.gps.undo', 'Undo')}
                </button>
                <button
                  type="button"
                  onClick={() => setMeasureLine([])}
                  style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 11.5 }}
                >
                  {t('lite.gps.clearLine', 'Clear')}
                </button>
                <button
                  type="button"
                  onClick={() => setGpsMode('none')}
                  style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer', fontSize: 11.5, fontWeight: 700 }}
                >
                  {t('lite.gps.done', 'Done')}
                </button>
              </div>
            </>
          )}

          {gpsMode === 'drop-pin' && (
            <>
              <div>
                <strong>{t('lite.gps.dropOnTapPrompt', 'Tap anywhere on the map to place your selected flag pin')}</strong>
              </div>
              <button
                type="button"
                onClick={() => setGpsMode('none')}
                style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 11.5 }}
              >
                {t('lite.gps.cancel', 'Cancel')}
              </button>
            </>
          )}
        </div>
      )}

      {/* Expanded Inline Handy GPS Workbench */}
      {expanded && (
        <div
          style={{
            padding: 14,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
            gap: 14,
            background: '#fff',
          }}
        >
          {gpsError && (
            <div
              style={{
                gridColumn: '1 / -1',
                padding: '8px 12px',
                borderRadius: 8,
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                fontSize: 12,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>{t('lite.dataUnavailable', 'Data unavailable')}: {gpsError}</span>
              <button
                type="button"
                onClick={triggerGpsRetry}
                style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid #f87171', background: '#fff', color: '#b91c1c', fontWeight: 700, cursor: 'pointer', fontSize: 11.5 }}
              >
                {t('lite.retry', 'Retry')}
              </button>
            </div>
          )}

          {importStatus && (
            <div
              style={{
                gridColumn: '1 / -1',
                padding: '8px 12px',
                borderRadius: 8,
                background: importStatus.kind === 'ok' ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${importStatus.kind === 'ok' ? '#86efac' : '#fecaca'}`,
                color: importStatus.kind === 'ok' ? '#166534' : '#b91c1c',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {importStatus.text}
            </div>
          )}

          {/* Panel 1: Precision Coordinates & Geodesy */}
          <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <Compass size={15} color="#0284c7" />
              <strong style={{ fontSize: 13 }}>{t('field.tools.title', 'Live GPS & Geodesy Readout')}</strong>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 11.5, fontFamily: 'monospace' }}>
              {[
                ['DD', `${activeLat.toFixed(6)}, ${activeLon.toFixed(6)}`],
                ['DMS', `${toDms(activeLat, true)} ${toDms(activeLon, false)}`],
                ['DDM', `${toDdm(activeLat, true)} ${toDdm(activeLon, false)}`],
                ['UTM', `${utm.zoneNumber}${utm.hemisphere} E:${Math.round(utm.easting)} N:${Math.round(utm.northing)}`],
                ['MGRS', mgrs],
                ['DIGIPIN', digipin],
              ].map(([k, val]) => (
                <div
                  key={k}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '4px 8px',
                    background: '#fff',
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <span>
                    <b style={{ color: '#0369a1' }}>{k}:</b> {val}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(k, val)}
                    aria-label={`${t('lite.gps.copy', 'Copy')} ${k}`}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: 2 }}
                  >
                    {copiedFmt === k ? <Check size={13} color="#059669" /> : <Copy size={13} />}
                  </button>
                </div>
              ))}
            </div>

            <div
              style={{
                marginTop: 8,
                fontSize: 11,
                color: '#475569',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <span>
                {t('lite.gps.elevationMsl', 'MSL (EGM2008)')}:{' '}
                <b>{orthoAltM != null ? `${orthoAltM.mslM.toFixed(1)} m` : t('lite.gps.waitingGps', 'Waiting GPS')}</b>
              </span>
              <span>
                {t('lite.gps.declination', 'Declination')}: <b>{declination.toFixed(2)}°</b>
              </span>
            </div>

            {/* Averaging + Projection */}
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    if (!averaging) averagerRef.current.reset()
                    setAveraging((a) => !a)
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: averaging ? '#f59e0b' : '#0f172a',
                    color: '#fff',
                    border: 'none',
                  }}
                >
                  {averaging
                    ? `${t('lite.gps.stopAvg', 'Stop Averaging')} (${avgInfo?.count ?? 0})`
                    : t('lite.gps.startAvg', 'GPS Averaging (CEP95)')}
                </button>
                {avgInfo && (
                  <button
                    type="button"
                    onClick={() => addWaypointAt(avgInfo.lat, avgInfo.lon, `Avg-${avgInfo.count}pts`)}
                    style={{
                      padding: '5px 9px',
                      borderRadius: 7,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: '#dcfce7',
                      color: '#166534',
                      border: '1px solid #86efac',
                    }}
                  >
                    {t('lite.gps.saveAvg', 'Save')} ±{avgInfo.cep95M.toFixed(1)}m
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Target size={13} color="#0284c7" />
                <input
                  type="number"
                  min="1"
                  value={projDistM}
                  onChange={(e) => setProjDistM(e.target.value)}
                  style={{ width: 58, padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }}
                  aria-label={t('lite.gps.projDist', 'Distance in meters')}
                />
                <span style={{ fontSize: 11 }}>m @</span>
                <input
                  type="number"
                  min="0"
                  max="360"
                  value={projBearingDeg}
                  onChange={(e) => setProjBearingDeg(e.target.value)}
                  style={{ width: 52, padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }}
                  aria-label={t('lite.gps.projBearing', 'Bearing degrees')}
                />
                <span style={{ fontSize: 11 }}>° ({compassCardinal16(Number(projBearingDeg) || 0)})</span>
                <button
                  type="button"
                  onClick={handleProjectPoint}
                  style={{
                    padding: '4px 9px',
                    borderRadius: 6,
                    background: '#0284c7',
                    color: '#fff',
                    border: 'none',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {t('lite.gps.projectPin', 'Project Pin')}
                </button>
              </div>
            </div>
          </div>

          {/* Panel 2: Waypoint Flags & 1-to-1 Locate */}
          <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <MapPin size={15} color="#059669" />
                <strong style={{ fontSize: 13 }}>
                  {t('lite.gps.markTitle', 'Mark Flags & Waypoints')} ({waypoints.length})
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setGpsMode((m) => (m === 'drop-pin' ? 'none' : 'drop-pin'))}
                style={{
                  padding: '4px 8px',
                  borderRadius: 6,
                  border: '1px solid #cbd5e1',
                  background: gpsMode === 'drop-pin' ? '#fef08a' : '#fff',
                  color: '#0f172a',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {t('lite.gps.tapPinMode', 'Tap Map to Pin')}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
              {HANDY_GPS_FLAG_TAXONOMY.map((spec) => (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => setPinFlagId(spec.id)}
                  title={t(spec.labelKey, spec.fallbackLabel)}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 7,
                    display: 'grid',
                    placeItems: 'center',
                    cursor: 'pointer',
                    background: pinFlagId === spec.id ? '#dcfce7' : '#fff',
                    border: pinFlagId === spec.id ? `2px solid ${spec.color}` : '1px solid #cbd5e1',
                  }}
                >
                  <img
                    src={`/images/field-kit/pushpins/${spec.pushpinFile}`}
                    alt={t(spec.labelKey, spec.fallbackLabel)}
                    width={18}
                    height={18}
                  />
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              <input
                type="text"
                value={pinName}
                onChange={(e) => setPinName(e.target.value)}
                placeholder={t('lite.gps.pinPlaceholder', 'Name pin (e.g. Borewell, Pest spot)')}
                style={{
                  flex: 1,
                  minWidth: 140,
                  padding: '6px 9px',
                  borderRadius: 7,
                  border: '1px solid #cbd5e1',
                  fontSize: 12,
                  background: '#fff',
                }}
              />
              <button
                type="button"
                onClick={() => addWaypointAt(activeLat, activeLon)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '6px 11px',
                  borderRadius: 7,
                  background: '#059669',
                  color: '#fff',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Plus size={13} /> {t('lite.gps.markBtn', 'Mark')}
              </button>
            </div>

            <div style={{ maxHeight: 155, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {waypoints.length === 0 ? (
                <div style={{ fontSize: 11.5, color: '#64748b', padding: '8px 0' }}>
                  {t('lite.gps.noPins', 'No pins marked for this field yet. Tap Mark or Tap Map to Pin.')}
                </div>
              ) : (
                waypoints.map((wp) => {
                  const dist = geodesicDistanceM(activeLat, activeLon, wp.lat, wp.lon)
                  const brg = bearingDeg(activeLat, activeLon, wp.lat, wp.lon)
                  const spec = resolveWaypointFlagAsset(wp.symbol)
                  const isActiveTarget = locateTarget?.lat === wp.lat && locateTarget?.lon === wp.lon
                  return (
                    <div
                      key={wp.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        padding: '5px 8px',
                        borderRadius: 7,
                        background: isActiveTarget ? '#eff6ff' : '#fff',
                        border: `1px solid ${isActiveTarget ? '#0284c7' : '#e2e8f0'}`,
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <img src={`/images/field-kit/pushpins/${spec.pushpinFile}`} alt="" width={16} height={16} />
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ display: 'block', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {wp.label}
                          </strong>
                          <small style={{ color: '#64748b', fontFamily: 'monospace' }}>
                            {Math.round(dist)}m {compassCardinal16(brg)} · {wp.lat.toFixed(5)}°, {wp.lon.toFixed(5)}°
                          </small>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => startLocateTarget(wp.lat, wp.lon, wp.label)}
                          style={{
                            padding: '3px 7px',
                            borderRadius: 6,
                            border: '1px solid #0284c7',
                            background: isActiveTarget ? '#0284c7' : '#e0f2fe',
                            color: isActiveTarget ? '#fff' : '#0369a1',
                            fontSize: 10.5,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {t('lite.gps.locateBtn', 'Walk To')}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeWaypoint(wp.id)}
                          aria-label={`${t('lite.gps.removePin', 'Remove')} ${wp.label}`}
                          style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', padding: 3 }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* Panel 3: Walk Boundary, Tap-to-Draw, Measure Line, Upload & Export */}
          <div
            style={{
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 12,
              background: '#f8fafc',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Footprints size={15} color="#f59e0b" />
                <strong style={{ fontSize: 13 }}>{t('lite.gps.boundaryTools', 'Draw, Walk, Measure & Upload Field')}</strong>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    setWalking((w) => !w)
                    setWatching(true)
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 10px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: walking ? '#f59e0b' : '#0f172a',
                    color: '#fff',
                    border: 'none',
                  }}
                >
                  {walking ? <Pause size={13} /> : <Play size={13} />}
                  <span>{walking ? t('lite.gps.pauseWalk', 'Pause Walk') : t('lite.gps.walkBoundary', 'Walk Boundary')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleAddManualWalkPoint}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px 9px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: '#fff',
                    color: '#0f172a',
                    border: '1px solid #cbd5e1',
                  }}
                >
                  <Flag size={12} color="#059669" /> {t('lite.gps.addCorner', 'Add Corner')} ({trackPoints.length})
                </button>

                {trackPoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTrackPoints([])}
                    aria-label={t('lite.gps.resetWalk', 'Reset walked points')}
                    style={{
                      padding: '6px 8px',
                      borderRadius: 7,
                      fontSize: 12,
                      background: '#fff',
                      color: '#64748b',
                      border: '1px solid #cbd5e1',
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCcw size={13} />
                  </button>
                )}
              </div>

              {/* Tap-to-Draw Polygon, Measurement Line & Direct Upload */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <button
                  type="button"
                  onClick={() => setGpsMode((m) => (m === 'tap-poly' ? 'none' : 'tap-poly'))}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px 9px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: gpsMode === 'tap-poly' ? '#059669' : '#fff',
                    color: gpsMode === 'tap-poly' ? '#fff' : '#0f172a',
                    border: '1px solid #cbd5e1',
                  }}
                >
                  <Pencil size={12} /> {t('lite.gps.tapPoly', 'Tap-to-Draw AOI')}
                </button>

                <button
                  type="button"
                  onClick={() => setGpsMode((m) => (m === 'draw-line' ? 'none' : 'draw-line'))}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px 9px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: gpsMode === 'draw-line' ? '#0284c7' : '#fff',
                    color: gpsMode === 'draw-line' ? '#fff' : '#0f172a',
                    border: '1px solid #cbd5e1',
                  }}
                >
                  <Ruler size={12} /> {t('lite.gps.measureLine', 'Draw Line')}
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px 9px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: '#fff',
                    color: '#0369a1',
                    border: '1px solid #7dd3fc',
                  }}
                >
                  <Upload size={12} /> {t('lite.gps.uploadFile', 'Upload GeoJSON/KML/GPX/SHP')}
                </button>
              </div>

              <div style={{ padding: 9, borderRadius: 8, background: '#fff', border: '1px solid #e2e8f0', fontSize: 11.5, marginBottom: 8 }}>
                <div>
                  {t('lite.gps.cornersRecorded', 'Walked corners')}: <b>{trackPoints.length}</b> · {t('lite.gps.pathLen', 'Path')}: <b>{trackStats.distanceM.toFixed(0)} m</b>
                </div>
                <div>
                  {t('lite.gps.enclosedArea', 'Area')}: <b>{walkedAreaHa.toFixed(2)} ha ({(walkedAreaHa * 2.471).toFixed(2)} ac)</b>
                </div>
              </div>

              {onSaveWalkedBoundary && trackPoints.length >= 3 && (
                <button
                  type="button"
                  onClick={handleSaveWalkBoundary}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: '#059669',
                    color: '#fff',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    marginBottom: 8,
                  }}
                >
                  <Save size={14} /> {t('lite.gps.saveWalkBtn', 'Save Walked Boundary')} ({walkedAreaHa.toFixed(2)} ha)
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid #e2e8f0' }}>
              <button
                type="button"
                onClick={() => downloadBlob(`${farm.name.replace(/\W+/g, '_')}.gpx`, exportWaypointsAndTrackGpx(farm.name, waypoints, trackPoints), 'application/gpx+xml')}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: '6px 8px',
                  borderRadius: 7,
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  color: '#0f172a',
                }}
              >
                <Download size={12} /> GPX
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(`${farm.name.replace(/\W+/g, '_')}.kml`, exportWaypointsAndTrackKml(farm.name, waypoints, trackPoints), 'application/vnd.google-earth.kml+xml')}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: '6px 8px',
                  borderRadius: 7,
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  color: '#0f172a',
                }}
              >
                <Navigation size={12} /> KML
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(`${farm.name.replace(/\W+/g, '_')}_pins.csv`, exportWaypointsCsv(waypoints), 'text/csv')}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: '6px 8px',
                  borderRadius: 7,
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  color: '#0f172a',
                }}
              >
                <Download size={12} /> CSV
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
