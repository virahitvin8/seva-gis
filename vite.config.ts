import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import {
  recordSecurityAccessEvent,
  getSecurityAuditData,
  generateSecurityAuditCsv,
  clearSecurityAuditLogs,
  getClientIp,
  lookupIpInfo,
  recordSecurityLoginEvent,
  getSecurityLoginsData,
} from './server/securityAuditCore.js'
import { dispatchReportEmail } from './server/directMailService.js'
import { applyCorsHeaders } from './server/corsPolicy.js'
import { createScoutSession, submitScoutData, getScoutSession } from './server/scoutBeaconService.js'
// @ts-expect-error untyped JS module
import { handleGoogleOAuthRoutes } from './server/googleOAuthCore.js'

import siteConfiguration from './.figma/make/site.json' with { type: 'json' }


// Vite config — https://vitejs.dev/config/
function resolveBuildStamp() {
  let pkgVersion = '4.7.0'
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf-8'))
    if (pkg?.version) pkgVersion = pkg.version
  } catch { }

  let gitCommit = (process.env.VITE_GIT_SHA || process.env.GITHUB_SHA || '').slice(0, 7)
  let gitCount = Number(process.env.VITE_BUILD_NUMBER || process.env.GITHUB_RUN_NUMBER || 0)
  if (!gitCommit) {
    try {
      gitCommit = execSync('git rev-parse --short HEAD', { cwd: import.meta.dirname, encoding: 'utf-8' }).trim()
    } catch {
      gitCommit = 'local'
    }
  }
  if (!gitCount) {
    try {
      gitCount = Number(execSync('git rev-list --count HEAD', { cwd: import.meta.dirname, encoding: 'utf-8' }).trim()) || 48
    } catch {
      gitCount = 48
    }
  }
  return {
    version: process.env.VITE_APP_VERSION || pkgVersion,
    commit: gitCommit || 'local',
    buildNumber: gitCount,
    buildDate: new Date().toISOString(),
    apkVersionCode: Number(process.env.VITE_APK_VERSION_CODE || 48),
  }
}

