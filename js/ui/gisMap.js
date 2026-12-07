/**
 * gisMap.js
 * แผนที่ GIS จริงของ กรุงเทพมหานคร (50 เขต / 6 กลุ่มเขต | 1,566.58 ตร.กม.) ด้วย Leaflet
 * - แนวเขตจริง 50 เขต กทม. (GeoJSON DOPA 10)
 * - ผืนความสูงและชั้นข้อมูลแบบ Smooth Bilinear Interpolated Raster (L.imageOverlay ตัดขอบตามแนวเขตจริง)
 * - เส้นชั้นความสูง Lowland Contour Lines ([0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0] ม.รทก.) และแนวขอบน้ำท่วม (Flood Shoreline)
 */

import { bilinearSample, pointInBoundary } from '../models/overland2d.js';
import { ROAD_STATUS_META } from '../models/icsEscalation.js';

function latToMercY(latDeg) {
  const rad = (latDeg * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

function mercYToLat(y) {
  return (360 / Math.PI) * (Math.atan(Math.exp(y)) - Math.PI / 4);
}

function lerpColor(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * k),
    Math.round(c1[1] + (c2[1] - c1[1]) * k),
    Math.round(c1[2] + (c2[2] - c1[2]) * k)
  ];
}

function sampleColorRamp(stops, val) {
  if (val <= stops[0][0]) return stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (val <= v1) {
      return lerpColor(c0, c1, (val - v0) / (v1 - v0 || 1));
    }
  }
  return stops[stops.length - 1][1];
}

const DEM_COLOR_STOPS = [
  [0.0, [14, 165, 233]],
  [0.8, [34, 197, 94]],
  [1.5, [132, 204, 22]],
  [2.5, [234, 179, 8]],
  [4.0, [249, 115, 22]],
  [6.0, [185, 28, 28]]
];

const FSI_COLOR_STOPS = [
  [1.0, [34, 197, 94]],
  [2.0, [132, 204, 22]],
  [3.0, [234, 179, 8]],
  [4.0, [249, 115, 22]],
  [5.0, [239, 68, 68]]
];

const LULC_COLOR_STOPS = [
  [1.0, [21, 128, 61]],
  [2.0, [101, 163, 13]],
  [3.0, [163, 230, 53]],
  [4.0, [244, 114, 182]],
  [5.0, [100, 116, 139]]
];

const STATIC_DEM_CONTOUR_LEVELS = [0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0];

const GROUP_DEPLOY_ANCHORS = {
  bkk_group_central: [13.7695, 100.5521],
  bkk_group_north: [13.8602, 100.6010],
  bkk_group_east: [13.7880, 100.7820],
  bkk_group_south: [13.7025, 100.5550],
  bkk_group_thon_north: [13.7700, 100.4480],
  bkk_group_thon_south: [13.6550, 100.4350]
};

function buildContourPolylines(field, fineRows, fineCols, lats, lngs, threshold, boundaryRings) {
  const segs = [];
  const interp = (a, b, va, vb) => {
    const denom = vb - va;
    if (Math.abs(denom) < 1e-9) return (a + b) * 0.5;
    const t = Math.max(0, Math.min(1, (threshold - va) / denom));
    return a + (b - a) * t;
  };

  for (let r = 0; r < fineRows - 1; r++) {
    const lat0 = lats[r];
    const lat1 = lats[r + 1];
    for (let c = 0; c < fineCols - 1; c++) {
      const lng0 = lngs[c];
      const lng1 = lngs[c + 1];

      const vTL = field[r * fineCols + c];
      const vTR = field[r * fineCols + (c + 1)];
      const vBR = field[(r + 1) * fineCols + (c + 1)];
      const vBL = field[(r + 1) * fineCols + c];

      const idx =
        (vTL >= threshold ? 8 : 0) |
        (vTR >= threshold ? 4 : 0) |
        (vBR >= threshold ? 2 : 0) |
        (vBL >= threshold ? 1 : 0);
      if (idx === 0 || idx === 15) continue;

      const top = [lat0, interp(lng0, lng1, vTL, vTR)];
      const right = [interp(lat0, lat1, vTR, vBR), lng1];
      const bot = [lat1, interp(lng0, lng1, vBL, vBR)];
      const left = [interp(lat0, lat1, vTL, vBL), lng0];

      const pairs = [];
      switch (idx) {
        case 1: case 14: pairs.push([left, bot]); break;
        case 2: case 13: pairs.push([bot, right]); break;
        case 3: case 12: pairs.push([left, right]); break;
        case 4: case 11: pairs.push([top, right]); break;
        case 5: pairs.push([left, top], [bot, right]); break;
        case 6: case 9: pairs.push([top, bot]); break;
        case 7: case 8: pairs.push([left, top]); break;
        case 10: pairs.push([top, right], [left, bot]); break;
      }

      for (const [p1, p2] of pairs) {
        const midLat = (p1[0] + p2[0]) * 0.5;
        const midLng = (p1[1] + p2[1]) * 0.5;
        if (!boundaryRings?.length || pointInBoundary(midLng, midLat, boundaryRings)) {
          segs.push([p1, p2]);
        }
      }
    }
  }
  return segs;
}

export function createSharedRasterCache(grid) {
  const W = 280;
  const H = 250;
  const { min_lat, max_lat, min_lng, max_lng } = grid.bounds;
  const mercTop = latToMercY(max_lat);
  const mercBot = latToMercY(min_lat);

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = W;
  maskCanvas.height = H;
  const mctx = maskCanvas.getContext('2d');
  mctx.fillStyle = '#000';
  mctx.beginPath();
  for (const ring of grid.boundaryRings) {
    ring.forEach(([lng, lat], i) => {
      const px = ((lng - min_lng) / (max_lng - min_lng)) * W;
      const py = ((mercTop - latToMercY(lat)) / (mercTop - mercBot)) * H;
      if (i === 0) mctx.moveTo(px, py);
      else mctx.lineTo(px, py);
    });
    mctx.closePath();
  }
  mctx.fill();
  const maskData = mctx.getImageData(0, 0, W, H).data;

  const cols = grid.cols;
  const rows = grid.rows;
  const dLng = (max_lng - min_lng) / cols;
  const dLat = (max_lat - min_lat) / rows;
  const totalPixels = W * H;

  const activeIndices = [];
  const maskPixels = new Uint8Array(totalPixels);
  const c0Arr = new Uint8Array(totalPixels);
  const c1Arr = new Uint8Array(totalPixels);
  const r0Arr = new Uint8Array(totalPixels);
  const r1Arr = new Uint8Array(totalPixels);
  const txArr = new Float32Array(totalPixels);
  const tyArr = new Float32Array(totalPixels);
  const elevArr = new Float32Array(totalPixels);

  for (let py = 0; py < H; py++) {
    const mercY = mercTop - ((py + 0.5) / H) * (mercTop - mercBot);
    const lat = mercYToLat(mercY);
    const rFloat = (max_lat - lat) / dLat - 0.5;
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(rFloat)));
    const r1 = Math.min(rows - 1, r0 + 1);
    const ty = Math.max(0, Math.min(1, rFloat - r0));

    for (let px = 0; px < W; px++) {
      const pIdx = py * W + px;
      if (maskData[pIdx * 4 + 3] <= 20) continue;

      const lng = min_lng + ((px + 0.5) / W) * (max_lng - min_lng);
      const cFloat = (lng - min_lng) / dLng - 0.5;
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor(cFloat)));
      const c1 = Math.min(cols - 1, c0 + 1);
      const tx = Math.max(0, Math.min(1, cFloat - c0));

      maskPixels[pIdx] = 1;
      activeIndices.push(pIdx);
      c0Arr[pIdx] = c0;
      c1Arr[pIdx] = c1;
      r0Arr[pIdx] = r0;
      r1Arr[pIdx] = r1;
      txArr[pIdx] = tx;
      tyArr[pIdx] = ty;

      const e00 = grid.cells[r0 * cols + c0].elevationM;
      const e10 = grid.cells[r0 * cols + c1].elevationM;
      const e01 = grid.cells[r1 * cols + c0].elevationM;
      const e11 = grid.cells[r1 * cols + c1].elevationM;
      elevArr[pIdx] = (e00 * (1 - tx) + e10 * tx) * (1 - ty) + (e01 * (1 - tx) + e11 * tx) * ty;
    }
  }

  const fCols = 76;
  const fRows = 70;
  const fLats = [];
  const fLngs = [];
  for (let r = 0; r < fRows; r++) {
    fLats.push(max_lat - ((r + 0.5) / fRows) * (max_lat - min_lat));
  }
  for (let c = 0; c < fCols; c++) {
    fLngs.push(min_lng + ((c + 0.5) / fCols) * (max_lng - min_lng));
  }
  const fDem = new Float32Array(fRows * fCols);
  for (let r = 0; r < fRows; r++) {
    for (let c = 0; c < fCols; c++) {
      fDem[r * fCols + c] = bilinearSample(grid, fLats[r], fLngs[c], (cell) => cell.elevationM);
    }
  }

  return {
    W, H, cols, activeIndices, maskPixels,
    c0Arr, c1Arr, r0Arr, r1Arr, txArr, tyArr, elevArr,
    workCanvas: maskCanvas,
    workCtx: mctx,
    staticDemUrl: null,
    staticDemContours: null,
    contourGrid: { fCols, fRows, fLats, fLngs, fDem }
  };
}

