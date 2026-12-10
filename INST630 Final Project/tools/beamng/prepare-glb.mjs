import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js';

const args = process.argv.slice(2);
const input = args[0];
const ownerTyped = args[1];
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args[at + 1] || true;
};
const targetTriangles = Number(option('--triangles')) || 0;
const repaint = args.includes('--repaint');
const smoothSimplify = args.includes('--smooth');
const creaseAngle = Number(option('--crease')) || 40;
const textureSize = Number(option('--textures')) || 0;

const cars = JSON.parse(fs.readFileSync('data/cars.json', 'utf8'));
const car = cars.find((option) => option.ownerTyped === ownerTyped);
if (!car) {
  throw new Error(`No one named "${ownerTyped}" in data/cars.json`);
}
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const output = `assets/models/${slug(car.ownerTyped)}.glb`;

const file = fs.readFileSync(input);
let offset = 12;
let json = null;
let binary = null;
while (offset < file.length) {
  const length = file.readUInt32LE(offset);
  const type = file.readUInt32LE(offset + 4);
  const chunk = file.subarray(offset + 8, offset + 8 + length);
  if (type === 0x4e4f534a) {
    json = JSON.parse(chunk.toString('utf8'));
  } else if (type === 0x004e4942) {
    binary = chunk;
  }
  offset += 8 + length;
}

const views = json.bufferViews.map((view) => binary.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength));

const COMPONENTS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(index) {
  const accessor = json.accessors[index];
  const view = json.bufferViews[accessor.bufferView];
  const Type = COMPONENTS[accessor.componentType];
  const size = SIZES[accessor.type];
  const bytes = views[accessor.bufferView];
  const stride = view.byteStride || size * Type.BYTES_PER_ELEMENT;
  const out = new Float64Array(accessor.count * size);
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readers = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };
  for (let i = 0; i < accessor.count; i++) {
    for (let k = 0; k < size; k++) {
      out[i * size + k] = data[readers[accessor.componentType]]((accessor.byteOffset || 0) + i * stride + k * Type.BYTES_PER_ELEMENT, true);
    }
  }
  return out;
}

function addView(bytes, target) {
  views.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const view = { buffer: 0, byteOffset: 0, byteLength: bytes.byteLength };
  if (target) {
    view.target = target;
  }
  json.bufferViews.push(view);
  return json.bufferViews.length - 1;
}

function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) {
        out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
      }
    }
  }
  return out;
}

function nodeMatrix(node) {
  if (node.matrix) {
    return node.matrix;
  }
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1
  ];
}

