/**
 * hyetograph15mModel.js
 * แบบจำลองปริมาณฝน 12 ชั่วโมง ความละเอียด 15 นาที (48 ช่วงเวลา) สำหรับกรุงเทพมหานคร 6 กลุ่มเขต (50 เขต)
 * 1. Incremental SCS-CN ต่อ 6 กลุ่มเขต
 * 2. Discrete SCS Triangular Unit Hydrograph Convolution
 * 3. Storage-Drainage Routing ราย 15 นาที เชื่อม qCapEff 6 กลุ่มเขต + คลอง/อุโมงค์ 14 สาย
 * 4. แมปสถานะแต่ละช่วงเวลา (-1 สำหรับ 00:00, 0..47 หรือ Peak Envelope) ลงบนกริด 2D D8 และ 14 คลอง
 */

import {
  clamp,
  computeScsCnRunoff,
  computeTimeOfConcentration,
  computeTrapezoidalManning
} from './hydrology.js';
import { evaluateCanalCapacities } from './canalCapacityModel.js';
import { runOverland2dSimulation, summarizeDynamicFloodAreas } from './overland2d.js';

export const STEPS_15M = 48;
export const DT_HR = 0.25;
export const DT_SEC = 900;

export const HYETOGRAPH_PRESETS = [
  {
    id: 'moderate_steady_12h',
    label_th: '1. ฝนหนักปานกลางสม่ำเสมอ (รวม 53.4 มม.)',
    totalMm: 53.4,
    values: [
      0.5, 0.6, 0.8, 1.0, 1.2, 1.5, 1.7, 1.8, 2.0, 2.1, 2.2, 2.4,
      2.4, 2.2, 2.1, 2.0, 1.9, 1.8, 1.7, 1.6, 1.5, 1.5, 1.4, 1.4,
      1.3, 1.3, 1.2, 1.2, 1.1, 1.0, 1.0, 0.9, 0.9, 0.8, 0.7, 0.6,
      0.5, 0.4, 0.3, 0.3, 0.2, 0.2, 0.1, 0.1, 0.0, 0.0, 0.0, 0.0
    ]
  },
  {
    id: 'front_loaded_squall_12h',
    label_th: '2. พายุฝนฟ้าคะนองหนักต้นช่วง กทม. (รวม 115.5 มม.)',
    totalMm: 115.5,
    values: [
      3.0, 6.5, 14.5, 20.5, 17.0, 12.0, 8.5, 6.5, 4.5, 3.5, 2.8, 2.3,
      1.9, 1.6, 1.4, 1.2, 1.0, 0.9, 0.8, 0.7, 0.6, 0.6, 0.5, 0.5,
      0.4, 0.4, 0.3, 0.3, 0.2, 0.2, 0.2, 0.2, 0.0, 0.0, 0.0, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    ]
  },
  {
    id: 'scs_type2_peak_12h',
    label_th: '3. พายุกระจุกช่วงกลาง SCS Type II (รวม 160.1 มม.)',
    totalMm: 160.1,
    values: [
      0.4, 0.5, 0.7, 0.9, 1.1, 1.4, 1.7, 2.1, 2.5, 3.1, 4.0, 5.2,
      6.8, 9.5, 14.0, 20.0, 26.5, 18.0, 11.5, 7.5, 5.2, 4.0, 3.0, 2.3,
      1.8, 1.5, 1.2, 1.0, 0.8, 0.6, 0.5, 0.4, 0.3, 0.1, 0.0, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    ]
  },
  {
    id: 'double_peak_monsoon_12h',
    label_th: '4. พายุมรสุม 2 ระลอกวิกฤต (รวม 226.0 มม.)',
    totalMm: 226.0,
    values: [
      0.5, 0.8, 1.3, 2.0, 3.0, 4.8, 8.0, 12.5, 15.5, 11.0, 7.0, 4.5,
      2.8, 2.0, 1.4, 1.1, 1.4, 2.0, 3.2, 5.0, 8.2, 13.5, 20.5, 31.0,
      24.0, 14.5, 8.5, 5.5, 3.5, 2.4, 1.6, 1.2, 0.8, 0.6, 0.4, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    ]
  }
];

export function getHyetographPresets(bkkParams = null) {
  const raw = bkkParams?.rainfall_and_idf_bangkok?.presets_12h_15m;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((p) => ({
      id: p.id,
      label_th: p.name_th,
      totalMm: p.total_mm,
      ref: p.ref || '',
      values: normalizeHyetographArray(p.values_mm)
    }));
  }
  return HYETOGRAPH_PRESETS;
}

