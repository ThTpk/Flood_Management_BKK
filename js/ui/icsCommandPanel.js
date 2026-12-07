/**
 * icsCommandPanel.js
 * แถบ Worst-Signal Escalation 4 สัญญาณ (ฝน กทม., L_R 14 คลอง, น้ำเหนือ C.29A/เจ้าพระยา, DEM ม.รทก.),
 * คำอธิบาย AEP = 1/T + ข้อควรระวัง 5 ประการ + ลิงก์สด 6 แหล่ง
 * และแท็บ "บัญชาการ ICS" (Checklist 6 บทบาทใน bkk_ics_ops_state_v1, SOP 3 แนวเสี่ยง, ทรัพยากร 6 กลุ่มเขต/ศูนย์พักพิง, SitRep/CBS/ประกาศ, สายด่วน กทม.)
 */

import {
  TIDE_DOWNSTREAM_OPTIONS,
  ROAD_STATUS_META,
  computeAnnualExceedanceProbability,
  buildSitRepText,
  buildCbsRequestText,
  buildCitizenAlertText
} from '../models/icsEscalation.js';

const ICS_ROLE_LABELS = [
  { key: 'incident_commander', title_th: '1. ผู้บัญชาการเหตุการณ์ (IC — ผู้ว่าราชการกรุงเทพมหานคร)' },
  { key: 'command_staff_pio_safety_liaison', title_th: '2. ฝ่ายอำนวยการ (PIO / Safety / LNO ประสาน ชป.-กทม.-กฟน.-ปภ.)' },
  { key: 'operations_section', title_th: '3. ส่วนปฏิบัติการ (Operations — สนน. / สปภ. 199 / สำนักงานเขต)' },
  { key: 'planning_gis_section', title_th: '4. ส่วนวางแผนและข้อมูล GIS (Planning & เรดาร์/โทรมาตร กทม.)' },
  { key: 'logistics_section', title_th: '5. ส่วนส่งกำลังบำรุง (Logistics — เครื่องสูบน้ำ / กระสอบทราย / พักพิง)' },
  { key: 'finance_admin_relief_section', title_th: '6. ส่วนการเงินและเยียวยา (Finance — ปภ./กทม./คลัง)' }
];

