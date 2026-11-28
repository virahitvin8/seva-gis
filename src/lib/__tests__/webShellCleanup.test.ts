import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { humanizeAoiCondition } from '../humanizeMetrics'
import { detectAppRuntime } from '../appRuntime'
import { submitGroundBeaconPayload, createRemoteScoutSession } from '../scoutBeaconService'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../..')

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(srcDir, relPath), 'utf8')
}

test('App.tsx wires dual mode with useUIMode and LiteShell, locking isApp strictly to lite', () => {
  const app = readSrc('App.tsx')
  assert.match(app, /import\s+\{\s*useUIMode\s*\}\s+from\s+'\.\/lib\/uiMode'/)
  assert.match(app, /import\s+LiteShell\s+from\s+'\.\/components\/LiteShell'/)
  assert.match(app, /const\s+\{\s*mode,\s*setMode,\s*isApp,\s*canSwitchMode\s*\}\s*=\s*useUIMode\(\)/)
  assert.match(app, /const\s+effectiveMode\s*=\s*isApp\s*\?\s*'lite'\s*:\s*mode/)
  assert.match(app, /if\s*\(effectiveMode\s*===\s*'lite'\)/)
  assert.match(app, /<LiteShell[\s\S]*onSaveWalkedBoundary=\{handleSaveWalkedBoundary\}/)
  assert.match(app, /canSwitchMode\s*&&\s*!isApp[\s\S]*className="mode-toggle-pill"/)
  assert.match(app, /🌱[\s\S]*mode\.simplePill[\s\S]*🛰️[\s\S]*mode\.proPill/)

  assert.equal(detectAppRuntime({ Capacitor: { isNativePlatform: () => true }, location: { search: '' } }), true)
  assert.equal(detectAppRuntime({ location: { search: '' }, navigator: { userAgent: 'Mozilla/5.0 Chrome/120' } }), false)
})

test('App.tsx cleans topbar/sidebar, moves NAVI Field Guide next to Sign Out, embeds InlineHandyGpsBar, and deletes banned panels', () => {
  const app = readSrc('App.tsx')

  const topbarMatch = app.match(/<header className="topbar">([\s\S]*?)<\/header>/)
  assert.ok(topbarMatch, 'Expected <header className="topbar">')
  const topbarHtml = topbarMatch[1]
  assert.match(topbarHtml, /mode-toggle-pill/)
  // "Powered by open data" belongs next to Sign Out in the bottom rail, not the top bar.
  assert.doesNotMatch(topbarHtml, /shell\.poweredBy/)
  assert.match(topbarHtml, /<Lang\/>/)
  assert.match(topbarHtml, /aria-label="Notifications"/)
  assert.match(topbarHtml, /top-drive-btn/)
  assert.match(topbarHtml, /top-avatar/)
  assert.doesNotMatch(topbarHtml, /top-tour|mitraTour|popTeam|NodeStudio|1,000 Repos|Gemini 4 Argon|Field Suite|Terminal|Ask Friend/)

  // Ensure Resources nav no longer hosts mitraTour and .bottom-nav hosts NAVI Field Guide beside Sign Out
  const resourcesNavMatch = app.match(/className="nav-label resources-label"[\s\S]*?<nav>([\s\S]*?)<\/nav>/)
  assert.ok(resourcesNavMatch, 'Expected Resources nav')
  assert.doesNotMatch(resourcesNavMatch[1], /mitraTour|naviFieldGuide|seva-tour/)

  const bottomNavMatch = app.match(/<div className="bottom-nav">([\s\S]*?)<\/div>\s*<\/aside>/)
  assert.ok(bottomNavMatch, 'Expected .bottom-nav inside <aside>')
  assert.match(bottomNavMatch[1], /naviFieldGuide/)
  assert.match(bottomNavMatch[1], /t\('shell\.poweredBy'\)/)
  assert.match(bottomNavMatch[1], /data-tour-id="pro-signout"/)
  assert.match(bottomNavMatch[1], /className="logout"/)

  // Banned removals
  const bannedPatterns = [
    /NodeWorkflowBuilder/,
    /SpatialAutomationRegistry/,
    /GeminiArgonAdvisorModal/,
    /MobileFieldSuite/,
    /FinancialSummaryTerminal/,
    /RemoteFieldScoutModal/,
    /FieldScoutCapturer/,
    /GroundTruthCard/,
    /1,000 Repos/,
    /Gemini 4 Argon/,
    /Field Suite/,
    /Ask Friend on Field/,
    /mobile-banner-friendly/,
    /analysis-intent-container/,
    /loadAnalysisIntent/,
    /showRemoteScout/,
    /showNodeStudio/,
    /showTerminal/,
  ]
  for (const pat of bannedPatterns) {
    assert.doesNotMatch(app, pat, `Banned pattern ${pat} still present in App.tsx`)
  }

  // InlineHandyGpsBar embedded
  assert.match(app, /import\s+InlineHandyGpsBar\s+from\s+'\.\/components\/InlineHandyGpsBar'/)
  assert.match(app, /<InlineHandyGpsBar\s+farm=\{farm\s*\|\|\s*DEFAULT_FARM\}\s+onSaveWalkedBoundary=\{handleSaveWalkedBoundary\}\s*\/>/)
})

