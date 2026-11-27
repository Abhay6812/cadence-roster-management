import * as THREE from 'three';
import {
  Assignment,
  Brand,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessDefinition,
  PublicHoliday,
} from '../../types/roster';
import {
  evaluateCoverageGrid,
  getEmployeeDailyAllocations,
} from '../../engine/scheduler';
import {
  formatShortDate,
  getDayNumber,
  getEntryKey,
  getMonthDays,
} from '../../utils/dateUtils';

export type Template3DId =
  | 'skyline'
  | 'network'
  | 'load_matrix'
  | 'risk_radar'
  | 'pod_balance';

export type StudioFinish = 'daylight' | 'obsidian';

export interface PickedItemMeta {
  title: string;
  subtitle: string;
  detail: string;
  metric: string;
  severity: 'nominal' | 'warning' | 'critical' | 'neutral';
  date?: string;
  brandId?: string;
  processId?: string;
  employeeId?: string;
}

export interface BuiltTemplateScene {
  group: THREE.Group;
  pickables: THREE.Object3D[];
  resolveHit: (hit: THREE.Intersection) => PickedItemMeta | null;
  applyScale: (verticalScale: number) => void;
  dispose: () => void;
}

export interface TemplateBuildInput {
  templateId: Template3DId;
  finish: StudioFinish;
  roster: MonthlyRoster;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  maxAnisotropy: number;
  isSoftwareGl: boolean;
}

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

function createPlinthGridTexture(
  finish: StudioFinish,
  maxAnisotropy: number,
  radial = false
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const isDark = finish === 'obsidian';
  ctx.fillStyle = isDark ? '#141923' : '#f4f4f6';
  ctx.fillRect(0, 0, size, size);

  if (radial) {
    const cx = size / 2;
    const cy = size / 2;
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(24, 24, 27, 0.09)';
    ctx.lineWidth = 1.5;
    for (let r = 80; r <= 460; r += 76) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let a = 0; a < 31; a++) {
      const ang = (a / 31) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 80, cy + Math.sin(ang) * 80);
      ctx.lineTo(cx + Math.cos(ang) * 465, cy + Math.sin(ang) * 465);
      ctx.stroke();
    }
  } else {
    const step = 64;
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(24, 24, 27, 0.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += step) {
      ctx.beginPath();
      ctx.moveTo(i + 0.5, 0);
      ctx.lineTo(i + 0.5, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i + 0.5);
      ctx.lineTo(size, i + 0.5);
      ctx.stroke();
    }

    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(24, 24, 27, 0.13)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += step * 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (!radial) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
  }
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.needsUpdate = true;
  return tex;
}

function createRoundedPlateGeometry(
  width: number,
  depth: number,
  height: number,
  radius: number
): THREE.ExtrudeGeometry {
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.min(radius, hw * 0.4, hd * 0.4);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildStudioStage(
  width: number,
  depth: number,
  finish: StudioFinish,
  maxAnisotropy: number,
  track: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  },
  radial = false
): THREE.Group {
  const stage = new THREE.Group();
  const isDark = finish === 'obsidian';

  const gridTex = createPlinthGridTexture(finish, maxAnisotropy, radial);
  track.textures.push(gridTex);

  if (radial) {
    const radius = Math.max(width, depth) / 2;
    const subGeo = new THREE.CylinderGeometry(radius + 0.5, radius + 0.7, 0.28, 64);
    const subMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1e293b : 0xd4d4d8,
      roughness: 0.28,
      metalness: 0.78,
    });
    const subMesh = new THREE.Mesh(subGeo, subMat);
    subMesh.position.y = -0.22;
    subMesh.receiveShadow = true;
    stage.add(subMesh);

    const topGeo = new THREE.CylinderGeometry(radius, radius, 0.14, 64);
    const topMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.72,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = -0.07;
    topMesh.receiveShadow = true;
    stage.add(topMesh);
    track.geometries.push(subGeo, topGeo);
    track.materials.push(subMat, topMat);
  } else {
    const subGeo = createRoundedPlateGeometry(width + 1.1, depth + 1.1, 0.24, 0.5);
    const subMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1e293b : 0xd4d4d8,
      roughness: 0.28,
      metalness: 0.78,
    });
    const subMesh = new THREE.Mesh(subGeo, subMat);
    subMesh.position.y = -0.34;
    subMesh.receiveShadow = true;
    stage.add(subMesh);
    track.geometries.push(subGeo);
    track.materials.push(subMat);

    const topGeo = createRoundedPlateGeometry(width, depth, 0.14, 0.35);
    const topMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.72,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = -0.14;
    topMesh.receiveShadow = true;
    stage.add(topMesh);
    track.geometries.push(topGeo);
    track.materials.push(topMat);
  }

  // Soft radial contact shadow plane
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(128, 128, 24, 128, 128, 128);
  grad.addColorStop(0, isDark ? 'rgba(0,0,0,0.65)' : 'rgba(15,23,42,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 256, 256);

  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  const shadowGeo = new THREE.PlaneGeometry(width * 1.35, depth * 1.35);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.38;
  stage.add(shadowPlane);
  track.textures.push(shadowTex);
  track.geometries.push(shadowGeo);
  track.materials.push(shadowMat);

  return stage;
}

