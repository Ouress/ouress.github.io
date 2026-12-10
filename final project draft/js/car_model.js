import * as THREE from 'three';
import { pickSpec } from './vehicle_specs.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a) => Math.hypot(a[0], a[1], a[2]);

function normalize(a) {
  const size = length(a);
  return size > 1e-9 ? [a[0] / size, a[1] / size, a[2] / size] : [0, 1, 0];
}

function table(points, f) {
  if (f <= points[0][0]) {
    return points[0][1];
  }
  for (let i = 1; i < points.length; i++) {
    if (f <= points[i][0]) {
      const [f0, v0] = points[i - 1];
      const [f1, v1] = points[i];
      const t = f1 - f0 > 1e-9 ? (f - f0) / (f1 - f0) : 1;
      return v0 + (v1 - v0) * t;
    }
  }
  return points[points.length - 1][1];
}

function slicePositions(from, to, step, keys) {
  const list = [];
  for (let f = from; f < to; f += step) {
    list.push(f);
  }
  list.push(to);
  keys.forEach((key) => {
    if (key > from && key < to) {
      list.push(key);
    }
  });
  list.sort((a, b) => a - b);
  return list.filter((f, index) => index === 0 || f - list[index - 1] > 0.006);
}

class Buckets {
  constructor() {
    this.parts = {};
  }

  get(key) {
    if (!this.parts[key]) {
      this.parts[key] = { position: [], normal: [], uv: [] };
    }
    return this.parts[key];
  }

  triangle(key, a, b, c, na, nb, nc) {
    const face = cross(sub(b, a), sub(c, a));
    if (length(face) < 1e-10) {
      return;
    }
    const facing = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
    if (dot(face, facing) < 0) {
      [b, c] = [c, b];
      [nb, nc] = [nc, nb];
    }
    const bucket = this.get(key);
    bucket.position.push(...a, ...b, ...c);
    bucket.normal.push(...na, ...nb, ...nc);
    bucket.uv.push(0, 0, 0, 0, 0, 0);
  }

  geometry(key, geometry, matrix) {
    const shape = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    shape.applyMatrix4(matrix);
    const bucket = this.get(key);
    bucket.position.push(...shape.attributes.position.array);
    bucket.normal.push(...shape.attributes.normal.array);
    if (shape.attributes.uv) {
      bucket.uv.push(...shape.attributes.uv.array);
    } else {
      bucket.uv.push(...new Array(shape.attributes.position.count * 2).fill(0));
    }
    shape.dispose();
  }
}

const SHAPES = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinderZ: new THREE.CylinderGeometry(1, 1, 1, 14).rotateX(Math.PI / 2),
  cylinderX: new THREE.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2),
  disc: new THREE.CircleGeometry(1, 20),
  ring: new THREE.RingGeometry(0.9, 1, 24),
  shadow: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
};

const tempMatrix = new THREE.Matrix4();
const tempPosition = new THREE.Vector3();
const tempQuaternion = new THREE.Quaternion();
const tempEuler = new THREE.Euler();
const tempScale = new THREE.Vector3();

function makeMatrix(position, rotation, scale) {
  tempPosition.set(position[0], position[1], position[2]);
  tempEuler.set(rotation[0], rotation[1], rotation[2], 'YXZ');
  tempQuaternion.setFromEuler(tempEuler);
  tempScale.set(scale[0], scale[1], scale[2]);
  return tempMatrix.clone().compose(tempPosition, tempQuaternion, tempScale);
}

function addBox(buckets, key, size, position, yaw = 0) {
  buckets.geometry(key, SHAPES.box, makeMatrix(position, [0, yaw, 0], size));
}

