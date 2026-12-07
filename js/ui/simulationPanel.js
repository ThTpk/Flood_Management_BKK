/**
 * simulationPanel.js
 * แสดงผล KPI, กลุ่มเขต กทม. 6 กลุ่ม (50 เขต), ระดับน้ำ ม.รทก. 17 จุดอ้างอิงจริง,
 * ความจุคลอง/อุโมงค์ 14 สาย, เกณฑ์ Calibration, น้ำหนัก AHP 7 ปัจจัย และเอกสารอ้างอิง
 */

export function renderVillageRiskCards(groupListEl, ahp, bkkParams) {
  if (!groupListEl || !ahp?.zoneGroupSummaries) return;
  const zoneMetaMap = Object.fromEntries(
    (bkkParams?.hydrology_and_hydraulics?.subzones_bkk_6_groups?.zones || []).map((z) => [z.id, z])
  );
  groupListEl.innerHTML = ahp.zoneGroupSummaries.map((g) => {
    const zMeta = zoneMetaMap[g.id];
    const districtsStr = (g.districts || zMeta?.districts || []).join(', ');
    return `
      <div class="village-card" style="border-left: 4px solid ${g.fsiClass.color}">
        <div class="village-card-top">
          <span class="village-name">${g.name}</span>
          <span class="risk-pill" style="background:${g.fsiClass.color}">${g.fsiClass.label_th} (${g.fsiScore.toFixed(2)})</span>
        </div>
        <div class="village-metrics">
          <span>Qp: <strong>${g.zoneHydro.peakQpCms.toFixed(0)}</strong> / Cap: <strong>${g.zoneHydro.channel.totalCapCms.toFixed(0)}</strong> m³/s</span>
          <span>น้ำท่า: <strong>${g.zoneHydro.scs.runoffMm.toFixed(1)} มม.</strong></span>
          <span>ลึกจำลอง: <strong>${(g.maxDepthEstM * 100).toFixed(0)} ซม.</strong></span>
        </div>
        <div class="citation-line">เขต: ${districtsStr || '-'}</div>
      </div>
    `;
  }).join('');
}

export function renderVerifiedPointsSources(containerEl, bkkParams) {
  if (!containerEl || !bkkParams) return;
  const pts = bkkParams.spatial_reference.verified_points || [];
  const rows = pts.map((pt) => `
    <li>
      <strong>${pt.name_th}</strong> (${pt.lat.toFixed(5)}°N, ${pt.lon.toFixed(5)}°E) —
      <span class="muted">แหล่งที่มา: ${pt.source}</span>
    </li>
  `).join('');

  containerEl.innerHTML = `
    <summary>แหล่งอ้างอิงพิกัดจริง ${pts.length} จุดทั่วกรุงเทพมหานคร (คลิกเพื่อดูรายละเอียด)</summary>
    <ul class="gov-list" style="margin-top:6px;">${rows}</ul>
    <div class="citation-line" style="margin-top:4px;"><strong>โครงข่ายขอบเขต &amp; ลำน้ำ:</strong> DOPA 50 เขต กทม. (1,566.58 ตร.กม.) + OpenStreetMap Overpass API (454 features) + Copernicus DEM GLO-90</div>
  `;
}

