const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const configPath = process.argv[2] || 'tools/blueprint/scion-ia.json';
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const L = config.size.length;
const W = config.size.width;
const H = config.size.height;

function readImage(file) {
  const raw = path.join(os.tmpdir(), `blueprint-${process.pid}.rgb`);
  const output = execFileSync('powershell', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(__dirname, 'read-image.ps1'),
    '-Source', path.resolve(file),
    '-Target', raw
  ], { encoding: 'utf8' });
  const [width, height] = output.trim().split(/\s+/).map(Number);
  const pixels = fs.readFileSync(raw);
  fs.unlinkSync(raw);
  return { width, height, pixels };
}

function classify(r, g, b) {
  if (r > 246 && g > 246 && b > 246) {
    return 'empty';
  }
  if (r > 150 && g < 100 && b < 100) {
    return 'red';
  }
  if (b > r + 60 && b > 100) {
    return 'paint';
  }
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  const light = (r + g + b) / 3;
  if (spread > 45) {
    return 'paint';
  }
  if (light < 50) {
    return 'line';
  }
  if (light < 140) {
    return 'dark';
  }
  if (light < 215) {
    return 'mid';
  }
  return 'light';
}

function makeView(image, box) {
  const [x0, y0, x1, y1] = box;
  const kindAt = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < x0 || x > x1 || y < y0 || y > y1) {
      return 'empty';
    }
    const i = (y * image.width + x) * 3;
    return classify(image.pixels[i], image.pixels[i + 1], image.pixels[i + 2]);
  };

  const view = { kindAt, left: Infinity, right: -1, top: Infinity, bottom: -1 };
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (kindAt(x, y) !== 'empty') {
        view.left = Math.min(view.left, x);
        view.right = Math.max(view.right, x);
        view.top = Math.min(view.top, y);
        view.bottom = Math.max(view.bottom, y);
      }
    }
  }
  return view;
}

function sample(view, px, py) {
  const counts = {};
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      let kind = view.kindAt(px + dx, py + dy);
      if (kind === 'line') {
        continue;
      }
      if (kind === 'empty') {
        kind = 'light';
      }
      counts[kind] = (counts[kind] || 0) + (dx === 0 && dy === 0 ? 2 : 1);
    }
  }
  let best = 'paint';
  let bestCount = 0;
  Object.entries(counts).forEach(([kind, count]) => {
    if (count > bestCount) {
      best = kind;
      bestCount = count;
    }
  });
  return best;
}