function loft(buckets, rings, closed, centers, pick) {
  const count = rings.length;
  const size = rings[0].length;
  const normals = rings.map((ring, i) =>
    ring.map((point, j) => {
      const jNext = closed ? (j + 1) % size : Math.min(j + 1, size - 1);
      const jPrev = closed ? (j - 1 + size) % size : Math.max(j - 1, 0);
      const around = sub(ring[jNext], ring[jPrev]);
      const along = sub(rings[Math.min(i + 1, count - 1)][j], rings[Math.max(i - 1, 0)][j]);
      let normal = cross(around, along);
      if (length(normal) < 1e-9) {
        normal = sub(point, centers[i]);
      }
      normal = normalize(normal);
      return dot(normal, sub(point, centers[i])) < 0 ? [-normal[0], -normal[1], -normal[2]] : normal;
    })
  );

  const panels = closed ? size : size - 1;
  for (let i = 0; i < count - 1; i++) {
    for (let j = 0; j < panels; j++) {
      const k = (j + 1) % size;
      const key = pick(i, j);
      if (!key) {
        continue;
      }
      const a = rings[i][j];
      const b = rings[i + 1][j];
      const c = rings[i + 1][k];
      const d = rings[i][k];
      buckets.triangle(key, a, b, c, normals[i][j], normals[i + 1][j], normals[i + 1][k]);
      buckets.triangle(key, a, c, d, normals[i][j], normals[i + 1][k], normals[i][k]);
    }
  }
}

function cap(buckets, key, ring, direction) {
  const center = [0, 0, 0];
  ring.forEach((point) => {
    center[0] += point[0] / ring.length;
    center[1] += point[1] / ring.length;
    center[2] += point[2] / ring.length;
  });
  ring.forEach((point, j) => {
    const next = ring[(j + 1) % ring.length];
    buckets.triangle(key, center, point, next, direction, direction, direction);
  });
}

function makeShape(spec, details) {
  const L = spec.length;
  const half = spec.width / 2;
  const H = spec.height;
  const isTruck = spec.style === 'truck';
  const clearance = spec.clearance - (details.lowered || 0);
  const belt = spec.belt;
  const beltRear = belt + spec.beltRise;
  const deck = spec.deck !== undefined ? spec.deck : beltRear;
  const nose = Math.max(spec.nose, spec.head.y + spec.head.h / 2 + 0.03);
  const { cowl, roofFront, roofRear, glassRear } = spec;

  const top = [
    [0, nose - 0.1],
    [0.05, nose - 0.025],
    [0.14, nose],
    [cowl * 0.45, nose + (spec.hood - nose) * 0.6],
    [cowl - 0.02, spec.hood],
    [cowl + 0.04, belt]
  ];
  if (isTruck) {
    top.push([glassRear, belt], [glassRear + 0.02, spec.bedFloor], [L, spec.bedFloor]);
  } else {
    top.push([glassRear, beltRear]);
    if (glassRear < L - 0.3) {
      top.push([glassRear + 0.06, deck], [L - 0.18, deck - 0.01], [L - 0.06, spec.tailTop], [L, spec.tailTop - 0.1]);
    } else {
      top.push([L - 0.06, spec.tailTop], [L, spec.tailTop - 0.1]);
    }
  }

  const bottom = [
    [0, clearance + spec.bumperLift[0]],
    [0.35, clearance + 0.03],
    [0.7, clearance],
    [L - 0.7, clearance],
    [L - 0.3, clearance + 0.03],
    [L, clearance + spec.bumperLift[1]]
  ];

  const ft = spec.frontTaper;
  const rt = spec.rearTaper;
  const plan = [
    [0, ft],
    [0.1, ft + (1 - ft) * 0.45],
    [0.3, ft + (1 - ft) * 0.8],
    [0.7, 0.995],
    [1.1, 1],
    [L - 1.1, 1],
    [L - 0.6, 0.99],
    [L - 0.25, rt + (1 - rt) * 0.75],
    [L - 0.08, rt + (1 - rt) * 0.35],
    [L, rt]
  ];

  const wheelR = spec.wheel.r;
  const archR = wheelR + (isTruck ? 0.09 : 0.06);
  const wheelF = [spec.frontOverhang, spec.frontOverhang + spec.wheelbase];

  const yt = (f) => table(top, f);
  const hw = (f) => table(plan, f) * half;
  const yb = (f) => {
    let y = table(bottom, f);
    wheelF.forEach((wf) => {
      const d = f - wf;
      if (Math.abs(d) < archR) {
        y = Math.max(y, wheelR + Math.sqrt(archR * archR - d * d));
      }
    });
    return Math.min(y, yt(f) - 0.1);
  };

  const beltFront = yt(cowl + 0.04);
  const beltBack = yt(glassRear);
  const roof = [
    [cowl, beltFront],
    [cowl + (roofFront - cowl) * 0.4, beltFront + (H - beltFront) * 0.55],
    [roofFront, H - 0.015],
    [(roofFront + roofRear) / 2, H],
    [roofRear, H - 0.02],
    [roofRear + (glassRear - roofRear) * 0.45, H - (H - beltBack) * 0.42],
    [glassRear, beltBack]
  ];
  const roofY = (f) => table(roof, f);

  const widthAtHeight = [[0, 0.9], [0.2, 0.98], [0.35, 1], [0.68, 1], [0.85, 0.965], [1, 0.86]];

  function surfaceWidth(f, y) {
    const b = yb(f);
    const t = yt(f);
    if (y >= b && y <= t) {
      return hw(f) * table(widthAtHeight, (y - b) / (t - b));
    }
    if (f >= cowl && f <= glassRear && y > t && y <= roofY(f)) {
      const share = (y - t) / Math.max(roofY(f) - t, 0.01);
      return hw(f) * (0.93 + (spec.tumble - 0.93) * share);
    }
    return -1;
  }

  function frontF(z, y) {
    for (let f = 0; f <= 1.5; f += 0.01) {
      if (surfaceWidth(f, y) >= Math.abs(z)) {
        return f;
      }
    }
    return null;
  }
  function rearF(z, y) {
    for (let f = L; f >= L - 1.5; f -= 0.01) {
      if (surfaceWidth(f, y) >= Math.abs(z)) {
        return f;
      }
    }
    return null;
  }

  return { L, half, H, clearance, nose, yt, yb, hw, roofY, wheelF, archR, surfaceWidth, frontF, rearF };
}