if (json.skins && json.skins.length > 0) {
  const parentOf = new Map();
  json.nodes.forEach((node, index) => (node.children || []).forEach((child) => parentOf.set(child, index)));
  const worldOf = (index) => {
    const local = nodeMatrix(json.nodes[index]);
    return parentOf.has(index) ? multiply(worldOf(parentOf.get(index)), local) : local;
  };
  const scene = json.scenes[json.scene || 0];
  let baked = 0;
  json.nodes.forEach((node) => {
    if (node.skin === undefined || node.mesh === undefined) {
      return;
    }
    const skin = json.skins[node.skin];
    const inverse = skin.inverseBindMatrices !== undefined ? readAccessor(skin.inverseBindMatrices) : null;
    const joints = skin.joints.map((joint, k) => multiply(worldOf(joint), inverse ? Array.from(inverse.subarray(k * 16, k * 16 + 16)) : nodeMatrix({})));
    json.meshes[node.mesh].primitives.forEach((primitive) => {
      const positions = readAccessor(primitive.attributes.POSITION);
      const normals = primitive.attributes.NORMAL !== undefined ? readAccessor(primitive.attributes.NORMAL) : null;
      const jointIds = readAccessor(primitive.attributes.JOINTS_0);
      const weightAccessor = json.accessors[primitive.attributes.WEIGHTS_0];
      const weightScale = weightAccessor.normalized ? (weightAccessor.componentType === 5121 ? 255 : 65535) : 1;
      const weights = readAccessor(primitive.attributes.WEIGHTS_0);
      const count = positions.length / 3;
      const outPositions = new Float32Array(count * 3);
      const outNormals = normals ? new Float32Array(count * 3) : null;
      for (let i = 0; i < count; i++) {
        const p = [0, 0, 0];
        const n = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const weight = weights[i * 4 + k] / weightScale;
          if (!weight) {
            continue;
          }
          const m = joints[jointIds[i * 4 + k]];
          const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
          for (let row = 0; row < 3; row++) {
            p[row] += weight * (m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]);
            if (normals) {
              n[row] += weight * (m[row] * normals[i * 3] + m[4 + row] * normals[i * 3 + 1] + m[8 + row] * normals[i * 3 + 2]);
            }
          }
        }
        outPositions.set(p, i * 3);
        if (normals) {
          const length = Math.hypot(...n) || 1;
          outNormals.set([n[0] / length, n[1] / length, n[2] / length], i * 3);
        }
      }
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      outPositions.forEach((value, i) => {
        min[i % 3] = Math.min(min[i % 3], value);
        max[i % 3] = Math.max(max[i % 3], value);
      });
      json.accessors.push({ bufferView: addView(outPositions, 34962), componentType: 5126, count: count, type: 'VEC3', min, max });
      primitive.attributes.POSITION = json.accessors.length - 1;
      if (normals) {
        json.accessors.push({ bufferView: addView(outNormals, 34962), componentType: 5126, count: count, type: 'VEC3' });
        primitive.attributes.NORMAL = json.accessors.length - 1;
      }
      delete primitive.attributes.JOINTS_0;
      delete primitive.attributes.WEIGHTS_0;
    });
    json.nodes.push({ name: node.name, mesh: node.mesh });
    scene.nodes.push(json.nodes.length - 1);
    delete node.mesh;
    delete node.skin;
    baked++;
  });
  delete json.skins;
  console.log(`baked ${baked} skinned meshes into their rest pose`);
}

