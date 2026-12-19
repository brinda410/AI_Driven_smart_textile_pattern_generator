import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type MockupType = 'drape' | 'saree' | 'kurta' | 'cushion' | 'table';

interface Props {
  imageUrl: string;
  kind: MockupType;
}

interface Scene3D {
  object: THREE.Object3D;
  repeat: [number, number];
  camera: [number, number, number];
  target?: [number, number, number];
  floorY: number;
  frontOnly?: boolean;
  step?: (t: number, dt: number) => void;
}

// ---------- shared materials -------------------------------------------------------------

/** Plain-weave height map (alternating warp/weft threads) used as a bump map, so the print
 *  sits on visible woven cloth instead of smooth plastic. */
function weaveTexture(): THREE.CanvasTexture {
  const size = 64;
  const cell = 8;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const horizontal = ((x + y) / cell) % 2 === 0;
      const grad = horizontal ? g.createLinearGradient(0, y, 0, y + cell) : g.createLinearGradient(x, 0, x + cell, 0);
      grad.addColorStop(0, '#222');
      grad.addColorStop(0.5, '#fff');
      grad.addColorStop(1, '#222');
      g.fillStyle = grad;
      g.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const mannequinMaterial = () => new THREE.MeshStandardMaterial({ color: 0xe9e4dc, roughness: 0.55 });
const woodMaterial = () => new THREE.MeshStandardMaterial({ color: 0x5b4029, roughness: 0.45, metalness: 0.1 });
const goldMaterial = () => new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.7, roughness: 0.35 });

function castAll(o: THREE.Object3D) {
  o.traverse((c) => {
    if (c instanceof THREE.Mesh) c.castShadow = c.receiveShadow = true;
  });
}

// ---------- drape: Verlet cloth simulation -----------------------------------------------

/** A curtain simulated as a mass-spring (Verlet) cloth: pinned to rings on a rod, pulled
 *  by gravity and a gusting breeze, so the folds form and move physically. */
