/**
 * theoryApp.js
 * ตัวควบคุมหน้า theory.html: ดึงน้ำหนัก AHP 7 ปัจจัย เกณฑ์ Moriasi และรายการอ้างอิงจาก bkk_parameters.json
 * พร้อมขับเคลื่อน Micro-Calculator ทดลองคำนวณ SCS-CN + AMC ด้วยฟังก์ชันจริงจาก hydrology.js
 */

import { loadJson } from './models/dataLoader.js?v=20261207bkk1';
import { computeScsCnRunoff } from './models/hydrology.js?v=20261207bkk1';
import { mountTheory3dStage } from './ui/theory3dStage.js?v=20261207bkk3';
import { mountTheoryVisuals } from './ui/theoryVisuals.js?v=20261207bkk1';

const THEORY_SCENES = [
  {
    sceneId: 'rain_d8',
    sectionId: 'sec-scs',
    step: 1,
    shortTitle: 'ทฤษฎีที่ 1 จาก 6: ฝนตกแล้วน้ำซึมดินหรือท่วมถนนได้อย่างไร? (SCS-CN)',
    shortDesc: 'พื้นปูนในเมืองซับน้ำไม่ได้เหมือนดินหญ้า — ยิ่งฝนตกติดกันหลายวัน น้ำยิ่งขังเร็ว'
  },
  {
    sceneId: 'uh_convolution',
    sectionId: 'sec-uh',
    step: 2,
    shortTitle: 'ทฤษฎีที่ 2 จาก 6: ทำไมฝนหยุดตกแล้ว แต่น้ำในคลองยังสูงขึ้นต่อ? (Unit Hydrograph)',
    shortDesc: 'พื้นที่ กทม. ราบเรียบมาก น้ำจากซอยต่าง ๆ ไหลมารวมกันทีหลัง (Peak Lag)'
  },
  {
    sceneId: 'canal_tide',
    sectionId: 'sec-hydraulics',
    step: 3,
    shortTitle: 'ทฤษฎีที่ 3 จาก 6: คลอง อุโมงค์ยักษ์ และน้ำทะเลหนุน ทำงานร่วมกันอย่างไร? (Manning)',
    shortDesc: 'ขยะ–ตะกอนและน้ำหนุนทำให้คลองระบายช้าลง ต้องพร่องน้ำและเร่งสูบข้ามกำแพง'
  },
  {
    sceneId: 'bathtub_msl',
    sectionId: 'sec-2d-msl',
    step: 4,
    shortTitle: 'ทฤษฎีที่ 4 จาก 6: "ฝนท่วมขังในซอย" ต่างจาก "น้ำเจ้าพระยาล้นตลิ่ง" อย่างไร? (2D vs ม.รทก.)',
    shortDesc: 'แยกให้ชัดระหว่างน้ำฝนล้นท่อภายในเมือง กับระดับน้ำทะเล/เจ้าพระยาเทียบคันกั้นน้ำ'
  },
  {
    sceneId: 'ahp_stack',
    sectionId: 'sec-ahp',
    step: 5,
    shortTitle: 'ทฤษฎีที่ 5 จาก 6: ทำไมบางซอยท่วมประจำ? แผนที่จุดเสี่ยงคิดคะแนนอย่างไร (AHP / FSI)',
    shortDesc: 'นำปัจจัยพื้นที่ 7 ด้านมาชั่งน้ำหนักรวมเป็นแผนที่สีเขียว–แดง เพื่อส่งเครื่องสูบน้ำให้ถูกจุด'
  },
  {
    sceneId: 'idf_ics',
    sectionId: 'sec-idf-ics',
    step: 6,
    shortTitle: 'ทฤษฎีที่ 6 จาก 6: คำว่า "ฝนรอบ 25 ปี" และระดับเตือนภัย กทม. ดูอย่างไร? (IDF & ICS)',
    shortDesc: 'พายุรอบ 25 ปีมีโอกาสเกิด 4% ทุกปี และระบบเตือนภัยจะยึดสัญญาณที่อันตรายที่สุดเสมอ'
  }
];

