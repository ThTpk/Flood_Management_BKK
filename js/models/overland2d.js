/**
 * overland2d.js
 * แบบจำลอง 2D Overland Flow Accumulation (D8) + ความใกล้ลำน้ำ/ความหนาแน่นลำน้ำจริงจาก OSM (454 สาย)
 * บนตารางกริด DEM 28x25 ครอบคลุมกรุงเทพมหานคร 50 เขต / 6 กลุ่มเขต (1,566.58 ตร.กม.)
 */

import { clamp, computeRainfallAndEws, computeScsCnRunoff } from './hydrology.js';
import { evaluateCanalCapacities } from './canalCapacityModel.js';

const OSM_WATERWAY_CATEGORIES = new Set(['river', 'canal']);

export function extractBoundaryRings(boundaryGeoJson) {
  const rings = [];
  if (!boundaryGeoJson?.features) return rings;
  for (const feat of boundaryGeoJson.features) {
    const g = feat.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') {
      rings.push(g.coordinates[0]);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) {
        rings.push(poly[0]);
      }
    }
  }
  return rings;
}

export function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInBoundary(lng, lat, rings) {
  if (!rings.length) return true;
  for (const r of rings) {
    if (pointInRing(lng, lat, r)) return true;
  }
  return false;
}

function extractDistrictPolygons(boundaryGeoJson) {
  const districts = [];
  if (!boundaryGeoJson?.features) return districts;
  for (const feat of boundaryGeoJson.features) {
    const p = feat.properties || {};
    const g = feat.geometry;
    if (!g) continue;
    const rings = [];
    if (g.type === 'Polygon' && g.coordinates?.[0]) {
      rings.push(g.coordinates[0]);
    } else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
      for (const poly of g.coordinates) {
        if (poly?.[0]) rings.push(poly[0]);
      }
    }
    if (!rings.length) continue;

    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const r of rings) {
      for (const [lon, lat] of r) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
    districts.push({
      code: p.district_code || p.code || p.name_th,
      name_th: p.name_th || 'กรุงเทพมหานคร',
      zoneGroupId: p.zone_group_id || 'central_bkk',
      zoneGroupTh: p.zone_group_th || '',
      centroidLat: Number(p.lat) || (minLat + maxLat) / 2,
      centroidLon: Number(p.lon) || (minLon + maxLon) / 2,
      minLon,
      maxLon,
      minLat,
      maxLat,
      rings
    });
  }
  return districts;
}

function findDistrictAtPoint(lng, lat, districts) {
  for (const d of districts) {
    if (lng < d.minLon || lng > d.maxLon || lat < d.minLat || lat > d.maxLat) continue;
    for (const ring of d.rings) {
      if (pointInRing(lng, lat, ring)) return d;
    }
  }
  return null;
}

export function bilinearSample(grid, lat, lng, accessor) {
  if (!grid || !grid.cells?.length) return NaN;
  const { bounds, cols, rows, cells } = grid;
  const dLng = (bounds.max_lng - bounds.min_lng) / cols;
  const dLat = (bounds.max_lat - bounds.min_lat) / rows;
  const cFloat = (lng - bounds.min_lng) / dLng - 0.5;
  const rFloat = (bounds.max_lat - lat) / dLat - 0.5;

  const c0 = clamp(Math.floor(cFloat), 0, cols - 1);
  const c1 = clamp(c0 + 1, 0, cols - 1);
  const r0 = clamp(Math.floor(rFloat), 0, rows - 1);
  const r1 = clamp(r0 + 1, 0, rows - 1);

  const tx = clamp(cFloat - c0, 0, 1);
  const ty = clamp(rFloat - r0, 0, 1);

  const v00 = Number(accessor(cells[r0 * cols + c0])) || 0;
  const v10 = Number(accessor(cells[r0 * cols + c1])) || 0;
  const v01 = Number(accessor(cells[r1 * cols + c0])) || 0;
  const v11 = Number(accessor(cells[r1 * cols + c1])) || 0;

  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}