function sevaVersionStampPlugin(stamp: ReturnType<typeof resolveBuildStamp>): Plugin {
  return {
    name: 'seva-version-stamp',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist')
      const versionPath = path.join(distDir, 'version.json')
      if (fs.existsSync(versionPath)) {
        try {
          const existing = JSON.parse(fs.readFileSync(versionPath, 'utf-8'))
          const updated = {
            ...existing,
            version: stamp.version,
            commit: stamp.commit,
            buildNumber: stamp.buildNumber,
            buildDate: stamp.buildDate,
            apkVersionCode: stamp.apkVersionCode,
          }
          fs.writeFileSync(versionPath, JSON.stringify(updated, null, 2))
        } catch { }
      }
      const updatesDir = path.join(distDir, 'updates')
      const latestOtaPath = path.join(updatesDir, 'latest.json')
      if (fs.existsSync(latestOtaPath)) {
        try {
          const existingOta = JSON.parse(fs.readFileSync(latestOtaPath, 'utf-8'))
          const updatedOta = {
            ...existingOta,
            appVersion: stamp.version,
            version: stamp.version,
            buildVersion: stamp.buildNumber,
            buildNumber: stamp.buildNumber,
            commit: stamp.commit,
            apkVersionCode: stamp.apkVersionCode,
            lastChecked: stamp.buildDate,
          }
          fs.writeFileSync(latestOtaPath, JSON.stringify(updatedOta, null, 2))
        } catch { }
      }
      const swPath = path.join(distDir, 'sw.js')
      if (fs.existsSync(swPath)) {
        try {
          const sw = fs.readFileSync(swPath, 'utf-8')
          const swVer = `${stamp.version}-${stamp.commit}-${stamp.buildNumber}`
          fs.writeFileSync(swPath, sw.replace(/__SEVA_SW_VERSION__/g, swVer))
        } catch { }
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  // .figma/make/deploy-preview passes `--mode development` for cached-preview builds.
  const emitSourcemaps = mode === 'development'
  const buildStamp = resolveBuildStamp()

  return {
    define: {
      __SEVA_APP_VERSION__: JSON.stringify(buildStamp.version),
      __SEVA_BUILD_COMMIT__: JSON.stringify(buildStamp.commit),
      __SEVA_BUILD_NUMBER__: JSON.stringify(buildStamp.buildNumber),
      __SEVA_BUILD_DATE__: JSON.stringify(buildStamp.buildDate),
      __SEVA_APK_VERSION_CODE__: JSON.stringify(buildStamp.apkVersionCode),
    },
    base: process.env.BASE_PATH ? process.env.BASE_PATH : process.env.FIGMA_PUBLIC_URL ? `${process.env.FIGMA_PUBLIC_URL}/` : '/',
    build: {
      emptyOutDir: true,
      sourcemap: process.env.SOURCEMAP ? true : (emitSourcemaps ? 'inline' : false),
      minify: !emitSourcemaps,
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) return 'vendor-three'
            if (id.includes('node_modules/maplibre-gl')) return 'vendor-maplibre'
            if (id.includes('node_modules/leaflet')) return 'vendor-leaflet'
            if (id.includes('node_modules/lucide-react')) return 'vendor-icons'
            if (id.includes('node_modules/geolib')) return 'vendor-geo'
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      sevaVersionStampPlugin(buildStamp),
      sevaEmailServerPlugin(),
      sevaGoogleAuthDevPlugin(),
      sevaScoutBeaconPlugin(),
      sevaSecurityAuditPlugin(),
      figmaSiteConfiguration(siteConfiguration),
      figmaErrorOverlayReplay(),
      figmaReactRefreshBoundaryFallback(),
      figmaMakeKitPlugin({ storiesGlob: '/src/**/*.stories.{ts,tsx,js,jsx}' }),
    ],
    optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'motion/react'] },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    server: {
      host: process.env.FIGMA_DEV_SERVER_HOST || '0.0.0.0',
      port: parseInt(process.env.PORT || '8443'),
      strictPort: true,
      watch: {
        ignored: [
          '**/.figma/**',
        ],
      },
    },
    preview: {
      host: process.env.FIGMA_DEV_SERVER_HOST || '0.0.0.0',
      port: parseInt(process.env.PORT || '8443'),
    },
  }
})

/** Vite dev middleware for Google OAuth status, URL, callback & single-use ticket exchange */
function sevaGoogleAuthDevPlugin(): Plugin {
  return {
    name: 'seva-google-auth-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlPath = (req.url || '/').split('?')[0]
        if (!urlPath.startsWith('/api/auth/google/')) {
          return next()
        }
        const handled = await handleGoogleOAuthRoutes(req, res, urlPath)
        if (!handled) return next()
      })
    },
  }
}

/** Vite server middleware to proxy /api/send-report directly to EmailOctopus API */