const FALLBACK_AHP_FACTORS = [
  { name_th: 'ระยะห่างจากลำน้ำ/คลอง', weight: 0.2541 },
  { name_th: 'ความลาดชันและแอ่งลุ่มต่ำ (Lowland Slope/DEM)', weight: 0.2209 },
  { name_th: 'การใช้ประโยชน์ที่ดิน (LULC / ผิวทึบน้ำ)', weight: 0.1681 },
  { name_th: 'ดัชนีความชื้นภูมิประเทศ (TWI)', weight: 0.1383 },
  { name_th: 'ความหนาแน่นทางน้ำ (Drainage Density)', weight: 0.0856 },
  { name_th: 'ปริมาณฝนรายวัน/ความเข้มฝน', weight: 0.0725 },
  { name_th: 'ชนิดดินอุทกวิทยา (Soil HSG)', weight: 0.0605 }
];

const STATIC_AGENCY_REFS = [
  'สำนักการระบายน้ำ กรุงเทพมหานคร (สนน.กทม.) ศูนย์ป้องกันน้ำท่วม (โทร. 02-248-5115 / สายด่วน 1555): ระบบตรวจวัดเรดาร์หนองจอก–หนองแขม, 6 อุโมงค์ระบายน้ำหลัก และสถานีสูบน้ำพระโขนง (173 ลบ.ม./วิ) — dds.bangkok.go.th.',
  'WMO / กรมอุตุนิยมวิทยา (TMD). สถิติภูมิอากาศปกติ 1991–2020 สถานี 48455 กรุงเทพฯ (เฉลี่ย 1,702.1 มม./ปี, ก.ย. 335.9 มม.) และเกณฑ์ปริมาณน้ำฝนรายวัน (tmd.go.th).',
  'กรมชลประทาน (RID): อัตราการไหลผ่านสถานี C.29A บางไทร, สถานี C.12 และประตูระบายน้ำรอบพื้นที่ กทม. — water.rid.go.th.',
  'สถาบันสารสนเทศทรัพยากรน้ำ (สสน. / ThaiWater) และ กรมป้องกันและบรรเทาสาธารณภัย (ปภ. 1784 / CBS): ระดับน้ำคลองใน กทม. และ พ.ร.บ. ปภ. 2550.',
  'แนวเขตกรุงเทพมหานคร 50 เขต / 6 กลุ่มเขต (รหัส DOPA 10, พื้นที่ 1,566.58 ตร.กม. / ประชากร 5,422,568 คน): OpenGISData-Thailand, OpenStreetMap Overpass API (454 features) และ Copernicus DEM GLO-90.',
  'USDA-NRCS (1986). Urban Hydrology for Small Watersheds (Technical Release 55: TR-55 SCS-CN Method & AMC Adjustment).',
  'Chow, V. T. (1959). Open-Channel Hydraulics; Chow, V. T., Maidment, D. R., & Mays, L. W. (1988). Applied Hydrology (McGraw-Hill); Rossman, L. A. (US EPA SWMM Manual).',
  'Saaty, T. L. (1980). The Analytic Hierarchy Process (AHP); Kazakis, Kougias & Patsialis (2015); Danumah et al. (2016); Moriasi et al. (2007), Trans. ASABE, 50(3), 885–900.'
];