function buildBody(buckets, spec, shape, extras) {
  const { L, yt, yb, hw, wheelF, archR } = shape;
  const x = (f) => L / 2 - f;

  const keys = [0.05, 0.14, spec.cowl - 0.02, spec.cowl, spec.cowl + 0.04, spec.glassRear, spec.glassRear + 0.02, spec.glassRear + 0.06, L - 0.18, L - 0.06];
  wheelF.forEach((wf) => {
    [-1.02, -1, -0.92, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 0.92, 1, 1.02].forEach((t) => keys.push(wf + archR * t));
  });
  const slices = slicePositions(0, L, 0.1, keys);

  const rings = [];
  const centers = [];
  slices.forEach((f) => {
    const b = yb(f);
    const t = yt(f);
    const w = hw(f);
    const h = t - b;
    const crown = f > 0.2 && f < L - 0.2 ? 0.015 : 0.005;
    const halfRing = [
      [0, b],
      [w * 0.9, b],
      [w * 0.98, b + Math.min(0.06, h * 0.2)],
      [w, b + h * 0.35],
      [w, b + h * 0.68],
      [w * 0.965, t - Math.min(0.06, h * 0.18)],
      [w * 0.86, t - 0.004],
      [0, t + crown]
    ];
    const ring = halfRing.map(([z, y]) => [x(f), y, z]);
    halfRing.slice(1, 7).reverse().forEach(([z, y]) => ring.push([x(f), y, -z]));
    rings.push(ring);
    centers.push([x(f), (b + t) / 2, 0]);
  });

  const bottomPanels = [0, 1, 12, 13];
  const lowerPanels = [2, 11];
  const bumperPanels = [2, 3, 4, 9, 10, 11];
  loft(buckets, rings, true, centers, (i, j) => {
    const fm = (slices[i] + slices[i + 1]) / 2;
    if (bottomPanels.includes(j)) {
      return 'dark';
    }
    if (extras.cladding && lowerPanels.includes(j)) {
      return 'dark';
    }
    if (extras.blackBumpers && (fm < 0.3 || fm > L - 0.25) && bumperPanels.includes(j)) {
      return 'dark';
    }
    return 'paint';
  });

  const endKey = extras.blackBumpers ? 'dark' : 'paint';
  cap(buckets, endKey, rings[0], [1, 0, 0]);
  cap(buckets, endKey, rings[rings.length - 1], [-1, 0, 0]);
}

