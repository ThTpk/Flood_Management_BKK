/**
 * canalCapacityModel.js
 * โมดูลคำนวณความจุเต็มตลิ่ง (Manning Trapezoidal), ปริมาณน้ำไหลเข้า (SCS-CN) และจุดล้นตลิ่ง 14 แม่น้ำ/คลองหลักกรุงเทพมหานคร
 */

import { clamp, computeScsCnRunoff } from './hydrology.js';

export const MATRIX_RAINFALL_LEVELS_MM = [10, 35, 65, 90, 120, 150];

export function classifyCanalLoadRatio(loadRatio) {
  if (loadRatio < 0.80) {
    return {
      id: 'normal',
      label_th: 'ปกติ (รับน้ำได้)',
      short_th: 'ปกติ',
      color: '#16a34a',
      badgeBg: '#dcfce7',
      badgeText: '#166534'
    };
  }
  if (loadRatio <= 1.00) {
    return {
      id: 'watch',
      label_th: 'เฝ้าระวัง (ใกล้เต็มตลิ่ง)',
      short_th: 'ใกล้เต็ม',
      color: '#f97316',
      badgeBg: '#ffedd5',
      badgeText: '#9a3412'
    };
  }
  if (loadRatio <= 1.50) {
    return {
      id: 'overflow_moderate',
      label_th: 'ล้นตลิ่งระดับปานกลาง',
      short_th: 'ล้นปานกลาง',
      color: '#dc2626',
      badgeBg: '#fee2e2',
      badgeText: '#991b1b'
    };
  }
  return {
    id: 'overflow_critical',
    label_th: 'ล้นตลิ่งวิกฤต',
    short_th: 'ล้นวิกฤต',
    color: '#991b1b',
    badgeBg: '#fecaca',
    badgeText: '#7f1d1d'
  };
}

function computeCanalManningCapacity(canal, simParams, condition) {
  const sec = canal.design_cross_section;
  const b = sec.bottom_width_m;
  const y = sec.bank_depth_m;
  const z = sec.side_slope_z;

  const Ac = (b + z * y) * y;
  const Pw = b + 2 * y * Math.sqrt(1 + z * z);
  const R = Ac / Math.max(0.1, Pw);

  const nBase = condition === 'silted' ? sec.mannings_n_silted : sec.mannings_n_clean;
  const nMult = clamp(Number(simParams.mannings_n_multiplier) || 1.0, 0.5, 2.5);
  const nEff = clamp(nBase * nMult, 0.011, 0.14);

  const S = Math.max(0.00012, canal.slope_s);
  const velocityMps = (1 / nEff) * Math.pow(R, 2 / 3) * Math.sqrt(S);
  const qManningRaw = Ac * velocityMps;

  const blockage = clamp(Number(simParams.pipe_blockage_ratio) || 0, 0, 0.75);
  const blockageFactor = 1 - blockage * 0.35;

  const pumpActive = simParams.pump_active !== false;
  const pumpMult = pumpActive ? Math.max(0, Number(simParams.pump_multiplier) || 1.0) : 0;
  let pumpDeltaCms = 0;
  if (!pumpActive || pumpMult === 0) {
    pumpDeltaCms = -Math.min(18.0, qManningRaw * 0.10);
  } else if (pumpMult > 1.0) {
    pumpDeltaCms = (pumpMult - 1.0) * Math.min(30.0, qManningRaw * 0.18);
  }

  const qBankfullEff = Math.max(0.5, qManningRaw * blockageFactor + pumpDeltaCms);

  return {
    areaM2: Ac,
    wettedPerimeterM: Pw,
    hydraulicRadiusM: R,
    nEff,
    velocityMps,
    qManningRaw,
    qBankfullEff
  };
}

function computeCriticalRain24h(qBankfullCms, areaKm2, tEffHr, cn2, sudsRed, amcMode) {
  const scsRef = computeScsCnRunoff(0, cn2, sudsRed, amcMode);
  const sCn = scsRef.S_mm;
  const ia = scsRef.Ia_mm;
  const qrCritMm = (qBankfullCms * 3600 * tEffHr) / (areaKm2 * 1000);
  const pCrit24h = ia + (qrCritMm + Math.sqrt(qrCritMm * qrCritMm + 4 * qrCritMm * sCn)) / 2;
  return {
    qrCritMm,
    pCrit24hMm: pCrit24h,
    effectiveCn: scsRef.effectiveCn
  };
}