function renderAhpAndRefs(params) {
  const ahpTbody = document.getElementById('theory-ahp-tbody');
  const consEl = document.getElementById('ahp-consistency-line');
  const calTbody = document.getElementById('theory-cal-tbody');
  const refsOl = document.getElementById('theory-refs-list');

  const factors = params?.ahp_model?.factors || FALLBACK_AHP_FACTORS;
  if (ahpTbody) {
    const rowsHtml = factors.map((f, idx) => `
      <tr>
        <td><strong>${idx + 1}. ${f.name_th}</strong></td>
        <td style="text-align:right;"><code>${Number(f.weight).toFixed(4)}</code></td>
        <td style="text-align:right;"><strong>${(Number(f.weight) * 100).toFixed(2)}%</strong></td>
      </tr>
    `).join('');
    const totalW = factors.reduce((s, f) => s + Number(f.weight || 0), 0);
    ahpTbody.innerHTML = `${rowsHtml}<tr style="background:#f1f5f9;"><td><strong>รวมทั้งหมด (7 ปัจจัย)</strong></td><td style="text-align:right;"><strong>${totalW.toFixed(4)}</strong></td><td style="text-align:right;"><strong>100.00%</strong></td></tr>`;
  }

  const cons = params?.ahp_model?.consistency;
  if (consEl && cons) {
    consEl.innerHTML = `ค่าความสอดคล้องจาก <code>bkk_parameters.json</code>: &lambda;<sub>max</sub> = ${cons.lambda_max} | CI = ${cons.ci} | RI = ${cons.ri} | <strong>CR = ${cons.cr} (&lt; ${cons.cr_threshold})</strong>`;
  }

  const metrics = params?.model_chain_config?.calibration_validation_metrics;
  if (calTbody && Array.isArray(metrics) && metrics.length > 0) {
    calTbody.innerHTML = metrics.map((m) => `
      <tr><td><strong>${m.metric}</strong> (${m.full_name})</td><td>${m.acceptable_threshold}</td></tr>
    `).join('');
  }

  if (refsOl) {
    const paramRefs = (params?.references || []).map((r) => r.citation).filter(Boolean);
    const allRefs = [...paramRefs, ...STATIC_AGENCY_REFS];
    refsOl.innerHTML = allRefs.map((txt) => `<li>${txt}</li>`).join('');
  }
}

