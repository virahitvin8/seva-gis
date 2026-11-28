import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HANDY_GPS_FLAG_TAXONOMY,
  buildLocateNavigationCue,
  resolveWaypointFlagAsset,
} from '../humanizeMetrics.ts'
import {
  computeOrthometricAltitudeM,
  geodesicDistanceM,
  parseGpxOrKml,
  projectWaypoint,
} from '../geodesyField.ts'
import { areaHa, perimeterM, validateAoiGeometry } from '../geo.ts'

test('projectWaypoint uses (lat, lon, bearingDeg, distanceM) argument order accurately', () => {
  const originLat = 17.385
  const originLon = 78.4867
  const north = projectWaypoint(originLat, originLon, 0, 1000)
  assert.ok(north.lat > originLat + 0.008, 'Moving 1 km North should increase latitude by ~0.009 deg')
  assert.ok(Math.abs(north.lon - originLon) < 0.0005, 'Moving due North should preserve longitude')

  const east = projectWaypoint(originLat, originLon, 90, 1000)
  assert.ok(east.lon > originLon + 0.008, 'Moving 1 km East should increase longitude')
  assert.ok(Math.abs(east.lat - originLat) < 0.0005, 'Moving due East should preserve latitude')

  const distBack = geodesicDistanceM(originLat, originLon, east.lat, east.lon)
  assert.ok(Math.abs(distBack - 1000) < 15, `Projected geodesic roundtrip distance expected ~1000m, got ${distBack}`)
})

test('computeOrthometricAltitudeM applies geoid separation using (ellipsoidAltM, lat, lon)', () => {
  // Hyderabad plateau (~500m ellipsoidal height, negative EGM geoid ~-75m -> MSL higher by ~75m)
  const ortho = computeOrthometricAltitudeM(500, 17.385, 78.4867)
  assert.ok(Number.isFinite(ortho.mslM))
  assert.ok(Number.isFinite(ortho.geoidSeparationM))
  assert.ok(ortho.mslM > 400 && ortho.mslM < 620, `Unexpected MSL result: ${ortho.mslM}`)
})

test('buildLocateNavigationCue computes live bearing, turn cue, and arrival state for 1-to-1 navigation', () => {
  const target = projectWaypoint(17.0, 78.0, 90, 500)
  const cueGoingNorth = buildLocateNavigationCue(17.0, 78.0, target.lat, target.lon, 0, 'en', 'Borewell-1')
  assert.equal(cueGoingNorth.arrived, false)
  assert.equal(cueGoingNorth.cardinal, 'E')
  assert.ok(cueGoingNorth.distanceM > 490 && cueGoingNorth.distanceM < 510)
  assert.equal(cueGoingNorth.turnCue, 'turn right')

  const cueHindi = buildLocateNavigationCue(17.0, 78.0, target.lat, target.lon, 90, 'hi', 'Borewell-1')
  assert.equal(cueHindi.turnCue, 'सीधे आगे')

  const arrivedCue = buildLocateNavigationCue(17.0, 78.0, 17.00001, 78.00001, 0, 'te', 'Borewell-1')
  assert.equal(arrivedCue.arrived, true)
})

test('Handy GPS flag taxonomy maps strictly to open-source NASA WorldWind pushpin sprites', () => {
  assert.ok(HANDY_GPS_FLAG_TAXONOMY.length >= 10)
  for (const item of HANDY_GPS_FLAG_TAXONOMY) {
    assert.ok(item.pushpinFile.endsWith('.png'))
    assert.ok(!item.pushpinFile.includes('DEMOSTRUCTURE'))
  }
  assert.equal(resolveWaypointFlagAsset('flag_red').pushpinFile, 'castshadow-red.png')
  assert.equal(resolveWaypointFlagAsset('water').pushpinFile, 'castshadow-teal.png')
  assert.equal(resolveWaypointFlagAsset('unknown-key').id, 'flag_green')
})

test('GPX/KML parser and walked polygon validator handle field tracks cleanly', () => {
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
    <gpx version="1.1">
      <wpt lat="17.3851" lon="78.4867"><name>Gate Flag</name><ele>512</ele></wpt>
      <trk><trkseg>
        <trkpt lat="17.3850" lon="78.4860"></trkpt>
        <trkpt lat="17.3860" lon="78.4860"></trkpt>
        <trkpt lat="17.3860" lon="78.4870"></trkpt>
        <trkpt lat="17.3850" lon="78.4870"></trkpt>
      </trkseg></trk>
    </gpx>`
  const parsed = parseGpxOrKml(gpx)
  assert.equal(parsed.waypoints.length, 1)
  assert.equal(parsed.waypoints[0].label, 'Gate Flag')
  assert.equal(parsed.track.length, 4)

  const ring: [number, number][] = parsed.track.map((pt) => [pt.lon, pt.lat])
  const checked = validateAoiGeometry(ring)
  assert.equal(checked.valid, true)
  const ha = areaHa(checked.closedRing)
  const perim = perimeterM(checked.closedRing)
  assert.ok(ha > 0.5 && ha < 2.5, `Expected ~1.1 ha field box, got ${ha}`)
  assert.ok(perim > 350 && perim < 550)

  const bowtie: [number, number][] = [
    [78.486, 17.385],
    [78.487, 17.386],
    [78.486, 17.386],
    [78.487, 17.385],
  ]
  const invalidBowtie = validateAoiGeometry(bowtie)
  assert.equal(invalidBowtie.valid, false)
  assert.equal(invalidBowtie.isSelfIntersecting, true)
})