function buildOsmToCanalLookup(canalModelData) {
  const map = new Map();
  for (const c of canalModelData?.canals || []) {
    for (const w of c.osm_way_ids || []) {
      const idNum = Number(String(w).replace('way/', ''));
      if (!Number.isNaN(idNum)) map.set(idNum, c.id);
    }
  }
  return map;
}

function distPointToSegmentMeters(pxLon, pyLat, x1Lon, y1Lat, x2Lon, y2Lat, mPerDegLon, mPerDegLat) {
  const px = (pxLon - x1Lon) * mPerDegLon;
  const py = (pyLat - y1Lat) * mPerDegLat;
  const dx = (x2Lon - x1Lon) * mPerDegLon;
  const dy = (y2Lat - y1Lat) * mPerDegLat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px, py);
  const t = clamp((px * dx + py * dy) / lenSq, 0, 1);
  return Math.hypot(px - t * dx, py - t * dy);
}

function clippedLengthInRadiusM(axM, ayM, bxM, byM, radiusM) {
  const dx = bxM - axM;
  const dy = byM - ayM;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return 0;
  const a = lenSq;
  const b = 2 * (axM * dx + ayM * dy);
  const c = axM * axM + ayM * ayM - radiusM * radiusM;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return 0;
  const sqrtD = Math.sqrt(disc);
  const t0 = clamp((-b - sqrtD) / (2 * a), 0, 1);
  const t1 = clamp((-b + sqrtD) / (2 * a), 0, 1);
  if (t1 <= t0) return 0;
  return (t1 - t0) * Math.sqrt(lenSq);
}

function collectWaterwayPolylines(bkkParams, waterwaysGeoJson, osmLookup) {
  const lines = [];
  let osmCount = 0;
  let schematicCount = 0;

  if (waterwaysGeoJson?.features) {
    for (const feat of waterwaysGeoJson.features) {
      const p = feat.properties || {};
      const g = feat.geometry;
      if (!g) continue;
      if (p.category && !OSM_WATERWAY_CATEGORIES.has(p.category)) continue;

      const osmId = p.osm_id ? Number(p.osm_id) : null;
      const canalModelId = osmId ? (osmLookup.get(osmId) || null) : null;

      if (g.type === 'LineString' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
        lines.push({ coordsLonLat: g.coordinates, osmId, canalModelId, isSchematic: false });
        osmCount += 1;
      } else if (g.type === 'MultiLineString' && Array.isArray(g.coordinates)) {
        for (const part of g.coordinates) {
          if (part.length >= 2) {
            lines.push({ coordsLonLat: part, osmId, canalModelId, isSchematic: false });
          }
        }
        osmCount += 1;
      }
    }
  }

  const schematicCanals = bkkParams?.spatial_reference?.demo_schematic_polylines?.canals || [];
  for (const sc of schematicCanals) {
    if (!Array.isArray(sc.coordinates) || sc.coordinates.length < 2) continue;
    lines.push({
      coordsLonLat: sc.coordinates.map(([lat, lon]) => [lon, lat]),
      osmId: null,
      canalModelId: sc.canal_model_id || null,
      isSchematic: true
    });
    schematicCount += 1;
  }

  return { lines, osmCount, schematicCount };
}

/**
 * สร้างตารางกริด DEM 28×25 ครอบคลุมกรุงเทพมหานคร 50 เขต / 6 กลุ่มเขต
 */