export function formatStepTimeLabel(stepIndex) {
  const raw = Math.floor(Number(stepIndex));
  if (raw < 0) {
    return {
      stepIndex: -1,
      startStr: '00:00',
      endStr: '00:00',
      rangeStr: '00:00 (ตั้งต้นก่อนฝน)'
    };
  }
  const k = clamp(raw || 0, 0, STEPS_15M - 1);
  const startMin = k * 15;
  const endMin = (k + 1) * 15;
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return {
    stepIndex: k,
    startStr: fmt(startMin),
    endStr: fmt(endMin),
    rangeStr: `${fmt(startMin)}–${fmt(endMin)}`
  };
}

export function normalizeHyetographArray(p15mArray) {
  const out = new Array(STEPS_15M).fill(0);
  if (Array.isArray(p15mArray)) {
    for (let i = 0; i < STEPS_15M; i++) {
      out[i] = clamp(Number(p15mArray[i]) || 0, 0, 100);
    }
  }
  return out;
}

function buildZoneUnitHydrograph(zone) {
  const { tcMinutes } = computeTimeOfConcentration(zone.flow_length_m, zone.slope_m_per_m);
  const tcHr = Math.max(0.25, tcMinutes / 60);
  const tpHr = 0.5 * DT_HR + 0.6 * tcHr;
  const tbHr = 2.67 * tpHr;
  const M = Math.max(1, Math.ceil(tbHr / DT_HR));
  const up = (0.208 * zone.area_sqkm) / tpHr;

  const uRaw = new Array(M + 1).fill(0);
  let sumU = 0;
  for (let m = 0; m <= M; m++) {
    const t = (m + 0.5) * DT_HR;
    const val = t <= tpHr
      ? up * (t / tpHr)
      : up * Math.max(0, (tbHr - t) / Math.max(1e-6, tbHr - tpHr));
    uRaw[m] = val;
    sumU += val;
  }

  const targetVolPerMmM3 = zone.area_sqkm * 1000;
  const scale = sumU > 0 ? targetVolPerMmM3 / (sumU * DT_SEC) : 0;
  const uh = uRaw.map((v) => v * scale);
  return { tcMinutes, tpHr, tbHr, M, uh };
}