function renderRasterDataUrl(rc, pixelColorFn) {
  const imgData = rc.workCtx.createImageData(rc.W, rc.H);
  const data = imgData.data;

  for (let i = 0; i < rc.activeIndices.length; i++) {
    const pIdx = rc.activeIndices[i];
    const rgba = pixelColorFn(pIdx, rc);
    if (!rgba || rgba[3] === 0) continue;
    const off = pIdx * 4;
    data[off] = rgba[0];
    data[off + 1] = rgba[1];
    data[off + 2] = rgba[2];
    data[off + 3] = rgba[3];
  }

  rc.workCtx.putImageData(imgData, 0, 0);
  return rc.workCanvas.toDataURL('image/png');
}

function sampleBilinearOnPixel(grid, rc, pIdx, accessor) {
  const cols = rc.cols;
  const c0 = rc.c0Arr[pIdx], c1 = rc.c1Arr[pIdx];
  const r0 = rc.r0Arr[pIdx], r1 = rc.r1Arr[pIdx];
  const tx = rc.txArr[pIdx], ty = rc.tyArr[pIdx];
  const v00 = accessor(grid.cells[r0 * cols + c0]);
  const v10 = accessor(grid.cells[r0 * cols + c1]);
  const v01 = accessor(grid.cells[r1 * cols + c0]);
  const v11 = accessor(grid.cells[r1 * cols + c1]);
  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}

function initLeafletBaseAndPanes(containerEl, center, boundaryGeoJson, { zoomControl = false } = {}) {
  const L = window.L;
  const map = L.map(containerEl, {
    center: [center.lat, center.lon],
    zoom: 11,
    zoomControl
  });

  const rasterPane = map.createPane('rasterPane');
  rasterPane.style.zIndex = 350;
  const waterwayPane = map.createPane('waterwayPane');
  waterwayPane.style.zIndex = 430;
  const highlightPane = map.createPane('highlightPane');
  highlightPane.style.zIndex = 460;
  const icsPane = map.createPane('icsPane');
  icsPane.style.zIndex = 475;

  const basemaps = {
    osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: 'Tiles &copy; Esri'
    }),
    topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      attribution: '&copy; OpenTopoMap (CC-BY-SA)'
    })
  };
  basemaps.osm.addTo(map);
  L.control.scale({ metric: true, imperial: false }).addTo(map);

  let boundaryBounds = null;
  if (boundaryGeoJson) {
    boundaryBounds = L.geoJSON(boundaryGeoJson).getBounds();
    map.fitBounds(boundaryBounds, { padding: [18, 18] });
  }
  return { map, basemaps, boundaryBounds };
}

function drawBoundaryGeoJsonLayer(L, boundaryGeoJson, targetGroup, onClick = null) {
  if (!boundaryGeoJson) return;
  const layer = L.geoJSON(boundaryGeoJson, {
    style: {
      color: '#7e22ce',
      weight: 1.8,
      opacity: 0.9,
      fillColor: '#a855f7',
      fillOpacity: 0.03
    },
    onEachFeature: (feat, polyLayer) => {
      const p = feat.properties || {};
      const label = p.name_th
        ? `เขต${p.name_th} — ${p.zone_group_th || ''} (${Number(p.area_sqkm || 0).toFixed(2)} ตร.กม.)`
        : 'แนวเขตกรุงเทพมหานคร 50 เขต (1,566.58 ตร.กม.)';
      polyLayer.bindTooltip(label, { sticky: true });
      if (onClick) {
        polyLayer.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          onClick(feat);
        });
      }
    }
  });
  layer.addTo(targetGroup);
}

function drawDynamicFloodOverlayGroup(L, grid, rc, simState, imageBounds, targetGroup) {
  const dynMaxDepth = simState?.overlandMaxDepthM || 0;
  if (dynMaxDepth < 0.08) return;
  const dynFloodUrl = renderRasterDataUrl(rc, (pIdx) => {
    const d = sampleBilinearOnPixel(grid, rc, pIdx, (c) => Number(c.depthEstM) || 0);
    if (d < 0.08) return null;
    const rgb = sampleColorRamp([
      [0.08, [125, 211, 252]],
      [0.10, [56, 189, 248]],
      [0.30, [2, 132, 199]],
      [0.60, [29, 78, 216]],
      [1.00, [126, 34, 206]]
    ], d);
    const alpha = d < 0.10 ? Math.round(90 + ((d - 0.08) / 0.02) * 55) : Math.round(Math.min(205, 145 + d * 48));
    return [rgb[0], rgb[1], rgb[2], alpha];
  });
  L.imageOverlay(dynFloodUrl, imageBounds, { interactive: false, pane: 'rasterPane' }).addTo(targetGroup);

  const { fCols, fRows, fLats, fLngs } = rc.contourGrid;
  const fDepth = new Float32Array(fRows * fCols);
  for (let r = 0; r < fRows; r++) {
    for (let c = 0; c < fCols; c++) {
      fDepth[r * fCols + c] = bilinearSample(grid, fLats[r], fLngs[c], (cell) => Number(cell.depthEstM) || 0);
    }
  }
  const dynShorelineSegs = buildContourPolylines(fDepth, fRows, fCols, fLats, fLngs, 0.10, grid.boundaryRings);
  if (dynShorelineSegs.length > 0) {
    L.polyline(dynShorelineSegs, {
      pane: 'waterwayPane',
      color: '#0369a1',
      weight: 2.0,
      opacity: 0.9,
      dashArray: '4,3'
    })
      .bindTooltip('แนวขอบเขตน้ำท่วมแบบจำลอง (ฝน × เวลา) ระดับลึก >= 10 ซม.', { sticky: true })
      .addTo(targetGroup);
  }
}

