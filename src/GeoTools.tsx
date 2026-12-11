import { useMemo, useState } from 'react'
import { ArrowDownToLine, Compass, RefreshCw, Ruler } from 'lucide-react'
import {
  convertArea,
  decimalToSexagesimal,
  findNearest,
  getAreaOfPolygon,
  getBounds,
  getCenter,
  getCenterOfBounds,
  getDistance,
  getGreatCircleBearing,
  getPathLength,
  getPreciseDistance,
  getRhumbLineBearing,
  orderByDistance,
} from 'geolib'
import { farmRing } from './lib/seva'
import { dirOf } from './lib/gee'
import { useI18n } from './lib/i18n'

type FarmLite = { id: string; name: string; lat: number; lon: number; area: number; polygon?: [number, number][] }
type Props = { farm: FarmLite; farms: FarmLite[] }

const f = (v: number, d = 1) =>
  Number.isFinite(v)
    ? v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d })
    : '—'
const pt = (p: [number, number]) => ({ latitude: p[1], longitude: p[0] })
const km = (m: number) => (m >= 1000 ? `${f(m / 1000, 2)} km` : `${f(m, 0)} m`)
const toArea = (m2: number, u: string) => (u === 'ac' ? m2 / 4046.8564224 : convertArea(m2, u))