export function buildSpatialGrid(
  bkkParams,
  demData = null,
  boundaryGeoJson = null,
  waterwaysGeoJson = null,
  canalModelData = null
) {
  const cols = demData?.cols || 28;
  const rows = demData?.rows || 25;

  const bounds = demData?.bounds || {
    min_lng: 100.328,
    max_lng: 100.938,
    min_lat: 13.487,
    max_lat: 13.955
  };

  const midLat = (bounds.min_lat + bounds.max_lat) / 2;
  const dLng = (bounds.max_lng - bounds.min_lng) / cols;
  const dLat = (bounds.max_lat - bounds.min_lat) / rows;
  const dxM = dLng * 111195 * Math.cos((midLat * Math.PI) / 180);
  const dyM = dLat * 111195;
  const cellSizeM = Math.round(Math.sqrt(dxM * dyM));
  const cellAreaM2 = dxM * dyM;

  const boundaryRings = extractBoundaryRings(boundaryGeoJson);
  const districtPolys = extractDistrictPolygons(boundaryGeoJson);
  const osmLookup = buildOsmToCanalLookup(canalModelData);
  const { lines: waterwayLines, osmCount: osmWaterwayCount, schematicCount: schematicCanalCount } =
    collectWaterwayPolylines(bkkParams, waterwaysGeoJson, osmLookup);
  const densityRadiusM = 2000;
  const densityAreaKm2 = Math.PI * 2.0 * 2.0;

  const preparedLines = waterwayLines.map((line) => {
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const [lon, lat] of line.coordsLonLat) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    return { ...line, minLon, maxLon, minLat, maxLat };
  });

  const zones = bkkParams?.hydrology_and_hydraulics?.subzones_bkk_6_groups?.zones || [];
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const defaultZone = zones[0] || { id: 'central_bkk', name_th: 'กลุ่มกรุงเทพกลาง (9 เขต)', composite_cn_amc2: 92, default_hsg: 'D' };

  const groupCenters = {
    central_bkk: [13.758, 100.54],
    north_bkk: [13.86, 100.60],
    east_bkk: [13.79, 100.78],
    south_bkk: [13.70, 100.56],
    thonburi_north: [13.77, 100.44],
    thonburi_south: [13.64, 100.44]
  };

  const cells = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const lng = bounds.min_lng + (c + 0.5) * dLng;
      const lat = bounds.max_lat - (r + 0.5) * dLat;

      const matchedDistrict = findDistrictAtPoint(lng, lat, districtPolys);
      const inBoundary = Boolean(matchedDistrict);

      let zoneGroupId = matchedDistrict?.zoneGroupId || null;
      let districtName = matchedDistrict?.name_th || '';
      if (!zoneGroupId) {
        let bestDist = Infinity;
        for (const [gId, [cLat, cLon]] of Object.entries(groupCenters)) {
          const d = Math.hypot(lat - cLat, lng - cLon);
          if (d < bestDist) {
            bestDist = d;
            zoneGroupId = gId;
          }
        }
        districtName = 'นอกขอบเขต กทม.';
      }
      const zone = zoneMap.get(zoneGroupId) || defaultZone;

      const mPerDegLat = 111195;
      const mPerDegLon = 111195 * Math.cos((lat * Math.PI) / 180);
      const radiusDeg = 0.022;

      let minDistM = Infinity;
      let nearestOsmWayId = null;
      let nearestCanalModelId = null;
      let sumLengthWithin2KmM = 0;

      for (const line of preparedLines) {
        const bboxDx = Math.max(0, line.minLon - lng, lng - line.maxLon) * mPerDegLon;
        const bboxDy = Math.max(0, line.minLat - lat, lat - line.maxLat) * mPerDegLat;
        const bboxMinDistM = Math.hypot(bboxDx, bboxDy);
        const nearBBox =
          lng >= line.minLon - radiusDeg &&
          lng <= line.maxLon + radiusDeg &&
          lat >= line.minLat - radiusDeg &&
          lat <= line.maxLat + radiusDeg;

        if (!nearBBox && bboxMinDistM >= minDistM) continue;

        const coords = line.coordsLonLat;
        for (let k = 0; k < coords.length - 1; k++) {
          const [lon1, lat1] = coords[k];
          const [lon2, lat2] = coords[k + 1];
          const dM = distPointToSegmentMeters(lng, lat, lon1, lat1, lon2, lat2, mPerDegLon, mPerDegLat);
          if (dM < minDistM) {
            minDistM = dM;
            nearestOsmWayId = line.osmId;
            nearestCanalModelId = line.canalModelId;
          }
          if (nearBBox) {
            const axM = (lon1 - lng) * mPerDegLon;
            const ayM = (lat1 - lat) * mPerDegLat;
            const bxM = (lon2 - lng) * mPerDegLon;
            const byM = (lat2 - lat) * mPerDegLat;
            sumLengthWithin2KmM += clippedLengthInRadiusM(axM, ayM, bxM, byM, densityRadiusM);
          }
        }
      }

      const distToCanalM = Number.isFinite(minDistM) ? minDistM : 5000;
      const drainageDensityKmSq = (sumLengthWithin2KmM / 1000) / densityAreaKm2;

      let elevationM;
      let isRealDem = false;
      if (demData?.grid_elevations_msl && demData.grid_elevations_msl.length === cols * rows) {
        elevationM = Number(demData.grid_elevations_msl[idx]);
        isRealDem = true;
      } else {
        elevationM = 1.5;
      }

      let lulcClass = 'residential_medium';
      let lulcNumeric = 3;
      const hsg = zone.default_hsg || 'D';
      if (zoneGroupId === 'central_bkk' || zoneGroupId === 'south_bkk') {
        lulcClass = 'commercial_dense';
        lulcNumeric = 5;
      } else if (zoneGroupId === 'north_bkk' || zoneGroupId === 'thonburi_north') {
        lulcClass = 'residential_dense';
        lulcNumeric = 5;
      } else if (zoneGroupId === 'east_bkk' && lng > 100.80) {
        lulcClass = 'agriculture_row';
        lulcNumeric = 2;
      } else if (zoneGroupId === 'thonburi_south' && lat < 13.58) {
        lulcClass = 'agriculture_row';
        lulcNumeric = 2;
      } else if (distToCanalM < 450) {
        lulcClass = 'residential_dense';
        lulcNumeric = 4;
      }

      cells.push({
        index: idx,
        row: r,
        col: c,
        lng,
        lat,
        dLng,
        dLat,
        inBoundary,
        districtName,
        zoneGroupId,
        elevationM,
        isRealDem,
        slopePct: 0.4,
        distToCanalM,
        nearestOsmWayId,
        nearestCanalModelId,
        drainageDensityKmSq,
        overbankDepthM: 0,
        isCanalOverflowArea: false,
        canalOverflowStress: 0,
        zoneId: zone.id,
        zoneBaseCn: zone.composite_cn_amc2,
        lulcClass,
        lulcNumeric,
        hsg,
        cellAreaM2,
        d8TargetIndex: -1,
        flowVec: [0, 0],
        upstreamCount: 1,
        twi: 7.5,
        runoffMm: 0,
        accumulationM3: 0,
        depthEstM: 0,
        initialMslDepthM: 0,
        rainAddedDepthM: 0,
        mslFloodDepthM: 0,
        isFloodedByMsl: false
      });
    }
  }

  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1,  0],          [1,  0],
    [-1,  1], [0,  1], [1,  1]
  ];

  for (const cell of cells) {
    let bestDrop = 0;
    let bestNeighbor = null;
    let maxGrad = 0.0005;

    for (const [dc, dr] of neighbors) {
      const nc = cell.col + dc;
      const nr = cell.row + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nb = cells[nr * cols + nc];
      const stepDist = Math.hypot(dc * dxM, dr * dyM);
      const drop = (cell.elevationM - nb.elevationM) / stepDist;
      if (drop > maxGrad) maxGrad = drop;
      if (drop > bestDrop) {
        bestDrop = drop;
        bestNeighbor = { nb, dc, dr };
      }
    }

    cell.slopePct = clamp(maxGrad * 100, 0.08, 12);
    if (bestNeighbor) {
      cell.d8TargetIndex = bestNeighbor.nb.index;
      const len = Math.hypot(bestNeighbor.dc, bestNeighbor.dr) || 1;
      cell.flowVec = [bestNeighbor.dc / len, bestNeighbor.dr / len];
    }
  }

  const sortedDesc = cells.map((c) => c.index).sort((a, b) => cells[b].elevationM - cells[a].elevationM);
  for (const idx of sortedDesc) {
    const cell = cells[idx];
    if (cell.d8TargetIndex >= 0) {
      cells[cell.d8TargetIndex].upstreamCount += cell.upstreamCount;
    }
  }
  for (const cell of cells) {
    const specificAreaAs = (cell.upstreamCount * cell.cellAreaM2) / Math.max(200, cellSizeM);
    const tanBeta = Math.max(0.001, cell.slopePct / 100);
    cell.twi = Math.log(specificAreaAs / tanBeta);
  }

  const refAreaKm2 = Number(bkkParams?.metadata?.target_area?.area_sqkm_from_geometry) || 1566.578;

  return {
    cols,
    rows,
    cellSizeM,
    cellAreaM2,
    gridAreaKm2: refAreaKm2,
    bounds,
    boundaryRings,
    osmWaterwayCount,
    schematicCanalCount,
    minMsl: demData?.min_msl ?? Math.min(...cells.map((c) => c.elevationM)),
    maxMsl: demData?.max_msl ?? Math.max(...cells.map((c) => c.elevationM)),
    cells,
    sortedDesc
  };
}

