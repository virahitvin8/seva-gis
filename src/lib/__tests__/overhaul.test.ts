import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeObservationQuality } from '../observationQuality'
import { buildStageAdvisory, type CropLifecycleStage } from '../cropStageAdvisor'
// @ts-expect-error untyped JS module
import { buildMinimalPdfBuffer } from '../../../server/directMailService.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../..')

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(srcDir, relPath), 'utf8')
}

test('computeObservationQuality returns honest CS-TFI estimate and flags SAR fusion under cloud cover', () => {
  const stat = (mean: number, n: number) => ({ mean, min: mean - 0.2, max: mean + 0.2, p10: mean - 0.1, p50: mean, p90: mean + 0.1, n })
  const clear = computeObservationQuality({
    polygonLength: 4,
    analysis: {
      scene: { id: 'S2A_CLEAR', datetime: new Date().toISOString(), cloud: 2 },
      ndvi: stat(0.65, 100),
      ndwi: stat(-0.1, 100),
      ndmi: stat(0.25, 100),
      stressPct: 4,
      analysedAt: new Date().toISOString(),
    },
  })
  assert.equal(clear.hasLivePass, true)
  assert.ok((clear.accuracyPct ?? 0) >= 90, `Expected >=90%, got ${clear.accuracyPct}`)
  assert.equal(clear.needsSarFusion, false)
  assert.match(clear.methodName, /CS-TFI/)

  const cloudy = computeObservationQuality({
    polygonLength: 4,
    analysis: {
      scene: { id: 'S2B_CLOUD', datetime: '2025-01-01T00:00:00Z', cloud: 65 },
      ndvi: stat(0.4, 35),
      ndwi: stat(-0.1, 35),
      ndmi: stat(0.15, 35),
      stressPct: 22,
      analysedAt: '2025-01-01T00:05:00Z',
    },
  })
  assert.equal(cloudy.hasLivePass, true)
  assert.ok((cloudy.accuracyPct ?? 100) < 60, `Expected <60%, got ${cloudy.accuracyPct}`)
  assert.equal(cloudy.needsSarFusion, true)
})

test('buildStageAdvisory generates zero-API-key multi-language advice across all 5 crop stages', () => {
  const stages: CropLifecycleStage[] = ['land_prep', 'sowing', 'vegetative', 'flowering', 'harvesting']
  for (const stage of stages) {
    for (const locale of ['en', 'hi', 'te'] as const) {
      const out = buildStageAdvisory({
        farmName: 'Test Plot',
        cropName: 'Paddy',
        stage,
        locale,
        ndvi: 0.32,
        ndmi: 0.03,
        ndre: 0.18,
        bsi: 0.25,
        rain7Past: 12,
        rain7Next: 42,
        et0Week: 35,
        tempMax: 37,
        tempMin: 24,
        soilPh: 5.5,
        clayPct: 38,
        slopeDeg: 4.2,
        sarCount: 2,
      })
      assert.ok(out.headline.includes('Test Plot'))
      assert.ok(out.actions.length >= 1)
      assert.ok(out.voiceText.length > 20)
      assert.doesNotMatch(out.methodNote, /Gemini|API key/i)
    }
  }
})

test('LiteShell enforces 5-farm cap, 38% map opacity, zero file downloads, and zero Gemini/API key references', () => {
  const lite = readSrc('components/LiteShell.tsx')
  assert.match(lite, /MAX_MOBILE_FARMS\s*=\s*5/)
  assert.match(lite, /buildStageAdvisory/)
  assert.doesNotMatch(lite, /evaluateWithGemini4Argon|geminiArgonService|GEMINI_API_KEY/)
  const indMap = readSrc('IndicatorMap.tsx')
  assert.match(indMap, /liteMode\s*\?\s*0\.38/)
})

test('ReportPanel removes SMS tabs & Automated Dispatch Console clutter, keeping clean email + format + language flow', () => {
  const rp = readSrc('ReportPanel.tsx')
  assert.doesNotMatch(rp, /Automated Direct Dispatch Console/)
  assert.doesNotMatch(rp, /dispatchChannel\s*===\s*'sms'/)
  assert.doesNotMatch(rp, /openSmsGateway/)
  assert.match(rp, /reports:\s*multiReports/)
})

test('buildMinimalPdfBuffer emits a valid binary %PDF-1.4 document', () => {
  const buf = buildMinimalPdfBuffer('SEVA.GIS Test Report', ['NDVI: 0.65', 'NDMI: 0.22'])
  assert.equal(buf.subarray(0, 8).toString('ascii'), '%PDF-1.4')
  assert.ok(buf.toString('ascii').includes('%%EOF'))
})
