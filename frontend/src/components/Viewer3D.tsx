import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Parameters, SourceMode } from "../types";

type Props = {
  params: Parameters;
  mode: SourceMode;
  importedObject: THREE.Object3D | null;
  viewPreset: string;
  onPartClick?: (name: string) => void;
  partScales?: Record<string, { x: number; y: number; z: number }>;
};

export default function Viewer3D({ params, mode, importedObject, viewPreset, onPartClick, partScales }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ renderer: null as THREE.WebGLRenderer | null, scene: null as THREE.Scene | null, camera: null as THREE.PerspectiveCamera | null, controls: null as OrbitControls | null, modelGroup: null as THREE.Group | null, raf: 0, fitRadius: 0 });
  const onPartClickRef = useRef(onPartClick);
  onPartClickRef.current = onPartClick;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3f7fa);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 6000);
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      container.appendChild(renderer.domElement);
    } catch {
      renderer = null;
    }
    const controls = new OrbitControls(camera, renderer ? renderer.domElement : container);
    controls.enableDamping = true;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa8b8, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.0);
    key.position.set(140, 220, 120);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdde9f5, 0.35);
    fill.position.set(-140, 90, -140);
    scene.add(fill);

    const grid = new THREE.GridHelper(280, 28, 0xb8c4cf, 0xdde4ea);
    grid.position.y = -0.5;
    scene.add(grid);
    const axes = new THREE.AxesHelper(48);
    axes.position.y = -0.4;
    scene.add(axes);

    const st = stateRef.current;
    st.renderer = renderer;
    st.scene = scene;
    st.camera = camera;
    st.controls = controls;
    st.modelGroup = null;

    function resize() {
      if (!renderer) return;
      const w = container!.clientWidth;
      const h = container!.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    window.addEventListener("resize", resize);

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    function handleClick(ev: MouseEvent) {
      const s = stateRef.current;
      if (!s.renderer || !s.camera || !s.modelGroup) return;
      const rect = s.renderer.domElement.getBoundingClientRect();
      mouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, s.camera);
      const hits = raycaster.intersectObjects(s.modelGroup.children, true);
      if (hits.length) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && obj.parent && obj.parent !== s.modelGroup && !obj.userData?.partName) obj = obj.parent;
        const name = obj?.userData?.partName;
        console.log('resolved part', name);
        if (name) onPartClickRef.current?.(name);
      }
    }
    renderer?.domElement.addEventListener("click", handleClick);

    function animate() {
      st.raf = requestAnimationFrame(animate);
      controls.update();
      if (renderer) renderer.render(scene, camera);
    }
    animate();

    return () => {
      cancelAnimationFrame(st.raf);
      renderer?.domElement.removeEventListener("click", handleClick);
      window.removeEventListener("resize", resize);
      controls.dispose();
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      st.renderer = null;
      st.scene = null;
      st.camera = null;
      st.controls = null;
    };
  }, []);

  // rebuild model when params/mode/imported change
  useEffect(() => {
    const st = stateRef.current;
    const scene = st.scene;
    if (!scene) return;
    // dispose previous
    if (st.modelGroup) {
      st.modelGroup.traverse((o) => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (m) {
          const arr = Array.isArray(m) ? m : [m];
          arr.forEach((x) => x.dispose());
        }
      });
      scene.remove(st.modelGroup);
      st.modelGroup = null;
    }

    if (mode === "builtin-box" || !importedObject) {
      const g = new THREE.Group();
      const geo = new THREE.BoxGeometry(params.lengthX, params.heightY, params.depthZ);
      const mat = new THREE.MeshStandardMaterial({ color: 0x8fb4cf, roughness: 0.58, metalness: 0.1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = params.heightY / 2;
      g.add(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x2f5873 }));
      edges.position.copy(mesh.position);
      g.add(edges);
      scene.add(g);
      st.modelGroup = g;
      if (st.controls) st.controls.target.set(0, params.heightY / 2, 0);
    } else if (importedObject) {
      const obj = importedObject.clone();
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      obj.position.sub(center);
      // apply per-part scales
      if (partScales) {
        obj.children.forEach((child) => {
          const name = (child as any).userData?.partName;
          if (name && partScales[name]) {
            const s = partScales[name];
            child.scale.set(s.x, s.y, s.z);
          }
        });
      }
      scene.add(obj);
      st.modelGroup = obj as unknown as THREE.Group;
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      st.fitRadius = sphere.radius;
      if (st.controls) st.controls.target.set(0, 0, 0);
    }

    if (st.controls && st.camera) {
      const ty = mode === "builtin-box" ? params.heightY / 2 : 0;
      st.controls.target.set(0, ty, 0);
      // don't override camera on every param change; only initial-ish
    }
  }, [params.lengthX, params.heightY, params.depthZ, mode, importedObject, partScales]);

  // view preset
  useEffect(() => {
    const st = stateRef.current;
    if (!st.camera || !st.controls) return;
    const base = mode === "builtin-box" ? Math.max(params.lengthX, params.depthZ, params.heightY) : Math.max(st.fitRadius * 2, 10);
    const d = Math.max(180, base * 2.2);
    const ty = mode === "builtin-box" ? params.heightY / 2 : 0;
    const t = new THREE.Vector3(0, ty, 0);
    st.controls.target.copy(t);
    const cam = st.camera;
    if (viewPreset === "front") cam.position.set(t.x, t.y, d);
    else if (viewPreset === "top") cam.position.set(t.x, d, t.z + 0.01);
    else if (viewPreset === "right") cam.position.set(d, t.y + 20, t.z);
    else cam.position.set(d * 0.75, d * 0.55, d * 0.75);
    st.controls.update();
  }, [viewPreset, importedObject, mode]);

  return <div ref={containerRef} style={{ width: "100%", height: "430px", border: "1px solid #d8e0e8", borderRadius: 14, background: "linear-gradient(180deg,#fbfdff,#e9eff5)", overflow: "hidden", position: "relative" }} />;
}