export function runOverland2dSimulation(grid, simParams, rainfall, canalCapacities = null) {
  const sudsRed = Number(simParams.suds_cn_reduction) || 0;
  const blockage = clamp(Number(simParams.pipe_blockage_ratio) || 0, 0, 0.85);
  const tailwaterPenalty = Number(simParams.tailwater_offset_m) || 0;
  const canalById = new Map((canalCapacities?.canals || []).map((c) => [c.id, c]));
  const eventRainMm = Math.max(0, Number(rainfall?.eventRainfallMm) || 0);
  const durationHr = clamp(Number(rainfall?.durationHr ?? simParams.rainfall_duration_hr) || 3, 0.5, 24);

  if (eventRainMm <= 0) {
    for (const cell of grid.cells) {
      cell.runoffMm = 0;
      cell.accumulationM3 = 0;
      cell.overbankDepthM = 0;
      cell.isCanalOverflowArea = false;
      cell.depthEstM = 0;
    }
    return { maxDepthM: 0 };
  }

  for (const cell of grid.cells) {
    const scs = computeScsCnRunoff(eventRainMm, cell.zoneBaseCn, sudsRed, simParams.amc_mode);
    cell.runoffMm = scs.runoffMm;
    cell.accumulationM3 = (scs.runoffMm / 1000) * cell.cellAreaM2;
    cell.overbankDepthM = 0;
    cell.isCanalOverflowArea = false;
  }

  const durationAccumFactor = 1 + Math.min(0.24, Math.max(0, durationHr - 1) * 0.02);

  for (const idx of grid.sortedDesc) {
    const cell = grid.cells[idx];
    if (cell.d8TargetIndex >= 0) {
      const canalObj = cell.nearestCanalModelId ? canalById.get(cell.nearestCanalModelId) : null;
      const isBankOverflow = Boolean(canalObj && canalObj.loadRatio > 1.0 && cell.distToCanalM <= 900);
      const baseRetention = cell.distToCanalM < 900
        ? clamp(0.14 + blockage * 0.45 + tailwaterPenalty * 0.12 + (isBankOverflow ? 0.22 : 0), 0.1, 0.82)
        : clamp(0.06 + blockage * 0.12, 0.05, 0.25);
      const retention = clamp(baseRetention / durationAccumFactor, 0.04, 0.82);
      grid.cells[cell.d8TargetIndex].accumulationM3 += cell.accumulationM3 * (1 - retention);
    }
  }

  let maxDepthM = 0;
  const pumpRelief = simParams.pump_active === false ? 0 : Math.min(0.28, (Number(simParams.pump_multiplier) || 1) * 0.08);
  const microDrainThresholdM = clamp(0.024 * (1 - blockage * 0.55) * (1 - Math.min(0.35, Math.max(0, durationHr - 1) * 0.03)), 0.008, 0.026);

  for (const cell of grid.cells) {
    const eqAccum = cell.accumulationM3 / cell.cellAreaM2;
    const pondingFactor = cell.slopePct < 1.2 ? 1.32 : (cell.slopePct < 3.5 ? 1.02 : 0.7);
    const raw = Math.pow(eqAccum, 0.52) * 0.14 * pondingFactor * durationAccumFactor * (1 + blockage * 0.5 + tailwaterPenalty * 0.18);
    let overlandDepthM = 0;
    if (cell.runoffMm > 0 || eqAccum > 0.006) {
      const netRaw = raw - microDrainThresholdM;
      overlandDepthM = netRaw > 0 ? clamp(netRaw * (1 - pumpRelief), 0, 2.2) : 0;
    }

    const canalObj = cell.nearestCanalModelId ? canalById.get(cell.nearestCanalModelId) : null;
    let overbankAddM = 0;
    if (canalObj && canalObj.loadRatio > 1.0 && cell.distToCanalM <= 900) {
      const proxFactor = clamp(1 - (cell.distToCanalM / 900) * 0.85, 0.15, 1.0);
      const excessRatio = clamp(canalObj.loadRatio - 1.0, 0, 3.0);
      const volHeadM = clamp((canalObj.overflowVolumeM3 || 0) / (Math.max(2000, canalObj.length_m) * 900), 0, 0.65);
      overbankAddM = clamp((0.12 * excessRatio + volHeadM * 0.55) * proxFactor, 0.04, 0.95);
      cell.overbankDepthM = overbankAddM;
      cell.isCanalOverflowArea = true;
    }

    cell.depthEstM = clamp(overlandDepthM + overbankAddM, 0, 2.5);
    if (cell.depthEstM > maxDepthM) maxDepthM = cell.depthEstM;
  }

  return { maxDepthM };
}

