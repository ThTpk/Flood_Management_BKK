/**
 * mslFloodApp.js
 * ตัวควบคุมหน้า msl-flood.html สำหรับ กรุงเทพมหานคร 50 เขต / 6 กลุ่มเขต (0.0–6.0 ม.รทก. / m MSL)
 */

import { loadCoreMapDatasets } from './models/dataLoader.js?v=20261207bkk1';
import { buildSpatialGrid } from './models/overland2d.js?v=20261207bkk1';
import { assessInundationByMsl } from './models/inundationMsl.js?v=20261207bkk1';
import { SplitFloodMap, bindSplitMapFullscreen } from './ui/gisMap.js?v=20261207bkk2';
import { renderMslAssessmentPanel } from './ui/simulationPanel.js?v=20261207bkk1';

async function initMslFloodApp() {
  const bannerEl = document.getElementById('data-status-banner');
  try {
    const { bkkParams, demData, boundaryGeoJson, waterwaysGeoJson, canalModelData } = await loadCoreMapDatasets();
    const grid = buildSpatialGrid(bkkParams, demData, boundaryGeoJson, waterwaysGeoJson, canalModelData);

    const officeLabelsToggle = document.getElementById('toggle-office-labels');
    const mslFloodMap = new SplitFloodMap({
      containerEl: document.getElementById('map-msl-flood'),
      mode: 'msl_flood',
      bkkParams,
      boundaryGeoJson,
      waterwaysGeoJson,
      grid,
      showOfficeLabels: officeLabelsToggle ? officeLabelsToggle.checked : true
    });

    const sliderEl = document.getElementById('input-flood-msl');
    const valEl = document.getElementById('val-flood-msl');
    const statsBarEl = document.getElementById('msl-flood-stats-bar');
    const panelEl = document.getElementById('msl-assessment-panel');
    const riskBadgeEl = document.getElementById('msl-risk-badge');

    function updateMsl() {
      const hMsl = Number(sliderEl.value);
      valEl.textContent = `+${hMsl.toFixed(1)} ม.รทก. (m MSL)`;

      const assessment = assessInundationByMsl(grid, bkkParams, demData, boundaryGeoJson, hMsl);
      mslFloodMap.setData(grid, null, assessment);
      renderMslAssessmentPanel(panelEl, assessment, demData);

      const floodedPts = (assessment.verifiedAssessment || [])
        .filter((a) => a.isFlooded)
        .slice(0, 5)
        .map((a) => `${a.name_th.split(' (')[0]} (${a.depthM.toFixed(2)} ม.)`);
      const totalFloodedPts = (assessment.verifiedAssessment || []).filter((a) => a.isFlooded).length;
      const ptsSummary = floodedPts.length > 0
        ? `${totalFloodedPts}/${assessment.verifiedAssessment.length} จุด (${floodedPts.join(', ')}${totalFloodedPts > 5 ? ', ...' : ''})`
        : 'ทุกจุดอ้างอิง กทม. พ้นน้ำ';

      if (statsBarEl) {
        statsBarEl.innerHTML = `
          <span><strong>ระดับน้ำตั้งไว้:</strong> <strong style="color:#1d4ed8">+${hMsl.toFixed(1)} ม.รทก.</strong></span>
          <span><strong>พื้นที่ต่ำกว่าระดับน้ำ:</strong> <strong>${assessment.estimatedFloodedSqkm.toFixed(1)} ตร.กม.</strong> (${assessment.floodedPct.toFixed(1)}% ของ 1,566.58 ตร.กม.)</span>
          <span><strong>จุดกระทบ:</strong> ${ptsSummary}</span>
        `;
      }
      if (riskBadgeEl) {
        riskBadgeEl.textContent = `+${hMsl.toFixed(1)} ม.รทก. | ${assessment.estimatedFloodedSqkm.toFixed(0)} ตร.กม.`;
        riskBadgeEl.style.background = hMsl >= 2.8 ? '#dc2626' : (hMsl >= 2.2 ? '#ea580c' : (hMsl >= 1.5 ? '#ca8a04' : '#16a34a'));
      }

      document.querySelectorAll('[data-msl-preset]').forEach((btn) => {
        btn.classList.toggle('active-preset', Math.abs(Number(btn.getAttribute('data-msl-preset')) - hMsl) < 0.05);
      });
    }

    sliderEl.addEventListener('input', updateMsl);
    sliderEl.addEventListener('change', updateMsl);

    document.querySelectorAll('[data-msl-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sliderEl.value = btn.getAttribute('data-msl-preset');
        updateMsl();
      });
    });

    document.getElementById('input-basemap')?.addEventListener('change', (e) => {
      mslFloodMap.setBasemap(e.target.value);
    });

    officeLabelsToggle?.addEventListener('change', (e) => {
      mslFloodMap.setOfficeLabelsVisible(e.target.checked);
    });

    document.getElementById('btn-map-reset')?.addEventListener('click', () => {
      if (mslFloodMap.boundaryBounds && mslFloodMap.map) {
        mslFloodMap.map.fitBounds(mslFloodMap.boundaryBounds, { padding: [18, 18] });
      }
    });

    bindSplitMapFullscreen({
      buttonEl: document.getElementById('btn-map-fullscreen'),
      cardEl: document.querySelector('.split-map-card'),
      mapInstance: mslFloodMap
    });

    updateMsl();
  } catch (err) {
    console.error(err);
    if (bannerEl) {
      bannerEl.className = 'status-banner error';
      bannerEl.innerHTML = `<strong>ไม่สามารถโหลดข้อมูลระดับความสูง DEM ได้:</strong> ${err.message}`;
    }
  }
}

initMslFloodApp();
