# SEVA.GIS

A local-first geospatial portal and Android field app that clips open Sentinel-2, Sentinel-1, Copernicus 30 m elevation, ISRIC soil grids, and live Open-Meteo weather strictly to any Area of Interest (AOI) you draw, walk with GPS, or upload — in **English**, **తెలుగు (Telugu)**, and **हिन्दी (Hindi)**. If an upstream feed fails, it renders **"Data unavailable"** with the exact reason and a Retry button rather than making up values.

**[Open SEVA.GIS on the Web](https://sevagis.dpdns.org)** · **[Download Android APK (`v4.7.0`)](https://github.com/virahitvin8/seva-gis/releases/latest/download/seva-gis-latest.apk)** · [Cloudflare Mirror](https://sevagis.is-a.bot) · [Vercel API Edge](https://seva-gis.vercel.app)

## Credit

Created and architected by **N. Akshit Vinay** (MSc GIS & Remote Sensing, BSc Agriculture).

SEVA.GIS is built directly on open public Earth-observation data and open-source tools: **ESA Copernicus** (Sentinel-1, Sentinel-2 L2A, and Copernicus GLO-30 DEM), **ISRIC SoilGrids**, **Open-Meteo**, **NASA POWER**, **IAGA IGRF-14**, **Leaflet**, **MapLibre GL**, and **Turf.js**. Field compasses and pushpins come from **NASA WorldWind Java**; the keyless multi-provider LLM router builds on [`tashfeenahmed/freellmapi`](https://github.com/tashfeenahmed/freellmapi) (MIT); telemetry exports follow [`timmbogner/Farm-Data-Relay-System`](https://github.com/timmbogner/Farm-Data-Relay-System) (MIT); SMS bridging supports [`daslearning-org/OpenSMS`](https://github.com/daslearning-org/OpenSMS) (Apache-2.0); smallholder mobile navigation ergonomics draw from [`virahitvin8/khetmap`](https://github.com/virahitvin8/khetmap) (MIT); and self-hosted email relay recipes adapt Docker/Worker setups under [`deploy/mail/`](deploy/mail/README.md).

Full licenses and attributions are listed in [`CREDITS.md`](CREDITS.md) and [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md). Domain definitions live in [`GLOSSARY.md`](GLOSSARY.md).

## Install

- **Web / PWA:** Open [sevagis.dpdns.org](https://sevagis.dpdns.org) (or the [sevagis.is-a.bot](https://sevagis.is-a.bot) mirror or [seva-gis.vercel.app](https://seva-gis.vercel.app)) in Chrome, Edge, or Safari, then **Add to Home Screen** if you want standalone PWA launch.
- **Android APK:** Download [`seva-gis-latest.apk`](https://github.com/virahitvin8/seva-gis/releases/latest/download/seva-gis-latest.apk) from GitHub Releases (also mirrored in [`releases/seva-gis-latest.apk`](releases/seva-gis-latest.apk)) and allow installing from that source. Uses Capacitor with native `@capacitor/geolocation` and `@capacitor/share`.
- **Docker (GHCR Multi-Arch):** Pull and run the `linux/amd64` + `linux/arm64` Nginx + Node container:
  ```bash
  docker run -p 8080:8080 ghcr.io/virahitvin8/seva-gis:main
  ```
- **QGIS & ArcGIS Plugins:** Install [`public/plugins/seva_gis_qgis_plugin.zip`](public/plugins/seva_gis_qgis_plugin.zip), [`public/plugins/seva_gee_flow_qgis.zip`](public/plugins/seva_gee_flow_qgis.zip), or [`public/plugins/seva_gee_flow_arcgis.zip`](public/plugins/seva_gee_flow_arcgis.zip) in QGIS (`127.0.0.1:8765` bridge) or ArcMap / ArcGIS Pro.
- **Local Development:** Needs Node.js 22+ and `pnpm` (`packageManager: pnpm@9.15.0`).
  ```bash
  git clone https://github.com/virahitvin8/seva-gis.git
  cd seva-gis
  pnpm install --frozen-lockfile --ignore-scripts
  npm run dev
  ```
  The dev server listens on port `8443` with hot reload and local dev middleware for email, security audit, and scout beacon endpoints. Start the standalone backend HTTP server with `npm start` (`server.js`).

## Use

### Sign In, Guest, or Mobile Welcome

- **Continue as Guest** prompts you for a display name before opening the workspace. Your areas of interest stay on your device.
- **Continue with Google** launches an explicit Google Account Picker (`prompt: 'select_account'`) when `VITE_GOOGLE_CLIENT_ID` is configured; if no OAuth Client ID is set on a deployment, it explains that plainly instead of creating a fake demo session.
- **Email Sign Up / Sign In** validates email and password locally and includes a **Remember me on this device** checkbox (`localStorage` when checked, `sessionStorage` when unchecked).
- **Mobile App / Standalone PWA** opens with a **Welcome to SEVA.GIS** sheet offering Guest, Google, Email account setup, and English / తెలుగు / हिन्दी language selection before entering the map.
- Below sign-in on desktop/web, a 10-second clockwise showcase orbits six active geospatial disciplines (`Precision Agriculture`, `Hydrology & Drainage`, `Terrain & Topography`, `Geology & Minerals`, `Soil Health & Hazard`, `Device Vault & Cartography`) with a Canvas atom-dispersion transition (honoring `prefers-reduced-motion`).

### Lite Mode vs. Pro Mode

- **On Mobile App (`isApp`):** Locked to **Lite (Simple) Mode** (`LiteShell`). Tap the top-left **☰** menu to pick or add an Area of Interest, toggle the 7 clipped map layers (**Vegetation / NDVI**, **Moisture / NDMI & NDWI**, **Land Cover**, **Slope & Elevation**, **Soil Profile**, **Weather**, and **Time-Lapse**), check the weather-reactive **AOI Condition (`/100`)** and 3-metric **Water Plan** (**Water available mm**, **Estimated volume m³/L**, **Estimated water required per day**), open any **`(i)`** badge to inspect exact dataset/date/formula citations, walk to named GPS pushpins with live bearing/distance, or share a **Simplified Area Report** via WhatsApp, SMS, Email, print, or native Android share.
- **On Website:** Switch freely between **🌱 Simple** and **🛰️ Pro** with the top-bar pill toggle. **Pro Mode** exposes the full multi-panel workbench alongside the embedded **Inline Handy GPS** bar, interactive clipped MapLibre/Leaflet views, **NAVI Field Guide** tour, field geodesy (DD/DMS/DDM/UTM/MGRS/DIGIPIN, IGRF-14, EGM2008), voice memos with FDRS Arduino/ESP32 header export (`fdrs_node_config.h`), and full satellite band ratios.

## How it works

1. **Draw, walk, or upload an Area of Interest.** Boundaries created on the map, walked via `@capacitor/geolocation` / browser GNSS, or imported from GeoJSON, KML, GPX, or zipped Shapefiles are stored as WGS84 (`EPSG:4326`) polygons inside browser `IndexedDB` (`Dexie`). Coordinates stay local unless you click share or export.
2. **Stream open imagery, terrain, and weather.** Client discovery queries public Sentinel-2 L2A / Sentinel-1 Cloud-Optimized GeoTIFF ranges via STAC/TiTiler (`stacTitiler.ts`, `indicators.ts`) and optional Google Earth Engine server routes (`server/geeServer.ts` via `VITE_API_BASE` / `VITE_EE_API_URL`), alongside Copernicus 30 m DEM, ISRIC SoilGrids, and Open-Meteo with NASA POWER fallback (`weatherService.ts`).
3. **Clip, cloud-mask, and compute honestly.** Sentinel-2 Scene Classification (`SCL`) masks cloud and shadow pixels, inverse polygon masking clips overlays strictly to the active AOI, and spectral bands produce `NDVI`, `NDMI`, `NDWI`, `NDRE`, salinity, burn-scar, and likely mineral-cluster indicators (`geeSpectralEngine.ts`). Mineral layers indicate likely surface clusters (% of AOI pixels over a threshold, never confirmed mineral abundance).
4. **Report and dispatch without vendor lock-in.** Advisory emails send through Vercel `/api/send-report` & `/api/report/send-email` (when SMTP/provider secrets or user-configured mail gateways are set) or client `mailto:` fallback; static hosts (`sevagis.dpdns.org`) relay cross-origin to Vercel (`corsPolicy.js`) or an Apache-2.0 **Mailflare** Cloudflare Worker (`deploy/mail/`). Native Capacitor APKs share reports with `@capacitor/share` and sync updates by polling `/version.json` and `/updates/latest.json`.

### Files

| Path | What it is |
| --- | --- |
| `src/Auth.tsx`, `src/useClockwiseEngine.ts`, `src/components/ClockwiseParticleShowcase.tsx` | Account/Guest/Google/Mobile Welcome gate and 10s canvas clockwise visualizer |
| `src/App.tsx`, `src/Mitra.tsx`, `src/WaterPanel.tsx`, `src/FieldHealthScore.tsx` | Top-level mode router, Pro workbench, NAVI guided tour, 3-metric water card, and AOI condition score |
| `src/lib/uiMode.tsx`, `src/lib/appRuntime.ts` | Dual-mode state (`lite` / `pro`), Capacitor/PWA detection, and app mode locking |
| `src/components/LiteShell.tsx`, `src/lib/humanizeMetrics.ts` | Mobile & Simple shell, `☰` menu, clipped layer checkboxes, weather-reactive sky, and simplified report |
| `src/components/InlineHandyGpsBar.tsx`, `src/IndicatorMap.tsx` | Embedded GNSS HUD, colored pushpin waypoints, boundary walk/draw/upload, 1-to-1 walk-to compass, and clipped AOI map |
| `src/lib/i18n.tsx`, `src/lib/i18nCatalog.ts` | Native English (`en`), Hindi (`hi`), and Telugu (`te`) localization provider and message catalog |
| `src/lib/indicators.ts`, `src/lib/stacTitiler.ts`, `src/services/geeSpectralEngine.ts` | In-browser Sentinel band math, SCL masking, STAC range fetches, and GEE adapter |
| `src/services/weatherService.ts`, `src/services/freeLlmRouter.ts`, `src/services/appUpdateService.ts` | Open-Meteo/NASA POWER weather fetcher, multi-provider LLM cooldown router, and Web/APK OTA update checker |
| `api/send-report.js`, `api/report/send-email.js`, `api/opensms-proxy.js`, `server/corsPolicy.js` | Vercel serverless email/OpenSMS endpoints with explicit origin allow-listing |
| `server.js`, `server/geeServer.ts`, `server/directMailService.js` | Standalone Node HTTP server (`/api/gee/render`, `/api/weather`, `/api/auth/google/*`, `/api/scout-beacon/*`, `/api/bridge/execute`) |
| `capacitor.config.ts`, `android/` | Capacitor 7 Android wrapper (`org.sevagis.app`) with geolocation and share plugins |
| `plugins/`, `public/plugins/` | QGIS (`GPL-3.0-or-later`) and ArcGIS (`Apache-2.0`) desktop bridge plugins |
| `deploy/mail/`, `Dockerfile`, `nginx.conf`, `start.sh` | Self-hosted mail templates (Stalwart, Mailflare Worker, DMS, Mailcow, Eigen) and Cloud Run container config |

## Limits

- **Cloud cover & satellite availability:** Optical Sentinel-2 bands (10–20 m resolution) cannot read through dense clouds. If cloud masking leaves no usable pixels or an API rejects requests, SEVA.GIS shows **"Data unavailable"** with the failure reason instead of guessing numbers. Surface mineral indicators show pixels exceeding spectral ratio thresholds ("likely / indicated"), not confirmed subsurface deposits or abundance.
- **Hosting split (`api/` vs. `server.js`):** Vercel (`seva-gis.vercel.app`) deploys only `/api/send-report`, `/api/report/send-email`, and `/api/opensms-proxy`. Full server routes (`/api/gee/render`, `/api/weather`, `/api/auth/google/*`, `/api/scout-beacon/*`, `/api/security/*`, `/api/bridge/execute`) exist only on the Node `server.js` / Docker runtime (`PORT=8081` behind Nginx in the container). Static GitHub Pages (`sevagis.dpdns.org`) forwards email/OpenSMS requests cross-origin to Vercel or a user-configured Mailflare Worker.
- **`sevagis.is-a.dev` certificate mismatch:** GitHub Pages binds one custom `CNAME` (`sevagis.dpdns.org`), so direct DNS pointing `sevagis.is-a.dev` to GitHub Pages serves GitHub's `*.github.io` certificate (`NET::ERR_CERT_COMMON_NAME_INVALID`). Use [sevagis.dpdns.org](https://sevagis.dpdns.org) or [sevagis.is-a.bot](https://sevagis.is-a.bot), or route `sevagis.is-a.dev` through Vercel Domains / Cloudflare proxy as documented in [`SECURITY.md`](SECURITY.md).
- **Android APK remote URL & cold offline boot:** `capacitor.config.ts` sets `server.url: 'https://sevagis.dpdns.org'` so live website updates sync to installed APKs without rebuilding the APK. If the app is cold-launched completely offline before any page cache has warmed, WebView falls back to `errorPath` rather than serving updated local assets.
- **Google OAuth & automated email delivery:** Interactive Google Account Picker & Drive sync require `VITE_GOOGLE_CLIENT_ID` at build time; automated email dispatch requires configured SMTP/Resend/SendGrid/Brevo credentials or a Cloudflare Mail Worker, otherwise falling back to opening the user's email app (`mailto:`).

## Publishing

Verification commands matching [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
pnpm install --frozen-lockfile --ignore-scripts
npm run typecheck
npm test
npm run i18n:coverage
npm run build
```

`vite build` stamps `dist/version.json` and `dist/updates/latest.json` (default `VITE_APK_VERSION_CODE=48`) so deployed web apps and installed APKs detect updates automatically. Pushing to `main` runs GitHub Pages deployment + debug Android APK multi-asset release (`.github/workflows/deploy.yml` calling `android-build.yml`), `ghcr.io` container builds (`docker.yml`), and optional `@capgo/cli` OTA upload (`seva-mobile-ota.yml` when `CAPGO_API_KEY` is configured). Contributor and security rules are in [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md).

## License

- Core Web App, Server Proxies, Android Wrapper, ArcGIS Toolbox, and Octave Scripts: **Apache License 2.0** ([`LICENSE`](LICENSE), [`NOTICE`](NOTICE)).
- QGIS Plugin under `plugins/qgis/`: **GNU GPL v3.0 or later** ([`plugins/qgis/LICENSE`](plugins/qgis/LICENSE)).
- Third-party components and data terms: [`CREDITS.md`](CREDITS.md) and [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).