function drawMslFloodOverlayGroup(L, grid, rc, mslAssessment, imageBounds, targetGroup) {
  const floodLevel = mslAssessment?.floodLevelMsl ?? 1.5;
  const floodUrl = renderRasterDataUrl(rc, (pIdx) => {
    const depth = floodLevel - rc.elevArr[pIdx];
    if (depth <= 0) return null;
    const rgb = sampleColorRamp([
      [0.0, [56, 189, 248]],
      [0.5, [2, 132, 199]],
      [1.5, [29, 78, 216]],
      [3.0, [49, 46, 129]]
    ], depth);
    return [rgb[0], rgb[1], rgb[2], 172];
  });
  L.imageOverlay(floodUrl, imageBounds, { interactive: false, pane: 'rasterPane' }).addTo(targetGroup);

  const { fCols, fRows, fLats, fLngs, fDem } = rc.contourGrid;
  const shorelineSegs = buildContourPolylines(fDem, fRows, fCols, fLats, fLngs, floodLevel, grid.boundaryRings);
  if (shorelineSegs.length > 0) {
    L.polyline(shorelineSegs, {
      color: '#1e3a8a',
      weight: 2.3,
      opacity: 0.92
    })
      .bindTooltip(`แนวขอบเขตน้ำท่วมที่ระดับ +${floodLevel.toFixed(1)} ม.รทก.`, { sticky: true })
      .addTo(targetGroup);
  }
}

export class BkkGisMap {
  constructor(mapContainerEl, inspectorEl, coordsReadoutEl, bkkParams, demData, boundaryGeoJson, waterwaysGeoJson, drainageData, grid, sharedRasterCache = null) {
    this.container = mapContainerEl;
    this.inspectorEl = inspectorEl;
    this.coordsReadoutEl = coordsReadoutEl;
    this.bkkParams = bkkParams;
    this.demData = demData;
    this.boundaryGeoJson = boundaryGeoJson;
    this.waterwaysGeoJson = waterwaysGeoJson;
    this.drainageData = drainageData;
    this.grid = grid;

    // เปิดเริ่มต้น 3 ชั้น: แนวเขต 50 เขต กทม., ลำน้ำจริง OSM, และความสูง DEM (ม.รทก.)
    this.layers = {
      boundary_bkk: true,
      osm_waterways: true,
      dem_elevation_msl: true,
      canal_overflow_zones: false,
      dynamic_rain_flood: false,
      inundation_msl: false,
      flood_risk_heatmap: false,
      verified_points: false,
      pumping_stations_ref: false,
      canal_flow: false,
      land_use: false,
      twi_layer: false,
      ics_command_posts: false,
      ics_shelter_candidates: false,
      ics_road_crossings: false,
      ics_pump_sandbag_deployments: false
    };

    this.map = null;
    this.basemaps = {};
    this.activeBasemapKey = 'osm';
    this.overlayGroups = {};
    this.highlightGroup = null;
    this.boundaryBounds = null;
    this.osmLayerById = new Map();
    this.schematicLayerByCanalId = new Map();

    this.simState = null;
    this.mslAssessment = null;
    this.icsState = null;
    this.rasterCache = sharedRasterCache || createSharedRasterCache(grid);

    this._initLeaflet();
  }

  _buildRasterDataUrl(pixelColorFn) {
    return renderRasterDataUrl(this.rasterCache, pixelColorFn);
  }

  _sampleBilinearOnPixel(pIdx, accessor) {
    return sampleBilinearOnPixel(this.grid, this.rasterCache, pIdx, accessor);
  }

  _initLeaflet() {
    if (typeof window.L === 'undefined') {
      this.container.innerHTML = '<div class="map-fallback">ไม่สามารถโหลดไลบรารีแผนที่ Leaflet ได้ (กรุณาเชื่อมต่ออินเทอร์เน็ต)</div>';
      return;
    }

    const L = window.L;
    const center = this.bkkParams.spatial_reference.map_center;
    const base = initLeafletBaseAndPanes(this.container, center, this.boundaryGeoJson, { zoomControl: false });
    this.map = base.map;
    this.basemaps = base.basemaps;
    this.boundaryBounds = base.boundaryBounds;

    Object.keys(this.layers).forEach((key) => {
      const grp = L.layerGroup();
      this.overlayGroups[key] = grp;
      if (this.layers[key]) grp.addTo(this.map);
    });
    this.highlightGroup = L.layerGroup().addTo(this.map);

    this.map.on('mousemove', (e) => {
      if (!this.grid) return;
      const { lat, lng } = e.latlng;
      const elev = bilinearSample(this.grid, lat, lng, (c) => c.elevationM);
      const inside = pointInBoundary(lng, lat, this.grid.boundaryRings);
      const floodLevel = this.mslAssessment?.floodLevelMsl ?? 1.5;
      const dynDepth = bilinearSample(this.grid, lat, lng, (c) => Number(c.depthEstM) || 0);
      const elevTxt = Number.isFinite(elev) ? `${elev.toFixed(2)} ม.รทก.` : '-';
      const dynTxt = Number.isFinite(dynDepth) && dynDepth >= 0.08 ? ` | แบบจำลองฝน: ~${(dynDepth * 100).toFixed(0)} ซม.` : '';
      const statusTxt = Number.isFinite(elev) ? (elev <= floodLevel ? `ท่วม ~${(floodLevel - elev).toFixed(2)} ม.` : 'พ้นน้ำ') : '';
      this.coordsReadoutEl.textContent = `${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E | ${inside ? 'ในเขต กทม.' : 'นอกเขต'} | สูง ${elevTxt} (${statusTxt})${dynTxt}`;
    });

    this.map.on('click', (e) => {
      this._inspectCoordinate(e.latlng.lat, e.latlng.lng);
    });
  }

  setBasemap(key) {
    if (!this.map || !this.basemaps[key] || key === this.activeBasemapKey) return;
    if (this.basemaps[this.activeBasemapKey]) this.map.removeLayer(this.basemaps[this.activeBasemapKey]);
    this.basemaps[key].addTo(this.map);
    this.activeBasemapKey = key;
  }

  setLayerVisible(layerName, visible) {
    this.layers[layerName] = visible;
    const grp = this.overlayGroups[layerName];
    if (!this.map || !grp) return;
    if (visible && !this.map.hasLayer(grp)) grp.addTo(this.map);
    if (!visible && this.map.hasLayer(grp)) this.map.removeLayer(grp);
  }

  focusCanalOverflow(canalResult) {
    if (!this.map || !canalResult) return;
    const L = window.L;
    if (this.highlightGroup) this.highlightGroup.clearLayers();
    if (!this.layers.osm_waterways) this.setLayerVisible('osm_waterways', true);
    if (!this.layers.canal_overflow_zones) this.setLayerVisible('canal_overflow_zones', true);

    const matchedLayers = [];
    for (const wayStr of canalResult.osm_way_ids || []) {
      const osmId = Number(String(wayStr).replace('way/', ''));
      const l = this.osmLayerById.get(osmId);
      if (l) matchedLayers.push(l);
    }
    const focusPoints = [];
    for (const l of matchedLayers) {
      L.geoJSON(l.toGeoJSON(), {
        pane: 'highlightPane',
        style: { color: '#facc15', weight: 7, opacity: 0.85 }
      }).addTo(this.highlightGroup);
    }

    const areas = canalResult.overflowAreas || [];
    areas.forEach((area, idx) => {
      focusPoints.push([area.lat, area.lon]);
      L.circleMarker([area.lat, area.lon], {
        radius: 14,
        color: '#facc15',
        weight: 3.5,
        dashArray: area.is_demo_geometry ? '5,3' : null,
        fillColor: canalResult.loadStatus.color,
        fillOpacity: 0.45
      })
        .bindTooltip(
          `${area.area_name_th} — ${canalResult.loadStatus.short_th} (${canalResult.loadPct.toFixed(0)}% | เกณฑ์ล้น ${canalResult.pCritActiveMm.toFixed(1)} มม.)`,
          { permanent: idx === 0, direction: 'top', className: canalResult.isOverflowing ? 'map-label-flooded' : 'map-label-normal' }
        )
        .addTo(this.highlightGroup);
    });

    if (focusPoints.length > 0) {
      if (matchedLayers.length > 0) {
        const grp = L.featureGroup([...matchedLayers, ...focusPoints.map((pt) => L.marker(pt))]);
        this.map.fitBounds(grp.getBounds(), { padding: [50, 50], maxZoom: 13 });
      } else {
        this.map.setView(focusPoints[0], 12);
      }
    }
    this._renderCanalInspector(canalResult, areas[0] || null);
  }

