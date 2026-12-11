// Native localization for SEVA·GIS.
//
// This deliberately replaces the old Google-Translate DOM mutation with explicit
// message catalogues. Nothing outside this file is injected into the page, so
// switching language is instant, persists across reloads, and never depends on an
// external widget.
//
// Rules for this file:
//   * Every key must exist in all three catalogues. `src/lib/__tests__/i18n.test.ts`
//     enforces that, so a half-finished translation cannot ship silently.
//   * The Telugu and Hindi text is written as a native speaker would write it, not
//     transliterated or machine-translated. Where a technical term has no common
//     native word (NDVI, GeoTIFF, Sentinel-2) it stays in Latin script inside the
//     native sentence, which is how these terms are actually used in the field.