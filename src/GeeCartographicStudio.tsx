import React, { useRef, useState, useMemo } from 'react'
import { Download, Layers, Sparkles } from 'lucide-react'
import type { FarmData, Scene } from './lib/seva'
import { farmRing, farmBBox } from './lib/seva'
import type { Auto } from './lib/geoai'
import type { Grid } from './lib/indicators'
import { rampColor } from './lib/raster'
import { useI18n } from './lib/i18n'

type Farm = FarmData & { id: string; name: string; crop?: string; rain?: number }

// Continuous Viridis color palette matching scientific publication standards
const VIRIDIS_HEX = ['#440154', '#482878', '#3e4a89', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725']

// Thematic Land Cover classes derived from real Sentinel-2 L2A spectral thresholds when unsupervised clusters are pending
const THEMATIC_CLASSES = [
  { id: 'dense_crop', name: 'Dense canopy (NDVI ≥ 0.55)', color: '#009e73' },
  { id: 'active_crop', name: 'Active crop (0.35–0.55)', color: '#cc79a7' },
  { id: 'sparse_cover', name: 'Sparse / emerging (0.20–0.35)', color: '#0072b2' },
  { id: 'bare_soil', name: 'Bare / fallow soil (< 0.20)', color: '#f0e442' },
  { id: 'water_wet', name: 'Surface water / saturated', color: '#56b4e9' },
]

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
}