  focusCoordinates(lat, lon, zoom = 13, label = null) {
    if (!this.map) return;
    const L = window.L;
    if (this.highlightGroup) this.highlightGroup.clearLayers();
    this.map.setView([lat, lon], zoom);
    const halo = L.circleMarker([lat, lon], {
      pane: 'highlightPane',
      radius: 15,
      color: '#facc15',
      weight: 4,
      fillColor: '#facc15',
      fillOpacity: 0.3
    });
    if (label) {
      halo.bindTooltip(label, { permanent: true, direction: 'top', className: 'map-label-normal' });
    }
    halo.addTo(this.highlightGroup);
  }

  zoomBy(delta) {
    if (!this.map) return;
    if (delta > 1) this.map.zoomIn();
    else this.map.zoomOut();
  }

  resetView() {
    if (!this.map) return;
    if (this.boundaryBounds) {
      this.map.fitBounds(this.boundaryBounds, { padding: [20, 20] });
    } else {
      const center = this.bkkParams.spatial_reference.map_center;
      this.map.setView([center.lat, center.lon], 11);
    }
  }

  setData(grid, simState, mslAssessment, icsState = undefined) {
    this.grid = grid;
    this.simState = simState;
    this.mslAssessment = mslAssessment;
    if (icsState !== undefined) this.icsState = icsState;
    this.render();
  }

  _inspectBoundary(feat = null) {
    const p = feat?.properties || {};
    const districtHtml = p.name_th
      ? `<div class="inspector-title">เขต${p.name_th} (${p.zone_group_th || ''}) <span class="badge-verified">DOPA ${p.district_code || p.code || ''}</span></div>`
      : `<div class="inspector-title">ขอบเขตกรุงเทพมหานคร (50 เขต / 6 กลุ่มเขต) <span class="badge-verified">DOPA 10</span></div>`;
    this.inspectorEl.innerHTML = `
      ${districtHtml}
      <div class="inspector-meta">
        <span>พื้นที่${p.name_th ? 'เขต' : ' กทม.'}: <strong>${p.area_sqkm ? Number(p.area_sqkm).toFixed(2) : '1,566.58'} ตร.กม.</strong></span>
        <span>ขอบเขตปกครอง: <strong>กรุงเทพมหานคร (50 เขต / 6 กลุ่มเขต)</strong></span>
      </div>
      <p class="inspector-note"><strong>แหล่งอ้างอิง:</strong> OpenGISData-Thailand (DOPA 50 เขต กทม.) &amp; สำนักการระบายน้ำ กทม.</p>
    `;
  }

  _inspectCoordinate(lat, lng) {
    if (!this.grid) return;
    const { min_lng, max_lng, min_lat, max_lat } = this.grid.bounds;
    if (lng < min_lng || lng > max_lng || lat < min_lat || lat > max_lat) return;

    const elevM = bilinearSample(this.grid, lat, lng, (c) => c.elevationM);
    const slopePct = bilinearSample(this.grid, lat, lng, (c) => c.slopePct);
    const twiVal = bilinearSample(this.grid, lat, lng, (c) => c.twi);
    const fsiVal = bilinearSample(this.grid, lat, lng, (c) => c.fsiScore || 2.5);
    const inside = pointInBoundary(lng, lat, this.grid.boundaryRings);

    const dLng = (max_lng - min_lng) / this.grid.cols;
    const dLat = (max_lat - min_lat) / this.grid.rows;
    const col = Math.min(this.grid.cols - 1, Math.max(0, Math.floor((lng - min_lng) / dLng)));
    const row = Math.min(this.grid.rows - 1, Math.max(0, Math.floor((max_lat - lat) / dLat)));
    const cell = this.grid.cells[row * this.grid.cols + col];
    const groupObj = this.simState?.ahp?.zoneGroupSummaries?.find((g) => g.id === cell.zoneGroupId) || null;

    const floodLevel = this.mslAssessment?.floodLevelMsl ?? 1.5;
    const depthM = Math.max(0, floodLevel - elevM);
    const mslStatus = depthM > 0
      ? `<strong style="color:#1d4ed8">ท่วมลึก ${depthM.toFixed(2)} ม.</strong> (ที่ระดับ +${floodLevel.toFixed(1)} ม.รทก.)`
      : `<strong style="color:#16a34a">พ้นน้ำ +${(elevM - floodLevel).toFixed(2)} ม.</strong>`;

    const dynDepthM = Math.max(0, bilinearSample(this.grid, lat, lng, (c) => Number(c.depthEstM) || 0));
    const dynColor = dynDepthM >= 1.0 ? '#7e22ce' : (dynDepthM >= 0.6 ? '#dc2626' : (dynDepthM >= 0.3 ? '#ea580c' : (dynDepthM >= 0.1 ? '#0284c7' : '#16a34a')));
    const dynStatus = dynDepthM >= 0.1
      ? `<strong style="color:${dynColor}">ท่วม ~${(dynDepthM * 100).toFixed(0)} ซม. (${dynDepthM.toFixed(2)} ม.)</strong>`
      : `<strong style="color:#16a34a">ไม่ท่วมขัง (${(dynDepthM * 100).toFixed(1)} ซม.)</strong>`;

    this.inspectorEl.innerHTML = `
      <div class="inspector-title">พิกัด ${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E (${inside ? `เขต${cell.districtName}` : 'นอกขอบเขต กทม.'}) — ${groupObj ? groupObj.name.split(' (')[0] : ''} <span class="badge-verified">DEM จริง m MSL</span></div>
      <div class="inspector-meta">
        <span>น้ำท่วมจำลอง (ฝน×เวลา): ${dynStatus}</span>
        <span>ความสูงพื้นที่: <strong>+${elevM.toFixed(2)} ม.รทก.</strong></span>
        <span>สถานะอ้างอิง ม.รทก.: ${mslStatus}</span>
        <span>ระยะห่างลำน้ำ: <strong>${cell.distToCanalM.toFixed(0)} ม.</strong> (D<sub>d</sub> = ${cell.drainageDensityKmSq.toFixed(2)} กม./ตร.กม.)</span>
        ${cell.isCanalOverflowArea ? `<span>น้ำล้นตลิ่ง (≤900 ม.): <strong style="color:#dc2626">+${(cell.overbankDepthM * 100).toFixed(0)} ซม.</strong></span>` : ''}
        <span>FSI (AHP): <strong>${fsiVal.toFixed(2)}</strong></span>
        <span>ความลาดชัน: <strong>${slopePct.toFixed(2)}%</strong></span>
        <span>TWI: <strong>${twiVal.toFixed(2)}</strong></span>
      </div>
      <p class="inspector-note"><strong>แหล่งอ้างอิง:</strong> ${this.demData?._meta?.source || 'Copernicus DEM GLO-90'}, ลำน้ำ OSM 454 features + แบบจำลอง D8/SCS-CN/Manning &amp; ขอบเขต DOPA 50 เขต กทม.</p>
    `;
  }

