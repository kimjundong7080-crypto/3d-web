import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import Viewer3D from "./components/Viewer3D";
import { TopDrawing, FrontDrawing } from "./components/Drawings";
import {
  DEFAULT_PARAMS,
  clampParams,
  type Parameters,
  type SourceMode,
} from "./types";
import { regenerate, exportParams, exportDwg, defaultParams } from "./api";

const VIEW_PRESETS = ["iso", "front", "top", "right"] as const;

type AssemblyJoint = { name: string; type: string; part1: string | null; part2: string | null };
type AssemblyMeta = {
  units: string;
  center: [number, number, number];
  parts: { name: string; file: string; color: number; size: number[] }[];
  joints: AssemblyJoint[];
  grounded: string | null;
};

// Move the STL geometry so its own bounding-box center is the local origin.
// This makes per-part scaling happen around the part center, so parts stay joined.
function recenterPart(obj: THREE.Object3D) {
  const mesh = obj as THREE.Mesh;
  if (!mesh.isMesh || !mesh.geometry || !mesh.geometry.getAttribute("position")) return;
  mesh.updateMatrixWorld(true);
  mesh.geometry.computeBoundingBox();
  const gc = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
  const wc = gc.clone().applyMatrix4(mesh.matrixWorld);
  mesh.geometry.translate(-gc.x, -gc.y, -gc.z);
  const local = mesh.parent ? mesh.parent.worldToLocal(wc.clone()) : wc;
  mesh.position.copy(local);
  mesh.updateMatrixWorld(true);
}