function buildGreenhouse(buckets, spec, shape, extras) {
  const { L, yt, hw, roofY } = shape;
  const { cowl, roofFront, roofRear, glassRear, bPillar, cPillar } = spec;
  const x = (f) => L / 2 - f;

  const keys = [cowl + 0.12, roofFront, roofRear, (roofFront + roofRear) / 2, cPillar];
  if (bPillar) {
    keys.push(bPillar - 0.06, bPillar + 0.06);
  }
  const slices = slicePositions(cowl, glassRear, 0.1, keys);

  const rings = [];
  const centers = [];
  slices.forEach((f) => {
    const base = yt(f) - 0.015;
    const topY = Math.max(roofY(f), base + 0.002);
    const height = topY - base;
    const wBase = hw(f) * 0.93;
    const wTop = hw(f) * spec.tumble;
    const shoulder = topY - Math.min(0.08, height * 0.35);
    const crown = height > 0.15 ? 0.015 : 0;
    const halfRing = [
      [wBase, base],
      [wBase + (wTop - wBase) * 0.85, shoulder],
      [wTop * 0.88, topY],
      [0, topY + crown]
    ];
    const ring = halfRing.map(([z, y]) => [x(f), y, z]);
    halfRing.slice(0, 3).reverse().forEach(([z, y]) => ring.push([x(f), y, -z]));
    rings.push(ring);
    centers.push([x(f), base, 0]);
  });

  const pillar = spec.blackPillars ? 'gloss' : 'paint';
  const roofKey = extras.blackRoof ? 'gloss' : 'paint';

  loft(buckets, rings, false, centers, (i, j) => {
    const fm = (slices[i] + slices[i + 1]) / 2;
    const isSide = j === 0 || j === 5;
    const isCorner = j === 1 || j === 4;
    const inRoof = fm >= roofFront && fm <= roofRear;

    if (!isSide && !isCorner) {
      return inRoof ? roofKey : 'glass';
    }
    if (isCorner) {
      return inRoof ? roofKey : pillar;
    }
    if (fm < cowl + 0.12) {
      return pillar;
    }
    if (bPillar && Math.abs(fm - bPillar) < 0.06) {
      return pillar;
    }
    if (fm > cPillar) {
      return extras.blackRoof ? 'paint' : pillar;
    }
    return 'glass';
  });
}

function placeOnEnd(buckets, shape, end, key, zCenter, y, width, height, out = 0.012, depth = 0.2) {
  const pieces = Math.max(1, Math.ceil(width / 0.3));
  const pieceWidth = width / pieces;
  const find = end === 'front' ? shape.frontF : shape.rearF;
  const toX = (f) => shape.L / 2 - f;

  for (let p = 0; p < pieces; p++) {
    const z = zCenter - width / 2 + pieceWidth * (p + 0.5);
    const f = find(z, y);
    const fLeft = find(z - pieceWidth / 2, y);
    const fRight = find(z + pieceWidth / 2, y);
    if (f === null || fLeft === null || fRight === null) {
      continue;
    }
    const tangent = [toX(fRight) - toX(fLeft), 0, pieceWidth];
    const normal = normalize(end === 'front' ? [tangent[2], 0, -tangent[0]] : [-tangent[2], 0, tangent[0]]);
    const yaw = Math.atan2(-normal[2], normal[0]);
    const push = out - depth / 2;
    const position = [toX(f) + normal[0] * push, y, z + normal[2] * push];
    buckets.geometry(key, SHAPES.box, makeMatrix(position, [0, yaw, 0], [depth, height, pieceWidth * 1.02]));
  }
}