  _inspectVerifiedPoint(pt) {
    const mslItem = this.mslAssessment?.verifiedAssessment?.find((a) => a.id === pt.id);
    const floodLevel = this.mslAssessment?.floodLevelMsl ?? 1.5;

    let extraHtml = '';
    if (mslItem) {
      extraHtml += `<span>ความสูงพื้นดิน: <strong>+${mslItem.groundMsl.toFixed(2)} ม.รทก.</strong></span>`;
      extraHtml += mslItem.isFlooded
        ? `<span>ที่ระดับ +${floodLevel.toFixed(1)} ม.รทก.: <strong style="color:#dc2626">ท่วมลึก ${mslItem.depthM.toFixed(2)} ม.</strong></span>`
        : `<span>ที่ระดับ +${floodLevel.toFixed(1)} ม.รทก.: <strong style="color:#16a34a">พ้นน้ำ (+${mslItem.clearanceM.toFixed(2)} ม.)</strong></span>`;
    }

    this.inspectorEl.innerHTML = `
      <div class="inspector-title">${pt.name_th} <span class="badge-verified">พิกัดจริง (Verified)</span></div>
      <div class="inspector-meta">
        <span>พิกัด: <strong>${pt.lat.toFixed(5)}°N, ${pt.lon.toFixed(5)}°E</strong></span>
        ${extraHtml}
      </div>
      <p class="inspector-note">${pt.address || pt.notes || ''} | <strong>แหล่งอ้างอิง:</strong> ${pt.source} &amp; Copernicus DEM (m MSL)</p>
    `;
  }

  _renderCanalInspector(canalResult, area = null) {
    const geomBadge = canalResult.is_demo_geometry
      ? '<span class="badge-demo">แนวลำน้ำสังเขป</span>'
      : '<span class="badge-verified">แนวลำน้ำจริง OSM</span>';
    const areasHtml = (canalResult.overflowAreas || []).map((a) =>
      `<li><strong>${a.area_name_th}</strong> (${a.road_impact || '-'})</li>`
    ).join('');

    this.inspectorEl.innerHTML = `
      <div class="inspector-title">${canalResult.name_th} ${geomBadge} <span class="badge-demo">Demo Cross-Section</span></div>
      <div class="inspector-meta">
        <span>ความจุหน้าตัด (Q<sub>cap</sub>): <strong>${canalResult.qBankfullCms.toFixed(1)} m³/s</strong></span>
        <span>ปริมาณน้ำไหลเข้า (Q<sub>in</sub>): <strong>${canalResult.qInCms.toFixed(1)} m³/s</strong></span>
        <span>ภาระน้ำ (L<sub>R</sub>): <strong style="color:${canalResult.loadStatus.color}">${canalResult.loadPct.toFixed(0)}% (${canalResult.loadStatus.label_th})</strong></span>
        <span>เกณฑ์ฝน 24 ชม. เริ่มล้น: <strong>${canalResult.pCritActiveMm.toFixed(1)} มม.</strong></span>
        <span>ความยาว: <strong>${canalResult.length_m.toLocaleString()} ม.</strong> (S=${canalResult.slope_s.toFixed(5)})</span>
      </div>
      ${areasHtml ? `<ul class="gov-list" style="margin:4px 0 0;">${areasHtml}</ul>` : ''}
      ${area ? `<p class="inspector-note">จุดเฝ้าระวัง: ${area.area_name_th}</p>` : ''}
    `;
  }