function median(list) {
  const sorted = list.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function fillGaps(values, bad) {
  const result = values.slice();
  for (let i = 0; i < values.length; i++) {
    if (!bad[i]) {
      continue;
    }
    let before = i - 1;
    while (before >= 0 && bad[before]) {
      before--;
    }
    let after = i + 1;
    while (after < values.length && bad[after]) {
      after++;
    }
    const a = before >= 0 ? values[before] : values[after];
    const b = after < values.length ? values[after] : values[before];
    const t = after - before > 0 ? (i - before) / (after - before) : 0;
    result[i] = a + (b - a) * t;
  }
  return result;
}

function smooth(values) {
  return values.map((value, i) => (values[Math.max(i - 1, 0)] + value * 2 + values[Math.min(i + 1, values.length - 1)]) / 4);
}

const image = readImage(config.image);
const side = makeView(image, config.views.side.box);
const top = makeView(image, config.views.top.box);
const front = makeView(image, config.views.front.box);
const rear = makeView(image, config.views.rear.box);

const sideScaleX = L / (side.right - side.left + 1);
const sideScaleY = H / (side.bottom - side.top + 1);
const sideFrontLeft = config.views.side.front === 'left';

const sideTops = [];
const sideBottoms = [];
for (let x = side.left; x <= side.right; x++) {
  let first = -1;
  let lastPaint = -1;
  for (let y = side.top; y <= side.bottom; y++) {
    const kind = side.kindAt(x, y);
    if (kind !== 'empty' && first === -1) {
      first = y;
    }
    if (kind === 'paint') {
      lastPaint = y;
    }
  }
  sideTops.push((side.bottom - first + 1) * sideScaleY);
  sideBottoms.push(lastPaint === -1 ? (side.bottom - first) * sideScaleY : (side.bottom - lastPaint) * sideScaleY);
}
const sideTopMM = smooth(sideTops);
const sideBottomMM = smooth(sideBottoms);

function sideColumn(x) {
  const along = sideFrontLeft ? L / 2 - x : x + L / 2;
  return along / sideScaleX - 0.5;
}
function sidePixel(x, y) {
  return [side.left + sideColumn(x), side.bottom + 0.5 - y / sideScaleY];
}
function lookup(values, column) {
  const i = Math.max(0, Math.min(values.length - 1, column));
  const a = Math.floor(i);
  const b = Math.min(values.length - 1, a + 1);
  return values[a] + (values[b] - values[a]) * (i - a);
}
const roofAt = (x) => lookup(sideTopMM, sideColumn(x));
const bottomAt = (x) => lookup(sideBottomMM, sideColumn(x));

const topScaleX = L / (top.right - top.left + 1);
const topFrontLeft = config.views.top.front === 'left';
const topRows = [];
for (let x = top.left; x <= top.right; x++) {
  let first = -1;
  let last = -1;
  for (let y = top.top; y <= top.bottom; y++) {
    if (top.kindAt(x, y) !== 'empty') {
      if (first === -1) {
        first = y;
      }
      last = y;
    }
  }
  topRows.push([first, last]);
}
const middle = topRows.slice(Math.floor(topRows.length * 0.45), Math.floor(topRows.length * 0.65));
const topScaleZ = W / median(middle.map(([first, last]) => last - first + 1));
const topCenter = median(middle.map(([first, last]) => (first + last) / 2));
const topRaw = topRows.map(([first, last]) => ((last - first + 1) / 2) * topScaleZ);
const topMirror = topRaw.map((half) => half > W / 2 + 25);
const topHalfMM = smooth(fillGaps(topRaw, topMirror).map((half) => Math.min(half, W / 2)));

function topColumn(x) {
  const along = topFrontLeft ? L / 2 - x : x + L / 2;
  return along / topScaleX - 0.5;
}
const planHalfAt = (x) => lookup(topHalfMM, topColumn(x));

function measureEnd(view) {
  const scale = H / (view.bottom - view.top + 1);
  const rows = [];
  for (let y = view.top; y <= view.bottom; y++) {
    let first = -1;
    let last = -1;
    for (let x = view.left; x <= view.right; x++) {
      if (view.kindAt(x, y) !== 'empty') {
        if (first === -1) {
          first = x;
        }
        last = x;
      }
    }
    rows.push([first, last]);
  }
  const body = rows.slice(Math.floor(rows.length * 0.4), Math.floor(rows.length * 0.85));
  const center = median(body.map(([first, last]) => (first + last) / 2));
  const raw = rows.map(([first, last]) => (first === -1 ? 0 : ((last - first + 1) / 2) * scale));
  const mirror = raw.map((half) => half > W / 2 + 25);
  const halves = fillGaps(raw, mirror).map((half) => Math.min(half, W / 2)).reverse();
  const mirrorRows = mirror.slice().reverse();
  return { view, scale, center, halves, mirrorRows, raw: raw.slice().reverse() };
}
const frontEnd = measureEnd(front);
const rearEnd = measureEnd(rear);

function endHalfAt(end, y) {
  return lookup(end.halves, y / end.scale - 0.5);
}
const profileHalfAt = (y) => Math.max(endHalfAt(frontEnd, y), endHalfAt(rearEnd, y));

function halfWidth(x, y, bottom, roof) {
  let half = Math.min(planHalfAt(x), profileHalfAt(y));
  const fromTop = roof - y;
  const topRound = Math.min(70, (roof - bottom) * 0.25);
  if (fromTop < topRound) {
    const t = (topRound - fromTop) / topRound;
    half *= 0.7 + 0.3 * Math.sqrt(Math.max(0, 1 - t * t));
  }
  const fromBottom = y - bottom;
  const bottomRound = Math.min(45, (roof - bottom) * 0.2);
  if (fromBottom < bottomRound) {
    const t = (bottomRound - fromBottom) / bottomRound;
    half *= 0.86 + 0.14 * Math.sqrt(Math.max(0, 1 - t * t));
  }
  return Math.max(half, 0);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const s = size(a);
  return s > 1e-9 ? [a[0] / s, a[1] / s, a[2] / s] : [0, 1, 0];
};

const parts = {};
function triangle(material, a, b, c, na, nb, nc) {
  const face = cross(sub(b, a), sub(c, a));
  if (size(face) < 1e-6) {
    return;
  }
  if (dot(face, [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]]) < 0) {
    [b, c] = [c, b];
    [nb, nc] = [nc, nb];
  }
  if (!parts[material]) {
    parts[material] = { positions: [], normals: [] };
  }
  [a, b, c].forEach((p) => parts[material].positions.push(p[0] / 1000, p[1] / 1000, p[2] / 1000));
  [na, nb, nc].forEach((n) => parts[material].normals.push(...n));
}
function flatTriangle(material, a, b, c, outward) {
  let n = unit(cross(sub(b, a), sub(c, a)));
  if (dot(n, outward) < 0) {
    n = [-n[0], -n[1], -n[2]];
  }
  triangle(material, a, b, c, n, n, n);
}