export function runHyetograph15mSimulation(bkkParams, p15mArray, simParams = {}) {
  const p = normalizeHyetographArray(p15mArray);
  const zones = bkkParams?.hydrology_and_hydraulics?.subzones_bkk_6_groups?.zones || [];
  const totalAreaKm2 = Math.max(1.0, zones.reduce((s, z) => s + z.area_sqkm, 0));
  const sudsRed = clamp(Number(simParams.suds_cn_reduction) || 0, 0, 25);
  const amcMode = simParams.amc_mode || 'AMC_II';
  const detentionTotalM3 = Math.max(0, Number(simParams.detention_volume_m3) || 0);
  const initCanalFillRatio = clamp((Number(simParams.initial_canal_fill_pct) || 0) / 100, 0, 1.0);
  const initFloodMslEnabled = Boolean(simParams.initial_flood_msl_enabled && Number.isFinite(Number(simParams.initial_flood_msl_m)));
  const initFloodMslM = initFloodMslEnabled ? clamp(Number(simParams.initial_flood_msl_m), 0, 10) : null;

  const zoneCalcs = zones.map((zone) => {
    const ch = computeTrapezoidalManning(zone, simParams);
    const uhInfo = buildZoneUnitHydrograph(zone);
    return { zone, ch, uhInfo };
  });
  const qCapEff = Math.max(1.0, zoneCalcs.reduce((s, zc) => s + zc.ch.totalCapCms, 0));
  const qInitCms = qCapEff * initCanalFillRatio;

  const zoneSeries = zoneCalcs.map(({ zone, ch, uhInfo }) => {
    const qCumArr = new Array(STEPS_15M).fill(0);
    const dqArr = new Array(STEPS_15M).fill(0);
    const qInArr = new Array(STEPS_15M).fill(0);
    let pCum = 0;
    for (let k = 0; k < STEPS_15M; k++) {
      pCum += p[k];
      const scs = computeScsCnRunoff(pCum, zone.composite_cn_amc2, sudsRed, amcMode);
      qCumArr[k] = scs.runoffMm;
      const dq = Math.max(0, scs.runoffMm - (k > 0 ? qCumArr[k - 1] : 0));
      dqArr[k] = dq;

      let qSum = 0;
      const maxM = Math.min(k, uhInfo.M);
      for (let m = 0; m <= maxM; m++) {
        qSum += dqArr[k - m] * uhInfo.uh[m];
      }
      qInArr[k] = qSum;
    }
    return { id: zone.id, name_th: zone.name_th, areaKm2: zone.area_sqkm, capCms: ch.totalCapCms, qCumArr, dqArr, qInArr };
  });

  const steps = [];
  let pCum = 0;
  let vPondPrev = 0;
  let detRemaining = detentionTotalM3;
  let totalDrainedM3 = 0;
  let totalInflowM3 = 0;
  let maxPondM3 = 0;
  let peakQInCms = 0;
  let peakQInStep = 0;
  let peakPondStep = 0;
  let peakRain15mMm = 0;

  for (let k = 0; k < STEPS_15M; k++) {
    pCum += p[k];
    if (p[k] > peakRain15mMm) peakRain15mMm = p[k];

    const qRainInTotal = zoneSeries.reduce((s, zs) => s + zs.qInArr[k], 0);
    const qInTotal = qInitCms + qRainInTotal;
    const qCumBasinMm = zoneSeries.reduce((s, zs) => s + zs.qCumArr[k] * zs.areaKm2, 0) / totalAreaKm2;
    const dqBasinMm = zoneSeries.reduce((s, zs) => s + zs.dqArr[k] * zs.areaKm2, 0) / totalAreaKm2;

    const inflowM3 = qInTotal * DT_SEC;
    totalInflowM3 += inflowM3;

    const availableM3 = vPondPrev + inflowM3;
    const capStepM3 = qCapEff * DT_SEC;
    const drainedM3 = Math.min(availableM3, capStepM3);
    totalDrainedM3 += drainedM3;

    let excessM3 = Math.max(0, availableM3 - drainedM3);
    const detUsed = Math.min(excessM3, detRemaining);
    excessM3 -= detUsed;
    detRemaining -= detUsed;

    const vPond = excessM3;
    vPondPrev = vPond;

    if (qInTotal > peakQInCms) {
      peakQInCms = qInTotal;
      peakQInStep = k;
    }
    if (vPond > maxPondM3) {
      maxPondM3 = vPond;
      peakPondStep = k;
    }

    const qDrainedCms = drainedM3 / DT_SEC;
    const loadRatioBasin = qInTotal / qCapEff;
    const vPondMm = vPond / (totalAreaKm2 * 1000);
    const intensityMmHr = p[k] * 4;

    const activeRunoffHeadMm = dqBasinMm * 3.2 + vPondMm * 2.1;
    const canalPreFillFactor = 1 + initCanalFillRatio * 0.35;
    const gridEquivRainMm = p[k] <= 0 && vPond <= 0
      ? 0
      : Math.max(0, qCumBasinMm > 0.5 ? (18 + activeRunoffHeadMm) * canalPreFillFactor * clamp(qCumBasinMm / 18, 0.15, 1.45) : 0);

    steps.push({
      k,
      time: formatStepTimeLabel(k),
      pMm: p[k],
      intensityMmHr,
      pCumMm: pCum,
      qCumBasinMm,
      dqBasinMm,
      qRainInTotalCms: qRainInTotal,
      qInitCms,
      qInTotalCms: qInTotal,
      qDrainedCms,
      vPondM3: vPond,
      vPondMm,
      loadRatioBasin,
      gridEquivRainMm
    });
  }

  const peakStepIndex = maxPondM3 > 0 ? peakPondStep : peakQInStep;

  return {
    p15m: p,
    totalRainfallMm: pCum,
    peakRain15mMm,
    peakIntensityMmHr: peakRain15mMm * 4,
    qCapEff,
    qInitCms,
    initialCanalFillPct: initCanalFillRatio * 100,
    initialCanalFillRatio: initCanalFillRatio,
    initialFloodMslM: initFloodMslM,
    peakQInCms,
    peakQInStep,
    maxPondM3,
    peakPondStep,
    peakStepIndex,
    totalInflowM3,
    totalDrainedM3,
    detentionUsedM3: detentionTotalM3 - detRemaining,
    zoneCount: zones.length,
    steps
  };
}

