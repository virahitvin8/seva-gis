import type { Lang as Locale } from './i18n';

export type CropLifecycleStage =
  | 'land_prep'
  | 'sowing'
  | 'vegetative'
  | 'flowering'
  | 'harvesting';

export interface StageAdvisoryInput {
  farmName: string;
  cropName?: string;
  stage: CropLifecycleStage;
  locale: Locale;
  ndvi?: number | null;
  ndmi?: number | null;
  ndre?: number | null;
  bsi?: number | null;
  rain7Next?: number | null;
  rain7Past?: number | null;
  et0Week?: number | null;
  tempMax?: number | null;
  tempMin?: number | null;
  soilPh?: number | null;
  clayPct?: number | null;
  sandPct?: number | null;
  sarCount?: number;
  slopeDeg?: number | null;
  question?: string;
}

export interface StageAdvisoryAction {
  id: string;
  title: string;
  detail: string;
  priority: 'good' | 'watch' | 'urgent';
}

export interface StageAdvisoryOutput {
  stage: CropLifecycleStage;
  stageLabel: string;
  headline: string;
  summary: string;
  actions: StageAdvisoryAction[];
  voiceText: string;
  methodNote: string;
}

const STAGE_LABELS: Record<CropLifecycleStage, Record<Locale, string>> = {
  land_prep: {
    en: 'Land Preparation',
    hi: 'खेत की तैयारी',
    te: 'నేల తయారీ',
  },
  sowing: {
    en: 'Sowing & Germination',
    hi: 'बुवाई और अंकुरण',
    te: 'విత్తడం మరియు మొలకెత్తడం',
  },
  vegetative: {
    en: 'Vegetative Growth',
    hi: 'वानस्पतिक वृद्धि',
    te: 'పెరుగుదల దశ',
  },
  flowering: {
    en: 'Flowering & Grain Fill',
    hi: 'फूल और दाना भराव',
    te: 'పూత మరియు గింజ పట్టే దశ',
  },
  harvesting: {
    en: 'Maturity & Harvesting',
    hi: 'पकना और कटाई',
    te: 'పంట పక్వం మరియు కోత',
  },
};

function fmt(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return '--';
  return v.toFixed(digits);
}

function pick<T>(loc: Locale, map: Record<Locale, T>): T {
  return map[loc] ?? map.en;
}

/**
 * 100% open-source, zero-API-key stage-by-stage crop advisor.
 * Combines live Sentinel-2 spectral indices, Sentinel-1 SAR pass counts,
 * Open-Meteo rainfall/ET0/temperature, ISRIC SoilGrids texture/pH, and
 * Copernicus DEM slope using FAO-56 and ICAR agronomic thresholds.
 */
