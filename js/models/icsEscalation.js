/**
 * icsEscalation.js
 * โมดูลประเมินระดับบัญชาการเหตุการณ์ฉุกเฉิน 0–3 แบบ Worst-Signal Escalation จาก 4 สัญญาณพร้อมกัน
 * สำหรับ กรุงเทพมหานคร (กอปภ.กทม. / สำนักการระบายน้ำ 50 เขต / 6 กลุ่มเขต)
 */

export const ICS_STORAGE_KEY = 'bkk_ics_ops_state_v1';

export const MAIN_CANAL_IDS = [
  'chao_phraya_river',
  'khlong_saen_saeb',
  'khlong_lat_phrao',
  'khlong_prem_prachakon',
  'khlong_phra_khanong',
  'khlong_phasi_charoen'
];

export const EDGE_CANAL_IDS = [
  'khlong_bang_sue',
  'khlong_prawet_burirom',
  'khlong_samsen',
  'khlong_phadung_krung_kasem',
  'khlong_bangkok_yai',
  'khlong_maha_sawat',
  'khlong_thawi_watthana',
  'khlong_sanam_chai'
];

export const ESCALATION_LEVEL_META = [
  {
    level: 0,
    id: 'level_0_normal',
    code: 'GREEN',
    color: '#16a34a',
    badgeBg: '#dcfce7',
    badgeText: '#166534',
    label_th: 'ระดับ 0: ปกติ',
    ddpm_statutory_level: 'ภารกิจเตรียมพร้อมก่อนเกิดภัย (Pre-Flood: สำนักการระบายน้ำ กทม.)'
  },
  {
    level: 1,
    id: 'level_1_watch',
    code: 'YELLOW',
    color: '#ca8a04',
    badgeBg: '#fef9c3',
    badgeText: '#854d0e',
    label_th: 'ระดับ 1: เฝ้าระวัง',
    ddpm_statutory_level: 'สาธารณภัยเขต/จังหวัดขนาดเล็ก — สำนักงานเขต & ศูนย์ป้องกันน้ำท่วม (ดินแดง) เฝ้าระวัง'
  },
  {
    level: 2,
    id: 'level_2_warning',
    code: 'ORANGE',
    color: '#ea580c',
    badgeBg: '#ffedd5',
    badgeText: '#9a3412',
    label_th: 'ระดับ 2: แจ้งเตือน / เปิด กอปภ.กทม.',
    ddpm_statutory_level: 'ผู้ว่าราชการกรุงเทพมหานคร (ผอ.กทม.) สั่งเปิด กอปภ.กทม. เดินเครื่องอุโมงค์ยักษ์เต็มกำลัง'
  },
  {
    level: 3,
    id: 'level_3_critical_evacuation',
    code: 'RED',
    color: '#dc2626',
    badgeBg: '#fee2e2',
    badgeText: '#991b1b',
    label_th: 'ระดับ 3: วิกฤต / อพยพ',
    ddpm_statutory_level: 'วิกฤต กทม. — ประสาน ปภ. (1784) / กรมชลประทาน / แจ้งเตือน CBS พื้นที่นอกคันกั้นน้ำและแอ่งท่วมซ้ำซาก'
  }
];

export const TIDE_DOWNSTREAM_OPTIONS = [
  {
    level: 0,
    short_th: 'ปกติ (C.29A <1,800 | ปากคลองฯ <+1.70)',
    label_th: 'ปกติ (C.29A บางไทร <1,800 ลบ.ม./วิ และปากคลองตลาด <+1.70 ม.รทก.)'
  },
  {
    level: 1,
    short_th: 'เฝ้าระวัง (C.29A 1,800–2,499 | +1.70..+1.99)',
    label_th: 'เฝ้าระวัง (C.29A 1,800–2,499 ลบ.ม./วิ หรือปากคลองตลาด +1.70 ถึง +1.99 ม.รทก.)'
  },
  {
    level: 2,
    short_th: 'แจ้งเตือน (C.29A 2,500–2,999 | +2.00..+2.49)',
    label_th: 'แจ้งเตือน (C.29A 2,500–2,999 ลบ.ม./วิ หรือปากคลองตลาด +2.00 ถึง +2.49 ม.รทก. — เตือนชุมชนนอกคันฯ)'
  },
  {
    level: 3,
    short_th: 'วิกฤต (C.29A >=3,000 | >=+2.50 ม.รทก.)',
    label_th: 'วิกฤต (C.29A >=3,000–3,500 ลบ.ม./วิ หรือปากคลองตลาด >=+2.50 ม.รทก. ประชิดคันกั้นน้ำ +2.80–3.50 ม.รทก.)'
  }
];