function buildDetails(buckets, spec, shape, extras, car) {
  const { L, half, yt, yb, hw, surfaceWidth } = shape;
  const x = (f) => L / 2 - f;
  const isTruck = spec.style === 'truck';

  const grille = spec.grille;
  if (grille.chrome) {
    placeOnEnd(buckets, shape, 'front', 'chrome', 0, grille.y, grille.w + 0.06, grille.h + 0.05, 0.008);
  }
  placeOnEnd(buckets, shape, 'front', 'dark', 0, grille.y, grille.w, grille.h, 0.016);
  if (grille.style === 'bars') {
    const bars = grille.h > 0.12 ? 3 : 2;
    for (let i = 0; i < bars; i++) {
      const barY = grille.y - grille.h / 2 + (grille.h / (bars + 1)) * (i + 1);
      placeOnEnd(buckets, shape, 'front', 'chrome', 0, barY, grille.w * 0.92, 0.018, 0.024, 0.1);
    }
  }
  const badgeF = shape.frontF(0, grille.y);
  if (badgeF !== null) {
    buckets.geometry('chrome', SHAPES.cylinderX, makeMatrix([x(badgeF) + 0.03, grille.y, 0], [0, 0, 0], [0.04, 0.055, 0.055]));
  }
  if (spec.intake) {
    placeOnEnd(buckets, shape, 'front', 'dark', 0, spec.intake.y, spec.intake.w, spec.intake.h, 0.01);
  }

  const head = spec.head;
  [-1, 1].forEach((side) => {
    placeOnEnd(buckets, shape, 'front', 'light', side * half * head.z, head.y, head.w, head.h, 0.012);
  });

  if (extras.fog && spec.intake) {
    [-1, 1].forEach((side) => {
      placeOnEnd(buckets, shape, 'front', 'light', side * (spec.intake.w / 2 + 0.1), spec.intake.y, 0.12, 0.06, 0.014);
    });
  }
  if (extras.towHooks && spec.intake) {
    [-1, 1].forEach((side) => {
      placeOnEnd(buckets, shape, 'front', 'caliper', side * (spec.intake.w / 2 - 0.08), spec.intake.y - 0.02, 0.07, 0.09, 0.05, 0.12);
    });
  }

  const tail = spec.tail;
  if (isTruck) {
    [-1, 1].forEach((side) => {
      addBox(buckets, 'tail', [0.05, tail.h, tail.w], [-L / 2 - 0.005, tail.y, side * (hw(L - 0.05) * 0.965 - 0.07)]);
    });
  } else if (tail.bar) {
    placeOnEnd(buckets, shape, 'rear', 'tail', 0, tail.y, half * 2 * 0.86, tail.h * 0.45, 0.012);
    [-1, 1].forEach((side) => {
      placeOnEnd(buckets, shape, 'rear', 'tail', side * half * tail.z, tail.y, tail.w, tail.h, 0.016);
    });
  } else {
    [-1, 1].forEach((side) => {
      placeOnEnd(buckets, shape, 'rear', 'tail', side * half * tail.z, tail.y, tail.w, tail.h, 0.012);
    });
  }

  if (spec.plate.front) {
    placeOnEnd(buckets, shape, 'front', 'plate', 0, spec.plate.front, 0.31, 0.155, 0.03, 0.04);
  }
  if (isTruck) {
    addBox(buckets, 'plate', [0.04, 0.155, 0.31], [-L / 2 - 0.09, spec.plate.rear, 0], Math.PI);
  } else {
    placeOnEnd(buckets, shape, 'rear', 'plate', 0, spec.plate.rear, 0.31, 0.155, 0.03, 0.04);
  }

  if (!isTruck && spec.exhaust !== 'hidden') {
    const sides = spec.exhaust === 'dual' ? [-1, 1] : [-1];
    sides.forEach((side) => {
      const y = yb(L - 0.1) + 0.06;
      buckets.geometry('chrome', SHAPES.cylinderX, makeMatrix([-L / 2 + 0.02, y, side * half * 0.55], [0, 0, 0], [0.16, 0.04, 0.04]));
    });
  }

  const mirrorKey = extras.blackBumpers ? 'gloss' : 'paint';
  const mirrorF = spec.cowl + 0.2;
  [-1, 1].forEach((side) => {
    const z = side * (hw(mirrorF) * 0.93 + 0.09);
    addBox(buckets, mirrorKey, [0.13, 0.12, 0.17], [x(mirrorF), spec.belt + 0.1, z]);
    addBox(buckets, 'dark', [0.06, 0.04, 0.1], [x(mirrorF) + 0.02, spec.belt + 0.05, z - side * 0.06]);
  });

  const handleKey = spec.handles === 'chrome' ? 'chrome' : spec.handles === 'black' ? 'dark' : 'paint';
  const handleY = spec.belt - 0.08;
  const doors = spec.style === 'roadster' ? [spec.cowl + 0.6] : [spec.cowl + 0.75, (spec.bPillar || spec.cowl + 1.2) + 0.6];
  doors.forEach((f) => {
    const width = surfaceWidth(f, handleY);
    if (width > 0) {
      [-1, 1].forEach((side) => {
        addBox(buckets, handleKey, [0.15, 0.03, 0.03], [x(f), handleY, side * (width + 0.006)]);
      });
    }
  });

  if (extras.roofRails) {
    const start = spec.roofFront + 0.1;
    const end = spec.roofRear - 0.05;
    [-1, 1].forEach((side) => {
      const z = side * hw((start + end) / 2) * spec.tumble * 0.75;
      addBox(buckets, 'dark', [end - start, 0.035, 0.04], [x((start + end) / 2), spec.height + 0.06, z]);
      [start, end].forEach((f) => addBox(buckets, 'dark', [0.08, 0.06, 0.05], [x(f), spec.height + 0.03, z]));
    });
  }
  if (extras.sunroof) {
    const start = spec.roofFront + 0.22;
    addBox(buckets, 'glass', [0.62, 0.01, hw(start) * spec.tumble * 1.1], [x(start + 0.31), spec.height + 0.017, 0]);
  }

  if (isTruck) {
    const bedStart = spec.glassRear + 0.04;
    const bedLength = L - bedStart;
    const middle = x(bedStart + bedLength / 2);
    const wallHeight = spec.bedTop - spec.bedFloor + 0.02;
    const wallY = spec.bedFloor + wallHeight / 2 - 0.01;
    const outer = hw(bedStart + bedLength / 2) * 0.965;
    [-1, 1].forEach((side) => {
      addBox(buckets, 'paint', [bedLength, wallHeight, 0.07], [middle, wallY, side * (outer - 0.035)]);
      addBox(buckets, 'dark', [bedLength, 0.03, 0.09], [middle, spec.bedTop + 0.015, side * (outer - 0.035)]);
    });
    addBox(buckets, 'paint', [0.07, wallHeight, outer * 2 - 0.1], [x(bedStart + 0.035), wallY, 0]);
    addBox(buckets, 'paint', [0.07, wallHeight, outer * 2 - 0.02], [x(L - 0.035), wallY, 0]);
    addBox(buckets, 'dark', [bedLength - 0.1, 0.02, outer * 2 - 0.16], [middle, spec.bedFloor + 0.012, 0]);
    addBox(buckets, extras.blackBumpers ? 'dark' : 'chrome', [0.2, 0.2, half * 2 * 0.98], [-L / 2 - 0.02, spec.clearance + spec.bumperLift[1] + 0.18, 0]);
  }
}

