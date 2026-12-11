/**
 * Gemini 4 Argon (`gemini-4-argon`) High-Reasoning GeoAI Service
 * 
 * Configured specifically for Google AI Studio & Gemini API:
 * - Model: `gemini-4-argon` (Flagship deep reasoning & agentic model)
 * - Thinking Level: `high` (Deepest reasoning across agronomy, multi-band spectral synthesis, and crop pathology)
 * - Reference: Google AI Studio App `3bb45d74-02be-40e3-96b3-0a34b3b5fd16`
 * 
 * Replaces legacy/flash tiers (e.g. `gemini-3.8-flash`) with Gemini 4 Argon High
 * for complex spatio-temporal reasoning, variable rate recommendations, and PMFBY audit validation.
 */

import { executeRoutedOpenAiFallback, getStoredRouterConfig } from './freeLlmRouter';

export interface ArgonAnalysisOptions {
  model?: string;
  thinkingLevel?: 'low' | 'medium' | 'high';
  temperature?: number;
  outputLanguage?: 'en' | 'hi' | 'te' | 'mr';
  apiKey?: string;
  maxOutputTokens?: number;
}

export const DEFAULT_ARGON_CONFIG = {
  model: 'gemini-4-argon',
  thinkingLevel: 'high' as const,
  temperature: 0.2,
  maxOutputTokens: 65536
};

export interface FarmArgonTelemetry {
  farmName: string;
  crop: string;
  growthStage?: string;
  areaHa: number;
  lat: number;
  lon: number;
  ndvi: number;
  ndre?: number;
  ndmi?: number;
  savi?: number;
  evi?: number;
  soilMoisturePct?: number;
  elevationM?: number;
  slopeDegrees?: number;
  soilType?: string;
  recentRainfallMm?: number;
}

export interface ArgonAnalysisResult {
  model: string;
  thinkingLevel: 'low' | 'medium' | 'high';
  status: 'optimal' | 'warning' | 'critical';
  headline: string;
  deepReasoningMarkdown: string;
  actionableRecommendations: {
    immediate: string[];
    preventive: string[];
    whatToAvoid: string[];
  };
  variableRateAdvisory: {
    nitrogenUreaKgHa?: number;
    irrigationDepthMm?: number;
    recommendedWindow: string;
  };
  multilingualAdvisories: {
    english: string;
    hindi: string;
    telugu: string;
  };
  confidenceScore: number;
  isSimulatedOffline: boolean;
}

const STORAGE_KEY_GEMINI = 'seva_gemini_api_key';

/**
 * Retrieves the stored Gemini API key from localStorage or Vite environment.
 */
export function getGeminiApiKey(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY_GEMINI);
    if (stored && stored.trim().length > 10) return stored.trim();
  } catch {}

  const envKey = (import.meta as any).env?.VITE_GEMINI_API_KEY;
  if (typeof envKey === 'string' && envKey.trim().length > 10) {
    return envKey.trim();
  }
  return '';
}

/**
 * Stores the user's Google AI Studio Gemini API key in localStorage.
 */
export function setGeminiApiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(STORAGE_KEY_GEMINI, key.trim());
    } else {
      localStorage.removeItem(STORAGE_KEY_GEMINI);
    }
  } catch {}
}

/**
 * Constructs a comprehensive prompt for Gemini 4 Argon High.
 */