export function summarizeDynamicFloodAreas(grid, bkkParams, canalCapacities = null, icsSpecData = null) {
  const refAreaKm2 = Number(bkkParams?.metadata?.target_area?.area_sqkm_from_geometry) || grid?.gridAreaKm2 || 1566.578;
  const insideCells = (grid?.cells || []).filter((c) => c.inBoundary);
  const totalInside = insideCells.length;

  let count10 = 0;
  let count30 = 0;
  let count60 = 0;
  let depthSum10 = 0;
  let maxDepthM = 0;
  let maxCell = null;

  const zones = bkkParams?.hydrology_and_hydraulics?.subzones_bkk_6_groups?.zones || [];
  const groupStatsMap = new Map();
  for (const z of zones) {
    groupStatsMap.set(z.id, {
      id: z.id,
      name_th: z.name_th,
      totalCells: 0,
      count10: 0,
      count30: 0,
      maxDepthM: 0,
      depthSum10: 0
    });
  }

  for (const cell of insideCells) {
    const d = Number(cell.depthEstM) || 0;
    if (d > maxDepthM) {
      maxDepthM = d;
      maxCell = cell;
    }
    if (d >= 0.1) {
      count10 += 1;
      depthSum10 += d;
    }
    if (d >= 0.3) count30 += 1;
    if (d >= 0.6) count60 += 1;

    const gs = groupStatsMap.get(cell.zoneGroupId);
    if (gs) {
      gs.totalCells += 1;
      if (d > gs.maxDepthM) gs.maxDepthM = d;
      if (d >= 0.1) {
        gs.count10 += 1;
        gs.depthSum10 += d;
      }
      if (d >= 0.3) gs.count30 += 1;
    }
  }

  const ratio10 = totalInside > 0 ? count10 / totalInside : 0;
  const ratio30 = totalInside > 0 ? count30 / totalInside : 0;
  const ratio60 = totalInside > 0 ? count60 / totalInside : 0;

  const zoneGroups = Array.from(groupStatsMap.values()).map((gs) => {
    const zAreaShareKm2 = totalInside > 0 ? (gs.totalCells / totalInside) * refAreaKm2 : 0;
    const zFlooded10Km2 = totalInside > 0 ? (gs.count10 / totalInside) * refAreaKm2 : 0;
    const zFlooded30Km2 = totalInside > 0 ? (gs.count30 / totalInside) * refAreaKm2 : 0;
    const sharePct = gs.totalCells > 0 ? (gs.count10 / gs.totalCells) * 100 : 0;
    const avgDepth10M = gs.count10 > 0 ? gs.depthSum10 / gs.count10 : 0;
    let status = 'ปกติ';
    let severity = 'normal';
    if (gs.maxDepthM >= 0.6) {
      status = 'ท่วมสูง (>60 ซม.)';
      severity = 'severe';
    } else if (gs.maxDepthM >= 0.3) {
      status = 'ท่วมขัง (>=30 ซม.)';
      severity = 'high';
    } else if (gs.maxDepthM >= 0.1) {
      status = 'น้ำขังผิวดิน (10-30 ซม.)';
      severity = 'watch';
    }
    return {
      id: gs.id,
      name_th: gs.name_th,
      zoneAreaKm2: zAreaShareKm2,
      area10cmKm2: zFlooded10Km2,
      area30cmKm2: zFlooded30Km2,
      floodedSharePct: sharePct,
      maxDepthEstM: gs.maxDepthM,
      avgFloodedDepthM: avgDepth10M,
      status,
      severity
    };
  }).sort((a, b) => b.maxDepthEstM - a.maxDepthEstM);

  const canals = (canalCapacities?.canals || []).map((c) => {
    const firstArea = c.overflowAreas?.[0] || null;
    const canalCells = insideCells.filter((cell) => cell.nearestCanalModelId === c.id && cell.distToCanalM <= 1200);
    let focusCell = null;
    for (const cc of canalCells) {
      if (!focusCell || cc.depthEstM > focusCell.depthEstM) focusCell = cc;
    }
    return {
      id: c.id,
      name_th: c.name_th,
      loadRatio: c.loadRatio,
      loadPct: c.loadPct,
      loadStatus: c.loadStatus,
      isOverflowing: c.isOverflowing,
      overflowVolumeM3: c.overflowVolumeM3 || 0,
      lat: firstArea?.lat ?? focusCell?.lat ?? 13.7563,
      lon: firstArea?.lon ?? focusCell?.lon ?? 100.55
    };
  });

  const overflowingCanals = canals.filter((c) => c.isOverflowing).sort((a, b) => b.loadRatio - a.loadRatio);
  const watchCanals = canals.filter((c) => !c.isOverflowing && c.loadRatio >= 0.8).sort((a, b) => b.loadRatio - a.loadRatio);

  const roadLayer = (icsSpecData?.gis_operational_layers || []).find((l) => l.layer_id === 'ics_road_crossings');
  const roadFeatures = roadLayer?.features || icsSpecData?.road_crossings || [];
  const roads = roadFeatures.map((r) => {
    const sampledDepthM = bilinearSample(grid, r.lat, r.lon, (c) => Number(c.depthEstM) || 0);
    const sampledOverbankM = bilinearSample(grid, r.lat, r.lon, (c) => Number(c.overbankDepthM) || 0);
    const modeledDepthM = Number.isFinite(sampledDepthM) ? sampledDepthM : 0;
    const overbankM = Number.isFinite(sampledOverbankM) ? sampledOverbankM : 0;
    const passable = modeledDepthM < 0.30;
    let status = 'สัญจรได้ปกติ';
    if (modeledDepthM >= 0.60) status = 'รถเล็กผ่านไม่ได้ (>60 ซม.)';
    else if (modeledDepthM >= 0.30) status = 'น้ำท่วมผิวจราจรสูง (30-60 ซม.)';
    else if (modeledDepthM >= 0.10) status = 'มีน้ำขังไหล่ทาง (10-30 ซม.)';
    return {
      id: r.id,
      name_th: r.name_th,
      district_group: r.district_group || '',
      road_agency: r.road_agency || '',
      lat: r.lat,
      lon: r.lon,
      modeledDepthM,
      overbankDepthM: overbankM,
      passable,
      status
    };
  }).sort((a, b) => b.modeledDepthM - a.modeledDepthM);

  return {
    refAreaKm2,
    totalInsideCells: totalInside,
    area10cmKm2: ratio10 * refAreaKm2,
    area10cmPct: ratio10 * 100,
    area30cmKm2: ratio30 * refAreaKm2,
    area30cmPct: ratio30 * 100,
    area60cmKm2: ratio60 * refAreaKm2,
    area60cmPct: ratio60 * 100,
    cells10cmCount: count10,
    cells30cmCount: count30,
    maxDepthM,
    maxDepthLoc: maxCell ? { lat: maxCell.lat, lon: maxCell.lon, districtName: maxCell.districtName, zoneGroupId: maxCell.zoneGroupId } : null,
    avgFloodedDepthM: count10 > 0 ? depthSum10 / count10 : 0,
    zoneGroups,
    villages: zoneGroups,
    overflowingCanals,
    watchCanals,
    roads
  };
}

