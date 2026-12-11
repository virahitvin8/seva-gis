import Dexie, { type Table } from 'dexie'

export type User = { id: string; name: string; email: string; salt: string; hash: string; created: number }
export type KV = { id: string; userId: string; key: string; value: string; updated: number }
export type FarmRecord = { id: string; userId: string; name: string; lat: number; lon: number; polygon?: unknown[]; payload: string; updated: number }
export type AnalysisRecord = { id: string; farmId: string; userId: string; kind: string; payload: string; created: number }

class SevaDB extends Dexie {
  users!: Table<User, string>
  kv!: Table<KV, string>
  farms!: Table<FarmRecord, string>
  analyses!: Table<AnalysisRecord, string>
  constructor() {
    super('seva-gis')
    this.version(1).stores({ users: 'id, &email', kv: 'id, userId, key' })
    this.version(2).stores({
      users: 'id, &email',
      kv: 'id, userId, key',
      farms: 'id, userId, updated',
      analyses: 'id, farmId, userId, created',
    })
  }
}
export const db = new SevaDB()

const SESSION = 'seva-session'
export const GUEST = 'guest'
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map(x => x.toString(16).padStart(2, '0')).join('')
const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map(h => parseInt(h, 16)))

async function derive(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: 210000 }, key, 256))
}

export async function register(name: string, email: string, password: string) {
  const cleanName = name.trim()
  if (cleanName.length < 2) throw new Error('Enter your full name (at least 2 characters).')
  email = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('Enter a valid email address.')
  if (!password || password.length < 8) throw new Error('Use a password with at least 8 characters.')
  if (await db.users.where('email').equals(email).count()) throw new Error('An account with this email already exists on this device. Try signing in.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const user: User = { id: crypto.randomUUID(), name: cleanName, email, salt: hex(salt), hash: await derive(password, salt), created: Date.now() }
  await db.users.add(user)
  return user
}

export async function login(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase()
  if (!cleanEmail || !password) throw new Error('Enter both your email and password.')
  const user = await db.users.where('email').equals(cleanEmail).first()
  if (!user || user.hash === 'google_oauth_authenticated' || (await derive(password, unhex(user.salt))) !== user.hash) {
    throw new Error('Email or password is not correct.')
  }
  return user
}

export const sessionId = () => localStorage.getItem(SESSION)
export const setSession = (id: string | null) => { if (id) localStorage.setItem(SESSION, id); else localStorage.removeItem(SESSION) }

const SYSTEM_KEYS = new Set([
  SESSION,
  'seva-guide',
  'seva-lang',
  'seva-guest-name',
  'seva-remembered',
  'seva-bye',
  'seva-mitra-asked',
  'seva-ui-mode',
  'seva-remember-me'
])
const isData = (k: string) => k.startsWith('seva-') && !SYSTEM_KEYS.has(k)
const dataKeys = () => Object.keys(localStorage).filter(isData)
let activeUser: string | null = null
const rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem

export async function registerOrLoginGoogleUser(googleUser: { id: string; name: string; email: string; picture?: string }) {
  const email = (googleUser.email || '').trim().toLowerCase()
  if (!email) throw new Error('Google account did not provide an email address.')
  let user = await db.users.where('email').equals(email).first()
  if (!user) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    user = {
      id: googleUser.id || crypto.randomUUID(),
      name: (googleUser.name || email.split('@')[0]).trim(),
      email,
      salt: hex(salt),
      hash: 'google_oauth_authenticated',
      created: Date.now()
    }
    await db.users.add(user)
  }
  return user
}

import {
  initAccountVault,
  loadFarmsFromFolder,
  scheduleSaveFarmsToFolder,
  deleteAccountFolder,
  saveFarmsToFolder
} from './fs-vault'
import { scheduleSyncUserDataToDrive } from './googleDriveVault'