function box(material, center, dims, turn, move) {
  const [cx, cy, cz] = center;
  const [sx, sy, sz] = dims.map((d) => d / 2);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const point = (x, y, z) => move([cx + x * cos - y * sin, cy + x * sin + y * cos, cz + z]);
  const corners = [];
  for (let i = 0; i < 8; i++) {
    corners.push(point(i & 1 ? sx : -sx, i & 2 ? sy : -sy, i & 4 ? sz : -sz));
  }
  const middle = move([cx, cy, cz]);
  [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].forEach(([a, b, c, d]) => {
    const faceCenter = corners[a].map((v, k) => (v + corners[c][k]) / 2);
    const outward = sub(faceCenter, middle);
    flatTriangle(material, corners[a], corners[b], corners[c], outward);
    flatTriangle(material, corners[a], corners[c], corners[d], outward);
  });
}

const LEVELS = [0, 0.015, 0.04, 0.08, 0.13, 0.19, 0.26, 0.33, 0.41, 0.49, 0.57, 0.64, 0.71, 0.77, 0.82, 0.865, 0.9, 0.93, 0.955, 0.975, 0.99, 1];

const stations = [];
for (let x = L / 2 - 2; x > -L / 2 + 2; x -= sideScaleX) {
  stations.push(x);
}
stations.push(-L / 2 + 2);

const rings = stations.map((x) => {
  const bottom = bottomAt(x);
  const roof = Math.max(roofAt(x), bottom + 20);
  const sidePoints = LEVELS.map((f) => {
    const y = f === 1 ? roof - 12 : bottom + f * (roof - bottom);
    return [y, halfWidth(x, y, bottom, roof)];
  });
  const ring = [[x, bottom, 0]];
  sidePoints.forEach(([y, z]) => ring.push([x, y, z]));
  ring.push([x, roof, 0]);
  sidePoints.slice().reverse().forEach(([y, z]) => ring.push([x, y, -z]));
  return { x, bottom, roof, points: ring };
});

const belt = config.beltline;
function materialFor(center, normal) {
  const [x, y, z] = center;
  const [nx, ny, nz] = normal;
  if (ny < -0.6) {
    return 'Trim';
  }

  const nearFront = x > L / 2 - 700;
  const nearRear = x < -L / 2 + 700;
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const az = Math.abs(nz);

  if (ay >= ax && ay >= az) {
    const kind = sample(top, top.left + topColumn(x), topCenter + z / topScaleZ);
    if (kind === 'light' || kind === 'mid') {
      return y < belt && nearFront ? 'Headlight' : 'Glass';
    }
    if (kind === 'red') {
      return 'Taillight';
    }
    return kind === 'dark' ? 'Trim' : 'Body_Paint';
  }

  if (ax >= az) {
    const facingFront = nx > 0;
    const end = facingFront ? frontEnd : rearEnd;
    const black = (config.black || []).some((area) =>
      area.view === (facingFront ? 'front' : 'rear') && z >= area.z[0] && z <= area.z[1] && y >= area.y[0] && y <= area.y[1]
    );
    if (black) {
      return 'Trim';
    }
    const px = end.center + (facingFront ? -z : z) / end.scale;
    const py = end.view.bottom + 0.5 - y / end.scale;
    const kind = sample(end.view, px, py);
    if (kind === 'red') {
      return 'Taillight';
    }
    if (kind === 'light') {
      return y > belt ? 'Glass' : facingFront ? 'Headlight' : 'Chrome';
    }
    if (kind === 'mid') {
      return facingFront && y > 450 ? 'Headlight' : 'Trim';
    }
    return kind === 'dark' ? 'Trim' : 'Body_Paint';
  }

  const [px, py] = sidePixel(x, y);
  const kind = sample(side, px, py);
  if (kind === 'red') {
    return 'Taillight';
  }
  if (kind === 'dark') {
    return y > belt ? 'Glass' : 'Trim';
  }
  if (kind === 'light' || kind === 'mid') {
    if (y > belt) {
      return 'Glass';
    }
    return nearFront ? 'Headlight' : nearRear ? 'Taillight' : 'Trim';
  }
  return 'Body_Paint';
}