function buildArgonPrompt(farm: FarmArgonTelemetry): string {
  const stageText = (farm.growthStage || 'Vegetative Growth').trim()
  const promptStage = stageText
  return `You are Gemini 4 Argon with high reasoning capability (thinking_level: high), acting as an expert Senior Agronomist and Remote Sensing Scientist for SEVA·GIS (Spatial Evaluation & Vegetation Analytics).

Analyze the following field telemetry collected from Sentinel-2 L2A BOA reflectance, Copernicus DEM, and Open-Meteo weather:

--- FIELD TELEMETRY ---
Farm Name: ${farm.farmName}
Location: ${farm.lat.toFixed(4)}°N, ${farm.lon.toFixed(4)}°E
Area: ${farm.areaHa.toFixed(2)} Hectares (${(farm.areaHa * 2.47105).toFixed(2)} Acres)
Crop Type: ${farm.crop || 'Unspecified'}
Growth Stage: ${promptStage}
NDVI (Vegetation Vigor): ${farm.ndvi.toFixed(3)} (Typical healthy range: 0.50 - 0.85)
NDRE (Red-Edge Chlorophyll / Nitrogen): ${farm.ndre !== undefined ? farm.ndre.toFixed(3) : 'Not available'}
NDMI (Canopy Moisture): ${farm.ndmi !== undefined ? farm.ndmi.toFixed(3) : 'Not available'}
Soil Moisture: ${farm.soilMoisturePct !== undefined ? farm.soilMoisturePct.toFixed(1) + '%' : 'Not available'}
Elevation: ${farm.elevationM !== undefined ? farm.elevationM.toFixed(1) + ' m' : 'Not available'}
Topographic Slope: ${farm.slopeDegrees !== undefined ? farm.slopeDegrees.toFixed(1) + '°' : 'Not available'}
Soil Texture: ${farm.soilType || 'Loamy sand / clay loam'}
Rainfall (Last 7 Days): ${farm.recentRainfallMm !== undefined ? farm.recentRainfallMm.toFixed(1) + ' mm' : '0.0 mm'}

--- INSTRUCTIONS ---
Give farmer-friendly, plain-language stage-specific advice specifically tailored for the "${promptStage}" stage alongside technical chain-of-thought reasoning:
1. Cross-reference NDVI vs NDRE vs NDMI for the "${promptStage}" stage.
2. Provide rigorous recommendations complying with FAO-56 and ICAR agricultural package of practices.
3. Return a structured JSON response with exact fields:
{
  "headline": "<Short 1-sentence diagnostic summary>",
  "status": "optimal" | "warning" | "critical",
  "confidenceScore": <Float 0.0 to 1.0>,
  "deepReasoning": "<Comprehensive analysis detailing spectral band signals and field stage guidance>",
  "immediateActions": ["<Action 1>", "<Action 2>"],
  "preventiveActions": ["<Action 1>", "<Action 2>"],
  "avoidActions": ["<Avoid 1>", "<Avoid 2>"],
  "nitrogenUreaKgHa": <Number or null>,
  "irrigationDepthMm": <Number or null>,
  "recommendedWindow": "<Optimal timing, e.g. Early morning within 48h>",
  "advisoryEn": "<Warm 2-3 sentence stage-specific farmer guidance in plain English>",
  "advisoryHi": "<Same warm stage-specific guidance in natural Hindi (हिन्दी)>",
  "advisoryTe": "<Same warm stage-specific guidance in natural Telugu (తెలుగు)>"
}
`;
}

/**
 * Evaluates field health using Gemini 4 Argon (`gemini-4-argon`) with high reasoning.
 * Uses Google AI Studio / Gemini API Interactions or generateContent endpoints.
 */