function initMicroCalculator() {
  const cnEl = document.getElementById('calc-cn');
  const rainEl = document.getElementById('calc-rain');
  const amcEl = document.getElementById('calc-amc');
  const sudsEl = document.getElementById('calc-suds');
  if (!cnEl || !rainEl || !amcEl || !sudsEl) return;

  const cnValEl = document.getElementById('calc-cn-val');
  const rainValEl = document.getElementById('calc-rain-val');
  const sudsValEl = document.getElementById('calc-suds-val');

  const outCnEffEl = document.getElementById('out-cn-eff');
  const outCnNoteEl = document.getElementById('out-cn-note');
  const outSIaEl = document.getElementById('out-s-ia');
  const outIaSubEl = document.getElementById('out-ia-sub');
  const outQMmEl = document.getElementById('out-q-mm');
  const outQRatioEl = document.getElementById('out-q-ratio');
  const outVolM3El = document.getElementById('out-vol-m3');
  const outDrainHintEl = document.getElementById('out-drain-hint');

  const AREA_KM2 = 1566.58;
  const Q_CAP_CMS = 2332.9;

  function updateCalc() {
    const cn2 = Number(cnEl.value) || 92;
    const pMm = Number(rainEl.value) || 0;
    const amc = amcEl.value || 'AMC_II';
    const suds = Number(sudsEl.value) || 0;

    const zoneTag = cn2 === 92 ? ' (กรุงเทพกลาง / ใต้)' : (cn2 === 89 ? ' (กรุงเทพเหนือ / ธนเหนือ)' : (cn2 === 85 ? ' (กรุงเทพตะวันออก / ธนใต้)' : ''));
    if (cnValEl) cnValEl.textContent = `${cn2}${zoneTag}`;
    if (rainValEl) rainValEl.textContent = `${pMm.toFixed(1)} มม.`;
    if (sudsValEl) sudsValEl.textContent = `-${suds} CN`;

    const res = computeScsCnRunoff(pMm, cn2, suds, amc);
    const ratioPct = pMm > 0 ? (res.runoffMm / pMm) * 100 : 0;
    const volMillionM3 = (res.runoffMm / 1000) * AREA_KM2;
    const drainHr = (volMillionM3 * 1e6) / (Q_CAP_CMS * 3600);

    if (outCnEffEl) outCnEffEl.textContent = res.effectiveCn.toFixed(1);
    if (outCnNoteEl) outCnNoteEl.textContent = `จาก CN_II = ${cn2}, หัก SuDS -${suds} → โหมด ${amc.replace('_', ' ')}`;
    if (outSIaEl) outSIaEl.textContent = `S = ${res.S_mm.toFixed(1)} มม.`;
    if (outIaSubEl) outIaSubEl.textContent = `I_a = 0.2S = ${res.Ia_mm.toFixed(1)} มม.`;
    if (outQMmEl) outQMmEl.textContent = `${res.runoffMm.toFixed(1)} มม.`;
    if (outQRatioEl) outQRatioEl.textContent = pMm <= res.Ia_mm ? 'ฝน ≤ I_a ยังไม่เกิดน้ำท่า (0%)' : `คิดเป็นน้ำท่า ${ratioPct.toFixed(1)}% ของฝน`;
    if (outVolM3El) outVolM3El.textContent = `${volMillionM3.toFixed(1)} ล้าน ลบ.ม.`;
    if (outDrainHintEl) outDrainHintEl.textContent = `เทียบความจุรวม 6 กลุ่มเขต ~${Q_CAP_CMS.toFixed(0)} m³/s ≈ ${drainHr.toFixed(1)} ชม.`;

    document.querySelectorAll('[data-calc-cn]').forEach((b) => {
      b.classList.toggle('active-preset', Number(b.getAttribute('data-calc-cn')) === cn2);
    });
    document.querySelectorAll('[data-calc-rain]').forEach((b) => {
      b.classList.toggle('active-preset', Math.abs(Number(b.getAttribute('data-calc-rain')) - pMm) < 0.05);
    });
  }

  [cnEl, rainEl, amcEl, sudsEl].forEach((el) => {
    el.addEventListener('input', updateCalc);
    el.addEventListener('change', updateCalc);
  });

  document.querySelectorAll('[data-calc-cn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cnEl.value = btn.getAttribute('data-calc-cn');
      updateCalc();
    });
  });

  document.querySelectorAll('[data-calc-rain]').forEach((btn) => {
    btn.addEventListener('click', () => {
      rainEl.value = btn.getAttribute('data-calc-rain');
      updateCalc();
    });
  });

  updateCalc();
}