export function renderMslAssessmentPanel(containerEl, mslAssessment, demData) {
  if (!containerEl || !mslAssessment) return;
  const H = mslAssessment.floodLevelMsl;

  const pointsRows = mslAssessment.verifiedAssessment.map((pt) => {
    const statusBadge = pt.isFlooded
      ? `<span class="risk-pill" style="background:#dc2626">ท่วมลึก ${pt.depthM.toFixed(2)} ม.</span>`
      : `<span class="risk-pill" style="background:#16a34a">พ้นน้ำ +${pt.clearanceM.toFixed(2)} ม.</span>`;
    return `
      <tr>
        <td>${pt.name_th.split(' (')[0]}</td>
        <td style="text-align:right;"><strong>${pt.groundMsl.toFixed(2)} ม.</strong></td>
        <td style="text-align:center;">${statusBadge}</td>
      </tr>
    `;
  }).join('');

  const groupRows = (mslAssessment.zoneGroupInundation || []).map((g) => `
    <div class="village-card" style="border-left: 4px solid ${g.floodedPct > 50 ? '#dc2626' : (g.floodedPct > 0 ? '#f97316' : '#16a34a')}">
      <div class="village-card-top">
        <span class="village-name">${g.name_th}</span>
        <span class="risk-pill" style="background:${g.floodedPct > 50 ? '#dc2626' : (g.floodedPct > 0 ? '#f97316' : '#16a34a')}">ต่ำกว่าน้ำ ${g.floodedPct.toFixed(0)}%</span>
      </div>
      <div class="village-metrics">
        <span>ช่วงความสูง DEM: <strong>${g.minGroundMsl.toFixed(2)}–${g.maxGroundMsl.toFixed(2)} ม.รทก.</strong></span>
        <span>เฉลี่ยกลุ่มเขต: <strong>${g.refPointMsl.toFixed(2)} ม.รทก.</strong></span>
        <span>ลึกสุด: <strong>${g.maxDepthM.toFixed(2)} ม.</strong></span>
      </div>
    </div>
  `).join('');

  containerEl.innerHTML = `
    <div class="msl-summary-box">
      <div>ณ ระดับน้ำอ้างอิง <strong>+${H.toFixed(1)} ม.รทก. (m MSL)</strong>: พื้นที่ภายในแนวเขตกรุงเทพมหานคร (50 เขต / 1,566.58 ตร.กม.) ที่ระดับ DEM ต่ำกว่าน้ำมีประมาณ <strong>${mslAssessment.estimatedFloodedSqkm.toFixed(1)} / ${mslAssessment.refAreaSqkm.toFixed(2)} ตร.กม. (${mslAssessment.floodedPct.toFixed(1)}%)</strong> | ลึกเฉลี่ย <strong>${mslAssessment.avgDepthFloodedM.toFixed(2)} ม.</strong> (สูงสุด ${mslAssessment.maxDepthM.toFixed(2)} ม.)</div>
      <div class="citation-line">หมายเหตุ: ประเมินแบบ Bathtub H_flood - Z_ground บน ${demData?._meta?.source || 'Copernicus DEM GLO-90'} (ในสถานการณ์จริง คันกั้นน้ำเจ้าพระยา +2.80 ถึง +3.50 ม.รทก. และระบบอุโมงค์/Polder จะป้องกันพื้นที่ชั้นใน ยกเว้นชุมชนนอกคันกั้นน้ำ 16 แห่งและจุดฟันหลอ)</div>
    </div>

    <div style="margin-top:8px;">
      <div class="kpi-label" style="font-weight:700;margin-bottom:4px;">สรุปพื้นที่ต่ำกว่าระดับน้ำราย 6 กลุ่มเขต กทม.</div>
      <div class="village-list">${groupRows}</div>
    </div>

    <div style="margin-top:8px;">
      <div class="kpi-label" style="font-weight:700;margin-bottom:4px;">ตารางเทียบระดับน้ำกับจุดอ้างอิงจริง 17 จุด กทม. (เรียงจากต่ำไปสูง)</div>
      <table class="gantt-table">
        <thead><tr><th>สถานที่ / จุดอ้างอิง กทม.</th><th>ความสูง DEM (ม.รทก.)</th><th>สถานะ ณ +${H.toFixed(1)} ม.</th></tr></thead>
        <tbody>${pointsRows}</tbody>
      </table>
    </div>
  `;
}

