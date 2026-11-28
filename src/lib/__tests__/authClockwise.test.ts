import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripTypeScriptTypes } from 'node:module'
import { detectAppRuntime } from '../appRuntime.ts'
import { authenticateWithGoogle, disconnectGoogle, getGoogleUser, isGoogleDriveConnected, isRealGoogleClientId } from '../googleDriveVault.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..', '..')
const readSrc = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')

type ClockwiseModule = typeof import('../../useClockwiseEngine.ts')

async function loadClockwiseModule(): Promise<ClockwiseModule> {
  if (existsSync(join(ROOT, 'node_modules', 'react'))) {
    return import('../../useClockwiseEngine.ts')
  }
  // Fallback for bare git worktrees without node_modules installed:
  // strip TS types from useClockwiseEngine.ts while stubbing the React import
  // so pure timing constants and atom-dispersion math still execute directly.
  const raw = readSrc('src/useClockwiseEngine.ts').replace(
    /import\s*\{[^}]+\}\s*from\s*'react'/,
    'const useCallback = fn => fn, useEffect = () => {}, useState = init => [typeof init === "function" ? init() : init, () => {}];'
  )
  const js = stripTypeScriptTypes(raw, { mode: 'strip' })
  return import(`data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`)
}

test('useClockwiseEngine enforces 10-second cadence and includes all real SEVA.GIS disciplines without Rust/WASM', async () => {
  const mod = await loadClockwiseModule()
  assert.equal(mod.CLOCKWISE_INTERVAL_MS, 10000)
  assert.equal(mod.STEP_ANGLE, 60)

  const ids = mod.SHOWCASE_DISCIPLINES.map(d => d.id)
  assert.ok(ids.includes('agri'), 'includes Precision Agriculture')
  assert.ok(ids.includes('hydro'), 'includes Hydrology')
  assert.ok(ids.includes('terrain'), 'includes Terrain')
  assert.ok(ids.includes('geology'), 'includes Geology')
  assert.ok(!ids.includes('rustgis' as never), 'must not advertise nonexistent Rust/WASM')

  const src = readSrc('src/useClockwiseEngine.ts')
  assert.ok(!/3000\s*ms/i.test(src), 'stale 3000 ms comment removed')
  assert.ok(/prefers-reduced-motion:\s*reduce/.test(src), 'checks prefers-reduced-motion')
  assert.ok(/visibilitychange/.test(src), 'pauses when tab hidden')
  assert.ok(/IntersectionObserver/.test(src), 'pauses when offscreen')
})

test('clockwise node positions advance strictly clockwise from 12 oclock and atom particles disperse and reform', async () => {
  const mod = await loadClockwiseModule()
  const cx = 190
  const cy = 175
  const orbitR = 114
  const total = mod.SHOWCASE_DISCIPLINES.length

  const p0 = mod.getClockwiseNodePosition(0, total, cx, cy, orbitR)
  const p1 = mod.getClockwiseNodePosition(1, total, cx, cy, orbitR)
  const p3 = mod.getClockwiseNodePosition(3, total, cx, cy, orbitR)
  const p5 = mod.getClockwiseNodePosition(5, total, cx, cy, orbitR)

  // Step 0 at 12 o'clock, step 1 in clockwise right half, step 3 at 6 o'clock, step 5 in left half
  assert.ok(Math.abs(p0.x - cx) < 1e-6 && p0.y < cy, 'step 0 starts at 12 oclock')
  assert.ok(p1.x > cx, 'step 1 moves clockwise to the right')
  assert.ok(Math.abs(p3.x - cx) < 1e-6 && p3.y > cy, 'step 3 sits at 6 oclock')
  assert.ok(p5.x < cx, 'step 5 sits in the left half before returning to 12 oclock')

  const particles = mod.createAtomParticles(64)
  assert.equal(particles.length, 64)
  const ringR = 31

  // At progress=0 particles start around outgoing circle p0; at progress=0.5 they break & disperse; at progress=1 they reform on p1
  let maxSpreadAtMid = 0
  for (const pt of particles) {
    const fStart = mod.computeAtomParticlePoint(pt, p0, p1, ringR, 0, 0)
    const fMid = mod.computeAtomParticlePoint(pt, p0, p1, ringR, 0.5, 0.5)
    const fEnd = mod.computeAtomParticlePoint(pt, p0, p1, ringR, 1, 1)

    assert.ok(Number.isFinite(fStart.x) && Number.isFinite(fStart.y))
    assert.ok(Number.isFinite(fMid.x) && Number.isFinite(fMid.y))
    assert.ok(Number.isFinite(fEnd.x) && Number.isFinite(fEnd.y))

    const distFromOrigin = Math.hypot(fStart.x - p0.x, fStart.y - p0.y)
    assert.ok(Math.abs(distFromOrigin - ringR) <= 6.5, 'starts on outgoing circle ring')

    const distFromTarget = Math.hypot(fEnd.x - p1.x, fEnd.y - p1.y)
    assert.ok(Math.abs(distFromTarget - ringR) <= 6.5, 'reforms cleanly onto next clockwise circle ring')

    const spread = Math.hypot(fMid.x - (p0.x + p1.x) / 2, fMid.y - (p0.y + p1.y) / 2)
    if (spread > maxSpreadAtMid) maxSpreadAtMid = spread
  }
  assert.ok(maxSpreadAtMid > ringR, 'particles visibly break outward and disperse at midpoint')
})