function buildDrape(fabric: THREE.Material): Scene3D {
  const W = 34;
  const H = 42;
  const width = 3.0;
  const height = 3.4;
  const rest = (width * 1.15) / W; // cloth is ~45% wider than the rod span -> deep gathers
  const geo = new THREE.PlaneGeometry(width, height, W, H);
  const n = (W + 1) * (H + 1);
  const pos = new Float32Array(n * 3);
  const prev = new Float32Array(n * 3);
  const pinned = new Uint8Array(n);
  const top = 1.55;

  for (let j = 0; j <= H; j++) {
    for (let i = 0; i <= W; i++) {
      const k = j * (W + 1) + i;
      const x = (-width / 2 + (i / W) * width) * 0.8;
      const y = top - j * rest;
      const z = i % 4 === 1 ? 0.13 : i % 4 === 3 ? -0.13 : 0; // accordion folds between rings
      pos.set([x, y, z], k * 3);
      prev.set([x, y, z], k * 3);
      if (j === 0 && i % 2 === 0) pinned[k] = 1; // curtain rings on every other column
    }
  }
  const constraints: [number, number, number][] = [];
  for (let j = 0; j <= H; j++) {
    for (let i = 0; i <= W; i++) {
      const k = j * (W + 1) + i;
      if (i < W) constraints.push([k, k + 1, rest]);
      if (j < H) constraints.push([k, k + W + 1, rest]);
      if (i < W && j < H) {
        constraints.push([k, k + W + 2, rest * Math.SQRT2]);
        constraints.push([k + 1, k + W + 1, rest * Math.SQRT2]);
      }
    }
  }

  const attr = geo.attributes.position as THREE.BufferAttribute;
  const step = (t: number, dt: number) => {
    const h = Math.min(dt, 1 / 30) / 2;
    for (let sub = 0; sub < 2; sub++) {
      const wind = 0.6 + 0.5 * Math.sin(t * 0.7) + 0.3 * Math.sin(t * 1.9);
      for (let k = 0; k < n; k++) {
        if (pinned[k]) continue;
        const o = k * 3;
        for (let a = 0; a < 3; a++) {
          const p = pos[o + a];
          const accel = a === 1 ? -9.8 : a === 2 ? wind * (0.6 + 0.4 * Math.sin(pos[o] * 2 + t)) : 0;
          pos[o + a] = p + (p - prev[o + a]) * 0.985 + accel * h * h;
          prev[o + a] = p;
        }
      }
      for (let it = 0; it < 12; it++) {
        for (const [a, b, d] of constraints) {
          const ao = a * 3;
          const bo = b * 3;
          const dx = pos[bo] - pos[ao];
          const dy = pos[bo + 1] - pos[ao + 1];
          const dz = pos[bo + 2] - pos[ao + 2];
          const len = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (len - d) / len;
          const wa = pinned[a] ? 0 : pinned[b] ? 1 : 0.5;
          const wb = pinned[b] ? 0 : pinned[a] ? 1 : 0.5;
          pos[ao] += dx * diff * wa;
          pos[ao + 1] += dy * diff * wa;
          pos[ao + 2] += dz * diff * wa;
          pos[bo] -= dx * diff * wb;
          pos[bo + 1] -= dy * diff * wb;
          pos[bo + 2] -= dz * diff * wb;
        }
      }
    }
    (attr.array as Float32Array).set(pos);
    attr.needsUpdate = true;
    geo.computeVertexNormals();
  };

  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, fabric));
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.6, 24).rotateZ(Math.PI / 2), woodMaterial());
  rod.position.set(0, top + 0.07, 0);
  group.add(rod);
  for (const s of [-1, 1]) {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 16), woodMaterial());
    finial.position.set(s * 1.82, top + 0.07, 0);
    group.add(finial);
  }
  for (let i = 0; i <= W; i += 2) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 8, 24), goldMaterial());
    ring.position.set((-width / 2 + (i / W) * width) * 0.8, top + 0.04, 0);
    group.add(ring);
  }
  for (let i = 0; i < 90; i++) step(i / 60, 1 / 60); // let it settle before the first frame
  castAll(group);
  return { object: group, repeat: [3, 3.4], camera: [0, 0, 6.2], floorY: -1.95, frontOnly: true, step };
}

// ---------- dress form -------------------------------------------------------------------

function dressForm(): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.LatheGeometry(
    [[0, 1.55], [0.12, 1.55], [0.13, 1.42], [0.3, 1.3], [0.42, 1.18], [0.44, 0.95], [0.38, 0.65], [0.33, 0.4],
      [0.4, 0.15], [0.42, 0.0], [0.36, -0.1], [0, -0.1]].map(([r, y]) => new THREE.Vector2(r, y)),
    64,
  ).scale(1, 1, 0.7);
  g.add(new THREE.Mesh(torso, mannequinMaterial()));
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 16), woodMaterial());
  pole.position.y = -1.0;
  g.add(pole);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.06, 32), woodMaterial());
  base.position.y = -1.95;
  g.add(base);
  return g;
}

/** Body radius (front-to-back is scaled separately) at height y: blouse, waist, then skirt flare. */
const BODY: [number, number][] = [
  [1.42, 0.14], [1.3, 0.32], [1.18, 0.44], [0.95, 0.46], [0.7, 0.41], [0.4, 0.38], [0.025, 0.45], [-1.925, 0.8],
];
function bodyRadius(y: number): number {
  if (y >= BODY[0][0]) return BODY[0][1];
  for (let i = 1; i < BODY.length; i++) {
    const [y0, r0] = BODY[i - 1];
    const [y1, r1] = BODY[i];
    if (y >= y1) return r0 + ((y - y0) / (y1 - y0)) * (r1 - r0);
  }
  return BODY[BODY.length - 1][1];
}
const DEPTH = 0.74; // body is flatter front-to-back
const onBody = (theta: number, y: number, lift: number) => {
  const r = bodyRadius(y) + lift;
  return new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r * DEPTH);
};

