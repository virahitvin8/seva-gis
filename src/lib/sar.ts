import { farmBBox, type FarmGeo } from './seva'

export type SarPass = {
  id: string
  datetime: string
  orbit: 'ascending' | 'descending' | 'unknown'
  polarizations: string[]
  instrumentMode?: string
  previewUrl?: string
  tileJsonUrl?: string
}

export type SarReport = {
  passes: SarPass[]
  latest?: SarPass
  monsoonPenetration: boolean
  unavailableReason?: string
}

const STAC_API = 'https://planetarycomputer.microsoft.com/api/stac/v1'

/**
 * Queries real ESA Sentinel-1 C-Band SAR GRD passes over the AOI bounding box
 * from Microsoft Planetary Computer STAC. Never fabricates backscatter dB values
 * or offline simulated passes (Constitution Rule #3).
 */
export async function fetchSentinel1Sar(farm: FarmGeo, signal?: AbortSignal): Promise<SarReport> {
  const bbox = farmBBox(farm)
  const now = new Date()
  const past = new Date(now.getTime() - 60 * 86_400_000)
  const timeRange = `${past.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`

  try {
    const url = `${STAC_API}/search?collections=sentinel-1-grd&bbox=${bbox.join(',')}&datetime=${timeRange}&limit=6`
    const res = await fetch(url, { signal })
    if (!res.ok) throw new Error(`Sentinel-1 STAC HTTP ${res.status}`)
    const data = await res.json()
    const features = Array.isArray(data?.features) ? data.features : []

    const passes: SarPass[] = features
      .filter((f: any) => f && typeof f.id === 'string' && f.properties?.datetime)
      .map((f: any) => {
        const rawOrbit = String(f.properties?.['sat:orbit_state'] || '').toLowerCase()
        const orbit: SarPass['orbit'] =
          rawOrbit === 'ascending' || rawOrbit === 'descending' ? rawOrbit : 'unknown'
        const pols = Array.isArray(f.properties?.['sar:polarizations'])
          ? f.properties['sar:polarizations'].map(String)
          : []
        return {
          id: f.id,
          datetime: String(f.properties.datetime),
          orbit,
          polarizations: pols,
          instrumentMode: f.properties?.['sar:instrument_mode']
            ? String(f.properties['sar:instrument_mode'])
            : undefined,
          previewUrl: f.assets?.rendered_preview?.href || f.assets?.thumbnail?.href,
          tileJsonUrl: f.assets?.tilejson?.href,
        }
      })

    return {
      passes,
      latest: passes[0],
      monsoonPenetration: passes.length > 0,
    }
  } catch (err) {
    return {
      passes: [],
      latest: undefined,
      monsoonPenetration: false,
      unavailableReason: err instanceof Error ? err.message : 'Sentinel-1 STAC unavailable',
    }
  }
}