function initSingleTheoryController() {
  let currentSceneId = 'rain_d8';
  let stageController = null;

  const sections = Array.from(document.querySelectorAll('[data-theory-scene]'));
  const tocPills = Array.from(document.querySelectorAll('.theory-jump-pill[data-select-scene]'));
  const tabBtns = Array.from(document.querySelectorAll('[data-3d-scene]'));
  const flowNodes = Array.from(document.querySelectorAll('[data-flow-scene]'));
  const syncTitleEl = document.getElementById('theory-sync-title');
  const syncSubEl = document.getElementById('theory-sync-sub');
  const prevBtn = document.getElementById('btn-theory-prev');
  const nextBtn = document.getElementById('btn-theory-next');

  function syncUiOnly(sceneId) {
    const idx = THEORY_SCENES.findIndex((s) => s.sceneId === sceneId);
    const meta = idx >= 0 ? THEORY_SCENES[idx] : THEORY_SCENES[0];
    currentSceneId = meta.sceneId;

    sections.forEach((sec) => {
      const match = sec.getAttribute('data-theory-scene') === meta.sceneId;
      sec.hidden = !match;
    });

    tabBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-3d-scene') === meta.sceneId);
    });

    tocPills.forEach((pill) => {
      pill.classList.toggle('active', pill.getAttribute('data-select-scene') === meta.sceneId);
    });

    flowNodes.forEach((node) => {
      const isMatch = node.getAttribute('data-flow-scene') === meta.sceneId;
      node.setAttribute('opacity', isMatch ? '1' : '0.68');
      const rect = node.querySelector('rect');
      if (rect) rect.setAttribute('stroke-width', isMatch ? '3' : '1.4');
    });

    if (syncTitleEl) syncTitleEl.textContent = meta.shortTitle;
    if (syncSubEl) syncSubEl.textContent = meta.shortDesc;

    const currentIndex = THEORY_SCENES.findIndex((s) => s.sceneId === meta.sceneId);
    if (prevBtn) {
      prevBtn.disabled = currentIndex <= 0;
      prevBtn.setAttribute('data-target-scene', currentIndex > 0 ? THEORY_SCENES[currentIndex - 1].sceneId : '');
    }
    if (nextBtn) {
      nextBtn.disabled = currentIndex >= THEORY_SCENES.length - 1;
      nextBtn.setAttribute('data-target-scene', currentIndex < THEORY_SCENES.length - 1 ? THEORY_SCENES[currentIndex + 1].sceneId : '');
    }
  }

  function selectScene(sceneId, { scrollTarget = null, fromStage = false } = {}) {
    const valid = THEORY_SCENES.some((s) => s.sceneId === sceneId);
    const targetId = valid ? sceneId : 'rain_d8';
    syncUiOnly(targetId);

    if (!fromStage && stageController && typeof stageController.switchScene === 'function') {
      stageController.switchScene(targetId);
    }

    if (scrollTarget) {
      const el = document.getElementById(scrollTarget);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // Fallback click wiring before WebGL finishes loading, plus TOC & flow diagram links
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-3d-scene');
      if (id) selectScene(id);
    });
  });

  tocPills.forEach((pill) => {
    pill.addEventListener('click', (e) => {
      const id = pill.getAttribute('data-select-scene');
      if (!id) return;
      e.preventDefault();
      selectScene(id, { scrollTarget: 'sec-3d-animation' });
    });
  });

  flowNodes.forEach((node) => {
    node.addEventListener('click', () => {
      const id = node.getAttribute('data-flow-scene');
      if (id) selectScene(id, { scrollTarget: 'sec-3d-animation' });
    });
  });

  prevBtn?.addEventListener('click', () => {
    const target = prevBtn.getAttribute('data-target-scene');
    if (target) selectScene(target, { scrollTarget: 'sec-3d-animation' });
  });

  nextBtn?.addEventListener('click', () => {
    const target = nextBtn.getAttribute('data-target-scene');
    if (target) selectScene(target, { scrollTarget: 'sec-3d-animation' });
  });

  const hashId = window.location.hash ? window.location.hash.slice(1) : '';
  const hashMatch = THEORY_SCENES.find((s) => s.sectionId === hashId);
  if (hashMatch) {
    currentSceneId = hashMatch.sceneId;
  }
  syncUiOnly(currentSceneId);

  return {
    getInitialSceneId: () => currentSceneId,
    attachStage: (ctrl) => {
      stageController = ctrl;
    },
    onStageSceneChange: (sceneId) => {
      syncUiOnly(sceneId);
    }
  };
}

async function initTheoryApp() {
  initMicroCalculator();
  const theoryCtrl = initSingleTheoryController();
  let params = null;
  let demData = null;
  try {
    [params, demData] = await Promise.all([
      loadJson('./data/bkk_parameters.json'),
      loadJson('./data/bkk_dem_elevation.json')
    ]);
    renderAhpAndRefs(params);
    mountTheoryVisuals(params);
  } catch (err) {
    console.warn('Fallback theory params used:', err);
    renderAhpAndRefs(null);
    mountTheoryVisuals(null);
  }

  const stageEl = document.getElementById('sec-3d-animation');
  if (stageEl) {
    const ctrl = await mountTheory3dStage({
      containerEl: stageEl,
      demData,
      bkkParams: params,
      initialSceneId: theoryCtrl.getInitialSceneId(),
      onSceneChange: (sceneId) => theoryCtrl.onStageSceneChange(sceneId)
    });
    if (ctrl) {
      theoryCtrl.attachStage(ctrl);
    }
  }
}

initTheoryApp();