  render() {
    if (!this.map || typeof window.L === 'undefined' || !this.grid) return;
    const L = window.L;
    const rc = this.rasterCache;
    const { min_lat, max_lat, min_lng, max_lng } = this.grid.bounds;
    const imageBounds = [[min_lat, min_lng], [max_lat, max_lng]];

    Object.values(this.overlayGroups).forEach((g) => g.clearLayers());
    drawBoundaryGeoJsonLayer(L, this.boundaryGeoJson, this.overlayGroups.boundary_bkk, (feat) => this._inspectBoundary(feat));

    this.osmLayerById.clear();
    this.schematicLayerByCanalId.clear();
    if (this.waterwaysGeoJson?.features) {
      const catNames = { river: 'แม่น้ำ (River)', canal: 'คลองระบายน้ำ (Canal)' };
      const canalMapByWay = this.simState?.canalCapacities?.canalByOsmWayId || null;

      L.geoJSON(this.waterwaysGeoJson, {
        pane: 'waterwayPane',
        interactive: false,
        filter: (feat) => ['river', 'canal'].includes(feat.properties?.category),
        style: (feat) => {
          const cat = feat.properties?.category;
          const isModeled = Boolean(canalMapByWay?.has(feat.properties?.osm_id));
          return { color: '#ffffff', weight: isModeled ? 5.2 : (cat === 'river' ? 4.4 : 2.8), opacity: 0.65 };
        }
      }).addTo(this.overlayGroups.osm_waterways);

      L.geoJSON(this.waterwaysGeoJson, {
        pane: 'waterwayPane',
        style: (feat) => {
          const osmId = feat.properties?.osm_id;
          const modeledCanal = canalMapByWay?.get(osmId);
          if (modeledCanal) {
            return {
              color: modeledCanal.loadStatus.color,
              weight: modeledCanal.isOverflowing ? 4.4 : 3.2,
              opacity: 0.96
            };
          }
          const cat = feat.properties?.category;
          const inPoly = feat.properties?.in_bkk_poly;
          if (cat === 'river') return { color: '#1d4ed8', weight: inPoly ? 3.5 : 2.8, opacity: 0.94 };
          return { color: '#0284c7', weight: 2.0, opacity: 0.85 };
        },
        onEachFeature: (feat, layer) => {
          const p = feat.properties || {};
          if (p.osm_id) this.osmLayerById.set(p.osm_id, layer);
          const modeledCanal = canalMapByWay?.get(p.osm_id);
          const displayName = (p.name && p.name.trim()) || `${catNames[p.category] || 'คลอง'} (OSM)`;
          const statusSuffix = modeledCanal ? ` [${modeledCanal.loadStatus.short_th} ${modeledCanal.loadPct.toFixed(0)}%]` : '';
          layer.bindTooltip(`${displayName}${statusSuffix}`, { sticky: true });
          layer.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            if (modeledCanal) {
              this._renderCanalInspector(modeledCanal);
              return;
            }
            this.inspectorEl.innerHTML = `
              <div class="inspector-title">${displayName} <span class="badge-verified">OSM Water</span></div>
              <div class="inspector-meta">
                <span>ประเภท: <strong>${catNames[p.category] || p.category}</strong></span>
                <span>OSM ID: <strong>way/${p.osm_id}</strong></span>
                <span>ในเขต กทม.: <strong>${p.in_bkk_poly ? 'ใช่' : 'พื้นที่ต่อเนื่อง'}</strong></span>
              </div>
              <p class="inspector-note"><strong>แหล่งอ้างอิง:</strong> OpenStreetMap Overpass API</p>
            `;
          });
        }
      }).addTo(this.overlayGroups.osm_waterways);
    }

    const overflowZones = this.simState?.canalCapacities?.overflowZones || [];
    for (const area of overflowZones) {
      const color = area.loadStatus.color;
      if (area.isOverflowing) {
        L.circleMarker([area.lat, area.lon], {
          radius: 14, color: '#dc2626', weight: 2, opacity: 0.7, fillColor: '#ef4444', fillOpacity: 0.22, interactive: false
        }).addTo(this.overlayGroups.canal_overflow_zones);
      }
      const ptMarker = L.circleMarker([area.lat, area.lon], {
        radius: area.isOverflowing ? 8.5 : 7, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 0.95
      });
      ptMarker.bindTooltip(
        `<strong>${area.area_name_th}</strong><br>ลำน้ำ: ${area.canal_name_th.split(' (')[0]}<br>ภาระน้ำ: ${area.loadStatus.short_th} (${(area.loadRatio * 100).toFixed(0)}%) | เริ่มล้น: ${area.pCritActiveMm.toFixed(1)} มม.`,
        { sticky: true, direction: 'top' }
      );
      ptMarker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        const canalObj = this.simState?.canalCapacities?.canals?.find((c) => c.id === area.canal_id);
        if (canalObj) this._renderCanalInspector(canalObj, area);
      });
      ptMarker.addTo(this.overlayGroups.canal_overflow_zones);
    }

    if (!rc.staticDemUrl) {
      rc.staticDemUrl = this._buildRasterDataUrl((pIdx) => {
        const rgb = sampleColorRamp(DEM_COLOR_STOPS, rc.elevArr[pIdx]);
        return [rgb[0], rgb[1], rgb[2], 145];
      });
    }
    L.imageOverlay(rc.staticDemUrl, imageBounds, { interactive: false, pane: 'rasterPane' }).addTo(this.overlayGroups.dem_elevation_msl);

    if (!rc.staticDemContours) {
      const { fCols, fRows, fLats, fLngs, fDem } = rc.contourGrid;
      rc.staticDemContours = [];
      for (const level of STATIC_DEM_CONTOUR_LEVELS) {
        const segs = buildContourPolylines(fDem, fRows, fCols, fLats, fLngs, level, this.grid.boundaryRings);
        if (segs.length > 0) rc.staticDemContours.push({ level, segs });
      }
    }
    for (const { level, segs } of rc.staticDemContours) {
      const isMajor = Number.isInteger(level);
      L.polyline(segs, {
        color: isMajor ? '#334155' : '#64748b', weight: isMajor ? 1.3 : 0.7, opacity: isMajor ? 0.68 : 0.42, interactive: isMajor
      })
        .bindTooltip(`เส้นชั้นความสูง +${level.toFixed(1)} ม.รทก.`, { sticky: true })
        .addTo(this.overlayGroups.dem_elevation_msl);
    }

    drawDynamicFloodOverlayGroup(L, this.grid, rc, this.simState, imageBounds, this.overlayGroups.dynamic_rain_flood);
    drawMslFloodOverlayGroup(L, this.grid, rc, this.mslAssessment, imageBounds, this.overlayGroups.inundation_msl);

    const fsiUrl = this._buildRasterDataUrl((pIdx) => {
      const fsi = this._sampleBilinearOnPixel(pIdx, (c) => c.fsiScore || 2.5);
      const rgb = sampleColorRamp(FSI_COLOR_STOPS, fsi);
      return [rgb[0], rgb[1], rgb[2], 148];
    });
    L.imageOverlay(fsiUrl, imageBounds, { interactive: false, pane: 'rasterPane' }).addTo(this.overlayGroups.flood_risk_heatmap);

    const lulcUrl = this._buildRasterDataUrl((pIdx) => {
      const val = this._sampleBilinearOnPixel(pIdx, (c) => c.lulcNumeric || 3);
      const rgb = sampleColorRamp(LULC_COLOR_STOPS, val);
      return [rgb[0], rgb[1], rgb[2], 130];
    });
    L.imageOverlay(lulcUrl, imageBounds, { interactive: false, pane: 'rasterPane' }).addTo(this.overlayGroups.land_use);

    const twiUrl = this._buildRasterDataUrl((pIdx) => {
      const twi = this._sampleBilinearOnPixel(pIdx, (c) => c.twi || 7);
      const t = Math.min(1, Math.max(0, (twi - 4) / 10));
      return [14, 165, 233, Math.round(35 + t * 155)];
    });
    L.imageOverlay(twiUrl, imageBounds, { interactive: false, pane: 'rasterPane' }).addTo(this.overlayGroups.twi_layer);

    for (const cell of this.grid.cells) {
      if (!cell.inBoundary) continue;
      if (cell.row % 2 !== 0 || cell.col % 2 !== 0) continue;
      const [vx, vy] = cell.flowVec;
      if (vx === 0 && vy === 0) continue;
      const endLat = cell.lat - vy * 0.006;
      const endLng = cell.lng + vx * 0.006;
      L.polyline([[cell.lat, cell.lng], [endLat, endLng]], {
        color: '#0e7490', weight: 1.4, opacity: 0.72
      }).addTo(this.overlayGroups.canal_flow);
    }

    for (const pt of this.bkkParams.spatial_reference.verified_points || []) {
      const mslItem = this.mslAssessment?.verifiedAssessment?.find((a) => a.id === pt.id);
      const isFlooded = mslItem?.isFlooded;
      const isPumpOrTunnel = pt.category === 'pumping_station' || pt.category === 'tunnel_drainage';
      const targetGroup = isPumpOrTunnel ? this.overlayGroups.pumping_stations_ref : this.overlayGroups.verified_points;

      let fillColor = '#7c3aed';
      if (isPumpOrTunnel) fillColor = '#0369a1';
      else if (pt.category === 'administration') fillColor = isFlooded ? '#dc2626' : '#7c3aed';
      else if (pt.category === 'telemetry_landmark' || pt.category === 'hotspot') fillColor = isFlooded ? '#dc2626' : '#f97316';
      else if (pt.category === 'hospital_landmark' || pt.category === 'infrastructure') fillColor = '#0f766e';

      const mslTxt = mslItem ? `+${mslItem.groundMsl.toFixed(2)} ม.รทก.` : '';
      const statusTxt = mslItem ? (isFlooded ? `ท่วม ${mslItem.depthM.toFixed(2)} ม.` : 'พ้นน้ำ') : '';

      const marker = L.circleMarker([pt.lat, pt.lon], {
        radius: pt.category === 'administration' ? 8.5 : 7,
        color: '#ffffff',
        weight: 2,
        fillColor,
        fillOpacity: 0.95
      });

      const shortName = pt.name_th.split(' (')[0];
      marker.bindTooltip(`${shortName} (${mslTxt} | ${statusTxt})`, {
        permanent: pt.category === 'administration' || pt.id === 'pak_khlong_talat',
        direction: 'top',
        className: isFlooded ? 'map-label-flooded' : 'map-label-normal'
      });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        this._inspectVerifiedPoint(pt);
      });
      marker.addTo(targetGroup);
    }

    if (this.icsState?.specData && this.icsState?.opsState) {
      const { specData, opsState, escalation } = this.icsState;
      const opLayers = specData.gis_operational_layers || [];
      const cmdDef = opLayers.find((l) => l.layer_id === 'ics_command_posts');
      const shDef = opLayers.find((l) => l.layer_id === 'ics_shelter_candidates');
      const roadDef = opLayers.find((l) => l.layer_id === 'ics_road_crossings');
      const pumpDef = opLayers.find((l) => l.layer_id === 'ics_pump_sandbag_deployments');
      const vElevMap = this.demData?.verified_points_msl || {};

      for (const cp of cmdDef?.features || []) {
        const isPrimary = cp.role === 'PRIMARY_FLOOD_CONTROL_CENTER';
        const warn = isPrimary && escalation?.commandPostWarning?.needsRelocationWarning;
        const cpElev = isPrimary ? (vElevMap.bma_city_hall_2_dindaeng ?? 3.0) : (vElevMap.pak_khlong_talat ?? 2.0);
        const m = L.circleMarker([cp.lat, cp.lon], {
          pane: 'icsPane', radius: isPrimary ? 9.5 : 8, color: '#ffffff', weight: 2.5,
          fillColor: warn ? '#dc2626' : (isPrimary ? '#1e3a8a' : '#0f766e'), fillOpacity: 0.96
        });
        m.bindTooltip(`${isPrimary ? '🏛️ ศูนย์ป้องกันน้ำท่วม กทม. (ดินแดง)' : '🌊 จุดเฝ้าระวังเจ้าพระยา ปากคลองตลาด'} (+${Number(cpElev).toFixed(2)} ม.รทก.)`, {
          sticky: true, direction: 'top', className: warn ? 'map-label-flooded' : 'map-label-normal'
        });
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          this.inspectorEl.innerHTML = `
            <div class="inspector-title">${cp.name_th} <span class="badge-verified">กทม.</span></div>
            <div class="inspector-meta">
              <span>ความสูง DEM: <strong>+${Number(cpElev).toFixed(2)} ม.รทก.</strong></span>
              ${cp.phone ? `<span>โทร: <strong>${cp.phone}</strong></span>` : ''}
            </div>
            <p class="inspector-note">${escalation?.commandPostWarning?.message_th || ''}</p>
          `;
        });
        m.addTo(this.overlayGroups.ics_command_posts);
      }

      const allShelters = [
        ...(shDef?.features || []),
        ...(opsState.custom_shelters || []).filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon)))
      ];
      for (const sh of allShelters) {
        const st = opsState.shelters?.[sh.id] || sh;
        const verified = Boolean(st.verified_by_bma);
        const checksDone = Array.isArray(st.checklist_5) ? st.checklist_5.filter(Boolean).length : 0;
        const cap = Number(st.capacity_people) || 0;
        const ev = Number(st.current_evacuees) || 0;

        const m = L.circleMarker([Number(sh.lat), Number(sh.lon)], {
          pane: 'icsPane', radius: 9, color: verified ? '#ffffff' : '#b45309', weight: 2.5,
          dashArray: verified ? null : '4,3', fillColor: verified ? '#16a34a' : '#fef3c7', fillOpacity: 0.95
        });
        m.bindTooltip(`${verified ? '✔ ศูนย์พักพิง (กทม. รับรองแล้ว)' : '⏳ รอสำนักงานเขตรับรอง'}: ${sh.name_th}`, { sticky: true, direction: 'top' });
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          this.inspectorEl.innerHTML = `
            <div class="inspector-title">${sh.name_th} ${verified ? '<span class="badge-verified">รับรองแล้ว</span>' : '<span class="badge-demo">รอสำนักงานเขตรับรอง</span>'}</div>
            <div class="inspector-meta">
              <span>กลุ่มเขต: <strong>${sh.district_group || 'กทม.'}</strong></span>
              <span>เกณฑ์ 5 ข้อ: <strong>${checksDone}/5</strong></span>
              <span>ผู้พักพิง: <strong>${ev}/${cap} คน</strong></span>
            </div>
            <p class="inspector-note">สามารถตรวจรับรองและบันทึกจำนวนผู้พักพิงได้ที่แท็บ "บัญชาการ ICS"</p>
          `;
        });
        m.addTo(this.overlayGroups.ics_shelter_candidates);
      }

      for (const rd of roadDef?.features || []) {
        const code = opsState.road_statuses?.[rd.id] || rd.default_status || 'OPEN';
        const rMeta = ROAD_STATUS_META[code] || ROAD_STATUS_META.OPEN;
        const m = L.circleMarker([rd.lat, rd.lon], {
          pane: 'icsPane', radius: 8.5, color: '#0f172a', weight: 2, fillColor: rMeta.color, fillOpacity: 0.95
        });
        m.bindTooltip(`🛣️ ${rd.name_th}: <strong>${rMeta.label_th}</strong>`, { sticky: true, direction: 'top' });
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          this.inspectorEl.innerHTML = `
            <div class="inspector-title">จุดอ่อนน้ำท่วม/เส้นทาง: ${rd.name_th} <span class="matrix-pill" style="background:${rMeta.badgeBg};color:${rMeta.badgeText};border:1px solid ${rMeta.color};">${rMeta.label_th}</span></div>
            <div class="inspector-meta">
              <span>กลุ่มเขต: <strong>${rd.district_group || 'กทม.'}</strong></span>
              <span>หน่วยงาน: <strong>${rd.road_agency || 'สนน.กทม. / บก.จร. 1197'}</strong></span>
            </div>
            <p class="inspector-note">เปลี่ยนสถานะเปิด/ปิดจราจรได้ที่แท็บ "บัญชาการ ICS"</p>
          `;
        });
        m.addTo(this.overlayGroups.ics_road_crossings);
      }

      for (const pz of pumpDef?.seed_zones || []) {
        const res = opsState.resources_by_group?.[pz.zone_id] || {};
        const pStatus = res.pump_status || 'STANDBY';
        const col = pStatus === 'FAULT' ? '#dc2626' : (pStatus === 'RUNNING' ? '#0d9488' : '#0284c7');
        const coords = Number.isFinite(Number(pz.lat)) ? [Number(pz.lat), Number(pz.lon)] : (GROUP_DEPLOY_ANCHORS[pz.zone_id] || [13.7563, 100.55]);
        const m = L.circleMarker(coords, {
          pane: 'icsPane', radius: 8.5, color: '#ffffff', weight: 2, fillColor: col, fillOpacity: 0.94
        });
        m.bindTooltip(`⚙️ ${pz.name_th}: สูบ ${res.pumps_count || 0} เครื่อง (${Number(res.total_pump_cms || 0).toFixed(1)} m³/s) | ${pStatus}`, { sticky: true, direction: 'top' });
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          this.inspectorEl.innerHTML = `
            <div class="inspector-title">${pz.name_th} ${res.is_user_verified_inventory ? '<span class="badge-verified">ตรวจนับจริง</span>' : '<span class="badge-demo">ค่าตั้งต้นปรับได้</span>'}</div>
            <div class="inspector-meta">
              <span>เครื่องสูบน้ำเสริม: <strong>${res.pumps_count || 0} เครื่อง (${Number(res.total_pump_cms || 0).toFixed(1)} m³/s)</strong></span>
              <span>สถานะสูบ: <strong>${pStatus}</strong></span>
              <span>กระสอบทราย: <strong>${(res.sandbags_deployed || 0).toLocaleString()} ใบ</strong></span>
              <span>เรือ / รถยกสูง: <strong>${res.boats_count || 0} ลำ / ${res.trucks_count || 0} คัน</strong></span>
            </div>
          `;
        });
        m.addTo(this.overlayGroups.ics_pump_sandbag_deployments);
      }
    }
  }
}