export async function openWorkspace(userId: string, meta?: { name?: string; email?: string }) {
  // Initialize the dedicated local folder vault for this account on the device (OPFS & OS directory)
  await initAccountVault(userId, meta)

  if ((await db.kv.count()) === 0 && dataKeys().length) {
    for (const k of dataKeys()) await db.kv.put({ id: `${userId}:${k}`, userId, key: k, value: localStorage.getItem(k)!, updated: Date.now() })
    activeUser = userId
    // Mirror to folder
    try {
      const farmsJson = localStorage.getItem('seva-farms')
      if (farmsJson) scheduleSaveFarmsToFolder(userId, JSON.parse(farmsJson))
    } catch {}
    return
  }

  dataKeys().forEach(k => rawRemove.call(localStorage, k))
  const rows = await db.kv.where('userId').equals(userId).toArray()

  let loadedFarmsFromKv = false
  for (const row of rows) {
    if (isData(row.key)) {
      rawSet.call(localStorage, row.key, row.value)
      if (row.key === 'seva-farms') loadedFarmsFromKv = true
    } else if (SYSTEM_KEYS.has(row.key)) {
      void db.kv.delete(row.id)
    }
  }

  // If IndexedDB had no farms for this account, check if they exist in the device's local folder!
  if (!loadedFarmsFromKv) {
    try {
      const folderFarms = await loadFarmsFromFolder(userId)
      if (folderFarms && folderFarms.length > 0) {
        const json = JSON.stringify(folderFarms)
        rawSet.call(localStorage, 'seva-farms', json)
        await db.kv.put({ id: `${userId}:seva-farms`, userId, key: 'seva-farms', value: json, updated: Date.now() })
      }
    } catch (e) {
      console.warn('[DB] Could not hydrate from device folder:', e)
    }
  } else {
    // Sync current farms to the device folder in background
    try {
      const farmsJson = localStorage.getItem('seva-farms')
      if (farmsJson) scheduleSaveFarmsToFolder(userId, JSON.parse(farmsJson))
    } catch {}
  }

  activeUser = userId
}

Storage.prototype.setItem = function (key: string, value: string) {
  rawSet.call(this, key, value)
  if (this === localStorage && activeUser && isData(key)) {
    void db.kv.put({ id: `${activeUser}:${key}`, userId: activeUser, key, value: String(value), updated: Date.now() })
    // If saving farms, auto-save as discrete files into the user's dedicated device folder & Dexie farms table
    if (key === 'seva-farms') {
      try {
        const parsed = JSON.parse(value)
        if (Array.isArray(parsed)) {
          void syncFarmsToDexie(activeUser, parsed)
          scheduleSaveFarmsToFolder(activeUser, parsed)
          scheduleSyncUserDataToDrive(parsed)
        }
      } catch {}
    }
  }
}
Storage.prototype.removeItem = function (key: string) {
  rawRemove.call(this, key)
  if (this === localStorage && activeUser && isData(key)) void db.kv.delete(`${activeUser}:${key}`)
}

export const closeWorkspace = () => { activeUser = null; dataKeys().forEach(k => rawRemove.call(localStorage, k)) }
export const activeUserId = () => activeUser

export async function snapshot(userId: string) {
  const rows = await db.kv.where('userId').equals(userId).toArray()
  return { app: 'SEVA.GIS', version: 1, exported: new Date().toISOString(), data: Object.fromEntries(rows.map(r => [r.key, r.value])) }
}
export async function restore(userId: string, text: string) {
  const parsed = JSON.parse(text)
  if (parsed?.app !== 'SEVA.GIS' || typeof parsed.data !== 'object') throw new Error('This is not a SEVA.GIS backup file.')
  for (const [key, value] of Object.entries(parsed.data as Record<string, string>)) if (isData(key) && typeof value === 'string') {
    rawSet.call(localStorage, key, value)
    await db.kv.put({ id: `${userId}:${key}`, userId, key, value, updated: Date.now() })
    if (key === 'seva-farms') {
      try {
        const parsedFarms = JSON.parse(value)
        if (Array.isArray(parsedFarms)) scheduleSaveFarmsToFolder(userId, parsedFarms)
      } catch {}
    }
  }
}
export async function deleteAccount(userId: string) {
  await db.kv.where('userId').equals(userId).delete()
  await db.farms.where('userId').equals(userId).delete()
  await db.analyses.where('userId').equals(userId).delete()
  await deleteAccountFolder(userId)
  if (userId !== GUEST) await db.users.delete(userId)
}

