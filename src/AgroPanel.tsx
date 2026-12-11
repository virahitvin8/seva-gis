import LogoLoader from './LogoLoader'
import { useEffect, useState } from 'react'
import { ChevronDown, CloudSun, Mountain, RefreshCw, Satellite, Shovel, Thermometer } from 'lucide-react'
import SourceNote, { type SourceKey } from './SourceNote'
import { fetchSoil, fetchWeather, soilParams, soilWaterParams, weatherParams, kidFriendlyIndicator, type Param, type Soil, type Weather } from './lib/agro'
import { useI18n } from './lib/i18n'
import { INDICATORS } from './lib/indicators'
import { ScaleBox, spectralIds } from './Scale'
import { loadDem, farmBBox, farmRing, type FarmData } from './lib/seva'
import { createGeoTiffBlob } from './lib/geoTiffWriter'

type Props = { farm: FarmData & { id: string; name: string } }
type Remote<T> = { key: string; data?: T; error?: string }

import InsightPlayingCardModal, { type InsightCardData } from './InsightPlayingCardModal'

function Section({
  title,
  sub,
  icon: Icon,
  items,
  empty,
  error,
  src = ['s2'],
  onRefresh,
  onCardClick,
  essentialLimit,
}: {
  src?: SourceKey[]
  title: string
  sub: string
  icon: typeof CloudSun
  items?: Param[]
  empty: string
  error?: string
  onRefresh?: () => void
  onCardClick?: (p: Param, category: string) => void
  essentialLimit?: number
}) {
  const { t } = useI18n()
  const [spinning, setSpinning] = useState(false)
  const [showMeta, setShowMeta] = useState(false)
  const [showMore, setShowMore] = useState(false)

  const handleRefresh = () => {
    setSpinning(true)
    setTimeout(() => setSpinning(false), 800)
    onRefresh?.()
  }

  const visibleItems = (items && essentialLimit && !showMore)
    ? items.slice(0, essentialLimit)
    : items
  const hiddenCount = (items && essentialLimit) ? Math.max(0, items.length - essentialLimit) : 0

  return (
    <section className="ag-card">
      <div className="ag-head" onClick={() => setShowMeta(v => !v)} style={{ cursor: 'pointer' }} title="Click heading to inspect data source, resolution, and method">
        <Icon size={17}/>
        <h3>{title}</h3>
        <small>{sub}</small>
        <ChevronDown size={14} style={{ transform: showMeta ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', marginLeft: 'auto', color: '#94a3b8' }} />
        {onRefresh && <button className={`box-refresh-btn ${spinning ? 'spinning' : ''}`} title={`Refresh ${title}`} onClick={(e) => { e.stopPropagation(); handleRefresh() }}><RefreshCw size={13}/></button>}
      </div>
      {showMeta && (
        <div style={{ padding: '6px 10px', fontSize: '10.5px', background: 'rgba(255,255,255,0.06)', borderRadius: '6px', marginBottom: '8px', color: '#cbd5e1', lineHeight: 1.4 }}>
          <b>Data Source &amp; Resolution:</b> {src.map(s => s === 'soil' ? 'ISRIC SoilGrids 2.0 (250m global digital soil map)' : s === 'dem' ? 'Copernicus DEM GLO-30 (30m native elevation DSM)' : s === 'weather' ? 'Open-Meteo Numerical Weather Prediction grid' : 'Sentinel-2 L2A Multispectral (10m/20m)').join(' · ')}
        </div>
      )}
      {error ? (
        <div
          role="alert"
          style={{
            background: '#ffffff',
            color: '#0f172a',
            border: '1px solid #fecaca',
            borderRadius: 10,
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong style={{ display: 'block', fontSize: 13.5, color: '#991b1b' }}>
              {t('common.dataUnavailable', 'Data unavailable')}
            </strong>
            <span style={{ fontSize: 12, color: '#334155' }}>{error}</span>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={handleRefresh}
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                border: '1px solid #dc2626',
                background: '#fef2f2',
                color: '#991b1b',
                fontWeight: 700,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {t('common.retry', 'Retry')}
            </button>
          )}
        </div>
      ) : visibleItems ? (
        <>
          <div className="ag-grid">
            {visibleItems.map(p => (
              <div key={p.label} className={`ag-item ${p.tone}`} onClick={() => onCardClick?.(p, title)} style={{ cursor: 'pointer' }} title="Click to view full insight card & scientific analysis">
                <span>{p.label}</span>
                <b>{p.value}</b>
              </div>
            ))}
          </div>
          {essentialLimit && hiddenCount > 0 && (
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <button
                type="button"
                onClick={() => setShowMore(v => !v)}
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '4px 12px',
                  borderRadius: '6px',
                  background: showMore ? 'rgba(255,255,255,0.08)' : 'rgba(16, 185, 129, 0.12)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#10b981',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'all 0.15s ease'
                }}
              >
                {showMore ? `▴ ${t('agro.showEssential', 'Show Essential Only')}` : `▾ ${t('agro.moreDetails', 'More details')} (${hiddenCount})`}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="ag-empty">
          {/^Loading/.test(empty) ? <LogoLoader text={empty}/> : /fail|error|unavailable|could not/i.test(empty) ? <LogoLoader state="error" text={empty}/> : empty}
        </div>
      )}
      <SourceNote of={src}/>
    </section>
  )
}

export default function AgroPanel({ farm }: Props) {
  const { t } = useI18n()
  const key = `${farm.id}:${farm.lat}:${farm.lon}`
  const [weather, setWeather] = useState<Remote<Weather>>({ key: '' })
  const [soil, setSoil] = useState<Remote<Soil>>({ key: '' })
  useEffect(() => {
    let dead = false
    setWeather({ key })
    setSoil({ key })
    fetchWeather(farm.lat, farm.lon)
      .then(data => { if (!dead) setWeather({ key, data }) })
      .catch((e: unknown) => {
        if (!dead) setWeather({ key, error: e instanceof Error ? e.message : 'Open-Meteo weather unavailable.' })
      })
    fetchSoil(farm.lat, farm.lon)
      .then(data => { if (!dead) setSoil({ key, data }) })
      .catch((e: unknown) => {
        if (!dead) setSoil({ key, error: e instanceof Error ? e.message : 'ISRIC SoilGrids unavailable.' })
      })
    return () => { dead = true }
  }, [key, farm.lat, farm.lon])
  const w = weather.key === key ? weather : undefined, s = soil.key === key ? soil : undefined
  const a = farm.analysis
  const spectral: Param[] | undefined = a?.means && INDICATORS.filter(i => i.source === 'S2' && i.ramp && a.means![i.id] !== undefined).map(i => {
    const v = a.means![i.id]
    const kf = kidFriendlyIndicator(i.id, v, a.stressPct, t)
    return { label: kf.label, value: v.toFixed(2), note: kf.note, tone: kf.tone }
  })
  const terrain: Param[] | undefined = a && a.slopeDeg !== undefined ? [
    {
      label: t('agro.terrainElevLabel', 'Elevation above sea level'),
      value: `${a.elevMean?.toFixed(0)} m`,
      note: `Copernicus GLO-30 DEM (~${a.elevMean?.toFixed(0)} m above sea level).`,
      tone: 'neutral'
    },
    {
      label: t('agro.terrainSlopeLabel', 'Field slope / tilt'),
      value: `${a.slopeDeg.toFixed(1)}° (${a.slopePct?.toFixed(1)}%)`,
      note: (a.slopePct ?? 0) > 8
        ? `${a.slopePct?.toFixed(1)}% grade — inspect runoff channels after rain.`
        : `${a.slopePct?.toFixed(1)}% gentle-to-level grade.`,
      tone: (a.slopePct ?? 0) > 8 || (a.slopePct ?? 0) < 1 ? 'warn' : 'neutral'
    },
  ] : undefined

  const refreshWeather = () => {
    setWeather({ key })
    return fetchWeather(farm.lat, farm.lon, true)
      .then(data => setWeather({ key, data }))
      .catch((e: unknown) => {
        setWeather({ key, error: e instanceof Error ? e.message : 'Open-Meteo weather unavailable.' })
      })
  }
  const refreshSoil = () => {
    setSoil({ key })
    return fetchSoil(farm.lat, farm.lon, true)
      .then(data => setSoil({ key, data }))
      .catch((e: unknown) => {
        setSoil({ key, error: e instanceof Error ? e.message : 'ISRIC SoilGrids unavailable.' })
      })
  }
  const refreshDem = () => loadDem(farm).then(() => {})

  const [activeCard, setActiveCard] = useState<InsightCardData | null>(null)

  const handleCardClick = (p: Param, category: string) => {
    const isSpectral = category.includes('spectral') || category.includes('indices')
    const isWeather = category.includes('Weather')
    const isSoilWater = category.includes('water')
    const isSoilProp = category.includes('properties')
    const isTerrain = category.includes('Terrain')

    const cardCat: InsightCardData['category'] = isSpectral ? 'Spectral Index' : isWeather ? 'Weather & Atmosphere' : isSoilWater ? 'Soil Water' : isSoilProp ? 'Soil Property' : isTerrain ? 'Terrain' : 'Hydrology'

    let acronym = p.label.match(/\b([A-Z0-9]{2,6})\b/)?.[1]
    if (!acronym && isSpectral) acronym = p.label.slice(0, 4).toUpperCase()

    let formula = ''
    let thresholds = 'Favourable · Balanced for crop'
    let highImpact = 'Indicates elevated signal. Check if due to dense canopy, high biomass, or excess moisture.'
    let lowImpact = 'Indicates lower signal. Check for potential moisture or nutrient deficit.'
    let actionRecommendation = 'Ground-truth this zone on foot; review time series to check persistence.'

    if (p.label.toLowerCase().includes('ndvi')) {
      formula = 'NDVI = (B8_NIR - B4_Red) / (B8_NIR + B4_Red)'
      thresholds = '≥ 0.50 Vigorous | 0.30–0.50 Moderate | < 0.30 Stressed'
      highImpact = 'Dense green canopy with high photosynthetic chlorophyll absorption.'
      lowImpact = 'Sparse canopy, bare soil, or crop under severe biotic/abiotic stress.'
      actionRecommendation = 'If < 0.30 persists across passes, scout for moisture deficit, nitrogen deficiency, or disease hotspots.'
    } else if (p.label.toLowerCase().includes('msi') || p.label.toLowerCase().includes('leaf moisture') || p.label.toLowerCase().includes('moisture stress')) {
      formula = 'MSI = B11_SWIR / B8_NIR'
      thresholds = '< 0.80 Well-Hydrated | 0.80–1.20 Moderate | > 1.20 Water Stressed'
      highImpact = 'Leaves are severely dehydrated; shortwave-infrared reflectance increases.'
      lowImpact = 'Optimal leaf turgor and cell hydration; healthy cellular transpiration.'
      actionRecommendation = 'If MSI > 1.20, schedule priority irrigation within 24–48 hours to avert permanent wilting.'
    } else if (p.label.toLowerCase().includes('ndmi') || p.label.toLowerCase().includes('canopy water')) {
      formula = 'NDMI = (B8_NIR - B11_SWIR) / (B8_NIR + B11_SWIR)'
      thresholds = '> 0.20 Well Hydrated | 0.00–0.20 Moderate | < 0.00 Water Deficit'
      highImpact = 'Canopy is thoroughly hydrated and actively transpiring.'
      lowImpact = 'Crop water deficit; canopy begins stomatal closure.'
      actionRecommendation = 'Cross-reference with soil moisture model and schedule irrigation.'
    } else if (p.label.toLowerCase().includes('ndre') || p.label.toLowerCase().includes('chlorophyll')) {
      formula = 'NDRE = (B8_NIR - B5_RedEdge) / (B8_NIR + B5_RedEdge)'
      thresholds = '> 0.35 High Chlorophyll | 0.20–0.35 Moderate | < 0.20 Nitrogen Deficient'
      highImpact = 'High chlorophyll density in mid-to-late growth stages.'
      lowImpact = 'Nitrogen starvation or root-zone chlorosis.'
      actionRecommendation = 'Target variable-rate nitrogen or foliar urea top-dressing in low-scoring zones.'
    } else if (p.label.toLowerCase().includes('soil moisture') || p.label.toLowerCase().includes('moisture')) {
      thresholds = 'Optimal: 25%–38% | Wilting: < 15% | Saturation: > 42%'
      highImpact = 'Excessive water; risks root hypoxia, damping off, and nutrient leaching.'
      lowImpact = 'Moisture deficit; roots unable to extract capillary water; immediate irrigation needed.'
      actionRecommendation = 'Match irrigation volumes to crop evapotranspiration (ETc).'
    }

    setActiveCard({
      title: p.label,
      acronym,
      value: p.value,
      status: p.tone === 'good' ? 'good' : p.tone === 'warn' ? 'warn' : p.tone === 'bad' ? 'bad' : 'neutral',
      category: cardCat,
      formula,
      thresholds,
      meaning: p.note,
      highImpact,
      lowImpact,
      actionRecommendation
    })
  }

  const handleDownloadGeoTiff = (card: InsightCardData) => {
    try {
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
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${farm.name.replace(/\W+/g, '_')}_${card.acronym || 'PARAM'}_GeoTIFF.tif`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    } catch (err) {
      console.warn('GeoTIFF download error:', err)
    }
  }

  return <section className="ag-wrap">
    <div className="intelligence-heading"><h2>{t('agro.heading', 'Agronomy parameters')} <span>{t('agro.subheading', 'Sentinel-2 · Open-Meteo (Past, Live & 7d Forecast) · SoilGrids · Copernicus DEM')}</span></h2></div>
    <div className="ag-cols">
      <Section title={t('agro.secSpectral', 'Crop & spectral indices')} sub={a ? `${t('agro.farmMean', 'Farm mean')} · ${new Date(a.scene.datetime).toLocaleDateString()}` : t('agro.waitingScene', 'waiting for scene')} icon={Satellite} items={spectral} empty={t('agro.emptySpectral', 'Refresh to compute vegetation, water and soil indices from Sentinel-2.')} onRefresh={() => { window.dispatchEvent(new CustomEvent('seva-refresh-spectral')) }} onCardClick={handleCardClick} />
      <Section title={t('agro.secWeather', 'Weather & atmosphere')} sub={w?.error ? t('common.dataUnavailable', 'Data unavailable') : t('agro.weatherSub', 'Open-Meteo · Past, Live & Forecast')} icon={CloudSun} items={w?.data && weatherParams(w.data, t)} error={w?.error} empty={t('agro.loadingWeather', 'Loading weather…')} src={['weather']} onRefresh={refreshWeather} onCardClick={handleCardClick} essentialLimit={7}/>
      <Section title={t('agro.secSoilWater', 'Soil water & temperature')} sub={w?.error ? t('common.dataUnavailable', 'Data unavailable') : t('agro.modelDepthSub', 'Modelled by depth')} icon={Thermometer} items={w?.data && soilWaterParams(w.data, t)} error={w?.error} empty={t('agro.loadingSoilWater', 'Loading soil moisture…')} src={['weather', 'model']} onRefresh={refreshWeather} onCardClick={handleCardClick} essentialLimit={4}/>
      <Section title={t('agro.secSoilProps', 'Soil properties')} sub={s?.error ? t('common.dataUnavailable', 'Data unavailable') : t('agro.soilGridsSub', 'SoilGrids 250 m, 0-5 cm')} icon={Shovel} items={s?.data && soilParams(s.data, t)} error={s?.error} empty={t('agro.loadingSoil', 'Loading soil data…')} src={['soil']} onRefresh={refreshSoil} onCardClick={handleCardClick}/>
      <Section title={t('agro.secTerrain', 'Terrain')} sub={t('agro.terrainSub', 'Farm DEM statistics')} icon={Mountain} items={terrain} empty={t('agro.emptyTerrain', 'Elevation loads with the satellite analysis.')} src={['dem']} onRefresh={refreshDem} onCardClick={handleCardClick}/>
    </div>
    <details className="sc-guide"><summary>{t('agro.lookForSummary', 'What to look for on your farm')}</summary><div className="sc-grid">{spectralIds.map(id => <ScaleBox key={id} id={id} compact/>)}</div></details>
    <div className="ag-key"><span><i className="good"/>{t('agro.keyGood', 'Favourable')}</span><span><i className="warn"/>{t('agro.keyWarn', 'Watch')}</span><span><i className="bad"/>{t('agro.keyBad', 'Act or risk')}</span><span><i/>{t('agro.keyInfo', 'Information only')}</span> {t('agro.keyNote', 'Card edge colour shows the status of each value.')}</div>
    <small className="ag-note">{t('agro.disclaimer', 'Weather, soil water, and soil properties are broad-area estimates, not readings from your field. Satellite maps use clear pixels; check unusual patches on the ground.')}</small>

    {activeCard && (
      <InsightPlayingCardModal
        card={activeCard}
        onClose={() => setActiveCard(null)}
        onDownloadGeoTiff={handleDownloadGeoTiff}
      />
    )}
  </section>
}
