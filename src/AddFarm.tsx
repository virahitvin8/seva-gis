import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { Check, ChevronDown, ChevronUp, Eraser, Flag, Footprints, FileUp, LocateFixed, MapPinned, Pencil, Plus, Radio, Search, ShieldCheck, Sprout, Undo2 } from 'lucide-react'
import { areaHa, centroid, createCircleRing, createRectangleRing, orderRing, parseBoundary, parseCoordinate, validateAoiGeometry, type Ring } from './lib/geo'
import CropSelector, { type CropSelection } from './CropSelector'
import { matchCropSpec } from './lib/cropstages'

export type NewFarm = { name: string; crop: string; ring: Ring }
type Tab = 'draw' | 'walk' | 'corners' | 'file' | 'point'
const walkerIcon = L.divIcon({
  className: 'walker', iconSize: [44, 56], iconAnchor: [22, 52],
  html: `<div class="wk"><i class="wk-ring"></i><svg viewBox="0 0 44 56" width="44" height="56"><ellipse cx="22" cy="52" rx="11" ry="3" fill="#0004"/><g class="wk-body"><circle cx="22" cy="10" r="7.5" fill="#ffd9a8" stroke="#183e30" stroke-width="2"/><path d="M13.5 8.5c1-6 15-7 17 0-5-2-12-2-17 0z" fill="#183e30"/><circle cx="19.5" cy="10.5" r="1" fill="#183e30"/><circle cx="24.5" cy="10.5" r="1" fill="#183e30"/><path d="M19.5 13.5q2.5 2 5 0" stroke="#183e30" stroke-width="1.3" fill="none" stroke-linecap="round"/><rect x="14" y="18" width="16" height="17" rx="6" fill="#b6f36a" stroke="#183e30" stroke-width="2"/><g class="wk-arm l"><path d="M14 21l-5 10" stroke="#183e30" stroke-width="3.5" stroke-linecap="round"/></g><g class="wk-arm r"><path d="M30 21l5 10" stroke="#183e30" stroke-width="3.5" stroke-linecap="round"/></g><g class="wk-leg l"><path d="M18.5 34l-1 14" stroke="#183e30" stroke-width="4" stroke-linecap="round"/></g><g class="wk-leg r"><path d="M25.5 34l1 14" stroke="#183e30" stroke-width="4" stroke-linecap="round"/></g></g></svg></div>`,
})
const emptyCorners = () => Array.from({ length: 4 }, () => ({ lat: '', lon: '' }))