/** Vite server middleware for SEVA.GIS Security Breach & IP Forensics API */
function sevaSecurityAuditPlugin(): Plugin {
  return {
    name: 'seva-security-audit',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || '/'
        const urlPath = url.split('?')[0]

        if (urlPath === '/api/opensms-proxy' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString()
          })
          req.on('end', async () => {
            try {
              const payload = JSON.parse(body || '{}')
              let target = (payload.serverUrl || 'http://10.65.171.208:9292/sms/').trim()
              if (!target.endsWith('/')) target += '/'

              const headers: Record<string, string> = {
                'Content-Type': 'application/json'
              }
              if (payload.apiKey && payload.apiKey.trim()) {
                headers['Authorization'] = `Bearer ${payload.apiKey.trim()}`
              }

              const proxyRes = await fetch(target, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  number: payload.number,
                  text: payload.text
                }),
                signal: AbortSignal.timeout(10000)
              })

              const data = await proxyRes.json().catch(() => ({}))
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify(data))
            } catch (err: any) {
              res.statusCode = 502
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ error: err.message || 'Failed to proxy OpenSMS request' }))
            }
          })
          return
        }

        if (urlPath === '/api/security/telemetry' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString()
          })
          req.on('end', async () => {
            try {
              const payload = JSON.parse(body || '{}')
              const record = await recordSecurityAccessEvent(req, payload)
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: true, recorded: record }))
            } catch (err: any) {
              res.statusCode = 400
              res.end(JSON.stringify({ error: err.message }))
            }
          })
          return
        }


        if (urlPath === '/api/security/login' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString()
          })
          req.on('end', async () => {
            try {
              const payload = JSON.parse(body || '{}')
              const loginRecord = await recordSecurityLoginEvent(req, payload)
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: true, login: loginRecord }))
            } catch (err: any) {
              res.statusCode = 400
              res.end(JSON.stringify({ error: err.message }))
            }
          })
          return
        }

        if (urlPath === '/api/security/logins' && req.method === 'GET') {
          const data = getSecurityLoginsData()
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(data))
          return
        }

        if (urlPath === '/api/security/audit' && req.method === 'GET') {
          const data = getSecurityAuditData()
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(data))
          return
        }

        if (urlPath === '/api/security/export' && req.method === 'GET') {
          const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
          const format = parsed.searchParams.get('format') || 'csv'
          if (format === 'json') {
            const data = getSecurityAuditData()
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Content-Disposition', `attachment; filename="SEVA_GIS_Security_Breach_Audit_${Date.now()}.json"`)
            res.end(JSON.stringify(data.records, null, 2))
            return
          }
          const csv = generateSecurityAuditCsv()
          res.setHeader('Content-Type', 'text/csv; charset=utf-8')
          res.setHeader('Content-Disposition', `attachment; filename="SEVA_GIS_Security_Breach_Audit_${Date.now()}.csv"`)
          res.end(csv)
          return
        }

        if (urlPath === '/api/security/clear' && req.method === 'POST') {
          clearSecurityAuditLogs()
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ success: true, message: 'Security breach audit logs reset.' }))
          return
        }

        if (urlPath === '/api/security/my-ip' && req.method === 'GET') {
          const ip = getClientIp(req)
          try {
            const geo = await lookupIpInfo(ip)
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ ip, network: geo }))
          } catch (err: any) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ ip, error: err.message }))
          }
          return
        }

        // Passive recording on page routes
        if (req.method === 'GET' && !urlPath.startsWith('/api/') && !urlPath.startsWith('/@') && !urlPath.startsWith('/src/') && !urlPath.startsWith('/node_modules/') && !urlPath.match(/\.(js|ts|tsx|css|png|jpg|jpeg|svg|ico|woff2?|map|wasm)$/i)) {
          recordSecurityAccessEvent(req).catch(() => { })
        }

        next()
      })
    },
  }
}

function sevaEmailServerPlugin(): Plugin {
  return {
    name: 'seva-email-server',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url === '/api/send-report') {
          applyCorsHeaders(req, res)
          if (req.method === 'OPTIONS') {
            res.statusCode = 204
            res.end()
            return
          }
        }
        if (req.url === '/api/send-report' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString()
          })
          req.on('end', async () => {
            try {
              const payload = JSON.parse(body || '{}')
              const email = (payload.email || payload.recipientEmail || '').trim()
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                res.statusCode = 400
                res.setHeader('Content-Type', 'application/json; charset=utf-8')
                res.end(JSON.stringify({ success: false, error: 'A valid recipient email is required' }))
                return
              }

              const result = await dispatchReportEmail(payload)
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({
                success: Boolean(result.delivered),
                delivered: Boolean(result.delivered),
                needsClientFallback: Boolean(result.needsClientFallback),
                recipient: email,
                transport: result.transport,
                message: result.message || `Report processed for ${email}.`,
              }))
            } catch (err: any) {
              console.error('[Vite /api/send-report] Error:', err.message)
              res.statusCode = 500
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: false, error: err.message || 'Failed to dispatch report email' }))
            }
          })
          return
        }
        next()
      })
    },
  }
}