export class SplitFloodMap {
  constructor({ containerEl, mode, bkkParams, boundaryGeoJson, waterwaysGeoJson, grid, sharedRasterCache, showOfficeLabels = true }) {
    this.container = containerEl;
    this.mode = mode;
    this.bkkParams = bkkParams;
    this.boundaryGeoJson = boundaryGeoJson;
    this.waterwaysGeoJson = waterwaysGeoJson;
    this.grid = grid;
    this.rasterCache = sharedRasterCache || createSharedRasterCache(grid);
    this.showOfficeLabels = showOfficeLabels !== false;

    this.map = null;
    this.basemaps = {};
    this.activeBasemapKey = 'osm';
    this.boundaryBounds = null;
    this.overlayGroup = null;
    this.highlightGroup = null;
    this.simState = null;
    this.mslAssessment = null;

    this._init();
  }

  _init() {
    if (!this.container || typeof window.L === 'undefined') return;
    const L = window.L;
    const center = this.bkkParams.spatial_reference.map_center;
    const base = initLeafletBaseAndPanes(this.container, center, this.boundaryGeoJson, { zoomControl: true });
    this.map = base.map;
    this.basemaps = base.basemaps;
    this.boundaryBounds = base.boundaryBounds;
    this.overlayGroup = L.layerGroup().addTo(this.map);
    this.highlightGroup = L.layerGroup().addTo(this.map);
  }

