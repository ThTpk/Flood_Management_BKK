/**
 * floodResponseApp.js
 * หน้า 6: ข้อมูลปฏิบัติการ & คู่มือรับมือน้ำท่วม — กรุงเทพมหานคร (50 เขต / 6 กลุ่มเขต)
 * โหลดข้อมูลจริงจาก ./data/flood_response_operational_data.json
 */

import { loadJson } from './models/dataLoader.js?v=20261207bkk1';

const CITIZEN_STORAGE_KEY = 'bkk_citizen_prep_v1';
const DATUM_OFFSET_M = 1.84;

const GROUP_LABELS_TH = {
  central_bkk: 'กลุ่มกรุงเทพกลาง (9 เขต)',
  north_bkk: 'กลุ่มกรุงเทพเหนือ (7 เขต)',
  east_bkk: 'กลุ่มกรุงเทพตะวันออก (9 เขต)',
  south_bkk: 'กลุ่มกรุงเทพใต้ (10 เขต)',
  thonburi_north: 'กลุ่มกรุงธนเหนือ (8 เขต)',
  thonburi_south: 'กลุ่มกรุงธนใต้ (7 เขต)'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function verificationBadge(status) {
  if (status === 'verified_public') return '<span class="badge-verified">ข้อมูลจริงยืนยันแล้ว</span>';
  if (status === 'unverified_needs_field_check') return '<span class="badge-demo">รอสำนักงานเขตรับรองหน้างาน</span>';
  return '<span class="badge-demo">อ้างอิงปฏิบัติการ</span>';
}

function initDatumConverter() {
  const rstEl = document.getElementById('fr-rst-input');
  const mslEl = document.getElementById('fr-msl-input');
  const statusEl = document.getElementById('fr-datum-status');
  const presets = Array.from(document.querySelectorAll('[data-rst-preset]'));
  if (!rstEl || !mslEl || !statusEl) return;

  function updateStatus(mslVal, rstVal) {
    presets.forEach((btn) => {
      const p = Number(btn.getAttribute('data-rst-preset'));
      btn.classList.toggle('active-preset', Math.abs(p - rstVal) < 0.015);
    });

    let levelLabel = 'ปกติ (< +1.70 ม.รทก.)';
    let cls = 'is-normal';
    if (mslVal >= 2.80) {
      levelLabel = '⚠️ วิกฤตประชิด/ล้นพนังกั้นน้ำบางช่วง (>= +2.80 ม.รทก.)';
      cls = 'is-critical';
    } else if (mslVal >= 2.00) {
      levelLabel = '⚠️ แจ้งเตือนชุมชนนอกคันกั้นน้ำ 16 แห่ง & จุดฟันหลอ (>= +2.00 ม.รทก.)';
      cls = 'is-warning';
    } else if (mslVal >= 1.70) {
      levelLabel = 'ระดับเฝ้าระวังน้ำหนุนปากคลองตลาด (+1.70 ถึง +1.99 ม.รทก.)';
      cls = 'is-watch';
    }

    const sign = mslVal >= 0 ? '+' : '';
    statusEl.className = `fr-datum-status ${cls}`;
    statusEl.innerHTML = `<strong>${rstVal.toFixed(2)} ม. ร.ส.ท.</strong> ≈ <strong>${sign}${mslVal.toFixed(2)} ม.รทก.</strong> &nbsp;|&nbsp; ${levelLabel}`;
  }

  rstEl.addEventListener('input', () => {
    const rst = Number(rstEl.value);
    if (!Number.isFinite(rst)) return;
    const msl = rst - DATUM_OFFSET_M;
    mslEl.value = msl.toFixed(2);
    updateStatus(msl, rst);
  });

  mslEl.addEventListener('input', () => {
    const msl = Number(mslEl.value);
    if (!Number.isFinite(msl)) return;
    const rst = msl + DATUM_OFFSET_M;
    rstEl.value = rst.toFixed(2);
    updateStatus(msl, rst);
  });

  presets.forEach((btn) => {
    btn.addEventListener('click', () => {
      const rst = Number(btn.getAttribute('data-rst-preset'));
      const msl = rst - DATUM_OFFSET_M;
      rstEl.value = rst.toFixed(2);
      mslEl.value = msl.toFixed(2);
      updateStatus(msl, rst);
    });
  });

  const initRst = Number(rstEl.value) || 3.84;
  updateStatus(initRst - DATUM_OFFSET_M, initRst);
}

function renderTelemetrySection(data) {
  const tmdEl = document.getElementById('fr-tmd-thresholds');
  const stationsTbody = document.getElementById('fr-stations-tbody');
  const rainGrid = document.getElementById('fr-rain-stations-grid');

  const req11 = data?.cat_1_bkk_telemetry_stations?.bkk_req_1_1_chao_phraya_and_tide;
  const req12 = data?.cat_1_bkk_telemetry_stations?.bkk_req_1_2_inner_canals_and_rain_radar;

  if (tmdEl && req12?.rainfall_alert_thresholds) {
    const th = req12.rainfall_alert_thresholds;
    const c = th.tmd_24h_classes_mm || {};
    tmdEl.innerHTML = `
      <strong>เกณฑ์ฝน กทม.:</strong> ${escapeHtml(th.bma_pipe_design_mmhr)} | ${escapeHtml(th.bma_urban_severe_mm)}
      <div class="muted" style="font-size:0.71rem;margin-top:2px;">เกณฑ์ TMD 24 ชม.: เล็กน้อย ${escapeHtml(c.light)} | ปานกลาง ${escapeHtml(c.moderate)} | หนัก ${escapeHtml(c.heavy)} | หนักมาก ${escapeHtml(c.very_heavy)} มม.</div>
    `;
  }

const TELEMETRY_KEY_LABELS_TH = {
  min_bank_m_msl: 'ตลิ่งต่ำสุด (ม.รทก.)',
  min_bank: 'ตลิ่งต่ำสุด (ม.รทก.)',
  bank_m_msl: 'ระดับตลิ่ง (ม.รทก.)',
  reference_bank_m_msl: 'ตลิ่งอ้างอิง (ม.รทก.)',
  floodwall_m_msl: 'พนังกั้นน้ำ (ม.รทก.)',
  floodwall_segment_m_msl: 'แนวพนังกั้นน้ำ',
  warning_cms: 'เฝ้าระวัง (ลบ.ม./วิ)',
  critical_cms: 'วิกฤต (ลบ.ม./วิ)',
  historical_2554_peak_cms: 'สถิติปี 2554',
  watch_high_tide_m_msl: 'เฝ้าระวังน้ำหนุน',
  critical_m_msl: 'ระดับวิกฤต',
  critical_tide_m_msl: 'น้ำหนุนวิกฤต (ม.รทก.)',
  live_sample_m_msl: 'ค่าล่าสุด',
  sample_wl_msl: 'ระดับน้ำตัวอย่าง (ม.รทก.)',
  cpy015_bank_m_msl: 'ตลิ่ง CPY015 (ม.รทก.)',
  cpy015_min_bank_m_msl: 'ตลิ่งต่ำสุด CPY015 (ม.รทก.)',
  cpy015_sample_m_msl: 'ค่าล่าสุด CPY015',
  glf001_sample_m_msl: 'ค่าล่าสุด GLF001',
  BKK009_bank: 'ตลิ่ง BKK009 (ม.รทก.)',
  BKK020_bank: 'ตลิ่ง BKK020 (ม.รทก.)',
  BKK021_bank: 'ตลิ่ง BKK021 (ม.รทก.)',
  'FW.LKB.01_bank': 'ตลิ่ง FW.LKB.01 (ม.รทก.)',
  'FW.LKB.01_warn': 'เตือนภัย FW.LKB.01 (ม.รทก.)',
  note: 'หมายเหตุ'
};

function formatFlexibleField(val, fallback = '-') {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'object' && !Array.isArray(val)) {
    return Object.entries(val)
      .map(([k, v]) => {
        const label = TELEMETRY_KEY_LABELS_TH[k] || k.replace(/_m_msl$/i, ' (ม.รทก.)').replace(/_cms$/i, ' (ลบ.ม./วิ)').replace(/_/g, ' ');
        return `${label}: ${v}`;
      })
      .join(' | ');
  }
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

  if (stationsTbody && req11?.stations) {
    stationsTbody.innerHTML = req11.stations.map((st) => {
      const bankTxt = formatFlexibleField(st.bank_and_floodwall_level_m_msl, '-');
      const threshTxt = formatFlexibleField(st.warning_and_critical_thresholds || st.datum_conversion_rule, '-');
      return `
        <tr data-fr-search="${escapeHtml(st.station_code_and_name)} ${escapeHtml(st.agency_owner)} ${escapeHtml(threshTxt)}">
          <td><strong>${escapeHtml(st.station_code_and_name)}</strong></td>
          <td>${escapeHtml(st.agency_owner)}</td>
          <td>${escapeHtml(bankTxt)}</td>
          <td style="font-size:0.71rem;">${escapeHtml(threshTxt)}</td>
          <td>
            ${st.live_url ? `<a href="${escapeHtml(st.live_url)}" target="_blank" rel="noopener noreferrer" class="preset-btn" style="text-decoration:none;">ดูสด</a>` : '-'}
          </td>
        </tr>
      `;
    }).join('');
  }

  if (rainGrid && req12) {
    const canalCards = (req12.canal_and_rain_stations || []).map((st) => {
      const bankStr = formatFlexibleField(st.bank_and_alert_level_m_msl, '-');
      return `
        <div class="fr-mini-card" data-fr-search="${escapeHtml(st.station_code_and_name)} ${escapeHtml(st.district_group)}">
          <strong>${escapeHtml(st.station_code_and_name)}</strong>
          <div class="citation-line">${escapeHtml(st.district_group || '')} | ตลิ่ง/อ้างอิง: ${escapeHtml(bankStr)}</div>
          <div class="citation-line">${escapeHtml(st.source_citation || '')} ${st.live_url ? `• <a href="${escapeHtml(st.live_url)}" target="_blank" rel="noopener noreferrer">ThaiWater</a>` : ''}</div>
        </div>
      `;
    });
    const radarCards = (req12.bma_weather_radars || []).map((rd) => `
      <div class="fr-mini-card" style="border-left:4px solid #0284c7;" data-fr-search="${escapeHtml(rd.radar_name)} ${escapeHtml(rd.coverage)}">
        <strong>📡 ${escapeHtml(rd.radar_name)}</strong>
        <div class="citation-line">${escapeHtml(rd.coverage)}</div>
        <div class="citation-line"><a href="${escapeHtml(rd.live_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(rd.live_url)}</a></div>
      </div>
    `);
    rainGrid.innerHTML = [...canalCards, ...radarCards].join('');
  }
}

function renderEmbankmentsAndTunnels(data) {
  const embWrap = document.getElementById('fr-embankments-wrap');
  const tunWrap = document.getElementById('fr-tunnels-pumps-wrap');
  const req21 = data?.cat_2_bkk_floodwalls_tunnels_retention?.bkk_req_2_1_embankments_and_gaps;
  const req22 = data?.cat_2_bkk_floodwalls_tunnels_retention?.bkk_req_2_2_tunnels_pumps_kaemling;

  if (embWrap && req21) {
    const emb = req21.total_length_km_and_crest_elevation_m_msl || {};
    const segs = (emb.crest_levels_by_segment || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('');
    const outsideRows = (req21.outside_embankment_communities || []).map((g) => `
      <div class="fr-mini-card" data-fr-search="${escapeHtml(g.district)} ${escapeHtml((g.communities || []).join(' '))}">
        <strong>${escapeHtml(g.district)}</strong>
        <div class="citation-line">${escapeHtml((g.communities || []).join(' • '))}</div>
      </div>
    `).join('');

    embWrap.innerHTML = `
      <div class="fr-two-col">
        <div class="fr-mini-card" data-fr-search="80 กม คันกั้นน้ำ ฟันหลอ 3.50 2.80">
          <strong>ความยาวและระดับสันพนังเจ้าพระยา: ${escapeHtml(emb.permanent_length_km || '~80 กม.')}</strong>
          <ul class="gov-list" style="margin:4px 0 0;font-size:0.75rem;">${segs}</ul>
          <div class="citation-line" style="margin-top:6px;color:#b45309;"><strong>แนวฟันหลอ:</strong> ${escapeHtml(req21.known_gap_locations_and_districts?.note || '')}</div>
        </div>
        <div class="fr-mini-card">
          <strong>16 ชุมชนนอกคันกั้นน้ำริมเจ้าพระยา (รับผลกระทบก่อนเมื่อน้ำหนุนสูง):</strong>
          <div class="fr-mini-cards" style="margin-top:6px;">${outsideRows}</div>
        </div>
      </div>
    `;
  }

  if (tunWrap && req22) {
    const tunnelsHtml = (req22.tunnels || []).map((t) => `
      <tr data-fr-search="${escapeHtml(t.structure_name_th)} ${escapeHtml(t.district_and_group)} อุโมงค์">
        <td><strong>${escapeHtml(t.structure_name_th)}</strong></td>
        <td>${escapeHtml(t.district_and_group)}</td>
        <td><strong>${escapeHtml(t.design_capacity_cms_or_storage_m3)}</strong></td>
        <td><span class="badge-verified">${escapeHtml(t.operational_status)}</span></td>
      </tr>
    `).join('');

    const pumpsHtml = (req22.major_pumping_stations || []).map((p) => `
      <div class="fr-mini-card" data-fr-search="${escapeHtml(p.structure_name_th)} ${escapeHtml(p.district_and_group)} สถานีสูบน้ำ">
        <strong>${escapeHtml(p.structure_name_th)}</strong>
        <div class="citation-line">${escapeHtml(p.district_and_group)} | <strong>${escapeHtml(p.design_capacity_cms_or_storage_m3)}</strong></div>
      </div>
    `).join('');

    const km = req22.retention_ponds_kaemling || {};
    const kmExamples = (km.examples || []).map((ex) => `<li><strong>${escapeHtml(ex.name)}</strong> (${escapeHtml(ex.district_group)}) — ${escapeHtml(ex.storage_capacity)}</li>`).join('');

    tunWrap.innerHTML = `
      <h3>2.1 ระบบอุโมงค์ระบายน้ำยักษ์ (6 โครงการหลัก)</h3>
      <div class="table-scroll-x" style="margin-bottom:10px;">
        <table class="gantt-table" style="font-size:0.75rem;">
          <thead><tr><th>อุโมงค์ระบายน้ำ</th><th>พื้นที่ / กลุ่มเขต</th><th>กำลังสูบออกแบบ</th><th>สถานะ</th></tr></thead>
          <tbody>${tunnelsHtml}</tbody>
        </table>
      </div>
      <h3>2.2 สถานีสูบน้ำหลัก &amp; แก้มลิง (${escapeHtml(km.total_count_and_volume || '38 แห่ง / 13.71 ล้าน ลบ.ม.')})</h3>
      <div class="fr-mini-cards" style="margin-bottom:8px;">${pumpsHtml}</div>
      <div class="fr-mini-card" data-fr-search="แก้มลิง 38 แห่ง บึงหนองบอน 13.71">
        <strong>ตัวอย่างแก้มลิงสำคัญ:</strong> ${escapeHtml(km.total_count_and_volume || '')}
        <ul class="gov-list" style="margin:4px 0 0;font-size:0.75rem;">${kmExamples}</ul>
      </div>
    `;
  }
}

function renderRoadsHospitalsShelters(data) {
  const roadGrid = document.getElementById('fr-road-advisories-grid');
  const hospWrap = document.getElementById('fr-hospitals-shelters-wrap');
  const req31 = data?.cat_3_bkk_hotspots_shelters_hospitals?.bkk_req_3_1_flood_prone_roads;
  const req32 = data?.cat_3_bkk_hotspots_shelters_hospitals?.bkk_req_3_2_shelters_and_hospitals_6_groups;

  if (roadGrid && req31?.roads) {
    roadGrid.innerHTML = req31.roads.map((r) => `
      <div class="fr-mini-card" style="border-left:4px solid #f97316;" data-fr-search="${escapeHtml(r.road_and_segment_name)} ${escapeHtml(r.district_and_group)} ${escapeHtml(r.recurring_cause_and_typical_depth_cm)}">
        <strong>🛣️ ${escapeHtml(r.road_and_segment_name)}</strong>
        <div class="citation-line">${escapeHtml(r.district_and_group)}</div>
        <div style="font-size:0.74rem;margin-top:3px;">${escapeHtml(r.recurring_cause_and_typical_depth_cm)}</div>
      </div>
    `).join('');
  }

  if (hospWrap && req32) {
    const hospitalsHtml = (req32.hospitals_by_6_groups || []).map((h) => {
      const mPhone = String(h.phone || '').match(/0\d{1,2}[-\s]?\d{3}[-\s]?\d{4}/);
      const firstTel = mPhone ? mPhone[0].replace(/[^0-9]/g, '') : '';
      return `
        <div class="fr-mini-card" data-fr-search="${escapeHtml(h.name)} ${escapeHtml(h.district_group)} ${escapeHtml(h.phone)}">
          <strong>🏥 ${escapeHtml(h.name)}</strong>
          <div class="citation-line">${escapeHtml(h.district_group)} | โทร: <strong>${escapeHtml(h.phone)}</strong>${firstTel ? ` <a class="ics-dial-btn" href="tel:${firstTel}" style="margin-left:4px;">📞 โทร</a>` : ''}</div>
          <div class="citation-line">${escapeHtml(h.address)}</div>
        </div>
      `;
    }).join('');

    const sh = req32.bma_temporary_shelter_protocol || {};
    hospWrap.innerHTML = `
      <div class="fr-mini-cards" style="margin-bottom:8px;">${hospitalsHtml}</div>
      <div class="fr-alert-notice" style="background:#fff7ed;border-color:#fdba74;color:#7c2d12;" data-fr-search="ศูนย์พักพิง 3.5 โรงเรียน วัด">
        <strong>มาตรฐานศูนย์พักพิงชั่วคราว กทม. (ขั้นต่ำ ${sh.space_standard_sqm_per_person || 3.5} ตร.ม./คน):</strong>
        ${verificationBadge(sh.verification_status)}
        <div style="margin-top:4px;font-size:0.75rem;">
          <strong>ประเภทอาคาร:</strong> ${escapeHtml((sh.facility_types || []).join(', '))} |
          <strong>ตัวอย่างในอดีต:</strong> ${escapeHtml((sh.examples_from_public_ops || []).join(', '))}
        </div>
        <div style="margin-top:4px;font-size:0.74rem;">${escapeHtml(sh.activation_and_verification_note || '')}</div>
      </div>
    `;
  }
}

function renderCitizenAndCompensation(data) {
  const req51 = data?.cat_5_bkk_public_guidance_and_compensation?.bkk_req_5_1_citizen_sop_and_utilities;
  const req52 = data?.cat_5_bkk_public_guidance_and_compensation?.bkk_req_5_2_bma_and_mof_2568_compensation;

  const phasesGrid = document.getElementById('fr-phases-grid');
  const progressEl = document.getElementById('fr-prep-progress');
  const resetBtn = document.getElementById('fr-reset-prep');
  const utilGrid = document.getElementById('fr-utilities-grid');
  const depthGrid = document.getElementById('fr-road-depths-grid');
  const reliefWrap = document.getElementById('fr-relief-wrap');

  const sop = req51?.pre_during_post_citizen_checklist || {};
  const items = [
    ...(sop.pre_flood || []).map((t, i) => ({ id: `bkk_pre_${i}`, phase: 'pre', text: t })),
    ...(sop.during_flood || []).map((t, i) => ({ id: `bkk_dur_${i}`, phase: 'during', text: t })),
    ...(sop.post_flood || []).map((t, i) => ({ id: `bkk_post_${i}`, phase: 'post', text: t }))
  ];

  let checked = new Set();
  try {
    const raw = localStorage.getItem(CITIZEN_STORAGE_KEY);
    if (raw) checked = new Set(JSON.parse(raw));
  } catch { /* ignore */ }

  function save() {
    try { localStorage.setItem(CITIZEN_STORAGE_KEY, JSON.stringify([...checked])); } catch { /* ignore */ }
  }

  function drawChecklist() {
    const phasesMeta = [
      { key: 'pre', title: 'ก่อนน้ำท่วม (เตรียมพร้อม กทม.)', color: '#0284c7' },
      { key: 'during', title: 'ระหว่างน้ำท่วม (ปลอดภัย/ไฟฟ้า/แจ้งเหตุ 1555)', color: '#ea580c' },
      { key: 'post', title: 'หลังน้ำลด (หลักฐาน & เยียวยา 30 วัน)', color: '#16a34a' }
    ];
    if (phasesGrid) {
      phasesGrid.innerHTML = phasesMeta.map((pm) => {
        const list = items.filter((it) => it.phase === pm.key);
        const rows = list.map((it) => `
          <label class="checklist-item" data-fr-search="${escapeHtml(it.text)}">
            <input type="checkbox" data-cit-id="${it.id}" ${checked.has(it.id) ? 'checked' : ''} />
            <span>${escapeHtml(it.text)}</span>
          </label>
        `).join('');
        return `
          <div class="fr-phase-card" style="border-top:4px solid ${pm.color};">
            <h3>${pm.title}</h3>
            <div class="checklist-group">${rows}</div>
          </div>
        `;
      }).join('');

      phasesGrid.querySelectorAll('[data-cit-id]').forEach((cb) => {
        cb.addEventListener('change', (e) => {
          const id = e.target.getAttribute('data-cit-id');
          if (e.target.checked) checked.add(id);
          else checked.delete(id);
          save();
          updateProgress();
        });
      });
    }
    updateProgress();
  }

  function updateProgress() {
    if (!progressEl) return;
    const total = items.length || 1;
    const done = checked.size;
    progressEl.textContent = `ความคืบหน้าเตรียมพร้อมภาคประชาชน: เสร็จแล้ว ${done} / ${total} ข้อ (${Math.round((done / total) * 100)}%)`;
  }

  resetBtn?.addEventListener('click', () => {
    checked.clear();
    save();
    drawChecklist();
  });
  drawChecklist();

  if (utilGrid && req51) {
    const meaItems = (req51.mea_1130_flood_electrical_safety_rules || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('');
    const mwaItems = (req51.mwa_1125_water_sanitation_rules || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('');
    utilGrid.innerHTML = `
      <div class="ref-item-card" style="border-left:4px solid #f59e0b;" data-fr-search="MEA 1130 ไฟฟ้า การไฟฟ้านครหลวง">
        <div class="ref-item-head"><span class="ref-item-title">⚡ การไฟฟ้านครหลวง (MEA สายด่วน 1130)</span><span class="badge-verified">24 ชม.</span></div>
        <ul class="gov-list" style="margin:4px 0 0;font-size:0.75rem;">${meaItems}</ul>
      </div>
      <div class="ref-item-card" style="border-left:4px solid #0284c7;" data-fr-search="MWA 1125 ประปา การประปานครหลวง">
        <div class="ref-item-head"><span class="ref-item-title">💧 การประปานครหลวง (MWA สายด่วน 1125)</span><span class="badge-verified">24 ชม.</span></div>
        <ul class="gov-list" style="margin:4px 0 0;font-size:0.75rem;">${mwaItems}</ul>
      </div>
    `;
  }

  if (depthGrid && req51?.road_water_depth_4_tiers_cm) {
    const tierColors = ['#16a34a', '#ca8a04', '#ea580c', '#dc2626'];
    depthGrid.innerHTML = req51.road_water_depth_4_tiers_cm.map((t, idx) => `
      <div class="fr-depth-card" style="border-top:4px solid ${tierColors[idx] || '#0284c7'};" data-fr-search="${escapeHtml(t.depth_cm)} ${escapeHtml(t.guidance)} BTS MRT เรือ">
        <div class="fr-depth-range" style="color:${tierColors[idx] || '#0f172a'};">${escapeHtml(t.depth_cm)}</div>
        <div style="font-size:0.75rem;">${escapeHtml(t.guidance)}</div>
      </div>
    `).join('');
  }

  if (reliefWrap && req52) {
    const bmaReg = req52.bma_disaster_relief_regulations || {};
    const cab = req52.cabinet_resolution_relief_rate || {};
    const mof = req52.mof_regulation_2568_housing_repair_limit || {};
    const steps = req52.required_documents_and_district_office_submission_steps || {};

    reliefWrap.innerHTML = `
      <div class="fr-two-col" data-fr-search="9000 88600 claim.bangkok.go.th ทางรัฐ ข้อบัญญัติ กทม">
        <div class="fr-mini-card" style="border-left:4px solid #16a34a;">
          <strong>1. เงินเยียวยามติ ครม. &amp; ค่าซ่อมบ้านตามข้อบัญญัติ กทม./กค. 2568</strong>
          <ul class="gov-list" style="margin:4px 0 0;font-size:0.75rem;">
            <li><strong>เงินดำรงชีพ (มติ ครม.):</strong> ${escapeHtml(cab.amount_thb || '9,000 บาท/ครัวเรือน')} (${escapeHtml(cab.portal || 'ทางรัฐ')})</li>
            <li><strong>ค่าซ่อมบ้าน กทม. (ฉบับที่ 6 พ.ศ. 2567):</strong> ${escapeHtml(bmaReg.housing_repair_limit_thb || 'ไม่เกิน 88,600 บาท/หลัง')}</li>
            <li><strong>ระเบียบกระทรวงการคลัง 2568:</strong> ${escapeHtml(mof.repair_cap_thb || 'ไม่เกิน 88,600 บาท/หลัง')} | ค่าเช่าบ้าน: ${escapeHtml(bmaReg.temporary_rent_and_other_grants || '')}</li>
            <li style="color:#15803d;"><strong>หมายเหตุ:</strong> ${escapeHtml(bmaReg.note_no_police_report || 'ไม่ต้องใช้ใบแจ้งความ')}</li>
          </ul>
        </div>
        <div class="fr-mini-card" style="border-left:4px solid #0284c7;">
          <strong>2. ขั้นตอนและเอกสารยื่นคำร้องต่อสำนักงานเขต (ภายใน 30 วัน)</strong>
          <div style="font-size:0.75rem;margin-top:4px;"><strong>ช่องทาง:</strong> ${escapeHtml(steps.bma_portal || 'claim.bangkok.go.th / สำนักงานเขต / ทางรัฐ')}</div>
          <div style="font-size:0.75rem;margin-top:4px;"><strong>เอกสาร:</strong> ${escapeHtml(Array.isArray(steps.documents) ? steps.documents.join(' • ') : JSON.stringify(steps.documents || ''))}</div>
        </div>
      </div>
    `;
  }
}

function renderHotlinesAnd50Districts(data) {
  const centralGrid = document.getElementById('fr-central-hotlines-grid');
  const distTbody = document.getElementById('fr-districts-tbody');
  const distSearchEl = document.getElementById('fr-district-search');
  const badgeEl = document.getElementById('fr-summary-badge');

  const dir = data?.cat_4_bkk_50_districts_and_hotlines?.bkk_req_4_1_verified_bma_directory || {};
  const central = dir.central_hotlines || [];
  const districts = dir['50_districts_contact_list'] || [];

  if (badgeEl) {
    badgeEl.textContent = `${districts.length} เขต • 16 ชุมชนนอกคันฯ • 6 อุโมงค์`;
  }

  if (centralGrid) {
    centralGrid.innerHTML = central.map((h) => {
      const telClean = String(h.phone || '').split('/')[0].replace(/[^0-9]/g, '');
      return `
        <div class="ref-item-card" data-fr-search="${escapeHtml(h.agency)} ${escapeHtml(h.phone)}">
          <div class="ref-item-head">
            <span class="ref-item-title">${escapeHtml(h.agency)}</span>
            <span class="badge-verified">24 ชม. / ทางการ</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;margin-top:6px;">
            ${telClean ? `<a class="ics-dial-btn" href="tel:${telClean}">📞 ${escapeHtml(h.phone)}</a>` : `<strong>${escapeHtml(h.phone)}</strong>`}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderDistRows(filterText = '') {
    if (!distTbody) return;
    const q = filterText.trim().toLowerCase();
    const filtered = districts.filter((d) => {
      if (!q) return true;
      const gLabel = GROUP_LABELS_TH[d.zone_group] || d.zone_group || '';
      return `${d.district} ${gLabel} ${d.phone}`.toLowerCase().includes(q);
    });
    distTbody.innerHTML = filtered.map((d) => {
      const tel = String(d.phone || '').split('/')[0].replace(/[^0-9]/g, '');
      return `
        <tr data-fr-search="${escapeHtml(d.district)} ${escapeHtml(d.zone_group)} ${escapeHtml(d.phone)}">
          <td><strong>เขต${escapeHtml(d.district)}</strong></td>
          <td>${escapeHtml(GROUP_LABELS_TH[d.zone_group] || d.zone_group)}</td>
          <td><a class="ics-dial-btn" href="tel:${tel}">📞 ${escapeHtml(d.phone)}</a></td>
          <td>${verificationBadge(d.verification_status)}</td>
        </tr>
      `;
    }).join('');
  }

  distSearchEl?.addEventListener('input', (e) => renderDistRows(e.target.value));
  renderDistRows('');
}

function initPageFilters() {
  const searchEl = document.getElementById('fr-search-input');
  const catBtns = Array.from(document.querySelectorAll('[data-fr-cat]'));
  const sections = Array.from(document.querySelectorAll('[data-fr-section]'));
  let activeCat = 'all';

  function apply() {
    const q = (searchEl?.value || '').trim().toLowerCase();
    for (const sec of sections) {
      const secCat = sec.getAttribute('data-fr-section');
      const catMatch = activeCat === 'all' || activeCat === secCat;
      if (!catMatch) {
        sec.style.display = 'none';
        continue;
      }
      const items = Array.from(sec.querySelectorAll('[data-fr-search]'));
      if (!q || items.length === 0) {
        sec.style.display = 'block';
        items.forEach((it) => { it.style.display = ''; });
        continue;
      }
      let any = false;
      for (const it of items) {
        const hay = `${it.getAttribute('data-fr-search') || ''} ${it.textContent || ''}`.toLowerCase();
        const show = hay.includes(q);
        it.style.display = show ? '' : 'none';
        if (show) any = true;
      }
      sec.style.display = any ? 'block' : 'none';
    }
  }

  catBtns.forEach((b) => {
    b.addEventListener('click', () => {
      activeCat = b.getAttribute('data-fr-cat') || 'all';
      catBtns.forEach((x) => x.classList.toggle('active', x === b));
      apply();
    });
  });
  searchEl?.addEventListener('input', apply);
}

async function initFloodResponseApp() {
  initDatumConverter();
  try {
    const data = await loadJson('./data/flood_response_operational_data.json');
    renderTelemetrySection(data);
    renderEmbankmentsAndTunnels(data);
    renderRoadsHospitalsShelters(data);
    renderCitizenAndCompensation(data);
    renderHotlinesAnd50Districts(data);
  } catch (err) {
    console.error('Could not load flood_response_operational_data.json:', err);
  }
  initPageFilters();
}

initFloodResponseApp();