function BoxRefresh({ title, onRefresh }: { title: string; onRefresh?: () => void }) {
  const [spinning, setSpinning] = useState(false)
  return (
    <button
      type="button"
      className={`box-refresh-btn ${spinning ? 'spinning' : ''}`}
      title={title}
      aria-label={title}
      onClick={() => {
        setSpinning(true)
        setTimeout(() => setSpinning(false), 700)
        onRefresh?.()
      }}
    >
      <RefreshCw size={13} />
    </button>
  )
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export default function GeoTools({ farm, farms }: Props) {
  const { t } = useI18n()
  const [calcKey, setCalcKey] = useState(0)
  const ring = useMemo(() => farmRing(farm), [farm])
  const closed = useMemo(
    () =>
      ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
        ? ring
        : [...ring, ring[0]],
    [ring]
  )
  const poly = useMemo(() => ring.map(pt), [ring])
  const g = useMemo(() => {
    const area = getAreaOfPolygon(poly)
    const perimeter = getPathLength(closed.map(pt))
    const b = getBounds(poly)
    const c = getCenter(poly) || pt([farm.lon, farm.lat])
    const cb = getCenterOfBounds(poly)
    const nw = { latitude: b.maxLat, longitude: b.minLng }
    const ne = { latitude: b.maxLat, longitude: b.maxLng }
    const se = { latitude: b.minLat, longitude: b.maxLng }
    const sw = { latitude: b.minLat, longitude: b.minLng }
    return {
      area,
      perimeter,
      center: c,
      centerBounds: cb,
      b,
      vertices: ring.length,
      width: getDistance(nw, ne),
      height: getDistance(nw, sw),
      eastHeight: getDistance(ne, se),
      westHeight: getDistance(nw, sw),
      compactness: perimeter > 0 ? (4 * Math.PI * area) / (perimeter * perimeter) : 0,
    }
  }, [poly, closed, farm.lat, farm.lon, ring.length, calcKey])

  const others = farms.filter(x => x.id !== farm.id)
  const near = useMemo(() => {
    if (!others.length) return []
    const list = orderByDistance(
      g.center,
      others.map(o => ({ latitude: o.lat, longitude: o.lon, id: o.id }))
    ) as { latitude: number; longitude: number; id: string; distance: number }[]
    return list.map(l => {
      const o = others.find(x => x.id === l.id)!
      return {
        o,
        d: getPreciseDistance(g.center, l),
        bearing: getGreatCircleBearing(g.center, l),
        dir: dirOf(getRhumbLineBearing(g.center, l)),
      }
    })
  }, [others.map(o => o.id).join(), g.center.latitude, g.center.longitude, calcKey])

  const nearestPt = others.length
    ? (findNearest(
        g.center,
        others.map(o => ({ latitude: o.lat, longitude: o.lon }))
      ) as { latitude: number; longitude: number })
    : null
  const nearest = nearestPt
    ? others.find(o => o.lat === nearestPt.latitude && o.lon === nearestPt.longitude)
    : null

  const ringWkt = `POLYGON((${closed.map(p => `${p[0].toFixed(6)} ${p[1].toFixed(6)}`).join(', ')}))`
  const geojson = {
    type: 'Feature',
    properties: {
      name: farm.name,
      area_ha: +(g.area / 10000).toFixed(3),
      perimeter_m: +g.perimeter.toFixed(1),
    },
    geometry: { type: 'Polygon', coordinates: [closed] },
  }
  const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>${farm.name.replace(/[<&>]/g, '')}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${closed.map(p => `${p[0]},${p[1]},0`).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>`
  const slug = farm.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'aoi'
  const drift = farm.area ? ((g.area / 10000 - farm.area) / farm.area) * 100 : NaN

  return (
    <section className="ag-wrap gt-wrap">
      <div className="ag-cols">
        <section className="ag-card">
          <div className="ag-head">
            <Ruler size={17} />
            <h3>{t('geo.farmGeometry', 'Farm geometry')}</h3>
            <small>
              {g.vertices} {t('geo.boundaryPoints', 'boundary points')}
            </small>
            <BoxRefresh
              title={t('geo.refreshGeometry', 'Refresh farm geometry')}
              onRefresh={() => setCalcKey(k => k + 1)}
            />
          </div>
          <div className="ag-grid">
            <div className="ag-item neutral">
              <span>{t('geo.geodesicArea', 'Geodesic area')}</span>
              <b>{f(g.area / 10000, 2)} ha</b>
              <small>
                {f(toArea(g.area, 'ac'), 2)} {t('dash.acresOnly', 'acres')} · {f(g.area, 0)} m²
                {Number.isFinite(drift) && Math.abs(drift) > 3
                  ? ` · Δ ${f(drift, 0)}%`
                  : ''}
              </small>
            </div>
            <div className="ag-item neutral">
              <span>{t('geo.perimeter', 'Perimeter')}</span>
              <b>{km(g.perimeter)}</b>
              <small>{t('geo.perimeterNote', 'WGS84 boundary perimeter')}</small>
            </div>
            <div className="ag-item neutral">
              <span>{t('geo.nsSpan', 'North–South span')}</span>
              <b>{km(g.eastHeight)}</b>
              <small>{t('geo.meridionalExtent', 'meridional extent')}</small>
            </div>
            <div className="ag-item neutral">
              <span>{t('geo.ewSpan', 'East–West span')}</span>
              <b>{km(g.width)}</b>
              <small>{t('geo.zonalExtent', 'zonal extent')}</small>
            </div>
            <div className="ag-item neutral">
              <span>{t('geo.boundingBox', 'Bounding box')}</span>
              <b>
                {km(g.width)} × {km(g.height)}
              </b>
              <small>{t('geo.ewByNs', 'east-west × north-south')}</small>
            </div>
            <div className={`ag-item ${g.compactness > 0.6 ? 'good' : g.compactness > 0.35 ? 'warn' : 'bad'}`}>
              <span>{t('geo.compactness', 'Compactness')}</span>
              <b>{f(g.compactness, 2)}</b>
              <small>{t('geo.compactnessNote', '1.00 = circle, 0.79 = square (Polsby–Popper)')}</small>
            </div>
            <div className="ag-item neutral">
              <span>{t('geo.centroid', 'Centroid')}</span>
              <b>
                {f(g.center.latitude, 5)}°, {f(g.center.longitude, 5)}°
              </b>
              <small>
                {decimalToSexagesimal(g.center.latitude)} · {decimalToSexagesimal(g.center.longitude)}
              </small>
            </div>
            <div className="ag-item neutral">
              <span>{t('geo.centerOfBounds', 'Centre of bounds')}</span>
              <b>
                {f(g.centerBounds.latitude, 5)}°, {f(g.centerBounds.longitude, 5)}°
              </b>
              <small>{t('geo.centerOfBoundsNote', 'envelope midpoint')}</small>
            </div>
          </div>

          <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="outline compact"
              onClick={() => download(`${slug}.geojson`, JSON.stringify(geojson, null, 2), 'application/geo+json')}
            >
              <ArrowDownToLine size={13} /> GeoJSON
            </button>
            <button
              type="button"
              className="outline compact"
              onClick={() => download(`${slug}.kml`, kml, 'application/vnd.google-earth.kml+xml')}
            >
              <ArrowDownToLine size={13} /> KML
            </button>
            <button
              type="button"
              className="outline compact"
              onClick={() => download(`${slug}.wkt`, ringWkt, 'text/plain')}
            >
              <ArrowDownToLine size={13} /> WKT
            </button>
          </div>
        </section>

        <section className="ag-card">
          <div className="ag-head">
            <Compass size={17} />
            <h3>{t('geo.nearbyFarms', 'Nearby farms')}</h3>
            <small>{t('geo.nearbySub', 'Vincenty distance · great-circle bearing')}</small>
            <BoxRefresh
              title={t('geo.refreshNearby', 'Refresh nearby farms')}
              onRefresh={() => setCalcKey(k => k + 1)}
            />
          </div>
          {near.length ? (
            <table className="gt-table">
              <thead>
                <tr>
                  <th>{t('geo.colFarm', 'Study Area')}</th>
                  <th>{t('geo.colDistance', 'Distance')}</th>
                  <th>{t('geo.colBearing', 'Bearing')}</th>
                  <th>{t('geo.colDirection', 'Direction')}</th>
                </tr>
              </thead>
              <tbody>
                {near.map(n => (
                  <tr key={n.o.id} className={nearest?.id === n.o.id ? 'on' : ''}>
                    <td>
                      {n.o.name}
                      {nearest?.id === n.o.id && <em> {t('geo.nearest', 'nearest')}</em>}
                    </td>
                    <td>{km(n.d)}</td>
                    <td>{f(n.bearing, 0)}°</td>
                    <td>{n.dir}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="ag-empty">
              {t('geo.nearbyEmpty', 'Add a second study area to compute geodesic distances and bearings between parcels.')}
            </div>
          )}
          <small className="ag-note">
            {t('geo.bearingNote', 'Bearing is measured clockwise from true north: 0° N, 90° E, 180° S, 270° W.')}
          </small>
        </section>
      </div>
      <small className="ag-note">
        {t('geo.ellipsoidNote', 'Distances and areas are computed geodesically on the WGS84 ellipsoid (geolib, MIT).')}
      </small>
    </section>
  )
}
