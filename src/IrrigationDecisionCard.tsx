import { useEffect, useMemo, useState } from 'react'
import { Droplets, Info, X } from 'lucide-react'
import { EXTENDED_CROPS } from './lib/cropstages'
import { METHODS } from './lib/hydro'
import { useI18n } from './lib/i18n'

type Props = {
  farmAreaHa: number
  cropName: string
  ndvi?: number
  ndmi?: number
  et0Next7: number
  rainNext7: number
  soilMoisturePct: number
  waterAvailableMm?: number
}

const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—')

export default function IrrigationDecisionCard({
  farmAreaHa,
  cropName,
  ndvi,
  et0Next7,
  rainNext7,
  soilMoisturePct,
  waterAvailableMm,
}: Props) {
  const { t } = useI18n()
  const [selectedCrop, setSelectedCrop] = useState(() => {
    const norm = (cropName || '').toLowerCase()
    return EXTENDED_CROPS.find(c => norm.includes(c.id))?.id || (norm.includes('bare') || norm.includes('uncultivated') || norm.includes('fallow') ? 'uncultivated' : 'paddy')
  })
  const [irrMethod, setIrrMethod] = useState('furrow')
  const [showRef, setShowRef] = useState(false)

  useEffect(() => {
    const norm = (cropName || '').toLowerCase()
    setSelectedCrop(EXTENDED_CROPS.find(c => norm.includes(c.id))?.id || (norm.includes('bare') || norm.includes('uncultivated') || norm.includes('fallow') ? 'uncultivated' : 'paddy'))
  }, [cropName])

  useEffect(() => {
    if (!showRef) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowRef(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showRef])

  const isBare = selectedCrop === 'uncultivated'
  const methodDef = METHODS.find(m => m.id === irrMethod) || METHODS[1]

  const metrics = useMemo(() => {
    if (isBare) {
      return {
        grossWaterNeededMm: 0,
        totalVolumeM3: 0,
        totalVolumeL: 0,
        dailyRequiredMm: 0,
        dailyVolumeM3: 0,
        dailyVolumeL: 0,
      }
    }

    const dailyEt0 = Math.max(0, et0Next7) / 7
    const canopyFactor = ndvi === undefined ? 1.0 : ndvi >= 0.6 ? 1.08 : ndvi >= 0.35 ? 0.92 : 0.72
    const dailyEtc = dailyEt0 * canopyFactor
    const weeklyEtc = dailyEtc * 7
    const effRainWeekly = 0.75 * Math.max(0, rainNext7)
    const netWaterDeficit = Math.max(0, weeklyEtc - effRainWeekly)
    const grossWaterNeededMm = +(netWaterDeficit / methodDef.eff).toFixed(1)

    const validArea = Number.isFinite(farmAreaHa) && farmAreaHa > 0 ? farmAreaHa : 0
    const totalVolumeM3 = Math.round(grossWaterNeededMm * validArea * 10)
    const totalVolumeL = Math.round(grossWaterNeededMm * validArea * 10000)

    const dailyRequiredMm = +(dailyEtc / methodDef.eff).toFixed(1)
    const dailyVolumeM3 = Math.round(dailyRequiredMm * validArea * 10)
    const dailyVolumeL = Math.round(dailyRequiredMm * validArea * 10000)

    return {
      grossWaterNeededMm,
      totalVolumeM3,
      totalVolumeL,
      dailyRequiredMm,
      dailyVolumeM3,
      dailyVolumeL,
    }
  }, [isBare, ndvi, et0Next7, rainNext7, farmAreaHa, methodDef.eff])

  const hasAvailableMm = typeof waterAvailableMm === 'number' && Number.isFinite(waterAvailableMm)
  const hasArea = Number.isFinite(farmAreaHa) && farmAreaHa > 0

  return (
    <div
      className="ag-card irr-decision-card"
      style={{ border: '1px solid #cbd5e1', borderRadius: 12, padding: '16px 20px', background: '#ffffff', color: '#0f172a', marginBottom: 16 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid #e2e8f0', paddingBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ padding: 8, borderRadius: 10, background: '#ecfeff', color: '#0e7490' }}>
            <Droplets size={22} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: '#0f172a' }}>
                {t('water.planTitle', 'Water Plan')}
              </span>
              <button
                type="button"
                aria-label="Water plan reference and formula"
                onClick={() => setShowRef(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 7px',
                  borderRadius: 999,
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Info size={12} /> Ref
              </button>
            </div>
            <span style={{ fontSize: 12, color: '#475569' }}>
              {methodDef.name} · {hasArea ? `${f(farmAreaHa, 2)} ha` : t('water.needsArea', 'Add area for volume')}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select
            aria-label="Cover type"
            value={selectedCrop}
            onChange={e => setSelectedCrop(e.target.value)}
            style={{ fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 600 }}
          >
            {EXTENDED_CROPS.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            aria-label="Irrigation method"
            value={irrMethod}
            onChange={e => setIrrMethod(e.target.value)}
            style={{ fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 600 }}
          >
            {METHODS.map(m => (
              <option key={m.id} value={m.id}>{m.name} ({Math.round(m.eff * 100)}%)</option>
            ))}
          </select>
        </div>
      </div>

      {/* Strictly ONLY the 3 required metrics */}
      <div className="ag-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 14 }}>
        <div className="ag-item neutral" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
          <span style={{ color: '#475569', fontSize: 12, fontWeight: 600 }}>
            {t('water.availableMm', 'Water available (mm)')}
          </span>
          <b style={{ color: '#0f172a', fontSize: 20 }}>
            {hasAvailableMm ? `${f(waterAvailableMm!, 1)} mm` : '—'}
          </b>
          <small style={{ color: '#475569' }}>
            {t('water.rootZoneNote', 'Root-zone moisture estimate')}: {f(soilMoisturePct, 0)}%
          </small>
        </div>

        <div className="ag-item neutral" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
          <span style={{ color: '#475569', fontSize: 12, fontWeight: 600 }}>
            {t('water.estimatedVolume', 'Estimated Volume (m³/L)')}
          </span>
          <b style={{ color: '#0f172a', fontSize: 18 }}>
            {hasArea
              ? `${metrics.totalVolumeM3.toLocaleString()} m³ / ${metrics.totalVolumeL.toLocaleString()} L`
              : '—'}
          </b>
          <small style={{ color: '#475569' }}>
            {hasArea
              ? `${f(metrics.grossWaterNeededMm, 1)} mm over ${f(farmAreaHa, 2)} ha`
              : t('water.needsArea', 'Add boundary area to calculate volume')}
          </small>
        </div>

        <div className="ag-item neutral" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
          <span style={{ color: '#475569', fontSize: 12, fontWeight: 600 }}>
            {t('water.requiredPerDay', 'Estimated Water Required per Day')}
          </span>
          <b style={{ color: '#0f172a', fontSize: 20 }}>
            {`${f(metrics.dailyRequiredMm, 1)} mm/day`}
          </b>
          <small style={{ color: '#475569' }}>
            {hasArea
              ? `${metrics.dailyVolumeM3.toLocaleString()} m³/day · ${metrics.dailyVolumeL.toLocaleString()} L/day`
              : methodDef.name}
          </small>
        </div>
      </div>

      {showRef && (
        <div
          className="modal-overlay"
          onClick={() => setShowRef(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Water plan sources and formulas"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            className="modal-card-white"
            onClick={e => e.stopPropagation()}
            style={{
              background: '#ffffff',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              borderRadius: 14,
              padding: 20,
              maxWidth: 460,
              width: '100%',
              position: 'relative',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
            }}
          >
            <button
              type="button"
              onClick={() => setShowRef(false)}
              aria-label="Close reference"
              style={{
                position: 'absolute',
                top: 12,
                right: 12,
                width: 32,
                height: 32,
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#0f172a',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={16} />
            </button>
            <h3 style={{ margin: '0 36px 10px 0', fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
              Water Plan Reference
            </h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#334155', lineHeight: 1.6 }}>
              <li><b>Source:</b> Open-Meteo ET0, precipitation forecast, 9–27 cm soil moisture + ISRIC SoilGrids 250 m texture.</li>
              <li><b>Water available (mm):</b> clamp((θ − PWP) / (FC − PWP), 0, 1) × (FC − PWP) × root depth (mm).</li>
              <li><b>Estimated Volume (m³/L):</b> max(0, ETc_7d − 0.75 × Rain_7d) / efficiency × Area(ha) × 10 m³/mm (× 1,000 L/m³).</li>
              <li><b>Daily requirement:</b> (ET0_daily × canopy factor) / method efficiency.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