test('Mitra.tsx & App.tsx provide unique data-tour-id targets, smooth center scroll, and clean Finish/Skip', () => {
  const app = readSrc('App.tsx')
  const mitra = readSrc('Mitra.tsx')

  const requiredTourIds = [
    'pro-nav',
    'pro-add-area',
    'pro-map',
    'pro-handy-gps',
    'pro-intelligence',
    'pro-water-plan',
    'pro-analysis-lab',
    'pro-export-dispatch',
    'pro-report-btn',
    'pro-navi-guide',
    'pro-signout',
  ]
  for (const id of requiredTourIds) {
    const matches = app.match(new RegExp(`data-tour-id="${id}"`, 'g')) || []
    assert.equal(matches.length, 1, `Expected data-tour-id="${id}" exactly once in App.tsx, found ${matches.length}`)
    assert.ok(mitra.includes(`data-tour-id="${id}"`), `Expected Mitra.tsx to reference data-tour-id="${id}"`)
  }

  // Duplicate inner section IDs removed
  assert.doesNotMatch(app, /<div id="section-agro-water">/)
  assert.doesNotMatch(app, /<div id="section-intelligence-lab">/)
  assert.doesNotMatch(app, /<div id="section-measurement-tools">/)

  // Smooth scrollIntoView & clean termination hooks in Mitra.tsx
  assert.match(mitra, /scrollIntoView\(\{\s*behavior:\s*'smooth',\s*block:\s*'center'\s*\}\)/)
  assert.match(mitra, /seva-tour-reveal/)
  assert.match(mitra, /MutationObserver/)
  assert.match(mitra, /if\s*\(!step\)\s*return\s+null/)
  assert.match(mitra, /i\s*>=\s*steps\.length\s*-\s*1\s*\?\s*'Finish'\s*:\s*'Next'/)
  assert.match(mitra, /onClick=\{handleSkipAll\}/)
})

test('Modals in App.tsx and RemoteFieldScoutModal.tsx use crisp high-contrast white cards with Escape & X close', () => {
  const app = readSrc('App.tsx')
  const scoutModal = readSrc('components/RemoteFieldScoutModal.tsx')

  assert.match(app, /className="modal modal-card-white"/)
  assert.match(app, /background:\s*'#ffffff',\s*color:\s*'#0f172a'/)
  assert.match(app, /if\s*\(e\.key\s*===\s*'Escape'\)\s*setModal\(''\)/)
  assert.match(app, /onClick=\{\(\)\s*=>\s*setModal\(''\)\}/)

  assert.match(scoutModal, /background:\s*'#ffffff'/)
  assert.match(scoutModal, /color:\s*'#0f172a'/)
  assert.match(scoutModal, /e\.key\s*===\s*'Escape'/)
  assert.match(scoutModal, /aria-label="Close modal"/)
})