if (targetTriangles) {
  await MeshoptSimplifier.ready;
  MeshoptSimplifier.useExperimentalFeatures = smoothSimplify;
  let total = 0;
  json.meshes.forEach((mesh) => mesh.primitives.forEach((primitive) => {
    const count = primitive.indices !== undefined ? json.accessors[primitive.indices].count : json.accessors[primitive.attributes.POSITION].count;
    total += count / 3;
  }));
  const ratio = Math.min(1, targetTriangles / total);
  const scale = (() => {
    let size = 0;
    json.meshes.forEach((mesh) => mesh.primitives.forEach((primitive) => {
      const accessor = json.accessors[primitive.attributes.POSITION];
      if (accessor.min && accessor.max) {
        size = Math.max(size, ...accessor.max.map((v, k) => v - accessor.min[k]));
      }
    }));
    return size || 1;
  })();
  let after = 0;
  json.meshes.forEach((mesh) => mesh.primitives.forEach((primitive) => {
    const positions = readAccessor(primitive.attributes.POSITION);
    const uvs = primitive.attributes.TEXCOORD_0 !== undefined ? readAccessor(primitive.attributes.TEXCOORD_0) : null;
    const originalNormals = primitive.attributes.NORMAL !== undefined ? readAccessor(primitive.attributes.NORMAL) : null;
    const count = positions.length / 3;
    const indices = primitive.indices !== undefined
      ? Uint32Array.from(readAccessor(primitive.indices))
      : Uint32Array.from({ length: count }, (v, i) => i);

    const weldOf = new Uint32Array(count);
    const first = [];
    const welded = [];
    const seen = new Map();
    const grid = 20000 / scale;
    for (let i = 0; i < count; i++) {
      const key = `${Math.round(positions[i * 3] * grid)},${Math.round(positions[i * 3 + 1] * grid)},${Math.round(positions[i * 3 + 2] * grid)}`;
      let id = seen.get(key);
      if (id === undefined) {
        id = first.length;
        seen.set(key, id);
        first.push(i);
        welded.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      }
      weldOf[i] = id;
    }
    const weldedPositions = new Float32Array(welded);
    const weldedIndices = indices.map((i) => weldOf[i]);
    const members = Array.from({ length: first.length }, () => []);
    for (let i = 0; i < count; i++) {
      members[weldOf[i]].push(i);
    }

    let weldedNormals = null;
    if (smoothSimplify && originalNormals) {
      weldedNormals = new Float32Array(first.length * 3);
      members.forEach((list, v) => {
        const sum = [0, 0, 0];
        list.forEach((i) => {
          sum[0] += originalNormals[i * 3];
          sum[1] += originalNormals[i * 3 + 1];
          sum[2] += originalNormals[i * 3 + 2];
        });
        const l = Math.hypot(...sum) || 1;
        weldedNormals.set([sum[0] / l, sum[1] / l, sum[2] / l], v * 3);
      });
    }

    let simplified = weldedIndices;
    if (ratio < 1 && weldedIndices.length > 300) {
      const target = Math.max(3, Math.floor((weldedIndices.length * ratio) / 3) * 3);
      for (const error of [0.01, 0.05, 0.15, 0.4]) {
        if (weldedNormals) {
          [simplified] = MeshoptSimplifier.simplifyWithAttributes(weldedIndices, weldedPositions, 3, weldedNormals, 3, [0.5, 0.5, 0.5], null, target, error);
        } else {
          [simplified] = MeshoptSimplifier.simplify(weldedIndices, weldedPositions, 3, target, error);
        }
        if (simplified.length <= target * 1.3) {
          break;
        }
      }
    }

    const faceCount = simplified.length / 3;
    const faceNormals = new Float32Array(faceCount * 3);
    const facesAt = new Map();
    for (let f = 0; f < faceCount; f++) {
      const [a, b, c] = [simplified[f * 3], simplified[f * 3 + 1], simplified[f * 3 + 2]];
      const p = (v, k) => weldedPositions[v * 3 + k];
      const u = [p(b, 0) - p(a, 0), p(b, 1) - p(a, 1), p(b, 2) - p(a, 2)];
      const w = [p(c, 0) - p(a, 0), p(c, 1) - p(a, 1), p(c, 2) - p(a, 2)];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...n) || 1;
      faceNormals.set([n[0] / l, n[1] / l, n[2] / l], f * 3);
      [a, b, c].forEach((v) => {
        if (!facesAt.has(v)) {
          facesAt.set(v, []);
        }
        facesAt.get(v).push(f);
      });
    }
    const crease = Math.cos((creaseAngle * Math.PI) / 180);
    const outPositions = [];
    const outNormals = [];
    const outUvs = [];
    const outIndices = [];
    const made = new Map();
    for (let f = 0; f < faceCount; f++) {
      const fn = faceNormals.subarray(f * 3, f * 3 + 3);
      for (let k = 0; k < 3; k++) {
        const v = simplified[f * 3 + k];
        const sum = [0, 0, 0];
        facesAt.get(v).forEach((other) => {
          const on = faceNormals.subarray(other * 3, other * 3 + 3);
          if (on[0] * fn[0] + on[1] * fn[1] + on[2] * fn[2] >= crease) {
            sum[0] += on[0];
            sum[1] += on[1];
            sum[2] += on[2];
          }
        });
        const l = Math.hypot(...sum) || 1;
        const n = [sum[0] / l, sum[1] / l, sum[2] / l];
        const key = `${v}|${Math.round(n[0] * 100)},${Math.round(n[1] * 100)},${Math.round(n[2] * 100)}`;
        let index = made.get(key);
        if (index === undefined) {
          index = outPositions.length / 3;
          made.set(key, index);
          outPositions.push(weldedPositions[v * 3], weldedPositions[v * 3 + 1], weldedPositions[v * 3 + 2]);
          outNormals.push(...n);
          if (uvs) {
            outUvs.push(uvs[first[v] * 2], uvs[first[v] * 2 + 1]);
          }
        }
        outIndices.push(index);
      }
    }

    const positionArray = new Float32Array(outPositions);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positionArray.length; i++) {
      min[i % 3] = Math.min(min[i % 3], positionArray[i]);
      max[i % 3] = Math.max(max[i % 3], positionArray[i]);
    }
    const attributes = {};
    json.accessors.push({ bufferView: addView(positionArray, 34962), componentType: 5126, count: positionArray.length / 3, type: 'VEC3', min, max });
    attributes.POSITION = json.accessors.length - 1;
    json.accessors.push({ bufferView: addView(new Float32Array(outNormals), 34962), componentType: 5126, count: outNormals.length / 3, type: 'VEC3' });
    attributes.NORMAL = json.accessors.length - 1;
    if (uvs) {
      json.accessors.push({ bufferView: addView(new Float32Array(outUvs), 34962), componentType: 5126, count: outUvs.length / 2, type: 'VEC2' });
      attributes.TEXCOORD_0 = json.accessors.length - 1;
    }
    primitive.attributes = attributes;
    json.accessors.push({ bufferView: addView(new Uint32Array(outIndices), 34963), componentType: 5125, count: outIndices.length, type: 'SCALAR' });
    primitive.indices = json.accessors.length - 1;
    delete primitive.targets;
    after += outIndices.length / 3;
  }));

  const usedAccessors = new Set();
  json.meshes.forEach((mesh) => mesh.primitives.forEach((primitive) => {
    Object.values(primitive.attributes).forEach((i) => usedAccessors.add(i));
    usedAccessors.add(primitive.indices);
  }));
  (json.skins || []).forEach((skin) => skin.inverseBindMatrices !== undefined && usedAccessors.add(skin.inverseBindMatrices));
  (json.animations || []).forEach((animation) => animation.samplers.forEach((s) => { usedAccessors.add(s.input); usedAccessors.add(s.output); }));
  const accessorMap = new Map();
  const keptAccessors = [];
  json.accessors.forEach((accessor, i) => {
    if (usedAccessors.has(i)) {
      accessorMap.set(i, keptAccessors.length);
      keptAccessors.push(accessor);
    }
  });
  json.accessors = keptAccessors;
  json.meshes.forEach((mesh) => mesh.primitives.forEach((primitive) => {
    Object.keys(primitive.attributes).forEach((name) => {
      primitive.attributes[name] = accessorMap.get(primitive.attributes[name]);
    });
    primitive.indices = accessorMap.get(primitive.indices);
  }));
  (json.skins || []).forEach((skin) => {
    if (skin.inverseBindMatrices !== undefined) {
      skin.inverseBindMatrices = accessorMap.get(skin.inverseBindMatrices);
    }
  });
  (json.animations || []).forEach((animation) => animation.samplers.forEach((s) => {
    s.input = accessorMap.get(s.input);
    s.output = accessorMap.get(s.output);
  }));
  console.log(`simplified ${Math.round(total)} -> ${Math.round(after)} triangles`);
}

function hexToRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

if (repaint) {
  const paint = hexToRgb(car.paint);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'repaint-'));
  (json.images || []).forEach((image, index) => {
    if (image.bufferView === undefined) {
      return;
    }
    const usedAsColor = (json.materials || []).some((material) => {
      const info = material.pbrMetallicRoughness && material.pbrMetallicRoughness.baseColorTexture;
      return info && json.textures[info.index].source === index;
    });
    if (!usedAsColor) {
      return;
    }
    const source = path.join(temp, `in-${index}.${image.mimeType === 'image/png' ? 'png' : 'jpg'}`);
    const raw = path.join(temp, `raw-${index}.rgb`);
    const result = path.join(temp, `out-${index}.jpg`);
    fs.writeFileSync(source, views[image.bufferView]);
    const [width, height] = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('tools/blueprint/read-image.ps1'), '-Source', source, '-Target', raw], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
    const pixels = fs.readFileSync(raw);

    const isPaint = (r, g, b) => {
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return light > 0.3 && light < 0.93 && (max - min) / Math.max(max, 1) < 0.28;
    };
    const lights = [];
    for (let i = 0; i < pixels.length; i += 3 * 7) {
      if (isPaint(pixels[i], pixels[i + 1], pixels[i + 2])) {
        lights.push((0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) / 255);
      }
    }
    lights.sort((a, b) => a - b);
    const typical = lights[Math.floor(lights.length / 2)] || 0.6;

    let changed = 0;
    for (let i = 0; i < pixels.length; i += 3) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (!isPaint(r, g, b)) {
        continue;
      }
      const shade = (0.299 * r + 0.587 * g + 0.114 * b) / 255 / typical;
      const lift = Math.max(0, shade - 1.15) * 90;
      for (let k = 0; k < 3; k++) {
        pixels[i + k] = Math.max(0, Math.min(255, Math.round(paint[k] * shade + lift)));
      }
      changed++;
    }
    fs.writeFileSync(raw, pixels);
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('tools/beamng/write-image.ps1'), '-Source', raw, '-Target', result, '-Width', String(width), '-Height', String(height)]);
    image.bufferView = addView(fs.readFileSync(result));
    image.mimeType = 'image/jpeg';
    console.log(`repainted ${Math.round((changed / (pixels.length / 3)) * 100)}% of texture ${index} in ${car.paint}`);
  });
  fs.rmSync(temp, { recursive: true, force: true });
}