export default function App() {
  const [params, setParams] = useState<Parameters>(DEFAULT_PARAMS);
  const [mode, setMode] = useState<SourceMode>("builtin-box");
  const [importedObject, setImportedObject] = useState<THREE.Object3D | null>(null);
  const [viewPreset, setViewPreset] = useState<string>("iso");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string>("M2 준비: 파라미터 스키마 연동");
  const [importName, setImportName] = useState<string>("불러온 파일이 없습니다");
  const [importText, setImportText] = useState<string>("—");
  const [partList, setPartList] = useState<{ name: string; size: string }[]>([]);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [partScales, setPartScales] = useState<Record<string, { x: number; y: number; z: number }>>({});
  const [joints, setJoints] = useState<AssemblyJoint[]>([]);
  const [groundedPart, setGroundedPart] = useState<string | null>(null);

  const debounceRef = useRef<number | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  // fetch defaults on mount
  useEffect(() => {
    defaultParams()
      .then((r) => {
        setParams(clampParams(r.parameters));
        setMode(r.sourceMode);
        setMessage("기본 파라미터 로드 완료");
      })
      .catch(() => {
        setMessage("백엔드 연결 실패: 로컬 기본값 사용");
      });
  }, []);

  const triggerRegenerate = (next: Parameters, nextMode: SourceMode) => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await regenerate({
          partType: "box",
          units: "mm",
          sourceMode: nextMode,
          parameters: next,
        });
        setParams(clampParams(res.parameters));
        setMessage(res.message);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    }, 300);
  };

  const updateParam = (key: keyof Parameters, value: number) => {
    const next = clampParams({ ...params, [key]: value });
    setParams(next);
    if (mode === "builtin-box") triggerRegenerate(next, mode);
  };

  const loadFileToMesh = (file: File): Promise<THREE.Object3D> =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const ext = file.name.split(".").pop()?.toLowerCase();
      const done = (obj: THREE.Object3D) => {
        URL.revokeObjectURL(url);
        resolve(obj);
      };
      if (ext === "stl") {
        new STLLoader().load(url, (geo) => {
          done(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8fb4cf, roughness: 0.6 })));
        }, undefined, reject);
      } else if (ext === "glb" || ext === "gltf") {
        new GLTFLoader().load(url, (gltf) => done(gltf.scene), undefined, reject);
      } else {
        URL.revokeObjectURL(url);
        reject(new Error("지원 형식: .stl .glb .gltf"));
      }
    });

  const processFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const loaded: { obj: THREE.Object3D; size: THREE.Vector3; center: THREE.Vector3; name: string }[] = [];
    const palette = [0x8fb4cf, 0xe09f7d, 0x9bc78a, 0xc9a8e0, 0xe6c97a, 0x7dc4c4];
    let colorIdx = 0;
    for (const file of files) {
      if (file.size === 0) {
        setError(`${file.name}: 빈 파일입니다.`);
        continue;
      }
      try {
        const obj = await loadFileToMesh(file);
        const box = new THREE.Box3().setFromObject(obj);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        if (size.x === 0 && size.y === 0 && size.z === 0) {
          setError(`${file.name}: geometry가 비어 있습니다.`);
          continue;
        }
        const color = palette[colorIdx % palette.length];
        colorIdx++;
        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
            if (m && "color" in m) m.color.setHex(color);
          }
        });
        (obj as any).userData = { ...(obj as any).userData, partName: file.name };
        loaded.push({ obj, size, center, name: file.name });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
    if (loaded.length === 0) return;
    // keep the original relative positions (assembly stays assembled)
    const group = new THREE.Group();
    const list: { name: string; size: string }[] = [];
    const combined = new THREE.Box3();
    for (const l of loaded) {
      recenterPart(l.obj);
      const b = new THREE.Box3().setFromObject(l.obj);
      combined.union(b);
    }
    const c = combined.getCenter(new THREE.Vector3());
    for (const l of loaded) {
      l.obj.position.sub(c);
      group.add(l.obj);
      list.push({ name: l.name, size: `${l.size.x.toFixed(1)} × ${l.size.z.toFixed(1)} × ${l.size.y.toFixed(1)} mm` });
    }
    const scales: Record<string, { x: number; y: number; z: number }> = {};
    for (const l of loaded) scales[l.name] = { x: 1, y: 1, z: 1 };
    setPartScales(scales);
    setSelectedPart(null);
    setJoints([]);
    setGroundedPart(null);
    setImportedObject(group);
    setPartList(list);
    setImportName(`${list.length}개 파트 (어셈블리)`);
    setImportText(`${list.length}개 파트`);
    setMode("imported");
    setMessage(`어셈블리 로드 완료: ${list.length}개 파트`);
  };

  // Reload the original FreeCAD assembly example: parts in original solved positions
  // and the original joints (constraints) bound back to the assembly.
  const loadBuiltInAssembly = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/assembly/assembly.json");
      if (!res.ok) throw new Error(`assembly.json HTTP ${res.status}`);
      const meta = (await res.json()) as AssemblyMeta;
      const group = new THREE.Group();
      const list: { name: string; size: string }[] = [];
      const scales: Record<string, { x: number; y: number; z: number }> = {};
      const center = new THREE.Vector3(meta.center[0], meta.center[1], meta.center[2]);
      for (const p of meta.parts) {
        const r = await fetch(`/assembly/${p.file}`);
        if (!r.ok) throw new Error(`${p.file} HTTP ${r.status}`);
        const buf = await r.arrayBuffer();
        const geo = new STLLoader().parse(buf);
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6 }));
        mesh.userData = { partName: p.name };
        geo.computeBoundingBox();
        const gc = geo.boundingBox!.getCenter(new THREE.Vector3());
        geo.translate(-gc.x, -gc.y, -gc.z);
        mesh.position.set(gc.x - center.x, gc.y - center.y, gc.z - center.z);
        group.add(mesh);
        list.push({ name: p.name, size: `${p.size[0].toFixed(1)} × ${p.size[2].toFixed(1)} × ${p.size[1].toFixed(1)} mm` });
        scales[p.name] = { x: 1, y: 1, z: 1 };
      }
      setPartScales(scales);
      setSelectedPart(null);
      setJoints(meta.joints);
      setGroundedPart(meta.grounded);
      setImportedObject(group);
      setPartList(list);
      setImportName(`${list.length}개 파트 (구속조건 결합)`);
      setImportText(`${list.length}개 파트 · 구속조건 ${meta.joints.length}개`);
      setMode("imported");
      setMessage(`어셈블리 재로딩 완료: ${list.length}개 파트, 구속조건 ${meta.joints.length}개 결합`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await processFiles(Array.from(files));
  };

  const reset = () => {
    setParams(DEFAULT_PARAMS);
    setMode("builtin-box");
    setImportedObject(null);
    setPartList([]);
    setSelectedPart(null);
    setPartScales({});
    setJoints([]);
    setGroundedPart(null);
    setImportName("불러온 파일이 없습니다");
    setImportText("—");
    setMessage("초기화 완료");
    setViewPreset("iso");
  };

  const backToBuiltin = () => {
    setMode("builtin-box");
    setImportedObject(null);
    setMessage("내장 박스로 복귀");
  };

  const saveJson = async () => {
    try {
      const payload = await exportParams({ partType: "box", units: "mm", sourceMode: mode, parameters: params });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "box-parameters.json";
      a.click();
      URL.revokeObjectURL(a.href);
      setMessage("파라미터 JSON 저장 완료");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const saveDwg = async () => {
    try {
      const blob = await exportDwg({ partType: "box", units: "mm", sourceMode: mode, parameters: params });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "box-drawing.dwg";
      a.click();
      URL.revokeObjectURL(a.href);
      setMessage("DWG 도면 내보내기 완료");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const volume = params.lengthX * params.depthZ * params.heightY;

  return (
    <div style={{ minHeight: "100vh", background: "#f3f6f9", color: "#1e2935", fontFamily: "system-ui,-apple-system,Segoe UI,Noto Sans KR,sans-serif" }}>
      <header style={{ padding: "15px 20px", background: "#17324d", color: "#fff", display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 18, margin: 0 }}>박스 파라메트릭 웹 데모 · M2</h1>
          <p style={{ margin: "4px 0 0", fontSize: 12, opacity: 0.82 }}>치수 입력 → 3D 형상 + 2D 도면 동시 갱신 / 단위: mm</p>
        </div>
        <div style={{ background: "rgba(255,255,255,.14)", border: "1px solid rgba(255,255,255,.25)", borderRadius: 999, padding: "6px 12px", fontSize: 12, whiteSpace: "nowrap" }}>
          서비스 구조 목업 · 정밀 SOLID 아님
        </div>
      </header>

      <main style={{ padding: 16, display: "grid", gridTemplateColumns: "330px 1fr", gap: 16 }}>
        <aside style={{ background: "#fff", border: "1px solid #d8e0e8", borderRadius: 14, boxShadow: "0 8px 24px rgba(20,35,55,.08)", padding: 16 }}>
          <h2 style={{ fontSize: 14, margin: "0 0 12px", paddingBottom: 10, borderBottom: "1px solid #d8e0e8" }}>치수 입력</h2>

          <div style={{ border: "1px dashed #b9c8d6", borderRadius: 10, padding: 10, textAlign: "center", fontSize: 12, color: "#667787", marginBottom: 12 }}>
            <label style={{ cursor: "pointer", color: "#1769aa", fontWeight: 600 }}>
              3D 파일 불러오기 (.stl / .glb / .gltf, 다중 선택 가능)
              <input type="file" accept=".stl,.glb,.gltf" multiple style={{ display: "none" }} onChange={(e) => handleFiles(e.target.files)} />
            </label>
            <div style={{ marginTop: 8 }}>{importName}</div>
          </div>

          {selectedPart && (
            <div style={{ border: "1px solid #d8e0e8", borderRadius: 10, padding: 10, marginBottom: 12, fontSize: 12 }}>
              <b>선택된 파트: {selectedPart}</b>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginTop: 8 }}>
                {(["x", "y", "z"] as const).map((axis) => (
                  <label key={axis}>
                    {axis.toUpperCase()} 배율
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={partScales[selectedPart]?.[axis] ?? 1}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setPartScales((prev) => ({
                          ...prev,
                          [selectedPart]: { ...(prev[selectedPart] ?? { x: 1, y: 1, z: 1 }), [axis]: v },
                        }));
                      }}
                      style={{ width: "100%" }}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}


          <button onClick={loadBuiltInAssembly} style={{ border: "1px solid #1769aa", background: "#eef5fb", color: "#1769aa", borderRadius: 10, padding: "9px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", marginBottom: 12, width: "100%" }}>어셈블리 다시 로딩 (구속조건 결합)</button>

          {partList.length > 0 && (
            <div style={{ border: "1px solid #d8e0e8", borderRadius: 10, padding: 10, marginBottom: 12, fontSize: 12 }}>
              <b>어셈블리 파트 목록</b>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {partList.map((p, i) => (
                  <li key={i}><span style={{ color: p.name === selectedPart ? "#1769aa" : undefined, fontWeight: p.name === selectedPart ? 700 : undefined }}>{p.name}</span> — {p.size}</li>
                ))}
              </ul>
            </div>
          )}

          {joints.length > 0 && (
            <div style={{ border: "1px solid #d8e0e8", borderRadius: 10, padding: 10, marginBottom: 12, fontSize: 12 }}>
              <b>구속조건 (원본 조인트 {joints.length}개 결합)</b>
              {groundedPart && <div style={{ marginTop: 4, color: "#667787" }}>고정: {groundedPart}</div>}
              <ul style={{ margin: "6px 0 0", paddingLeft: 18, maxHeight: 150, overflowY: "auto" }}>
                {joints.map((j, i) => (
                  <li key={i}>
                    <span style={{ color: "#1769aa" }}>{j.type}</span>{" "}
                    {j.part2 ? `${j.part1} ↔ ${j.part2}` : j.part1}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(["x", "z", "y"] as const).map((k) => {
            const key = k === "x" ? "lengthX" : k === "z" ? "depthZ" : "heightY";
            const label = k === "x" ? "가로 길이 X" : k === "z" ? "깊이 Z" : "높이 Y";
            const val = k === "x" ? params.lengthX : k === "z" ? params.depthZ : params.heightY;
            return (
              <div key={k} style={{ marginBottom: 13 }}>
                <label style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, color: "#667787", marginBottom: 5 }}>
                  <span>{label}</span>
                  <b style={{ color: "#1e2935" }}>{val} mm</b>
                </label>
                <input type="range" min={k === "x" ? 20 : k === "z" ? 15 : 8} max={k === "x" ? 220 : k === "z" ? 180 : 120} step={1} value={val}
                  onChange={(e) => updateParam(key, Number(e.target.value))} style={{ width: "100%" }} />
                <input type="number" min={k === "x" ? 10 : k === "z" ? 10 : 5} max={k === "x" ? 400 : k === "z" ? 400 : 300} step={1} value={val}
                  onChange={(e) => updateParam(key, Number(e.target.value))} style={{ width: "100%", border: "1px solid #d8e0e8", borderRadius: 9, padding: "8px 10px", fontSize: 13 }} />
              </div>
            );
          })}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
            <button onClick={() => { const p = params; triggerRegenerate(p, mode); }} style={{ background: "#1769aa", border: "1px solid #1769aa", color: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, cursor: "pointer" }}>치수 반영</button>
            <button onClick={reset} style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, cursor: "pointer" }}>초기화</button>
            <button onClick={saveJson} style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, cursor: "pointer" }}>파라미터 JSON 저장</button>
            <button onClick={backToBuiltin} style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, cursor: "pointer" }}>내장 박스로 복귀</button>
            <button onClick={saveDwg} style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, cursor: "pointer" }}>DWG 도면 내보내기</button>
            <button disabled title="M3" style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, opacity: 0.45, cursor: "not-allowed" }}>STEP 생성</button>
            <button disabled title="M3" style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, opacity: 0.45, cursor: "not-allowed" }}>GLB 내보내기</button>
          </div>

          <div style={{ background: "#fff5dc", color: "#8a5a00", border: "1px solid #efd69b", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.55, margin: "12px 0" }}>
            M2는 <b>서비스 구조 검증용 목업</b>입니다. 3D는 표시용 근사 박스이며 제조용 정밀 SOLID(STEP)가 아닙니다. 불러온 메시 파일은 현재 크기만 표시합니다.
          </div>

          <h2 style={{ fontSize: 14, margin: "0 0 12px", paddingBottom: 10, borderBottom: "1px solid #d8e0e8" }}>상태</h2>
          <div style={{ background: "#f7f9fb", border: "1px solid #d8e0e8", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.8 }}>
            <div>모드: <b style={{ color: "#1769aa" }}>{mode === "builtin-box" ? "내장 박스" : "불러온 메시"}</b></div>
            <div>외형: <b style={{ color: "#1769aa" }}>{mode === "builtin-box" ? `${params.lengthX} × ${params.depthZ} × ${params.heightY} mm` : importText}</b></div>
            <div>근사 체적: <b style={{ color: "#1769aa" }}>{volume.toLocaleString("ko-KR", { maximumFractionDigits: 1 })} mm³ (근삿값)</b></div>
            <div>불러온 파일 크기: <b style={{ color: "#1769aa" }}>{importText}</b></div>
            <div>상태: <b style={{ color: "#1769aa" }}>{loading ? "재생성 중…" : message}</b></div>
            {error && <div style={{ color: "#b00020" }}>오류: {error}</div>}
          </div>
        </aside>

        <section style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <div style={{ background: "#fff", border: "1px solid #d8e0e8", borderRadius: 14, boxShadow: "0 8px 24px rgba(20,35,55,.08)", padding: 16, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            {VIEW_PRESETS.map((v) => {
              const lbl = v === "iso" ? "등각도" : v === "front" ? "정면" : v === "top" ? "평면" : "측면";
              return (
                <button key={v} onClick={() => setViewPreset(v)} style={{ border: "1px solid #d8e0e8", background: "#fff", borderRadius: 10, padding: "9px 10px", fontSize: 12, cursor: "pointer" }}>{lbl}</button>
              );
            })}
            <span style={{ fontSize: 12, color: "#667787", marginLeft: "auto" }}>드래그: 회전 · 휠: 확대/축소</span>
          </div>

                     <Viewer3D params={params} mode={mode} importedObject={importedObject} viewPreset={viewPreset} onPartClick={setSelectedPart} partScales={partScales} />

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div style={{ background: "#fff", border: "1px solid #d8e0e8", borderRadius: 14, boxShadow: "0 8px 24px rgba(20,35,55,.08)", padding: 16 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>상면도 Top (X × Z)</h3>
              <TopDrawing params={params} />
            </div>
            <div style={{ background: "#fff", border: "1px solid #d8e0e8", borderRadius: 14, boxShadow: "0 8px 24px rgba(20,35,55,.08)", padding: 16 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>정면도 Front (X × Y)</h3>
              <FrontDrawing params={params} />
            </div>
          </div>

          <div style={{ background: "#fff", border: "1px solid #d8e0e8", borderRadius: 14, boxShadow: "0 8px 24px rgba(20,35,55,.08)", padding: 16 }}>
            <h2 style={{ fontSize: 14, margin: "0 0 12px", paddingBottom: 10, borderBottom: "1px solid #d8e0e8" }}>개발 로드맵</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 10 }}>
              {[
                { n: 1, title: "치수 폼 + 3D/2D", desc: "입력 값으로 박스와 도면 갱신, JSON 저장", done: true },
                { n: 2, title: "서비스 구조", desc: "프론트 분리, 파라미터 API, 재생성 큐", done: true },
                { n: 3, title: "솔리드 커널", desc: "CadQuery/build123d 또는 FreeCAD headless, STEP/GLB", done: false },
                { n: 4, title: "부품 피처·제도", desc: "구멍/필렛, 파라미터 식, PDF/DXF 치수도", done: false },
              ].map((s) => (
                <div key={s.n} style={{ border: "1px solid #d8e0e8", borderRadius: 12, padding: 11, background: "#fff", fontSize: 12 }}>
                  <span style={{ display: "inline-flex", width: 22, height: 22, alignItems: "center", justifyContent: "center", borderRadius: "50%", background: s.done ? "#e7f4ec" : "#fff5dc", color: s.done ? "#177245" : "#8a5a00", fontWeight: 700, fontSize: 11, marginBottom: 8 }}>{s.n}</span>
                  <b style={{ display: "block", marginBottom: 4 }}>{s.title}</b>
                  <span style={{ color: "#667787", lineHeight: 1.45 }}>{s.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
