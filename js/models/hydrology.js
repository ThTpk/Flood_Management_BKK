/**
 * hydrology.js
 * โมเดลอุทกวิทยาพื้นที่กรุงเทพมหานคร 6 กลุ่มเขต (50 เขต):
 * - Sherman IDF (WMO 48455 กรุงเทพฯ) + เกณฑ์ฝนเมือง กทม. (60 / 90 / >150 มม.)
 * - SCS-CN Method + Antecedent Moisture Condition (AMC I/II/III)
 * - Rational Formula (Q_p = 0.278 C I A) + Kirpich Tc + Trapezoidal Manning
 */

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * แปลงรหัสกลุ่มเขตให้เป็นรูปแบบมาตรฐานเดียวกันระหว่าง GIS (central_bkk, thonburi_north)
 * และตารางทรัพยากร ICS (bkk_group_central, bkk_group_thon_north)
 */
const ICS_TO_GEO_GROUP = {
  bkk_group_central: 'central_bkk',
  bkk_group_north: 'north_bkk',
  bkk_group_east: 'east_bkk',
  bkk_group_south: 'south_bkk',
  bkk_group_thon_north: 'thonburi_north',
  bkk_group_thon_south: 'thonburi_south'
};

const GEO_TO_ICS_GROUP = {
  central_bkk: 'bkk_group_central',
  north_bkk: 'bkk_group_north',
  east_bkk: 'bkk_group_east',
  south_bkk: 'bkk_group_south',
  thonburi_north: 'bkk_group_thon_north',
  thonburi_south: 'bkk_group_thon_south'
};

export function toGeoGroupId(groupId) {
  return ICS_TO_GEO_GROUP[groupId] || groupId;
}

export function toIcsGroupId(groupId) {
  return GEO_TO_ICS_GROUP[groupId] || groupId;
}

export function adjustCnForAmc(cn2, amcMode) {
  const cn = clamp(cn2, 30, 99);
  if (amcMode === 'AMC_I') {
    return (4.2 * cn) / (10 - 0.058 * cn);
  }
  if (amcMode === 'AMC_III') {
    return (23 * cn) / (10 + 0.13 * cn);
  }
  return cn;
}

export function computeRainfallAndEws(bkkParams, simParams) {
  const rainSection = bkkParams.rainfall_and_idf_bangkok;
  const idf = rainSection.idf_sherman_demo_baseline;
  const T = clamp(Number(simParams.return_period_years) || 10, 2, 100);
  const durationHr = clamp(Number(simParams.rainfall_duration_hr) || 3, 0.25, 24);
  const tMin = durationHr * 60;

  const shermanI = (idf.a * Math.pow(T, idf.m)) / Math.pow(tMin + idf.b, idf.n);
  const rpMatch = idf.return_periods.find((r) => r.T_years === T);
  const p24Base = rpMatch
    ? rpMatch.P_24hr_mm
    : ((idf.a * Math.pow(T, idf.m)) / Math.pow(1440 + idf.b, idf.n)) * 24;

  const rainInputMode = simParams.rain_input_mode || 'idf_return_period';
  const hasCustom24h = Number(simParams.custom_rain_24h_mm) > 0;
  const hasCustomRate = rainInputMode === 'rate_duration' && Number(simParams.rain_rate_mmhr) >= 0;

  let intensityMmHr;
  let eventRainfallMm;
  let rain24hMm;
  let designUse;

  if (Number(simParams.custom_intensity_mmhr) > 0) {
    intensityMmHr = Number(simParams.custom_intensity_mmhr);
    eventRainfallMm = intensityMmHr * durationHr;
    rain24hMm = hasCustom24h ? Number(simParams.custom_rain_24h_mm) : eventRainfallMm;
    designUse = 'ความเข้มฝนกำหนดเอง';
  } else if (hasCustom24h) {
    rain24hMm = Number(simParams.custom_rain_24h_mm);
    intensityMmHr = rainInputMode === 'rate_duration'
      ? rain24hMm / durationHr
      : (rain24hMm * 0.42) / Math.pow(durationHr, 0.55);
    eventRainfallMm = rainInputMode === 'rate_duration'
      ? rain24hMm
      : rain24hMm * Math.min(1, Math.pow(durationHr / 24, 0.25));
    designUse = `ปริมาณฝน 24 ชม. กำหนดเอง (${rain24hMm.toFixed(0)} มม.)`;
  } else if (hasCustomRate) {
    intensityMmHr = clamp(Number(simParams.rain_rate_mmhr) || 0, 0, 200);
    eventRainfallMm = intensityMmHr * durationHr;
    rain24hMm = eventRainfallMm;
    designUse = `จำลอง ฝน × เวลา (${intensityMmHr.toFixed(0)} มม./ชม. × ${durationHr.toFixed(1)} ชม. = ${eventRainfallMm.toFixed(1)} มม.)`;
  } else {
    rain24hMm = p24Base;
    intensityMmHr = shermanI;
    eventRainfallMm = intensityMmHr * durationHr;
    designUse = rpMatch?.design_use || 'เหตุการณ์จำลอง IDF กรุงเทพมหานคร (WMO 48455)';
  }

  const ewsLevels = rainSection.ews_warning_thresholds?.levels || [];
  let ews = { id: 'normal', level: 0, name_th: 'ปกติ (< 60 มม./24 ชม.)', color: '#16a34a' };
  for (const lvl of ewsLevels) {
    const maxOk = lvl.rain_24h_max_mm === null ? Infinity : lvl.rain_24h_max_mm;
    if (rain24hMm >= lvl.rain_24h_min_mm && rain24hMm <= maxOk) {
      ews = {
        id: `level${lvl.level}`,
        level: lvl.level,
        name_th: `ระดับ ${lvl.level}: ${lvl.name_th}`,
        color: lvl.color
      };
      break;
    }
  }

  return {
    rainInputMode,
    returnPeriodYears: T,
    durationHr,
    intensityMmHr,
    eventRainfallMm,
    rain24hMm,
    designUse,
    ews,
    isDemoIdf: idf.is_demo_parameter
  };
}