export default function AddFarm({ onAdd, onError, onOpenRemoteScout, initialCenter }: { onAdd: (farm: NewFarm) => void; onError: (message: string) => void; onOpenRemoteScout?: () => void; initialCenter?: { lat: number; lon: number } | null }) {
  const [tab, setTab] = useState<Tab>('draw')
  const [drawShape, setDrawShape] = useState<'polygon' | 'circle' | 'square'>('polygon')
  const [shapeRadius, setShapeRadius] = useState<number>(200)
  const drawShapeRef = useRef(drawShape)
  drawShapeRef.current = drawShape
  const shapeRadiusRef = useRef(shapeRadius)
  shapeRadiusRef.current = shapeRadius
  const [drawn, setDrawn] = useState<Ring>([])
  const [uploaded, setUploaded] = useState<Ring>([])
  const [walked, setWalked] = useState<Ring>([])
  const [pointed, setPointed] = useState<Ring>([])
  const [pointLat, setPointLat] = useState('')
  const [pointLon, setPointLon] = useState('')
  const [gps, setGps] = useState<{ lat: number; lon: number; acc: number } | null>(null)
  const [gpsMsg, setGpsMsg] = useState('')
  const watchId = useRef<number | null>(null)
  const me = useRef<L.Marker | null>(null)
  const [finished, setFinished] = useState(false)
  const [moving, setMoving] = useState(false)
  const moveTimer = useRef(0)
  const last = useRef<[number, number] | null>(null)
  const [corners, setCorners] = useState(emptyCorners)
  const [name, setName] = useState('')
  const [crop, setCrop] = useState('Paddy')
  const [showCropPicker, setShowCropPicker] = useState(false)
  const [place, setPlace] = useState('')
  const [fileNote, setFileNote] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const tabRef = useRef(tab)
  tabRef.current = tab

  const cornerRing = useMemo<Ring>(() => {
    const pts = corners.map(c => [parseCoordinate(c.lon, 'lon'), parseCoordinate(c.lat, 'lat')] as const).filter((p): p is [number, number] => p[0] !== null && p[1] !== null).map(p => [p[0], p[1]] as [number, number])
    return pts.length === 4 ? orderRing(pts) : pts
  }, [corners])
  const ring = tab === 'draw' ? drawn : tab === 'walk' ? walked : tab === 'corners' ? cornerRing : tab === 'point' ? pointed : uploaded
  const hectares = areaHa(ring)

  useEffect(() => {
    if (!box.current) return
    const startCenter: [number, number] = initialCenter ? [initialCenter.lat, initialCenter.lon] : [20.5, 79]
    const startZoom = initialCenter ? 16 : 4
    const instance = L.map(box.current, { zoomControl: true }).setView(startCenter, startZoom)
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 18, attribution: 'Imagery © Esri' }).addTo(instance)
    layer.current = L.layerGroup().addTo(instance)
    instance.on('click', (event: L.LeafletMouseEvent) => {
      if (tabRef.current !== 'draw') return
      const s = drawShapeRef.current
      const r = shapeRadiusRef.current
      if (s === 'circle') {
        setDrawn(createCircleRing(event.latlng.lng, event.latlng.lat, r))
      } else if (s === 'square') {
        setDrawn(createRectangleRing(event.latlng.lng, event.latlng.lat, r * 2, r * 2))
      } else {
        setDrawn(current => [...current, [event.latlng.lng, event.latlng.lat]])
      }
    })
    map.current = instance
    setTimeout(() => instance.invalidateSize(), 120)
    return () => { instance.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const group = layer.current, instance = map.current
    if (!group || !instance) return
    group.clearLayers()
    const latlngs = ring.map(p => [p[1], p[0]] as L.LatLngTuple)
    if (latlngs.length >= 3) L.polygon(latlngs, { color: '#d4efa4', weight: 2, fillColor: '#3ca852', fillOpacity: .3 }).addTo(group)
    else if (latlngs.length === 2) L.polyline(latlngs, { color: '#d4efa4', weight: 2 }).addTo(group)
    latlngs.forEach(p => L.circleMarker(p, { radius: 5, color: '#fff', weight: 2, fillColor: '#244f3e', fillOpacity: 1 }).addTo(group))
  }, [ring])

  useEffect(() => {
    if (ring.length && tab !== 'draw') map.current?.fitBounds(L.latLngBounds(ring.map(p => [p[1], p[0]] as L.LatLngTuple)), { padding: [30, 30], maxZoom: 16 })
  }, [tab, uploaded, cornerRing.length === 4 ? cornerRing.map(p => p.join()).join() : ''])

  useEffect(() => {
    if (tab !== 'walk' || finished) { if (watchId.current !== null) { navigator.geolocation?.clearWatch(watchId.current); watchId.current = null } me.current?.remove(); me.current = null; return }
    if (!navigator.geolocation) { setGpsMsg('This device has no GPS. Use Draw on map instead.'); return }
    setGpsMsg('Finding your location…')
    let centred = false
    watchId.current = navigator.geolocation.watchPosition(pos => {
      const g = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy }
      setGps(g); setGpsMsg('')
      const m = map.current
      if (!m) return
      if (!me.current) me.current = L.marker([g.lat, g.lon], { icon: walkerIcon, zIndexOffset: 1000, interactive: false }).addTo(m)
      else me.current.setLatLng([g.lat, g.lon])
      const prev = last.current; last.current = [g.lat, g.lon]
      if (prev && (Math.abs(prev[0] - g.lat) > 1e-6 || Math.abs(prev[1] - g.lon) > 1e-6)) {
        setMoving(true); clearTimeout(moveTimer.current); moveTimer.current = window.setTimeout(() => setMoving(false), 2500)
        m.panTo([g.lat, g.lon], { animate: true })
      }
      const el = me.current.getElement(); if (el) el.classList.toggle('walking', true)
      if (!centred) { centred = true; m.setView([g.lat, g.lon], 18) }
    }, err => setGpsMsg(err.code === 1 ? 'Location is blocked. Allow location access in your browser, then try again.' : 'Could not get your location. Go outside or near a window and try again.'), { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 })
    return () => { if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); watchId.current = null; me.current?.remove(); me.current = null }
  }, [tab, finished])

  useEffect(() => { me.current?.getElement()?.classList.toggle('walking', moving) }, [moving])

  function addWaypoint() {
    if (!gps) { onError('Waiting for your GPS position. Try again in a moment.'); return }
    setFinished(false); setWalked(c => [...c, [gps.lon, gps.lat]])
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) { setGpsMsg('This device does not provide GPS. Search for a place or enter coordinates instead.'); return }
    setGpsMsg('Getting your location…')
    navigator.geolocation.getCurrentPosition(position => {
      const { latitude: lat, longitude: lon, accuracy } = position.coords
      setGps({ lat, lon, acc: accuracy })
      setPointed([[lon, lat]])
      setGpsMsg(`GPS pin ready · accuracy ±${Math.round(accuracy)} m`)
      map.current?.setView([lat, lon], 17)
    }, error => setGpsMsg(error.code === 1 ? 'Location access is blocked. Allow it in your browser, then try again.' : 'Could not get GPS. Search for a place or enter coordinates instead.'), { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 })
  }

  function useEnteredPoint() {
    const lat = parseCoordinate(pointLat, 'lat'), lon = parseCoordinate(pointLon, 'lon')
    if (lat === null || lon === null) { setGpsMsg('Enter a valid latitude and longitude in decimal degrees or DMS.'); return }
    setPointed([[lon, lat]])
    setGpsMsg('Coordinate pin placed · area not measured')
    map.current?.setView([lat, lon], 17)
  }

  async function findPlace(customQuery?: string) {
    const raw = (customQuery ?? place).trim()
    if (!raw) return
    const qLower = raw.toLowerCase().replace(/\s+/g, ' ')

    const STATE_ALIASES: Record<string, { name: string; lat: number; lon: number; zoom: number }> = {
      up: { name: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, zoom: 8 },
      'u.p.': { name: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, zoom: 8 },
      'u.p': { name: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, zoom: 8 },
      'uttar pradesh': { name: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, zoom: 8 },
      uttarpradesh: { name: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, zoom: 8 },
      mp: { name: 'Madhya Pradesh', lat: 23.2599, lon: 77.4126, zoom: 8 },
      'madhya pradesh': { name: 'Madhya Pradesh', lat: 23.2599, lon: 77.4126, zoom: 8 },
      ts: { name: 'Telangana', lat: 17.8495, lon: 79.1151, zoom: 8 },
      tg: { name: 'Telangana', lat: 17.8495, lon: 79.1151, zoom: 8 },
      telangana: { name: 'Telangana', lat: 17.8495, lon: 79.1151, zoom: 8 },
      ap: { name: 'Andhra Pradesh', lat: 15.9129, lon: 79.7400, zoom: 8 },
      'andhra pradesh': { name: 'Andhra Pradesh', lat: 15.9129, lon: 79.7400, zoom: 8 },
      mh: { name: 'Maharashtra', lat: 19.7515, lon: 75.7139, zoom: 8 },
      maharashtra: { name: 'Maharashtra', lat: 19.7515, lon: 75.7139, zoom: 8 },
      pb: { name: 'Punjab', lat: 31.1471, lon: 75.3412, zoom: 8 },
      punjab: { name: 'Punjab', lat: 31.1471, lon: 75.3412, zoom: 8 },
      hr: { name: 'Haryana', lat: 29.0588, lon: 76.0856, zoom: 8 },
      haryana: { name: 'Haryana', lat: 29.0588, lon: 76.0856, zoom: 8 },
      rj: { name: 'Rajasthan', lat: 27.0238, lon: 74.2179, zoom: 8 },
      rajasthan: { name: 'Rajasthan', lat: 27.0238, lon: 74.2179, zoom: 8 },
      gj: { name: 'Gujarat', lat: 22.2587, lon: 71.1924, zoom: 8 },
      gujarat: { name: 'Gujarat', lat: 22.2587, lon: 71.1924, zoom: 8 },
      br: { name: 'Bihar', lat: 25.0961, lon: 85.3131, zoom: 8 },
      bihar: { name: 'Bihar', lat: 25.0961, lon: 85.3131, zoom: 8 },
      wb: { name: 'West Bengal', lat: 22.9868, lon: 87.8550, zoom: 8 },
      'west bengal': { name: 'West Bengal', lat: 22.9868, lon: 87.8550, zoom: 8 },
      ka: { name: 'Karnataka', lat: 15.3173, lon: 75.7139, zoom: 8 },
      karnataka: { name: 'Karnataka', lat: 15.3173, lon: 75.7139, zoom: 8 },
      tn: { name: 'Tamil Nadu', lat: 11.1271, lon: 78.6569, zoom: 8 },
      'tamil nadu': { name: 'Tamil Nadu', lat: 11.1271, lon: 78.6569, zoom: 8 },
    }

    if (STATE_ALIASES[qLower]) {
      const st = STATE_ALIASES[qLower]
      map.current?.setView([st.lat, st.lon], st.zoom)
      setGpsMsg(`Centered on ${st.name}. Zoom in and click corners to outline your farm boundary.`)
      return
    }

    setGpsMsg(`Locating "${raw}"…`)
    try {
      const osmRes = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(raw)}&format=json&addressdetails=1&limit=1`,
        { headers: { 'Accept-Language': 'en' } }
      )
      if (osmRes.ok) {
        const hits = await osmRes.json()
        if (hits && hits.length > 0) {
          const hit = hits[0]
          const lat = parseFloat(hit.lat), lon = parseFloat(hit.lon)
          if (!isNaN(lat) && !isNaN(lon)) {
            const isStateOrBoundary = hit.type === 'administrative' || hit.type === 'state' || hit.class === 'boundary'
            map.current?.setView([lat, lon], isStateOrBoundary ? 8 : 14)
            setGpsMsg(`Located: ${hit.display_name.slice(0, 60)}`)
            return
          }
        }
      }
    } catch {
      // Fall through to Open-Meteo
    }

    try {
      const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(raw)}&count=1`)
      const hit = (await response.json()).results?.[0]
      if (hit) {
        map.current?.setView([hit.latitude, hit.longitude], 14)
        setGpsMsg(`Located: ${hit.name}, ${hit.country || ''}`)
        return
      }
    } catch {
      // Fall through
    }

    onError(`Place "${raw}" not found. Try a nearby town or select a quick region below.`)
  }

  async function onFile(file?: File) {
    if (!file) return
    try {
      const parsed = await parseBoundary(file)
      setUploaded(parsed)
      setFileNote(`${file.name}: ${parsed.length} point${parsed.length === 1 ? '' : 's'} read.`)
    } catch (error) { setUploaded([]); setFileNote(''); onError(error instanceof Error ? error.message : 'Could not read this file.') }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    let effectiveRing = ring
    if (!effectiveRing.length) {
      // Auto-fallback: If user didn't manually draw points, create a 5-hectare AOI centered on current map view!
      const center = map.current?.getCenter() || { lat: 20.5, lng: 79.0 }
      effectiveRing = createRectangleRing(center.lng, center.lat, 224, 224)
      setDrawn(effectiveRing)
    }

    if (effectiveRing.length === 2) {
      onError('A boundary needs at least 3 points (or 1 point for a location pin).')
      return
    }

    const { lat, lon } = centroid(effectiveRing)
    const effectiveName = name.trim() || `${crop} Parcel (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`

    if (effectiveRing.length >= 3) {
      let check = validateAoiGeometry(effectiveRing)
      if (!check.valid && check.isSelfIntersecting) {
        // Auto-heal vertices that were clicked out of order (e.g. Z-pattern or bowtie)
        const ordered = orderRing(effectiveRing)
        const recheck = validateAoiGeometry(ordered)
        if (recheck.valid) {
          check = recheck
          effectiveRing = ordered
        }
      }
      if (!check.valid) {
        onError(check.error || 'Invalid area of interest geometry. Try placing a 1-click box or circle.')
        return
      }
      onAdd({ name: effectiveName, crop, ring: check.closedRing })
      return
    }

    onAdd({ name: effectiveName, crop, ring: effectiveRing })
  }

  const setCorner = (index: number, key: 'lat' | 'lon', value: string) => setCorners(current => current.map((c, i) => i === index ? { ...c, [key]: value } : c))
  const tabs: [Tab, string, typeof Pencil][] = [['draw', 'Draw outline', Pencil], ['corners', 'Enter coordinates', MapPinned], ['file', 'Upload boundary', FileUp], ['point', 'Use GPS point', LocateFixed], ['walk', 'Optional GPS boundary', Footprints]]

  return <form onSubmit={submit} className="add-farm">
    <label>Field name<input maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. North paddy field (or leave blank to auto-name)"/></label>
    <p className="add-remote-note">Add a boundary for an area of interest or field you want to review remotely. SEVA·GIS uses public satellite imagery and terrain models to reveal visible geospatial patterns.</p>
    <div className="add-tabs" role="tablist">{tabs.map(([key, text, Icon]) => <button type="button" role="tab" aria-selected={tab === key} key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}><Icon size={14}/>{text}</button>)}{onOpenRemoteScout && <button type="button" onClick={onOpenRemoteScout} style={{ borderColor: '#f59e0b', color: '#92400e', background: '#fffbeb' }}><Radio size={14}/>Ask Friend on Field</button>}</div>
    <div className="add-search"><Search size={14}/><input value={place} onChange={event => setPlace(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); findPlace() } }} placeholder="Find village, town or state (e.g. Uttar Pradesh, UP)"/><button type="button" onClick={() => findPlace()}>Go</button></div>
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8, fontSize: 11, alignItems: 'center' }}>
      <span style={{ color: '#64748b', fontSize: 11, fontWeight: 600 }}>Quick region:</span>
      {[
        { label: '📍 Uttar Pradesh (UP)', q: 'up' },
        { label: '📍 Madhya Pradesh (MP)', q: 'mp' },
        { label: '📍 Bihar', q: 'bihar' },
        { label: '📍 Punjab', q: 'punjab' },
        { label: '📍 Maharashtra', q: 'maharashtra' },
        { label: '📍 Rajasthan', q: 'rajasthan' },
        { label: '📍 Telangana', q: 'telangana' },
        { label: '📍 Andhra Pradesh', q: 'andhra pradesh' },
      ].map(item => (
        <button
          key={item.q}
          type="button"
          onClick={() => { setPlace(item.label.replace('📍 ', '')); findPlace(item.q) }}
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: 12,
            padding: '2px 8px',
            cursor: 'pointer',
            fontSize: 11,
            color: '#1e293b',
            fontWeight: 500
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
    <div ref={box} className="add-map"/>
    {tab === 'draw' && (
      <div className="add-help" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#334155' }}>AOI Shape:</span>
            <button
              type="button"
              className={drawShape === 'polygon' ? 'on' : ''}
              onClick={() => setDrawShape('polygon')}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 6,
                fontWeight: 600,
                border: '1px solid ' + (drawShape === 'polygon' ? '#2e7d32' : '#cbd5e1'),
                background: drawShape === 'polygon' ? '#2e7d32' : '#fff',
                color: drawShape === 'polygon' ? '#fff' : '#334155'
              }}
            >
              Polygon (Vertices)
            </button>
            <button
              type="button"
              className={drawShape === 'circle' ? 'on' : ''}
              onClick={() => setDrawShape('circle')}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 6,
                fontWeight: 600,
                border: '1px solid ' + (drawShape === 'circle' ? '#2e7d32' : '#cbd5e1'),
                background: drawShape === 'circle' ? '#2e7d32' : '#fff',
                color: drawShape === 'circle' ? '#fff' : '#334155'
              }}
            >
              Circle (1-Click)
            </button>
            <button
              type="button"
              className={drawShape === 'square' ? 'on' : ''}
              onClick={() => setDrawShape('square')}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 6,
                fontWeight: 600,
                border: '1px solid ' + (drawShape === 'square' ? '#2e7d32' : '#cbd5e1'),
                background: drawShape === 'square' ? '#2e7d32' : '#fff',
                color: drawShape === 'square' ? '#fff' : '#334155'
              }}
            >
              Box (1-Click)
            </button>
          </div>
          {drawShape !== 'polygon' && (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>Radius:</span>
              {[100, 200, 500, 1000].map(rad => (
                <button
                  key={rad}
                  type="button"
                  onClick={() => setShapeRadius(rad)}
                  style={{
                    padding: '2px 6px',
                    fontSize: 10,
                    borderRadius: 4,
                    border: '1px solid ' + (shapeRadius === rad ? '#15803d' : '#cbd5e1'),
                    background: shapeRadius === rad ? '#15803d' : '#f8fafc',
                    color: shapeRadius === rad ? '#fff' : '#334155',
                    cursor: 'pointer'
                  }}
                >
                  {rad}m
                </button>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 11, color: '#475569' }}>
            {drawShape === 'polygon'
              ? 'Click map to place boundary corner points. Zoom in for accuracy.'
              : `Click any location on map to instantly place a ${drawShape === 'circle' ? 'circle' : 'box'} boundary (${shapeRadius}m radius).`}
          </span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => {
                const center = map.current?.getCenter() || { lat: 20.5, lng: 79.0 }
                const box = createRectangleRing(center.lng, center.lat, 224, 224)
                setTab('draw')
                setDrawn(box)
                map.current?.setView([center.lat, center.lng], 16)
                if (!name) setName(`${crop} Field (${center.lat.toFixed(3)}°N, ${center.lng.toFixed(3)}°E)`)
              }}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 6,
                background: '#0066b3',
                color: '#fff',
                border: 'none',
                fontWeight: 700,
                cursor: 'pointer'
              }}
              title="Instantly place a standard 5 hectare AOI bounding box at current map center"
            >
              ⚡ 5 ha at Center
            </button>
            {drawShape === 'polygon' && (
              <button type="button" onClick={() => setDrawn(c => c.slice(0, -1))}>
                <Undo2 size={13}/>Undo
              </button>
            )}
            <button type="button" onClick={() => setDrawn([])}>
              <Eraser size={13}/>Clear
            </button>
          </div>
        </div>
      </div>
    )}
    {tab === 'point' && <div className="add-gps"><small>Paste a decimal or degrees/minutes/seconds coordinate to inspect a location remotely, or use this device’s GPS. A pin helps centre the imagery; draw or upload the field outline to measure its area.</small><div className="corner-grid point-grid"><div><span>Latitude</span><input type="text" inputMode="decimal" maxLength={32} placeholder="23.241 or 23° 14′ 28″ N" value={pointLat} onChange={event => setPointLat(event.target.value)}/><span>Longitude</span><input type="text" inputMode="decimal" maxLength={32} placeholder="78.164 or 78° 9′ 50″ E" value={pointLon} onChange={event => setPointLon(event.target.value)}/></div></div><div className="fix">{gpsMsg || (pointed.length ? `Pin: ${pointed[0][1].toFixed(6)}, ${pointed[0][0].toFixed(6)} · area not measured` : 'No location has been selected.')}</div><div className="row"><button type="button" className="go" onClick={useEnteredPoint}><MapPinned size={14}/>Show coordinate</button><button type="button" className="go" onClick={useCurrentLocation}><LocateFixed size={14}/>Use device GPS</button></div></div>}
    {tab === 'walk' && <div className="add-gps">
      <small>Stand at one corner of your farm and press <b>Add waypoint</b>. Walk along the boundary and add a waypoint at every corner. We join them into your farm shape. Stand still for a few seconds first so the GPS settles.</small>
      <div className="fix">{finished ? `Boundary closed with ${walked.length} corners · ${hectares.toFixed(2)} ha. Name your farm below and save it.` : gpsMsg || (gps ? `Your position: ${gps.lat.toFixed(6)}, ${gps.lon.toFixed(6)} · accuracy ±${Math.round(gps.acc)} m ${gps.acc <= 10 ? '(good)' : gps.acc <= 30 ? '(okay)' : '(weak, wait a little)'}` : '')}</div>
      <div className="row"><button type="button" className="go" disabled={!gps} onClick={addWaypoint}><Plus size={14}/>Add waypoint ({walked.length})</button><button type="button" className="go fin" disabled={walked.length < 3 || finished} onClick={() => setFinished(true)}><Flag size={14}/>Finish boundary</button><button type="button" onClick={() => { setFinished(false); setWalked(c => c.slice(0, -1)) }}><Undo2 size={13}/>Undo</button><button type="button" onClick={() => { setFinished(false); setWalked([]) }}><Eraser size={13}/>Clear</button></div>
    </div>}
    {tab === 'corners' && <div className="corner-grid">{corners.map((c, i) => <div key={i}><span>Corner {i + 1}</span><input type="text" inputMode="decimal" maxLength={32} placeholder="Latitude: 23.24 or 23° 14′ 24″ N" value={c.lat} onChange={event => setCorner(i, 'lat', event.target.value)}/><input type="text" inputMode="decimal" maxLength={32} placeholder="Longitude: 78.16 or 78° 9′ 36″ E" value={c.lon} onChange={event => setCorner(i, 'lon', event.target.value)}/></div>)}<small>Enter decimal degrees or degrees/minutes/seconds with N/S/E/W. All four corners are needed to calculate the field area.</small></div>}
    {tab === 'file' && <div className="add-help file"><label className="file-pick"><FileUp size={16}/>Choose shapefile (.zip), GeoJSON, KML, GPX, CSV or WKT<input type="file" accept=".geojson,.json,.kml,.gpx,.csv,.txt,.tsv,.wkt,.zip,.shp" onChange={event => { onFile(event.target.files?.[0]); event.target.value = '' }}/></label><small>{fileNote || 'Works with QGIS, ArcGIS, Google Earth and the Copernicus or USGS download tools. For a shapefile, zip the .shp, .dbf, .shx and .prj together. The first polygon is used.'}</small></div>}
    <div className="add-summary"><b>{ring.length >= 3 ? `${hectares.toFixed(2)} ha · ${(hectares * 2.47105381).toFixed(2)} acres` : ring.length === 1 ? 'Area not measured' : '—'}</b><span>{ring.length === 1 ? 'Location pin only · draw/upload a boundary for measured hectares and acres' : `${ring.length} point${ring.length === 1 ? '' : 's'} · area calculated from the outline`}</span></div>
    <div className="add-crop-section" style={{ display: 'grid', gap: 8, marginTop: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: '#5a6e4d', fontWeight: 600 }}>Crop / Land classification</span>
        <button
          type="button"
          onClick={() => setShowCropPicker(prev => !prev)}
          style={{
            fontSize: 11,
            color: '#15803d',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontWeight: 600,
          }}
        >
          <Search size={12} /> {showCropPicker ? 'Close Search' : 'Search & Browse (200+)'}
        </button>
      </div>

      {/* Selected Crop status bar */}
      <div
        onClick={() => setShowCropPicker(prev => !prev)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          background: '#fff',
          border: '1px solid #dbe3d2',
          borderRadius: 8,
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sprout size={16} style={{ color: '#16a34a' }} />
          <b style={{ fontSize: 13, color: '#0f172a' }}>{crop}</b>
          <span style={{ fontSize: 10, background: '#f1f5f9', color: '#475569', padding: '2px 7px', borderRadius: 10, fontWeight: 600 }}>
            {matchCropSpec(crop).name}
          </span>
        </div>
        <span style={{ fontSize: 11, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4 }}>
          {showCropPicker ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </div>

      {/* Quick 1-Click Common Presets Bar */}
      {!showCropPicker && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {[
            'Paddy',
            'Wheat',
            'Chickpea / Gram',
            'Pigeon pea (Tur/Arhar)',
            'Soybean',
            'Cotton',
            'Uncultivated land',
            'Bare land',
          ].map(name => {
            const isSel = crop.toLowerCase().startsWith(name.toLowerCase().split(' ')[0]) || crop === name
            return (
              <button
                key={name}
                type="button"
                onClick={() => setCrop(name)}
                style={{
                  fontSize: 11,
                  padding: '3px 9px',
                  borderRadius: 14,
                  border: isSel ? '1px solid #16a34a' : '1px solid #dbe3d2',
                  background: isSel ? '#dcfce7' : '#fff',
                  color: isSel ? '#15803d' : '#475569',
                  fontWeight: isSel ? 700 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {isSel && <Check size={11} style={{ marginRight: 3 }} />}
                {name}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setShowCropPicker(true)}
            style={{
              fontSize: 11,
              padding: '3px 9px',
              borderRadius: 14,
              border: '1px dashed #94a3b8',
              background: '#f8fafc',
              color: '#334155',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            + Search / Custom
          </button>
        </div>
      )}

      {/* Full Expandable Crop Selector */}
      {showCropPicker && (
        <CropSelector
          selectedCrop={crop}
          onSelect={(selection) => {
            const chosen = typeof selection === 'string' ? selection : ('crop' in selection ? selection.crop.name : selection.custom)
            setCrop(chosen)
            setShowCropPicker(false)
          }}
          onClose={() => setShowCropPicker(false)}
        />
      )}
    </div>
    <div className="privacy-note"><ShieldCheck size={16}/>Saved on this device only. No account or key needed.</div>
    <button className="primary" type="submit"><Plus size={17}/>Add field &amp; review imagery</button>
  </form>
}