export const ROAD_STATUS_META = {
  OPEN: {
    code: 'OPEN',
    label_th: 'ผ่านได้ปกติ',
    short_th: 'เปิดปกติ',
    color: '#16a34a',
    badgeBg: '#dcfce7',
    badgeText: '#166534'
  },
  CAUTION_SMALL_CARS: {
    code: 'CAUTION_SMALL_CARS',
    label_th: 'น้ำขัง / รถเล็กโปรดระวัง',
    short_th: 'ระวังรถเล็ก',
    color: '#f97316',
    badgeBg: '#ffedd5',
    badgeText: '#9a3412'
  },
  DETOUR_CLOSED: {
    code: 'DETOUR_CLOSED',
    label_th: 'ปิดเส้นทาง / ใช้ทางเลี่ยง',
    short_th: 'ปิดทาง-เลี่ยง',
    color: '#dc2626',
    badgeBg: '#fee2e2',
    badgeText: '#991b1b'
  }
};

function getSafeStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

export function createDefaultIcsOpsState(specData = null) {
  const layers = specData?.gis_operational_layers || [];
  const roadFeatures = layers.find((l) => l.layer_id === 'ics_road_crossings')?.features || [];
  const shelterFeatures = layers.find((l) => l.layer_id === 'ics_shelter_candidates')?.features || [];
  const groupSeeds = layers.find((l) => l.layer_id === 'ics_pump_sandbag_deployments')?.seed_zones || [];

  const road_statuses = {};
  for (const r of roadFeatures) {
    road_statuses[r.id] = r.default_status || 'OPEN';
  }

  const shelters = {};
  for (const s of shelterFeatures) {
    shelters[s.id] = {
      verified_by_bma: false,
      checklist_5: [false, false, false, false, false],
      capacity_people: s.default_capacity_people ?? 0,
      current_evacuees: 0,
      note: ''
    };
  }

  const resources_by_group = {};
  for (const z of groupSeeds) {
    resources_by_group[z.zone_id] = {
      pumps_count: z.model_default_pump_cms > 0 ? 1 : 0,
      total_pump_cms: z.model_default_pump_cms || 0,
      pump_status: 'STANDBY',
      sandbags_deployed: 0,
      boats_count: 0,
      trucks_count: 0,
      is_user_verified_inventory: false
    };
  }

  return {
    version: 1,
    chao_phraya_tide_level: 0,
    chao_phraya_tide_note: '',
    checked_ics_tasks: {},
    checked_action_center_tasks: [],
    road_statuses,
    shelters,
    custom_shelters: [],
    resources_by_group,
    support_request: 'ประสานเปิดอุโมงค์ระบายน้ำหลักและสถานีสูบน้ำริมเจ้าพระยา–พระโขนง จัดทีม สปภ.กทม. 199 พร้อมรถยกสูงและจุดบริการช่วยเหลือชุมชนนอกคันกั้นน้ำ'
  };
}

export function loadIcsOpsState(specData = null) {
  const defaults = createDefaultIcsOpsState(specData);
  const storage = getSafeStorage();
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(ICS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const mergedShelters = { ...defaults.shelters };
    for (const [k, v] of Object.entries(parsed.shelters || {})) {
      mergedShelters[k] = {
        verified_by_bma: Boolean(v.verified_by_bma),
        checklist_5: Array.isArray(v.checklist_5) && v.checklist_5.length === 5
          ? v.checklist_5.map(Boolean)
          : [false, false, false, false, false],
        capacity_people: Number(v.capacity_people) || 0,
        current_evacuees: Number(v.current_evacuees) || 0,
        note: String(v.note || '')
      };
    }
    const mergedGroups = { ...defaults.resources_by_group };
    for (const [k, v] of Object.entries(parsed.resources_by_group || {})) {
      if (mergedGroups[k]) {
        mergedGroups[k] = { ...mergedGroups[k], ...v };
      }
    }
    return {
      ...defaults,
      ...parsed,
      road_statuses: { ...defaults.road_statuses, ...(parsed.road_statuses || {}) },
      shelters: mergedShelters,
      resources_by_group: mergedGroups,
      custom_shelters: Array.isArray(parsed.custom_shelters) ? parsed.custom_shelters : [],
      checked_ics_tasks: parsed.checked_ics_tasks && typeof parsed.checked_ics_tasks === 'object' ? parsed.checked_ics_tasks : {},
      checked_action_center_tasks: Array.isArray(parsed.checked_action_center_tasks) ? parsed.checked_action_center_tasks : []
    };
  } catch {
    return defaults;
  }
}