export function computeScsCnRunoff(P_mm, cn2, sudsCnReduction = 0, amcMode = 'AMC_II') {
  const shiftedCn2 = clamp(cn2 - sudsCnReduction, 30, 99);
  const effectiveCn = adjustCnForAmc(shiftedCn2, amcMode);
  const S_mm = (25400 / effectiveCn) - 254;
  const Ia_mm = 0.2 * S_mm;
  const runoffMm = P_mm > Ia_mm && S_mm > 0
    ? Math.pow(P_mm - Ia_mm, 2) / (P_mm - Ia_mm + S_mm)
    : 0;

  return { effectiveCn, S_mm, Ia_mm, runoffMm };
}

export function computeTimeOfConcentration(lengthM, slope) {
  const safeL = Math.max(50, lengthM);
  const safeS = Math.max(0.00012, slope);
  const tcMinutes = 0.0195 * Math.pow(safeL, 0.77) * Math.pow(safeS, -0.385);
  return { tcMinutes, tcHours: tcMinutes / 60 };
}

export function computeTrapezoidalManning(zone, params) {
  const b = zone.channel_width_b_m * (Number(params.channel_width_multiplier) || 1.0);
  const y = zone.channel_depth_y_m;
  const z = zone.side_slope_z;

  const fullAc = (b + z * y) * y;
  const fullPw = b + 2 * y * Math.sqrt(1 + z * z);
  const blockage = clamp(Number(params.pipe_blockage_ratio) || 0, 0, 0.85);
  const effAc = fullAc * (1 - blockage * 0.8);
  const R = effAc / Math.max(0.5, fullPw);

  const n = clamp(zone.mannings_n * (Number(params.mannings_n_multiplier) || 1.0), 0.011, 0.14);
  const tailwaterPenalty = Number(params.effective_slope_penalty_factor) ||
    clamp(1 - (Number(params.tailwater_offset_m) || 0) * 0.28, 0.45, 1.15);
  const effSlope = Math.max(0.00012, zone.channel_slope_s0 * tailwaterPenalty);

  const velocityMs = (1 / n) * Math.pow(R, 2 / 3) * Math.sqrt(effSlope);
  const channelCapCms = effAc * velocityMs;
  const pumpCapCms = params.pump_active === false
    ? 0
    : (zone.pump_capacity_cms || 0) * (Number(params.pump_multiplier) || 1.0);
  const totalCapCms = channelCapCms + pumpCapCms;

  return { effectiveN: n, effectiveAreaM2: effAc, hydraulicRadiusM: R, velocityMs, channelCapCms, pumpCapCms, totalCapCms };
}