const SITE_SOP_DETAILS = {
  bkk_zone_chao_phraya_gap: {
    mechanism_th: 'แนวป้องกันริมแม่น้ำเจ้าพระยา (80 กม. ระดับ +2.80 ถึง +3.50 ม.รทก.) ยังมีจุดฟันหลอและ 16 ชุมชนนอกคันกั้นน้ำ เสี่ยงล้นเมื่อ C.29A >2,500 cms ทับซ้อนน้ำทะเลหนุน',
    sop_th: 'ตรวจกระสอบทรายแนวฟันหลอครบ 100%, เปิด ปตร./สถานีสูบน้ำริมเจ้าพระยาตามจังหวะน้ำลง, แจ้งเตือนล่วงหน้า 16 ชุมชนนอกคันกั้นน้ำ (ดุสิต พระนคร บางคอแหลม คลองสาน บางกอกน้อย)'
  },
  bkk_zone_east_saen_saeb_sukhumvit: {
    mechanism_th: 'คลองแสนแสบ (46.8 กม.) เชื่อมต่ออุโมงค์พระราม 9 (60 cms), มักกะสัน (45 cms) และสถานีสูบน้ำพระโขนง (173 cms) รับน้ำโซนวัฒนา–ห้วยขวาง–มีนบุรี–ลาดกระบัง',
    sop_th: 'เร่งพร่องน้ำคลองแสนแสบ–ลาดพร้าว–ประเวศบุรีรมย์ก่อนฝน, เดินเครื่องอุโมงค์พระราม 9 และสถานีพระโขนงเต็มกำลัง, ตั้งหน่วยสูบน้ำเคลื่อนที่จุดอ่อน ถ.สุขุมวิท–รามคำแหง–รัชดาภิเษก'
  },
  bkk_zone_north_lat_phrao_vibhavadi: {
    mechanism_th: 'แนวคลองเปรมประชากร (39.9 กม.)–คลองลาดพร้าว–คลองบางซื่อ เชื่อมอุโมงค์คลองบางซื่อ (60 cms) มักเกิดน้ำท่วมผิวจราจรถ.แจ้งวัฒนะ–งามวงศ์วาน–วิภาวดีรังสิตเมื่อฝน >60 มม./ชม.',
    sop_th: 'เปิดทางน้ำลงอุโมงค์บางซื่อเต็มกำลัง, ลอกตะแกรง ถ.วิภาวดี–แจ้งวัฒนะ–พหลโยธิน, ประสาน บก.จร. (1197) ตั้งจุดกลับรถหนีน้ำและส่งรถยกสูงรับส่งผู้โดยสาร'
  }
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyTextWithFeedback(btnEl, text) {
  try {
    await navigator.clipboard.writeText(text);
    const old = btnEl.textContent;
    btnEl.textContent = '✓ คัดลอกแล้ว';
    setTimeout(() => { btnEl.textContent = old; }, 1400);
  } catch {
    btnEl.textContent = 'คัดลอกไม่สำเร็จ (โปรดเลือกข้อความ)';
  }
}

export function renderAepBadgeHint(aepHintEl, returnPeriodYears) {
  if (!aepHintEl) return;
  const aep = computeAnnualExceedanceProbability(returnPeriodYears);
  aepHintEl.innerHTML = `<strong>AEP = 1/${aep.returnPeriodYears}:</strong> ${aep.label_th} — ${aep.explanation_th}`;
}

export function renderIcsEscalationStrip(stripEl, { escalation, opsState, specData, returnPeriodYears, onTideChange }) {
  if (!stripEl || !escalation) return;

  const lm = escalation.levelMeta;
  const aep = computeAnnualExceedanceProbability(returnPeriodYears);

  const signalChips = escalation.signalLevels.map((s) => {
    const icon = ['🟢', '🟡', '🟠', '🔴'][s.level];
    const trigStyle = s.isPrimaryTrigger ? 'outline:2px solid #0f172a;font-weight:700;' : '';
    return `
      <span class="ics-sig-chip" style="background:${s.badgeBg};color:${s.badgeText};border:1px solid ${s.color};${trigStyle}" title="${escapeHtml(s.reason_th)}">
        ${icon} ${escapeHtml(s.name_th.split(' (')[0])}: <strong>${escapeHtml(s.valueText)}</strong>${s.isPrimaryTrigger ? ' ★' : ''}
      </span>
    `;
  }).join('');

  const tideOpts = TIDE_DOWNSTREAM_OPTIONS.map((opt) =>
    `<option value="${opt.level}" ${Number(opsState.chao_phraya_tide_level) === opt.level ? 'selected' : ''}>${opt.level}: ${opt.short_th}</option>`
  ).join('');

  const liveLinksHtml = (specData?.live_verification_links || []).map((lk) => `
    <a class="ics-live-link" href="${escapeHtml(lk.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(lk.purpose_th)}">🔗 ${escapeHtml(lk.name_th.split(' (')[0])}</a>
  `).join('');

  const cpWarnBanner = escalation.commandPostWarning.needsRelocationWarning
    ? `<span class="ics-cp-alert">⚠️ ${escapeHtml(escalation.commandPostWarning.message_th)}</span>`
    : '';

  stripEl.innerHTML = `
    <div class="ics-strip-row">
      <div class="ics-strip-main">
        <span class="ics-level-pill" style="background:${lm.color};">ICS ${escapeHtml(lm.label_th)}</span>
        <span class="ics-trigger-text"><strong>สัญญาณจุดชนวน (Worst-Signal):</strong> ${escapeHtml(escalation.primaryTriggerReason)}</span>
        ${cpWarnBanner}
      </div>
      <div class="ics-strip-controls">
        <label class="ics-res-label">น้ำเหนือ C.29A &amp; เจ้าพระยา:
          <select id="ics-tide-select">${tideOpts}</select>
        </label>
        <span class="ics-aep-pill" title="${escapeHtml(aep.explanation_th)}">${escapeHtml(aep.label_th)}</span>
      </div>
    </div>
    <div class="ics-strip-subrow">
      <div class="ics-signals-bar">${signalChips}</div>
      <details class="ics-links-details">
        <summary>🔎 ตรวจข้อมูลสด กทม. (6 แหล่ง) &amp; ข้อควรระวัง 5 ประการ</summary>
        <div class="ics-links-popover">
          <div class="ics-live-links-row">${liveLinksHtml}</div>
          <div class="ics-caution-grid">
            <div><strong>ขอบเขต What-if vs พยากรณ์จริง:</strong> ผลจำลองในเว็บใช้โครงข่ายคลอง/อุโมงค์ กทม. + IDF กรุงเทพฯ (WMO 48455) เพื่อวางแผนล่วงหน้า <u>ไม่ใช่พยากรณ์อากาศจริง</u> — โปรดเทียบศูนย์ป้องกันน้ำท่วม กทม. (dds.bangkok.go.th) / สสน. / กรมชลประทาน ก่อนสั่งการ</div>
            <ul class="gov-list" style="margin:4px 0 0;">
              <li><strong>1. AEP = 1/T:</strong> ฝนรอบ 100 ปีมีโอกาสเกิด 1%/ปี ในทุกๆ ปี ไม่ใช่รอครบ 100 ปี</li>
              <li><strong>2. เกณฑ์ ม.รทก. vs คันกั้นน้ำ:</strong> กทม. มีคันกั้นน้ำเจ้าพระยายาว 80 กม. (+2.80 ถึง +3.50 ม.รทก.) ป้องกันเมืองชั้นใน จุดเสี่ยงแรกคือ <strong>16 ชุมชนนอกคันกั้นน้ำและแนวฟันหลอ</strong></li>
              <li><strong>3. กำลังสูบและอุโมงค์ยักษ์:</strong> ระบบอุโมงค์ยักษ์หลัก (พระราม 9, บางซื่อ, บึงหนองบอน, มักกะสัน, ทวีวัฒนา, คลองแสนแสบ) และสถานีสูบน้ำพระโขนง (173 m³/s) ใช้ควบคุมน้ำท่วม Polder กรุงเทพฯ</li>
              <li><strong>4. ศูนย์พักพิงชั่วคราว กทม.:</strong> สถานที่อ้างอิงต้องผ่านการตรวจรับรอง 5 ข้อหน้างานโดยสำนักงานเขตก่อนประกาศเปิดใช้งาน</li>
              <li><strong>5. ความปลอดภัยปฏิบัติการ &amp; จราจร:</strong> แจ้งน้ำท่วม 1555 / @traffyfondue | สปภ. 199 | ฉุกเฉิน 1669 | จราจร 1197 | ไฟฟ้า MEA 1130 | ประปา MWA 1125</li>
            </ul>
          </div>
        </div>
      </details>
    </div>
  `;

  const tideSel = stripEl.querySelector('#ics-tide-select');
  if (tideSel && typeof onTideChange === 'function') {
    tideSel.addEventListener('change', (e) => {
      onTideChange(Number(e.target.value));
    });
  }
}

export function renderIcsCommandPanel(panelEl, context) {
  if (!panelEl || !context?.escalation || !context?.matrixData || !context?.specData) return;

  const {
    escalation,
    opsState,
    specData,
    matrixData,
    simState,
    rain24hMm,
    waterLevelMsl,
    activeReportType = 'sitrep',
    onOpsStateChange,
    onResetOpsState,
    onFocusLocation,
    onSwitchReportType
  } = context;

  const activeLevelObj = matrixData.incident_levels.find((l) => l.level_number === escalation.finalLevel)
    || matrixData.incident_levels[0];

  let totalTasks = 0;
  let doneTasks = 0;
  const rolesHtml = ICS_ROLE_LABELS.map(({ key, title_th }) => {
    const tasks = activeLevelObj.action_checklist_by_ics_role?.[key] || [];
    if (tasks.length === 0) return '';
    const itemsHtml = tasks.map((text, idx) => {
      const taskKey = `lvl${activeLevelObj.level_number}_${key}_${idx}`;
      const rec = opsState.checked_ics_tasks?.[taskKey];
      const isChecked = Boolean(rec?.checked);
      totalTasks += 1;
      if (isChecked) doneTasks += 1;
      const timeBadge = isChecked && rec?.checked_at
        ? `<span class="ics-checked-time">(${escapeHtml(rec.checked_at)})</span>`
        : '';
      return `
        <label class="checklist-item">
          <input type="checkbox" data-ics-task="${taskKey}" ${isChecked ? 'checked' : ''} />
          <span>${escapeHtml(text)} ${timeBadge}</span>
        </label>
      `;
    }).join('');
    return `
      <div class="ics-role-block">
        <div class="ics-role-title">${escapeHtml(title_th)}</div>
        <div class="checklist-group">${itemsHtml}</div>
      </div>
    `;
  }).join('');

  const opLayers = specData.gis_operational_layers || [];
  const roadFeatures = opLayers.find((l) => l.layer_id === 'ics_road_crossings')?.features || [];

  const sopCardsHtml = roadFeatures.map((rd) => {
    const currentStatus = opsState.road_statuses?.[rd.id] || rd.default_status || 'OPEN';
    const rMeta = ROAD_STATUS_META[currentStatus] || ROAD_STATUS_META.OPEN;
    const sopMeta = SITE_SOP_DETAILS[rd.id] || {};
    const statusBtns = ['OPEN', 'CAUTION_SMALL_CARS', 'DETOUR_CLOSED'].map((stKey) => {
      const m = ROAD_STATUS_META[stKey];
      const active = currentStatus === stKey;
      return `<button type="button" class="ics-road-btn ${active ? 'active' : ''}" style="${active ? `background:${m.color};border-color:${m.color};color:#fff;` : ''}" data-road-id="${rd.id}" data-road-status="${stKey}">${escapeHtml(m.short_th)}</button>`;
    }).join('');

    return `
      <div class="village-card" style="border-left:4px solid ${rMeta.color}">
        <div class="village-card-top">
          <span class="village-name">${escapeHtml(rd.name_th)}</span>
          <button type="button" class="preset-btn focus-water-btn" data-ics-zoom-lat="${rd.lat}" data-ics-zoom-lon="${rd.lon}" data-ics-zoom-label="${escapeHtml(rd.name_th)}">🔍 ซูมจุดนี้</button>
        </div>
        <div class="citation-line">${escapeHtml(rd.district_group || '')} | ${escapeHtml(rd.road_agency || 'สนน.กทม. / บก.จร. 1197')}</div>
        <div class="muted" style="font-size:0.71rem;margin-top:3px;"><strong>SOP:</strong> ${escapeHtml(sopMeta.sop_th || sopMeta.mechanism_th || '')}</div>
        <div class="ics-road-btn-row">${statusBtns}</div>
      </div>
    `;
  }).join('');

  const groupSeeds = opLayers.find((l) => l.layer_id === 'ics_pump_sandbag_deployments')?.seed_zones || [];
  const resourceRowsHtml = groupSeeds.map((pz) => {
    const r = opsState.resources_by_group?.[pz.zone_id] || {};
    return `
      <tr>
        <td>
          <strong>${escapeHtml(pz.name_th.split(' (')[0])}</strong>
          <div class="citation-line">${r.is_user_verified_inventory ? '<span class="badge-verified">ตรวจนับจริง</span>' : '<span class="badge-demo">ค่าตั้งต้นปรับได้</span>'}</div>
        </td>
        <td>
          <input type="number" class="ics-num-in" min="0" max="200" step="1" data-res-group="${pz.zone_id}" data-res-field="pumps_count" value="${r.pumps_count || 0}" title="จำนวนเครื่องสูบน้ำเสริม" /> เครื่อง
          <input type="number" class="ics-num-in" min="0" max="500" step="0.5" data-res-group="${pz.zone_id}" data-res-field="total_pump_cms" value="${Number(r.total_pump_cms || 0).toFixed(1)}" title="กำลังสูบเสริม (m³/s)" /> m³/s
          <select class="ics-sel-in" data-res-group="${pz.zone_id}" data-res-field="pump_status">
            <option value="STANDBY" ${r.pump_status === 'STANDBY' ? 'selected' : ''}>STANDBY</option>
            <option value="RUNNING" ${r.pump_status === 'RUNNING' ? 'selected' : ''}>RUNNING</option>
            <option value="FAULT" ${r.pump_status === 'FAULT' ? 'selected' : ''}>FAULT</option>
          </select>
        </td>
        <td>
          <input type="number" class="ics-num-in" min="0" step="100" data-res-group="${pz.zone_id}" data-res-field="sandbags_deployed" value="${r.sandbags_deployed || 0}" title="กระสอบทราย" /> ใบ
          <div>
            เรือ <input type="number" class="ics-num-in" style="width:40px;" min="0" data-res-group="${pz.zone_id}" data-res-field="boats_count" value="${r.boats_count || 0}" />
            รถ <input type="number" class="ics-num-in" style="width:40px;" min="0" data-res-group="${pz.zone_id}" data-res-field="trucks_count" value="${r.trucks_count || 0}" />
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const shelterDef = opLayers.find((l) => l.layer_id === 'ics_shelter_candidates');
  const checks5Labels = shelterDef?.verification_checklist_5 || [];
  const candidateShelters = [
    ...(shelterDef?.features || []),
    ...(opsState.custom_shelters || []).map((cs) => ({ ...cs, isCustom: true }))
  ];

  const sheltersHtml = candidateShelters.map((sh) => {
    const st = sh.isCustom ? sh : (opsState.shelters?.[sh.id] || {});
    const verified = Boolean(st.verified_by_bma);
    const checks = Array.isArray(st.checklist_5) ? st.checklist_5 : [false, false, false, false, false];
    const checksHtml = !sh.isCustom
      ? checks5Labels.map((lbl, i) => `
          <label class="ics-check-mini">
            <input type="checkbox" data-shelter-check-id="${sh.id}" data-shelter-check-idx="${i}" ${checks[i] ? 'checked' : ''} />
            <span>${escapeHtml(lbl)}</span>
          </label>
        `).join('')
      : '';

    return `
      <div class="village-card" style="border-left:4px solid ${verified ? '#16a34a' : '#f59e0b'}">
        <div class="village-card-top">
          <span class="village-name">${escapeHtml(sh.name_th)} (${escapeHtml(sh.district_name || sh.district_group || 'กทม.')})</span>
          ${sh.lat && sh.lon ? `<button type="button" class="preset-btn focus-water-btn" data-ics-zoom-lat="${sh.lat}" data-ics-zoom-lon="${sh.lon}" data-ics-zoom-label="${escapeHtml(sh.name_th)}">🔍 ดู</button>` : ''}
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0;">
          <label class="ics-verify-toggle">
            <input type="checkbox" data-shelter-verify="${sh.id}" data-is-custom="${sh.isCustom ? '1' : '0'}" ${verified ? 'checked' : ''} />
            ${verified ? '<span class="badge-verified">กทม. รับรองแล้ว (พร้อมเปิด)</span>' : '<span class="badge-demo">รอสำนักงานเขตรับรอง</span>'}
          </label>
          <span style="font-size:0.71rem;">รับได้ <input type="number" class="ics-num-in" min="0" data-shelter-field="capacity_people" data-shelter-id="${sh.id}" data-is-custom="${sh.isCustom ? '1' : '0'}" value="${st.capacity_people || 0}" /> | พัก <input type="number" class="ics-num-in" min="0" data-shelter-field="current_evacuees" data-shelter-id="${sh.id}" data-is-custom="${sh.isCustom ? '1' : '0'}" value="${st.current_evacuees || 0}" /> คน</span>
        </div>
        ${checksHtml ? `<details class="sources-details" style="margin-top:4px;padding:4px 6px;"><summary style="font-size:0.71rem;">เกณฑ์ตรวจรับรองหน้างาน 5 ข้อ (${checks.filter(Boolean).length}/5)</summary><div style="margin-top:4px;">${checksHtml}</div></details>` : ''}
      </div>
    `;
  }).join('');

  const reportState = {
    escalation,
    rain24hMm,
    rain1hMm: simState?.rainfall?.intensityMmHr || 0,
    waterLevelMsl,
    canalCapacities: simState?.canalCapacities,
    opsState,
    specData,
    simState
  };
  let generatedReportText = '';
  let reportFileName = 'bkk_sitrep.md';
  if (activeReportType === 'cbs') {
    generatedReportText = buildCbsRequestText(reportState);
    reportFileName = 'bkk_cbs_1784_request.txt';
  } else if (activeReportType === 'citizen') {
    generatedReportText = buildCitizenAlertText(reportState);
    reportFileName = 'bkk_citizen_alert.txt';
  } else {
    generatedReportText = buildSitRepText(reportState);
    reportFileName = 'bkk_sitrep.md';
  }

  const contactsRowsHtml = (matrixData.interagency_contacts || []).map((c) => {
    const firstPhone = c.phone ? c.phone.split('/')[0].trim().replace(/[^0-9]/g, '') : '';
    const dialBtn = firstPhone
      ? `<a class="ics-dial-btn" href="tel:${firstPhone}">📞 ${escapeHtml(c.phone)}</a> <button type="button" class="preset-btn focus-water-btn" data-copy-text="${escapeHtml(c.phone)}">คัดลอก</button>`
      : `<span class="muted" style="font-size:0.68rem;">ประสานศูนย์ กทม. 1555</span>`;
    return `
      <tr>
        <td><strong>${escapeHtml(c.agency_th)}</strong><div class="citation-line">${escapeHtml(c.role_th)}</div></td>
        <td>${dialBtn}${c.url ? `<div class="citation-line"><a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.url)}</a></div>` : ''}</td>
      </tr>
    `;
  }).join('');

  const pctDone = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  panelEl.innerHTML = `
    <div class="gov-section" style="border-left:4px solid ${escalation.levelMeta.color};">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <h3 style="margin:0;">1. Checklist สั่งการ ICS 6 บทบาท กทม. (${escapeHtml(escalation.levelMeta.label_th)})</h3>
        <button id="btn-ics-clear-checks" class="preset-btn focus-water-btn" type="button">ล้างติ๊กเหตุการณ์นี้</button>
      </div>
      <div class="citation-line">${escapeHtml(activeLevelObj.ics_posture)} | <strong>ปภ.:</strong> ${escapeHtml(activeLevelObj.ddpm_statutory_level)}</div>
      <div class="ics-progress-wrap">
        <div class="ics-progress-bar"><div class="ics-progress-fill" style="width:${pctDone}%;background:${escalation.levelMeta.color};"></div></div>
        <span style="font-size:0.72rem;font-weight:700;">เสร็จแล้ว ${doneTasks} / ${totalTasks} ข้อ (${pctDone}%)</span>
      </div>
      <div>${rolesHtml}</div>
    </div>

    <div class="gov-section">
      <h3>2. SOP แนวเสี่ยงหลัก กทม. &amp; สถานะเส้นทาง (localStorage)</h3>
      <div class="village-list">${sopCardsHtml}</div>
    </div>

    <div class="gov-section">
      <h3>3. ทรัพยากร 6 กลุ่มเขต (สูบน้ำ–กระสอบทราย) &amp; ศูนย์พักพิง กทม.</h3>
      <div class="citation-line" style="margin-bottom:6px;color:#92400e;"><strong>หมายเหตุความโปร่งใส:</strong> ค่าเริ่มต้นเป็นช่องกรอกปรับได้สำหรับสำนักงานเขตและ 6 กลุ่มเขต กรุงเทพมหานคร (ระบบโครงข่ายหลัก กทม. มีอุโมงค์ระบายน้ำ 6 แห่งและสถานีสูบน้ำพระโขนง 173 m³/s)</div>
      <table class="gantt-table" style="margin-bottom:8px;">
        <thead><tr><th>กลุ่มเขต กทม.</th><th>เครื่องสูบน้ำเสริม &amp; สถานะ</th><th>กระสอบ / เรือ / รถ</th></tr></thead>
        <tbody>${resourceRowsHtml}</tbody>
      </table>
      <div class="village-list">${sheltersHtml}</div>
      <div class="ics-add-shelter-box">
        <div style="font-size:0.74rem;font-weight:700;margin-bottom:4px;">+ เพิ่มจุดพักพิงสำรองประจำเขต</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <input id="ics-new-shelter-name" type="text" placeholder="ชื่อโรงเรียน กทม./ศูนย์กีฬา/วัด" style="flex:1;min-width:120px;padding:3px 6px;font-size:0.74rem;" />
          <input id="ics-new-shelter-district" type="text" placeholder="เขต (เช่น ดินแดง)" style="width:90px;padding:3px 5px;font-size:0.74rem;" />
          <input id="ics-new-shelter-cap" type="number" min="0" value="200" style="width:60px;padding:3px;font-size:0.74rem;" title="ความจุ (คน)" />
          <button id="btn-ics-add-shelter" class="preset-btn" type="button">+ เพิ่ม</button>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
        <button id="btn-ics-export-json" class="preset-btn" type="button">⬇ Export JSON Snapshot</button>
        <label class="preset-btn" style="cursor:pointer;">⬆ Import JSON <input id="input-ics-import-json" type="file" accept=".json,application/json" style="display:none;" /></label>
        <button id="btn-ics-reset-all" class="preset-btn" type="button" style="background:#fee2e2;color:#991b1b;border-color:#fca5a5;">↺ รีเซ็ตค่าเริ่มต้น</button>
      </div>
    </div>

    <div class="gov-section">
      <h3>4. ศูนย์สร้างรายงาน &amp; แจ้งเตือนอัตโนมัติ (SitRep / CBS 1784 / ประชาชน)</h3>
      <div class="preset-row" style="margin-bottom:6px;">
        <button type="button" class="preset-btn ${activeReportType === 'sitrep' ? 'active-preset' : ''}" data-ics-report-tab="sitrep">SitRep (กอปภ.กทม.)</button>
        <button type="button" class="preset-btn ${activeReportType === 'cbs' ? 'active-preset' : ''}" data-ics-report-tab="cbs">คำขอ CBS (1784)</button>
        <button type="button" class="preset-btn ${activeReportType === 'citizen' ? 'active-preset' : ''}" data-ics-report-tab="citizen">ประกาศประชาชน 50 เขต</button>
      </div>
      <div style="margin-bottom:6px;">
        <label style="font-size:0.72rem;font-weight:700;">ข้อเสนอ/การขอกำลังสนับสนุนเพิ่มเติม (ใส่ใน SitRep):</label>
        <input id="ics-support-request-input" type="text" value="${escapeHtml(opsState.support_request || '')}" style="width:100%;padding:4px 6px;font-size:0.74rem;border:1px solid #cbd5e1;border-radius:6px;margin-top:2px;" />
      </div>
      <textarea id="ics-report-preview" rows="8" readonly class="ics-report-textarea">${escapeHtml(generatedReportText)}</textarea>
      <div style="display:flex;gap:6px;margin-top:6px;">
        <button id="btn-ics-copy-report" class="preset-btn" type="button">📋 คัดลอกข้อความ</button>
        <button id="btn-ics-download-report" class="preset-btn" type="button">⬇ ดาวน์โหลด (${reportFileName})</button>
      </div>
    </div>

    <div class="gov-section">
      <h3>5. ทำเนียบสายด่วนประสานงานหลัก กทม. (${(matrixData.interagency_contacts || []).length} หน่วยงาน)</h3>
      <table class="gantt-table">
        <thead><tr><th>หน่วยงาน / บทบาท</th><th>เบอร์โทร / ช่องทาง</th></tr></thead>
        <tbody>${contactsRowsHtml}</tbody>
      </table>
    </div>
  `;

  panelEl.querySelectorAll('[data-ics-task]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const k = e.target.getAttribute('data-ics-task');
      const nowStr = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
      onOpsStateChange({
        ...opsState,
        checked_ics_tasks: {
          ...(opsState.checked_ics_tasks || {}),
          [k]: { checked: e.target.checked, checked_at: e.target.checked ? nowStr : '' }
        }
      });
    });
  });

  panelEl.querySelector('#btn-ics-clear-checks')?.addEventListener('click', () => {
    onOpsStateChange({ ...opsState, checked_ics_tasks: {} });
  });

  panelEl.querySelectorAll('[data-road-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rid = btn.getAttribute('data-road-id');
      const st = btn.getAttribute('data-road-status');
      onOpsStateChange({
        ...opsState,
        road_statuses: { ...(opsState.road_statuses || {}), [rid]: st }
      });
    });
  });

  panelEl.querySelectorAll('[data-ics-zoom-lat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lat = Number(btn.getAttribute('data-ics-zoom-lat'));
      const lon = Number(btn.getAttribute('data-ics-zoom-lon'));
      const lbl = btn.getAttribute('data-ics-zoom-label');
      onFocusLocation(lat, lon, 13, lbl);
    });
  });

  panelEl.querySelectorAll('[data-res-group]').forEach((el) => {
    el.addEventListener('change', () => {
      const groupId = el.getAttribute('data-res-group');
      const field = el.getAttribute('data-res-field');
      const val = el.tagName === 'SELECT' ? el.value : Math.max(0, Number(el.value) || 0);
      const prevGroup = opsState.resources_by_group?.[groupId] || {};
      onOpsStateChange({
        ...opsState,
        resources_by_group: {
          ...(opsState.resources_by_group || {}),
          [groupId]: { ...prevGroup, [field]: val, is_user_verified_inventory: true }
        }
      });
    });
  });

  panelEl.querySelectorAll('[data-shelter-check-id]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const shId = cb.getAttribute('data-shelter-check-id');
      const idx = Number(cb.getAttribute('data-shelter-check-idx'));
      const prev = opsState.shelters?.[shId] || { verified_by_bma: false, checklist_5: [false, false, false, false, false] };
      const list = [...(prev.checklist_5 || [false, false, false, false, false])];
      list[idx] = cb.checked;
      onOpsStateChange({
        ...opsState,
        shelters: { ...(opsState.shelters || {}), [shId]: { ...prev, checklist_5: list } }
      });
    });
  });

  panelEl.querySelectorAll('[data-shelter-verify]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const shId = cb.getAttribute('data-shelter-verify');
      const isCustom = cb.getAttribute('data-is-custom') === '1';
      if (isCustom) {
        const nextCustom = (opsState.custom_shelters || []).map((s) =>
          s.id === shId ? { ...s, verified_by_bma: cb.checked } : s
        );
        onOpsStateChange({ ...opsState, custom_shelters: nextCustom });
      } else {
        const prev = opsState.shelters?.[shId] || {};
        onOpsStateChange({
          ...opsState,
          shelters: { ...(opsState.shelters || {}), [shId]: { ...prev, verified_by_bma: cb.checked } }
        });
      }
    });
  });

  panelEl.querySelectorAll('[data-shelter-field]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const shId = inp.getAttribute('data-shelter-id');
      const field = inp.getAttribute('data-shelter-field');
      const isCustom = inp.getAttribute('data-is-custom') === '1';
      const val = Math.max(0, Math.round(Number(inp.value) || 0));
      if (isCustom) {
        const nextCustom = (opsState.custom_shelters || []).map((s) =>
          s.id === shId ? { ...s, [field]: val } : s
        );
        onOpsStateChange({ ...opsState, custom_shelters: nextCustom });
      } else {
        const prev = opsState.shelters?.[shId] || {};
        onOpsStateChange({
          ...opsState,
          shelters: { ...(opsState.shelters || {}), [shId]: { ...prev, [field]: val } }
        });
      }
    });
  });

  panelEl.querySelector('#btn-ics-add-shelter')?.addEventListener('click', () => {
    const name = panelEl.querySelector('#ics-new-shelter-name')?.value?.trim();
    if (!name) return;
    const districtName = panelEl.querySelector('#ics-new-shelter-district')?.value?.trim() || 'กรุงเทพมหานคร';
    const cap = Math.max(0, Number(panelEl.querySelector('#ics-new-shelter-cap')?.value) || 200);
    const newSh = {
      id: `custom_shelter_${Date.now()}`,
      name_th: name,
      district_name: districtName,
      district_group: 'ศูนย์พักพิงเพิ่มเติม',
      lat: null,
      lon: null,
      verified_by_bma: true,
      capacity_people: cap,
      current_evacuees: 0
    };
    onOpsStateChange({
      ...opsState,
      custom_shelters: [...(opsState.custom_shelters || []), newSh]
    });
  });

  panelEl.querySelector('#btn-ics-export-json')?.addEventListener('click', () => {
    downloadTextFile(`bkk_ics_snapshot_${Date.now()}.json`, JSON.stringify(opsState, null, 2), 'application/json;charset=utf-8');
  });

  panelEl.querySelector('#input-ics-import-json')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(String(reader.result));
        if (imported && typeof imported === 'object') onOpsStateChange(imported);
      } catch {
        // Ignore invalid JSON
      }
    };
    reader.readAsText(file);
  });

  panelEl.querySelector('#btn-ics-reset-all')?.addEventListener('click', () => {
    if (typeof onResetOpsState === 'function') onResetOpsState();
  });

  panelEl.querySelectorAll('[data-ics-report-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof onSwitchReportType === 'function') onSwitchReportType(btn.getAttribute('data-ics-report-tab'));
    });
  });

  panelEl.querySelector('#ics-support-request-input')?.addEventListener('change', (e) => {
    onOpsStateChange({ ...opsState, support_request: e.target.value });
  });

  panelEl.querySelector('#btn-ics-copy-report')?.addEventListener('click', (e) => {
    const txt = panelEl.querySelector('#ics-report-preview')?.value || '';
    copyTextWithFeedback(e.target, txt);
  });

  panelEl.querySelector('#btn-ics-download-report')?.addEventListener('click', () => {
    const txt = panelEl.querySelector('#ics-report-preview')?.value || '';
    downloadTextFile(reportFileName, txt);
  });

  panelEl.querySelectorAll('[data-copy-text]').forEach((btn) => {
    btn.addEventListener('click', () => {
      copyTextWithFeedback(btn, btn.getAttribute('data-copy-text'));
    });
  });
}
