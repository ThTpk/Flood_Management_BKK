/**
 * dataLoader.js
 * โหลดชุดข้อมูล GIS และพารามิเตอร์แบบจำลองน้ำท่วมกรุงเทพมหานคร (50 เขต / 6 กลุ่มเขต) แบบคู่ขนาน
 */

export async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`โหลดไฟล์ ${path} ไม่สำเร็จ (${response.status})`);
  }
  return response.json();
}

export async function loadCoreMapDatasets() {
  const [
    bkkParams,
    demData,
    boundaryGeoJson,
    waterwaysGeoJson,
    canalModelData,
    icsSpecData
  ] = await Promise.all([
    loadJson('./data/bkk_parameters.json'),
    loadJson('./data/bkk_dem_elevation.json'),
    loadJson('./data/bkk_boundary.geojson'),
    loadJson('./data/bkk_waterways.geojson'),
    loadJson('./data/canal_capacity_model.json'),
    loadJson('./data/ics_system_spec.json')
  ]);

  return {
    bkkParams,
    demData,
    boundaryGeoJson,
    waterwaysGeoJson,
    canalModelData,
    icsSpecData
  };
}

export async function loadOperationalDatasets() {
  const [
    drainageData,
    actionChecklists,
    incidentMatrix,
    floodResponseData
  ] = await Promise.all([
    loadJson('./data/drainage_rainfall_tiers.json'),
    loadJson('./data/action_checklists.json'),
    loadJson('./data/incident_action_matrix.json'),
    loadJson('./data/flood_response_operational_data.json')
  ]);

  return {
    drainageData,
    actionChecklists,
    incidentMatrix,
    floodResponseData
  };
}
