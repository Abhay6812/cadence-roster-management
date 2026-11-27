import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  RotateCcw,
  UserPlus,
  BookmarkPlus,
  X,
} from 'lucide-react';
import {
  Assignment,
  Brand,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessDefinition,
  PublicHoliday,
} from '../types/roster';
import {
  buildTemplateScene,
  BuiltTemplateScene,
  PickedItemMeta,
  StudioFinish,
  Template3DId,
} from './three/templatesBuilder';

interface Custom3DPreset {
  id: string;
  name: string;
  templateId: Template3DId;
  finish: StudioFinish;
  verticalScale: number;
  cameraPreset: CameraPreset;
}

interface Roster3DTemplatesProps {
  roster: MonthlyRoster;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  onAssignBackup?: (
    backupEmployeeId: string,
    date: string,
    brandId: string,
    processId: string
  ) => void;
  onQuickAddBrand?: () => void;
  onQuickAddEmployee?: () => void;
}

type CameraPreset = 'isometric' | 'top' | 'horizon';

const TEMPLATE_OPTIONS: { id: Template3DId; label: string; caption: string }[] = [
  {
    id: 'skyline',
    label: '01. Skyline',
    caption: 'Brands × Days SLA heightfield',
  },
  {
    id: 'network',
    label: '02. Topology',
    caption: 'Pods, Leads & dependency splines',
  },
  {
    id: 'load_matrix',
    label: '03. Team Load',
    caption: '32 Staff × 31 Days workload matrix',
  },
  {
    id: 'risk_radar',
    label: '04. Risk Radar',
    caption: '31-day polar conflict & SLA dial',
  },
  {
    id: 'pod_balance',
    label: '05. Pod Balance',
    caption: 'Pod headcount, SLA & off-day fairness',
  },
];

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  isometric: { pos: [19, 15, 21], target: [0, 0.5, 0] },
  top: { pos: [0, 29, 0.1], target: [0, 0, 0] },
  horizon: { pos: [0, 5.2, 26], target: [0, 1.0, 0] },
};

const PRESET_STORAGE_KEY = 'cadence_3d_custom_presets_v1';