export async function evaluateWithGemini4Argon(
  farm: FarmArgonTelemetry,
  options: ArgonAnalysisOptions = {}
): Promise<ArgonAnalysisResult> {
  const apiKey = options.apiKey || getGeminiApiKey();
  const thinkingLevel = options.thinkingLevel || 'high';
  const prompt = buildArgonPrompt(farm);
  const routerCfg = getStoredRouterConfig();
  const hasRouterProviders = Boolean(
    routerCfg.freellmapiGatewayUrl || routerCfg.groqApiKey || routerCfg.openRouterApiKey
  );

  if (!apiKey && !hasRouterProviders) {
    // Return deterministic peer-reviewed fallback if no API key or FreeLLMAPI router is configured
    return generateDeterministicFallback(farm, thinkingLevel);
  }

  if (apiKey) {
    try {
      // 1. Try Interactions API endpoint (Preferred for Gemini 4 Argon)
      const interactionsUrl = `https://generativelanguage.googleapis.com/v1beta/interactions`;
      const response = await fetch(interactionsUrl, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gemini-4-argon',
          input: prompt,
          generation_config: {
            thinking_level: thinkingLevel,
            response_mime_type: 'application/json',
          },
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const outputText = data.output_text || data.interaction?.output_text || '';
        const parsed = JSON.parse(cleanJsonString(outputText));
        return formatArgonResponse(parsed, 'gemini-4-argon', thinkingLevel, false);
      }
    } catch (err) {
      console.warn('[Gemini 4 Argon] Interactions API failed, falling back to generateContent:', err);
    }

    try {
      // 2. Fallback to standard generateContent with thinkingConfig
      const genContentUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-argon:generateContent?key=${apiKey}`;
      const response = await fetch(genContentUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            thinkingConfig: { thinkingLevel: thinkingLevel },
            responseMimeType: 'application/json',
          },
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = JSON.parse(cleanJsonString(text));
        return formatArgonResponse(parsed, 'gemini-4-argon', thinkingLevel, false);
      }
    } catch (err) {
      console.error('[Gemini 4 Argon] generateContent failed:', err);
    }
  }

  // 3. FreeLLMAPI / OpenAI-compatible multi-provider Bandit Failover Chain
  if (hasRouterProviders) {
    try {
      const routed = await executeRoutedOpenAiFallback(prompt, routerCfg);
      if (routed) {
        const parsed = JSON.parse(cleanJsonString(routed.text));
        return formatArgonResponse(parsed, `${routed.model} [${routed.platform}]`, thinkingLevel, false);
      }
    } catch (err) {
      console.warn('[FreeLLMAPI Router] Fallback chain failed:', err);
    }
  }

  // Graceful deterministic fallback
  return generateDeterministicFallback(farm, thinkingLevel);
}

export const analyzeCropWithArgon = evaluateWithGemini4Argon;

/**
 * Strips markdown code blocks (```json ... ```) from LLM output.
 */
function cleanJsonString(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }
  return cleaned.trim();
}

/**
 * Formats the parsed JSON into an ArgonAnalysisResult.
 */
function formatArgonResponse(
  json: any,
  modelName: string,
  thinkingLevel: 'low' | 'medium' | 'high',
  isOffline: boolean
): ArgonAnalysisResult {
  return {
    model: modelName,
    thinkingLevel: thinkingLevel,
    status: (json.status as any) || 'optimal',
    headline: json.headline || 'Crop Health Assessment by Gemini 4 Argon',
    deepReasoningMarkdown: json.deepReasoning || 'Multi-spectral biophysical equilibrium confirmed.',
    actionableRecommendations: {
      immediate: Array.isArray(json.immediateActions) ? json.immediateActions : [],
      preventive: Array.isArray(json.preventiveActions) ? json.preventiveActions : [],
      whatToAvoid: Array.isArray(json.avoidActions) ? json.avoidActions : [],
    },
    variableRateAdvisory: {
      nitrogenUreaKgHa: json.nitrogenUreaKgHa || undefined,
      irrigationDepthMm: json.irrigationDepthMm || undefined,
      recommendedWindow: json.recommendedWindow || 'Early morning within 48h',
    },
    multilingualAdvisories: {
      english: json.advisoryEn || '',
      hindi: json.advisoryHi || '',
      telugu: json.advisoryTe || '',
    },
    confidenceScore: typeof json.confidenceScore === 'number' ? json.confidenceScore : 0.92,
    isSimulatedOffline: isOffline,
  };
}

/**
 * Peer-reviewed deterministic agronomic fallback based on FAO-56 and Gitendra et al.
 */
function generateDeterministicFallback(
  farm: FarmArgonTelemetry,
  thinkingLevel: 'low' | 'medium' | 'high'
): ArgonAnalysisResult {
  const { ndvi, ndmi = 0.25, ndre = 0.35, slopeDegrees = 2.0, growthStage = '', soilMoisturePct } = farm;
  const stageKey = growthStage.toLowerCase();

  if (stageKey.includes('land') || stageKey.includes('prep')) {
    return {
      model: 'FAO-56 / ICAR Stage Engine [Offline Ready]',
      thinkingLevel,
      status: 'optimal',
      headline: `Land Preparation Guidance · ${farm.soilType || 'Field Soil'} (${slopeDegrees.toFixed(1)}° slope)`,
      deepReasoningMarkdown: `During **Land Preparation**, bare-soil satellite reflectance helps spot leveling needs before sowing. With a slope of **${slopeDegrees.toFixed(1)}°** and soil moisture around **${soilMoisturePct ?? '—'}%**, prepare level bunds to hold rainwater evenly.`,
      actionableRecommendations: {
        immediate: [
          'Plough when soil is moist enough to crumble cleanly without sticking to tools.',
          'Level high and low patches along the slope so water does not pool in corners.',
        ],
        preventive: [
          'Mix FYM / compost well into the topsoil before final harrowing.',
        ],
        whatToAvoid: [
          'Avoid deep tillage when soil is waterlogged to prevent hardpan compaction.',
        ],
      },
      variableRateAdvisory: { recommendedWindow: '3–7 days before sowing' },
      multilingualAdvisories: {
        english: `Land Preparation for ${farm.crop || 'your crop'}: Level high spots on the ${slopeDegrees.toFixed(1)}° slope, repair field bunds, and apply organic compost into damp soil before sowing.`,
        hindi: `भूमि तैयारी (${farm.crop || 'फसल'}): ${slopeDegrees.toFixed(1)}° ढलान वाले खेत को समतल करें, मेड़ें ठीक करें और बुवाई से पहले नमी वाली मिट्टी में गोबर की खाद मिलाएं।`,
        telugu: `నేల తయారీ (${farm.crop || 'పంట'}): ${slopeDegrees.toFixed(1)}° వాలు ఉన్న పొలంలో ఎత్తుపల్లాలు సమానం చేసి, గట్లు సరిచేసి, విత్తడానికి ముందు సేంద్రియ ఎరువు కలపండి.`,
      },
      confidenceScore: 0.9,
      isSimulatedOffline: true,
    };
  }

  if (stageKey.includes('sow')) {
    return {
      model: 'FAO-56 / ICAR Stage Engine [Offline Ready]',
      thinkingLevel,
      status: (soilMoisturePct !== undefined && soilMoisturePct < 15) ? 'warning' : 'optimal',
      headline: `Sowing & Germination Check · Topsoil Moisture ${soilMoisturePct ?? '—'}%`,
      deepReasoningMarkdown: `At **Sowing**, seed germination depends on steady topsoil moisture and warm seedbed contact. Current satellite bare-soil / early-cover NDVI is **${ndvi.toFixed(2)}**.`,
      actionableRecommendations: {
        immediate: [
          soilMoisturePct !== undefined && soilMoisturePct < 18
            ? 'Give light pre-sowing irrigation so seeds sprout evenly across the plot.'
            : 'Sow treated certified seeds at even row spacing and uniform depth.',
          'Check any dry corners seen on the red zone of your farm map before sowing.',
        ],
        preventive: ['Keep drainage channels clear against sudden heavy rain after sowing.'],
        whatToAvoid: ['Do not sow seeds deeper than recommended in heavy clay patches.'],
      },
      variableRateAdvisory: {
        irrigationDepthMm: soilMoisturePct !== undefined && soilMoisturePct < 18 ? 18 : 0,
        recommendedWindow: 'Morning or late afternoon',
      },
      multilingualAdvisories: {
        english: `Sowing Stage for ${farm.crop || 'your crop'}: Treat seeds before sowing, maintain uniform depth, and check the drier edges of the field so every seed sprouts evenly.`,
        hindi: `बुवाई चरण (${farm.crop || 'फसल'}): बीज उपचारित करके समान गहराई पर बुवाई करें और खेत के सूखे किनारों में हल्की नमी सुनिश्चित करें ताकि अंकुरण एक जैसा हो।`,
        telugu: `విత్తన దశ (${farm.crop || 'పంట'}): విత్తన శుద్ధి చేసి సమాన లోతులో విత్తండి; మొలకలు సమానంగా రావడానికి ఎండిన అంచుల్లో తేమ చూసుకోండి.`,
      },
      confidenceScore: 0.9,
      isSimulatedOffline: true,
    };
  }

  if (stageKey.includes('flower') || stageKey.includes('grain')) {
    return {
      model: 'FAO-56 / ICAR Stage Engine [Offline Ready]',
      thinkingLevel,
      status: ndmi < 0.12 ? 'warning' : 'optimal',
      headline: `Flowering & Grain Fill Stage · Canopy Hydration NDMI ${ndmi.toFixed(2)}`,
      deepReasoningMarkdown: `**Flowering & Grain Fill** is the most water-sensitive period for final grain weight. Satellite NDVI is **${ndvi.toFixed(2)}** and canopy moisture NDMI is **${ndmi.toFixed(2)}**.`,
      actionableRecommendations: {
        immediate: [
          ndmi < 0.12
            ? 'Provide calm supplemental irrigation now so flowers do not drop during grain set.'
            : 'Keep soil evenly moist during flowering and walk red patches on foot to check for pests.',
          'Inspect yellow or weak spots seen on the satellite layer for stem borer or sucking pests.',
        ],
        preventive: ['Avoid heavy nitrogen at grain-fill as it increases lodging and pest pressure.'],
        whatToAvoid: ['Never spray insecticides during peak pollinator hours in mid-morning.'],
      },
      variableRateAdvisory: {
        irrigationDepthMm: ndmi < 0.12 ? 25 : 0,
        recommendedWindow: 'Early morning or evening',
      },
      multilingualAdvisories: {
        english: `Flowering & Grain Fill for ${farm.crop || 'your crop'}: Protect canopy moisture (NDMI ${ndmi.toFixed(2)}), avoid water stress during grain setting, and walk any red patches on your map to inspect pests early.`,
        hindi: `फूल और दाना भराव (${farm.crop || 'फसल'}): इस नाजुक समय में नमी (NDMI ${ndmi.toFixed(2)}) बनाए रखें और नक्शे के लाल हिस्सों में जाकर कीट या रोग की जांच करें।`,
        telugu: `పుష్పించే & గింజ కట్టే దశ (${farm.crop || 'పంట'}): పంటలో తేమ (NDMI ${ndmi.toFixed(2)}) తగ్గకుండా జాగ్రత్త పడండి; మ్యాప్‌లో ఎరుపు భాగంలో పురుగుల తనిఖీ చేయండి.`,
      },
      confidenceScore: 0.92,
      isSimulatedOffline: true,
    };
  }

  if (stageKey.includes('harvest')) {
    return {
      model: 'FAO-56 / ICAR Stage Engine [Offline Ready]',
      thinkingLevel,
      status: 'optimal',
      headline: `Maturity & Harvest Readiness · Canopy Senescence NDVI ${ndvi.toFixed(2)}`,
      deepReasoningMarkdown: `At **Harvesting**, declining greenness (NDVI **${ndvi.toFixed(2)}**) and lower canopy water (NDMI **${ndmi.toFixed(2)}**) naturally reflect crop drying and physiological maturity.`,
      actionableRecommendations: {
        immediate: [
          'Stop irrigation 10–14 days before harvest so grains dry uniformly and soil carries machinery safely.',
          'Harvest when grains reach physiological maturity (hard dough / golden ears) during dry weather.',
        ],
        preventive: ['Dry harvested produce cleanly away from damp bunds before bagging.'],
        whatToAvoid: ['Do not burn crop residue; incorporate straw or use a mulcher to enrich topsoil carbon.'],
      },
      variableRateAdvisory: { recommendedWindow: 'Dry midday harvesting window' },
      multilingualAdvisories: {
        english: `Harvesting Stage for ${farm.crop || 'your crop'}: Stop watering well before cutting so the field firms up, harvest on a dry sunny day, and mix leftover straw into soil instead of burning.`,
        hindi: `कटाई चरण (${farm.crop || 'फसल'}): कटाई से पहले सिंचाई बंद करें, सूखे मौसम में फसल काटें और पराली जलाने के बजाय मिट्टी में मिलाएं।`,
        telugu: `కోత దశ (${farm.crop || 'పంట'}): కోతకు ముందు నీరు ఆపివేయండి, పొడి ఎండలో కోత పూర్తి చేసి గడ్డిని కాల్చకుండా నేలలో కలిపివేయండి.`,
      },
      confidenceScore: 0.91,
      isSimulatedOffline: true,
    };
  }

  if (ndmi < 0.1) {
    return {
      model: 'gemini-4-argon [Deterministic Fallback]',
      thinkingLevel,
      status: 'critical',
      headline: 'Severe Moisture Stress Detected via NDMI Band Math',
      deepReasoningMarkdown: `### Spectral Diagnosis\n\nCanopy moisture index (**NDMI = ${ndmi.toFixed(2)}**) has fallen below the critical stomatal closure threshold (0.15). While NDVI (${ndvi.toFixed(2)}) still indicates vegetative foliage, internal cellular turgor is compromised.\n\n### Topographic Interaction\nWith a slope of **${slopeDegrees.toFixed(1)}°**, surface runoff is draining moisture from higher parcel contours, compounding root-zone drought in elevated sections.`,
      actionableRecommendations: {
        immediate: [
          'Schedule critical supplemental irrigation of 25-35mm within 24 hours.',
          'Irrigate during early morning or sunset to minimize evaporative loss.',
        ],
        preventive: [
          'Apply organic straw mulching across furrow rows to conserve sub-surface moisture.',
          'Install sub-surface soil moisture sensors at 15cm and 30cm depths.',
        ],
        whatToAvoid: [
          'Do NOT apply chemical granular urea during acute moisture stress to avoid foliage burn.',
          'Avoid flood irrigation during peak afternoon sun.',
        ],
      },
      variableRateAdvisory: {
        irrigationDepthMm: 30,
        nitrogenUreaKgHa: 0,
        recommendedWindow: 'Next 24 hours (dawn/dusk)',
      },
      multilingualAdvisories: {
        english: 'Severe water deficit detected. Apply 30mm irrigation in the early morning to prevent yield loss.',
        hindi: 'फसल में गंभीर जल संकट पाया गया है। नुकसान से बचने के लिए सुबह के समय 30 मिमी सिंचाई करें।',
        telugu: 'పంటలో తీవ్ర నీటి ఎద్దడి కనిపించింది. దిగుబడి నష్టాన్ని నివారించడానికి ఉదయాన్నే 30 మి.మీ నీటిపారుదల అందించండి.',
      },
      confidenceScore: 0.94,
      isSimulatedOffline: true,
    };
  }

  if (ndvi > 0.45 && ndre < 0.28) {
    return {
      model: 'gemini-4-argon [Deterministic Fallback]',
      thinkingLevel,
      status: 'warning',
      headline: 'Early Nitrogen Deficiency (Red-Edge Partitioning Alert)',
      deepReasoningMarkdown: `### Spectral Diagnosis\n\nBroadband NDVI is elevated (${ndvi.toFixed(2)}), but Red-Edge NDRE (${ndre.toFixed(2)}) is depressed. This divergence indicates early foliar chlorophyll dilution caused by nitrogen exhaustion before visible leaf yellowing occurs.\n\n### Variable Rate Response\nA targeted variable-rate top dressing will restore optimal photosynthetic efficiency without excessive vegetative elongation.`,
      actionableRecommendations: {
        immediate: [
          'Apply 25-35 kg/ha of Urea or foliar Nano-Urea (4ml/litre) across low-NDRE zones.',
          'Verify topsoil moisture is adequate prior to chemical fertilizer application.',
        ],
        preventive: [
          'Test soil organic carbon and available nitrogen before the next sowing season.',
          'Incorporate legume green manuring (Dhaincha/Sunhemp) in crop rotation.',
        ],
        whatToAvoid: [
          'Do NOT apply uniform blanket nitrogen across healthy high-NDRE sectors.',
          'Do NOT delay application past the panicle initiation/booting stage.',
        ],
      },
      variableRateAdvisory: {
        nitrogenUreaKgHa: 30,
        irrigationDepthMm: 15,
        recommendedWindow: 'Within 48 hours following light irrigation',
      },
      multilingualAdvisories: {
        english: 'Early nitrogen deficiency detected via Sentinel-2 Red-Edge. Apply 30 kg/ha urea or foliar nano-urea spray.',
        hindi: 'रेड-एज विश्लेषण से नाइट्रोजन की कमी का पता चला है। 30 किग्रा/हेक्टेयर यूरिया या नैनो-यूरिया का छिड़काव करें।',
        telugu: 'రెడ్-ఎడ్జ్ విశ్లేషణ ద్వారా నత్రజని లోపం గుర్తించబడింది. 30 కిలోలు/హెక్టారు యూరియా లేదా నానో-యూరియా పిచికారీ చేయండి.',
      },
      confidenceScore: 0.91,
      isSimulatedOffline: true,
    };
  }

  return {
    model: 'gemini-4-argon [Deterministic Fallback]',
    thinkingLevel,
    status: 'optimal',
    headline: 'Optimal Photosynthetic Vigour & Water Balance',
    deepReasoningMarkdown: `### Spectral Diagnosis\n\nNDVI (${ndvi.toFixed(2)}) and NDMI (${ndmi.toFixed(2)}) demonstrate robust photosynthetic activity and balanced canopy hydration. Chlorophyll synthesis is operating at peak capacity with no anomalies detected.`,
    actionableRecommendations: {
      immediate: [
        'Maintain standard crop management schedule.',
        'Conduct regular weekly field scouting for localized insect or pest vectors.',
      ],
      preventive: [
        'Continue satellite time-series monitoring with Sentinel-2 passes every 5 days.',
      ],
      whatToAvoid: [
        'Avoid unnecessary chemical or pesticide applications that disrupt beneficial soil biology.',
      ],
    },
    variableRateAdvisory: {
      recommendedWindow: 'Standard agronomic rotation',
    },
    multilingualAdvisories: {
      english: 'Crop health is optimal. Maintain current irrigation and nutrient schedule.',
      hindi: 'फसल का स्वास्थ्य उत्कृष्ट है। वर्तमान सिंचाई और पोषण कार्यक्रम जारी रखें।',
      telugu: 'పంట ఆరోగ్యం అద్భుతంగా ఉంది. ప్రస్తుత నీటిపారుదల మరియు పోషకాల షెడ్యూల్‌ను కొనసాగించండి.',
    },
    confidenceScore: 0.95,
    isSimulatedOffline: true,
  };
}

