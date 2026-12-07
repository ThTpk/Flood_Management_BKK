/**
 * theory3dStage.js
 * เวที 3D Interactive Animation ด้วย Three.js (v0.170.0) บนหน้า theory.html
 * สำหรับ กรุงเทพมหานคร (50 เขต / 6 กลุ่มเขต | 1,566.58 ตร.กม.)
 * ประกอบด้วย 6 ฉากจำลอง 3 มิติหมุน/ซูม 360° ตรงกับทฤษฎีที่ 1–6:
 *   1. น้ำฝน (SCS-CN) -> ซึมดิน -> ไหลบ่า 2D (D8 Slope) บน DEM จริง กทม.
 *   2. กราฟหนึ่งหน่วยน้ำท่า (Unit Hydrograph Convolution & Peak Lag) กลุ่มเขต กทม.
 *   3. ชลศาสตร์คลอง (Manning's V) + น้ำทะเลหนุน (Backwater / Tide-Locked) + สูบน้ำ Polder
 *   4. เปรียบเทียบ Bathtub ม.รทก. (ระนาบน้ำทะเล 0.0-5.5 ม.) กับจุดอ้างอิงจริง 3 มิติ
 *   5. GIS-MCDA Overlay: Exploded 3D Stack 7 แผ่นปัจจัย AHP -> รวมเป็นแผนที่ FSI
 *   6. 3D Sherman IDF Surface & Worst-Signal ICS Escalation (4 สัญญาณ)
 */

import { computeScsCnRunoff } from '../models/hydrology.js?v=20261207bkk1';

const DEFAULT_FALLBACK_FACTORS = [
  { id: 'distance_from_river', name_th: 'ระยะห่างจากลำน้ำ/คลอง', weight: 0.2541, color: '#0284c7' },
  { id: 'slope', name_th: 'DEM / ความลาดชันลุ่มต่ำ', weight: 0.2209, color: '#16a34a' },
  { id: 'lulc', name_th: 'การใช้ที่ดิน (LULC / ทึบน้ำ)', weight: 0.1681, color: '#a855f7' },
  { id: 'twi', name_th: 'ดัชนี TWI', weight: 0.1383, color: '#06b6d4' },
  { id: 'drainage_density', name_th: 'ความหนาแน่นทางน้ำ', weight: 0.0856, color: '#3b82f6' },
  { id: 'rainfall', name_th: 'ปริมาณฝนรายวัน', weight: 0.0725, color: '#6366f1' },
  { id: 'soil_hsg', name_th: 'ดินเหนียว HSG D', weight: 0.0605, color: '#d97706' }
];

const LANDMARK_POINTS = [
  { id: 'don_mueang_airport', short_th: 'ดอนเมือง', elevMsl: 1.0, lat: 13.912221, lon: 100.603531 },
  { id: 'phra_khanong_pump', short_th: 'พระโขนง (สูบ 173)', elevMsl: 2.0, lat: 13.70857, lon: 100.59542 },
  { id: 'bma_city_hall_2_dindaeng', short_th: 'กทม.2 ดินแดง', elevMsl: 3.0, lat: 13.770797, lon: 100.553913 },
  { id: 'bang_na_intersection', short_th: 'แยกบางนา', elevMsl: 7.0, lat: 13.673179, lon: 100.606736 }
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function demColorRgb(elev) {
  const stops = [
    [0.0, [14, 165, 233]],
    [0.8, [34, 197, 94]],
    [1.6, [132, 204, 22]],
    [2.8, [234, 179, 8]],
    [4.2, [249, 115, 22]],
    [6.5, [220, 38, 38]]
  ];
  const e = clamp(elev, 0, 8);
  for (let i = 0; i < stops.length - 1; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (e <= v1) {
      const t = (e - v0) / (v1 - v0 || 1);
      return [
        (c0[0] + (c1[0] - c0[0]) * t) / 255,
        (c0[1] + (c1[1] - c0[1]) * t) / 255,
        (c0[2] + (c1[2] - c0[2]) * t) / 255
      ];
    }
  }
  return [220 / 255, 38 / 255, 38 / 255];
}

function fsiColorRgb(elev) {
  // พื้นที่ต่ำ (< 1.5 ม.) เสี่ยงสูง (ส้ม-แดง), ที่สูง (> 3.5 ม.) เสี่ยงต่ำ (เขียว)
  const risk = clamp(1 - (elev - 0.5) / 5.0, 0, 1);
  if (risk > 0.72) return [0.88, 0.22, 0.22];
  if (risk > 0.48) return [0.96, 0.48, 0.14];
  if (risk > 0.28) return [0.92, 0.74, 0.12];
  return [0.18, 0.76, 0.36];
}

function makeSpriteLabel(THREE, text, bgColor = 'rgba(15, 23, 42, 0.88)', textColor = '#ffffff') {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(4, 8, 352, 56, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = 'bold 23px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 180, 36, 332);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.64, 1);
  sprite.userData = { ctx, canvas, tex, mat, lastText: text, lastBg: bgColor };
  return sprite;
}

function updateSpriteLabel(sprite, text, bgColor) {
  const d = sprite?.userData;
  if (!d || (d.lastText === text && d.lastBg === bgColor)) return;
  const { ctx, canvas, tex } = d;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(4, 8, 352, 56, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 23px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 180, 36, 332);
  tex.needsUpdate = true;
  d.lastText = text;
  d.lastBg = bgColor;
}

function makeLayerHeatmapTexture(THREE, index, baseHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 42; i++) {
    const cx = ((i * 67 + index * 43) % 220) + 18;
    const cy = ((i * 97 + index * 59) % 220) + 18;
    const r = 18 + ((i + index * 3) % 26);
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    grad.addColorStop(0, baseHex);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = baseHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 250);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function prepareTerrainData(demData) {
  const cols = demData?.cols || 28;
  const rows = demData?.rows || 25;
  const bounds = demData?.bounds || { min_lng: 100.328, max_lng: 100.938, min_lat: 13.487, max_lat: 13.955 };
  const raw = Array.isArray(demData?.grid_elevations_msl) && demData.grid_elevations_msl.length === cols * rows
    ? demData.grid_elevations_msl
    : Array.from({ length: cols * rows }, (_, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      return 1.0 + Math.sin(c * 0.35) * 0.9 + (1 - r / rows) * 2.5;
    });

  // D8 steepest descent neighbor index per grid cell
  const d8Next = new Int32Array(cols * rows).fill(-1);
  const nbrs = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const e = raw[idx];
      let bestDrop = 0;
      let bestIdx = -1;
      for (const [dc, dr] of nbrs) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nIdx = nr * cols + nc;
        const drop = (e - raw[nIdx]) / Math.hypot(dc, dr);
        if (drop > bestDrop) {
          bestDrop = drop;
          bestIdx = nIdx;
        }
      }
      d8Next[idx] = bestIdx;
    }
  }

  return { cols, rows, bounds, raw, d8Next };
}