function buildSaree(fabric: THREE.Material): Scene3D {
  const group = dressForm();
  const gold = goldMaterial();

  // Skirt: soft folds all round plus a fan of knife pleats tucked at the front (the nivi drape)
  const skirt = new THREE.CylinderGeometry(0.45, 0.8, 1.95, 320, 60, true);
  const sp = skirt.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = sp.getY(i);
    const z = sp.getZ(i);
    const theta = Math.atan2(z, x);
    const fall = (0.975 - y) / 1.95; // 0 at the waist, 1 at the hem
    const front = Math.max(0, Math.cos(theta - Math.PI / 2 + 0.15)) ** 4;
    const pleat = Math.abs(Math.sin(theta * 30)) * 0.085 * front * (0.25 + fall);
    const fold = Math.sin(theta * 11 + fall * 1.5) * 0.022 * fall;
    const r = Math.hypot(x, z) + pleat + fold;
    sp.setXYZ(i, Math.cos(theta) * r, y, Math.sin(theta) * r * DEPTH);
  }
  skirt.computeVertexNormals();
  const skirtMesh = new THREE.Mesh(skirt, fabric);
  skirtMesh.position.y = -0.95;
  group.add(skirtMesh);

  // Zari border along the hem
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.815, 0.018, 8, 200), gold);
  hem.rotation.x = Math.PI / 2;
  hem.scale.set(1, DEPTH, 1);
  hem.position.y = -1.9;
  group.add(hem);

  // Blouse
  const blouse = new THREE.Mesh(
    new THREE.LatheGeometry([[0.31, 1.3], [0.43, 1.18], [0.455, 0.95], [0.4, 0.7], [0.0, 0.7]].map(([r, y]) => new THREE.Vector2(r, y)), 96).scale(1, 1, 0.72),
    new THREE.MeshPhysicalMaterial({ color: 0x7a1530, roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xffc0cb) }),
  );
  group.add(blouse);

  // Pallu: a band that hugs the body, rising from the right hip across the chest,
  // over the left shoulder and falling down the back. Built in body coordinates (theta, y)
  // so it always lies on the figure instead of floating.
  const centre = new THREE.CatmullRomCurve3([
    new THREE.Vector3(Math.PI / 2 - 0.55, -0.05, 0),
    new THREE.Vector3(Math.PI / 2 + 0.15, 0.55, 0),
    new THREE.Vector3(Math.PI / 2 + 0.75, 1.1, 0),
    new THREE.Vector3(Math.PI + 0.05, 1.34, 0),
    new THREE.Vector3(Math.PI + 0.55, 0.95, 0),
    new THREE.Vector3(Math.PI + 0.7, -0.3, 0),
    new THREE.Vector3(Math.PI + 0.75, -1.35, 0),
  ]);
  const U = 220;
  const V = 18;
  const halfWidth = 0.24;
  const verts: number[] = [];
  const uvs: number[] = [];
  const edgeA: THREE.Vector3[] = [];
  const edgeB: THREE.Vector3[] = [];
  for (let a = 0; a <= U; a++) {
    const u = a / U;
    const c = centre.getPointAt(u);
    const t = centre.getTangentAt(u);
    // Perpendicular to the band's direction, measured in surface units (arc length vs height)
    const r = bodyRadius(c.y);
    const across = new THREE.Vector2(-t.y, t.x * r).normalize();
    for (let b = 0; b <= V; b++) {
      const s = (b / V - 0.5) * 2 * halfWidth;
      const theta = c.x + (across.x * s) / r;
      const y = c.y + across.y * s;
      const gather = 0.03 + Math.abs(Math.sin((b / V) * Math.PI * 6)) * 0.018 * Math.max(0, 1 - Math.abs(u - 0.45) * 3);
      const p = onBody(theta, y, gather);
      verts.push(p.x, p.y, p.z);
      uvs.push((b / V) * 0.6, u * 4.5);
      if (b === 0) edgeA.push(onBody(theta, y, gather + 0.006));
      if (b === V) edgeB.push(onBody(theta, y, gather + 0.006));
    }
  }
  const idx: number[] = [];
  for (let a = 0; a < U; a++) {
    for (let b = 0; b < V; b++) {
      const i0 = a * (V + 1) + b;
      idx.push(i0, i0 + 1, i0 + V + 1, i0 + 1, i0 + V + 2, i0 + V + 1);
    }
  }
  const pallu = new THREE.BufferGeometry();
  pallu.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  pallu.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  pallu.setIndex(idx);
  pallu.computeVertexNormals();
  group.add(new THREE.Mesh(pallu, fabric));
  for (const edge of [edgeA, edgeB]) {
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 300, 0.012, 6), gold));
  }

  castAll(group);
  return { object: group, repeat: [3, 1.6], camera: [0, 0.25, 6.1], target: [0, -0.2, 0], floorY: -1.98 };
}