function rimKey(color) {
  if (color === 'black') {
    return 'rimBlack';
  }
  if (color === 'gunmetal') {
    return 'rimGunmetal';
  }
  return 'rimSilver';
}

function addWheel(buckets, wheel, position, side, calipers) {
  const R = wheel.r;
  const w = wheel.w;
  const rimR = R * wheel.rim;
  const rim = rimKey(wheel.color);

  const place = makeMatrix(position, [0, side > 0 ? 0 : Math.PI, 0], [1, 1, 1]);
  const add = (key, geometry, matrix) => buckets.geometry(key, geometry, place.clone().multiply(matrix));

  const profile = [
    new THREE.Vector2(rimR * 0.98, -w / 2),
    new THREE.Vector2(R - 0.035, -w / 2),
    new THREE.Vector2(R, -w / 2 + 0.045),
    new THREE.Vector2(R, w / 2 - 0.045),
    new THREE.Vector2(R - 0.035, w / 2),
    new THREE.Vector2(rimR * 0.98, w / 2)
  ];
  const tire = new THREE.LatheGeometry(profile, 22).rotateX(Math.PI / 2);
  add('tire', tire, new THREE.Matrix4());
  tire.dispose();

  add('dark', SHAPES.disc, makeMatrix([0, 0, w * 0.05], [0, 0, 0], [rimR, rimR, 1]));

  if (calipers) {
    add('caliper', SHAPES.box, makeMatrix([Math.cos(2.3) * rimR * 0.62, Math.sin(2.3) * rimR * 0.62, w / 2 - 0.09], [0, 0, 2.3 + Math.PI / 2], [0.2, 0.08, 0.06]));
  }

  add(rim, SHAPES.ring, makeMatrix([0, 0, w / 2 - 0.012], [0, 0, 0], [rimR, rimR, 1]));

  if (wheel.style === 'cover') {
    add(rim, SHAPES.cylinderZ, makeMatrix([0, 0, w / 2 - 0.03], [0, 0, 0], [rimR * 0.9, rimR * 0.9, 0.03]));
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      add('dark', SHAPES.box, makeMatrix([Math.cos(angle) * rimR * 0.62, Math.sin(angle) * rimR * 0.62, w / 2 - 0.012], [0, 0, angle], [rimR * 0.28, rimR * 0.07, 0.01]));
    }
  } else {
    const spokes = wheel.spokes;
    const thickness = wheel.style === 'multi' ? 0.11 : 0.19;
    const angles = [];
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2;
      if (wheel.style === 'split') {
        angles.push(angle - 0.11, angle + 0.11);
      } else {
        angles.push(angle);
      }
    }
    angles.forEach((angle) => {
      add(rim, SHAPES.box, makeMatrix([Math.cos(angle) * rimR * 0.5, Math.sin(angle) * rimR * 0.5, w / 2 - 0.035], [0, 0, angle], [rimR * 0.88, rimR * (wheel.style === 'split' ? 0.1 : thickness), 0.035]));
    });
  }

  add(rim, SHAPES.cylinderZ, makeMatrix([0, 0, w / 2 - 0.02], [0, 0, 0], [rimR * 0.2, rimR * 0.2, 0.05]));
}

