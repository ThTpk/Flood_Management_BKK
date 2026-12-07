/**
 * referencesApp.js
 * ตัวควบคุมหน้า references.html: โหลดข้อมูล 14 ลำน้ำ/คลอง, พิกัดอ้างอิง 17 จุด กทม., ความสูง DEM และข้อจำกัด 4 ด้านจาก JSON จริง
 */

import { loadJson } from './models/dataLoader.js?v=20261207bkk1';

function renderRisksList(params) {
  const el = document.getElementById('ref-risks-list');
  if (!el) return;
  const risks = params?.risks_and_limitations_4 || [];
  el.innerHTML = risks.map((r) => `
    <li data-ref-search="${r.risk_th} ${r.mitigation_th}"><strong>${r.id}. ${r.risk_th}:</strong> ${r.mitigation_th}</li>
  `).join('');
}

function renderCanalsTable(canalData) {
  const tbody = document.getElementById('ref-canals-tbody');
  if (!tbody || !canalData?.canals) return;
  tbody.innerHTML = canalData.canals.map((c, idx) => {
    const ways = (c.osm_way_ids || []).slice(0, 6).join(', ') + ((c.osm_way_ids?.length || 0) > 6 ? ' ...' : '');
    const ch = c.computed_hydraulics || {};
    const qClean = ch.Q_bankfull_clean_cms != null ? Number(ch.Q_bankfull_clean_cms).toFixed(1) : '-';
    const qSilted = ch.Q_bankfull_silted_cms != null ? Number(ch.Q_bankfull_silted_cms).toFixed(1) : '-';
    return `
      <tr data-ref-search="${c.name_th} ${(c.osm_way_ids || []).join(' ')} ${c.geometry_source}">
        <td>
          <strong>${idx + 1}. ${c.name_th}</strong>
          <div class="citation-line">${c.geometry_source || ''}</div>
        </td>
        <td><code>${ways}</code></td>
        <td style="text-align:right;"><strong>${Number(c.length_m).toLocaleString()}</strong></td>
        <td style="text-align:right;">${Number(c.slope_s).toFixed(5)}</td>
        <td style="text-align:right;">${Number(c.elev_start_m_msl).toFixed(1)} → ${Number(c.elev_end_m_msl).toFixed(1)}</td>
        <td style="text-align:right;"><strong>${qClean}</strong> / ${qSilted} m³/s</td>
      </tr>
    `;
  }).join('');
}

function renderVerifiedPointsTable(params, demData) {
  const tbody = document.getElementById('ref-points-tbody');
  if (!tbody || !params?.spatial_reference?.verified_points) return;
  const vElevMap = demData?.verified_points_msl || {};

  tbody.innerHTML = params.spatial_reference.verified_points.map((pt) => {
    const msl = vElevMap[pt.id];
    const mslTxt = msl != null ? `+${Number(msl).toFixed(2)} ม.` : '-';
    return `
      <tr data-ref-search="${pt.name_th} ${pt.source} ${pt.notes || ''}">
        <td><strong>${pt.name_th}</strong></td>
        <td><code>${Number(pt.lat).toFixed(5)}°N, ${Number(pt.lon).toFixed(5)}°E</code></td>
        <td style="text-align:right;"><strong>${mslTxt}</strong></td>
        <td>${pt.source}</td>
      </tr>
    `;
  }).join('');
}

function initSearchAndFilters() {
  const searchInput = document.getElementById('ref-search-input');
  const catBtns = Array.from(document.querySelectorAll('[data-ref-cat]'));
  const sections = Array.from(document.querySelectorAll('[data-ref-section]'));
  const countBadge = document.getElementById('ref-count-badge');

  let activeCat = 'all';

  function applyFilter() {
    const q = (searchInput?.value || '').trim().toLowerCase();
    let visibleItemsCount = 0;

    for (const sec of sections) {
      const secCat = sec.getAttribute('data-ref-section');
      const catMatch = activeCat === 'all' || activeCat === secCat;
      if (!catMatch) {
        sec.style.display = 'none';
        continue;
      }

      const items = Array.from(sec.querySelectorAll('[data-ref-search]'));
      if (items.length === 0) {
        sec.style.display = 'block';
        continue;
      }

      let secVisibleItems = 0;
      for (const item of items) {
        const hay = `${item.getAttribute('data-ref-search') || ''} ${item.textContent || ''}`.toLowerCase();
        const matchQ = !q || hay.includes(q);
        item.style.display = matchQ ? '' : 'none';
        if (matchQ) {
          secVisibleItems += 1;
          visibleItemsCount += 1;
        }
      }

      sec.style.display = secVisibleItems > 0 ? 'block' : 'none';
    }

    if (countBadge) {
      countBadge.textContent = `แสดง ${visibleItemsCount} รายการอ้างอิง`;
    }
  }

  catBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCat = btn.getAttribute('data-ref-cat') || 'all';
      catBtns.forEach((b) => b.classList.toggle('active', b === btn));
      applyFilter();
    });
  });

  searchInput?.addEventListener('input', applyFilter);
  applyFilter();
}

async function initReferencesApp() {
  let params = null;
  let canalData = null;
  let demData = null;
  try {
    [params, canalData, demData] = await Promise.all([
      loadJson('./data/bkk_parameters.json'),
      loadJson('./data/canal_capacity_model.json'),
      loadJson('./data/bkk_dem_elevation.json')
    ]);
  } catch (err) {
    console.warn('Could not load JSON reference tables:', err);
  }

  renderRisksList(params);
  renderCanalsTable(canalData);
  renderVerifiedPointsTable(params, demData);
  initSearchAndFilters();
}

initReferencesApp();