export function evaluateHyetographStepOnGrid(
  grid,
  bkkParams,
  canalModelData,
  icsSpecData,
  hyetoResult,
  stepKey = 'peak',
  simParams = {},
  canalCondition = 'silted'
) {
  const isInitialT0 = Number(stepKey) === -1;
  const isPeakEnvelope = stepKey === 'peak';
  const k = isInitialT0
    ? -1
    : (isPeakEnvelope ? hyetoResult.peakStepIndex : clamp(Math.floor(Number(stepKey) || 0), 0, STEPS_15M - 1));

  const initFillRatio = hyetoResult.initialCanalFillRatio || 0;
  const initFloodMslM = hyetoResult.initialFloodMslM;

  const syntheticStep = isInitialT0
    ? {
      k: -1,
      time: formatStepTimeLabel(-1),
      pMm: 0,
      intensityMmHr: 0,
      pCumMm: 0,
      qCumBasinMm: 0,
      dqBasinMm: 0,
      qRainInTotalCms: 0,
      qInitCms: hyetoResult.qInitCms || 0,
      qInTotalCms: hyetoResult.qInitCms || 0,
      qDrainedCms: hyetoResult.qInitCms || 0,
      vPondM3: 0,
      vPondMm: 0,
      loadRatioBasin: initFillRatio,
      gridEquivRainMm: 0
    }
    : hyetoResult.steps[k];

  let canalDriverMm = 0;
  let gridRainMm = 0;

  if (!isInitialT0) {
    const pPeakDriver = Math.max(
      syntheticStep.gridEquivRainMm,
      isPeakEnvelope ? hyetoResult.totalRainfallMm * 0.92 : syntheticStep.gridEquivRainMm
    );
    const stormSeverityFactor = clamp((hyetoResult.peakQInCms / Math.max(1, hyetoResult.qCapEff)) * 1.15, 0.35, 1.35);
    canalDriverMm = isPeakEnvelope
      ? Math.max(syntheticStep.vPondMm * 4 + hyetoResult.totalRainfallMm * 0.68, hyetoResult.peakIntensityMmHr * 1.1) * clamp(stormSeverityFactor, 0.55, 1.25)
      : Math.max(syntheticStep.vPondMm * 4.5 + syntheticStep.dqBasinMm * 5.2, syntheticStep.pCumMm * 0.35 * clamp(syntheticStep.loadRatioBasin, 0.15, 1.3));
    gridRainMm = isPeakEnvelope
      ? Math.max(pPeakDriver, hyetoResult.maxPondM3 > 0 ? hyetoResult.totalRainfallMm * 0.85 : hyetoResult.totalRainfallMm * 0.65)
      : syntheticStep.gridEquivRainMm;
  }

  const syntheticSimParams = {
    ...simParams,
    rain_input_mode: 'rate_duration',
    rainfall_duration_hr: isInitialT0 ? 0.5 : (isPeakEnvelope ? 6.0 : Math.max(0.5, (k + 1) * DT_HR)),
    rain_rate_mmhr: syntheticStep.intensityMmHr,
    custom_rain_24h_mm: 0,
    custom_intensity_mmhr: 0
  };

  const rainfallForStep = {
    rainInputMode: 'hyetograph_15m',
    durationHr: syntheticSimParams.rainfall_duration_hr,
    intensityMmHr: isInitialT0 ? 0 : (isPeakEnvelope ? hyetoResult.peakIntensityMmHr : syntheticStep.intensityMmHr),
    eventRainfallMm: Math.max(0, gridRainMm),
    rain24hMm: Math.max(0, canalDriverMm),
    stepIndex: k,
    isInitialT0,
    isPeakEnvelope
  };

  const rawCanalCapacities = evaluateCanalCapacities(
    canalModelData,
    rainfallForStep.rain24hMm,
    syntheticSimParams,
    canalCondition
  );

  const adjustedCanals = rawCanalCapacities.canals.map((c) => {
    const qBaseCms = c.qBankfullCms * initFillRatio;
    const qCombinedCms = qBaseCms + c.qInCms;
    const combRatio = qCombinedCms / Math.max(0.1, c.qBankfullCms);
    const isOv = combRatio > 1.0;
    let status = c.loadStatus;
    if (combRatio < 0.80) {
      status = { id: 'normal', label_th: 'ปกติ (รับน้ำได้)', short_th: 'ปกติ', color: '#16a34a', badgeBg: '#dcfce7', badgeText: '#166534' };
    } else if (combRatio <= 1.00) {
      status = { id: 'watch', label_th: 'เฝ้าระวัง (ใกล้เต็มตลิ่ง)', short_th: 'ใกล้เต็ม', color: '#f97316', badgeBg: '#ffedd5', badgeText: '#9a3412' };
    } else if (combRatio <= 1.50) {
      status = { id: 'overflow_moderate', label_th: 'ล้นตลิ่งระดับปานกลาง', short_th: 'ล้นปานกลาง', color: '#dc2626', badgeBg: '#fee2e2', badgeText: '#991b1b' };
    } else {
      status = { id: 'overflow_critical', label_th: 'ล้นตลิ่งวิกฤต', short_th: 'ล้นวิกฤต', color: '#991b1b', badgeBg: '#fecaca', badgeText: '#7f1d1d' };
    }
    const ovVolM3 = Math.max(0, (qCombinedCms - c.qBankfullCms) * 3600 * (isInitialT0 ? 0.25 : 2.5));
    return {
      ...c,
      qInRainOnlyCms: c.qInCms,
      qBaseInitCms: qBaseCms,
      qInCms: qCombinedCms,
      loadRatio: combRatio,
      loadPct: combRatio * 100,
      loadStatus: status,
      isOverflowing: isOv,
      overflowVolumeM3: ovVolM3,
      overflowAreas: (c.overflowAreas || []).map((a) => ({
        ...a,
        loadRatio: combRatio,
        loadStatus: status,
        isOverflowing: isOv,
        qInCms: qCombinedCms,
        overflowVolumeM3: ovVolM3
      }))
    };
  });

  const canalByOsmWayId = new Map();
  const allOverflowZones = [];
  for (const c of adjustedCanals) {
    for (const a of c.overflowAreas || []) allOverflowZones.push(a);
    for (const w of c.osm_way_ids || []) {
      const idNum = Number(String(w).replace('way/', ''));
      if (!Number.isNaN(idNum)) canalByOsmWayId.set(idNum, c);
    }
  }
  const canalCapacities = {
    ...rawCanalCapacities,
    canals: adjustedCanals,
    overflowZones: allOverflowZones,
    canalByOsmWayId,
    overflowingCount: adjustedCanals.filter((c) => c.isOverflowing).length,
    watchCount: adjustedCanals.filter((c) => !c.isOverflowing && c.loadRatio >= 0.80).length,
    totalOverflowVolumeM3: adjustedCanals.reduce((s, c) => s + c.overflowVolumeM3, 0)
  };

  const overlandRes = runOverland2dSimulation(grid, syntheticSimParams, rainfallForStep, canalCapacities);

  let maxDepthM = overlandRes.maxDepthM;
  let maxRainAddedDepthM = 0;
  let initMslCells10 = 0;
  let rainExtraCells10 = 0;
  let insideCount = 0;

  for (const cell of grid.cells) {
    const rainDepthM = Number(cell.depthEstM) || 0;
    const dInit = initFloodMslM !== null ? Math.max(0, initFloodMslM - cell.elevationM) : 0;
    cell.initialMslDepthM = dInit;
    cell.rainAddedDepthM = rainDepthM;
    cell.depthEstM = clamp(dInit + rainDepthM, 0, 15);

    if (cell.depthEstM > maxDepthM) maxDepthM = cell.depthEstM;
    if (rainDepthM > maxRainAddedDepthM) maxRainAddedDepthM = rainDepthM;

    if (cell.inBoundary) {
      insideCount += 1;
      if (dInit >= 0.1) initMslCells10 += 1;
      if (dInit < 0.1 && cell.depthEstM >= 0.1) rainExtraCells10 += 1;
    }
  }

  const refAreaKm2 = Number(bkkParams?.metadata?.target_area?.area_sqkm_from_geometry) || grid?.gridAreaKm2 || 1566.578;
  const initMslArea10Km2 = insideCount > 0 ? (initMslCells10 / insideCount) * refAreaKm2 : 0;
  const rainAddedArea10Km2 = insideCount > 0 ? (rainExtraCells10 / insideCount) * refAreaKm2 : 0;

  const dynamicFloodSummary = summarizeDynamicFloodAreas(grid, bkkParams, canalCapacities, icsSpecData);
  dynamicFloodSummary.initialMslFloodM = initFloodMslM;
  dynamicFloodSummary.initialMslArea10Km2 = initMslArea10Km2;
  dynamicFloodSummary.rainAddedArea10Km2 = rainAddedArea10Km2;
  dynamicFloodSummary.maxRainAddedDepthM = maxRainAddedDepthM;

  return {
    stepKey,
    stepIndex: k,
    isInitialT0,
    isPeakEnvelope,
    step: syntheticStep,
    rainfall: rainfallForStep,
    canalCapacities,
    overlandMaxDepthM: maxDepthM,
    dynamicFloodSummary
  };
}