function sevaScoutBeaconPlugin(): Plugin {
  return {
    name: 'seva-scout-beacon',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || ''
        const [urlPath] = url.split('?')

        if (urlPath === '/api/scout-beacon/create' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: Buffer) => { body += chunk.toString() })
          req.on('end', () => {
            try {
              const payload = JSON.parse(body || '{}')
              const session = createScoutSession(payload)
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: true, sessionId: session.sessionId, session }))
            } catch (err: any) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: false, error: err.message }))
            }
          })
          return
        }

        if (urlPath === '/api/scout-beacon/status' && req.method === 'GET') {
          const parsed = new URL(url, 'http://localhost')
          const sessionId = parsed.searchParams.get('sessionId')
          if (!sessionId) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ success: false, error: 'sessionId required' }))
            return
          }
          const session = getScoutSession(sessionId)
          if (!session) {
            res.statusCode = 404
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ success: false, error: 'Session not found' }))
            return
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ success: true, session }))
          return
        }

        if (urlPath === '/api/scout-beacon/submit' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: Buffer) => { body += chunk.toString() })
          req.on('end', () => {
            try {
              const payload = JSON.parse(body || '{}')
              const sessionId = payload.sessionId
              if (!sessionId) {
                res.statusCode = 400
                res.setHeader('Content-Type', 'application/json; charset=utf-8')
                res.end(JSON.stringify({ success: false, error: 'sessionId required' }))
                return
              }
              const result = submitScoutData(sessionId, payload)
              if (!result.success) {
                res.statusCode = 400
                res.setHeader('Content-Type', 'application/json; charset=utf-8')
                res.end(JSON.stringify({ success: false, error: result.error }))
                return
              }
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: true, session: result.session }))
            } catch (err: any) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: false, error: err.message }))
            }
          })
          return
        }

        next()
      })
    },
  }
}

type FigmaSiteConfiguration = {
  title?: string
  description?: string
  language?: string
  robots?: {
    index?: boolean
  }
  icons?: {
    icon?: string
  }
  openGraph?: {
    image?: string
  }
  analytics?: {
    googleAnalyticsId?: string
  }
  customScripts?: {
    headStart?: string
    headEnd?: string
    bodyStart?: string
    bodyEnd?: string
  }
  accessibility?: {
    addBypassLinks?: boolean
  }
}