export default function GeeCartographicStudio({
  farm,
  scene,
  g,
  auto,
}: {
  farm: Farm
  scene?: Scene
  g: Grid | null
  auto: Auto | null
}) {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<'suitability' | 'thematic'>('suitability')
  const [showSamplePoints, setShowSamplePoints] = useState(true)
  const [showInsets, setShowInsets] = useState(true)
  const [showLocatorGlobe] = useState(true)
  const [exporting, setExporting] = useState(false)

  const mapContainerRef = useRef<HTMLDivElement>(null)

  const ring = useMemo(() => farmRing(farm), [farm.id, farm.polygon, farm.lat, farm.lon, farm.area])
  const [w, s, e, n] = useMemo(() => farmBBox(farm), [farm.id, farm.polygon, farm.lat, farm.lon, farm.area])

  const pad = 0.26
  const dw = Math.max(1e-5, (e - w) * pad)
  const dh = Math.max(1e-5, (n - s) * pad)
  const bb = useMemo(() => [w - dw, s - dh, e + dw, n + dh] as [number, number, number, number], [w, s, e, n, dw, dh])
  const cos = Math.cos((((s + n) / 2) * Math.PI) / 180)
  const wm = Math.max(10, (bb[2] - bb[0]) * 111320 * cos)
  const hm = Math.max(10, (bb[3] - bb[1]) * 111320)
  const W = 1024
  const H = Math.max(640, Math.min(1280, Math.round(W * (hm / wm))))

  // Real Sentinel-2 interior pixel samples (zero synthetic PRNG points — Constitution Rule #3)
  const samplePoints = useMemo(() => {
    if (!g || !g.b['B08'] || !g.b['B04']) return []
    const validIndices: number[] = []
    for (let i = 0; i < g.w * g.h; i++) {
      if (g.inside[i] && g.ok[i]) validIndices.push(i)
    }
    if (validIndices.length === 0) return []
    const targetCount = Math.min(35, validIndices.length)
    const step = Math.max(1, Math.floor(validIndices.length / targetCount))
    const pts: { lon: number; lat: number; ndvi: number; id: number }[] = []
    for (let k = 0; k < validIndices.length && pts.length < targetCount; k += step) {
      const idx = validIndices[k]
      const gx = idx % g.w
      const gy = Math.floor(idx / g.w)
      const lon = g.bbox[0] + ((gx + 0.5) / g.w) * (g.bbox[2] - g.bbox[0])
      const lat = g.bbox[3] - ((gy + 0.5) / g.h) * (g.bbox[3] - g.bbox[1])
      const nir = g.b['B08'][idx]
      const red = g.b['B04'][idx]
      const ndvi = (nir - red) / (nir + red + 1e-9)
      if (Number.isFinite(ndvi)) {
        pts.push({ lon, lat, ndvi, id: pts.length + 1 })
      }
    }
    return pts
  }, [g])

  const sampleStats = useMemo(() => {
    if (samplePoints.length === 0) return null
    const sorted = [...samplePoints].sort((a, b) => a.ndvi - b.ndvi)
    const low = sorted[0]
    const high = sorted[sorted.length - 1]
    const median = sorted[Math.floor(sorted.length / 2)]
    return { low, high, median }
  }, [samplePoints])

  // Geographically registered continuous suitability surface (Bilinear Viridis from real B08 & B04)
  const suitabilitySurfaceUrl = useMemo(() => {
    if (!g || !g.b['B08'] || !g.b['B04']) return ''
    const outCanvas = document.createElement('canvas')
    outCanvas.width = W
    outCanvas.height = H
    const ctx = outCanvas.getContext('2d')
    if (!ctx) return ''

    const imgData = ctx.createImageData(W, H)
    const d = imgData.data

    const ndviArr = new Float32Array(g.w * g.h)
    for (let i = 0; i < g.w * g.h; i++) {
      const nir = g.b['B08'][i]
      const red = g.b['B04'][i]
      ndviArr[i] = (nir - red) / (nir + red + 1e-9)
    }

    const [gw, gs, ge, gn] = g.bbox
    const gLonSpan = Math.max(1e-9, ge - gw)
    const gLatSpan = Math.max(1e-9, gn - gs)

    for (let py = 0; py < H; py++) {
      const lat = bb[3] - (py / Math.max(1, H - 1)) * (bb[3] - bb[1])
      const sy = ((gn - lat) / gLatSpan) * (g.h - 1)
      if (sy < 0 || sy > g.h - 1) continue
      const y0 = Math.floor(sy)
      const y1 = Math.min(g.h - 1, y0 + 1)
      const fy = sy - y0
      const rowOffset = py * W * 4

      for (let px = 0; px < W; px++) {
        const lon = bb[0] + (px / Math.max(1, W - 1)) * (bb[2] - bb[0])
        const sx = ((lon - gw) / gLonSpan) * (g.w - 1)
        if (sx < 0 || sx > g.w - 1) continue
        const x0 = Math.floor(sx)
        const x1 = Math.min(g.w - 1, x0 + 1)
        const fx = sx - x0

        const i00 = y0 * g.w + x0
        const i10 = y0 * g.w + x1
        const i01 = y1 * g.w + x0
        const i11 = y1 * g.w + x1
        if (!g.ok[i00] && !g.ok[i10] && !g.ok[i01] && !g.ok[i11]) continue

        const v00 = ndviArr[i00]
        const v10 = ndviArr[i10]
        const v01 = ndviArr[i01]
        const v11 = ndviArr[i11]
        const raw = v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy
        const norm = Math.min(1, Math.max(0, (raw - 0.1) / 0.7))

        const [r, gVal, bVal] = rampColor(VIRIDIS_HEX, norm)
        const idx = rowOffset + px * 4
        d[idx] = r
        d[idx + 1] = gVal
        d[idx + 2] = bVal
        d[idx + 3] = 255
      }
    }

    ctx.putImageData(imgData, 0, 0)

    // Exact vector clipping to AOI boundary
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    ctx.beginPath()
    ring.forEach(([lon, lat], i) => {
      const pX = ((lon - bb[0]) / (bb[2] - bb[0])) * W
      const pY = ((bb[3] - lat) / (bb[3] - bb[1])) * H
      if (i === 0) ctx.moveTo(pX, pY)
      else ctx.lineTo(pX, pY)
    })
    ctx.closePath()
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.restore()

    return outCanvas.toDataURL('image/png')
  }, [g, W, H, bb, ring])

  // Real Sentinel-2 spectral thematic classification fallback when unsupervised GeoAI cluster image is not passed
  const thematicFallbackUrl = useMemo(() => {
    if (auto?.url || !g || !g.b['B08'] || !g.b['B04']) return ''
    const innerW = W - 28
    const innerH = H - 28
    const outCanvas = document.createElement('canvas')
    outCanvas.width = innerW
    outCanvas.height = innerH
    const ctx = outCanvas.getContext('2d')
    if (!ctx) return ''

    const imgData = ctx.createImageData(innerW, innerH)
    const d = imgData.data
    const [gw, gs, ge, gn] = g.bbox
    const gLonSpan = Math.max(1e-9, ge - gw)
    const gLatSpan = Math.max(1e-9, gn - gs)
    const hasGreen = Boolean(g.b['B03'])

    for (let py = 0; py < innerH; py++) {
      const lat = bb[3] - (py / Math.max(1, innerH - 1)) * (bb[3] - bb[1])
      const gy = Math.min(g.h - 1, Math.max(0, Math.round(((gn - lat) / gLatSpan) * (g.h - 1))))
      const rowOffset = py * innerW * 4
      for (let px = 0; px < innerW; px++) {
        const lon = bb[0] + (px / Math.max(1, innerW - 1)) * (bb[2] - bb[0])
        const gx = Math.min(g.w - 1, Math.max(0, Math.round(((lon - gw) / gLonSpan) * (g.w - 1))))
        const gi = gy * g.w + gx
        if (!g.ok[gi]) continue
        const nir = g.b['B08'][gi]
        const red = g.b['B04'][gi]
        const green = hasGreen ? g.b['B03'][gi] : red
        const ndvi = (nir - red) / (nir + red + 1e-9)
        const ndwi = (green - nir) / (green + nir + 1e-9)

        let hex = THEMATIC_CLASSES[3].color
        if (ndwi > 0.12) hex = THEMATIC_CLASSES[4].color
        else if (ndvi >= 0.55) hex = THEMATIC_CLASSES[0].color
        else if (ndvi >= 0.35) hex = THEMATIC_CLASSES[1].color
        else if (ndvi >= 0.20) hex = THEMATIC_CLASSES[2].color

        const [r, gVal, bVal] = hexToRgb(hex)
        const idx = rowOffset + px * 4
        d[idx] = r
        d[idx + 1] = gVal
        d[idx + 2] = bVal
        d[idx + 3] = 255
      }
    }

    ctx.putImageData(imgData, 0, 0)
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    ctx.beginPath()
    ring.forEach(([lon, lat], i) => {
      const pX = ((lon - bb[0]) / (bb[2] - bb[0])) * innerW
      const pY = ((bb[3] - lat) / (bb[3] - bb[1])) * innerH
      if (i === 0) ctx.moveTo(pX, pY)
      else ctx.lineTo(pX, pY)
    })
    ctx.closePath()
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.restore()
    return outCanvas.toDataURL('image/png')
  }, [auto?.url, g, W, H, bb, ring])

  // Project g.bbox inside the Thematic Neatline (14..W-14, 14..H-14) so auto.url aligns 1:1 with the polygon contour
  const autoRect = useMemo(() => {
    const [gw, gs, ge, gn] = g?.bbox || [w, s, e, n]
    const innerW = W - 28
    const innerH = H - 28
    return {
      x: 14 + ((gw - bb[0]) / (bb[2] - bb[0])) * innerW,
      y: 14 + ((bb[3] - gn) / (bb[3] - bb[1])) * innerH,
      width: ((ge - gw) / (bb[2] - bb[0])) * innerW,
      height: ((gn - gs) / (bb[3] - bb[1])) * innerH,
    }
  }, [g?.bbox, w, s, e, n, W, H, bb])

  // Scale bar calculation
  const targetM = wm / 5
  const niceDistM = targetM >= 1000 ? Math.round(targetM / 500) * 500 : Math.max(50, Math.round(targetM / 50) * 50)

  const thematicClasses = useMemo(() => {
    if (auto?.clusters && auto.clusters.length > 0) {
      return auto.clusters.map((cls, idx) => ({
        id: String(cls.id || idx),
        name: cls.name || `Zone ${idx + 1}`,
        color: cls.color || '#15803d',
      }))
    }
    return THEMATIC_CLASSES
  }, [auto?.clusters])

  const thematicTitle = `${(farm.name || 'STUDY AOI').toUpperCase()} · THEMATIC MAP`
  const thematicTitleWidth = Math.min(W - 120, Math.max(270, Math.round(thematicTitle.length * 8.6 + 34)))
  const thematicLegendHeight = 46 + thematicClasses.length * 26 + 14
  const thematicLegendWidth = Math.min(310, Math.max(215, Math.max(...thematicClasses.map(c => c.name.length)) * 7 + 68))

  const handleExportPng = () => {
    if (!mapContainerRef.current) return
    setExporting(true)
    const svgEl = mapContainerRef.current.querySelector('svg')
    if (!svgEl) {
      setExporting(false)
      return
    }

    const serializer = new XMLSerializer()
    const svgStr = serializer.serializeToString(svgEl)
    const img = new Image()
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
    const urlApi = window.URL || window.webkitURL
    const blobURL = urlApi.createObjectURL(svgBlob)

    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1920
      canvas.height = Math.round(1920 * (H / W))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      urlApi.revokeObjectURL(blobURL)

      const pngUrl = canvas.toDataURL('image/png')
      const a = document.createElement('a')
      a.download = `${(farm.name || 'aoi').toLowerCase().replace(/\W+/g, '-')}-publication-map.png`
      a.href = pngUrl
      a.click()
      setExporting(false)
    }
    img.onerror = () => {
      urlApi.revokeObjectURL(blobURL)
      setExporting(false)
    }
    img.src = blobURL
  }

  return (
    <div style={{ marginTop: 14 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          background: '#ffffff',
          padding: '12px 16px',
          border: '1px solid #cbd5e1',
          borderRadius: 10,
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
          marginBottom: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {t('carto.layoutLabel', 'Publication Map Layout:')}
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('suitability')}
            style={{
              padding: '6px 13px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: activeTab === 'suitability' ? '#15803d' : '#f8fafc',
              color: activeTab === 'suitability' ? '#ffffff' : '#334155',
              border: activeTab === 'suitability' ? '1px solid #15803d' : '1px solid #cbd5e1',
            }}
          >
            <Sparkles size={14} />
            <span>{t('carto.suitabilityTab', 'Canopy Suitability Surface')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('thematic')}
            style={{
              padding: '6px 13px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: activeTab === 'thematic' ? '#0369a1' : '#f8fafc',
              color: activeTab === 'thematic' ? '#ffffff' : '#334155',
              border: activeTab === 'thematic' ? '1px solid #0369a1' : '1px solid #cbd5e1',
            }}
          >
            <Layers size={14} />
            <span>{t('carto.thematicTab', 'Thematic Land Use Classification (Publication Neatline)')}</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {activeTab === 'suitability' && (
            <>
              <button
                type="button"
                onClick={() => setShowSamplePoints(v => !v)}
                style={{
                  padding: '5px 9px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: showSamplePoints ? '#fef2f2' : '#ffffff',
                  color: showSamplePoints ? '#991b1b' : '#64748b',
                  border: '1px solid #fca5a5',
                }}
              >
                ● {t('carto.pixelSamples', 'Pixel Samples')} ({showSamplePoints ? 'On' : 'Off'})
              </button>
              <button
                type="button"
                onClick={() => setShowInsets(v => !v)}
                style={{
                  padding: '5px 9px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: showInsets ? '#eff6ff' : '#ffffff',
                  color: showInsets ? '#1e40af' : '#64748b',
                  border: '1px solid #93c5fd',
                }}
              >
                🔲 {t('carto.quantilesBox', 'Quantile Summary')} ({showInsets ? 'On' : 'Off'})
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportPng}
            disabled={exporting || !g}
            style={{
              padding: '6px 12px',
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: exporting || !g ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              opacity: !g ? 0.55 : 1,
              boxShadow: '0 2px 5px rgba(0,0,0,0.15)',
            }}
          >
            <Download size={13} />
            <span>{exporting ? t('carto.rendering', 'Rendering...') : t('carto.exportPng', 'Export High-Res PNG')}</span>
          </button>
        </div>
      </div>

      <div
        ref={mapContainerRef}
        style={{
          background: '#ffffff',
          padding: 24,
          borderRadius: 12,
          border: '1px solid #cbd5e1',
          boxShadow: '0 4px 20px rgba(0,0,0,0.06)',
          maxWidth: 1100,
          margin: '0 auto',
        }}
      >
        {!g ? (
          <div style={{ padding: '48px 24px', textAlign: 'center', color: '#334155', background: '#f8fafc', borderRadius: 10, border: '1px dashed #cbd5e1' }}>
            <strong style={{ display: 'block', fontSize: 15, color: '#0f172a', marginBottom: 6 }}>
              {t('carto.awaitingGridTitle', 'Data unavailable — awaiting live Sentinel-2 reflectance grid')}
            </strong>
            <span style={{ fontSize: 13 }}>
              {t('carto.awaitingGridBody', 'Select or delineate an Area of Interest with a valid Sentinel-2 L2A pass to render publication cartography.')}
            </span>
          </div>
        ) : activeTab === 'suitability' ? (
          <div style={{ position: 'relative', width: '100%', aspectRatio: `${W} / ${H}`, background: '#ffffff', overflow: 'hidden' }}>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: '100%', display: 'block' }}>
              <defs>
                <linearGradient id="suitabilityGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  {VIRIDIS_HEX.map((col, idx) => (
                    <stop key={col} offset={`${(idx / (VIRIDIS_HEX.length - 1)) * 100}%`} stopColor={col} />
                  ))}
                </linearGradient>
                <filter id="cartoShadow" x="-10%" y="-10%" width="130%" height="130%">
                  <feDropShadow dx="2" dy="3" stdDeviation="4" floodOpacity="0.3" />
                </filter>
              </defs>

              <rect x="6" y="6" width={W - 12} height={H - 12} fill="#f8fafc" stroke="#0f172a" strokeWidth="2" />

              {suitabilitySurfaceUrl && (
                <image href={suitabilitySurfaceUrl} x="0" y="0" width={W} height={H} preserveAspectRatio="none" />
              )}

              <polygon
                points={ring.map(([lon, lat]) => `${((lon - bb[0]) / (bb[2] - bb[0])) * W},${((bb[3] - lat) / (bb[3] - bb[1])) * H}`).join(' ')}
                fill="none"
                stroke="#0f172a"
                strokeWidth="2.4"
                strokeLinejoin="round"
                filter="url(#cartoShadow)"
              />

              {showSamplePoints &&
                samplePoints.map(pt => {
                  const px = ((pt.lon - bb[0]) / (bb[2] - bb[0])) * W
                  const py = ((bb[3] - pt.lat) / (bb[3] - bb[1])) * H
                  return (
                    <circle
                      key={pt.id}
                      cx={px}
                      cy={py}
                      r="4.2"
                      fill="#b91c1c"
                      stroke="#ffffff"
                      strokeWidth="1.3"
                    />
                  )
                })}

              {showLocatorGlobe && (
                <g transform="translate(24, 24)">
                  <rect x="0" y="0" width="220" height="64" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                  <text x="12" y="22" fontSize="12" fontWeight="800" fill="#0f172a">
                    {(farm.name || 'STUDY AOI').slice(0, 24).toUpperCase()}
                  </text>
                  <text x="12" y="39" fontSize="10.5" fontWeight="600" fill="#334155">
                    {farm.lat.toFixed(4)}° N, {farm.lon.toFixed(4)}° E · {(farm.area || 0).toFixed(2)} ha
                  </text>
                  <text x="12" y="54" fontSize="9.5" fontWeight="600" fill="#15803d">
                    Pass: {scene?.datetime ? scene.datetime.slice(0, 10) : 'Live Sentinel-2 L2A'}
                  </text>
                </g>
              )}

              <g transform={`translate(${W - 180}, 24)`}>
                <rect x="0" y="0" width="156" height="60" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                <text x="78" y="22" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#0f172a">
                  {(farm.crop ? farm.crop.toUpperCase() : 'CANOPY VIGOR').slice(0, 18)}
                </text>
                <text x="78" y="38" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#475569">
                  Sentinel-2 L2A (B08/B04)
                </text>
                <text x="78" y="51" textAnchor="middle" fontSize="9" fontWeight="700" fill="#15803d">
                  {samplePoints.length} interior pixels sampled
                </text>
              </g>

              {showInsets && sampleStats && (
                <g transform={`translate(${W - 255}, ${H - 172})`}>
                  <rect x="0" y="0" width="231" height="148" fill="#ffffff" stroke="#0f172a" strokeWidth="1.6" />
                  <text x="14" y="22" fontSize="11.5" fontWeight="800" fill="#0f172a">
                    Observed NDVI Distribution
                  </text>
                  <text x="14" y="46" fontSize="10.5" fontWeight="600" fill="#15803d">
                    Peak pixel: NDVI {sampleStats.high.ndvi.toFixed(3)}
                  </text>
                  <text x="14" y="64" fontSize="9.5" fill="#475569">
                    ({sampleStats.high.lat.toFixed(4)}°, {sampleStats.high.lon.toFixed(4)}°)
                  </text>
                  <text x="14" y="88" fontSize="10.5" fontWeight="600" fill="#0f172a">
                    Median pixel: NDVI {sampleStats.median.ndvi.toFixed(3)}
                  </text>
                  <text x="14" y="112" fontSize="10.5" fontWeight="600" fill="#b45309">
                    Lowest pixel: NDVI {sampleStats.low.ndvi.toFixed(3)}
                  </text>
                  <text x="14" y="130" fontSize="9.5" fill="#475569">
                    ({sampleStats.low.lat.toFixed(4)}°, {sampleStats.low.lon.toFixed(4)}°)
                  </text>
                </g>
              )}

              <g transform={`translate(24, ${H - 148})`}>
                <rect x="0" y="0" width="286" height="124" fill="#ffffff" stroke="#0f172a" strokeWidth="1.6" />
                <circle cx="22" cy="24" r="5.5" fill="#b91c1c" stroke="#ffffff" strokeWidth="1.3" />
                <text x="36" y="28" fontSize="11.5" fontWeight="700" fill="#0f172a">
                  Sampled Sentinel-2 pixels (n = {samplePoints.length})
                </text>
                <text x="14" y="56" fontSize="11.5" fontWeight="700" fill="#0f172a">
                  Canopy Vigor Surface (NDVI 0.10 – 0.80)
                </text>
                <rect x="14" y="68" width="258" height="16" fill="url(#suitabilityGradient)" stroke="#0f172a" strokeWidth="1" />
                <text x="14" y="102" fontSize="10.5" fontWeight="700" fill="#0f172a">0.10 (Low)</text>
                <text x="143" y="102" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0f172a">0.45 (Mod)</text>
                <text x="272" y="102" textAnchor="end" fontSize="10.5" fontWeight="700" fill="#0f172a">0.80 (High)</text>
              </g>

              <g transform={`translate(${Math.round(W * 0.37)}, ${H - 64})`}>
                <rect x="-12" y="-24" width="228" height="44" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
                <text x="0" y="-8" fontSize="10.5" fontWeight="700" fill="#0f172a">0</text>
                <text x="50" y="-8" fontSize="10.5" fontWeight="700" fill="#0f172a">{Math.round(niceDistM / 3)}</text>
                <text x="100" y="-8" fontSize="10.5" fontWeight="700" fill="#0f172a">{Math.round((niceDistM * 2) / 3)}</text>
                <text x="150" y="-8" fontSize="10.5" fontWeight="700" fill="#0f172a">{niceDistM} m</text>
                <rect x="0" y="0" width="50" height="8" fill="#0f172a" stroke="#0f172a" strokeWidth="1" />
                <rect x="50" y="0" width="50" height="8" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
                <rect x="100" y="0" width="50" height="8" fill="#0f172a" stroke="#0f172a" strokeWidth="1" />
                <rect x="150" y="0" width="50" height="8" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
              </g>

              <g transform={`translate(${W - 56}, ${H - 222})`}>
                <rect x="-18" y="-22" width="36" height="54" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
                <polygon points="0,0 7,24 0,18 -7,24" fill="#0f172a" stroke="#0f172a" strokeWidth="1" />
                <polygon points="0,0 -7,24 0,18" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
                <text x="0" y="-6" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0f172a">N</text>
              </g>
            </svg>
          </div>
        ) : (
          <div style={{ position: 'relative', width: '100%', aspectRatio: `${W} / ${H}`, background: '#ffffff', overflow: 'hidden' }}>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: '100%', display: 'block' }}>
              <rect x="6" y="6" width={W - 12} height={H - 12} fill="none" stroke="#000000" strokeWidth="2.5" />
              <rect x="12" y="12" width={W - 24} height={H - 24} fill="#f8fafc" stroke="#000000" strokeWidth="1.2" />

              {auto?.url ? (
                <image
                  href={auto.url}
                  x={autoRect.x}
                  y={autoRect.y}
                  width={autoRect.width}
                  height={autoRect.height}
                  preserveAspectRatio="none"
                />
              ) : thematicFallbackUrl ? (
                <image
                  href={thematicFallbackUrl}
                  x="14"
                  y="14"
                  width={W - 28}
                  height={H - 28}
                  preserveAspectRatio="none"
                />
              ) : null}

              <polygon
                points={ring.map(([lon, lat]) => `${((lon - bb[0]) / (bb[2] - bb[0])) * (W - 28) + 14},${((bb[3] - lat) / (bb[3] - bb[1])) * (H - 28) + 14}`).join(' ')}
                fill="none"
                stroke="#000000"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />

              <g transform={`translate(28, ${H - thematicLegendHeight - 28})`}>
                <rect x="0" y="0" width={thematicLegendWidth} height={thematicLegendHeight} fill="#ffffff" stroke="#000000" strokeWidth="1.6" />
                <text x="14" y="24" fontSize="12.5" fontWeight="800" fill="#000000">
                  Spectral Land Cover Classes
                </text>

                {thematicClasses.map((cls, idx) => {
                  const yPos = 42 + idx * 26
                  return (
                    <g key={cls.id} transform={`translate(14, ${yPos})`}>
                      <rect x="0" y="0" width="26" height="15" fill={cls.color} stroke="#000000" strokeWidth="0.9" />
                      <text x="36" y="12" fontSize="11" fontWeight="600" fill="#0f172a">
                        {cls.name}
                      </text>
                    </g>
                  )
                })}
              </g>

              <g transform={`translate(${W - 224}, ${H - 134})`}>
                <rect x="0" y="0" width="196" height="106" fill="#ffffff" stroke="#000000" strokeWidth="1.6" />
                <text x="12" y="22" fontSize="11" fontWeight="800" fill="#0f172a">
                  AOI Geodetic Metadata
                </text>
                <text x="12" y="42" fontSize="10" fontWeight="600" fill="#334155">
                  Centroid: {farm.lat.toFixed(4)}°, {farm.lon.toFixed(4)}°
                </text>
                <text x="12" y="60" fontSize="10" fontWeight="600" fill="#334155">
                  Area: {(farm.area || 0).toFixed(2)} ha · CRS: EPSG:4326
                </text>
                <text x="12" y="78" fontSize="10" fontWeight="600" fill="#15803d">
                  Scene: {scene?.datetime ? scene.datetime.slice(0, 10) : 'Live L2A'}
                </text>
                <text x="12" y="94" fontSize="9.5" fill="#475569">
                  Cloud: {scene?.cloud !== undefined ? `${scene.cloud.toFixed(1)}%` : 'SCL Masked'}
                </text>
              </g>

              <g transform="translate(28, 28)">
                <rect x="0" y="0" width={thematicTitleWidth} height="42" fill="#ffffff" stroke="#000000" strokeWidth="1.6" />
                <text x="14" y="26" fontSize="13" fontWeight="800" fill="#000000">
                  {thematicTitle}
                </text>
              </g>

              <g transform={`translate(${Math.round(W * 0.43)}, ${H - 56})`}>
                <rect x="-10" y="-20" width="144" height="36" fill="#ffffff" stroke="#000000" strokeWidth="1.2" />
                <rect x="0" y="0" width="60" height="6" fill="#000000" />
                <rect x="60" y="0" width="60" height="6" fill="#ffffff" stroke="#000000" strokeWidth="0.9" />
                <text x="0" y="-5" fontSize="10" fontWeight="700" fill="#000000">0</text>
                <text x="60" y="-5" fontSize="10" fontWeight="700" fill="#000000">{Math.round(niceDistM / 2)}</text>
                <text x="120" y="-5" textAnchor="end" fontSize="10" fontWeight="700" fill="#000000">{niceDistM} m</text>
              </g>

              <g transform={`translate(${W - 52}, 48)`}>
                <rect x="-16" y="-18" width="32" height="48" fill="#ffffff" stroke="#000000" strokeWidth="1.2" />
                <polygon points="0,0 6,22 0,16 -6,22" fill="#000000" stroke="#000000" strokeWidth="1" />
                <polygon points="0,0 -6,22 0,16" fill="#ffffff" stroke="#000000" strokeWidth="1" />
                <text x="0" y="-4" textAnchor="middle" fontSize="12" fontWeight="800" fill="#000000">N</text>
              </g>
            </svg>
          </div>
        )}
      </div>

      <div
        style={{
          maxWidth: 1100,
          margin: '12px auto 0',
          padding: '10px 14px',
          background: '#f8fafc',
          borderRadius: 8,
          border: '1px solid #e2e8f0',
          fontSize: 11.5,
          color: '#475569',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div>
          <b>{t('carto.sourceLabel', 'Source:')}</b> ESA Copernicus Sentinel-2 L2A Surface Reflectance (Microsoft Planetary Computer / Google Earth Engine)
        </div>
        <div>
          <b>{t('carto.scaleLabel', 'Spatial Scale:')}</b> 10 m GSD · <b>{t('carto.maskLabel', 'Masking:')}</b> SCL Cloud &amp; AOI Clipped
        </div>
      </div>
    </div>
  )
}