let shared = null;

function sharedMaterials() {
  if (shared) {
    return shared;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);

  shared = {
    gloss: new THREE.MeshPhongMaterial({ color: 0x0e0f11, specular: 0x666666, shininess: 90 }),
    glass: new THREE.MeshPhongMaterial({ color: 0x1a222b, specular: 0xb9c8d6, shininess: 110 }),
    glassTint: new THREE.MeshPhongMaterial({ color: 0x08090b, specular: 0x8899aa, shininess: 110 }),
    dark: new THREE.MeshPhongMaterial({ color: 0x18191c, specular: 0x222222, shininess: 15 }),
    chrome: new THREE.MeshPhongMaterial({ color: 0xd9dde1, specular: 0xffffff, shininess: 140 }),
    rimSilver: new THREE.MeshPhongMaterial({ color: 0xbfc4ca, specular: 0xdddddd, shininess: 90 }),
    rimGunmetal: new THREE.MeshPhongMaterial({ color: 0x50545a, specular: 0x999999, shininess: 80 }),
    rimBlack: new THREE.MeshPhongMaterial({ color: 0x141517, specular: 0x555555, shininess: 70 }),
    tire: new THREE.MeshLambertMaterial({ color: 0x19191b }),
    light: new THREE.MeshBasicMaterial({ color: 0xf6f2e4 }),
    tail: new THREE.MeshBasicMaterial({ color: 0xb3121c }),
    caliper: new THREE.MeshLambertMaterial({ color: 0xc81e1e }),
    shadow: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
    paints: {}
  };
  return shared;
}