/** Applies /.figma/make/site.json to the generated document shell. */
function figmaSiteConfiguration(config: FigmaSiteConfiguration): Plugin {
  function sanitizeHtmlValue(value: string | undefined): string {
    return value?.replace(/[^a-zA-Z0-9_-]/g, '') || ''
  }
  function escapeHtmlText(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  function replaceHtmlCommentSlot(html: string, slotName: string, content: string): string {
    return html.replace(`<!-- ${slotName} -->`, content)
  }

  const title = config.title ?? "Figma Make App"
  const description = config.description ?? ''
  const favicon = config.icons?.icon ?? ''
  const socialImage = config.openGraph?.image ?? ''
  const language = sanitizeHtmlValue(config.language) || 'en'
  const googleAnalyticsId = sanitizeHtmlValue(config.analytics?.googleAnalyticsId)
  const headStart = config.customScripts?.headStart ?? ''
  const headEnd = config.customScripts?.headEnd ?? ''
  const bodyStart = config.customScripts?.bodyStart ?? ''
  const bodyEnd = config.customScripts?.bodyEnd ?? ''
  const robotsTxt = config.robots?.index === false ? 'User-agent: *\nDisallow: /\n' : ''

  return {
    name: 'figma-site-configuration',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!robotsTxt || req.url?.split('?')[0] !== '/robots.txt') return next()

        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(robotsTxt)
      })
    },
    generateBundle() {
      if (!robotsTxt) return

      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: robotsTxt,
      })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        let result = html
        result = replaceHtmlCommentSlot(result, 'figma:lang', language)
        result = replaceHtmlCommentSlot(result, 'figma:title', escapeHtmlText(title))
        result = replaceHtmlCommentSlot(result, 'figma:head-start', headStart)
        result = replaceHtmlCommentSlot(result, 'figma:head-end', headEnd)
        result = replaceHtmlCommentSlot(result, 'figma:body-start', bodyStart)
        result = replaceHtmlCommentSlot(result, 'figma:body-end', bodyEnd)

        const tags: HtmlTagDescriptor[] = []
        if (description) {
          tags.push({ tag: 'meta', attrs: { name: 'description', content: description }, injectTo: 'head' })
        }
        if (config.robots?.index === false) {
          tags.push({ tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' }, injectTo: 'head' })
        }
        if (favicon) {
          tags.push({ tag: 'link', attrs: { rel: 'icon', href: favicon }, injectTo: 'head' })
        }
        if (title) {
          tags.push({ tag: 'meta', attrs: { property: 'og:title', content: title }, injectTo: 'head' })
        }
        if (description) {
          tags.push({ tag: 'meta', attrs: { property: 'og:description', content: description }, injectTo: 'head' })
        }
        if (socialImage) {
          tags.push(
            { tag: 'meta', attrs: { property: 'og:image', content: socialImage }, injectTo: 'head' },
            { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' },
            { tag: 'meta', attrs: { name: 'twitter:image', content: socialImage }, injectTo: 'head' },
          )
        }

        if (googleAnalyticsId) {
          tags.push(
            {
              tag: 'script',
              attrs: {
                async: true,
                src: `https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}`,
              },
              injectTo: 'head',
            },
            {
              tag: 'script',
              children: `
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', ${JSON.stringify(googleAnalyticsId)});
`,
              injectTo: 'head',
            },
          )
        }

        if (config.accessibility?.addBypassLinks) {
          tags.push(
            {
              tag: 'style',
              children: `
  .figma-bypass-link {
    position: fixed;
    top: 8px;
    left: 8px;
    z-index: 2147483647;
    transform: translateY(-150%);
    border-radius: 6px;
    background: #111827;
    color: #fff;
    padding: 8px 12px;
    font: 600 14px/1.2 system-ui, sans-serif;
    text-decoration: none;
  }
  .figma-bypass-link:focus {
    transform: translateY(0);
  }
`,
              injectTo: 'head',
            },
            {
              tag: 'a',
              attrs: { class: 'figma-bypass-link', href: '#root' },
              children: 'Skip to content',
              injectTo: 'body-prepend',
            },
          )
        }

        return {
          html: result,
          tags,
        }
      },
    },
  }
}

/**
 * Replay the most recent build error to clients that connect after
 * it was first broadcast. Vite buffers an error payload only while
 * no clients are connected and clears the buffer on the first
 * reconnect (see `bufferedMessage` in `createWebSocketServer`), so
 * if the preview iframe reloads after Vite already delivered an
 * error to a live socket, the new socket misses the payload and
 * the overlay stays hidden even though the build is still broken.
 * We intercept `ws.send` to remember the latest error and replay
 * it on every new connection; the cache clears on a successful
 * `update` or `full-reload` so a stale overlay can't survive a
 * fixed build.
 */
function figmaErrorOverlayReplay(): Plugin {
  return {
    name: 'figma-error-overlay-replay',
    apply: 'serve',
    configureServer(server) {
      let lastError: object | null = null

      const origSend = server.ws.send.bind(server.ws) as (...args: any[]) => void
      server.ws.send = ((...args: any[]) => {
        const payload = args[0]
        if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
          const type = (payload as { type?: string }).type
          if (type === 'error') {
            lastError = payload as object
          } else if (type === 'update' || type === 'full-reload') {
            lastError = null
          }
        }
        return origSend(...args)
      }) as typeof server.ws.send

      server.ws.on('connection', (socket) => {
        if (lastError !== null) {
          socket.send(JSON.stringify(lastError))
        }
      })
    },
  }
}

/**
 * Reload when a module that previously defined a React Refresh boundary stops
 * defining one. This happens when an agent moves a component into a new file
 * and replaces the old module with a re-export:
 *
 *   export { default } from './app/App'
 *
 * Vite otherwise accepts the update using the previous module's HMR boundary,
 * but the re-export-only transform no longer registers a replacement for the
 * mounted component family. React reports a successful refresh while leaving
 * the old tree mounted until the page is reloaded.
 */