export function saveIcsOpsState(state) {
  const storage = getSafeStorage();
  if (!storage) return false;
  try {
    storage.setItem(ICS_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function resetIcsOpsState(specData = null) {
  const defaults = createDefaultIcsOpsState(specData);
  saveIcsOpsState(defaults);
  return defaults;
}

export function computeAnnualExceedanceProbability(returnPeriodYears) {
  const T = Math.max(1, Number(returnPeriodYears) || 10);
  const aep = 1 / T;
  const aepPct = aep * 100;
  const pctStr = Number.isInteger(aepPct) ? `${aepPct}` : aepPct.toFixed(1);
  return {
    returnPeriodYears: T,
    aep,
    aepPct,
    label_th: `รอบ ${T} ปี (โอกาสเกิด ${pctStr}%/ปี)`,
    explanation_th: `เหตุการณ์รอบ ${T} ปี มีโอกาสเกิดซ้ำได้ ${pctStr}% ในทุกๆ ปี ไม่ได้แปลว่าจะเกิดแค่ ${T} ปีต่อครั้ง`
  };
}

function classifyRainSignal(rain24hMm, intensity1hMmHr = 0) {
  const p = Math.max(0, Number(rain24hMm) || 0);
  const i1 = Math.max(0, Number(intensity1hMmHr) || 0);
  if (p > 150.0 || i1 >= 100.0) {
    return { level: 3, valueText: `${p.toFixed(1)} มม./24 ชม.`, reason_th: `ฝน กทม. ${p.toFixed(0)} มม. (>150 มม.) หรือ 1 ชม. ${i1.toFixed(0)} มม./ชม. — เกินเกณฑ์วิกฤตท่อ/อุโมงค์` };
  }
  if (p >= 90.0 || i1 >= 60.0) {
    return { level: 2, valueText: `${p.toFixed(1)} มม./24 ชม.`, reason_th: `ฝน กทม. ${p.toFixed(0)} มม. (90–150 มม.) หรือ 1 ชม. ${i1.toFixed(0)} มม./ชม. — เกินมาตรฐานท่อ กทม. 60 มม./ชม.` };
  }
  if (p >= 60.0 || i1 >= 30.0) {
    return { level: 1, valueText: `${p.toFixed(1)} มม./24 ชม.`, reason_th: `ฝน กทม. ${p.toFixed(0)} มม. (60–89.9 มม.) เข้าเกณฑ์เฝ้าระวังฝนเมือง` };
  }
  return { level: 0, valueText: `${p.toFixed(1)} มม./24 ชม.`, reason_th: `ฝน กทม. ${p.toFixed(0)} มม. ต่ำกว่าเกณฑ์เฝ้าระวัง (<60 มม.)` };
}

function classifyCanalLoadSignal(canalCapacities, fallbackMaxLr = 0) {
  const canals = canalCapacities?.canals;
  if (!Array.isArray(canals) || canals.length === 0) {
    const lr = Math.max(0, Number(fallbackMaxLr) || 0);
    const pct = `${(lr * 100).toFixed(0)}%`;
    if (lr >= 1.5) return { level: 3, valueText: `L_R สูงสุด ${pct}`, reason_th: `Load Ratio คลองสูงสุด ${pct} (>= 150%)`, maxLoadRatio: lr };
    if (lr >= 1.0) return { level: 2, valueText: `L_R สูงสุด ${pct}`, reason_th: `Load Ratio คลองสูงสุด ${pct} (ล้นตลิ่ง >= 100%)`, maxLoadRatio: lr };
    if (lr >= 0.8) return { level: 1, valueText: `L_R สูงสุด ${pct}`, reason_th: `Load Ratio คลองสูงสุด ${pct} (ใกล้เต็ม 80–99%)`, maxLoadRatio: lr };
    return { level: 0, valueText: `L_R สูงสุด ${pct}`, reason_th: `ทุกคลอง L_R < 80% (${pct})`, maxLoadRatio: lr };
  }

  const mainCanals = canals.filter((c) => MAIN_CANAL_IDS.includes(c.id));
  const maxLR = Math.max(0, ...canals.map((c) => c.loadRatio));
  const maxMainLR = Math.max(0, ...mainCanals.map((c) => c.loadRatio));
  const critCount = canals.filter((c) => c.loadRatio >= 1.50).length;
  const overflowCount = canals.filter((c) => c.loadRatio >= 1.00).length;
  const topCanal = canals.reduce((best, c) => (c.loadRatio > (best?.loadRatio ?? -1) ? c : best), canals[0]);
  const topMain = mainCanals.reduce((best, c) => (c.loadRatio > (best?.loadRatio ?? -1) ? c : best), mainCanals[0] || topCanal);

  if (maxMainLR >= 1.50 || critCount >= 6) {
    return {
      level: 3,
      maxLoadRatio: maxLR,
      valueText: `L_R สูงสุด ${(maxLR * 100).toFixed(0)}% (${overflowCount}/${canals.length} ล้น)`,
      reason_th: `ลำน้ำหลัก ${topMain.name_th.split(' (')[0]} L_R = ${(topMain.loadRatio * 100).toFixed(0)}% และมี ${critCount}/${canals.length} คลองล้นวิกฤต (>=150%)`
    };
  }
  if (maxMainLR >= 1.00 || overflowCount >= 4) {
    return {
      level: 2,
      maxLoadRatio: maxLR,
      valueText: `L_R สูงสุด ${(maxLR * 100).toFixed(0)}% (${overflowCount}/${canals.length} ล้น)`,
      reason_th: `ลำน้ำหลัก ${topMain.name_th.split(' (')[0]} L_R = ${(topMain.loadRatio * 100).toFixed(0)}% (>=100%) — เร่งสูบลงอุโมงค์ยักษ์และสถานีสูบน้ำ`
    };
  }
  if (maxLR >= 0.80) {
    return {
      level: 1,
      maxLoadRatio: maxLR,
      valueText: `L_R สูงสุด ${(maxLR * 100).toFixed(0)}%`,
      reason_th: `${topCanal.name_th.split(' (')[0]} มีภาระ ${(topCanal.loadRatio * 100).toFixed(0)}% (ใกล้เต็มตลิ่ง)`
    };
  }
  return {
    level: 0,
    maxLoadRatio: maxLR,
    valueText: `สูงสุด ${(maxLR * 100).toFixed(0)}% (<80%)`,
    reason_th: `แม่น้ำและคลองทั้ง ${canals.length} สายรับน้ำได้ปกติ (L_R < 80%)`
  };
}

function classifyChaoPhrayaSignal(chaoPhrayaLevel) {
  const lvl = Math.min(3, Math.max(0, Math.round(Number(chaoPhrayaLevel) || 0)));
  const opt = TIDE_DOWNSTREAM_OPTIONS[lvl];
  return {
    level: lvl,
    valueText: opt.short_th,
    reason_th: opt.label_th
  };
}

function classifyMslSignal(waterLevelMsl) {
  const h = Number(waterLevelMsl) || 0;
  if (h >= 2.2) {
    return { level: 3, valueText: `+${h.toFixed(2)} ม.รทก.`, reason_th: `ระดับน้ำอ้างอิง +${h.toFixed(2)} ม.รทก. >= +2.20 ม. (เตือนล้นจุดฟันหลอ/ชุมชนนอกคันกั้นน้ำและถนนสายหลักหลายเขต)` };
  }
  if (h >= 1.5) {
    return { level: 2, valueText: `+${h.toFixed(2)} ม.รทก.`, reason_th: `ระดับน้ำอ้างอิง +${h.toFixed(2)} ม.รทก. (+1.50 ถึง +2.19 ม. ท่วมชุมชนนอกคันกั้นน้ำและซอยลุ่มต่ำ)` };
  }
  if (h >= 1.0) {
    return { level: 1, valueText: `+${h.toFixed(2)} ม.รทก.`, reason_th: `ระดับน้ำอ้างอิง +${h.toFixed(2)} ม.รทก. (+1.00 ถึง +1.49 ม. ระดับเฝ้าระวังพื้นที่ลุ่มต่ำ)` };
  }
  return { level: 0, valueText: `+${h.toFixed(2)} ม.รทก.`, reason_th: `ระดับน้ำอ้างอิง +${h.toFixed(2)} ม.รทก. < +1.00 ม. (อยู่ในเกณฑ์ควบคุม Polder กทม.)` };
}

export function evaluateWorstSignalEscalation({
  rain24hMm = 0,
  intensity1hMmHr = 0,
  canalCapacities = null,
  maxCanalLoadRatio = 0,
  chaoPhrayaLevel = 0,
  waterLevelMsl = 1.5
} = {}) {
  const s1 = { id: 'signal_rain', name_th: '1. ฝน กทม. 24 ชม. / 1 ชม.', ...classifyRainSignal(rain24hMm, intensity1hMmHr) };
  const s2 = { id: 'signal_canal_lr', name_th: '2. ภาระคลอง/อุโมงค์ 14 สาย (L_R)', ...classifyCanalLoadSignal(canalCapacities, maxCanalLoadRatio) };
  const s3 = { id: 'signal_chao_phraya', name_th: '3. น้ำเหนือ C.29A & เจ้าพระยา', ...classifyChaoPhrayaSignal(chaoPhrayaLevel) };
  const s4 = { id: 'signal_msl', name_th: '4. ระดับน้ำ ม.รทก. (DEM กทม.)', ...classifyMslSignal(waterLevelMsl) };

  const rawSignals = [s1, s2, s3, s4];
  const finalLevel = Math.max(...rawSignals.map((s) => s.level));
  const levelMeta = ESCALATION_LEVEL_META[finalLevel];

  const signalLevels = rawSignals.map((s) => {
    const meta = ESCALATION_LEVEL_META[s.level];
    return {
      ...s,
      code: meta.code,
      color: meta.color,
      badgeBg: meta.badgeBg,
      badgeText: meta.badgeText,
      levelLabel_th: meta.label_th,
      isPrimaryTrigger: s.level === finalLevel && finalLevel > 0
    };
  });

  const primaryTriggers = signalLevels.filter((s) => s.isPrimaryTrigger);
  const primaryTriggerReason = primaryTriggers.length > 0
    ? primaryTriggers.map((t) => `${t.name_th}: ${t.reason_th}`).join(' | ')
    : 'ทุกสัญญาณอยู่ในเกณฑ์ปกติ (ระดับ 0)';

  const relocateThresholdMsl = 2.5;
  const dikeDesignMsl = 3.0;
  const mslNum = Number(waterLevelMsl) || 0;
  const needsRelocationWarning = mslNum >= relocateThresholdMsl;
  const commandPostWarning = {
    needsRelocationWarning,
    thresholdMsl: relocateThresholdMsl,
    elevationMsl: dikeDesignMsl,
    waterLevelMsl: mslNum,
    message_th: mslNum >= dikeDesignMsl
      ? `วิกฤตแนวพนังกั้นน้ำ: ระดับน้ำ (+${mslNum.toFixed(2)} ม.รทก.) ถึงระดับคันกั้นน้ำหลักเจ้าพระยา (+2.80–3.50 ม.รทก.) — ปิดประตูระบายน้ำเต็มรูปแบบ เตรียมอพยพชุมชนนอกคันฯ และตรวจจุดฟันหลอทันที`
      : (needsRelocationWarning
        ? `แจ้งเตือนระดับคันกั้นน้ำ: ระดับน้ำ (+${mslNum.toFixed(2)} ม.รทก.) ประชิดจุดฟันหลอ/ชุมชนนอกคันกั้นน้ำ — เสริมกระสอบทรายแนวฟันหลอและเฝ้าระวัง 16 ชุมชนนอกคันฯ`
        : `คันกั้นน้ำหลักเจ้าพระยา (+2.80–3.50 ม.รทก.) และศูนย์ป้องกันน้ำท่วม (ดินแดง) ยังมีระยะพ้นน้ำเพียงพอ`)
  };

  return {
    finalLevel,
    levelMeta,
    signalLevels,
    primaryTriggers,
    primaryTriggerReason,
    commandPostWarning
  };
}

function formatThaiTimestamp(date = new Date()) {
  return date.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function summarizeReportContext(state) {
  const {
    escalation,
    rain24hMm = 0,
    rain1hMm = 0,
    waterLevelMsl = 1.5,
    canalCapacities = null,
    opsState = {},
    specData = {},
    simState = null
  } = state;

  const roadFeatures = specData?.gis_operational_layers?.find((l) => l.layer_id === 'ics_road_crossings')?.features || [];
  const shelterFeatures = specData?.gis_operational_layers?.find((l) => l.layer_id === 'ics_shelter_candidates')?.features || [];

  const overflowCanals = (canalCapacities?.canals || [])
    .filter((c) => c.loadRatio >= 1.0)
    .map((c) => `${c.name_th.split(' (')[0]} (L_R ${c.loadPct.toFixed(0)}%)`);
  const overflowCanalsSummary = overflowCanals.length > 0 ? overflowCanals.join(', ') : 'ยังไม่มีคลองล้นตลิ่ง (L_R < 100%)';

  const roadLines = roadFeatures.map((r) => {
    const code = opsState.road_statuses?.[r.id] || r.default_status || 'OPEN';
    const meta = ROAD_STATUS_META[code] || ROAD_STATUS_META.OPEN;
    return `${r.name_th.split(' (')[0]}: ${meta.label_th}`;
  });
  const closedRoads = roadFeatures.filter((r) => (opsState.road_statuses?.[r.id] || 'OPEN') !== 'OPEN');
  const closedRoadsShort = closedRoads.length > 0
    ? closedRoads.map((r) => r.name_th.split('–')[0].trim()).join(', ')
    : 'จุดอ่อนน้ำท่วมซอยลุ่มต่ำและชุมชนนอกคันกั้นน้ำใน กทม.';

  const groups = Object.entries(opsState.resources_by_group || {});
  const totalPumps = groups.reduce((s, [, g]) => s + (Number(g.pumps_count) || 0), 0);
  const totalPumpCms = groups.reduce((s, [, g]) => s + (Number(g.total_pump_cms) || 0), 0);
  const totalSandbags = groups.reduce((s, [, g]) => s + (Number(g.sandbags_deployed) || 0), 0);
  const totalBoats = groups.reduce((s, [, g]) => s + (Number(g.boats_count) || 0), 0);

  const verifiedShelters = [
    ...shelterFeatures
      .filter((s) => opsState.shelters?.[s.id]?.verified_by_bma)
      .map((s) => {
        const st = opsState.shelters[s.id];
        return `${s.name_th} (รับได้ ${st.capacity_people || 0} คน / พักอยู่ ${st.current_evacuees || 0} คน)`;
      }),
    ...(opsState.custom_shelters || [])
      .filter((s) => s.verified_by_bma)
      .map((s) => `${s.name_th} (${s.district_name || s.district_group || 'กทม.'} รับได้ ${s.capacity_people || 0} คน / พักอยู่ ${s.current_evacuees || 0} คน)`)
  ];

  const verifiedSheltersText = verifiedShelters.length > 0
    ? verifiedShelters.join('; ')
    : (specData?.citizen_view_spec?.unverified_shelter_fallback_message_th || 'โปรดติดต่อสำนักงานเขตในพื้นที่ หรือโทร 1555 / ศูนย์ป้องกันน้ำท่วม 02-248-5115');

  const tideLvl = Number(opsState.chao_phraya_tide_level) || 0;
  const chaoPhrayaStatusLabel = TIDE_DOWNSTREAM_OPTIONS[tideLvl]?.label_th || TIDE_DOWNSTREAM_OPTIONS[0].label_th;

  const affectedGroups = (simState?.ahp?.zoneGroupSummaries || [])
    .filter((g) => g.fsiScore >= 3.0 || g.maxDepthEstM >= 0.15)
    .map((g) => g.name.split(' (')[0]);
  const affectedGroupsText = affectedGroups.length > 0 ? affectedGroups.join(', ') : 'พื้นที่ลุ่มต่ำและ 6 กลุ่มเขตกรุงเทพมหานคร';
  const affectedGroupsShort = affectedGroups.slice(0, 3).join(', ') || 'กทม. 6 กลุ่มเขต';

  return {
    timestamp: formatThaiTimestamp(),
    icsLevelLabel: escalation?.levelMeta?.label_th || 'ระดับ 0: ปกติ',
    ddpmStatutoryLevel: escalation?.levelMeta?.ddpm_statutory_level || '',
    primaryTriggerReason: escalation?.primaryTriggerReason || '-',
    rain1hMm: Number(rain1hMm).toFixed(1),
    rain24hMm: Number(rain24hMm).toFixed(1),
    chaoPhrayaStatusLabel,
    floodMsl: `+${Number(waterLevelMsl).toFixed(2)}`,
    overflowCanalsSummary,
    roadStatusesSummary: roadLines.join(' | ') || 'สายหลักสัญจรได้ปกติ',
    closedRoadsShort,
    resourcesAndSheltersSummary: `เครื่องสูบน้ำเสริม ${totalPumps} เครื่อง (${totalPumpCms.toFixed(1)} m³/s), กระสอบทราย ${totalSandbags.toLocaleString()} ใบ, เรือ ${totalBoats} ลำ | ศูนย์พักพิง: ${verifiedSheltersText}`,
    verifiedSheltersText,
    affectedGroupsText,
    affectedGroupsShort,
    supportRequest: opsState.support_request || 'ประสานติดตามสถานการณ์และเตรียมกำลังเสริม กอปภ.กทม.'
  };
}

function applyTemplate(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => (vars[key] !== undefined ? String(vars[key]) : ''));
}

export function buildSitRepText(state) {
  const c = summarizeReportContext(state);
  const tpl = state?.specData?.report_templates?.sitrep_template_th
    || 'รายงานสถานการณ์อุทกภัย (SitRep) — กอปภ.กทม. (1555 / 02-248-5115)\nเวลา: {{timestamp}}\nระดับ: {{ics_level_label}} ({{ddpm_statutory_level}})\nสัญญาณหลัก: {{primary_trigger_reason}}\n1) ฝน: {{rain_24h_mm}} มม. | เจ้าพระยา: {{chao_phraya_status_label}} | ม.รทก.: {{flood_msl}}\n2) คลอง/อุโมงค์: {{overflow_canals_summary}}\n3) ถนน: {{road_statuses_summary}}\n4) ทรัพยากร/ศูนย์พักพิง: {{resources_and_shelters_summary}}\n5) ข้อเสนอ: {{support_request}}';
  return applyTemplate(tpl, {
    timestamp: c.timestamp,
    ics_level_label: c.icsLevelLabel,
    ddpm_statutory_level: c.ddpmStatutoryLevel,
    primary_trigger_reason: c.primaryTriggerReason,
    rain_1h_mm: c.rain1hMm,
    rain_24h_mm: c.rain24hMm,
    chao_phraya_status_label: c.chaoPhrayaStatusLabel,
    flood_msl: c.floodMsl,
    overflow_canals_summary: c.overflowCanalsSummary,
    road_statuses_summary: c.roadStatusesSummary,
    resources_and_shelters_summary: c.resourcesAndSheltersSummary,
    support_request: c.supportRequest
  });
}

export function buildCbsRequestText(state) {
  const c = summarizeReportContext(state);
  const tpl = state?.specData?.report_templates?.cbs_request_template_th
    || 'แบบคำขอแจ้งเตือน CBS (1784 / กอปภ.กทม.)\nพื้นที่: {{target_bkk_districts}}\nระดับ: {{ics_level_label}} | เกณฑ์: {{primary_trigger_reason}}\nข้อความ: [กทม.] เตือนน้ำท่วม {{target_bkk_districts_short}} หลีกเลี่ยง {{closed_roads_short}} โทร 1555 หรือ 199';
  return applyTemplate(tpl, {
    ics_level_label: c.icsLevelLabel,
    primary_trigger_reason: c.primaryTriggerReason,
    target_bkk_districts: c.affectedGroupsText,
    target_bkk_districts_short: c.affectedGroupsShort,
    closed_roads_short: c.closedRoadsShort
  });
}

export function buildCitizenAlertText(state) {
  const c = summarizeReportContext(state);
  const tpl = state?.specData?.report_templates?.citizen_announcement_template_th
    || 'ประกาศแจ้งเตือนน้ำท่วม — กรุงเทพมหานคร (1555 | 02-248-5115)\nเวลา: {{timestamp}} | สถานะ: {{ics_level_label}}\nพื้นที่: {{affected_groups_th}}\nถนน: {{road_statuses_summary}}\nจุดอพยพ: {{verified_shelters_or_notice}}';
  return applyTemplate(tpl, {
    timestamp: c.timestamp,
    ics_level_label: c.icsLevelLabel,
    affected_groups_th: c.affectedGroupsText,
    road_statuses_summary: c.roadStatusesSummary,
    verified_shelters_or_notice: c.verifiedSheltersText
  });
}