export function buildStageAdvisory(input: StageAdvisoryInput): StageAdvisoryOutput {
  const {
    farmName,
    cropName,
    stage,
    locale,
    ndvi = null,
    ndmi = null,
    ndre = null,
    bsi = null,
    rain7Next = null,
    rain7Past = null,
    et0Week = null,
    tempMax: tMax = null,
    tempMin: tMin = null,
    soilPh = null,
    clayPct: clay = null,
    sandPct: sand = null,
    sarCount = 0,
    slopeDeg,
    question,
  } = input;
  const stageLabel = STAGE_LABELS[stage][locale] ?? STAGE_LABELS[stage].en;

  const cropTitle = cropName?.trim() || pick(locale, { en: 'your crop', hi: 'आपकी फसल', te: 'మీ పంట' });
  const actions: StageAdvisoryAction[] = [];

  // 1. Water & Weather check (FAO-56 water balance estimate: rain7Next vs et0Week)
  const waterDeficitMm =
    rain7Next != null && et0Week != null ? Math.round((et0Week - rain7Next) * 10) / 10 : null;
  const heavyRainAhead = rain7Next != null && rain7Next >= 35;
  const drySpellAhead = rain7Next != null && rain7Next < 8;

  if (stage === 'land_prep') {
    const soilTypeNote =
      clay != null && clay > 35
        ? pick(locale, {
            en: `Clay-rich soil (${fmt(clay, 0)}% clay): plough at optimal moisture so clods do not harden.`,
            hi: `चिकनी मिट्टी (${fmt(clay, 0)}% क्ले): हल्की नमी में जुताई करें ताकि ढेले न बनें।`,
            te: `బంకమన్ను నేల (${fmt(clay, 0)}% బంక): గడ్డలు కట్టకుండా తగిన తేమ ఉన్నప్పుడు దున్నుకోండి.`,
          })
        : sand != null && sand > 55
          ? pick(locale, {
              en: `Sandy soil (${fmt(sand, 0)}% sand): add compost/FYM and avoid deep inversion ploughing to retain water.`,
              hi: `बलुई मिट्टी (${fmt(sand, 0)}% रेत): नमी रोकने के लिए गोबर की खाद मिलाएं और गहरी जुताई से बचें।`,
              te: `ఇసుక నేల (${fmt(sand, 0)}% ఇసుక): తేమ నిలుపుకోవడానికి పశువుల ఎరువు కలపండి.`,
            })
          : pick(locale, {
              en: 'Prepare a fine, level seedbed and clear crop residue for uniform germination.',
              hi: 'समान अंकुरण के लिए खेत को समतल और भुरभुरा तैयार करें।',
              te: 'సమాన మొలకెత్తడానికి నేలను చదునుగా, మెత్తగా తయారు చేయండి.',
            });

    actions.push({
      id: 'soil-prep',
      title: pick(locale, { en: 'Seedbed & Soil Structure', hi: 'खेत की तैयारी और मिट्टी', te: 'నేల తయారీ మరియు మట్టి' }),
      detail: soilTypeNote,
      priority: 'good',
    });

    if (soilPh != null && (soilPh < 5.8 || soilPh > 8.0)) {
      actions.push({
        id: 'soil-ph',
        title: pick(locale, { en: 'Soil pH Correction', hi: 'मिट्टी pH सुधार', te: 'మట్టి pH సమతుల్యత' }),
        detail: pick(locale, {
          en: `Estimated soil pH is ${fmt(soilPh, 1)}. ${soilPh < 5.8 ? 'Apply agricultural lime before final harrowing.' : 'Apply gypsum and organic matter before sowing.'}`,
          hi: `अनुमानित मिट्टी pH ${fmt(soilPh, 1)} है। ${soilPh < 5.8 ? 'अंतिम जुताई से पहले चूना डालें।' : 'बुवाई से पहले जिप्सम और जैविक खाद डालें।'}`,
          te: `అంచనా మట్టి pH ${fmt(soilPh, 1)}. ${soilPh < 5.8 ? 'దుక్కిలో సున్నం కలపండి.' : 'విత్తడానికి ముందు జిప్సం మరియు సేంద్రియ ఎరువు వేయండి.'}`,
        }),
        priority: 'watch',
      });
    }

    if (slopeDeg != null && slopeDeg > 3) {
      actions.push({
        id: 'slope-bund',
        title: pick(locale, { en: 'Contour Bunding & Drainage', hi: 'मेड़बंदी और जल निकास', te: 'గట్లు మరియు నీటి పారుదల' }),
        detail: pick(locale, {
          en: `Field slope averages ${fmt(slopeDeg, 1)}°. Plough across the slope and strengthen bunds to prevent topsoil runoff.`,
          hi: `खेत की ढलान ${fmt(slopeDeg, 1)}° है। ढलान के आर-पार जुताई करें और मेड़ मजबूत रखें।`,
          te: `పొలం వాలు ${fmt(slopeDeg, 1)}° ఉంది. వాలుకు అడ్డంగా దున్ని గట్లు బలోపేతం చేయండి.`,
        }),
        priority: 'watch',
      });
    }
  } else if (stage === 'sowing') {
    actions.push({
      id: 'sowing-window',
      title: pick(locale, { en: '7-Day Sowing Window', hi: '7-दिन बुवाई समय', te: '7 రోజుల విత్తన సమయం' }),
      detail: heavyRainAhead
        ? pick(locale, {
            en: `${fmt(rain7Next, 0)} mm rain expected in next 7 days — avoid sowing just before downpours to prevent seed washout.`,
            hi: `अगले 7 दिनों में ${fmt(rain7Next, 0)} मिमी बारिश संभावित — तेज बारिश से ठीक पहले बुवाई टालें।`,
            te: `వచ్చే 7 రోజుల్లో ${fmt(rain7Next, 0)} మి.మీ వర్షం అంచనా — భారీ వర్షానికి ముందు విత్తడం వాయిదా వేయండి.`,
          })
        : pick(locale, {
            en: `Past 7d rain: ${fmt(rain7Past, 0)} mm; next 7d: ${fmt(rain7Next, 0)} mm. Sow treated seed at uniform depth while topsoil is moist.`,
            hi: `पिछले 7 दिन की बारिश: ${fmt(rain7Past, 0)} मिमी; अगले 7 दिन: ${fmt(rain7Next, 0)} मिमी। ऊपरी नमी में उपचारित बीज बोएं।`,
            te: `గత 7 రోజుల వర్షం: ${fmt(rain7Past, 0)} మి.మీ; వచ్చే 7 రోజులు: ${fmt(rain7Next, 0)} మి.మీ. తేమ ఉన్నప్పుడు శుద్ధి చేసిన విత్తనాలు వేయండి.`,
          }),
      priority: heavyRainAhead ? 'urgent' : 'good',
    });

    if (bsi != null && bsi > 0.2) {
      actions.push({
        id: 'bare-soil',
        title: pick(locale, { en: 'Bare Soil Moisture Retention', hi: 'नमी संरक्षण', te: 'నేల తేమ సంరక్షణ' }),
        detail: pick(locale, {
          en: 'Satellite bare-soil signal is high. Use light mulching or furrow sowing to protect emerging seedlings.',
          hi: 'खेत अभी खुला है। अंकुरण बचाने के लिए हल्की मल्चिंग या नाली में बुवाई करें।',
          te: 'నేల ఇంకా ఖాళీగా ఉంది. మొలకల రక్షణకు తేలికపాటి మల్చింగ్ వాడండి.',
        }),
        priority: 'watch',
      });
    }
  } else if (stage === 'vegetative') {
    const lowCanopy = ndvi != null && ndvi < 0.35;
    const lowMoisture = ndmi != null && ndmi < 0.05;
    const lowChlorophyll = ndre != null && ndre < 0.2;

    actions.push({
      id: 'veg-canopy',
      title: pick(locale, { en: 'Canopy & Leaf Vigor', hi: 'पत्ती और बढ़वार', te: 'ఆకు మరియు పెరుగుదల బలం' }),
      detail: lowCanopy
        ? pick(locale, {
            en: `Greenness index is low (${fmt(ndvi, 2)}). Check plant stand, weed pressure, and root health in weaker patches.`,
            hi: `हरियाली सूचकांक कम (${fmt(ndvi, 2)}) है। कमजोर हिस्सों में खरपतवार और जड़ों की जांच करें।`,
            te: `పచ్చదనం సూచిక తక్కువగా (${fmt(ndvi, 2)}) ఉంది. బలహీన ప్రాంతాల్లో కలుపు మరియు వేర్లను పరిశీలించండి.`,
          })
        : pick(locale, {
            en: `Canopy greenness is healthy (${fmt(ndvi, 2)}). Maintain clean weed-free rows.`,
            hi: `फसल की बढ़वार स्वस्थ (${fmt(ndvi, 2)}) है। कतारों को खरपतवार मुक्त रखें।`,
            te: `పంట పెరుగుదల ఆరోగ్యంగా (${fmt(ndvi, 2)}) ఉంది. కలుపు లేకుండా చూడండి.`,
          }),
      priority: lowCanopy ? 'watch' : 'good',
    });

    actions.push({
      id: 'veg-water',
      title: pick(locale, { en: 'Irrigation Check (FAO-56 Estimate)', hi: 'सिंचाई जांच (FAO-56 अनुमान)', te: 'నీటి తడి అంచనా (FAO-56)' }),
      detail:
        lowMoisture || (drySpellAhead && waterDeficitMm != null && waterDeficitMm > 15)
          ? pick(locale, {
              en: `Leaf moisture is tight (NDMI ${fmt(ndmi, 2)}) and weekly water demand exceeds forecast rain by ~${fmt(waterDeficitMm, 0)} mm. Plan light irrigation.`,
              hi: `पत्ती नमी कम (NDMI ${fmt(ndmi, 2)}) है और पानी की मांग बारिश से ~${fmt(waterDeficitMm, 0)} मिमी अधिक है। हल्की सिंचाई करें।`,
              te: `ఆకు తేమ తక్కువగా ఉంది (NDMI ${fmt(ndmi, 2)}). ~${fmt(waterDeficitMm, 0)} మి.మీ నీటి లోటు ఉన్నందున తేలికపాటి తడి ఇవ్వండి.`,
            })
          : pick(locale, {
              en: `Canopy moisture looks balanced (NDMI ${fmt(ndmi, 2)}, next 7d rain ${fmt(rain7Next, 0)} mm). Skip extra irrigation unless topsoil cracks.`,
              hi: `नमी संतुलित है (NDMI ${fmt(ndmi, 2)}, अगले 7 दिन बारिश ${fmt(rain7Next, 0)} मिमी)। अभी अतिरिक्त सिंचाई रोकें।`,
              te: `తేమ సమతుల్యంగా ఉంది (NDMI ${fmt(ndmi, 2)}, వచ్చే 7 రోజుల వర్షం ${fmt(rain7Next, 0)} మి.మీ). ఇప్పుడే అదనపు నీరు అవసరం లేదు.`,
            }),
      priority: lowMoisture ? 'urgent' : 'good',
    });

    if (lowChlorophyll) {
      actions.push({
        id: 'veg-nitrogen',
        title: pick(locale, { en: 'Nitrogen Top-Dressing Check', hi: 'नाइट्रोजन जांच', te: 'నత్రజని తనిఖీ' }),
        detail: pick(locale, {
          en: `Red-edge chlorophyll signal is low (${fmt(ndre, 2)}). Inspect leaf color; apply split nitrogen only in pale zones.`,
          hi: `क्लोरोफिल संकेत कम (${fmt(ndre, 2)}) है। पत्तियों का रंग देखकर पीले हिस्सों में संतुलित यूरिया दें।`,
          te: `ఆకుపచ్చ రంగు (NDRE ${fmt(ndre, 2)}) తక్కువగా ఉంది. లేత ఆకుపచ్చ భాగాల్లో మాత్రమే సమతుల్య ఎరువు వేయండి.`,
        }),
        priority: 'watch',
      });
    }
  } else if (stage === 'flowering') {
    const heatStress = tMax != null && tMax >= 36;
    const moistureStress = ndmi != null && ndmi < 0.1;

    actions.push({
      id: 'flower-critical',
      title: pick(locale, { en: 'Critical Moisture & Heat Guard', hi: 'फूल अवस्था में नमी और गर्मी सुरक्षा', te: 'పూత దశలో తేమ & వేడి రక్షణ' }),
      detail:
        heatStress || moistureStress
          ? pick(locale, {
              en: `Peak temp ${fmt(tMax, 0)}°C with NDMI ${fmt(ndmi, 2)}. Flowering/grain-fill is sensitive to water stress — keep soil evenly moist.`,
              hi: `अधिकतम तापमान ${fmt(tMax, 0)}°C और NDMI ${fmt(ndmi, 2)} है। दाना भराव के लिए खेत में समान नमी बनाए रखें।`,
              te: `గరిష్ట ఉష్ణోగ్రత ${fmt(tMax, 0)}°C, NDMI ${fmt(ndmi, 2)}. పూత మరియు గింజ పట్టే దశలో తేమ తగ్గకుండా చూడండి.`,
            })
          : pick(locale, {
              en: `Weather (${fmt(tMin, 0)}–${fmt(tMax, 0)}°C) and moisture (${fmt(ndmi, 2)}) support healthy pollination and grain fill.`,
              hi: `मौसम (${fmt(tMin, 0)}–${fmt(tMax, 0)}°C) और नमी (${fmt(ndmi, 2)}) दाना भराव के लिए अनुकूल हैं।`,
              te: `వాతావరణం (${fmt(tMin, 0)}–${fmt(tMax, 0)}°C) మరియు తేమ (${fmt(ndmi, 2)}) గింజ పట్టడానికి అనుకూలంగా ఉన్నాయి.`,
            }),
      priority: heatStress || moistureStress ? 'urgent' : 'good',
    });

    actions.push({
      id: 'flower-scout',
      title: pick(locale, { en: 'Pest & Disease Field Walk', hi: 'कीट और रोग निगरानी', te: 'పురుగులు & తెగుళ్ల తనిఖీ' }),
      detail: pick(locale, {
        en: 'Walk low-NDVI patches early morning to check undersides of leaves before spraying.',
        hi: 'कम हरियाली वाले हिस्सों में सुबह पत्तियों के नीचे कीट जांच के बाद ही छिड़काव करें।',
        te: 'తక్కువ పచ్చదనం ఉన్న చోట ఉదయం ఆకుల కింద పురుగులను చూసిన తర్వాతే పిచికారీ చేయండి.',
      }),
      priority: 'good',
    });
  } else {
    // harvesting
    actions.push({
      id: 'harvest-window',
      title: pick(locale, { en: 'Dry Harvest Window', hi: 'कटाई का सूखा समय', te: 'కోతకు పొడి వాతావరణం' }),
      detail: heavyRainAhead
        ? pick(locale, {
            en: `${fmt(rain7Next, 0)} mm rain forecast in next 7 days! Harvest mature grain early or cover threshed produce.`,
            hi: `अगले 7 दिनों में ${fmt(rain7Next, 0)} मिमी बारिश संभावित! पकी फसल जल्दी काटें और उपज ढककर रखें।`,
            te: `వచ్చే 7 రోజుల్లో ${fmt(rain7Next, 0)} మి.మీ వర్షం అంచనా! పండిన పంటను త్వరగా కోసి భద్రపరచండి.`,
          })
        : pick(locale, {
            en: `Next 7 days look favorable (${fmt(rain7Next, 0)} mm rain). Stop irrigation 7–10 days before harvest for uniform drying.`,
            hi: `अगले 7 दिन अनुकूल हैं (${fmt(rain7Next, 0)} मिमी बारिश)। समान पकने के लिए कटाई से 7–10 दिन पहले सिंचाई बंद करें।`,
            te: `వచ్చే 7 రోజులు అనుకూలంగా ఉన్నాయి (${fmt(rain7Next, 0)} మి.మీ వర్షం). కోతకు 7–10 రోజుల ముందు నీరు ఆపండి.`,
          }),
      priority: heavyRainAhead ? 'urgent' : 'good',
    });

    actions.push({
      id: 'harvest-storage',
      title: pick(locale, { en: 'Post-Harvest Moisture & Residue', hi: 'कटाई के बाद भंडारण', te: 'కోత అనంతర నిల్వ' }),
      detail: pick(locale, {
        en: 'Sun-dry grain to safe storage moisture (~12%) and incorporate straw back into soil instead of burning.',
        hi: 'अनाज को सुरक्षित नमी (~12%) तक सुखाएं और पराली जलाने के बजाय खेत में मिलाएं।',
        te: 'గింజలను సురక్షిత తేమ (~12%) వరకు ఆరబెట్టండి; గడ్డిని కాల్చకుండా నేలలో కలపండి.',
      }),
      priority: 'good',
    });
  }

  // Optional farmer question echo
  if (question && question.trim().length > 0) {
    actions.unshift({
      id: 'farmer-q',
      title: pick(locale, { en: 'Your Question', hi: 'आपका प्रश्न', te: 'మీ ప్రశ్న' }),
      detail: `"${question.trim()}" — ${pick(locale, {
        en: `Based on live data for ${farmName} (${cropTitle}, ${stageLabel}), follow the priority checks below.`,
        hi: `${farmName} (${cropTitle}, ${stageLabel}) के लाइव डेटा के आधार पर नीचे दिए मुख्य कदम देखें।`,
        te: `${farmName} (${cropTitle}, ${stageLabel}) లైవ్ డేటా ప్రకారం క్రింది సూచనలు పాటించండి.`,
      })}`,
      priority: 'watch',
    });
  }

  const headline = pick(locale, {
    en: `${farmName}: ${stageLabel} Guide`,
    hi: `${farmName}: ${stageLabel} सलाह`,
    te: `${farmName}: ${stageLabel} సూచనలు`,
  });

  const summary = pick(locale, {
    en: `Live status — Greenness (NDVI): ${fmt(ndvi, 2)} · Leaf Moisture (NDMI): ${fmt(ndmi, 2)} · 7-day rain forecast: ${fmt(rain7Next, 0)} mm · SAR radar passes: ${sarCount}.`,
    hi: `लाइव स्थिति — हरियाली (NDVI): ${fmt(ndvi, 2)} · नमी (NDMI): ${fmt(ndmi, 2)} · 7-दिन बारिश: ${fmt(rain7Next, 0)} मिमी · SAR रडार पास: ${sarCount}।`,
    te: `లైవ్ స్థితి — పచ్చదనం (NDVI): ${fmt(ndvi, 2)} · తేమ (NDMI): ${fmt(ndmi, 2)} · 7 రోజుల వర్షం: ${fmt(rain7Next, 0)} మి.మీ · SAR రాడార్ పాస్లు: ${sarCount}.`,
  });

  const voiceText = `${headline}. ${summary} ${actions.map((a) => `${a.title}: ${a.detail}`).join(' ')}`;

  const methodNote = pick(locale, {
    en: 'Method: Open-source FAO-56 / ICAR threshold rules combining live Sentinel-2, Sentinel-1 SAR, Open-Meteo, ISRIC SoilGrids & Copernicus DEM (100% client-side).',
    hi: 'विधि: लाइव Sentinel-2, Sentinel-1 SAR, Open-Meteo, ISRIC SoilGrids और Copernicus DEM पर आधारित ओपन-सोर्स FAO-56 / ICAR नियम (100% क्लाइंट-साइड)।',
    te: 'పద్ధతి: లైవ్ Sentinel-2, Sentinel-1 SAR, Open-Meteo, ISRIC SoilGrids మరియు Copernicus DEM ఆధారిత ఓపెన్-సోర్స్ FAO-56 / ICAR నియమాలు (100% క్లైంట్-సైడ్).',
  });

  return {
    stage,
    stageLabel,
    headline,
    summary,
    actions,
    voiceText,
    methodNote,
  };
}