  setBasemap(key) {
    if (!this.map || !this.basemaps[key] || key === this.activeBasemapKey) return;
    if (this.basemaps[this.activeBasemapKey]) this.map.removeLayer(this.basemaps[this.activeBasemapKey]);
    this.basemaps[key].addTo(this.map);
    this.activeBasemapKey = key;
  }

  invalidateSize() {
    if (this.map) this.map.invalidateSize({ animate: false });
  }

  setOfficeLabelsVisible(visible) {
    this.showOfficeLabels = Boolean(visible);
    this.render();
  }

  focusCoordinates(lat, lon, zoom = 13, label = null) {
    if (!this.map) return;
    const L = window.L;
    if (this.highlightGroup) this.highlightGroup.clearLayers();
    this.map.setView([lat, lon], zoom);
    const halo = L.circleMarker([lat, lon], {
      pane: 'highlightPane', radius: 14, color: '#facc15', weight: 3.5, fillColor: '#facc15', fillOpacity: 0.28
    });
    if (label) halo.bindTooltip(label, { permanent: true, direction: 'top', className: 'map-label-normal' });
    halo.addTo(this.highlightGroup);
  }

  setData(grid, simState, mslAssessment) {
    this.grid = grid;
    this.simState = simState;
    this.mslAssessment = mslAssessment;
    this.render();
  }

  render() {
    if (!this.map || typeof window.L === 'undefined' || !this.grid || !this.overlayGroup) return;
    const L = window.L;
    const { min_lat, max_lat, min_lng, max_lng } = this.grid.bounds;
    const imageBounds = [[min_lat, min_lng], [max_lat, max_lng]];

    this.overlayGroup.clearLayers();
    drawBoundaryGeoJsonLayer(L, this.boundaryGeoJson, this.overlayGroup);

    if (this.waterwaysGeoJson?.features) {
      const canalMapByWay = this.mode === 'model_flood' ? (this.simState?.canalCapacities?.canalByOsmWayId || null) : null;
      L.geoJSON(this.waterwaysGeoJson, {
        pane: 'waterwayPane',
        filter: (feat) => ['river', 'canal'].includes(feat.properties?.category),
        style: (feat) => {
          const osmId = feat.properties?.osm_id;
          const modeled = canalMapByWay?.get(osmId);
          if (modeled) {
            return { color: modeled.loadStatus.color, weight: modeled.isOverflowing ? 4.4 : 3.2, opacity: 0.96 };
          }
          const cat = feat.properties?.category;
          if (cat === 'river') return { color: '#1d4ed8', weight: 3.2, opacity: 0.9 };
          return { color: '#0284c7', weight: 1.9, opacity: 0.82 };
        }
      }).addTo(this.overlayGroup);
    }

    if (this.mode === 'model_flood') {
      drawDynamicFloodOverlayGroup(L, this.grid, this.rasterCache, this.simState, imageBounds, this.overlayGroup);

      const zones = this.simState?.canalCapacities?.overflowZones || [];
      for (const area of zones) {
        if (!area.isOverflowing && area.loadRatio < 0.8) continue;
        L.circleMarker([area.lat, area.lon], {
          pane: 'highlightPane', radius: area.isOverflowing ? 8.5 : 6.5, color: '#ffffff', weight: 2,
          fillColor: area.loadStatus.color, fillOpacity: 0.95
        })
          .bindTooltip(`${area.area_name_th} (${area.loadStatus.short_th} ${(area.loadRatio * 100).toFixed(0)}%)`, { sticky: true, direction: 'top' })
          .addTo(this.overlayGroup);
      }
    } else if (this.mode === 'msl_flood') {
      drawMslFloodOverlayGroup(L, this.grid, this.rasterCache, this.mslAssessment, imageBounds, this.overlayGroup);

      const floodLevel = this.mslAssessment?.floodLevelMsl ?? 1.5;
      for (const pt of (this.bkkParams?.spatial_reference?.verified_points || [])) {
        const mslItem = this.mslAssessment?.verifiedAssessment?.find((a) => a.id === pt.id);
        const isFlooded = Boolean(mslItem?.isFlooded);
        const m = L.circleMarker([pt.lat, pt.lon], {
          pane: 'highlightPane', radius: 7, color: '#ffffff', weight: 2,
          fillColor: isFlooded ? '#dc2626' : '#16a34a', fillOpacity: 0.95
        });
        const label = mslItem
          ? `${pt.name_th.split(' (')[0]} (+${mslItem.groundMsl.toFixed(2)} ม. | ${isFlooded ? `ท่วม ${mslItem.depthM.toFixed(2)} ม.` : 'พ้นน้ำ'})`
          : pt.name_th;
        const showPermanent = this.showOfficeLabels && (pt.category === 'administration' || pt.id === 'pak_khlong_talat');
        m.bindTooltip(label, {
          permanent: showPermanent,
          sticky: !showPermanent,
          direction: 'top',
          className: isFlooded ? 'map-label-flooded' : 'map-label-normal'
        });
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          m.bindPopup(`<strong>${pt.name_th}</strong><br>ระดับอ้างอิง +${floodLevel.toFixed(1)} ม.รทก.: ${isFlooded ? `ท่วม ~${mslItem.depthM.toFixed(2)} ม.` : 'พ้นน้ำ'}`).openPopup();
        });
        m.addTo(this.overlayGroup);
      }
    }
  }
}

/**
 * เชื่อมปุ่มขยายแผนที่เต็มจอ (.split-map-card.map-fullscreen) พร้อมกด Esc เพื่อย่อกลับ
 */
export function bindSplitMapFullscreen({ buttonEl, cardEl, mapInstance }) {
  if (!buttonEl || !cardEl || !mapInstance) return;

  const setExpanded = (expanded) => {
    cardEl.classList.toggle('map-fullscreen', expanded);
    document.body.classList.toggle('map-fullscreen-open', expanded);
    buttonEl.classList.toggle('active-expand', expanded);
    buttonEl.setAttribute('aria-pressed', String(expanded));
    buttonEl.textContent = expanded ? '✕ ย่อกลับ' : '⛶ ขยายเต็มจอ';
    requestAnimationFrame(() => {
      mapInstance.invalidateSize();
      setTimeout(() => mapInstance.invalidateSize(), 80);
    });
  };

  buttonEl.addEventListener('click', () => {
    setExpanded(!cardEl.classList.contains('map-fullscreen'));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && cardEl.classList.contains('map-fullscreen')) {
      setExpanded(false);
    }
  });

  window.addEventListener('resize', () => {
    if (cardEl.classList.contains('map-fullscreen')) {
      mapInstance.invalidateSize();
    }
  });
}