function buildBody() {
  const count = rings.length;
  const ringSize = rings[0].points.length;
  const center = (i) => [rings[i].x, (rings[i].bottom + rings[i].roof) / 2, 0];

  const normals = rings.map((ring, i) =>
    ring.points.map((point, j) => {
      const around = sub(ring.points[(j + 1) % ringSize], ring.points[(j - 1 + ringSize) % ringSize]);
      const along = sub(rings[Math.min(i + 1, count - 1)].points[j], rings[Math.max(i - 1, 0)].points[j]);
      let normal = unit(cross(around, along));
      if (dot(normal, sub(point, center(i))) < 0) {
        normal = normal.map((v) => -v);
      }
      return normal;
    })
  );

  for (let i = 0; i < count - 1; i++) {
    for (let j = 0; j < ringSize; j++) {
      const k = (j + 1) % ringSize;
      const a = rings[i].points[j];
      const b = rings[i + 1].points[j];
      const c = rings[i + 1].points[k];
      const d = rings[i].points[k];
      const middlePoint = [0, 1, 2].map((n) => (a[n] + b[n] + c[n] + d[n]) / 4);
      const panelNormal = unit([0, 1, 2].map((n) => normals[i][j][n] + normals[i + 1][j][n] + normals[i + 1][k][n] + normals[i][k][n]));
      const material = materialFor(middlePoint, panelNormal);
      triangle(material, a, b, c, normals[i][j], normals[i + 1][j], normals[i + 1][k]);
      triangle(material, a, c, d, normals[i][j], normals[i + 1][k], normals[i][k]);
    }
  }

  [[0, [1, 0, 0]], [count - 1, [-1, 0, 0]]].forEach(([i, direction]) => {
    const points = rings[i].points;
    const middlePoint = [rings[i].x, (rings[i].bottom + rings[i].roof) / 2, 0];
    points.forEach((point, j) => {
      const next = points[(j + 1) % points.length];
      const spot = [0, 1, 2].map((n) => (point[n] + next[n] + middlePoint[n]) / 3);
      triangle(materialFor(spot, direction), middlePoint, point, next, direction, direction, direction);
    });
  });
}

function findWheels() {
  const row = side.bottom - 2;
  const runs = [];
  let start = -1;
  for (let x = side.left; x <= side.right + 1; x++) {
    const filled = x <= side.right && side.kindAt(x, row) !== 'empty';
    if (filled && start === -1) {
      start = x;
    } else if (!filled && start !== -1) {
      runs.push([start, x - 1]);
      start = -1;
    }
  }
  return runs
    .sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))
    .slice(0, 2)
    .map(([a, b]) => {
      const column = (a + b) / 2 - side.left + 0.5;
      const along = column * sideScaleX;
      return sideFrontLeft ? L / 2 - along : along - L / 2;
    })
    .sort((a, b) => b - a);
}