// ---------- kurta ------------------------------------------------------------------------

function buildKurta(fabric: THREE.Material): Scene3D {
  const group = dressForm();
  const body = new THREE.LatheGeometry(
    [[0.16, 1.5], [0.2, 1.47], [0.34, 1.34], [0.47, 1.2], [0.48, 0.95], [0.43, 0.62], [0.41, 0.3], [0.47, -0.2],
      [0.56, -0.7], [0.62, -1.05], [0.6, -1.08]].map(([r, y]) => new THREE.Vector2(r, y)),
    180,
  );
  const bp = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const z = bp.getZ(i);
    const theta = Math.atan2(z, x);
    const soft = y < 0.2 ? Math.sin(theta * 9 + y * 2) * 0.018 * (0.2 - y) : 0; // loose folds at the hem
    const r = Math.hypot(x, z) + soft;
    bp.setXYZ(i, Math.cos(theta) * r, y, Math.sin(theta) * r * 0.74);
  }
  body.computeVertexNormals();
  group.add(new THREE.Mesh(body, fabric));
  for (const side of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 1.15, 64, 1, true), fabric);
    sleeve.position.set(side * 0.72, 0.85, 0);
    sleeve.rotation.z = side * 0.42;
    group.add(sleeve);
  }
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.01), goldMaterial());
  placket.position.set(0, 1.18, 0.345);
  placket.rotation.x = -0.25;
  group.add(placket);
  castAll(group);
  return { object: group, repeat: [3, 3], camera: [0, 0.2, 6.2], target: [0, -0.1, 0], floorY: -1.98 };
}

// ---------- cushion ----------------------------------------------------------------------

function buildCushion(fabric: THREE.Material): Scene3D {
  const geo = new THREE.SphereGeometry(1, 180, 180);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const shape = (v: number) => Math.sign(v) * Math.abs(v) ** 0.28;
  for (let i = 0; i < pos.count; i++) {
    const x = shape(pos.getX(i)) * 1.2;
    const y = shape(pos.getY(i)) * 1.2;
    const edge = Math.max(Math.abs(x), Math.abs(y)) / 1.2;
    const puff = 1 - 0.6 * edge ** 2;
    const wrinkle = edge > 0.75 ? Math.sin(Math.atan2(y, x) * 26) * 0.02 * (edge - 0.75) * 4 : 0;
    const z = pos.getZ(i) * 0.48 * (0.25 + puff) + Math.sign(pos.getZ(i)) * wrinkle;
    pos.setXYZ(i, x, y, z);
    uv.setXY(i, x / 2.4 + 0.5, y / 2.4 + 0.5);
  }
  geo.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, fabric));
  // Piping cord along the seam
  const r = 1.14;
  const c = 0.35;
  const outline = new THREE.Shape();
  outline.moveTo(-r + c, -r);
  outline.lineTo(r - c, -r);
  outline.quadraticCurveTo(r, -r, r, -r + c);
  outline.lineTo(r, r - c);
  outline.quadraticCurveTo(r, r, r - c, r);
  outline.lineTo(-r + c, r);
  outline.quadraticCurveTo(-r, r, -r, r - c);
  outline.lineTo(-r, -r + c);
  outline.quadraticCurveTo(-r, -r, -r + c, -r);
  const pts = outline.getSpacedPoints(200).map((p) => new THREE.Vector3(p.x, p.y, 0));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 300, 0.035, 10, true), goldMaterial()));
  group.rotation.set(-0.5, 0.45, 0.06);
  group.position.y = -0.5;
  castAll(group);
  return { object: group, repeat: [2, 2], camera: [0, 1.2, 4.8], target: [0, -0.5, 0], floorY: -1.25 };
}

