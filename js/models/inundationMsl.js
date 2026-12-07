/**
 * inundationMsl.js
 * โมดูลประเมินพื้นที่น้ำท่วมตามระดับความสูงจากระดับน้ำทะเลปานกลาง (m MSL / ม.รทก.) กรุงเทพมหานคร (1,566.58 ตร.กม.)
 */

export function assessInundationByMsl(grid, bkkParams, demData, boundaryGeoJson, floodLevelMsl) {
  const H = Number(floodLevelMsl);
  const vElevMap = demData?.verified_points_msl || {};
  const refAreaSqkm = boundaryGeoJson?.metadata?.area_sqkm_ref
    || bkkParams?.metadata?.target_area?.area_sqkm_from_geometry
    || 1566.578;

  let boundaryCells = 0;
  let floodedBoundaryCells = 0;
  let maxDepthM = 0;
  let sumDepthFlooded = 0;

  for (const cell of grid.cells) {
    const depth = Math.max(0, H - cell.elevationM);
    cell.mslFloodDepthM = depth;
    cell.isFloodedByMsl = depth > 0;

    if (cell.inBoundary) {
      boundaryCells++;
      if (depth > 0) {
        floodedBoundaryCells++;
        sumDepthFlooded += depth;
        if (depth > maxDepthM) maxDepthM = depth;
      }
    }
  }

  const totalCells = boundaryCells || grid.cells.length || 1;
  const floodedPct = (floodedBoundaryCells / totalCells) * 100;
  const estimatedFloodedSqkm = (floodedPct / 100) * refAreaSqkm;
  const avgDepthFloodedM = floodedBoundaryCells > 0 ? sumDepthFlooded / floodedBoundaryCells : 0;

  const verifiedAssessment = (bkkParams?.spatial_reference?.verified_points || [])
    .map((pt) => {
      const groundMsl = Number(vElevMap[pt.id] ?? 2.0);
      const depthM = Math.max(0, H - groundMsl);
      const clearanceM = groundMsl - H;
      return {
        id: pt.id,
        name_th: pt.name_th,
        category: pt.category,
        lat: pt.lat,
        lon: pt.lon,
        groundMsl,
        isFlooded: depthM > 0,
        depthM,
        clearanceM,
        source: pt.source
      };
    })
    .sort((a, b) => a.groundMsl - b.groundMsl);

  const zones = bkkParams?.hydrology_and_hydraulics?.subzones_bkk_6_groups?.zones || [];
  const zoneGroupInundation = zones.map((z) => {
    const zCells = grid.cells.filter((c) => c.inBoundary && c.zoneGroupId === z.id);
    const zFlooded = zCells.filter((c) => c.isFloodedByMsl);
    const pct = zCells.length ? (zFlooded.length / zCells.length) * 100 : 0;
    const minGround = zCells.length ? Math.min(...zCells.map((c) => c.elevationM)) : 0;
    const maxGround = zCells.length ? Math.max(...zCells.map((c) => c.elevationM)) : 0;
    const meanGround = zCells.length ? zCells.reduce((s, c) => s + c.elevationM, 0) / zCells.length : 1.5;
    const maxZDepth = zFlooded.length ? Math.max(...zFlooded.map((c) => c.mslFloodDepthM)) : 0;

    return {
      id: z.id,
      name_th: z.name_th,
      areaKm2: z.area_sqkm,
      refPointMsl: meanGround,
      minGroundMsl: minGround,
      maxGroundMsl: maxGround,
      floodedPct: pct,
      maxDepthM: maxZDepth,
      refPointFlooded: H > meanGround,
      refPointDepthM: Math.max(0, H - meanGround)
    };
  });

  return {
    floodLevelMsl: H,
    floodedCells: floodedBoundaryCells,
    totalCells,
    floodedPct,
    refAreaSqkm,
    estimatedFloodedSqkm,
    maxDepthM,
    avgDepthFloodedM,
    verifiedAssessment,
    zoneGroupInundation,
    villageInundation: zoneGroupInundation
  };
}