function paintMaterial(hex, glossy) {
  const materials = sharedMaterials();
  const key = `${hex}-${glossy}`;
  if (!materials.paints[key]) {
    materials.paints[key] = new THREE.MeshPhongMaterial({
      color: new THREE.Color(hex),
      specular: glossy ? 0x666666 : 0x111111,
      shininess: glossy ? 85 : 8
    });
  }
  return materials.paints[key];
}

function plateMaterial(car, text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = '#f2f2ee';
  context.fillRect(0, 0, 256, 128);
  context.strokeStyle = '#2b3a67';
  context.lineWidth = 8;
  context.strokeRect(4, 4, 248, 120);
  context.fillStyle = '#2b3a67';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '700 64px Inter, sans-serif';
  context.fillText(text, 128, 72);
  context.font = '700 20px Inter, sans-serif';
  context.fillText('SHOW OFF YOUR CARS', 128, 24);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshLambertMaterial({ map: texture });
  material.userData.ownedByCar = true;
  return material;
}

export function buildCar(car) {
  const spec = pickSpec(car);
  const details = car.details || {};
  const extras = { ...spec.extras, ...details };
  const wheel = { ...spec.wheel, ...(details.wheel || {}) };
  const shape = makeShape(spec, details);
  const buckets = new Buckets();

  buildBody(buckets, spec, shape, extras);
  buildGreenhouse(buckets, spec, shape, extras);
  buildDetails(buckets, spec, shape, extras, car);

  shape.wheelF.forEach((f) => {
    const wellHeight = shape.archR + 0.02;
    addBox(buckets, 'dark', [shape.archR * 2, wellHeight, shape.half * 2 * 0.86], [shape.L / 2 - f, wheel.r + wellHeight / 2, 0]);
  });

  shape.wheelF.forEach((f, axle) => {
    [-1, 1].forEach((side) => {
      const z = side * (shape.half - wheel.w / 2 - 0.03);
      let thisWheel = wheel;
      if (extras.oddWheel && axle === 0 && side > 0) {
        thisWheel = { ...wheel, style: 'cover', color: 'gunmetal' };
      }
      addWheel(buckets, thisWheel, [shape.L / 2 - f, wheel.r, z], side, extras.redCalipers);
    });
  });

  const materials = sharedMaterials();
  const group = new THREE.Group();
  group.name = `car-${car.id}`;
  Object.entries(buckets.parts).forEach(([key, part]) => {
    let material = materials[key];
    if (key === 'paint') {
      material = paintMaterial(car.paint, car.colorListed);
    } else if (key === 'glass' && extras.tint) {
      material = materials.glassTint;
    } else if (key === 'plate') {
      material = plateMaterial(car, extras.plate || car.owner.toUpperCase().slice(0, 8));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(part.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
    geometry.computeBoundingSphere();
    group.add(new THREE.Mesh(geometry, material));
  });

  addShadow(group, shape.L, shape.half * 2);

  group.userData.radius = Math.hypot(shape.L / 2, shape.half);
  group.userData.height = spec.height;
  return group;
}

export function addShadow(group, length, width) {
  const shadow = new THREE.Mesh(SHAPES.shadow, sharedMaterials().shadow);
  shadow.scale.set(length * 1.2, 1, width * 1.5);
  shadow.position.y = 0.012;
  shadow.renderOrder = -1;
  shadow.userData.shared = true;
  group.add(shadow);
}

export function disposeCar(group) {
  group.traverse((mesh) => {
    if (!mesh.isMesh || mesh.userData.shared) {
      return;
    }
    if (!group.userData.fromFile) {
      mesh.geometry.dispose();
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => {
      if (material.userData.ownedByCar) {
        if (material.map && !group.userData.fromFile) {
          material.map.dispose();
        }
        material.dispose();
      }
    });
  });
}