const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const Roster3DTemplates: React.FC<Roster3DTemplatesProps> = ({
  roster,
  pods,
  processes,
  brands,
  employees,
  assignments,
  holidays,
  onAssignBackup,
  onQuickAddBrand,
  onQuickAddEmployee,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [templateId, setTemplateId] = useState<Template3DId>('skyline');
  const [finish, setFinish] = useState<StudioFinish>('daylight');
  const [verticalScale, setVerticalScale] = useState<number>(1.0);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [inspected, setInspected] = useState<PickedItemMeta | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [customPresets, setCustomPresets] = useState<Custom3DPreset[]>(() => {
    try {
      const raw = localStorage.getItem(PRESET_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Custom3DPreset[]) : [];
    } catch {
      return [];
    }
  });
  const [showAddPreset, setShowAddPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  const builtRef = useRef<BuiltTemplateScene | null>(null);
  const scaleTargetRef = useRef<number>(1.0);
  const scaleCurrentRef = useRef<number>(1.0);
  const camTransitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({
    active: false,
    pos: CAMERA_PRESETS.isometric.pos,
    target: CAMERA_PRESETS.isometric.target,
  });
  const requestRenderRef = useRef<(() => void) | null>(null);
  const sceneContextRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    isSoftwareGl: boolean;
    hemi: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(customPresets));
    } catch {
      // ignore quota error
    }
  }, [customPresets]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser environment.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 620);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f4f6);
    scene.fog = new THREE.FogExp2(0xf4f4f6, 0.014);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 960) / (container.clientHeight || 620),
      0.1,
      160
    );
    camera.position.set(...CAMERA_PRESETS.isometric.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 8;
    controls.maxDistance = 52;
    controls.target.set(...CAMERA_PRESETS.isometric.target);
    controls.update();

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0xd4d4d8, 0.72);
    hemi.position.set(0, 30, 0);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e6, 1.55);
    keyLight.position.set(16, 26, 14);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 70;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    sceneContextRef.current = {
      scene,
      camera,
      renderer,
      isSoftwareGl,
      hemi,
      keyLight,
    };

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastClockTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        const now = performance.now();
        const dt = Math.min(0.1, (now - lastClockTime) / 1000);
        lastClockTime = now;

        let needsMoreFrames = false;

        const scaleDiff = Math.abs(scaleTargetRef.current - scaleCurrentRef.current);
        if (scaleDiff > 0.002 && builtRef.current) {
          scaleCurrentRef.current = THREE.MathUtils.damp(
            scaleCurrentRef.current,
            scaleTargetRef.current,
            10,
            dt
          );
          builtRef.current.applyScale(scaleCurrentRef.current);
          needsMoreFrames = true;
        } else if (scaleDiff > 0 && builtRef.current) {
          scaleCurrentRef.current = scaleTargetRef.current;
          builtRef.current.applyScale(scaleCurrentRef.current);
        }

        if (camTransitionRef.current.active) {
          _camGoalPos.set(...camTransitionRef.current.pos);
          _camGoalTarget.set(...camTransitionRef.current.target);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, 8, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, 8, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, 8, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, 8, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, 8, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, 8, dt);

          if (
            camera.position.distanceTo(_camGoalPos) < 0.08 &&
            controls.target.distanceTo(_camGoalTarget) < 0.05
          ) {
            camera.position.copy(_camGoalPos);
            controls.target.copy(_camGoalTarget);
            camTransitionRef.current.active = false;
          } else {
            needsMoreFrames = true;
          }
        }

        const controlsChanged = controls.update();
        if (controlsChanged && controls.enableDamping) {
          needsMoreFrames = true;
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;

    const onControlsStart = () => {
      camTransitionRef.current.active = false;
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    let lastMove = 0;
    const pickAtPointer = (clientX: number, clientY: number) => {
      const built = builtRef.current;
      if (!built) return;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(built.pickables, false);
      if (hits.length > 0) {
        const meta = built.resolveHit(hits[0]);
        if (meta) {
          setInspected(meta);
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
      }
      renderer.domElement.style.cursor = 'grab';
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = Date.now();
      if (now - lastMove < 60) return;
      lastMove = now;
      pickAtPointer(e.clientX, e.clientY);
    };

    const onPointerDown = (e: PointerEvent) => {
      pickAtPointer(e.clientX, e.clientY);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 620;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context lost. Attempting restore...');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      if (builtRef.current) {
        scene.remove(builtRef.current.group);
        builtRef.current.dispose();
        builtRef.current = null;
      }
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneContextRef.current = null;
      requestRenderRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (!ctx) return;

    const isDark = finish === 'obsidian';
    const bgHex = isDark ? 0x0b101b : 0xf4f4f6;
    ctx.scene.background = new THREE.Color(bgHex);
    ctx.scene.fog = new THREE.FogExp2(bgHex, 0.013);
    ctx.hemi.intensity = isDark ? 0.55 : 0.78;
    ctx.keyLight.intensity = isDark ? 1.7 : 1.5;

    if (builtRef.current) {
      ctx.scene.remove(builtRef.current.group);
      builtRef.current.dispose();
      builtRef.current = null;
    }

    const built = buildTemplateScene({
      templateId,
      finish,
      roster,
      pods,
      processes,
      brands,
      employees,
      assignments,
      holidays,
      maxAnisotropy: ctx.renderer.capabilities.getMaxAnisotropy(),
      isSoftwareGl: ctx.isSoftwareGl,
    });

    built.applyScale(scaleTargetRef.current);
    scaleCurrentRef.current = scaleTargetRef.current;
    builtRef.current = built;
    ctx.scene.add(built.group);
    setInspected(null);

    if (!ctx.isSoftwareGl) {
      ctx.renderer.compile(ctx.scene, ctx.camera);
    }

    requestRenderRef.current?.();
  }, [
    templateId,
    finish,
    roster,
    pods,
    processes,
    brands,
    employees,
    assignments,
    holidays,
  ]);

  const handleScaleChange = (next: number) => {
    setVerticalScale(next);
    scaleTargetRef.current = next;
    requestRenderRef.current?.();
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const cfg = CAMERA_PRESETS[preset];
    camTransitionRef.current = {
      active: true,
      pos: cfg.pos,
      target: cfg.target,
    };
    requestRenderRef.current?.();
  };

  const handleSaveCustomPreset = () => {
    if (!newPresetName.trim()) return;
    const item: Custom3DPreset = {
      id: `preset-${Date.now()}`,
      name: newPresetName.trim(),
      templateId,
      finish,
      verticalScale,
      cameraPreset,
    };
    setCustomPresets((prev) => [...prev, item]);
    setNewPresetName('');
    setShowAddPreset(false);
  };

  const applyCustomPreset = (p: Custom3DPreset) => {
    setTemplateId(p.templateId);
    setFinish(p.finish);
    handleScaleChange(p.verticalScale);
    handleCameraPreset(p.cameraPreset);
  };

  // Match active conflict recommendations for inspected 3D cell
  const inspectedConflict = useMemo(() => {
    if (!inspected?.date || !inspected?.brandId) return null;
    return (
      roster.conflicts.find(
        (c) =>
          c.date === inspected.date &&
          c.brandId === inspected.brandId &&
          (!inspected.processId || c.processId === inspected.processId) &&
          c.recommendations.length > 0
      ) ?? null
    );
  }, [inspected, roster.conflicts]);

  const activeTemplate = TEMPLATE_OPTIONS.find((t) => t.id === templateId)!;
  const isDark = finish === 'obsidian';

  return (
    <div className="relative h-[calc(100vh-235px)] min-h-[560px] w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="h-full w-full" />

      {webglError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-zinc-100 p-6 text-center text-sm text-zinc-700">
          {webglError}
        </div>
      )}

      {/* Top-Left Spec & Actionable Inspector HUD */}
      <div
        className={`pointer-events-auto absolute left-4 top-4 z-10 max-w-sm rounded-lg border px-4 py-3 ${
          isDark
            ? 'border-slate-700 bg-slate-900/95 text-slate-100'
            : 'border-zinc-200 bg-white/95 text-zinc-900'
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="text-xs font-semibold">{activeTemplate.label}</div>
          {(onQuickAddBrand || onQuickAddEmployee) && (
            <div className="flex items-center gap-1.5">
              {onQuickAddBrand && (
                <button
                  type="button"
                  onClick={onQuickAddBrand}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                    isDark
                      ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <Plus className="h-3 w-3" />
                  Brand
                </button>
              )}
              {onQuickAddEmployee && (
                <button
                  type="button"
                  onClick={onQuickAddEmployee}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                    isDark
                      ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <Plus className="h-3 w-3" />
                  Staff
                </button>
              )}
            </div>
          )}
        </div>
        <div
          className={`mt-0.5 text-[11px] ${
            isDark ? 'text-slate-400' : 'text-zinc-500'
          }`}
        >
          {activeTemplate.caption} · {roster.summary.coverageRate.toFixed(1)}% coverage
        </div>

        {inspected ? (
          <div
            className={`mt-2.5 border-t pt-2.5 text-xs ${
              isDark ? 'border-slate-800' : 'border-zinc-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{inspected.title}</span>
              <span
                className={`font-mono text-[11px] font-medium ${
                  inspected.severity === 'critical'
                    ? 'text-red-500'
                    : inspected.severity === 'warning'
                    ? 'text-amber-500'
                    : inspected.severity === 'nominal'
                    ? 'text-emerald-500'
                    : isDark
                    ? 'text-slate-400'
                    : 'text-zinc-500'
                }`}
              >
                {inspected.metric}
              </span>
            </div>
            <div
              className={`mt-0.5 text-[11px] ${
                isDark ? 'text-slate-400' : 'text-zinc-500'
              }`}
            >
              {inspected.subtitle}
            </div>
            <div
              className={`mt-1 text-[11px] ${
                isDark ? 'text-slate-300' : 'text-zinc-700'
              }`}
            >
              {inspected.detail}
            </div>

            {inspectedConflict && onAssignBackup && (
              <div className="mt-2.5 space-y-1.5 border-t border-zinc-200/50 pt-2">
                <div className="text-[11px] font-medium text-red-500">
                  1-Click Backup Cover ({inspectedConflict.processId})
                </div>
                {inspectedConflict.recommendations.slice(0, 2).map((rec) => (
                  <button
                    key={rec.employeeId}
                    type="button"
                    onClick={() => {
                      if (
                        inspectedConflict.date &&
                        inspectedConflict.brandId &&
                        inspectedConflict.processId
                      ) {
                        onAssignBackup(
                          rec.employeeId,
                          inspectedConflict.date,
                          inspectedConflict.brandId,
                          inspectedConflict.processId
                        );
                      }
                    }}
                    className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                      isDark
                        ? 'border-slate-700 bg-slate-800 text-slate-100 hover:border-blue-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-900 hover:border-blue-600'
                    }`}
                  >
                    <span className="truncate font-medium">{rec.employeeName}</span>
                    <span className="inline-flex items-center gap-1 font-medium text-blue-600 shrink-0">
                      <UserPlus className="h-3 w-3" />
                      Assign
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            className={`mt-2 text-[11px] ${
              isDark ? 'text-slate-500' : 'text-zinc-400'
            }`}
          >
            Drag to orbit · Scroll to zoom · Click any crimson 3D column to assign backup
          </div>
        )}

        {/* Saved Custom 3D Templates */}
        {customPresets.length > 0 && (
          <div
            className={`mt-2.5 flex flex-wrap items-center gap-1.5 border-t pt-2 ${
              isDark ? 'border-slate-800' : 'border-zinc-100'
            }`}
          >
            <span className="text-[10px] font-medium opacity-70">Saved:</span>
            {customPresets.map((p) => (
              <span
                key={p.id}
                className={`inline-flex items-center gap-1 rounded border pl-2 pr-1 py-0.5 text-[11px] font-medium ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-200'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => applyCustomPreset(p)}
                  className="hover:text-blue-500"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCustomPresets((prev) => prev.filter((x) => x.id !== p.id))
                  }
                  aria-label={`Delete ${p.name}`}
                  className="rounded p-0.5 opacity-60 hover:opacity-100 hover:text-red-500"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Bottom Center Control Dock */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex w-max max-w-[96vw] -translate-x-1/2 flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className={`pointer-events-auto mb-1.5 inline-flex items-center gap-1 rounded-t-md border px-3 py-1 text-[11px] font-medium transition-colors ${
            isDark
              ? 'border-slate-700 bg-slate-900/95 text-slate-300 hover:text-white'
              : 'border-zinc-200 bg-white/95 text-zinc-600 hover:text-zinc-950'
          }`}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              Show Controls (H)
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              Hide Controls (H)
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div
            className={`pointer-events-auto flex flex-wrap items-center justify-center gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-lg ${
              isDark
                ? 'border-slate-700 bg-slate-900/95 text-slate-100'
                : 'border-zinc-200 bg-white/95 text-zinc-900'
            }`}
          >
            {/* 5-Template Switcher */}
            <div
              className={`flex flex-wrap items-center gap-1 rounded-lg p-1 ${
                isDark ? 'bg-slate-800' : 'bg-zinc-100'
              }`}
            >
              {TEMPLATE_OPTIONS.map((t) => {
                const active = templateId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemplateId(t.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? isDark
                          ? 'bg-slate-950 text-white'
                          : 'bg-white text-zinc-950 shadow-xs'
                        : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Relief Scale */}
            <div className="flex items-center gap-1.5 text-xs">
              <span className={isDark ? 'text-slate-400' : 'text-zinc-500'}>
                Relief
              </span>
              <input
                type="range"
                min={0.6}
                max={2.0}
                step={0.1}
                value={verticalScale}
                onChange={(e) => handleScaleChange(Number(e.target.value))}
                className="w-16 accent-blue-600"
              />
              <span className="w-7 font-mono text-[11px] tabular-nums">
                {verticalScale.toFixed(1)}x
              </span>
            </div>

            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              {(['isometric', 'top', 'horizon'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleCameraPreset(preset)}
                  className={`rounded-md border px-2 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    cameraPreset === preset
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : isDark
                      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleCameraPreset('isometric')}
                title="Reset Camera"
                className={`rounded-md border p-1.5 transition-colors ${
                  isDark
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Finish Toggle */}
            <button
              type="button"
              onClick={() =>
                setFinish((f) => (f === 'daylight' ? 'obsidian' : 'daylight'))
              }
              className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              {isDark ? 'Obsidian' : 'Daylight'}
            </button>

            {/* Save Custom Preset */}
            {showAddPreset ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveCustomPreset();
                    if (e.key === 'Escape') setShowAddPreset(false);
                  }}
                  placeholder="Preset name..."
                  autoFocus
                  className={`h-7 w-28 rounded border px-2 text-xs ${
                    isDark
                      ? 'border-slate-600 bg-slate-800 text-white'
                      : 'border-zinc-300 bg-white text-zinc-900'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleSaveCustomPreset}
                  className="h-7 rounded bg-blue-600 px-2.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddPreset(false)}
                  className={`h-7 rounded border px-1.5 text-xs ${
                    isDark
                      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
                  aria-label="Cancel saving preset"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddPreset(true)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  isDark
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save View
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