if (textureSize) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'textures-'));
  let before = 0;
  let after = 0;
  const needsAlpha = new Set();
  (json.materials || []).forEach((material) => {
    const info = material.pbrMetallicRoughness && material.pbrMetallicRoughness.baseColorTexture;
    if (info && (material.alphaMode === 'BLEND' || material.alphaMode === 'MASK')) {
      needsAlpha.add(json.textures[info.index].source);
    }
  });
  (json.images || []).forEach((image, index) => {
    if (image.bufferView === undefined) {
      return;
    }
    const bytes = views[image.bufferView];
    const extension = image.mimeType === 'image/jpeg' ? 'jpg' : 'png';
    const toJpeg = !needsAlpha.has(index);
    const source = path.join(temp, `in-${index}.${extension}`);
    const result = path.join(temp, `out-${index}.${toJpeg ? 'jpg' : extension}`);
    fs.writeFileSync(source, bytes);
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('tools/beamng/resize-image.ps1'), '-Source', source, '-Target', result, '-MaxSide', String(textureSize), ...(toJpeg ? ['-Jpeg'] : [])]);
    const smaller = fs.readFileSync(result);
    before += bytes.byteLength;
    if (smaller.byteLength < bytes.byteLength) {
      image.bufferView = addView(smaller);
      image.mimeType = toJpeg ? 'image/jpeg' : image.mimeType;
      after += smaller.byteLength;
    } else {
      after += bytes.byteLength;
    }
  });
  fs.rmSync(temp, { recursive: true, force: true });
  console.log(`textures ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
}

const used = new Set();
(json.accessors || []).forEach((accessor) => accessor.bufferView !== undefined && used.add(accessor.bufferView));
(json.images || []).forEach((image) => image.bufferView !== undefined && used.add(image.bufferView));
const remap = new Map();
const pieces = [];
let packed = 0;
const newViews = [];
json.bufferViews.forEach((view, index) => {
  if (!used.has(index)) {
    return;
  }
  const bytes = views[index];
  remap.set(index, newViews.length);
  newViews.push({ ...view, byteOffset: packed, byteLength: bytes.byteLength });
  pieces.push(bytes);
  packed += bytes.byteLength;
  const pad = (4 - (packed % 4)) % 4;
  if (pad) {
    pieces.push(Buffer.alloc(pad));
    packed += pad;
  }
});
json.bufferViews = newViews;
json.accessors.forEach((accessor) => {
  if (accessor.bufferView !== undefined) {
    accessor.bufferView = remap.get(accessor.bufferView);
  }
});
(json.images || []).forEach((image) => {
  if (image.bufferView !== undefined) {
    image.bufferView = remap.get(image.bufferView);
  }
});
const bin = Buffer.concat(pieces);
json.buffers = [{ byteLength: bin.length }];

let jsonBuffer = Buffer.from(JSON.stringify(json));
jsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc((4 - (jsonBuffer.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBuffer.length + 8 + bin.length, 8);
const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(bin.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, bin]));
console.log(`wrote ${output} (${(fs.statSync(output).size / 1e6).toFixed(1)} MB)`);