// ---------- tablecloth: Verlet cloth falling onto a table ------------------------------

/** A square cloth dropped onto a table and simulated with Verlet integration plus collision
 *  against the table top: the overhang falls under gravity and the corners form the
 *  characteristic cone-shaped folds, exactly as real fabric does. */
function buildTable(fabric: THREE.Material): Scene3D {
  const N = 56;
  const size = 3.0;
  const rest = size / N;
  const half = 0.85; // table top half-width
  const topY = 0;
  const n = (N + 1) * (N + 1);
  const pos = new Float32Array(n * 3);
  const prev = new Float32Array(n * 3);
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const k = j * (N + 1) + i;
      const x = -size / 2 + i * rest;
      const z = -size / 2 + j * rest;
      pos.set([x, topY + 0.25, z], k * 3);
      prev.set([x, topY + 0.25, z], k * 3);
    }
  }
  const constraints: [number, number, number][] = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const k = j * (N + 1) + i;
      if (i < N) constraints.push([k, k + 1, rest]);
      if (j < N) constraints.push([k, k + N + 1, rest]);
      if (i < N - 1) constraints.push([k, k + 2, rest * 2]); // bending springs keep folds soft, not crumpled
      if (j < N - 1) constraints.push([k, k + 2 * (N + 1), rest * 2]);
    }
  }
  const collide = (o: number) => {
    const x = pos[o];
    const z = pos[o + 2];
    // Table top: a slightly rounded box edge
    // Table top slab only (not an infinite column: cloth hanging below the edge must stay below)
    if (Math.abs(x) < half && Math.abs(z) < half && pos[o + 1] < topY + 0.012 && pos[o + 1] > topY - 0.03) {
      pos[o + 1] = topY + 0.012;
      prev[o + 1] = pos[o + 1]; // a collision must also stop the motion, or Verlet turns it into a bounce
      prev[o] = pos[o] - (pos[o] - prev[o]) * 0.2; // friction on the top
      prev[o + 2] = pos[o + 2] - (pos[o + 2] - prev[o + 2]) * 0.2;
    }
    // Sides and apron: keep the hanging cloth outside the table
    if (pos[o + 1] <= topY - 0.03 && pos[o + 1] > topY - 0.9) {
      const ax = Math.abs(x);
      const az = Math.abs(z);
      if (ax < half + 0.012 && az < half + 0.012) {
        if (ax > az) {
          pos[o] = Math.sign(x) * (half + 0.012);
          prev[o] = pos[o];
        } else {
          pos[o + 2] = Math.sign(z) * (half + 0.012);
          prev[o + 2] = pos[o + 2];
        }
      }
    }
  };
  const solve = (dt: number) => {
    const h2 = dt * dt;
    for (let k = 0; k < n; k++) {
      const o = k * 3;
      for (let a = 0; a < 3; a++) {
        const p = pos[o + a];
        pos[o + a] = p + (p - prev[o + a]) * 0.99 + (a === 1 ? -9.8 * h2 : 0);
        prev[o + a] = p;
      }
    }
    for (let it = 0; it < 10; it++) {
      for (const [a, b, d] of constraints) {
        const ao = a * 3;
        const bo = b * 3;
        const dx = pos[bo] - pos[ao];
        const dy = pos[bo + 1] - pos[ao + 1];
        const dz = pos[bo + 2] - pos[ao + 2];
        const len = Math.hypot(dx, dy, dz) || 1e-6;
        const diff = (0.5 * (len - d)) / len;
        pos[ao] += dx * diff;
        pos[ao + 1] += dy * diff;
        pos[ao + 2] += dz * diff;
        pos[bo] -= dx * diff;
        pos[bo + 1] -= dy * diff;
        pos[bo + 2] -= dz * diff;
      }
      for (let k = 0; k < n; k++) collide(k * 3);
    }
  };
  const geo = new THREE.PlaneGeometry(size, size, N, N);
  const attr = geo.attributes.position as THREE.BufferAttribute;
  const sync = () => {
    (attr.array as Float32Array).set(pos);
    attr.needsUpdate = true;
    geo.computeVertexNormals();
  };
  // Pre-roll the first moment of the drop, then let it settle live on screen (stops after ~5 s)
  for (let s = 0; s < 60; s++) solve(1 / 120);
  sync();
  let simulated = 0.5;
  const step = (_t: number, dt: number) => {
    if (simulated > 5) return;
    const n2 = Math.min(4, Math.max(1, Math.round(dt * 120)));
    for (let s = 0; s < n2; s++) solve(1 / 120);
    simulated += n2 / 120;
    sync();
  };
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, fabric));
  const wood = woodMaterial();
  const top = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.06, half * 2), wood);
  top.position.y = topY - 0.03;
  group.add(top);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 1.3, 16), wood);
      leg.position.set(sx * (half - 0.1), topY - 0.68, sz * (half - 0.1));
      group.add(leg);
    }
  }
  // A brass bowl on the table, for scale
  const bowl = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }),
  );
  bowl.position.set(0.15, topY + 0.235, -0.1); // lower hemisphere: opening faces up
  group.add(bowl);
  group.position.y = 0.35;
  castAll(group);
  return { object: group, repeat: [3, 3], camera: [2.6, 2.2, 3.4], target: [0, -0.1, 0], floorY: -1.0, step };
}