function buildTerrainGeometry(THREE, terrain, width = 12, depth = 12.6, yScale = 0.44, mode = 'dem') {
  const { cols, rows, raw } = terrain;
  const geo = new THREE.PlaneGeometry(width, depth, cols - 1, rows - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const vIdx = r * cols + c;
      const elev = Math.max(-0.4, Number(raw[vIdx]) || 0);
      const y = (elev + 0.4) * yScale;
      pos.setY(vIdx, y);
      const rgb = mode === 'fsi' ? fsiColorRgb(elev) : demColorRgb(Math.max(0, elev));
      colors[vIdx * 3] = rgb[0];
      colors[vIdx * 3 + 1] = rgb[1];
      colors[vIdx * 3 + 2] = rgb[2];
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export async function mountTheory3dStage({ containerEl, demData = null, bkkParams = null, onSceneChange = null, initialSceneId = 'rain_d8' }) {
  if (!containerEl) return null;

  const canvasWrap = containerEl.querySelector('#threejs-canvas-wrap');
  const controlsBar = containerEl.querySelector('#threejs-scene-controls');
  const captionEl = containerEl.querySelector('#threejs-scene-caption');
  const btnPlay = containerEl.querySelector('#btn-3d-play');
  const btnResetCam = containerEl.querySelector('#btn-3d-reset-cam');
  const tabBtns = Array.from(containerEl.querySelectorAll('[data-3d-scene]'));

  let THREE;
  let OrbitControls;
  let renderer;

  try {
    THREE = await import('three');
    const mod = await import('three/addons/controls/OrbitControls.js');
    OrbitControls = mod.OrbitControls;
  } catch (err) {
    if (canvasWrap) {
      canvasWrap.innerHTML = `<div class="theory-webgl-fallback">ไม่สามารถโหลดไลบรารี Three.js จาก CDN ได้ในขณะนี้ (สมการคำนวณและ Micro-Calculator ด้านล่างยังใช้งานได้ตามปกติ)</div>`;
    }
    return null;
  }

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    if (canvasWrap) {
      canvasWrap.innerHTML = `<div class="theory-webgl-fallback">เบราว์เซอร์หรืออุปกรณ์นี้ยังไม่รองรับ WebGL สำหรับแสดงผล 3 มิติ (สามารถใช้งานทฤษฎีและ Micro-Calculator ด้านล่างได้ครบถ้วน)</div>`;
    }
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(canvasWrap.clientWidth || 900, canvasWrap.clientHeight || 440);
  renderer.shadowMap.enabled = false;
  canvasWrap.innerHTML = '';
  canvasWrap.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b172a');
  scene.fog = new THREE.Fog('#0b172a', 26, 62);

  const camera = new THREE.PerspectiveCamera(44, (canvasWrap.clientWidth || 900) / (canvasWrap.clientHeight || 440), 0.1, 120);
  camera.position.set(0, 9.8, 13.8);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 5;
  controls.maxDistance = 32;

  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.05);
  dirLight.position.set(9, 16, 10);
  scene.add(dirLight);
  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.45);
  rimLight.position.set(-10, 8, -9);
  scene.add(rimLight);

  const gridHelper = new THREE.GridHelper(22, 22, 0x1e3a8a, 0x172554);
  gridHelper.position.y = -0.15;
  scene.add(gridHelper);

  const terrainData = prepareTerrainData(demData);
  const W = 12;
  const D = 12.6;
  const Y_SCALE = 0.44;
  const elevToY = (elev) => (Math.max(-0.4, elev) + 0.4) * Y_SCALE;
  const lonLatToXZ = (lon, lat) => {
    const { min_lng, max_lng, min_lat, max_lat } = terrainData.bounds;
    const x = ((lon - min_lng) / (max_lng - min_lng) - 0.5) * W;
    const z = ((max_lat - lat) / (max_lat - min_lat) - 0.5) * D;
    return [x, z];
  };

  // Shared state (6 scenes aligned 1-to-1 with Theories 1..6)
  let activeSceneId = 'rain_d8';
  let isPlaying = true;
  const clock = new THREE.Clock();
  const state = {
    s1RainMm: 160,
    s1Cn: 92,
    uhTcHr: 12.9,
    s2TideM: 2.1,
    s2PumpOn: true,
    s3MslM: 2.3,
    s4SpreadPct: 75,
    s6ReturnYr: 25,
    s6SurgeSignal: 3.0
  };

  const sceneGroups = {
    rain_d8: new THREE.Group(),
    uh_convolution: new THREE.Group(),
    canal_tide: new THREE.Group(),
    bathtub_msl: new THREE.Group(),
    ahp_stack: new THREE.Group(),
    idf_ics: new THREE.Group()
  };
  Object.values(sceneGroups).forEach((g) => scene.add(g));

  // =========================================================================
  // SCENE 1: Rain (P) -> Soil Infiltration (SCS-CN) -> 2D D8 Runoff on DEM
  // =========================================================================
  const s1 = sceneGroups.rain_d8;
  const s1TerrainGeo = buildTerrainGeometry(THREE, terrainData, W, D, Y_SCALE, 'dem');
  const s1TerrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 });
  const s1TerrainMesh = new THREE.Mesh(s1TerrainGeo, s1TerrainMat);
  s1.add(s1TerrainMesh);

  const s1Wire = new THREE.Mesh(
    s1TerrainGeo,
    new THREE.MeshBasicMaterial({ color: 0x0f172a, wireframe: true, transparent: true, opacity: 0.16 })
  );
  s1Wire.position.y = 0.015;
  s1.add(s1Wire);

  // Rising floodwater plane on low basins
  const s1WaterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshPhongMaterial({ color: 0x0284c7, transparent: true, opacity: 0.58, shininess: 90, side: THREE.DoubleSide })
  );
  s1WaterMesh.rotation.x = -Math.PI / 2;
  s1WaterMesh.position.y = elevToY(0.8);
  s1.add(s1WaterMesh);

  // Rain particles
  const RAIN_COUNT = 420;
  const rainPos = new Float32Array(RAIN_COUNT * 3);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * W;
    rainPos[i * 3 + 1] = Math.random() * 8 + 1.5;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * D;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainPoints = new THREE.Points(
    rainGeo,
    new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.14, transparent: true, opacity: 0.85 })
  );
  s1.add(rainPoints);

  // D8 Flow Tracer Particles
  const FLOW_COUNT = 180;
  const flowPos = new Float32Array(FLOW_COUNT * 3);
  const flowAgents = [];
  const cellToXZ = (idx) => {
    const r = Math.floor(idx / terrainData.cols);
    const c = idx % terrainData.cols;
    const x = (c / (terrainData.cols - 1) - 0.5) * W;
    const z = (r / (terrainData.rows - 1) - 0.5) * D;
    const y = elevToY(terrainData.raw[idx]) + 0.14;
    return [x, y, z];
  };
  for (let i = 0; i < FLOW_COUNT; i++) {
    const cellIdx = Math.floor(Math.random() * terrainData.raw.length);
    const [x, y, z] = cellToXZ(cellIdx);
    flowPos[i * 3] = x;
    flowPos[i * 3 + 1] = y;
    flowPos[i * 3 + 2] = z;
    flowAgents.push({ curIdx: cellIdx, nextIdx: terrainData.d8Next[cellIdx], t: Math.random() });
  }
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(flowPos, 3));
  const flowPoints = new THREE.Points(
    flowGeo,
    new THREE.PointsMaterial({ color: 0xfacc15, size: 0.22, transparent: true, opacity: 0.95 })
  );
  s1.add(flowPoints);

  // =========================================================================
  // SCENE 2: Canal Hydraulics (Manning's V) + Coastal Tide Backwater + Polder Pump
  // =========================================================================
  const s2 = sceneGroups.canal_tide;
  // Trapezoidal channel banks (left and right grassy embankments + submerged bed)
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.85 });
  const bedMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });

  const canalBed = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 12.6), bedMat);
  canalBed.position.set(0, 0.15, 0);
  s2.add(canalBed);

  const leftSlope = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 12.6), bankMat);
  leftSlope.position.set(-1.95, 1.1, 0);
  leftSlope.rotation.z = 0.28;
  s2.add(leftSlope);

  const rightSlope = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 12.6), bankMat);
  rightSlope.position.set(1.95, 1.1, 0);
  rightSlope.rotation.z = -0.28;
  s2.add(rightSlope);

  // Floodplains beyond embankments
  const fpMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
  const fpLeft = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.25, 12.6), fpMat);
  fpLeft.position.set(-4.2, 1.75, 0);
  s2.add(fpLeft);

  const fpRight = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.25, 12.6), fpMat);
  fpRight.position.set(4.2, 1.75, 0);
  s2.add(fpRight);

  // Overflow water films on floodplains (visible when overflowing banks)
  const ovMat = new THREE.MeshPhongMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 });
  const ovLeft = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 12.4), ovMat);
  ovLeft.position.set(-4.2, 1.94, 0);
  ovLeft.visible = false;
  s2.add(ovLeft);

  const ovRight = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 12.4), ovMat);
  ovRight.position.set(4.2, 1.94, 0);
  ovRight.visible = false;
  s2.add(ovRight);

  // Upstream Canal Water (behind floodgate: z from -6.2 to +2.4)
  const canalWaterMat = new THREE.MeshPhongMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.72, shininess: 85 });
  const canalWaterMesh = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.0, 8.6), canalWaterMat);
  canalWaterMesh.position.set(0, 0.8, -1.9);
  s2.add(canalWaterMesh);

  // Downstream Tidal Sea/Canal Water (outside floodgate: z from +2.6 to +6.2)
  const tideWaterMat = new THREE.MeshPhongMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.78, shininess: 100 });
  const tideWaterMesh = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.0, 3.6), tideWaterMat);
  tideWaterMesh.position.set(0, 0.8, 4.4);
  s2.add(tideWaterMesh);

  // Concrete Floodgate / Sluice Structure at z = +2.5
  const gatePillarL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.4, 0.55), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
  gatePillarL.position.set(-1.6, 1.7, 2.5);
  s2.add(gatePillarL);
  const gatePillarR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.4, 0.55), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
  gatePillarR.position.set(1.6, 1.7, 2.5);
  s2.add(gatePillarR);
  const gateBeam = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.4, 0.6), new THREE.MeshStandardMaterial({ color: 0x64748b }));
  gateBeam.position.set(0, 3.3, 2.5);
  s2.add(gateBeam);

  const sluiceDoor = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.1, 0.24), new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.4, roughness: 0.4 }));
  sluiceDoor.position.set(0, 1.35, 2.5);
  s2.add(sluiceDoor);

  // Polder Pump Station housing + pipe arching over floodgate + impeller
  const pumpHouse = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.4), new THREE.MeshStandardMaterial({ color: 0x0f766e }));
  pumpHouse.position.set(3.2, 2.45, 2.1);
  s2.add(pumpHouse);
  const pumpRotor = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.1, 8, 16), new THREE.MeshStandardMaterial({ color: 0x38bdf8 }));
  pumpRotor.position.set(3.2, 3.25, 2.1);
  s2.add(pumpRotor);

  // Canal flow particles + Pumped discharge particles
  const C_FLOW_COUNT = 100;
  const cFlowPos = new Float32Array(C_FLOW_COUNT * 3);
  for (let i = 0; i < C_FLOW_COUNT; i++) {
    cFlowPos[i * 3] = (Math.random() - 0.5) * 2.2;
    cFlowPos[i * 3 + 1] = 0.6 + Math.random() * 0.6;
    cFlowPos[i * 3 + 2] = -6.0 + Math.random() * 8.2;
  }
  const cFlowGeo = new THREE.BufferGeometry();
  cFlowGeo.setAttribute('position', new THREE.BufferAttribute(cFlowPos, 3));
  const cFlowPoints = new THREE.Points(
    cFlowGeo,
    new THREE.PointsMaterial({ color: 0xfde047, size: 0.2 })
  );
  s2.add(cFlowPoints);

  const PUMP_JET_COUNT = 60;
  const pumpJetPos = new Float32Array(PUMP_JET_COUNT * 3);
  const pumpJetPhases = Float32Array.from({ length: PUMP_JET_COUNT }, (_, i) => i / PUMP_JET_COUNT);
  const pumpJetGeo = new THREE.BufferGeometry();
  pumpJetGeo.setAttribute('position', new THREE.BufferAttribute(pumpJetPos, 3));
  const pumpJetPoints = new THREE.Points(
    pumpJetGeo,
    new THREE.PointsMaterial({ color: 0x38bdf8, size: 0.24, transparent: true, opacity: 0.92 })
  );
  s2.add(pumpJetPoints);

  const s2LabelGate = makeSpriteLabel(THREE, 'ประตูระบายน้ำ + สถานีสูบน้ำ Polder');
  s2LabelGate.position.set(0.8, 4.15, 2.4);
  s2.add(s2LabelGate);

  // =========================================================================
  // SCENE 3: Bathtub Flood Surface (m MSL) vs Real Verified Points
  // =========================================================================
  const s3 = sceneGroups.bathtub_msl;
  const s3TerrainGeo = buildTerrainGeometry(THREE, terrainData, W, D, Y_SCALE, 'dem');
  const s3Terrain = new THREE.Mesh(
    s3TerrainGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 })
  );
  s3.add(s3Terrain);

  const s3WaterPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.6, D + 0.6),
    new THREE.MeshPhongMaterial({ color: 0x0284c7, transparent: true, opacity: 0.56, shininess: 95, side: THREE.DoubleSide })
  );
  s3WaterPlane.rotation.x = -Math.PI / 2;
  s3WaterPlane.position.y = elevToY(state.s3MslM);
  s3.add(s3WaterPlane);

  const s3PinObjects = LANDMARK_POINTS.map((lm) => {
    const [x, z] = lonLatToXZ(lm.lon, lm.lat);
    const groundY = elevToY(lm.elevMsl);
    const stemMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 8), stemMat);
    stem.position.set(x, groundY + 0.65, z);
    s3.add(stem);

    const headMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x052e16 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), headMat);
    head.position.set(x, groundY + 1.32, z);
    s3.add(head);

    const sprite = makeSpriteLabel(THREE, `${lm.short_th} (+${lm.elevMsl.toFixed(2)} ม.)`);
    sprite.position.set(x, groundY + 2.0, z);
    s3.add(sprite);

    return { lm, headMat, sprite, groundY };
  });

  // =========================================================================
  // SCENE 4: GIS-MCDA / AHP 7 Exploded Layers Stack -> FSI Risk Terrain
  // =========================================================================
  const s4 = sceneGroups.ahp_stack;
  const s4FsiGeo = buildTerrainGeometry(THREE, terrainData, W, D, Y_SCALE * 0.7, 'fsi');
  const s4FsiMesh = new THREE.Mesh(
    s4FsiGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 })
  );
  s4.add(s4FsiMesh);

  const s4BaseLabel = makeSpriteLabel(THREE, 'ผลรวม: ดัชนีเสี่ยงน้ำท่วม FSI 5 ระดับ', 'rgba(153, 27, 27, 0.92)');
  s4BaseLabel.position.set(0, 1.0, D * 0.56);
  s4.add(s4BaseLabel);

  const ahpFactors = (bkkParams?.ahp_model?.factors || DEFAULT_FALLBACK_FACTORS).slice(0, 7);
  const stackPalette = ['#0284c7', '#16a34a', '#a855f7', '#06b6d4', '#3b82f6', '#6366f1', '#d97706'];
  const s4Layers = ahpFactors.map((f, idx) => {
    const hex = stackPalette[idx % stackPalette.length];
    const tex = makeLayerHeatmapTexture(THREE, idx, hex);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.88, D * 0.88), mat);
    plane.rotation.x = -Math.PI / 2;
    s4.add(plane);

    const pct = (Number(f.weight) * 100).toFixed(1);
    const shortTitle = `${idx + 1}. ${f.name_th.split(' (')[0]} (${pct}%)`;
    const labelSprite = makeSpriteLabel(THREE, shortTitle, 'rgba(15, 23, 42, 0.88)');
    labelSprite.scale.set(3.5, 0.62, 1);
    s4.add(labelSprite);

    return { plane, labelSprite, idx, factor: f };
  });

  // =========================================================================
  // SCENE 2 (THEORY 2): 3D Unit Hydrograph Convolution & Peak Lag (6 กลุ่มเขต กทม.)
  // =========================================================================
  const sUh = sceneGroups.uh_convolution;
  const uhBase = new THREE.Mesh(
    new THREE.BoxGeometry(13.2, 0.16, 10.6),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
  );
  uhBase.position.set(0, -0.08, 0);
  sUh.add(uhBase);

  const UH_ZONES = [
    { name: 'กรุงเทพกลาง (79.5 ตร.กม.)', area: 79.5, lagMult: 1.0, z: -3.2, color: 0x0ea5e9 },
    { name: 'กรุงเทพเหนือ (208.6 ตร.กม.)', area: 208.6, lagMult: 1.05, z: 0.0, color: 0x10b981 },
    { name: 'กรุงเทพตะวันออก (692.5 ตร.กม.)', area: 692.5, lagMult: 1.25, z: 3.2, color: 0xf59e0b }
  ];
  const UH_STEPS = 28;
  const uhRainPulses = [0.42, 1.0, 0.58]; // 3 incremental excess rain bursts Δq
  const uhRainMeshes = [];
  uhRainPulses.forEach((p, idx) => {
    const h = p * 2.1;
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, h, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0369a1, emissiveIntensity: 0.35 })
    );
    bar.position.set(-5.6 + idx * 0.72, h * 0.5, -4.4);
    sUh.add(bar);
    uhRainMeshes.push({ bar, baseH: h, idx });
  });
  const uhRainLbl = makeSpriteLabel(THREE, 'ฝนส่วนเกิน Δq 3 ช่วง', 'rgba(3, 105, 161, 0.9)');
  uhRainLbl.scale.set(2.9, 0.55, 1);
  uhRainLbl.position.set(-4.8, 2.75, -4.4);
  sUh.add(uhRainLbl);

  const uhZoneObjects = UH_ZONES.map((zInfo) => {
    const bars = [];
    for (let i = 0; i < UH_STEPS; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: zInfo.color,
        transparent: true,
        opacity: 0.82,
        roughness: 0.4
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1, 1.25), mat);
      const x = -5.2 + (i / (UH_STEPS - 1)) * 10.6;
      mesh.position.set(x, 0.5, zInfo.z);
      sUh.add(mesh);
      bars.push(mesh);
    }
    const lbl = makeSpriteLabel(THREE, zInfo.name, 'rgba(15, 23, 42, 0.88)');
    lbl.scale.set(3.4, 0.58, 1);
    lbl.position.set(-3.9, 2.65, zInfo.z);
    sUh.add(lbl);
    return { zInfo, bars };
  });

  // Combined Convolved Runoff Q_in(t) bars along front strip + glowing lag marker
  const uhSumBars = [];
  for (let i = 0; i < UH_STEPS; i++) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 1, 0.85),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0x9f1239, emissiveIntensity: 0.4 })
    );
    const x = -5.2 + (i / (UH_STEPS - 1)) * 10.6;
    mesh.position.set(x, 0.5, 4.7);
    sUh.add(mesh);
    uhSumBars.push(mesh);
  }
  const uhPeakOrb = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.8 })
  );
  sUh.add(uhPeakOrb);
  const uhPeakLbl = makeSpriteLabel(THREE, 'ยอดคลื่นรวม Q_in(t) — Peak Lag', 'rgba(185, 28, 28, 0.92)');
  uhPeakLbl.scale.set(3.8, 0.6, 1);
  sUh.add(uhPeakLbl);

  function evalTriangularUh(tHr, tp, tb, up) {
    if (tHr <= 0 || tHr >= tb) return 0;
    if (tHr <= tp) return up * (tHr / tp);
    return up * ((tb - tHr) / (tb - tp));
  }

  function updateSceneUhGeometry() {
    const tcM1 = state.uhTcHr;
    const maxTb = 2.67 * (0.125 + 0.6 * tcM1 * 1.25);
    const tMaxHr = Math.max(18.0, Math.ceil(maxTb + 2.5));
    const totalSeries = new Float32Array(UH_STEPS);
    const zoneSeries = uhZoneObjects.map(() => new Float32Array(UH_STEPS));

    let maxZoneQ = 0.01;
    uhZoneObjects.forEach((zo, zIdx) => {
      const tc = tcM1 * zo.zInfo.lagMult;
      const tp = 0.125 + 0.6 * tc;
      const tb = 2.67 * tp;
      const up = (0.208 * zo.zInfo.area) / tp;
      for (let i = 0; i < UH_STEPS; i++) {
        const tHr = (i / (UH_STEPS - 1)) * tMaxHr;
        // Convolve the 3 excess rain bursts spaced 0.75h apart starting at t = 0.5h
        let q = 0;
        uhRainPulses.forEach((pulse, pIdx) => {
          q += pulse * evalTriangularUh(tHr - (0.5 + pIdx * 0.75), tp, tb, up);
        });
        zoneSeries[zIdx][i] = q;
        totalSeries[i] += q;
        if (q > maxZoneQ) maxZoneQ = q;
      }
    });

    const ZONE_MAX_H = 3.2;
    uhZoneObjects.forEach((zo, zIdx) => {
      for (let i = 0; i < UH_STEPS; i++) {
        const q = zoneSeries[zIdx][i];
        const h = Math.max(0.05, (q / maxZoneQ) * ZONE_MAX_H);
        zo.bars[i].scale.y = h;
        zo.bars[i].position.y = h * 0.5;
      }
    });

    let maxSum = 0.01;
    let maxIdx = 0;
    for (let i = 0; i < UH_STEPS; i++) {
      if (totalSeries[i] > maxSum) {
        maxSum = totalSeries[i];
        maxIdx = i;
      }
    }

    const SUM_MAX_H = 4.0;
    for (let i = 0; i < UH_STEPS; i++) {
      const h = Math.max(0.07, (totalSeries[i] / maxSum) * SUM_MAX_H);
      uhSumBars[i].scale.y = h;
      uhSumBars[i].position.y = h * 0.5;
    }

    const peakH = uhSumBars[maxIdx].scale.y;
    const peakX = uhSumBars[maxIdx].position.x;
    const peakTimeHr = (maxIdx / (UH_STEPS - 1)) * tMaxHr;
    uhPeakOrb.position.set(peakX, peakH + 0.35, 4.7);
    const tpM1 = 0.125 + 0.6 * tcM1;
    const tbM1 = 2.67 * tpM1;
    const upM1 = (0.208 * 79.5) / tpM1;
    updateSpriteLabel(
      uhPeakLbl,
      `ยอดคลื่นรวม Peak Lag (~${peakTimeHr.toFixed(1)} ชม.)`,
      'rgba(185, 28, 28, 0.92)'
    );
    uhPeakLbl.position.set(clamp(peakX, -2.5, 3.2), peakH + 1.05, 4.7);

    const lblTc = controlsBar?.querySelector('#lbl-3d-tc');
    const lblStat = controlsBar?.querySelector('#lbl-3d-uh-stat');
    if (lblTc) lblTc.textContent = `${tcM1.toFixed(1)} ชม.`;
    if (lblStat) {
      lblStat.innerHTML = `กรุงเทพกลาง: T<sub>p</sub> = <strong>${tpM1.toFixed(2)} ชม.</strong> | T<sub>b</sub> = <strong>${tbM1.toFixed(2)} ชม.</strong> | u<sub>p</sub> = <strong>${upM1.toFixed(2)}</strong> | ยอดรวม Q<sub>in,peak</sub> = <strong>${maxSum.toFixed(1)} m³/s/มม.</strong>`;
    }
  }

  // =========================================================================
  // SCENE 6 (THEORY 6): 3D Sherman IDF Surface & Worst-Signal ICS Escalation
  // =========================================================================
  const s6 = sceneGroups.idf_ics;
  const s6Floor = new THREE.Mesh(
    new THREE.BoxGeometry(13.8, 0.16, 10.2),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 })
  );
  s6Floor.position.set(0, -0.08, 0);
  s6.add(s6Floor);

  const IDF_DURATIONS = [15, 30, 60, 120, 180, 360];
  const IDF_RETURNS = [2, 10, 25, 100];
  const shermanI = (T, tMin) => (2050 * Math.pow(T, 0.18)) / Math.pow(tMin + 18, 0.82);

  const idfBarGrid = [];
  const rowColors = [0x38bdf8, 0x22c55e, 0xf59e0b, 0xef4444];
  IDF_RETURNS.forEach((T, rIdx) => {
    const zPos = -3.0 + rIdx * 2.0;
    IDF_DURATIONS.forEach((tMin, cIdx) => {
      const xPos = -5.6 + cIdx * 1.15;
      const intensity = shermanI(T, tMin);
      const barH = clamp((intensity / 266) * 4.6, 0.15, 4.8);
      const mat = new THREE.MeshStandardMaterial({
        color: rowColors[rIdx],
        emissive: 0x000000,
        roughness: 0.35
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.66, barH, 0.95), mat);
      mesh.position.set(xPos, barH * 0.5, zPos);
      s6.add(mesh);
      idfBarGrid.push({ T, tMin, rIdx, cIdx, intensity, barH, mesh, mat });
    });
  });

  // Glowing beacon highlighting selected Return Period T at t = 15 min
  const idfBeacon = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.08, 12, 24),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.9 })
  );
  idfBeacon.rotation.x = Math.PI / 2;
  s6.add(idfBeacon);

  const idfTitleLbl = makeSpriteLabel(THREE, 'Sherman IDF (แกน X=เวลา, Z=รอบปี T, Y=I มม./ชม.)', 'rgba(15, 23, 42, 0.88)');
  idfTitleLbl.scale.set(4.5, 0.56, 1);
  idfTitleLbl.position.set(-2.7, 5.2, -3.5);
  s6.add(idfTitleLbl);

  // Right Side: 4 Worst-Signal ICS Pillars + Horizontal Threshold Planes (0..3)
  const ICS_THRESHOLDS = [
    { lvl: 0, y: 0.75, color: 0x22c55e, label: 'ICS 0 ปกติ' },
    { lvl: 1, y: 1.75, color: 0xeab308, label: 'ICS 1 เฝ้าระวัง' },
    { lvl: 2, y: 2.75, color: 0xf97316, label: 'ICS 2 แจ้งเตือน' },
    { lvl: 3, y: 3.75, color: 0xef4444, label: 'ICS 3 วิกฤต/อพยพ' }
  ];
  ICS_THRESHOLDS.forEach((th) => {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.0, 5.8),
      new THREE.MeshBasicMaterial({ color: th.color, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(4.1, th.y, 0.1);
    s6.add(plane);
  });

  const ICS_PILLARS_DEF = [
    { key: 'rain', name: 'S_rain (ฝน)', x: 2.3, z: -1.4 },
    { key: 'canal', name: 'S_canal (คลอง)', x: 5.2, z: -1.4 },
    { key: 'tide', name: 'S_tide (น้ำหนุน)', x: 2.3, z: 1.5 },
    { key: 'msl', name: 'S_MSL (ม.รทก.)', x: 5.2, z: 1.5 }
  ];
  const icsPillarObjs = ICS_PILLARS_DEF.map((p) => {
    const mat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.35 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1, 0.95), mat);
    mesh.position.set(p.x, 0.5, p.z);
    s6.add(mesh);

    const lbl = makeSpriteLabel(THREE, p.name, 'rgba(15, 23, 42, 0.86)');
    lbl.scale.set(2.3, 0.48, 1);
    lbl.position.set(p.x, 4.45, p.z);
    s6.add(lbl);
    return { p, mesh, mat, lbl };
  });

  const icsTopBadge = makeSpriteLabel(THREE, 'Worst-Signal ICS = ระดับ 3', 'rgba(185, 28, 28, 0.94)');
  icsTopBadge.scale.set(4.2, 0.62, 1);
  icsTopBadge.position.set(3.8, 5.25, 0.1);
  s6.add(icsTopBadge);

  function updateScene6IdfAndIcs() {
    const T = state.s6ReturnYr;
    const surgeVal = state.s6SurgeSignal;
    const i15 = shermanI(T, 15);
    const aepPct = 100 / T;

    // Nearest discrete IDF row for beacon highlight
    let bestRow = IDF_RETURNS[0];
    let bestDist = Infinity;
    for (const r of IDF_RETURNS) {
      const d = Math.abs(Math.log(T) - Math.log(r));
      if (d < bestDist) {
        bestDist = d;
        bestRow = r;
      }
    }
    idfBarGrid.forEach((b) => {
      const isActiveRow = b.T === bestRow;
      b.mat.emissive.set(isActiveRow ? 0x334155 : 0x000000);
      b.mat.opacity = isActiveRow ? 1.0 : 0.72;
      if (b.T === bestRow && b.tMin === 15) {
        idfBeacon.position.set(b.mesh.position.x, b.barH + 0.18, b.mesh.position.z);
      }
    });

    const sRain = T >= 50 ? 3 : (T >= 10 ? 2 : 1);
    const sCanal = clamp(Math.round(surgeVal * 0.75), 0, 3);
    const sTide = clamp(Math.round(surgeVal * 0.55), 0, 3);
    const sMsl = clamp(Math.round(surgeVal), 0, 3);
    const sigMap = { rain: sRain, canal: sCanal, tide: sTide, msl: sMsl };
    const maxLvl = Math.max(sRain, sCanal, sTide, sMsl);

    const lvlColors = [0x22c55e, 0xeab308, 0xf97316, 0xef4444];
    const lvlBg = ['rgba(22, 101, 52, 0.92)', 'rgba(161, 98, 7, 0.92)', 'rgba(194, 65, 12, 0.92)', 'rgba(185, 28, 28, 0.95)'];
    const lvlNames = ['ปกติ (0)', 'เฝ้าระวัง (1)', 'แจ้งเตือน (2)', 'วิกฤต/อพยพ (3)'];

    icsPillarObjs.forEach((obj) => {
      const val = sigMap[obj.p.key];
      const h = 0.75 + val * 1.0;
      obj.mesh.scale.y = h;
      obj.mesh.position.y = h * 0.5;
      obj.mat.color.set(lvlColors[val]);
      obj.mat.emissive.set(val === maxLvl && maxLvl >= 2 ? lvlColors[val] : 0x000000);
      obj.mat.emissiveIntensity = val === maxLvl && maxLvl >= 2 ? 0.35 : 0;
      updateSpriteLabel(obj.lbl, `${obj.p.name}: ${val}`, lvlBg[val]);
    });

    updateSpriteLabel(icsTopBadge, `Worst-Signal MAX → ICS ${lvlNames[maxLvl]}`, lvlBg[maxLvl]);

    const lblT = controlsBar?.querySelector('#lbl-3d-t');
    const lblSurge = controlsBar?.querySelector('#lbl-3d-surge');
    const lblStat = controlsBar?.querySelector('#lbl-3d-s6-stat');
    if (lblT) lblT.textContent = `${T} ปี`;
    if (lblSurge) lblSurge.textContent = `ระดับ ${surgeVal.toFixed(0)}`;
    if (lblStat) {
      lblStat.innerHTML = `I(15น.) = <strong>${i15.toFixed(1)} มม./ชม.</strong> | AEP = <strong>${aepPct.toFixed(1)}%/ปี</strong> | ICS = <strong style="color:${maxLvl >= 3 ? '#dc2626' : '#0369a1'}">${lvlNames[maxLvl]}</strong>`;
    }
  }

  // =========================================================================
  // UI Synchronization, Controls & Scene Switching
  // =========================================================================
  function resetCameraForScene(id) {
    if (id === 'uh_convolution') {
      camera.position.set(1.2, 8.6, 12.8);
      controls.target.set(0, 1.3, 0.6);
    } else if (id === 'canal_tide') {
      camera.position.set(7.8, 5.4, 8.6);
      controls.target.set(0, 1.4, 0.8);
    } else if (id === 'ahp_stack') {
      camera.position.set(9.6, 8.5, 11.4);
      controls.target.set(0, 3.0, 0);
    } else if (id === 'idf_ics') {
      camera.position.set(2.4, 7.8, 12.4);
      controls.target.set(0.4, 2.0, 0.2);
    } else {
      camera.position.set(0.4, 9.6, 13.4);
      controls.target.set(0, 1.1, 0);
    }
    controls.update();
  }

  function renderSceneControlsAndCaption() {
    if (!controlsBar || !captionEl) return;

    if (activeSceneId === 'rain_d8') {
      const scs = computeScsCnRunoff(state.s1RainMm, state.s1Cn, 0, 'AMC_II');
      const basinElevTarget = clamp(0.1 + (scs.runoffMm / 180) * 2.1, 0.1, 2.3);
      s1WaterMesh.position.y = elevToY(basinElevTarget);

      controlsBar.innerHTML = `
        <label class="three-ctrl-item">ปริมาณฝน P: <strong id="lbl-3d-rain">${state.s1RainMm.toFixed(0)} มม.</strong>
          <input id="in-3d-rain" type="range" min="20" max="260" step="5" value="${state.s1RainMm}" />
        </label>
        <label class="three-ctrl-item">ค่า CN (ทึบน้ำ/HSG D): <strong id="lbl-3d-cn">${state.s1Cn}</strong>
          <input id="in-3d-cn" type="range" min="65" max="95" step="1" value="${state.s1Cn}" />
        </label>
        <span class="three-live-stat">I<sub>a</sub> = ${scs.Ia_mm.toFixed(1)} มม. → น้ำท่า Q = <strong>${scs.runoffMm.toFixed(1)} มม.</strong></span>
      `;
      controlsBar.querySelector('#in-3d-rain')?.addEventListener('input', (e) => {
        state.s1RainMm = Number(e.target.value);
        updateScene1Physics();
      });
      controlsBar.querySelector('#in-3d-cn')?.addEventListener('input', (e) => {
        state.s1Cn = Number(e.target.value);
        updateScene1Physics();
      });
      captionEl.innerHTML = `<strong>ฉาก 1 (ทฤษฎีที่ 1 — SCS-CN + D8 Overland):</strong> เม็ดฝนสีฟ้าตกบนพื้นดินจริง <code>Copernicus DEM 28×25</code> ทั่ว กทม. เกิดน้ำท่า <code>Q = (P − I<sub>a</sub>)² / (P − I<sub>a</sub> + S)</code> แล้วอนุภาคสีเหลืองไหลตามความชันชันสุด 8 ทิศ (<code>D8</code>) ลงแอ่งลุ่มต่ำจนระดับน้ำขังยกตัวขึ้น`;
    } else if (activeSceneId === 'uh_convolution') {
      controlsBar.innerHTML = `
        <label class="three-ctrl-item">เวลาเดินทางน้ำ T<sub>c</sub> (กรุงเทพกลาง): <strong id="lbl-3d-tc">${state.uhTcHr.toFixed(1)} ชม.</strong>
          <input id="in-3d-tc" type="range" min="4.0" max="16.0" step="0.3" value="${state.uhTcHr}" />
        </label>
        <span id="lbl-3d-uh-stat" class="three-live-stat">กำลังคำนวณ Unit Hydrograph...</span>
      `;
      controlsBar.querySelector('#in-3d-tc')?.addEventListener('input', (e) => {
        state.uhTcHr = Number(e.target.value);
        updateSceneUhGeometry();
      });
      updateSceneUhGeometry();
      captionEl.innerHTML = `<strong>ฉาก 2 (ทฤษฎีที่ 2 — Unit Hydrograph Convolution 3D):</strong> แท่งฝนส่วนเกิน <code>Δq</code> 3 ช่วงซ้อนทับกับกราฟหนึ่งหน่วยของกลุ่มกรุงเทพกลาง–เหนือ–ตะวันออก กลายเป็นคลื่นน้ำหลากรวมด้านหน้า <code>Q<sub>in</sub>(t)</code> แสดงให้เห็นว่ายอดน้ำสูงสุดเกิดช้ากว่ายอดฝน (<strong>Peak Lag</strong>)`;
    } else if (activeSceneId === 'canal_tide') {
      controlsBar.innerHTML = `
        <label class="three-ctrl-item">ระดับน้ำเจ้าพระยา/ทะเลหนุน: <strong id="lbl-3d-tide">+${state.s2TideM.toFixed(1)} ม.</strong>
          <input id="in-3d-tide" type="range" min="0.5" max="3.5" step="0.1" value="${state.s2TideM}" />
        </label>
        <label class="three-ctrl-item" style="cursor:pointer;">
          <input id="in-3d-pump" type="checkbox" ${state.s2PumpOn ? 'checked' : ''} />
          <span>เปิดสถานีสูบน้ำพระโขนง (173 m³/s) &amp; 6 อุโมงค์ยักษ์ กทม.</span>
        </label>
        <span id="lbl-3d-s2-status" class="three-live-stat">กำลังคำนวณ...</span>
      `;
      controlsBar.querySelector('#in-3d-tide')?.addEventListener('input', (e) => {
        state.s2TideM = Number(e.target.value);
        updateScene2Physics();
      });
      controlsBar.querySelector('#in-3d-pump')?.addEventListener('change', (e) => {
        state.s2PumpOn = e.target.checked;
        updateScene2Physics();
      });
      updateScene2Physics();
      captionEl.innerHTML = `<strong>ฉาก 3 (ทฤษฎีที่ 3 — Manning's V + Backwater / อุโมงค์ระบายน้ำ):</strong> เมื่อระดับน้ำแม่น้ำเจ้าพระยาสูงขึ้น ต้องปิด ปตร. ริมเจ้าพระยาและลดความลาดชันประสิทธิผล <code>S<sub>eff</sub> = S<sub>0</sub>·(1 − 0.28·ΔH)</code> ต้องเดินเครื่องสถานีสูบน้ำและอุโมงค์ยักษ์ กทม. ช่วยสูบข้ามแนวคันกั้นน้ำ`;
    } else if (activeSceneId === 'bathtub_msl') {
      controlsBar.innerHTML = `
        <label class="three-ctrl-item">ระดับน้ำอ้างอิง ม.รทก.: <strong id="lbl-3d-msl">+${state.s3MslM.toFixed(1)} ม.รทก.</strong>
          <input id="in-3d-msl" type="range" min="0" max="5.5" step="0.1" value="${state.s3MslM}" />
        </label>
        <span id="lbl-3d-msl-points" class="three-live-stat">กำลังตรวจจุดสำคัญ...</span>
      `;
      controlsBar.querySelector('#in-3d-msl')?.addEventListener('input', (e) => {
        state.s3MslM = Number(e.target.value);
        updateScene3Physics();
      });
      updateScene3Physics();
      captionEl.innerHTML = `<strong>ฉาก 4 (ทฤษฎีที่ 4 — Bathtub Flood Surface):</strong> ระนาบน้ำทะเลเทียบตรงกับความสูงภูมิประเทศ กทม. <code>Depth = max(0, H<sub>flood</sub> − Z<sub>ground</sub>)</code> — หมุดสีเขียว = พ้นน้ำ, หมุดสีแดง = ต่ำกว่าระดับน้ำ (ดอนเมือง +1.0 ม., พระโขนง +2.0 ม., ดินแดง +3.0 ม., แยกบางนา +7.0 ม.)`;
    } else if (activeSceneId === 'ahp_stack') {
      controlsBar.innerHTML = `
        <label class="three-ctrl-item">ระยะแยก/รวมชั้นซ้อนทับ 3D: <strong id="lbl-3d-spread">${state.s4SpreadPct}%</strong>
          <input id="in-3d-spread" type="range" min="0" max="100" step="2" value="${state.s4SpreadPct}" />
        </label>
        <span class="three-live-stat">7 ปัจจัยหลัก | ความสอดคล้อง CR = 0.0101 (&lt; 0.10)</span>
      `;
      controlsBar.querySelector('#in-3d-spread')?.addEventListener('input', (e) => {
        state.s4SpreadPct = Number(e.target.value);
        updateScene4Positions(0);
      });
      updateScene4Positions(0);
      captionEl.innerHTML = `<strong>ฉาก 5 (ทฤษฎีที่ 5 — GIS-MCDA / AHP Overlay Stack):</strong> จำลองการซ้อนทับชั้นข้อมูลเชิงพื้นที่ทั้ง 7 ปัจจัยตามน้ำหนัก <code>FSI = Σ(w<sub>i</sub>·R<sub>i</sub>)</code> ลงบนฐานภูมิประเทศจริง เพื่อจำแนกดัชนีความเสี่ยงน้ำท่วม 5 ระดับใน 50 เขต กทม.`;
    } else if (activeSceneId === 'idf_ics') {
      controlsBar.innerHTML = `
        <label class="three-ctrl-item">รอบปีเกิดซ้ำ T (IDF): <strong id="lbl-3d-t">${state.s6ReturnYr} ปี</strong>
          <input id="in-3d-t" type="range" min="2" max="100" step="1" value="${state.s6ReturnYr}" />
        </label>
        <label class="three-ctrl-item">สัญญาณน้ำหนุน/คลองสูงสุด: <strong id="lbl-3d-surge">ระดับ ${state.s6SurgeSignal.toFixed(0)}</strong>
          <input id="in-3d-surge" type="range" min="0" max="3" step="1" value="${state.s6SurgeSignal}" />
        </label>
        <span id="lbl-3d-s6-stat" class="three-live-stat">กำลังคำนวณ IDF &amp; ICS...</span>
      `;
      controlsBar.querySelector('#in-3d-t')?.addEventListener('input', (e) => {
        state.s6ReturnYr = Number(e.target.value);
        updateScene6IdfAndIcs();
      });
      controlsBar.querySelector('#in-3d-surge')?.addEventListener('input', (e) => {
        state.s6SurgeSignal = Number(e.target.value);
        updateScene6IdfAndIcs();
      });
      updateScene6IdfAndIcs();
      captionEl.innerHTML = `<strong>ฉาก 6 (ทฤษฎีที่ 6 — 3D Sherman IDF Surface &amp; Worst-Signal ICS):</strong> ฝั่งซ้ายแสดงเมทริกซ์ความเข้มฝน <i>I</i>(<i>T</i>, <i>t</i>) และความน่าจะเป็น <code>AEP = 1/T</code> ส่วนฝั่งขวาแสดงเสา 4 สัญญาณ (<code>S<sub>rain</sub>, S<sub>canal</sub>, S<sub>tide</sub>, S<sub>MSL</sub></code>) ที่ทะลุระนาบเกณฑ์ <code>ICS 0–3</code> — แม้ฝนอยู่ระดับ 2 แต่หากน้ำหนุนทะลุระดับ 3 ระบบยกระดับเป็นวิกฤตทันที`;
    }
  }

  function updateScene1Physics() {
    const scs = computeScsCnRunoff(state.s1RainMm, state.s1Cn, 0, 'AMC_II');
    const basinElevTarget = clamp(0.1 + (scs.runoffMm / 180) * 2.1, 0.1, 2.3);
    s1WaterMesh.position.y = elevToY(basinElevTarget);
    const lblR = controlsBar?.querySelector('#lbl-3d-rain');
    const lblCn = controlsBar?.querySelector('#lbl-3d-cn');
    const stat = controlsBar?.querySelector('.three-live-stat');
    if (lblR) lblR.textContent = `${state.s1RainMm.toFixed(0)} มม.`;
    if (lblCn) lblCn.textContent = String(state.s1Cn);
    if (stat) stat.innerHTML = `I<sub>a</sub> = ${scs.Ia_mm.toFixed(1)} มม. → น้ำท่า Q = <strong>${scs.runoffMm.toFixed(1)} มม.</strong>`;
  }

  function updateScene2Physics() {
    const tide = state.s2TideM;
    const pumpOn = state.s2PumpOn;
    const gateClosed = tide >= 1.5;
    sluiceDoor.position.y = gateClosed ? 1.15 : 2.35;

    const dH = Math.max(0, tide - 1.0);
    const slopeFactor = clamp(1 - 0.28 * dH, 0.45, 1.15);
    const upstreamHeightM = clamp(0.7 + dH * 0.65 - (pumpOn ? 0.42 : 0), 0.45, 2.25);
    const isOverflow = upstreamHeightM > 1.78;

    tideWaterMesh.scale.y = clamp(tide * 0.68, 0.35, 2.3);
    tideWaterMesh.position.y = (tideWaterMesh.scale.y * 0.5);

    canalWaterMesh.scale.y = upstreamHeightM;
    canalWaterMesh.position.y = upstreamHeightM * 0.5;
    canalWaterMat.color.set(isOverflow ? 0xf97316 : 0x0ea5e9);

    ovLeft.visible = isOverflow;
    ovRight.visible = isOverflow;
    ovLeft.position.y = 1.9 + (isOverflow ? 0.05 : 0);
    ovRight.position.y = 1.9 + (isOverflow ? 0.05 : 0);
    pumpJetPoints.visible = pumpOn;

    const lblTide = controlsBar?.querySelector('#lbl-3d-tide');
    const lblStatus = controlsBar?.querySelector('#lbl-3d-s2-status');
    if (lblTide) lblTide.textContent = `+${tide.toFixed(1)} ม.`;
    if (lblStatus) {
      lblStatus.innerHTML = `S<sub>eff</sub>/S<sub>0</sub> = ${(slopeFactor * 100).toFixed(0)}% | ${gateClosed ? 'ปิด ปตร.' : 'เปิด ปตร.'} | <strong style="color:${isOverflow ? '#dc2626' : '#16a34a'}">${isOverflow ? '⚠️ น้ำอั้นล้นตลิ่ง!' : 'ระบายพ้นตลิ่ง'}</strong>`;
    }
    return slopeFactor;
  }

  function updateScene3Physics() {
    const hMsl = state.s3MslM;
    s3WaterPlane.position.y = elevToY(hMsl);
    let floodedCount = 0;
    for (const p of s3PinObjects) {
      const flooded = hMsl > p.lm.elevMsl;
      if (flooded) floodedCount += 1;
      p.headMat.color.set(flooded ? 0xdc2626 : 0x16a34a);
      p.headMat.emissive.set(flooded ? 0x7f1d1d : 0x052e16);
      updateSpriteLabel(
        p.sprite,
        `${p.lm.short_th} (+${p.lm.elevMsl.toFixed(2)} ม. ${flooded ? 'จม' : 'พ้น'})`,
        flooded ? 'rgba(185, 28, 28, 0.9)' : 'rgba(22, 101, 52, 0.9)'
      );
    }
    const lblMsl = controlsBar?.querySelector('#lbl-3d-msl');
    const lblPts = controlsBar?.querySelector('#lbl-3d-msl-points');
    if (lblMsl) lblMsl.textContent = `+${hMsl.toFixed(1)} ม.รทก.`;
    if (lblPts) lblPts.innerHTML = `จุดอ้างอิงท่วม: <strong style="color:${floodedCount > 0 ? '#dc2626' : '#16a34a'}">${floodedCount} / ${s3PinObjects.length} จุด</strong>`;
  }

  function updateScene4Positions(breatheOffset = 0) {
    const ratio = state.s4SpreadPct / 100;
    const baseGap = 0.08 + ratio * 0.95 + breatheOffset;
    for (const lyr of s4Layers) {
      const y = 0.85 + (6 - lyr.idx) * baseGap;
      lyr.plane.position.y = y;
      lyr.labelSprite.position.set(W * 0.48 + 1.4, y, (lyr.idx - 3) * 0.35);
      lyr.labelSprite.visible = ratio > 0.12;
    }
    const lblSpread = controlsBar?.querySelector('#lbl-3d-spread');
    if (lblSpread) lblSpread.textContent = `${state.s4SpreadPct}%`;
  }

  function switchScene(sceneId) {
    if (!sceneGroups[sceneId]) return;
    activeSceneId = sceneId;
    Object.entries(sceneGroups).forEach(([id, grp]) => {
      grp.visible = id === sceneId;
    });
    tabBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-3d-scene') === sceneId));
    resetCameraForScene(sceneId);
    renderSceneControlsAndCaption();
    if (typeof onSceneChange === 'function') onSceneChange(sceneId);
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchScene(btn.getAttribute('data-3d-scene')));
  });

  btnPlay?.addEventListener('click', () => {
    isPlaying = !isPlaying;
    btnPlay.textContent = isPlaying ? '⏸ หยุด' : '▶ เล่น';
  });

  btnResetCam?.addEventListener('click', () => resetCameraForScene(activeSceneId));

  // Responsive resizing
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      const w = canvasWrap.clientWidth || 800;
      const h = canvasWrap.clientHeight || 440;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(canvasWrap);
  }

  // Main Animation Loop
  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const elapsed = clock.elapsedTime;

    if (isPlaying) {
      if (activeSceneId === 'rain_d8') {
        const rp = rainGeo.attributes.position;
        const speedRain = 3.5 + (state.s1RainMm / 260) * 5.5;
        for (let i = 0; i < RAIN_COUNT; i++) {
          let y = rp.getY(i) - speedRain * dt;
          if (y < 0.2) y = 8.5 + Math.random() * 1.5;
          rp.setY(i, y);
        }
        rp.needsUpdate = true;

        const fp = flowGeo.attributes.position;
        const flowSpeed = 0.7 + (state.s1Cn / 95) * 0.9;
        for (let i = 0; i < FLOW_COUNT; i++) {
          const ag = flowAgents[i];
          if (ag.nextIdx < 0) {
            ag.curIdx = Math.floor(Math.random() * terrainData.raw.length);
            ag.nextIdx = terrainData.d8Next[ag.curIdx];
            ag.t = 0;
          } else {
            ag.t += dt * flowSpeed;
            if (ag.t >= 1) {
              ag.curIdx = ag.nextIdx;
              ag.nextIdx = terrainData.d8Next[ag.curIdx];
              ag.t = 0;
            }
          }
          const [ax, ay, az] = cellToXZ(ag.curIdx);
          if (ag.nextIdx >= 0) {
            const [bx, by, bz] = cellToXZ(ag.nextIdx);
            fp.setXYZ(i, ax + (bx - ax) * ag.t, ay + (by - ay) * ag.t, az + (bz - az) * ag.t);
          } else {
            fp.setXYZ(i, ax, ay, az);
          }
        }
        fp.needsUpdate = true;
      } else if (activeSceneId === 'uh_convolution') {
        const pulse = Math.sin(elapsed * 2.6) * 0.12;
        uhRainMeshes.forEach((rm) => {
          const h = rm.baseH * (1 + pulse * (rm.idx === 1 ? 1.4 : 0.7));
          rm.bar.scale.y = h / rm.baseH;
          rm.bar.position.y = h * 0.5;
        });
        uhPeakOrb.rotation.y += dt * 2.2;
      } else if (activeSceneId === 'canal_tide') {
        const dH = Math.max(0, state.s2TideM - 1.0);
        const slopeFactor = clamp(1 - 0.28 * dH, 0.45, 1.15);
        const vel = (state.s2TideM >= 1.5 ? 0.55 : 2.3) * Math.sqrt(slopeFactor) + (state.s2PumpOn ? 0.65 : 0);
        const cp = cFlowGeo.attributes.position;
        for (let i = 0; i < C_FLOW_COUNT; i++) {
          let z = cp.getZ(i) + vel * dt;
          if (z > 2.2) z = -6.0;
          cp.setZ(i, z);
          cp.setY(i, Math.min(canalWaterMesh.scale.y - 0.1, 0.45 + (i % 5) * 0.14));
        }
        cp.needsUpdate = true;

        if (state.s2PumpOn) {
          pumpRotor.rotation.z -= dt * 4.2;
          const jp = pumpJetGeo.attributes.position;
          for (let i = 0; i < PUMP_JET_COUNT; i++) {
            pumpJetPhases[i] = (pumpJetPhases[i] + dt * 0.9) % 1;
            const p = pumpJetPhases[i];
            const x = 3.2 - p * 2.8;
            const z = 2.1 + p * 2.3;
            const y = 3.05 + Math.sin(p * Math.PI) * 1.15 - p * 1.4;
            jp.setXYZ(i, x, y, z);
          }
          jp.needsUpdate = true;
        }
      } else if (activeSceneId === 'bathtub_msl') {
        s3WaterPlane.position.y = elevToY(state.s3MslM) + Math.sin(elapsed * 2.0) * 0.025;
      } else if (activeSceneId === 'ahp_stack') {
        updateScene4Positions(Math.sin(elapsed * 1.4) * 0.04 * (state.s4SpreadPct / 100));
      } else if (activeSceneId === 'idf_ics') {
        idfBeacon.rotation.z += dt * 1.8;
        idfBeacon.position.y += Math.sin(elapsed * 3.0) * 0.002;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  switchScene(sceneGroups[initialSceneId] ? initialSceneId : 'rain_d8');
  animate();

  return {
    switchScene,
    destroy: () => {
      cancelAnimationFrame(rafId);
      renderer.dispose();
    }
  };
}
