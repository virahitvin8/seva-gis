import { useEffect, useState } from 'react'
import { Info, X } from 'lucide-react'
import type { FarmData, WeekRec } from './lib/seva'
import { humanizeAoiCondition } from './lib/humanizeMetrics'
import { useI18n } from './lib/i18n'

type Props = {
  farm: FarmData & { id: string; name: string; crop?: string; passes?: WeekRec[] }
}

const f = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—')

export default function FieldHealthScore({ farm }: Props) {
  const { t } = useI18n()
  const [showRef, setShowRef] = useState(false)

  useEffect(() => {
    if (!showRef) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRef(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showRef])

  const aoi = humanizeAoiCondition({
    areaHa: farm.area,
    analysis: farm.analysis,
    t,
  })
  const currentNdvi = farm.analysis?.ndvi?.mean
  const currentNdmi = farm.analysis?.ndmi?.mean
  const captureDate = farm.analysis?.scene?.datetime ? farm.analysis.scene.datetime.slice(0, 10) : 'Unavailable'
  const cloudPct = farm.analysis?.scene?.cloud

  const palette =
    aoi.conditionTone === 'good'
      ? { bg: '#dcfce7', border: '#16a34a', text: '#15803d' }
      : aoi.conditionTone === 'warn'
        ? { bg: '#fef3c7', border: '#d97706', text: '#b45309' }
        : aoi.conditionTone === 'bad'
          ? { bg: '#fee2e2', border: '#dc2626', text: '#b91c1c' }
          : { bg: '#f1f5f9', border: '#64748b', text: '#334155' }

  if (!farm.analysis || !aoi.hasAnalysis || aoi.aoiHealthScore === null) {
    return (
      <section className="ag-card" style={{ padding: 16, marginBottom: 20, background: '#ffffff', color: '#0f172a', border: '1px solid #cbd5e1', borderRadius: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0f172a' }}>
          {t('aoi.conditionTitle', 'Area of Interest (AOI) Condition')}
        </h3>
        <p style={{ marginTop: 8, marginBottom: 0, color: '#475569', fontSize: 12.5 }}>
          {t('common.dataUnavailable', 'Data unavailable')} — {t('aoi.awaitingSatellite', 'Select an area or refresh satellite imagery to compute NDVI and AOI condition score.')}
        </p>
      </section>
    )
  }

  return (
    <div
      className="ag-card"
      style={{ padding: 16, borderRadius: 12, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', marginBottom: 20 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              background: palette.bg,
              border: `3px solid ${palette.border}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <b style={{ fontSize: 18, lineHeight: 1, color: palette.text }}>
              {aoi.aoiHealthScore}
            </b>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#334155' }}>/100</span>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.04em', color: '#475569', textTransform: 'uppercase' }}>
                {t('aoi.conditionTitle', 'Area of Interest (AOI) Condition')}
              </span>
              <button
                type="button"
                onClick={() => setShowRef(true)}
                aria-label="Reference and verification details"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 8px',
                  borderRadius: 999,
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#0f172a',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Info size={12} /> {t('aoi.refBtn', 'Reference')}
              </button>
            </div>
            <h3 style={{ margin: '2px 0 4px', fontSize: 17, fontWeight: 800, color: palette.text }}>
              {aoi.conditionLabel}
            </h3>
            <span style={{ fontSize: 12.5, color: '#334155' }}>
              NDVI: <strong>{typeof currentNdvi === 'number' ? f(currentNdvi, 2) : '—'}</strong>
              {typeof currentNdmi === 'number' ? ` · NDMI: ${f(currentNdmi, 2)}` : ''}
              {` · ${t('aoi.capturedLabel', 'Captured')} ${captureDate}`}
            </span>
          </div>
        </div>
      </div>

      <p style={{ margin: '10px 0 0', fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
        {aoi.naviSummary}
      </p>

      {showRef && (
        <div
          className="modal-overlay"
          onClick={() => setShowRef(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Area of Interest Condition Reference"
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
              maxWidth: 480,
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
            <h3 style={{ margin: '0 36px 12px 0', fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
              AOI Condition · Reference &amp; Verification
            </h3>
            <div style={{ display: 'grid', gap: 10, fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
              <div>
                <b style={{ color: '#0f172a' }}>Dataset Source:</b>{' '}
                {aoi.references[0]?.dataset || 'ESA Sentinel-2 L2A (Microsoft Planetary Computer STAC)'}
              </div>
              <div>
                <b style={{ color: '#0f172a' }}>Capture Date:</b> {captureDate}
                {typeof cloudPct === 'number' && Number.isFinite(cloudPct) ? ` · Cloud cover: ${cloudPct.toFixed(1)}%` : ''}
              </div>
              <div>
                <b style={{ color: '#0f172a' }}>Formula:</b>{' '}
                <code>NDVI = (B08 − B04) / (B08 + B04)</code> ·{' '}
                <code>Score = clamp(round(((NDVI + 0.10) / 0.95) × 100), 0, 100)</code>
              </div>
              <div style={{ fontSize: 12, color: '#475569' }}>
                Satellites show optical greenness differences across AOI pixels, not confirmed yield, nutrient deficiency, or lab soil test results. Confirm anomalies on site.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