test('WaterPanel.tsx and IrrigationDecisionCard.tsx keep only the 3 water plan items and show Data unavailable on API error', () => {
  const waterPanel = readSrc('WaterPanel.tsx')
  const irrCard = readSrc('IrrigationDecisionCard.tsx')

  assert.doesNotMatch(waterPanel, /regionalWeatherFallback/)
  assert.doesNotMatch(waterPanel, /function\s+Profile|wt-profile|Borewells|Pipelines|soilItems|drainItems|budget|SourceNote/)
  assert.match(waterPanel, /common\.dataUnavailable/)
  assert.match(waterPanel, /common\.retry/)

  assert.match(irrCard, /water\.availableMm.*Water available \(mm\)/s)
  assert.match(irrCard, /water\.estimatedVolume.*Estimated Volume \(m³\/L\)/s)
  assert.match(irrCard, /water\.requiredPerDay.*Estimated Water Required per Day/s)
  assert.doesNotMatch(irrCard, /Canopy moisture signal|Rain outlook \(7 d\)/)
})

test('FieldHealthScore.tsx displays neutral AOI Condition (/100 + NDVI + (i) Ref) and ProGisExport.tsx wires WhatsApp, SMS & Email cleanly', () => {
  const fhs = readSrc('FieldHealthScore.tsx')
  assert.match(fhs, /Area of Interest \(AOI\) Condition/)
  assert.match(fhs, /humanizeAoiCondition/)
  assert.match(fhs, /\/100/)
  assert.match(fhs, /NDVI/)
  assert.match(fhs, /aria-label="Reference and verification details"/)
  assert.match(fhs, /NDVI = \(B08 − B04\) \/ \(B08 \+ B04\)/)
  assert.doesNotMatch(fhs, /Crop Growth Stage|Benchmark Check|EXTENDED_CROPS|Ground Talk/)

  // Verify humanizeAoiCondition computes real non-negative /100 score
  const aoi = humanizeAoiCondition({
    areaHa: 1.5,
    analysis: {
      scene: { id: 'S2_TEST', datetime: '2026-11-25T05:00:00Z', cloud: 2 },
      ndvi: { mean: 0.62, min: 0.2, max: 0.8, p10: 0.4, p50: 0.63, p90: 0.77, n: 50 },
      ndwi: { mean: -0.1, min: -0.2, max: 0.05, p10: -0.15, p50: -0.1, p90: 0.0, n: 50 },
      ndmi: { mean: 0.22, min: 0.05, max: 0.35, p10: 0.1, p50: 0.22, p90: 0.31, n: 50 },
      means: { ndwi: -0.1, ndbi: -0.2 },
      stressPct: 5,
      slopePct: 2.0,
      elevMean: 210,
      analysedAt: '2026-11-25T05:10:00Z',
    },
  })
  assert.equal(aoi.hasAnalysis, true)
  assert.equal(aoi.aoiHealthScore, 76)

  const exportPanel = readSrc('ProGisExport.tsx')
  assert.match(exportPanel, /https:\/\/wa\.me\/\?text=/)
  assert.doesNotMatch(exportPanel, /api\.whatsapp\.com\/send/)
  assert.match(exportPanel, /FarmerSmsWhatsAppDispatch/)
  assert.match(exportPanel, /sendReportDirectToEmail/)
  assert.match(exportPanel, /mailtoFallbackUrl/)
  assert.doesNotMatch(exportPanel, /Full GIS Export|Dossier Sharing|Universal GIS Interop|Desktop Suite/)
})

test('submitGroundBeaconPayload falls back across origins cleanly and succeeds offline', async () => {
  const session = await createRemoteScoutSession('North Plot', 'Check moisture')
  const calls: string[] = []
  const origFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('offline in unit test')
  }) as typeof fetch

  try {
    const res = await submitGroundBeaconPayload({
      sessionId: session.sessionId,
      latitude: 17.385,
      longitude: 78.4867,
      accuracy: 2.4,
      altitude: 510,
      heading: 90,
      digipin: '',
      scoutName: 'Field Checker',
    })
    assert.equal(res.success, true)
    assert.ok(calls.some(u => u.endsWith('/api/scout-beacon/submit')))
  } finally {
    globalThis.fetch = origFetch
  }
})