const BUILDERS: Record<MockupType, (m: THREE.Material) => Scene3D> = {
  drape: buildDrape,
  saree: buildSaree,
  kurta: buildKurta,
  cushion: buildCushion,
  table: buildTable,
};

/** Real-time 3D preview: the generated tile is repeat-wrapped over real geometry, lit by a
 *  studio environment with soft shadows, so any seam in the tile shows as a line on the cloth. */
export default function Fabric3D({ imageUrl, kind }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    // Supersample on low-DPI screens so the print stays crisp
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio, 1.5), 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;

    const key = new THREE.DirectionalLight(0xfff4e5, 2.0);
    key.position.set(2.5, 5, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 6;
    key.shadow.bias = -0.0004;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    scene.add(key);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 0.5));

    const texture = new THREE.TextureLoader().load(imageUrl);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const weave = weaveTexture();

    const fabric = new THREE.MeshPhysicalMaterial({
      map: texture,
      bumpMap: weave,
      bumpScale: 0.35,
      roughness: 0.82,
      sheen: 0.6,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color(0xffffff),
      side: THREE.DoubleSide,
    });

    const built = BUILDERS[kind](fabric);
    texture.repeat.set(...built.repeat);
    weave.repeat.set(built.repeat[0] * 26, built.repeat[1] * 26);
    scene.add(built.object);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = built.floorY;
    floor.receiveShadow = true;
    scene.add(floor);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
    camera.position.set(...built.camera);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...(built.target ?? [0, 0, 0]));
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.enableZoom = false; // keep the mouse wheel for scrolling the page
    controls.maxPolarAngle = Math.PI * 0.55;
    controls.autoRotate = !built.frontOnly;
    controls.autoRotateSpeed = 1.2;
    if (built.frontOnly) {
      controls.minAzimuthAngle = -0.7;
      controls.maxAzimuthAngle = 0.7;
    }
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
      const dt = clock.getDelta();
      built.step?.(clock.elapsedTime, dt);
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
          if (o.material !== fabric) (o.material as THREE.Material).dispose();
        }
      });
      fabric.dispose();
      texture.dispose();
      weave.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [imageUrl, kind]);

  return <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />;
}