export function renderGovernancePanel(containerEl, bkkParams) {
  if (!containerEl || !bkkParams) return;

  const ahp = bkkParams.ahp_model;
  const ahpRows = ahp.factors.map((f) => `
    <tr><td>${f.name_th}</td><td style="text-align:right;"><strong>${(f.weight * 100).toFixed(2)}%</strong></td></tr>
  `).join('');

  const calRows = (bkkParams.model_chain_config?.calibration_validation_metrics || []).map((m) => `
    <tr><td><strong>${m.metric}</strong> (${m.full_name})</td><td>${m.acceptable_threshold}</td></tr>
  `).join('');

  const horizonHtml = (bkkParams.management_measures?.by_horizon || []).map((h) => `
    <div class="horizon-item"><strong>${h.horizon}:</strong> ${h.items.join(' • ')}</div>
  `).join('');

  const delivHtml = (bkkParams.deliverables_6 || []).map((d) => `
    <li><strong>${d.id}. ${d.title_th}</strong> — <span class="muted">${d.format}</span></li>
  `).join('');

  const workplanRows = (bkkParams.workplan_6_months || []).map((row) => {
    const cells = [1, 2, 3, 4, 5, 6].map((m) =>
      `<td class="gantt-cell">${row.months.includes(m) ? '<span class="gantt-dot">●</span>' : ''}</td>`
    ).join('');
    return `<tr><td>${row.id}. ${row.activity_th}</td>${cells}</tr>`;
  }).join('');

  const riskHtml = (bkkParams.risks_and_limitations_4 || []).map((r) => `
    <li><strong>${r.risk_th}:</strong> ${r.mitigation_th}</li>
  `).join('');

  const agencyRefs = [
    'สำนักการระบายน้ำ กรุงเทพมหานคร (สนน.กทม.) ศูนย์ป้องกันน้ำท่วม (02-248-5115) — ระบบวัดน้ำฝน เรดาร์หนองจอก/หนองแขม และระบบ 6 อุโมงค์ระบายน้ำหลัก (<a href="https://dds.bangkok.go.th" target="_blank" rel="noopener noreferrer">dds.bangkok.go.th</a>).',
    'กรมป้องกันและบรรเทาสาธารณภัย (ปภ.) / ศภช. — สายด่วน 1784 และแจ้งเตือนฉุกเฉิน Cell Broadcast (<a href="https://www.disaster.go.th" target="_blank" rel="noopener noreferrer">disaster.go.th</a>).',
    'สถาบันสารสนเทศทรัพยากรน้ำ (สสน. / ThaiWater) — สถานีวัดระดับน้ำคลองใน กทม. และ C.29A (<a href="https://www.thaiwater.net" target="_blank" rel="noopener noreferrer">thaiwater.net</a>).',
    'กรมชลประทาน — ข้อมูลอัตราการไหล C.29A บางไทร และประตูระบายน้ำรอบปริมณฑล (<a href="https://water.rid.go.th" target="_blank" rel="noopener noreferrer">water.rid.go.th</a>).',
    'ขอบเขตการปกครอง 50 เขต / 6 กลุ่มเขต กรุงเทพมหานคร (1,566.58 ตร.กม. / ประชากร 5,422,568 คน DOPA 2568): OpenGISData-Thailand / สำนักยุทธศาสตร์และประเมินผล กทม.',
    'ข้อมูลความสูงภูมิประเทศ Copernicus DEM GLO-90 (28×25 Grid) และโครงข่ายทางน้ำ OpenStreetMap Overpass API (454 features).',
    'Rossman, L. A. (US EPA). Storm Water Management Model (EPA SWMM) User\'s Manual.'
  ];

  const refHtml = [
    ...(bkkParams.references || []).map((ref) => `<li>${ref.citation}</li>`),
    ...agencyRefs.map((text) => `<li>${text}</li>`)
  ].join('');

  containerEl.innerHTML = `
    <div class="gov-section">
      <h3>กรอบเชื่อมโยง 5 ขั้น &amp; เกณฑ์ Calibration/Validation</h3>
      <div class="citation-line" style="margin-bottom:4px;">อ้างอิง: Moriasi et al. (2007), Trans. ASABE, 50(3), 885–900 &amp; สำนักการระบายน้ำ กทม.</div>
      <div class="muted" style="font-size:0.74rem;margin-bottom:6px;">${(bkkParams.model_chain_config?.pipeline_steps || []).join(' → ')}</div>
      <table class="gantt-table" style="margin-bottom:6px;">
        <thead><tr><th>ตัวชี้วัด</th><th>เกณฑ์มาตรฐาน (Moriasi et al., 2007)</th></tr></thead>
        <tbody>${calRows}</tbody>
      </table>
      <div class="muted" style="font-size:0.72rem;">ความไม่แน่นอน: CN ${bkkParams.model_chain_config?.uncertainty_sensitivity_bands?.cn_variation || '±5'}, Manning's n ${bkkParams.model_chain_config?.uncertainty_sensitivity_bands?.mannings_n_variation_pct || '±15%'}</div>
    </div>

    <div class="gov-section">
      <h3>น้ำหนัก AHP 7 ปัจจัย (CR = ${ahp.consistency.cr} &lt; 0.10) <span class="badge-demo">Baseline วรรณกรรม</span></h3>
      <div class="citation-line" style="margin-bottom:4px;">อ้างอิง: Saaty (1980); Kazakis et al. (2015); Danumah et al. (2016); Pattanasri &amp; Srivanit (2022)</div>
      <table class="gantt-table">
        <thead><tr><th>ปัจจัย</th><th>น้ำหนัก</th></tr></thead>
        <tbody>${ahpRows}</tbody>
      </table>
    </div>

    <div class="gov-section">
      <h3>กรอบแผนปฏิบัติการ 3 ระยะ กทม. (เร่งด่วน / กลาง / ยาว)</h3>
      <div class="citation-line" style="margin-bottom:4px;">อ้างอิง: พ.ร.บ. ปภ. 2550, แผนปฏิบัติการป้องกันและแก้ไขปัญหาน้ำท่วม กรุงเทพมหานคร</div>
      ${horizonHtml}
    </div>

    <div class="gov-section">
      <h3>ผลผลิตหลัก 6 รายการ (Deliverables)</h3>
      <div class="citation-line" style="margin-bottom:4px;">ขอบเขตกรุงเทพมหานคร 50 เขต / 6 กลุ่มเขต (1,568.737 ตร.กม.)</div>
      <ul class="gov-list">${delivHtml}</ul>
    </div>

    <div class="gov-section">
      <h3>แผนดำเนินงาน 6 เดือน (ด.1–ด.6)</h3>
      <table class="gantt-table">
        <thead><tr><th>กิจกรรม</th><th>ด.1</th><th>ด.2</th><th>ด.3</th><th>ด.4</th><th>ด.5</th><th>ด.6</th></tr></thead>
        <tbody>${workplanRows}</tbody>
      </table>
    </div>

    <div class="gov-section gov-warning">
      <h3>ความเสี่ยงและข้อจำกัด 4 ด้าน</h3>
      <ul class="gov-list">${riskHtml}</ul>
    </div>

    <div class="gov-section">
      <h3>รายการอ้างอิงวิชาการ หน่วยงาน และกฎหมาย (${(bkkParams.references || []).length + agencyRefs.length} รายการ)</h3>
      <ol class="gov-list">${refHtml}</ol>
    </div>
  `;
}
