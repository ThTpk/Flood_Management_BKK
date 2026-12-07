/**
 * citizenEmergencyView.js
 * หน้าจอโหมดประชาชน (body.citizen-mode) สำหรับประชาชนกรุงเทพมหานคร 50 เขต / 6 กลุ่มเขต
 * 4 การ์ดคำถามหลัก:
 * 1) เขต/กลุ่มเขตของคุณปลอดภัยหรือไม่ (6 กลุ่มเขต × 50 เขต)
 * 2) เส้นทางไหนมีน้ำท่วม/ควรหลีกเลี่ยง
 * 3) ต้องอพยพไปที่ไหน (แสดงเฉพาะศูนย์ที่ กทม. รับรองแล้ว หรือแจ้งเตือนรอประกาศสำนักงานเขต)
 * 4) ติดต่อขอความช่วยเหลือใคร (1555, 02-248-5115, 199, 1669, 1197, MEA 1130, MWA 1125)
 */

import { ROAD_STATUS_META } from '../models/icsEscalation.js';
import { toGeoGroupId } from '../models/hydrology.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getGroupCitizenStatus(groupSpec, simState, mslAssessment, escalation) {
  const geoGroupId = toGeoGroupId(groupSpec.id);
  const gSummary = simState?.ahp?.zoneGroupSummaries?.find((g) => g.id === geoGroupId);
  const dynGroup = simState?.dynamicFloodSummary?.zoneGroups?.find((g) => g.id === geoGroupId);
  const gMsl = mslAssessment?.zoneGroupInundation?.find((g) => g.id === geoGroupId);
  const dynMaxM = dynGroup?.maxDepthEstM ?? 0;
  const dynAreaKm2 = dynGroup?.area10cmKm2 ?? 0;
  const fsi = gSummary?.fsiScore ?? 2.8;
  const mslFloodedPct = gMsl?.floodedPct ?? 0;

  if ((mslFloodedPct >= 45 && escalation.finalLevel >= 2) || dynMaxM >= 0.60 || (escalation.finalLevel >= 3 && fsi >= 3.8)) {
    const depthHint = dynMaxM >= 0.60
      ? `แบบจำลอง ฝน×เวลา คาดการณ์น้ำท่วมขังจุดลึกสุด ~${(dynMaxM * 100).toFixed(0)} ซม. (พื้นที่ท่วม ≥10 ซม. ~${dynAreaKm2.toFixed(1)} ตร.กม.)`
      : 'ความเสี่ยงระดับวิกฤตในกลุ่มเขตนี้ เฝ้าระวังพื้นที่ลุ่มต่ำและชุมชนนอกคันกั้นน้ำอย่างใกล้ชิด';
    return {
      label_th: 'อพยพด่วน / เตรียมย้ายขึ้นที่สูง',
      color: '#dc2626',
      bg: '#fee2e2',
      note_th: `${depthHint} จุดโฟกัส: ${groupSpec.key_water_focus} — โปรดยกของขึ้นที่สูง ตัดไฟจุดเสี่ยง (MEA 1130) และติดต่อ 1555 / 199`
    };
  }
  if (dynMaxM >= 0.30 || escalation.finalLevel >= 2 || fsi >= 3.3) {
    return {
      label_th: 'เตรียมยกของขึ้นที่สูง / ระวังจุดอ่อนถนน',
      color: '#ea580c',
      bg: '#ffedd5',
      note_th: `จุดเฝ้าระวังสำคัญ: ${groupSpec.key_water_focus} — ยกสิ่งของและรถยนต์ขึ้นที่สูง ติดตามสถานีสูบน้ำ กทม. (02-248-5115)`
    };
  }
  if (dynMaxM >= 0.10 || escalation.finalLevel === 1 || fsi >= 2.7) {
    return {
      label_th: 'เฝ้าระวังใกล้ชิด',
      color: '#ca8a04',
      bg: '#fef9c3',
      note_th: `เฝ้าระวังแนว ${groupSpec.key_water_focus} — แจ้งปัญหาน้ำขังผ่าน 1555 หรือ @traffyfondue`
    };
  }
  return {
    label_th: 'ปกติ (เฝ้าระวังตามฤดูกาล)',
    color: '#16a34a',
    bg: '#dcfce7',
    note_th: `กลุ่มเขต ${groupSpec.name_th} อยู่ในเกณฑ์ปกติ (${(groupSpec.districts || []).length} เขต)`
  };
}

