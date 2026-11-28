import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Droplets, RefreshCw } from 'lucide-react'
import LogoLoader from './LogoLoader'
import { fetchSoil, fetchWeather, type Soil, type Weather } from './lib/agro'
import { CROPS, soilHydraulics } from './lib/hydro'
import type { FarmData } from './lib/seva'
import { useI18n } from './lib/i18n'
import IrrigationDecisionCard from './IrrigationDecisionCard'

type Props = { farm: FarmData & { id: string; name: string; crop?: string } }
type Remote<T> = { key: string; data?: T; error?: string; loading?: boolean }
type Cfg = { crop: string; method: string }
const CFG = 'seva-water'
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export default function WaterPanel({ farm }: Props) {
  const { t } = useI18n()
  const key = `${farm.id}:${farm.lat}:${farm.lon}`
  const [weather, setWeather] = useState<Remote<Weather>>({ key: '', loading: true })
  const [soil, setSoil] = useState<Remote<Soil>>({ key: '', loading: true })
  const [cfgAll] = useState<Record<string, Cfg>>(() => {
    try { return JSON.parse(localStorage.getItem(CFG) || '{}') } catch { return {} }
  })
  const cfg = cfgAll[farm.id] ?? { crop: 'wheat', method: 'furrow' }

  const loadSources = useCallback((forceRefresh = false) => {
    setWeather({ key, loading: true })
    setSoil({ key, loading: true })
    fetchWeather(farm.lat, farm.lon, forceRefresh)
      .then(data => setWeather({ key, data, loading: false }))
      .catch((e: any) => setWeather({ key, error: e?.message || 'Weather service request failed.', loading: false }))
    fetchSoil(farm.lat, farm.lon, forceRefresh)
      .then(data => setSoil({ key, data, loading: false }))
      .catch((e: any) => setSoil({ key, error: e?.message || 'SoilGrids service request failed.', loading: false }))
  }, [key, farm.lat, farm.lon])

  useEffect(() => {
    let cancelled = false
    setWeather({ key, loading: true })
    setSoil({ key, loading: true })
    fetchWeather(farm.lat, farm.lon)
      .then(data => { if (!cancelled) setWeather({ key, data, loading: false }) })
      .catch((e: any) => { if (!cancelled) setWeather({ key, error: e?.message || 'Weather service request failed.', loading: false }) })
    fetchSoil(farm.lat, farm.lon)
      .then(data => { if (!cancelled) setSoil({ key, data, loading: false }) })
      .catch((e: any) => { if (!cancelled) setSoil({ key, error: e?.message || 'SoilGrids service request failed.', loading: false }) })
    return () => { cancelled = true }
  }, [key, farm.lat, farm.lon])

  const w = weather.key === key ? weather.data : undefined
  const s = soil.key === key ? soil.data : undefined
  const crop = CROPS.find(c => c.id === cfg.crop) ?? CROPS[0]

  const hyd = useMemo(() => {
    if (!s) return null
    const avg = (k: string) => {
      const v = (s[k]?.depths ?? []).slice(0, 3).filter(Number.isFinite)
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN
    }
    const sand = avg('sand'), clay = avg('clay'), silt = avg('silt'), soc = avg('soc')
    if (![sand, clay, silt, soc].every(Number.isFinite)) return null
    return soilHydraulics(sand, clay, (soc * 1.724) / 10)
  }, [s])

  const waterAvailableMm = useMemo(() => {
    if (!hyd || !w) return undefined
    const theta = w.soilM.d9_27
    const span = Math.max(hyd.fc - hyd.pwp, 0.01)
    const frac = clamp((theta - hyd.pwp) / span, 0, 1)
    const taw = Math.max(0, (hyd.fc - hyd.pwp) * crop.root * 1000)
    return +(frac * taw).toFixed(1)
  }, [w, hyd, crop.root])

  const weatherErr = weather.key === key ? weather.error : undefined
  const soilErr = soil.key === key ? soil.error : undefined
  const soilUnavailable = Boolean(!soilErr && s && !hyd)
  const sourceError = weatherErr || soilErr || (soilUnavailable ? 'Soil properties unavailable for these coordinates.' : undefined)
  const isLoading = (weather.key === key && weather.loading) || (soil.key === key && soil.loading)

  return (
    <section className="ag-wrap wt-wrap">
      <div className="intelligence-heading">
        <h2>
          <Droplets size={18} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
          {t('water.planTitle', 'Water Plan')}
          <span>Open-Meteo · SoilGrids</span>
        </h2>
        <button
          type="button"
          className="btn-lite-secondary"
          onClick={() => loadSources(true)}
          title={t('common.retry', 'Retry')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 600, fontSize: 12, cursor: 'pointer' }}
        >
          <RefreshCw size={13} />
          <span>{t('water.refresh', 'Refresh')}</span>
        </button>
      </div>

      {sourceError ? (
        <div
          role="alert"
          style={{
            background: '#ffffff',
            color: '#0f172a',
            border: '1px solid #fecaca',
            borderRadius: 12,
            padding: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <AlertTriangle size={18} color="#dc2626" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong style={{ display: 'block', fontSize: 14, color: '#991b1b' }}>
                {t('common.dataUnavailable', 'Data unavailable')}
              </strong>
              <span style={{ fontSize: 12.5, color: '#334155' }}>{sourceError}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadSources(true)}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: '1px solid #dc2626',
              background: '#fef2f2',
              color: '#991b1b',
              fontWeight: 700,
              fontSize: 12.5,
              cursor: 'pointer',
            }}
          >
            {t('common.retry', 'Retry')}
          </button>
        </div>
      ) : w && hyd ? (
        <IrrigationDecisionCard
          farmAreaHa={farm.area}
          cropName={farm.crop || crop.name}
          ndvi={farm.analysis?.ndvi?.mean}
          ndmi={farm.analysis?.ndmi?.mean}
          et0Next7={w.et0Next7}
          rainNext7={w.rainNext7}
          soilMoisturePct={Math.round(w.soilM.d9_27 * 100)}
          waterAvailableMm={waterAvailableMm}
        />
      ) : (
        <div className="ag-empty">
          <LogoLoader text={isLoading ? t('water.loading', 'Loading live weather and soil data…') : t('common.dataUnavailable', 'Data unavailable')} />
        </div>
      )}
    </section>
  )
}