export function buildTemplateScene(input: TemplateBuildInput): BuiltTemplateScene {
  const {
    templateId,
    finish,
    roster,
    pods,
    processes,
    brands,
    employees,
    assignments,
    holidays,
    maxAnisotropy,
    isSoftwareGl,
  } = input;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const track = { geometries, materials, textures };

  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const isDark = finish === 'obsidian';

  const days = getMonthDays(roster.month);
  const podsById = new Map(pods.map((p) => [p.id, p]));
  const employeesById = new Map(employees.map((e) => [e.id, e]));

  let resolveHit: (hit: THREE.Intersection) => PickedItemMeta | null = () => null;
  let applyScale: (verticalScale: number) => void = () => {};

  if (templateId === 'skyline') {
    // TEMPLATE 01: Brand Coverage Skyline (Brands x Days)
    const cols = days.length;
    const rows = brands.length;
    const cellStepX = 0.72;
    const cellStepZ = 0.92;
    const stageW = cols * cellStepX + 3.2;
    const stageD = rows * cellStepZ + 2.8;

    root.add(buildStudioStage(stageW, stageD, finish, maxAnisotropy, track));

    const coverageGrid = evaluateCoverageGrid(roster.month, roster.entries, {
      pods,
      processes,
      brands,
      employees,
      assignments,
      holidays,
    });

    const totalInstances = rows * cols;
    const padGeo = new THREE.BoxGeometry(0.56, 0.08, 0.68);
    const padMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x263042 : 0xe4e4e7,
      roughness: 0.45,
      metalness: 0.35,
    });
    const padInst = new THREE.InstancedMesh(padGeo, padMat, totalInstances);
    padInst.receiveShadow = true;

    const colGeo = new THREE.BoxGeometry(0.46, 1, 0.56);
    colGeo.translate(0, 0.5, 0);
    const colMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.18,
    });
    const colInst = new THREE.InstancedMesh(colGeo, colMat, totalInstances);
    colInst.castShadow = true;
    colInst.receiveShadow = true;

    const capGeo = new THREE.BoxGeometry(0.48, 0.09, 0.58);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.84,
    });
    const capInst = new THREE.InstancedMesh(capGeo, capMat, totalInstances);

    geometries.push(padGeo, colGeo, capGeo);
    materials.push(padMat, colMat, capMat);

    const baseHeights: number[] = new Array(totalInstances).fill(0.15);
    const basePositions: { x: number; z: number }[] = new Array(totalInstances);
    const metaList: PickedItemMeta[] = new Array(totalInstances);

    const startX = -((cols - 1) * cellStepX) / 2;
    const startZ = -((rows - 1) * cellStepZ) / 2;

    let idx = 0;
    for (let r = 0; r < rows; r++) {
      const brand = brands[r];
      const brandAsgs = assignments.filter((a) => a.brandId === brand.id);
      const uniqueStaff = new Set(brandAsgs.map((a) => a.employeeId)).size;
      const structureTag =
        uniqueStaff <= 1 ? 'Single-resource' : `${uniqueStaff} assigned staff`;

      const railGeo = new THREE.BoxGeometry(0.32, 0.16, 0.56);
      const railMat = new THREE.MeshStandardMaterial({
        color: uniqueStaff <= 1 ? 0x64748b : 0x2563eb,
        roughness: 0.25,
        metalness: 0.72,
      });
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(startX - 0.85, 0.08, startZ + r * cellStepZ);
      rail.castShadow = true;
      root.add(rail);
      geometries.push(railGeo);
      materials.push(railMat);

      for (let c = 0; c < cols; c++) {
        const date = days[c];
        const x = startX + c * cellStepX;
        const z = startZ + r * cellStepZ;
        basePositions[idx] = { x, z };

        _pos.set(x, 0.04, z);
        _quat.identity();
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);
        padInst.setMatrixAt(idx, _mat4);

        let operatingProcs = 0;
        let coveredProcs = 0;
        let uncoveredProcs = 0;
        let understaffedProcs = 0;
        let totalReq = 0;
        let totalAct = 0;
        let firstBadProcId: string | undefined;
        const procSummaries: string[] = [];

        for (const p of brand.processes) {
          const cell = coverageGrid[`${brand.id}::${p.processId}::${date}`];
          if (!cell || !cell.isOperating) continue;
          operatingProcs += 1;
          totalReq += cell.required;
          totalAct += cell.actual;
          if (cell.status === 'covered') coveredProcs += 1;
          else if (cell.status === 'uncovered') {
            uncoveredProcs += 1;
            if (!firstBadProcId) firstBadProcId = p.processId;
          } else if (cell.status === 'understaffed') {
            understaffedProcs += 1;
            if (!firstBadProcId) firstBadProcId = p.processId;
          }
          procSummaries.push(`${p.processId} ${cell.actual}/${cell.required}`);
        }

        let height = 0.12;
        let severity: PickedItemMeta['severity'] = 'neutral';
        if (operatingProcs === 0) {
          _color.setHex(isDark ? 0x334155 : 0xd4d4d8);
          height = 0.14;
        } else if (uncoveredProcs > 0) {
          _color.setHex(0xdc2626);
          height = 2.65;
          severity = 'critical';
        } else if (understaffedProcs > 0) {
          _color.setHex(0xd97706);
          height = 2.05;
          severity = 'warning';
        } else {
          _color.setHex(0x16a34a);
          height = 0.85 + Math.min(totalReq, 4) * 0.34;
          severity = 'nominal';
        }

        baseHeights[idx] = height;
        colInst.setColorAt(idx, _color);

        const capColor =
          severity === 'critical'
            ? 0xfca5a5
            : severity === 'warning'
            ? 0xfcd34d
            : severity === 'nominal'
            ? 0x86efac
            : isDark
            ? 0x475569
            : 0xa1a1aa;
        capInst.setColorAt(idx, _color.setHex(capColor));

        metaList[idx] = {
          title: `${brand.name} · ${formatShortDate(date)}`,
          subtitle: `${podsById.get(brand.podId)?.name ?? ''} · ${structureTag}`,
          detail:
            operatingProcs === 0
              ? 'Non-operating calendar day for all assigned processes.'
              : procSummaries.join(' · '),
          metric:
            operatingProcs === 0
              ? 'OFF DAY'
              : `${totalAct}/${totalReq} staff · ${coveredProcs}/${operatingProcs} processes met`,
          severity,
          date,
          brandId: brand.id,
          processId: firstBadProcId,
        };

        idx += 1;
      }
    }

    padInst.instanceMatrix.needsUpdate = true;
    padInst.computeBoundingSphere();

    applyScale = (verticalScale: number) => {
      for (let i = 0; i < totalInstances; i++) {
        const { x, z } = basePositions[i];
        const h = baseHeights[i] * verticalScale;
        _pos.set(x, 0.08, z);
        _quat.identity();
        _scale.set(1, h, 1);
        _mat4.compose(_pos, _quat, _scale);
        colInst.setMatrixAt(i, _mat4);

        _pos.set(x, 0.08 + h + 0.045, z);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);
        capInst.setMatrixAt(i, _mat4);
      }
      colInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      colInst.computeBoundingSphere();
      capInst.computeBoundingSphere();
    };
    applyScale(1);

    root.add(padInst, colInst, capInst);
    pickables.push(colInst);

    resolveHit = (hit) => {
      if (hit.object === colInst && hit.instanceId !== undefined) {
        return metaList[hit.instanceId] ?? null;
      }
      return null;
    };
  } else if (templateId === 'network') {
    // TEMPLATE 02: Pod & Brand Dependency Topology
    const stageSize = 24;
    root.add(buildStudioStage(stageSize, stageSize, finish, maxAnisotropy, track));

    const hubGroup = new THREE.Group();
    const hubRingGeo = new THREE.TorusGeometry(2.1, 0.14, 16, 64);
    hubRingGeo.rotateX(Math.PI / 2);
    const hubRingMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x94a3b8 : 0x52525b,
      roughness: 0.22,
      metalness: 0.88,
    });
    const hubRing = new THREE.Mesh(hubRingGeo, hubRingMat);
    hubRing.position.y = 0.22;
    hubGroup.add(hubRing);

    const hubCoreGeo = new THREE.CylinderGeometry(0.95, 1.15, 0.55, 24);
    const hubCoreMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1e293b : 0xe4e4e7,
      roughness: 0.45,
      metalness: 0.3,
    });
    const hubCore = new THREE.Mesh(hubCoreGeo, hubCoreMat);
    hubCore.position.y = 0.275;
    hubCore.castShadow = true;
    hubGroup.add(hubCore);

    const hubBeaconGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.72, 24);
    const hubBeaconMat = new THREE.MeshPhysicalMaterial({
      color: 0x2563eb,
      roughness: 0.12,
      metalness: 0.1,
      transmission: isSoftwareGl ? 0 : 0.7,
      transparent: isSoftwareGl,
      opacity: isSoftwareGl ? 0.65 : 1,
      ior: 1.5,
      thickness: 0.8,
      clearcoat: 1.0,
    });
    const hubBeacon = new THREE.Mesh(hubBeaconGeo, hubBeaconMat);
    hubBeacon.position.y = 0.65;
    hubGroup.add(hubBeacon);
    root.add(hubGroup);
    geometries.push(hubRingGeo, hubCoreGeo, hubBeaconGeo);
    materials.push(hubRingMat, hubCoreMat, hubBeaconMat);

    const brandConflictCounts = new Map<string, number>();
    for (const c of roster.conflicts) {
      if (c.severity === 'critical' && c.brandId) {
        brandConflictCounts.set(
          c.brandId,
          (brandConflictCounts.get(c.brandId) ?? 0) + 1
        );
      }
    }

    const podCenters = [
      new THREE.Vector3(-5.8, 0, -5.8),
      new THREE.Vector3(5.8, 0, -5.8),
      new THREE.Vector3(-5.8, 0, 5.8),
      new THREE.Vector3(5.8, 0, 5.8),
    ];

    const empPositions = new Map<string, THREE.Vector3>();
    const brandPositions = new Map<string, THREE.Vector3>();
    const meshMetaMap = new Map<THREE.Object3D, PickedItemMeta>();
    const elevatableNodes: { obj: THREE.Object3D; baseY: number }[] = [];

    const podBaseGeo = new THREE.CylinderGeometry(1.15, 1.32, 0.28, 8);
    const podShaftGeo = new THREE.CylinderGeometry(0.32, 0.48, 1.9, 8);
    const podCollarGeo = new THREE.TorusGeometry(0.48, 0.07, 12, 24);
    podCollarGeo.rotateX(Math.PI / 2);
    const podCrownGeo = new THREE.OctahedronGeometry(0.42, 0);

    const empBaseGeo = new THREE.CylinderGeometry(0.34, 0.4, 0.18, 16);
    const empBodyGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.82, 16);
    const empCapGeo = new THREE.SphereGeometry(0.22, 16, 12);

    const brandSingleGeo = new THREE.BoxGeometry(0.85, 0.72, 0.85);
    const brandMultiGeo = new THREE.BoxGeometry(1.18, 1.05, 0.92);
    const brandCapGeo = new THREE.BoxGeometry(0.68, 0.16, 0.68);

    geometries.push(
      podBaseGeo,
      podShaftGeo,
      podCollarGeo,
      podCrownGeo,
      empBaseGeo,
      empBodyGeo,
      empCapGeo,
      brandSingleGeo,
      brandMultiGeo,
      brandCapGeo
    );

    const podMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x334155 : 0x27272a,
      roughness: 0.32,
      metalness: 0.75,
    });
    const empMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      roughness: 0.35,
      metalness: 0.25,
    });
    const empLeadMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.22,
      metalness: 0.68,
    });
    const brandOkMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.38,
      metalness: 0.2,
    });
    const brandWarnMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.32,
      metalness: 0.25,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xcbd5e1 : 0x71717a,
      roughness: 0.2,
      metalness: 0.88,
    });
    const linkNormalMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x475569 : 0x94a3b8,
      roughness: 0.4,
      metalness: 0.4,
    });
    const linkAlertMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.3,
      metalness: 0.3,
    });

    materials.push(
      podMat,
      empMat,
      empLeadMat,
      brandOkMat,
      brandWarnMat,
      trimMat,
      linkNormalMat,
      linkAlertMat
    );

    pods.forEach((pod, pIdx) => {
      const center =
        podCenters[pIdx] ??
        new THREE.Vector3(
          Math.cos((pIdx / pods.length) * Math.PI * 2) * 6,
          0,
          Math.sin((pIdx / pods.length) * Math.PI * 2) * 6
        );

      const podEmps = employees.filter((e) => e.podId === pod.id);
      const podBrands = brands.filter((b) => b.podId === pod.id);
      const lead = employeesById.get(pod.leadId);

      const tower = new THREE.Group();
      tower.position.copy(center);
      const bMesh = new THREE.Mesh(podBaseGeo, podMat);
      bMesh.position.y = 0.14;
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      const sMesh = new THREE.Mesh(podShaftGeo, podMat);
      sMesh.position.y = 1.2;
      sMesh.castShadow = true;
      const cMesh = new THREE.Mesh(podCollarGeo, trimMat);
      cMesh.position.y = 2.05;
      const crMesh = new THREE.Mesh(podCrownGeo, empLeadMat);
      crMesh.position.y = 2.6;
      tower.add(bMesh, sMesh, cMesh, crMesh);
      root.add(tower);

      elevatableNodes.push({ obj: crMesh, baseY: 2.6 });
      pickables.push(sMesh, crMesh);
      const podMeta: PickedItemMeta = {
        title: `${pod.name} · Lead: ${lead?.name ?? 'TBD'}`,
        subtitle: pod.focus,
        detail: `${podEmps.length} specialists managing ${podBrands.length} D2C brands`,
        metric: `${podBrands.filter((b) => (brandConflictCounts.get(b.id) ?? 0) === 0).length}/${podBrands.length} brands 100% covered`,
        severity: podBrands.some((b) => (brandConflictCounts.get(b.id) ?? 0) > 0)
          ? 'warning'
          : 'nominal',
      };
      meshMetaMap.set(sMesh, podMeta);
      meshMetaMap.set(crMesh, podMeta);

      const hubCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.4, 0),
        new THREE.Vector3(center.x * 0.5, 1.35, center.z * 0.5),
        new THREE.Vector3(center.x, 0.4, center.z)
      );
      const hubTubeGeo = new THREE.TubeGeometry(hubCurve, 20, 0.045, 8, false);
      const hubTube = new THREE.Mesh(hubTubeGeo, trimMat);
      root.add(hubTube);
      geometries.push(hubTubeGeo);

      podEmps.forEach((emp, eIdx) => {
        const angle = (eIdx / Math.max(1, podEmps.length)) * Math.PI * 2;
        const radius = 2.25;
        const ex = center.x + Math.cos(angle) * radius;
        const ez = center.z + Math.sin(angle) * radius;
        empPositions.set(emp.id, new THREE.Vector3(ex, 0.5, ez));

        const empGroup = new THREE.Group();
        empGroup.position.set(ex, 0, ez);
        const eb = new THREE.Mesh(empBaseGeo, trimMat);
        eb.position.y = 0.09;
        const eBody = new THREE.Mesh(
          empBodyGeo,
          emp.role === 'Pod Lead' ? empLeadMat : empMat
        );
        eBody.position.y = 0.58;
        eBody.castShadow = true;
        const eCap = new THREE.Mesh(empCapGeo, trimMat);
        eCap.position.y = 1.05;
        empGroup.add(eb, eBody, eCap);
        root.add(empGroup);

        const empAsgs = assignments.filter((a) => a.employeeId === emp.id);
        const empConflicts = roster.conflicts.filter(
          (c) => c.severity === 'critical' && c.employeeId === emp.id
        ).length;
        const eMeta: PickedItemMeta = {
          title: emp.name,
          subtitle: `${emp.role} · ${pod.name}`,
          detail:
            empAsgs.length > 0
              ? `Assigned: ${empAsgs.map((a) => brands.find((b) => b.id === a.brandId)?.name).join(', ')}`
              : 'Pod float & escalation backup resource',
          metric: `${emp.skills.join('/')} · ${empConflicts} conflict(s)`,
          severity: empConflicts > 0 ? 'critical' : 'nominal',
          employeeId: emp.id,
        };
        pickables.push(eBody);
        meshMetaMap.set(eBody, eMeta);
        elevatableNodes.push({ obj: eCap, baseY: 1.05 });
      });

      podBrands.forEach((brand, bIdx) => {
        const angle =
          ((bIdx + 0.5) / Math.max(1, podBrands.length)) * Math.PI * 2 + 0.25;
        const radius = 4.15;
        const bx = center.x + Math.cos(angle) * radius;
        const bz = center.z + Math.sin(angle) * radius;
        brandPositions.set(brand.id, new THREE.Vector3(bx, 0.5, bz));

        const brandAsgs = assignments.filter((a) => a.brandId === brand.id);
        const isMulti = new Set(brandAsgs.map((a) => a.employeeId)).size > 1;
        const cCount = brandConflictCounts.get(brand.id) ?? 0;

        const bGroup = new THREE.Group();
        bGroup.position.set(bx, 0, bz);
        const mainBlock = new THREE.Mesh(
          isMulti ? brandMultiGeo : brandSingleGeo,
          cCount > 0 ? brandWarnMat : brandOkMat
        );
        mainBlock.position.y = isMulti ? 0.525 : 0.36;
        mainBlock.castShadow = true;
        mainBlock.receiveShadow = true;
        const capBlock = new THREE.Mesh(brandCapGeo, trimMat);
        capBlock.position.y = isMulti ? 1.13 : 0.8;
        bGroup.add(mainBlock, capBlock);
        root.add(bGroup);

        const firstConflict = roster.conflicts.find(
          (c) => c.severity === 'critical' && c.brandId === brand.id
        );
        const bMeta: PickedItemMeta = {
          title: brand.name,
          subtitle: `${pod.name} · ${isMulti ? 'Multi-employee' : 'Single-resource'}`,
          detail: `${brand.processes.length} process(es): ${brand.processes
            .map((p) => p.processId)
            .join(', ')}`,
          metric: cCount > 0 ? `${cCount} uncovered day(s)` : '100% covered',
          severity: cCount > 0 ? 'critical' : 'nominal',
          brandId: brand.id,
          date: firstConflict?.date,
          processId: firstConflict?.processId,
        };
        pickables.push(mainBlock);
        meshMetaMap.set(mainBlock, bMeta);
        elevatableNodes.push({ obj: capBlock, baseY: isMulti ? 1.13 : 0.8 });
      });
    });

    for (const asg of assignments) {
      const p1 = empPositions.get(asg.employeeId);
      const p2 = brandPositions.get(asg.brandId);
      if (!p1 || !p2) continue;

      const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
      mid.y += 1.05;
      const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
      const tubeGeo = new THREE.TubeGeometry(curve, 16, 0.032, 6, false);
      const hasConflict = (brandConflictCounts.get(asg.brandId) ?? 0) > 0;
      const tubeMesh = new THREE.Mesh(
        tubeGeo,
        hasConflict ? linkAlertMat : linkNormalMat
      );
      root.add(tubeMesh);
      geometries.push(tubeGeo);
    }

    applyScale = (verticalScale: number) => {
      for (const node of elevatableNodes) {
        node.obj.position.y = node.baseY * verticalScale;
      }
    };

    resolveHit = (hit) => meshMetaMap.get(hit.object) ?? null;
  } else if (templateId === 'risk_radar') {
    // TEMPLATE 04: 3D Conflict & Risk Radar (31-day Polar Dial)
    const radiusMax = 11.5;
    root.add(buildStudioStage(radiusMax * 2, radiusMax * 2, finish, maxAnisotropy, track, true));

    // Central calibrated radar hub
    const coreRingGeo = new THREE.TorusGeometry(2.3, 0.1, 14, 64);
    coreRingGeo.rotateX(Math.PI / 2);
    const coreRingMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x64748b : 0x52525b,
      roughness: 0.25,
      metalness: 0.85,
    });
    const coreRing = new THREE.Mesh(coreRingGeo, coreRingMat);
    coreRing.position.y = 0.12;
    root.add(coreRing);

    const midRingGeo = new THREE.TorusGeometry(6.4, 0.07, 12, 64);
    midRingGeo.rotateX(Math.PI / 2);
    const midRing = new THREE.Mesh(midRingGeo, coreRingMat);
    midRing.position.y = 0.08;
    root.add(midRing);

    const spireGeo = new THREE.CylinderGeometry(0.18, 0.65, 2.2, 24);
    const spireMat = new THREE.MeshStandardMaterial({
      color: roster.summary.criticalConflicts > 0 ? 0xdc2626 : 0x16a34a,
      roughness: 0.25,
      metalness: 0.6,
    });
    const spire = new THREE.Mesh(spireGeo, spireMat);
    spire.position.y = 1.1;
    spire.castShadow = true;
    root.add(spire);
    geometries.push(coreRingGeo, midRingGeo, spireGeo);
    materials.push(coreRingMat, spireMat);

    // Build radial columns: for each day (angle), plot Multi-Employee ring (inner) + Single-Resource ring (outer)
    const coverageGrid = evaluateCoverageGrid(roster.month, roster.entries, {
      pods,
      processes,
      brands,
      employees,
      assignments,
      holidays,
    });

    const brandAssigneeSets = new Map<string, Set<string>>();
    for (const b of brands) brandAssigneeSets.set(b.id, new Set());
    for (const a of assignments) brandAssigneeSets.get(a.brandId)?.add(a.employeeId);

    const totalSlots = days.length * 2;
    const beaconGeo = new THREE.CylinderGeometry(0.32, 0.42, 1, 16);
    beaconGeo.translate(0, 0.5, 0);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.35,
    });
    const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, totalSlots);
    beaconInst.castShadow = true;
    beaconInst.receiveShadow = true;
    geometries.push(beaconGeo);
    materials.push(beaconMat);

    const baseHeights: number[] = new Array(totalSlots);
    const basePos: { x: number; z: number }[] = new Array(totalSlots);
    const metaList: PickedItemMeta[] = new Array(totalSlots);

    let i = 0;
    days.forEach((date, dIdx) => {
      const angle = (dIdx / days.length) * Math.PI * 2 - Math.PI / 2;

      (['multi', 'single'] as const).forEach((ringType) => {
        const rad = ringType === 'multi' ? 4.4 : 8.6;
        const x = Math.cos(angle) * rad;
        const z = Math.sin(angle) * rad;
        basePos[i] = { x, z };

        let opCount = 0;
        let gapCount = 0;
        let shortCount = 0;
        let firstConflict: { brandId: string; processId: string } | null = null;
        const gapBrands: string[] = [];

        for (const b of brands) {
          const isMulti = (brandAssigneeSets.get(b.id)?.size ?? 0) > 1;
          if ((ringType === 'multi') !== isMulti) continue;

          for (const p of b.processes) {
            const cell = coverageGrid[`${b.id}::${p.processId}::${date}`];
            if (!cell || !cell.isOperating) continue;
            opCount += 1;
            if (cell.status === 'uncovered') {
              gapCount += 1;
              gapBrands.push(`${b.name} (${p.processId})`);
              if (!firstConflict) firstConflict = { brandId: b.id, processId: p.processId };
            } else if (cell.status === 'understaffed') {
              shortCount += 1;
              gapBrands.push(`${b.name} (${p.processId})`);
              if (!firstConflict) firstConflict = { brandId: b.id, processId: p.processId };
            }
          }
        }

        let h = 0.45;
        let sev: PickedItemMeta['severity'] = 'nominal';
        if (gapCount > 0) {
          _color.setHex(0xdc2626);
          h = 1.6 + Math.min(gapCount, 4) * 0.7;
          sev = 'critical';
        } else if (shortCount > 0) {
          _color.setHex(0xd97706);
          h = 1.3 + shortCount * 0.5;
          sev = 'warning';
        } else if (opCount === 0) {
          _color.setHex(isDark ? 0x334155 : 0xd4d4d8);
          h = 0.2;
          sev = 'neutral';
        } else {
          _color.setHex(0x16a34a);
          h = 0.65;
        }

        baseHeights[i] = h;
        beaconInst.setColorAt(i, _color);

        metaList[i] = {
          title: `Day ${getDayNumber(date)} · ${
            ringType === 'multi' ? 'Multi-Employee Ring' : 'Single-Resource Ring'
          }`,
          subtitle: formatShortDate(date),
          detail:
            gapBrands.length > 0
              ? `Impacted: ${gapBrands.join(', ')}`
              : `All ${opCount} operating brand-process slots satisfied.`,
          metric:
            gapCount + shortCount > 0
              ? `${gapCount} gap · ${shortCount} understaffed`
              : `${opCount}/${opCount} met`,
          severity: sev,
          date,
          brandId: firstConflict?.brandId,
          processId: firstConflict?.processId,
        };

        i += 1;
      });
    });

    applyScale = (verticalScale: number) => {
      for (let k = 0; k < totalSlots; k++) {
        _pos.set(basePos[k].x, 0.04, basePos[k].z);
        _quat.identity();
        _scale.set(1, baseHeights[k] * verticalScale, 1);
        _mat4.compose(_pos, _quat, _scale);
        beaconInst.setMatrixAt(k, _mat4);
      }
      beaconInst.instanceMatrix.needsUpdate = true;
      beaconInst.computeBoundingSphere();
    };
    applyScale(1);

    root.add(beaconInst);
    pickables.push(beaconInst);
    resolveHit = (hit) => {
      if (hit.object === beaconInst && hit.instanceId !== undefined) {
        return metaList[hit.instanceId] ?? null;
      }
      return null;
    };
  } else if (templateId === 'pod_balance') {
    // TEMPLATE 05: Pod Capacity & Fairness Balance (4 Pod Architectural Platforms)
    root.add(buildStudioStage(22, 16, finish, maxAnisotropy, track));

    const coverageGrid = evaluateCoverageGrid(roster.month, roster.entries, {
      pods,
      processes,
      brands,
      employees,
      assignments,
      holidays,
    });

    const podSlotPositions = [-6.6, -2.2, 2.2, 6.6];
    const plinthGeo = new THREE.BoxGeometry(3.4, 0.25, 9.6);
    const barGeo = new THREE.BoxGeometry(0.95, 1, 0.95);
    barGeo.translate(0, 0.5, 0);
    const ringGeo = new THREE.TorusGeometry(1.25, 0.08, 12, 48);
    ringGeo.rotateX(Math.PI / 2);

    const plinthMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1e293b : 0xe4e4e7,
      roughness: 0.35,
      metalness: 0.55,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x94a3b8 : 0x52525b,
      roughness: 0.22,
      metalness: 0.85,
    });
    const staffMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      roughness: 0.32,
      metalness: 0.28,
    });
    const brandMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.35,
      metalness: 0.25,
    });
    const gapMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.3,
      metalness: 0.28,
    });
    const offMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.32,
      metalness: 0.4,
    });

    geometries.push(plinthGeo, barGeo, ringGeo);
    materials.push(plinthMat, trimMat, staffMat, brandMat, gapMat, offMat);

    const meshMeta = new Map<THREE.Object3D, PickedItemMeta>();
    const scaledBars: { mesh: THREE.Mesh; baseH: number }[] = [];

    pods.slice(0, 4).forEach((pod, idx) => {
      const px = podSlotPositions[idx] ?? idx * 4 - 6;
      const podEmps = employees.filter((e) => e.podId === pod.id);
      const podBrands = brands.filter((b) => b.podId === pod.id);
      const lead = employeesById.get(pod.leadId);

      // Pod coverage metrics
      let podOp = 0;
      let podCov = 0;
      for (const b of podBrands) {
        for (const p of b.processes) {
          for (const d of days) {
            const c = coverageGrid[`${b.id}::${p.processId}::${d}`];
            if (c?.isOperating) {
              podOp += 1;
              if (c.status === 'covered') podCov += 1;
            }
          }
        }
      }
      const podSla = podOp > 0 ? Math.round((podCov / podOp) * 1000) / 10 : 100;

      let podWeeklyOffs = 0;
      for (const e of podEmps) {
        for (const d of days) {
          if (roster.entries[getEntryKey(e.id, d)]?.status === 'WEEKLY_OFF') {
            podWeeklyOffs += 1;
          }
        }
      }
      const avgOffs =
        podEmps.length > 0 ? Math.round((podWeeklyOffs / podEmps.length) * 10) / 10 : 0;

      const base = new THREE.Mesh(plinthGeo, plinthMat);
      base.position.set(px, 0.125, 0);
      base.receiveShadow = true;
      base.castShadow = true;
      root.add(base);

      // 3 architectural pillars per Pod: Staff Count, Coverage SLA %, Avg Weekly Offs
      const pillars: { z: number; h: number; mat: THREE.Material; label: string; val: string }[] = [
        {
          z: -2.8,
          h: Math.max(0.8, podEmps.length * 0.42),
          mat: staffMat,
          label: 'Active Pod Headcount',
          val: `${podEmps.length} specialists · ${podBrands.length} brands`,
        },
        {
          z: 0,
          h: Math.max(0.8, (podSla / 100) * 4.2),
          mat: podSla < 100 ? gapMat : brandMat,
          label: 'Monthly SLA Coverage',
          val: `${podSla.toFixed(1)}% (${podCov}/${podOp} slots)`,
        },
        {
          z: 2.8,
          h: Math.max(0.8, avgOffs * 0.72),
          mat: offMat,
          label: 'Weekly-Off Fairness',
          val: `${avgOffs.toFixed(1)} avg offs / employee`,
        },
      ];

      for (const pil of pillars) {
        const bar = new THREE.Mesh(barGeo, pil.mat);
        bar.position.set(px, 0.25, pil.z);
        bar.scale.y = pil.h;
        bar.castShadow = true;
        bar.receiveShadow = true;
        root.add(bar);
        scaledBars.push({ mesh: bar, baseH: pil.h });

        const meta: PickedItemMeta = {
          title: `${pod.name} · ${pil.label}`,
          subtitle: `Lead: ${lead?.name ?? 'TBD'} · ${pod.focus}`,
          detail: `${podBrands.length} brands managed by ${podEmps.length} team members`,
          metric: pil.val,
          severity: podSla < 100 && pil.label.includes('SLA') ? 'critical' : 'nominal',
        };
        pickables.push(bar);
        meshMeta.set(bar, meta);
      }

      const ring = new THREE.Mesh(ringGeo, trimMat);
      ring.position.set(px, 0.3, 0);
      root.add(ring);
    });

    applyScale = (verticalScale: number) => {
      for (const item of scaledBars) {
        item.mesh.scale.y = item.baseH * verticalScale;
      }
    };

    resolveHit = (hit) => meshMeta.get(hit.object) ?? null;
  } else {
    // TEMPLATE 03: Monthly Team Load & Fairness Matrix (Employees x Days)
    const cols = days.length;
    const rows = employees.length;
    const cellStepX = 0.68;
    const cellStepZ = 0.72;
    const stageW = cols * cellStepX + 3.2;
    const stageD = rows * cellStepZ + 2.8;

    root.add(buildStudioStage(stageW, stageD, finish, maxAnisotropy, track));

    const totalInstances = rows * cols;
    const tileGeo = new THREE.BoxGeometry(0.54, 1, 0.54);
    tileGeo.translate(0, 0.5, 0);
    const tileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.22,
    });
    const tileInst = new THREE.InstancedMesh(tileGeo, tileMat, totalInstances);
    tileInst.castShadow = true;
    tileInst.receiveShadow = true;
    geometries.push(tileGeo);
    materials.push(tileMat);

    const conflictEmpDays = new Set<string>();
    for (const c of roster.conflicts) {
      if (c.severity === 'critical' && c.employeeId) {
        conflictEmpDays.add(`${c.employeeId}::${c.date}`);
      }
    }

    const baseHeights: number[] = new Array(totalInstances).fill(0.15);
    const basePositions: { x: number; z: number }[] = new Array(totalInstances);
    const metaList: PickedItemMeta[] = new Array(totalInstances);

    const startX = -((cols - 1) * cellStepX) / 2;
    const startZ = -((rows - 1) * cellStepZ) / 2;

    let idx = 0;
    for (let r = 0; r < rows; r++) {
      const emp = employees[r];
      const pod = podsById.get(emp.podId);

      const markerGeo = new THREE.BoxGeometry(0.28, 0.22, 0.5);
      const markerMat = new THREE.MeshStandardMaterial({
        color: emp.role === 'Pod Lead' ? 0x2563eb : 0x71717a,
        roughness: 0.28,
        metalness: 0.7,
      });
      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.position.set(startX - 0.8, 0.11, startZ + r * cellStepZ);
      root.add(marker);
      geometries.push(markerGeo);
      materials.push(markerMat);

      for (let c = 0; c < cols; c++) {
        const date = days[c];
        const x = startX + c * cellStepX;
        const z = startZ + r * cellStepZ;
        basePositions[idx] = { x, z };

        const entry = roster.entries[getEntryKey(emp.id, date)];
        const status = entry?.status ?? 'WORK';
        const allocs = getEmployeeDailyAllocations(emp.id, entry, assignments);
        const hasTempCover = (entry?.tempCovers?.length ?? 0) > 0;
        const hasConflict = conflictEmpDays.has(`${emp.id}::${date}`);

        let h = 0.18;
        let severity: PickedItemMeta['severity'] = 'neutral';
        if (hasConflict) {
          _color.setHex(0xdc2626);
          h = 2.45;
          severity = 'critical';
        } else if (status === 'WORK') {
          if (hasTempCover) {
            _color.setHex(0x2563eb);
            h = 1.65 + allocs.length * 0.45;
          } else {
            _color.setHex(0x16a34a);
            h = 0.75 + Math.max(1, allocs.length) * 0.48;
          }
          severity = 'nominal';
        } else if (status === 'WEEKLY_OFF') {
          _color.setHex(isDark ? 0x334155 : 0xd4d4d8);
          h = 0.16;
        } else if (status === 'PUBLIC_HOLIDAY') {
          _color.setHex(0x0284c7);
          h = 0.34;
        } else {
          _color.setHex(0xd97706);
          h = 0.92;
          severity = 'warning';
        }

        baseHeights[idx] = h;
        tileInst.setColorAt(idx, _color);

        metaList[idx] = {
          title: `${emp.name} · ${formatShortDate(date)}`,
          subtitle: `${emp.role} · ${pod?.name ?? ''}`,
          detail:
            status === 'WORK'
              ? allocs.length > 0
                ? `Covering ${allocs.length} brand(s)${hasTempCover ? ' (includes temp cover)' : ''}`
                : 'Active pod float capacity'
              : `Status: ${status.replace('_', ' ')}`,
          metric: hasConflict
            ? 'CONFLICT DETECTED'
            : status === 'WORK'
            ? `${allocs.length} brand load`
            : status,
          severity,
          date,
          employeeId: emp.id,
        };

        idx += 1;
      }
    }

    applyScale = (verticalScale: number) => {
      for (let i = 0; i < totalInstances; i++) {
        const { x, z } = basePositions[i];
        const h = baseHeights[i] * verticalScale;
        _pos.set(x, 0.02, z);
        _quat.identity();
        _scale.set(1, h, 1);
        _mat4.compose(_pos, _quat, _scale);
        tileInst.setMatrixAt(i, _mat4);
      }
      tileInst.instanceMatrix.needsUpdate = true;
      tileInst.computeBoundingSphere();
    };
    applyScale(1);

    root.add(tileInst);
    pickables.push(tileInst);

    resolveHit = (hit) => {
      if (hit.object === tileInst && hit.instanceId !== undefined) {
        return metaList[hit.instanceId] ?? null;
      }
      return null;
    };
  }

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return {
    group: root,
    pickables,
    resolveHit,
    applyScale,
    dispose,
  };
}