export function renderCitizenEmergencyView(
  containerEl,
  { escalation, specData, opsState, simState, mslAssessment, selectedGroupId = 'bkk_group_central', onSelectGroup }
) {
  if (!containerEl || !specData?.citizen_view_spec || !escalation) return;

  const cSpec = specData.citizen_view_spec;
  const groups = cSpec.district_groups || [];
  const chosenGroup = groups.find((g) => g.id === selectedGroupId) || groups[0];
  if (!chosenGroup) return;
  const gStatus = getGroupCitizenStatus(chosenGroup, simState, mslAssessment, escalation);

  const groupTabs = groups.map((g) => {
    const st = getGroupCitizenStatus(g, simState, mslAssessment, escalation);
    const active = g.id === chosenGroup.id;
    return `
      <button type="button" class="citizen-moo-btn ${active ? 'active' : ''}" data-citizen-group="${g.id}" style="border-color:${st.color};">
        <span>${escapeHtml(g.name_th.split(' (')[0].replace('กลุ่ม', ''))}</span>
        <span class="matrix-pill" style="background:${st.bg};color:${st.color};">${escapeHtml(st.label_th.split(' /')[0])}</span>
      </button>
    `;
  }).join('');

  const roadFeatures = specData.gis_operational_layers?.find((l) => l.layer_id === 'ics_road_crossings')?.features || [];
  const roadsHtml = roadFeatures.map((rd) => {
    const code = opsState?.road_statuses?.[rd.id] || rd.default_status || 'OPEN';
    const meta = ROAD_STATUS_META[code] || ROAD_STATUS_META.OPEN;
    return `
      <div class="citizen-road-row" style="border-left:4px solid ${meta.color};">
        <div>
          <strong>${escapeHtml(rd.name_th)}</strong>
          <div class="citation-line">${escapeHtml(rd.district_group || '')}</div>
        </div>
        <span class="matrix-pill" style="background:${meta.badgeBg};color:${meta.badgeText};border:1px solid ${meta.color};">${escapeHtml(meta.label_th)}</span>
      </div>
    `;
  }).join('');

  const shelterDef = specData.gis_operational_layers?.find((l) => l.layer_id === 'ics_shelter_candidates')?.features || [];
  const verifiedShelters = [
    ...shelterDef
      .filter((s) => opsState?.shelters?.[s.id]?.verified_by_bma)
      .map((s) => ({ ...s, ...opsState.shelters[s.id] })),
    ...(opsState?.custom_shelters || []).filter((s) => s.verified_by_bma)
  ];

  const shelterCardBody = verifiedShelters.length > 0
    ? verifiedShelters.map((sh) => {
        const remain = Math.max(0, (Number(sh.capacity_people) || 0) - (Number(sh.current_evacuees) || 0));
        const mapsUrl = sh.lat && sh.lon ? `https://maps.google.com/?q=${sh.lat},${sh.lon}` : null;
        return `
          <div class="citizen-shelter-item">
            <div><strong>✔ ${escapeHtml(sh.name_th)}</strong> (${escapeHtml(sh.district_name || sh.district_group || 'กทม.')})</div>
            <div>ความจุคงเหลือประมาณ <strong>${remain}</strong> / ${sh.capacity_people || 0} คน</div>
            ${mapsUrl ? `<a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" class="preset-btn" style="display:inline-block;margin-top:4px;text-decoration:none;">📍 เปิดนำทาง Google Maps</a>` : ''}
          </div>
        `;
      }).join('')
    : `<div class="citizen-shelter-warn">${escapeHtml(cSpec.unverified_shelter_fallback_message_th)}</div>`;

  const dialBtnsHtml = (cSpec.emergency_quick_dials || []).map((d) => `
    <a class="citizen-dial-card" href="tel:${escapeHtml(d.tel)}">
      <div class="citizen-dial-num">📞 ${escapeHtml(d.display)}</div>
      <div class="citizen-dial-lbl">${escapeHtml(d.label_th)}</div>
    </a>
  `).join('');

  containerEl.innerHTML = `
    <div class="citizen-banner" style="background:${escalation.levelMeta.color};">
      <div><strong>สถานะน้ำท่วม กรุงเทพมหานคร (50 เขต):</strong> ${escapeHtml(escalation.levelMeta.label_th)}</div>
      <div style="font-size:0.8rem;opacity:0.95;">ฝนจำลอง ${Number(simState?.rainfall?.rain24hMm || 0).toFixed(0)} มม./24 ชม. | ติดตามประกาศจริงจาก กทม. (1555 / ศูนย์ป้องกันน้ำท่วม 02-248-5115)</div>
    </div>

    <div class="citizen-grid">
      <section class="citizen-card">
        <h3>1. เขต / กลุ่มเขตของฉันปลอดภัยหรือไม่?</h3>
        <div class="citizen-moo-tabs">${groupTabs}</div>
        <div class="citizen-status-box" style="background:${gStatus.bg};border-left:5px solid ${gStatus.color};">
          <div style="font-weight:700;color:${gStatus.color};font-size:0.95rem;">${escapeHtml(chosenGroup.name_th)}: ${escapeHtml(gStatus.label_th)}</div>
          <div style="font-size:0.78rem;color:#334155;margin-top:2px;"><strong>ครอบคลุมเขต:</strong> ${escapeHtml((chosenGroup.districts || []).join(', '))}</div>
          <div style="font-size:0.82rem;margin-top:4px;">${escapeHtml(gStatus.note_th)}</div>
        </div>
      </section>

      <section class="citizen-card">
        <h3>2. เส้นทางไหนมีน้ำท่วมหรือควรหลีกเลี่ยง?</h3>
        <div class="citizen-roads-list">${roadsHtml}</div>
      </section>

      <section class="citizen-card">
        <h3>3. ต้องอพยพไปที่ไหน?</h3>
        ${shelterCardBody}
        <div class="citation-line" style="margin-top:6px;color:#991b1b;">⚠️ <strong>คำเตือนพื้นที่นอกคันกั้นน้ำ:</strong> 16 ชุมชนนอกคันกั้นน้ำริมแม่น้ำเจ้าพระยา (ดุสิต พระนคร สัมพันธวงศ์ บางคอแหลม ยานนาวา บางกอกน้อย คลองสาน) ต้องติดตามระดับน้ำปากคลองตลาดและ C.29A อย่างใกล้ชิด</div>
      </section>

      <section class="citizen-card">
        <h3>4. ติดต่อขอความช่วยเหลือใคร? (กดโทรออกได้ทันที)</h3>
        <div class="citizen-dials-grid">${dialBtnsHtml}</div>
      </section>
    </div>
  `;

  containerEl.querySelectorAll('[data-citizen-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof onSelectGroup === 'function') onSelectGroup(btn.getAttribute('data-citizen-group'));
    });
  });
}