test('Google Sign-In never fabricates demo identities when OAuth client ID is absent', async () => {
  disconnectGoogle()
  assert.equal(isRealGoogleClientId(''), false)
  assert.equal(isRealGoogleClientId('419602015618-sevagis.apps.googleusercontent.com'), false)
  assert.equal(isRealGoogleClientId('123456789012-validclientid987654.apps.googleusercontent.com'), true)

  const res = await authenticateWithGoogle()
  assert.equal(res.success, false)
  assert.equal(getGoogleUser(), null)
  assert.equal(isGoogleDriveConnected(), false)
})

test('detectAppRuntime separates Capacitor/PWA mobile shells from web browsers', () => {
  assert.equal(detectAppRuntime({ location: { search: '' }, navigator: { userAgent: 'Mozilla/5.0 Chrome/126' } }), false)
  assert.equal(detectAppRuntime({ Capacitor: { isNativePlatform: () => true }, location: { search: '' } }), true)
  assert.equal(detectAppRuntime({ location: { search: '?app=1' } }), true)
  assert.equal(detectAppRuntime({ location: { search: '' }, matchMedia: () => ({ matches: true }) }), true)
})

test('Auth.tsx removes all hardcoded demo logins, stale headings/controls, and silent guest bypass', () => {
  const auth = readSrc('src/Auth.tsx')

  // Forbidden demo strings & obsolete showcase clutter
  for (const forbidden of [
    'farmer.gis',
    'farmer@gmail.com',
    'default-user',
    'rustgis',
    'Rust GIS',
    'Domain Intelligence & Clockwise Parameter Engine',
    'Domain Intelligence &amp; Clockwise Parameter Engine',
    'Previous Step',
    'Pause Auto-Cycle',
    'Next Step',
    'every 3 seconds',
    'MIT License',
    'v1.0',
  ]) {
    assert.ok(!auth.includes(forbidden), `Auth.tsx must not contain "${forbidden}"`)
  }

  // Required behaviors present
  assert.ok(auth.includes('ClockwiseParticleShowcase'), 'wires ClockwiseParticleShowcase')
  assert.ok(auth.includes('detectAppRuntime()'), 'gates mobile welcome modal via detectAppRuntime()')
  assert.ok(auth.includes('useI18n()'), 'uses useI18n() for EN/TE/HI')
  assert.ok(auth.includes('LANGUAGE_OPTIONS'), 'renders EN/HI/TE language picker')
  assert.ok(auth.includes('Welcome to SEVA.GIS'), 'includes Welcome to SEVA.GIS heading')
  assert.ok(auth.includes('Remember me on this device'), 'includes user-controlled Remember me checkbox')
  assert.ok(auth.includes('sessionStorage.setItem(SESSION_KEY'), 'stores unchecked remember-me sessions in sessionStorage')
  assert.ok(auth.includes('confirmPassword'), 'validates password confirmation on sign up')
  assert.ok(auth.includes('submitGuestName'), 'prompts for guest display name before entering')
  assert.ok(!/if\s*\(\s*!id\s*\|\|\s*id\s*===\s*GUEST\s*\)/.test(auth), 'no silent guest bypass on boot')
  assert.ok(auth.includes('v4.7.0') && auth.includes('Apache-2.0'), 'shows v4.7.0 and Apache-2.0')
})

test('ClockwiseParticleShowcase.tsx renders real 10s canvas atom dispersion with zero connecting lines or transport controls', () => {
  const showcase = readSrc('src/components/ClockwiseParticleShowcase.tsx')

  assert.ok(showcase.includes('<canvas'), 'uses HTML5 <canvas>')
  assert.ok(showcase.includes('requestAnimationFrame'), 'animates particles via requestAnimationFrame')
  assert.ok(showcase.includes('CLOCKWISE_INTERVAL_MS'), 'uses 10s CLOCKWISE_INTERVAL_MS')
  assert.ok(showcase.includes('dial.reducedMotion'), 'respects prefers-reduced-motion')
  assert.ok(showcase.includes('v4.7.0') && showcase.includes('Apache-2.0'), 'displays v4.7.0 and Apache-2.0')

  for (const forbidden of [
    'lineTo',
    '<line',
    'Previous Step',
    'Pause Auto-Cycle',
    'Next Step',
    'Domain Intelligence',
    'rustgis',
    'Rust GIS',
  ]) {
    assert.ok(!showcase.includes(forbidden), `ClockwiseParticleShowcase.tsx must not contain "${forbidden}"`)
  }
})