function lathe(material, profile, segments, move) {
  for (let s = 0; s < segments; s++) {
    const a1 = (s / segments) * Math.PI * 2;
    const a2 = ((s + 1) / segments) * Math.PI * 2;
    for (let k = 0; k < profile.length - 1; k++) {
      const [r1, z1] = profile[k];
      const [r2, z2] = profile[k + 1];
      const length = Math.hypot(r2 - r1, z2 - z1) || 1;
      const nr = (z2 - z1) / length;
      const nz = -(r2 - r1) / length;
      const point = (r, z, angle) => move([r * Math.cos(angle), r * Math.sin(angle), z]);
      const normal = (angle) => unit(sub(move([nr * Math.cos(angle), nr * Math.sin(angle), nz]), move([0, 0, 0])));
      const p1 = point(r1, z1, a1);
      const p2 = point(r2, z2, a1);
      const p3 = point(r2, z2, a2);
      const p4 = point(r1, z1, a2);
      triangle(material, p1, p2, p3, normal(a1), normal(a1), normal(a2));
      triangle(material, p1, p3, p4, normal(a1), normal(a2), normal(a2));
    }
  }
}

function disc(material, inner, outer, z, segments, move) {
  const normal = unit(sub(move([0, 0, 1]), move([0, 0, 0])));
  for (let s = 0; s < segments; s++) {
    const a1 = (s / segments) * Math.PI * 2;
    const a2 = ((s + 1) / segments) * Math.PI * 2;
    const p = (r, a) => move([r * Math.cos(a), r * Math.sin(a), z]);
    if (inner > 0) {
      triangle(material, p(inner, a1), p(outer, a1), p(outer, a2), normal, normal, normal);
      triangle(material, p(inner, a1), p(outer, a2), p(inner, a2), normal, normal, normal);
    } else {
      triangle(material, move([0, 0, z]), p(outer, a1), p(outer, a2), normal, normal, normal);
    }
  }
}

function buildWheel(x, side) {
  const { radius: R, width: w, rim, spokes } = config.wheel;
  const rimR = R * rim;
  const z = side * (W / 2 - w / 2 - 25);
  const move = ([px, py, pz]) => (side > 0 ? [x + px, R + py, z + pz] : [x - px, R + py, z - pz]);

  lathe('Tire', [[rimR * 0.98, -w / 2], [R - 30, -w / 2], [R, -w / 2 + 40], [R, w / 2 - 40], [R - 30, w / 2], [rimR * 0.98, w / 2]], 28, move);
  disc('Trim', 0, rimR, -w * 0.05, 20, move);
  disc('Rim', rimR * 0.88, rimR, w / 2 - 12, 24, move);
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2;
    box('Rim', [Math.cos(angle) * rimR * 0.5, Math.sin(angle) * rimR * 0.5, w / 2 - 30], [rimR * 0.9, rimR * 0.11, 30], angle, move);
  }
  disc('Rim', 0, rimR * 0.2, w / 2 - 8, 14, move);
}

function buildWheelWell(x) {
  const R = config.wheel.radius;
  const archTop = bottomAt(x);
  const height = archTop - R + 20;
  box('Trim', [x, R + height / 2, 0], [(R + 55) * 2, height, W * 0.86], 0, (p) => p);
}

function buildMirrors() {
  const columns = topMirror.map((isMirror, i) => (isMirror ? i : -1)).filter((i) => i !== -1);
  const rows = frontEnd.mirrorRows
    .map((isMirror, i) => (isMirror && i * frontEnd.scale > H * 0.5 ? i : -1))
    .filter((i) => i !== -1);
  if (columns.length === 0 || rows.length === 0) {
    return null;
  }
  const toX = (column) => (topFrontLeft ? L / 2 - (column + 0.5) * topScaleX : (column + 0.5) * topScaleX - L / 2);
  const xFront = toX(Math.min(...columns));
  const xBack = toX(Math.max(...columns));
  const yLow = Math.min(...rows) * frontEnd.scale;
  const yHigh = (Math.max(...rows) + 1) * frontEnd.scale;
  const outer = Math.min(Math.max(...rows.map((row) => frontEnd.raw[row])), W / 2 + 220);
  const x = (xFront + xBack) / 2;
  const y = (yLow + yHigh) / 2;
  const inner = halfWidth(x, y, bottomAt(x), roofAt(x)) - 15;
  [-1, 1].forEach((side) => {
    const z = side * (inner + outer) / 2;
    box('Body_Paint', [x, y, z], [Math.abs(xFront - xBack) + 20, yHigh - yLow, outer - inner], 0, (p) => p);
  });
  return { x, y, outer };
}

function linear(hex) {
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
}