function figmaReactRefreshBoundaryFallback(): Plugin {
  type ModuleNode = import('vite').ModuleNode
  const hadRefreshBoundary = new Map<string, boolean>()
  const lostRefreshBoundaries = new Set<string>()
  let sendFullReload: (() => void) | null = null

  return {
    name: 'figma-react-refresh-boundary-fallback',
    apply: 'serve',
    enforce: 'post',
    configureServer(server) {
      sendFullReload = () => server.ws.send({ type: 'full-reload', path: '*' })
    },
    handleHotUpdate({ modules, server, timestamp }) {
      if (lostRefreshBoundaries.size === 0) return

      const visited = new Set<ModuleNode>()
      const pending = [...modules]
      while (pending.length > 0) {
        const current = pending.pop()
        if (!current || visited.has(current)) continue
        visited.add(current)

        const moduleId = current.id?.split('?')[0]
        if (moduleId && lostRefreshBoundaries.has(moduleId)) {
          const invalidated = new Set<ModuleNode>()
          for (const updatedModule of modules) {
            server.moduleGraph.invalidateModule(updatedModule, invalidated, timestamp, true)
          }
          sendFullReload?.()
          return []
        }

        pending.push(...current.importers)
      }
    },
    transform(code, id) {
      if (!/\.[jt]sx?(?:\?|$)/.test(id) || id.includes('/node_modules/')) return null

      const moduleId = id.split('?')[0] ?? id
      const hasRefreshBoundary = code.includes('registerExportsForReactRefresh')
      const previousHadRefreshBoundary = hadRefreshBoundary.get(moduleId)
      hadRefreshBoundary.set(moduleId, hasRefreshBoundary)

      if (hasRefreshBoundary) lostRefreshBoundaries.delete(moduleId)
      if (previousHadRefreshBoundary && !hasRefreshBoundary) {
        lostRefreshBoundaries.add(moduleId)
        queueMicrotask(() => sendFullReload?.())
      }

      return null
    },
  }
}

/**
 * Serves a blank render-target page at /.figma/make/kit.html that
 * the Figma preview script drives directly. The page exposes a
 * registry of every file matching `storiesGlob` on
 * window.__FIGMA__.stories so the design surface can dynamically
 * import + mount each entry into its own grid view.
 *
 * Dev-only: `apply: 'serve'` gates the plugin to `vite dev`. Prod
 * builds (`vite build`) skip it entirely so the route doesn't leak
 * into shipped bundles.
 */
function figmaMakeKitPlugin(options: { storiesGlob: string | string[] }): Plugin {
  const storiesGlob = Array.isArray(options.storiesGlob) ? options.storiesGlob : [options.storiesGlob]
  const ROUTE = '/.figma/make/kit.html'
  const VIRTUAL_ID = 'virtual:figma-stories'
  const RESOLVED_ID = '\0' + VIRTUAL_ID
  const STORIES_MODULE = `export const stories = import.meta.glob(${JSON.stringify(storiesGlob)})`
  const HTML_BOOTSTRAP = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body>
<div id="figma-make-kit-root"></div>
<script type="module">
  import { stories } from 'virtual:figma-stories'
  window.__FIGMA__ = Object.assign(window.__FIGMA__ ?? {}, { stories })
  window.dispatchEvent(new CustomEvent('figma.ready'))
</script>
</body>
</html>`

  return {
    name: 'figma-make-kit',
    apply: 'serve',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID
      return null
    },
    load(id) {
      if (id !== RESOLVED_ID) return null
      return STORIES_MODULE
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || ''
        if (url.split('?')[0] !== ROUTE) return next()

        try {
          res.setHeader('Content-Type', 'text/html')
          res.end(await server.transformIndexHtml(url, HTML_BOOTSTRAP))
        } catch (err) {
          next(err as Error)
        }
      })
    },
  }
}