async function syncFarmsToDexie(userId: string, farms: any[]): Promise<void> {
  try {
    const now = Date.now()
    await db.farms.where('userId').equals(userId).delete()
    if (farms.length > 0) {
      await db.farms.bulkPut(
        farms.map((f, idx) => ({
          id: `${userId}:${String(f?.id || idx)}`,
          userId,
          name: String(f?.name || 'Farm'),
          lat: Number(f?.lat || 0),
          lon: Number(f?.lon || 0),
          polygon: Array.isArray(f?.polygon) ? f.polygon : undefined,
          payload: JSON.stringify(f),
          updated: now,
        }))
      )
    }
  } catch {
    // Non-fatal if IndexedDB is temporarily unavailable
  }
}

export interface DatabaseStorageStats {
  engine: string
  usersCount: number
  kvCount: number
  farmsCount: number
  analysesCount: number
  quotaBytes: number | null
  usageBytes: number | null
  persisted: boolean
  openSourceRepos: Array<{ name: string; repo: string; license: string; role: string }>
}

export const OPEN_SOURCE_DB_STACK = [
  {
    name: 'Dexie.js (IndexedDB)',
    repo: 'https://github.com/dexie/Dexie.js',
    license: 'Apache-2.0',
    role: 'Primary local-first transactional database (users, kv, farms, analyses)',
  },
  {
    name: 'DuckDB-WASM',
    repo: 'https://github.com/duckdb/duckdb-wasm',
    license: 'MIT',
    role: 'In-browser columnar SQL & zonal statistics schema',
  },
  {
    name: 'GeoParquet',
    repo: 'https://github.com/opengeospatial/geoparquet',
    license: 'Apache-2.0',
    role: 'Cloud-native vectorized spatial export schema (EPSG:4326)',
  },
  {
    name: 'GeoLibre',
    repo: 'https://github.com/opengeos/GeoLibre',
    license: 'MIT',
    role: 'Zero-backend client-side GIS & open spatial catalog architecture',
  },
]

export async function getDatabaseStorageStats(userId: string): Promise<DatabaseStorageStats> {
  const [usersCount, kvCount, farmsCount, analysesCount] = await Promise.all([
    db.users.count().catch(() => 0),
    db.kv.where('userId').equals(userId).count().catch(() => 0),
    db.farms.where('userId').equals(userId).count().catch(() => 0),
    db.analyses.where('userId').equals(userId).count().catch(() => 0),
  ])
  let quotaBytes: number | null = null
  let usageBytes: number | null = null
  let persisted = false
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      const est = await navigator.storage.estimate()
      quotaBytes = typeof est.quota === 'number' ? est.quota : null
      usageBytes = typeof est.usage === 'number' ? est.usage : null
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted()
      }
    }
  } catch {}
  return {
    engine: 'IndexedDB (Dexie.js v4) + OPFS',
    usersCount,
    kvCount,
    farmsCount,
    analysesCount,
    quotaBytes,
    usageBytes,
    persisted,
    openSourceRepos: OPEN_SOURCE_DB_STACK,
  }
}

export async function exportOpenGeoDatabase(userId: string): Promise<string> {
  const farmRows = await db.farms.where('userId').equals(userId).toArray().catch(() => [])
  const features = farmRows.map((row) => {
    let parsed: any = {}
    try { parsed = JSON.parse(row.payload) } catch {}
    const ring = Array.isArray(parsed.polygon) && parsed.polygon.length >= 3
      ? parsed.polygon.map((pt: any) => Array.isArray(pt) ? [Number(pt[1] ?? pt[0]), Number(pt[0] ?? pt[1])] : [Number(pt?.lon ?? pt?.lng ?? row.lon), Number(pt?.lat ?? row.lat)])
      : null
    const closedRing = ring && ring.length >= 3
      ? (ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring : [...ring, ring[0]])
      : null
    return {
      type: 'Feature',
      id: row.id,
      properties: {
        name: row.name,
        crop: parsed.crop || null,
        areaHa: parsed.areaHa || null,
        updated: new Date(row.updated).toISOString(),
      },
      geometry: closedRing
        ? { type: 'Polygon', coordinates: [closedRing] }
        : { type: 'Point', coordinates: [row.lon, row.lat] },
    }
  })
  return JSON.stringify({
    type: 'FeatureCollection',
    generator: 'SEVA.GIS Open-Source Database (Dexie.js + GeoParquet/RFC7946)',
    crs: 'EPSG:4326',
    exportedAt: new Date().toISOString(),
    features,
  }, null, 2)
}