const MATERIALS = {
  Body_Paint: { color: '#0048aa', metal: 0.2, rough: 0.35 },
  Glass: { color: '#101418', metal: 0, rough: 0.08 },
  Trim: { color: '#141517', metal: 0, rough: 0.7 },
  Chrome: { color: '#cfd3d7', metal: 0.8, rough: 0.25 },
  Headlight: { color: '#e8e6df', metal: 0, rough: 0.2, glow: [0.9, 0.88, 0.8] },
  Taillight: { color: '#b0121a', metal: 0, rough: 0.3, glow: [0.55, 0.02, 0.03] },
  Tire: { color: '#1a1a1b', metal: 0, rough: 0.9 },
  Rim: { color: '#c3c7cc', metal: 0.7, rough: 0.35 }
};

function writeGLB(file) {
  const names = Object.keys(parts);
  const chunks = [];
  const json = {
    asset: { version: '2.0', generator: 'Show Off Your Cars blueprint-to-glb' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: config.name }],
    meshes: [{ name: config.name, primitives: [] }],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: []
  };
  let offset = 0;

  function addArray(values, withBounds) {
    const array = new Float32Array(values);
    const buffer = Buffer.from(array.buffer);
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buffer.length, target: 34962 });
    const accessor = { bufferView: json.bufferViews.length - 1, componentType: 5126, count: values.length / 3, type: 'VEC3' };
    if (withBounds) {
      accessor.min = [0, 1, 2].map((k) => Math.min(...values.filter((v, i) => i % 3 === k)));
      accessor.max = [0, 1, 2].map((k) => Math.max(...values.filter((v, i) => i % 3 === k)));
    }
    json.accessors.push(accessor);
    chunks.push(buffer);
    offset += buffer.length;
    return json.accessors.length - 1;
  }

  names.forEach((name, index) => {
    const settings = MATERIALS[name];
    const material = {
      name: name,
      pbrMetallicRoughness: { baseColorFactor: [...linear(settings.color), 1], metallicFactor: settings.metal, roughnessFactor: settings.rough }
    };
    if (settings.glow) {
      material.emissiveFactor = settings.glow;
    }
    json.materials.push(material);
    json.meshes[0].primitives.push({
      attributes: { POSITION: addArray(parts[name].positions, true), NORMAL: addArray(parts[name].normals, false) },
      material: index,
      mode: 4
    });
  });

  const binary = Buffer.concat(chunks);
  json.buffers.push({ byteLength: binary.length });
  let jsonBuffer = Buffer.from(JSON.stringify(json));
  jsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc((4 - (jsonBuffer.length % 4)) % 4, 0x20)]);
  const binaryPadded = Buffer.concat([binary, Buffer.alloc((4 - (binary.length % 4)) % 4)]);

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuffer.length + 8 + binaryPadded.length, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(binaryPadded.length, 0);
  binaryHeader.writeUInt32LE(0x004e4942, 4);

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, jsonHeader, jsonBuffer, binaryHeader, binaryPadded]));
}

buildBody();
const wheels = findWheels();
wheels.forEach((x) => {
  buildWheelWell(x);
  buildWheel(x, 1);
  buildWheel(x, -1);
});
const mirror = buildMirrors();
writeGLB(config.output);

const triangles = Object.values(parts).reduce((sum, part) => sum + part.positions.length / 9, 0);
console.log(`${config.name}: ${rings.length} slices, ${Math.round(triangles)} triangles -> ${config.output}`);
console.log(`  scale: side ${sideScaleX.toFixed(1)} x ${sideScaleY.toFixed(1)} mm/px, top ${topScaleX.toFixed(1)} x ${topScaleZ.toFixed(1)}, front ${frontEnd.scale.toFixed(1)}, rear ${rearEnd.scale.toFixed(1)}`);
console.log(`  wheels at ${wheels.map((x) => Math.round(x)).join(' and ')} mm (wheelbase ${Math.round(wheels[0] - wheels[1])} mm)`);
console.log(`  mirrors: ${mirror ? `at x ${Math.round(mirror.x)}, y ${Math.round(mirror.y)}, reaching ${Math.round(mirror.outer)} mm out` : 'none found'}`);
Object.entries(parts).forEach(([name, part]) => console.log(`  ${name.padEnd(11)} ${part.positions.length / 9} triangles`));