export function evaluateBasinHydrology(bkkParams, simParams, rainfall) {
  const zones = bkkParams.hydrology_and_hydraulics.subzones_bkk_6_groups.zones;
  const sudsRed = Number(simParams.suds_cn_reduction) || 0;
  const detentionTotalM3 = Number(simParams.detention_volume_m3) || 0;
  const totalAreaKm2 = zones.reduce((s, z) => s + z.area_sqkm, 0);

  const zoneResults = zones.map((zone) => {
    const scs = computeScsCnRunoff(rainfall.eventRainfallMm, zone.composite_cn_amc2, sudsRed, simParams.amc_mode);
    const tc = computeTimeOfConcentration(zone.flow_length_m, zone.slope_m_per_m);

    const cAdjusted = clamp(zone.composite_c - sudsRed * 0.014, 0.15, 0.95);
    const peakQpCms = 0.278 * cAdjusted * rainfall.intensityMmHr * zone.area_sqkm;
    const channel = computeTrapezoidalManning(zone, simParams);

    const runoffVolumeM3 = (scs.runoffMm / 1000) * (zone.area_sqkm * 1e6);
    const zoneDetentionM3 = detentionTotalM3 * (zone.area_sqkm / totalAreaKm2);
    const eventDrainVolM3 = channel.totalCapCms * rainfall.durationHr * 3600;
    const netOverflowM3 = Math.max(0, runoffVolumeM3 - eventDrainVolM3 - zoneDetentionM3);
    const capacityRatio = peakQpCms / Math.max(0.1, channel.totalCapCms);

    return {
      id: zone.id,
      icsGroupId: toIcsGroupId(zone.id),
      name_th: zone.name_th,
      districts: zone.districts || [],
      areaKm2: zone.area_sqkm,
      population: zone.population_dopa_2566 || 0,
      scs,
      tc,
      cAdjusted,
      peakQpCms,
      channel,
      runoffVolumeM3,
      zoneDetentionM3,
      netOverflowM3,
      capacityRatio
    };
  });

  const totalPeakQ = zoneResults.reduce((s, z) => s + z.peakQpCms, 0);
  const totalCapQ = zoneResults.reduce((s, z) => s + z.channel.totalCapCms, 0);
  const avgRunoffMm = zoneResults.reduce((s, z) => s + z.scs.runoffMm * z.areaKm2, 0) / totalAreaKm2;
  const avgVelocityMs = zoneResults.reduce((s, z) => s + z.channel.velocityMs, 0) / zoneResults.length;
  const maxTcMin = Math.max(...zoneResults.map((z) => z.tc.tcMinutes));
  const totalRunoffVolM3 = zoneResults.reduce((s, z) => s + z.runoffVolumeM3, 0);
  const totalOverflowM3 = zoneResults.reduce((s, z) => s + z.netOverflowM3, 0);

  const runLow = zoneResults.reduce((s, z, i) => {
    const scsLo = computeScsCnRunoff(rainfall.eventRainfallMm, zones[i].composite_cn_amc2 - 5, sudsRed, simParams.amc_mode);
    return s + scsLo.runoffMm * z.areaKm2;
  }, 0) / totalAreaKm2;
  const runHigh = zoneResults.reduce((s, z, i) => {
    const scsHi = computeScsCnRunoff(rainfall.eventRainfallMm, zones[i].composite_cn_amc2 + 5, sudsRed, simParams.amc_mode);
    return s + scsHi.runoffMm * z.areaKm2;
  }, 0) / totalAreaKm2;

  const avgCnEff = zoneResults.reduce((s, z) => s + z.scs.effectiveCn * z.areaKm2, 0) / totalAreaKm2;
  const avgIaMm = zoneResults.reduce((s, z) => s + z.scs.Ia_mm * z.areaKm2, 0) / totalAreaKm2;
  const utilizationRatio = totalPeakQ / Math.max(0.5, totalCapQ);

  return {
    totalAreaKm2,
    totalPeakQ,
    totalCapQ,
    utilizationRatio,
    avgRunoffMm,
    runoffUncertaintyRangeMm: [runLow, runHigh],
    avgCnEff,
    avgIaMm,
    avgVelocityMs,
    maxTcMin,
    totalRunoffVolM3,
    totalOverflowM3,
    zoneResults
  };
}
