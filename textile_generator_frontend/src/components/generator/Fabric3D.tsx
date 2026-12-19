import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type MockupType = 'drape' | 'saree' | 'kurta' | 'cushion';

interface Props {
  imageUrl: string;
  kind: MockupType;
}

interface Scene3D {
  object: THREE.Object3D;
  repeat: [number, number];
  camera: [number, number, number];
  frontOnly?: boolean; // flat objects: sway within a front arc instead of spinning
  animate?: (t: number) => void;
}

/** Hanging curtain: folds deepen towards the hem and sway slowly. */
function buildDrape(material: THREE.Material): Scene3D {
  const geo = new THREE.PlaneGeometry(3, 3.6, 120, 140);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const base = Float32Array.from(pos.array as Float32Array);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, material));
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 3.4, 16).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x8b6b3d, metalness: 0.6, roughness: 0.35 }),
  );
  rod.position.set(0, 1.83, 0);
  group.add(rod);

  const animate = (t: number) => {
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const y = base[i * 3 + 1];
      const hang = (1.8 - y) / 3.6; // 0 at the rod, 1 at the hem
      const z =
        Math.sin(x * 7) * 0.09 * (0.35 + hang) +
        Math.sin(x * 2.2 + t * 1.1 + y * 0.8) * 0.12 * hang * hang;
      pos.setXYZ(i, x * (0.88 + 0.12 * hang), y, z);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };
  animate(0);
  return { object: group, repeat: [3, 3.6], camera: [0, 0, 5.9], frontOnly: true, animate };
}

/** Saree pleats: a flared skirt with knife pleats gathered at the front. */
function buildSaree(material: THREE.Material): Scene3D {
  const geo = new THREE.CylinderGeometry(0.55, 1.05, 2.8, 240, 60, true);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const theta = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const front = Math.max(0, Math.cos(theta - Math.PI / 2)) ** 2; // pleats face the viewer
    const flare = (1.4 - y) / 2.8;
    const pleat = Math.abs(Math.sin(theta * 18)) * 0.09 * front * (0.4 + flare);
    const nr = r + pleat + Math.sin(theta * 5) * 0.025 * flare;
    pos.setXYZ(i, Math.cos(theta) * nr, y, Math.sin(theta) * nr);
  }
  geo.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, material));
  // Pallu: a diagonal sash wrapped over the pleats, following the skirt's surface
  const pallu = new THREE.PlaneGeometry(0.55, 2.5, 30, 100);
  const pp = pallu.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    const u = pp.getX(i) + pp.getY(i) * 0.32; // slant across the body
    const y = pp.getY(i);
    const r = 0.55 + ((1.4 - y) / 2.8) * 0.5 + 0.16 + Math.sin(u * 14) * 0.015;
    const theta = Math.PI / 2 + u / r;
    pp.setXYZ(i, Math.cos(theta) * r, y, Math.sin(theta) * r);
  }
  pallu.computeVertexNormals();
  group.add(new THREE.Mesh(pallu, material));
  group.position.y = -0.1;
  return { object: group, repeat: [3, 1.5], camera: [0, 0.4, 5.6] };
}

/** Kurta: lathe-turned tunic body with tapered sleeves. */
function buildKurta(material: THREE.Material): Scene3D {
  const profile = [
    [0.0, 1.45], [0.2, 1.45], [0.26, 1.38], [0.6, 1.22], [0.64, 1.0], [0.6, 0.6],
    [0.56, 0.2], [0.62, -0.4], [0.74, -1.0], [0.8, -1.4], [0.0, -1.4],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 160);
  body.scale(1, 1, 0.62); // flatter front-to-back, like a garment
  const group = new THREE.Group();
  group.add(new THREE.Mesh(body, material));
  for (const side of [-1, 1]) {
    const sleeve = new THREE.CylinderGeometry(0.2, 0.15, 1.3, 64, 1, true);
    const mesh = new THREE.Mesh(sleeve, material);
    mesh.position.set(side * 0.95, 0.85, 0);
    mesh.rotation.z = side * 1.05;
    group.add(mesh);
  }
  return { object: group, repeat: [4, 3], camera: [0, 0.2, 5.6] };
}

/** Cushion: a squashed superellipsoid with planar UVs so the print lies flat on each face. */
function buildCushion(material: THREE.Material): Scene3D {
  const geo = new THREE.SphereGeometry(1, 160, 160);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const shape = (v: number) => Math.sign(v) * Math.abs(v) ** 0.3;
  for (let i = 0; i < pos.count; i++) {
    const x = shape(pos.getX(i)) * 1.25;
    const y = shape(pos.getY(i)) * 1.25;
    const puff = 1 - 0.55 * Math.max(Math.abs(x), Math.abs(y)) / 1.25;
    const z = pos.getZ(i) * 0.42 * (0.4 + puff);
    pos.setXYZ(i, x, y, z);
    uv.setXY(i, x / 2.5 + 0.5, y / 2.5 + 0.5);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.rotation.set(-0.35, 0.5, 0.08);
  return { object: mesh, repeat: [2, 2], camera: [0, 0.3, 4.8] };
}

const BUILDERS: Record<MockupType, (m: THREE.Material) => Scene3D> = {
  drape: buildDrape,
  saree: buildSaree,
  kurta: buildKurta,
  cushion: buildCushion,
};

/** Real-time 3D preview: the generated tile is wrapped (RepeatWrapping) around a garment,
 *  so any seam in the tile would show up as a visible line on the fabric. */
export default function Fabric3D({ imageUrl, kind }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 4, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xc7d2fe, 1.1);
    rim.position.set(-4, 2, -3);
    scene.add(rim);

    const texture = new THREE.TextureLoader().load(imageUrl);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    // Woven-cloth sheen
    const material = new THREE.MeshPhysicalMaterial({
      map: texture,
      roughness: 0.78,
      sheen: 1,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0xffffff),
      side: THREE.DoubleSide,
    });

    const built = BUILDERS[kind](material);
    texture.repeat.set(...built.repeat);
    scene.add(built.object);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    camera.position.set(...built.camera);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.enableZoom = false; // keep the mouse wheel for scrolling the page
    controls.autoRotate = !built.frontOnly;
    if (built.frontOnly) {
      controls.minAzimuthAngle = -0.7;
      controls.maxAzimuthAngle = 0.7;
    }
    controls.autoRotateSpeed = 1.4;
    controls.addEventListener('start', () => (controls.autoRotate = false));

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = mount;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();

    const clock = new THREE.Clock();
    let frame = 0;
    const loop = () => {
      built.animate?.(clock.getElapsedTime());
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (o.material !== material) (o.material as THREE.Material).dispose();
        }
      });
      material.dispose();
      texture.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [imageUrl, kind]);

  return <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />;
}