export function evaluateIntensityDurationMatrix(
  grid,
  bkkParams,
  baseSimParams,
  canalModelData,
  canalCondition = 'silted',
  intensities = [15, 30, 50, 75, 100],
  durations = [1, 2, 3, 6, 12]
) {
  const workGrid = {
    ...grid,
    cells: (grid?.cells || []).map((c) => ({ ...c }))
  };
  const insideCount = workGrid.cells.filter((c) => c.inBoundary).length;
  const refAreaKm2 = Number(bkkParams?.metadata?.target_area?.area_sqkm_from_geometry) || grid?.gridAreaKm2 || 1566.578;
  const cells = [];

  for (const I of intensities) {
    for (const t of durations) {
      const scenarioParams = {
        ...baseSimParams,
        rain_input_mode: 'rate_duration',
        custom_rain_24h_mm: null,
        custom_intensity_mmhr: null,
        rain_rate_mmhr: I,
        rainfall_duration_hr: t
      };
      const rain = computeRainfallAndEws(bkkParams, scenarioParams);
      const canalEval = canalModelData
        ? evaluateCanalCapacities(canalModelData, rain.rain24hMm, scenarioParams, canalCondition)
        : null;
      const runRes = runOverland2dSimulation(workGrid, scenarioParams, rain, canalEval);

      let count10 = 0;
      let count30 = 0;
      for (const c of workGrid.cells) {
        if (!c.inBoundary) continue;
        if (c.depthEstM >= 0.1) count10 += 1;
        if (c.depthEstM >= 0.3) count30 += 1;
      }
      const ratio10 = insideCount > 0 ? count10 / insideCount : 0;
      const ratio30 = insideCount > 0 ? count30 / insideCount : 0;
      const overflowingCanalsCount = canalEval
        ? (Number.isFinite(canalEval.overflowingCount)
          ? canalEval.overflowingCount
          : (canalEval.canals || []).filter((c) => c.isOverflowing).length)
        : 0;

      let severity = 'none';
      if (ratio30 >= 0.08 || runRes.maxDepthM >= 0.75) severity = 'severe';
      else if (ratio10 >= 0.08 || runRes.maxDepthM >= 0.35 || overflowingCanalsCount >= 3) severity = 'high';
      else if (ratio10 > 0 || overflowingCanalsCount > 0) severity = 'watch';

      cells.push({
        intensityMmHr: I,
        durationHr: t,
        eventRainfallMm: rain.eventRainfallMm,
        area10cmKm2: ratio10 * refAreaKm2,
        area10cmPct: ratio10 * 100,
        area30cmKm2: ratio30 * refAreaKm2,
        maxDepthM: runRes.maxDepthM,
        overflowingCanalsCount,
        severity
      });
    }
  }

  return { intensities, durations, cells };
}
