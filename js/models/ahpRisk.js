/**
 * ahpRisk.js
 * โมเดลประเมินความเสี่ยงน้ำท่วมเชิงพื้นที่ 7 ปัจจัย AHP (CR = 0.01008) สำหรับกรุงเทพมหานคร 6 กลุ่มเขต
 */

import { clamp } from './hydrology.js';

function scoreDistanceFromRiver(distM) {
  if (distM < 250) return 5;
  if (distM < 600) return 4;
  if (distM < 1200) return 3;
  if (distM < 2200) return 2;
  return 1;
}

function scoreSlope(slopePct) {
  if (slopePct < 1.0) return 5;
  if (slopePct < 2.2) return 4;
  if (slopePct < 4.5) return 3;
  if (slopePct < 8.0) return 2;
  return 1;
}

function scoreLulc(lulcClass) {
  const map = {
    commercial_dense: 5,
    residential_dense: 5,
    industrial: 4,
    residential_medium: 3,
    agriculture_row: 2,
    park_green: 1
  };
  return map[lulcClass] || 3;
}

function scoreTwi(twi) {
  if (twi >= 10) return 5;
  if (twi >= 8.5) return 4;
  if (twi >= 7.0) return 3;
  if (twi >= 5.5) return 2;
  return 1;
}

function scoreDrainageDensity(dd) {
  if (dd >= 2.2) return 5;
  if (dd >= 1.5) return 4;
  if (dd >= 0.9) return 3;
  if (dd >= 0.4) return 2;
  return 1;
}

function scoreRainfall24h(rain24hMm) {
  if (rain24hMm > 150) return 5;
  if (rain24hMm >= 90) return 4;
  if (rain24hMm >= 60) return 3;
  if (rain24hMm >= 35) return 2;
  return 1;
}

function scoreSoilHsg(hsg) {
  if (hsg === 'D') return 5;
  if (hsg === 'C') return 4;
  if (hsg === 'B') return 2;
  return 1;
}

export function classifyFsi(fsiScore, fsiClasses) {
  for (const c of fsiClasses) {
    if (fsiScore >= c.min && fsiScore <= c.max) return c;
  }
  return fsiClasses[fsiClasses.length - 1];
}

export function computeAhpFloodRisk(grid, bkkParams, basinHydro, simParams, rainfall, canalCapacities = null) {
  const ahp = bkkParams.ahp_model;
  const weightMap = Object.fromEntries(ahp.factors.map((f) => [f.id, f.weight]));
  const fsiClasses = ahp.fsi_classification;
  const canalById = new Map((canalCapacities?.canals || []).map((c) => [c.id, c]));

  const blockage = clamp(Number(simParams.pipe_blockage_ratio) || 0, 0, 0.85);
  const tailwater = Number(simParams.tailwater_offset_m) || 0;
  const sudsRelief = (Number(simParams.suds_cn_reduction) || 0) * 0.04;
  const hydraulicStress = clamp((basinHydro.utilizationRatio - 1.2) * 0.10 + blockage * 0.6 + tailwater * 0.25 - sudsRelief, -0.4, 0.75);
  const rainScore = scoreRainfall24h(rainfall.rain24hMm);

  for (const cell of grid.cells) {
    const rDist = scoreDistanceFromRiver(cell.distToCanalM);
    const rSlope = scoreSlope(cell.slopePct);
    const rLulc = scoreLulc(cell.lulcClass);
    const rTwi = scoreTwi(cell.twi);
    const rDd = scoreDrainageDensity(cell.drainageDensityKmSq);
    const rRain = rainScore;
    const rHsg = scoreSoilHsg(cell.hsg);

    const baseFsi =
      weightMap.distance_from_river * rDist +
      weightMap.slope * rSlope +
      weightMap.lulc * rLulc +
      weightMap.twi * rTwi +
      weightMap.drainage_density * rDd +
      weightMap.rainfall * rRain +
      weightMap.soil_hsg * rHsg;

    let canalOverflowStress = 0;
    const canalObj = cell.nearestCanalModelId ? canalById.get(cell.nearestCanalModelId) : null;
    if (canalObj && cell.distToCanalM <= 900) {
      if (canalObj.loadRatio > 1.0) {
        const proxFactor = clamp(1 - (cell.distToCanalM / 900) * 0.65, 0.35, 1.0);
        canalOverflowStress = clamp((canalObj.loadRatio - 1.0) * 0.45 * proxFactor, 0.08, 0.85);
      } else if (canalObj.loadRatio >= 0.80) {
        canalOverflowStress = clamp(0.12 * (1 - cell.distToCanalM / 900), 0.02, 0.12);
      }
    }
    cell.canalOverflowStress = canalOverflowStress;

    const dynamicFsi = clamp(baseFsi + hydraulicStress + canalOverflowStress, 1.0, 5.0);
    cell.fsiScore = dynamicFsi;
    cell.fsiClass = classifyFsi(dynamicFsi, fsiClasses);
  }

  const zones = bkkParams.hydrology_and_hydraulics.subzones_bkk_6_groups.zones;
  const zoneGroupSummaries = zones.map((zone, idx) => {
    const insideCells = grid.cells.filter((c) => c.inBoundary && c.zoneGroupId === zone.id);
    const zCells = insideCells.length ? insideCells : grid.cells.filter((c) => c.zoneGroupId === zone.id);
    const avgFsi = zCells.length ? zCells.reduce((s, c) => s + c.fsiScore, 0) / zCells.length : 2.8;
    const peakFsi = zCells.length ? Math.max(...zCells.map((c) => c.fsiScore)) : 2.8;
    const combinedFsi = clamp(0.75 * avgFsi + 0.25 * peakFsi, 1.0, 5.0);
    const maxDepthEstM = zCells.length ? Math.max(...zCells.map((c) => c.depthEstM)) : 0;
    const zoneHydro = basinHydro.zoneResults.find((z) => z.id === zone.id) || basinHydro.zoneResults[idx] || basinHydro.zoneResults[0];

    return {
      id: zone.id,
      name: zone.name_th,
      districts: zone.districts || [],
      fsiScore: combinedFsi,
      fsiClass: classifyFsi(combinedFsi, fsiClasses),
      maxDepthEstM,
      zoneHydro
    };
  });

  const overallFsi = Math.max(...zoneGroupSummaries.map((z) => z.fsiScore));
  const overallClass = classifyFsi(overallFsi, fsiClasses);

  return {
    consistency: ahp.consistency,
    factors: ahp.factors,
    overallFsi,
    overallClass,
    zoneGroupSummaries,
    villageSummaries: zoneGroupSummaries
  };
}