function evaluateSingleCanalAtRain(canal, rain24hMm, simParams, canalCondition, manningClean, manningSilted, useDurationBuildup = false) {
  const hydro = canal.hydrology_params;
  const sudsRed = clamp(Number(simParams.suds_cn_reduction) || 0, 0, 25);
  const amcMode = simParams.amc_mode || 'AMC_II';

  const activeManning = canalCondition === 'silted' ? manningSilted : manningClean;
  const scs = computeScsCnRunoff(rain24hMm, hydro.cn_amc2, sudsRed, amcMode);
  const runoffVolumeM3 = (scs.runoffMm / 1000) * (hydro.subcatchment_area_km2 * 1e6);

  const tcHr = clamp((canal.computed_hydraulics?.tc_kirpich_min || (hydro.effective_peak_duration_hr * 60)) / 60, 0.5, 12.0);
  const stormDurationHr = clamp(Number(simParams.rainfall_duration_hr) || hydro.effective_peak_duration_hr, 0.5, 24);
  const buildup = useDurationBuildup ? clamp(stormDurationHr / tcHr, 0.15, 1.0) : 1.0;
  const routingDurationHr = useDurationBuildup ? Math.max(hydro.effective_peak_duration_hr, stormDurationHr * 0.75) : hydro.effective_peak_duration_hr;

  const qInCms = (runoffVolumeM3 / (3600 * hydro.effective_peak_duration_hr)) * buildup;
  const loadRatio = qInCms / Math.max(0.1, activeManning.qBankfullEff);
  const loadStatus = classifyCanalLoadRatio(loadRatio);
  const overflowVolumeM3 = Math.max(0, (qInCms - activeManning.qBankfullEff) * 3600 * routingDurationHr);

  const critActive = computeCriticalRain24h(activeManning.qBankfullEff, hydro.subcatchment_area_km2, hydro.effective_peak_duration_hr, hydro.cn_amc2, sudsRed, amcMode);
  const critClean = computeCriticalRain24h(manningClean.qBankfullEff, hydro.subcatchment_area_km2, hydro.effective_peak_duration_hr, hydro.cn_amc2, sudsRed, amcMode);
  const critSilted = computeCriticalRain24h(manningSilted.qBankfullEff, hydro.subcatchment_area_km2, hydro.effective_peak_duration_hr, hydro.cn_amc2, sudsRed, amcMode);

  const isOverflowing = loadRatio > 1.0;
  const overflowAreasEvaluated = (canal.overflow_areas || []).map((area) => ({
    ...area,
    canal_id: canal.id,
    canal_name_th: canal.name_th,
    is_demo_geometry: canal.is_demo_geometry,
    osm_way_ids: canal.osm_way_ids || [],
    loadRatio,
    loadStatus,
    isOverflowing,
    qBankfullCms: activeManning.qBankfullEff,
    qInCms,
    overflowVolumeM3,
    pCritActiveMm: critActive.pCrit24hMm,
    pCritCleanMm: critClean.pCrit24hMm,
    pCritSiltedMm: critSilted.pCrit24hMm
  }));

  return {
    id: canal.id,
    name_th: canal.name_th,
    osm_way_ids: canal.osm_way_ids || [],
    is_demo_geometry: canal.is_demo_geometry,
    length_m: canal.length_m,
    slope_s: canal.slope_s,
    geometry_source: canal.geometry_source,
    design_cross_section: canal.design_cross_section,
    hydrology_params: hydro,
    computed_hydraulics: canal.computed_hydraulics,
    canalCondition,
    effectiveCn: scs.effectiveCn,
    runoffDepthMm: scs.runoffMm,
    runoffVolumeM3,
    qInCms,
    qBankfullCleanCms: manningClean.qBankfullEff,
    qBankfullSiltedCms: manningSilted.qBankfullEff,
    qBankfullCms: activeManning.qBankfullEff,
    velocityMps: activeManning.velocityMps,
    effectiveManningN: activeManning.nEff,
    loadRatio,
    loadPct: loadRatio * 100,
    loadStatus,
    isOverflowing,
    overflowVolumeM3,
    pCritActiveMm: critActive.pCrit24hMm,
    pCritCleanMm: critClean.pCrit24hMm,
    pCritSiltedMm: critSilted.pCrit24hMm,
    overflowAreas: overflowAreasEvaluated
  };
}

export function evaluateCanalCapacities(canalModelData, rain24hMm, simParams = {}, canalCondition = 'silted') {
  const canals = canalModelData?.canals || [];
  const safeRain = Math.max(0, Number(rain24hMm) || 0);
  const condition = canalCondition === 'clean' ? 'clean' : 'silted';
  const useDurationBuildup = simParams.rain_input_mode === 'rate_duration' && Number(simParams.rainfall_duration_hr) > 0;

  const canalResults = canals.map((canal) => {
    const manningClean = computeCanalManningCapacity(canal, simParams, 'clean');
    const manningSilted = computeCanalManningCapacity(canal, simParams, 'silted');
    const current = evaluateSingleCanalAtRain(canal, safeRain, simParams, condition, manningClean, manningSilted, useDurationBuildup);
    return {
      ...current,
      matrixByRain: MATRIX_RAINFALL_LEVELS_MM.map((pMm) => {
        const evalAtP = evaluateSingleCanalAtRain(canal, pMm, simParams, condition, manningClean, manningSilted, false);
        return {
          rain24hMm: pMm,
          qInCms: evalAtP.qInCms,
          loadRatio: evalAtP.loadRatio,
          loadPct: evalAtP.loadPct,
          loadStatus: evalAtP.loadStatus,
          overflowVolumeM3: evalAtP.overflowVolumeM3,
          isOverflowing: evalAtP.isOverflowing
        };
      })
    };
  });

  const allOverflowZones = [];
  const canalByOsmWayId = new Map();
  for (const c of canalResults) {
    for (const area of c.overflowAreas) allOverflowZones.push(area);
    for (const wayStr of c.osm_way_ids) {
      const numericId = Number(String(wayStr).replace('way/', ''));
      if (!Number.isNaN(numericId)) canalByOsmWayId.set(numericId, c);
    }
  }

  const overflowingCanals = canalResults.filter((c) => c.isOverflowing);
  const watchCanals = canalResults.filter((c) => c.loadRatio >= 0.80 && c.loadRatio <= 1.00);
  const totalOverflowVolumeM3 = canalResults.reduce((s, c) => s + c.overflowVolumeM3, 0);

  return {
    rain24hMm: safeRain,
    canalCondition: condition,
    amcMode: simParams.amc_mode || 'AMC_II',
    sudsCnReduction: Number(simParams.suds_cn_reduction) || 0,
    manningsNMultiplier: Number(simParams.mannings_n_multiplier) || 1.0,
    matrixLevelsMm: MATRIX_RAINFALL_LEVELS_MM,
    canals: canalResults,
    overflowZones: allOverflowZones,
    canalByOsmWayId,
    overflowingCount: overflowingCanals.length,
    watchCount: watchCanals.length,
    totalOverflowVolumeM3
  };
}