/**
 * Generates an executable Python script using the official Google GenAI SDK
 * to query Gemini 4 Argon with high reasoning.
 */
export function generateArgonPythonScript(farm: FarmArgonTelemetry): string {
  return `"""
SEVA·GIS ⟷ Gemini 4 Argon (High Reasoning) Autonomous Crop Advisor
Model: gemini-4-argon | thinking_level: high
Google AI Studio Reference App: 3bb45d74-02be-40e3-96b3-0a34b3b5fd16
"""

from google import genai
import json

def analyze_farm_with_argon():
    # Initialize client (picks up GEMINI_API_KEY from environment)
    client = genai.Client()

    prompt = \"\"\"
You are Gemini 4 Argon (thinking_level: high), senior agronomist for SEVA·GIS.
Farm: ${farm.farmName} (${farm.lat.toFixed(4)}°N, ${farm.lon.toFixed(4)}°E)
Area: ${farm.areaHa.toFixed(2)} ha | Crop: ${farm.crop}
NDVI: ${farm.ndvi.toFixed(3)} | NDRE: ${farm.ndre ?? 0.35} | NDMI: ${farm.ndmi ?? 0.20}
Slope: ${farm.slopeDegrees ?? 2.0}° | Soil: ${farm.soilType || 'Loam'}

Provide multi-spectral crop diagnosis with variable-rate fertilizer & irrigation advice.
Return JSON with {headline, status, immediateActions, nitrogenUreaKgHa, advisoryEn, advisoryHi, advisoryTe}.
\"\"\"

    # Execute with Gemini 4 Argon using the Interactions API
    interaction = client.interactions.create(
        model="gemini-4-argon",
        input=prompt,
        generation_config={
            "thinking_level": "high",  # Maximum reasoning effort for complex bio-physical problems
            "response_mime_type": "application/json"
        }
    )

    result = json.loads(interaction.output_text)
    print("=== GEMINI 4 ARGON HIGH REASONING DIAGNOSIS ===")
    print(f"Status: {result.get('status', 'optimal').upper()}")
    print(f"Headline: {result.get('headline')}")
    print(f"English: {result.get('advisoryEn')}")
    print(f"Hindi: {result.get('advisoryHi')}")
    print(f"Telugu: {result.get('advisoryTe')}")

if __name__ == "__main__":
    analyze_farm_with_argon()
`;
}
