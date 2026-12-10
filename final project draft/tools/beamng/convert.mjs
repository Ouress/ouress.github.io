import fs from 'fs';
import path from 'path';
import sax from 'sax';
import * as THREE from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js';
import { pickSpec } from '../../js/vehicle_specs.js';

const settingsPath = process.argv[2] || 'tools/beamng/cars.json';
const onlyName = process.argv[3];
const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
const cars = JSON.parse(fs.readFileSync('data/cars.json', 'utf8'));

const MECHANICAL = /driver|passenger|engine|intake|exhaust|muffler|radiator|suspension|shock|spring|strut|coilover|subframe|brake|hub|wheel|tire|tyre|(^|_)rim|hubcap|axle|differential|driveshaft|halfshaft|transmission|transfer|fuel|battery|oilpan|turbo|supercharg|n2o|nitrous|rollcage|cage|swaybar|skin|paint_design|police|lightbar|cargo|trunkfloor|spare|jack|camera|sensor|chassis_int|underbody|undertray|skidplate|lowerarm|upperarm|knuckle|tierod|rack|pump|alternator|starter|throttle|ecu|cooling|fan|filter|bumper_inner|crashbar|reinforce|engbay|crap|tubs|innerfender|firewall|tow_?hitch|dmg|damage|broken|shatter/i;
const INTERIOR = /interior|dash|seat|steer|gauge|pedal|shifter|headliner|carpet|doorpanel|door_panel|panel_int|_int_|speaker|airbag|seatbelt|pillar_int|roof_int|frame_int|parcel|glovebox|console|radio|navi|sunvisor/i;
let keepInterior = false;
const SKIP = { test: (name) => MECHANICAL.test(name) || (!keepInterior && INTERIOR.test(name)) };

function parseJbeam(text) {
  let i = 0;
  const n = text.length;

  function skip() {
    while (i < n) {
      const c = text[i];
      if (c === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') {
          i++;
        }
      } else if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end === -1 ? n : end + 2;
      } else if (c === ',' || c === ':' || c === ' ' || c === '\t' || c === '\n' || c === '\r') {
        i++;
      } else {
        break;
      }
    }
  }

  function value() {
    skip();
    const c = text[i];
    if (c === '{') {
      i++;
      const object = {};
      for (;;) {
        skip();
        if (i >= n || text[i] === '}') {
          i++;
          return object;
        }
        const key = value();
        object[String(key)] = value();
      }
    }
    if (c === '[') {
      i++;
      const list = [];
      for (;;) {
        skip();
        if (i >= n || text[i] === ']') {
          i++;
          return list;
        }
        list.push(value());
      }
    }
    if (c === '"') {
      i++;
      let s = '';
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\') {
          s += text[i + 1];
          i += 2;
        } else {
          s += text[i++];
        }
      }
      i++;
      return s;
    }
    const start = i;
    while (i < n && !/[\s,:\]}[{"]/.test(text[i])) {
      i++;
    }
    if (i === start) {
      i++;
      return null;
    }
    const word = text.slice(start, i);
    if (word === 'true') {
      return true;
    }
    if (word === 'false') {
      return false;
    }
    if (word === 'null') {
      return null;
    }
    const number = Number(word);
    return Number.isNaN(number) ? word : number;
  }

  return value();
}

function walk(folder, test, found = []) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      walk(full, test, found);
    } else if (test(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

function loadParts(folder) {
  const parts = {};
  walk(folder, (name) => /\.jbeam$/i.test(name)).forEach((file) => {
    try {
      const content = parseJbeam(fs.readFileSync(file, 'utf8'));
      Object.entries(content || {}).forEach(([name, part]) => {
        if (part && typeof part === 'object') {
          parts[name] = part;
        }
      });
    } catch (error) {
      console.warn(`  couldn't read ${path.basename(file)}: ${error.message}`);
    }
  });
  return parts;
}

function slotsOf(part) {
  if (Array.isArray(part.slots2) && part.slots2.length > 1) {
    const header = part.slots2[0];
    const nameAt = header.indexOf('name');
    const defaultAt = header.indexOf('default');
    return part.slots2.slice(1).filter(Array.isArray).map((row) => ({ name: row[nameAt], default: row[defaultAt] }));
  }
  if (Array.isArray(part.slots)) {
    return part.slots.slice(1).filter(Array.isArray).map((row) => ({ name: row[0], default: row[1] }));
  }
  return [];
}

function activeParts(parts, config) {
  const chosen = config.parts || {};
  let main = config.mainPartName && parts[config.mainPartName] ? config.mainPartName : null;
  if (!main) {
    main = Object.keys(parts).find((name) => parts[name].slotType === 'main' && (!config.model || name === config.model))
      || Object.keys(parts).find((name) => parts[name].slotType === 'main');
  }

  const result = [];
  const seen = new Set();
  function visit(name, slotPath) {
    const part = parts[name];
    if (!part || seen.has(name)) {
      return;
    }
    seen.add(name);
    result.push({ name: name, part: part, skip: SKIP.test(slotPath + '/' + name) });
    slotsOf(part).forEach((slot) => {
      const pick = Object.prototype.hasOwnProperty.call(chosen, slot.name) ? chosen[slot.name] : slot.default;
      if (pick) {
        visit(pick, slotPath + '/' + slot.name);
      }
    });
  }
  visit(main, '');
  return result;
}

function meshNames(active) {
  const names = new Set();
  active.filter((entry) => !entry.skip).forEach(({ part }) => {
    (part.flexbodies || []).forEach((row) => {
      if (Array.isArray(row) && typeof row[0] === 'string' && row[0] !== 'mesh' && !SKIP.test(row[0])) {
        names.add(row[0].toLowerCase());
      }
    });
  });
  return names;
}

function loadMaterialInfo(folder, parts) {
  const paint = new Set();
  walk(folder, (name) => /materials\.json$/i.test(name)).forEach((file) => {
    let content;
    try {
      content = parseJbeam(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      return;
    }
    Object.entries(content || {}).forEach(([key, material]) => {
      const name = String((material && material.mapTo) || key).toLowerCase();
      if (/"instanceDiffuse":true/.test(JSON.stringify(material))) {
        paint.add(name);
      }
      if (name.includes('.skin.')) {
        paint.add(name.split('.skin.')[0]);
      }
    });
  });

  const glow = {};
  Object.values(parts).forEach((part) => {
    Object.entries(part.glowMap || {}).forEach(([name, entry]) => {
      const functions = Object.keys((entry && entry.simpleFunction) || {}).join(' ').toLowerCase();
      let kind = 'Headlight';
      if (/signal|turn|hazard/.test(functions)) {
        kind = 'Signal';
      } else if (/brake|tail|running/.test(functions) && !/lowbeam|highbeam|fog/.test(functions)) {
        kind = 'Taillight';
      } else if (/reverse/.test(functions)) {
        kind = 'Headlight';
      }
      glow[name.toLowerCase()] = kind;
    });
  });
  return { paint, glow };
}

function classify(material, node, info) {
  const m = material.toLowerCase();
  const n = node.toLowerCase();
  if (info.glow[m]) {
    return /tail|rear/.test(n) && info.glow[m] === 'Headlight' && !/reverse/.test(m) ? 'Taillight' : info.glow[m];
  }
  if (/backlight|windshield|windscreen|(^|_)glass($|_)|window/.test(m) && !/light_?glass|lamp/.test(m)) {
    return 'Glass';
  }
  if (info.paint.has(m) || /carpaint|car_paint|(^|_)paint($|_)|bodycolou?r|(^|_)body$/.test(m)) {
    return 'Body_Paint';
  }
  const lightNode = /headlight|taillight|tail_light|head_light|lamp|lights?(_|$)/.test(n);
  if (/signal|indicator|blinker|turn/.test(m)) {
    return 'Signal';
  }
  if (/(tail|brake|stop|rear).*(light|lamp)|(light|lamp).*(tail|brake|stop|rear)|taillight|brakelight/.test(m)) {
    return 'Taillight';
  }
  if (/light|lamp|led|drl|lowbeam|highbeam|fog|reflector/.test(m) || (lightNode && /glass|lens|chrome|clear/.test(m))) {
    return /tail|rear/.test(n) ? 'Taillight' : 'Headlight';
  }
  if (/glass|window|windshield|windscreen/.test(m)) {
    return 'Glass';
  }
  if (/chrome|metal|steel|alu|silver|badge|logo|emblem|lettering|exhaust_tip/.test(m)) {
    return 'Chrome';
  }
  if (/plate|licen/.test(m)) {
    return 'Plate';
  }
  return 'Trim';
}

function numberCollector() {
  let leftover = '';
  let values = new Float64Array(1024);
  let count = 0;
  function push(value) {
    if (count === values.length) {
      const bigger = new Float64Array(values.length * 2);
      bigger.set(values);
      values = bigger;
    }
    values[count++] = value;
  }
  return {
    add(text) {
      const chunk = leftover + text;
      const tokens = chunk.split(/\s+/);
      leftover = /\s$/.test(chunk) ? '' : tokens.pop();
      tokens.forEach((token) => {
        if (token !== '') {
          push(Number(token));
        }
      });
    },
    finish() {
      if (leftover !== '') {
        push(Number(leftover));
        leftover = '';
      }
      return values.subarray(0, count);
    }
  };
}

function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      for (let k = 0; k < 4; k++) {
        out[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c];
      }
    }
  }
  return out;
}
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function translation(x, y, z) {
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
}
function rotation(x, y, z, degrees) {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  const length = Math.hypot(x, y, z) || 1;
  [x, y, z] = [x / length, y / length, z / length];
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0,
    0, 0, 0, 1
  ];
}
function scaling(x, y, z) {
  return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
}

function streamFile(file, handlers) {
  return new Promise((resolve, reject) => {
    const stream = sax.createStream(true, { trim: false, normalize: false, position: false });
    stream.on('opentag', handlers.open || (() => {}));
    stream.on('closetag', handlers.close || (() => {}));
    stream.on('text', handlers.text || (() => {}));
    stream.on('error', function (error) {
      this._parser.error = null;
      this._parser.resume();
    });
    stream.on('end', resolve);
    fs.createReadStream(file).on('error', reject).pipe(stream);
  });
}

async function readScene(file) {
  const materials = {};
  const instances = [];
  const stack = [];
  let currentMaterial = null;
  let matrixText = null;
  let transformKind = null;
  let current = null;

  await streamFile(file, {
    open(tag) {
      const name = tag.name;
      if (name === 'material') {
        currentMaterial = tag.attributes.id;
        materials[currentMaterial] = tag.attributes.name || tag.attributes.id;
      } else if (name === 'node') {
        const parent = stack.length ? stack[stack.length - 1].world : IDENTITY;
        current = { name: tag.attributes.name || tag.attributes.id || '', local: IDENTITY, parent: parent, world: parent };
        stack.push(current);
      } else if (current && ['matrix', 'translate', 'rotate', 'scale'].includes(name)) {
        transformKind = name;
        matrixText = '';
      } else if (current && name === 'instance_geometry') {
        current.geometry = { url: tag.attributes.url.replace('#', ''), bindings: {} };
      } else if (current && current.geometry && name === 'instance_material') {
        current.geometry.bindings[tag.attributes.symbol] = tag.attributes.target.replace('#', '');
      }
    },
    text(text) {
      if (matrixText !== null) {
        matrixText += text;
      }
    },
    close(name) {
      if (matrixText !== null && name === transformKind) {
        const v = matrixText.trim().split(/\s+/).map(Number);
        let m = IDENTITY;
        if (name === 'matrix') {
          m = v;
        } else if (name === 'translate') {
          m = translation(v[0], v[1], v[2]);
        } else if (name === 'rotate') {
          m = rotation(v[0], v[1], v[2], v[3]);
        } else if (name === 'scale') {
          m = scaling(v[0], v[1], v[2]);
        }
        current.local = multiply(current.local, m);
        current.world = multiply(current.parent, current.local);
        matrixText = null;
      } else if (name === 'node') {
        const node = stack.pop();
        if (node.geometry) {
          instances.push(node);
        }
        current = stack.length ? stack[stack.length - 1] : null;
      } else if (name === 'material') {
        currentMaterial = null;
      }
    }
  });
  return { materials, instances };
}

async function readGeometries(file, wantedIds, onGeometry) {
  let geometry = null;
  let source = null;
  let collector = null;
  let primitive = null;
  let vertices = null;

  await streamFile(file, {
    open(tag) {
      const name = tag.name;
      if (name === 'geometry') {
        geometry = wantedIds.has(tag.attributes.id) ? { id: tag.attributes.id, sources: {}, vertices: {}, primitives: [] } : null;
        return;
      }
      if (!geometry) {
        return;
      }
      if (name === 'source') {
        source = { id: tag.attributes.id, stride: 3 };
      } else if (name === 'float_array' && source) {
        collector = numberCollector();
      } else if (name === 'accessor' && source) {
        source.stride = Number(tag.attributes.stride || 3);
      } else if (name === 'vertices') {
        vertices = { id: tag.attributes.id, inputs: {} };
      } else if (name === 'input' && vertices && !primitive) {
        vertices.inputs[tag.attributes.semantic] = tag.attributes.source.replace('#', '');
      } else if (['triangles', 'polylist', 'polygons'].includes(name)) {
        primitive = { kind: name, material: tag.attributes.material || '', inputs: [], vcount: null, p: [] };
      } else if (name === 'input' && primitive) {
        primitive.inputs.push({ semantic: tag.attributes.semantic, source: tag.attributes.source.replace('#', ''), offset: Number(tag.attributes.offset || 0), set: Number(tag.attributes.set || 0) });
      } else if ((name === 'p' || name === 'vcount') && primitive) {
        collector = numberCollector();
      }
    },
    text(text) {
      if (collector) {
        collector.add(text);
      }
    },
    close(name) {
      if (!geometry) {
        return;
      }
      if (name === 'float_array' && collector) {
        source.data = Float32Array.from(collector.finish());
        collector = null;
      } else if (name === 'source' && source) {
        geometry.sources[source.id] = source;
        source = null;
      } else if (name === 'vertices') {
        geometry.vertices[vertices.id] = vertices;
        vertices = null;
      } else if (name === 'vcount' && collector) {
        primitive.vcount = Uint32Array.from(collector.finish());
        collector = null;
      } else if (name === 'p' && collector) {
        primitive.p.push(Uint32Array.from(collector.finish()));
        collector = null;
      } else if (['triangles', 'polylist', 'polygons'].includes(name)) {
        geometry.primitives.push(primitive);
        primitive = null;
      } else if (name === 'geometry') {
        onGeometry(geometry);
        geometry = null;
      }
    }
  });
}

function toSite(m, x, y, z) {
  const wx = m[0] * x + m[1] * y + m[2] * z + m[3];
  const wy = m[4] * x + m[5] * y + m[6] * z + m[7];
  const wz = m[8] * x + m[9] * y + m[10] * z + m[11];
  return [-wy, wz, -wx];
}
function normalToSite(m, x, y, z) {
  const wx = m[0] * x + m[1] * y + m[2] * z;
  const wy = m[4] * x + m[5] * y + m[6] * z;
  const wz = m[8] * x + m[9] * y + m[10] * z;
  const length = Math.hypot(wx, wy, wz) || 1;
  return [-wy / length, wz / length, -wx / length];
}

function addGeometry(buckets, geometry, instance, materials, info) {
  const m = IDENTITY;

  const positionSource = Object.values(geometry.sources).find((source) => /position/i.test(source.id));
  if (positionSource && positionSource.data) {
    let reach = 0;
    for (let i = 0; i < positionSource.data.length; i++) {
      reach = Math.max(reach, Math.abs(positionSource.data[i]));
    }
    if (reach > 4) {
      console.log(`  skipped ${instance.name} (reaches ${reach.toFixed(0)} m from the middle, so it isn't part of the car)`);
      return;
    }
  }

  geometry.primitives.forEach((primitive) => {
    const target = instance.geometry.bindings[primitive.material] || primitive.material;
    const materialName = materials[target] || target || 'unknown';
    const kind = classify(materialName, instance.name, info);
    if (!buckets[kind]) {
      buckets[kind] = { positions: [], normals: [] };
    }
    const bucket = buckets[kind];

    const stride = Math.max(...primitive.inputs.map((input) => input.offset)) + 1;
    const vertexInput = primitive.inputs.find((input) => input.semantic === 'VERTEX');
    if (!vertexInput) {
      return;
    }
    const vertexSet = geometry.vertices[vertexInput.source];
    const positions = geometry.sources[vertexSet ? vertexSet.inputs.POSITION : vertexInput.source];
    const normalInput = primitive.inputs.find((input) => input.semantic === 'NORMAL');
    let normals = normalInput ? geometry.sources[normalInput.source] : null;
    let normalOffset = normalInput ? normalInput.offset : vertexInput.offset;
    if (!normals && vertexSet && vertexSet.inputs.NORMAL) {
      normals = geometry.sources[vertexSet.inputs.NORMAL];
      normalOffset = vertexInput.offset;
    }
    if (!positions || !positions.data) {
      return;
    }

    const corner = (indices, k) => {
      const pi = indices[k * stride + vertexInput.offset];
      const p = toSite(m, positions.data[pi * 3], positions.data[pi * 3 + 1], positions.data[pi * 3 + 2]);
      let nrm = null;
      if (normals && normals.data) {
        const ni = indices[k * stride + normalOffset];
        nrm = normalToSite(m, normals.data[ni * 3], normals.data[ni * 3 + 1], normals.data[ni * 3 + 2]);
      }
      return [p, nrm];
    };
    const emit = (a, b, c) => {
      let [na, nb, nc] = [a[1], b[1], c[1]];
      if (!na || !nb || !nc) {
        const u = [b[0][0] - a[0][0], b[0][1] - a[0][1], b[0][2] - a[0][2]];
        const v = [c[0][0] - a[0][0], c[0][1] - a[0][1], c[0][2] - a[0][2]];
        const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...f) || 1;
        na = nb = nc = [f[0] / l, f[1] / l, f[2] / l];
      }
      bucket.positions.push(...a[0], ...b[0], ...c[0]);
      bucket.normals.push(...na, ...nb, ...nc);
    };

    primitive.p.forEach((indices) => {
      if (primitive.kind === 'triangles') {
        const count = indices.length / stride;
        for (let k = 0; k + 2 < count; k += 3) {
          emit(corner(indices, k), corner(indices, k + 1), corner(indices, k + 2));
        }
      } else {
        const counts = primitive.vcount || [indices.length / stride];
        let start = 0;
        counts.forEach((sides) => {
          const first = corner(indices, start);
          for (let k = 1; k + 1 < sides; k++) {
            emit(first, corner(indices, start + k), corner(indices, start + k + 1));
          }
          start += sides;
        });
      }
    });
  });
}

function weld(positions) {
  const map = new Map();
  const unique = [];
  const indices = new Uint32Array(positions.length / 3);
  for (let i = 0; i < positions.length / 3; i++) {
    const key = `${Math.round(positions[i * 3] * 2000)},${Math.round(positions[i * 3 + 1] * 2000)},${Math.round(positions[i * 3 + 2] * 2000)}`;
    let index = map.get(key);
    if (index === undefined) {
      index = unique.length / 3;
      map.set(key, index);
      unique.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    }
    indices[i] = index;
  }
  return { positions: new Float32Array(unique), indices };
}

function creasedNormals(positions, indices) {
  const faceCount = indices.length / 3;
  const faceNormals = new Float32Array(faceCount * 3);
  const facesAt = new Map();
  for (let f = 0; f < faceCount; f++) {
    const [a, b, c] = [indices[f * 3], indices[f * 3 + 1], indices[f * 3 + 2]];
    const u = [positions[b * 3] - positions[a * 3], positions[b * 3 + 1] - positions[a * 3 + 1], positions[b * 3 + 2] - positions[a * 3 + 2]];
    const v = [positions[c * 3] - positions[a * 3], positions[c * 3 + 1] - positions[a * 3 + 1], positions[c * 3 + 2] - positions[a * 3 + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    faceNormals.set([n[0] / l, n[1] / l, n[2] / l], f * 3);
    [a, b, c].forEach((vertex) => {
      if (!facesAt.has(vertex)) {
        facesAt.set(vertex, []);
      }
      facesAt.get(vertex).push(f);
    });
  }
  const crease = Math.cos((40 * Math.PI) / 180);
  const outPositions = [];
  const outNormals = [];
  const outIndices = [];
  const seen = new Map();
  for (let f = 0; f < faceCount; f++) {
    const fn = faceNormals.subarray(f * 3, f * 3 + 3);
    for (let k = 0; k < 3; k++) {
      const vertex = indices[f * 3 + k];
      const sum = [0, 0, 0];
      facesAt.get(vertex).forEach((other) => {
        const on = faceNormals.subarray(other * 3, other * 3 + 3);
        if (on[0] * fn[0] + on[1] * fn[1] + on[2] * fn[2] >= crease) {
          sum[0] += on[0];
          sum[1] += on[1];
          sum[2] += on[2];
        }
      });
      const l = Math.hypot(...sum) || 1;
      const n = [sum[0] / l, sum[1] / l, sum[2] / l];
      const key = `${vertex}|${Math.round(n[0] * 100)},${Math.round(n[1] * 100)},${Math.round(n[2] * 100)}`;
      let index = seen.get(key);
      if (index === undefined) {
        index = outPositions.length / 3;
        seen.set(key, index);
        outPositions.push(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
        outNormals.push(...n);
      }
      outIndices.push(index);
    }
  }
  return { positions: outPositions, normals: outNormals, indices: outIndices };
}

function simplifyBucket(bucket, ratio, careful) {
  const welded = weld(bucket.positions);
  let indices = welded.indices;
  if (ratio < 1) {
    const normals = new Float32Array(welded.positions.length);
    for (let i = 0; i < welded.indices.length; i++) {
      const v = welded.indices[i];
      normals[v * 3] += bucket.normals[i * 3];
      normals[v * 3 + 1] += bucket.normals[i * 3 + 1];
      normals[v * 3 + 2] += bucket.normals[i * 3 + 2];
    }
    for (let v = 0; v < normals.length; v += 3) {
      const l = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1;
      normals[v] /= l;
      normals[v + 1] /= l;
      normals[v + 2] /= l;
    }
    const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
    const errors = careful ? [0.01, 0.03, 0.08] : [0.02, 0.06, 0.15];
    for (const error of errors) {
      [indices] = MeshoptSimplifier.simplifyWithAttributes(welded.indices, welded.positions, 3, normals, 3, [0.5, 0.5, 0.5], null, target, error);
      if (indices.length <= target * 1.3) {
        break;
      }
    }
  }
  return creasedNormals(welded.positions, indices);
}

function wheelParts(center, side, wheel, calipers) {
  const parts = { Tire: [], Rim: [], Trim: [], Caliper: [] };
  const R = wheel.r;
  const w = wheel.w;
  const rimR = R * wheel.rim;
  const move = ([x, y, z]) => (side > 0 ? [center[0] + x, center[1] + y, center[2] + z] : [center[0] - x, center[1] + y, center[2] - z]);
  const turnNormal = ([x, y, z]) => (side > 0 ? [x, y, z] : [-x, y, -z]);
  const tri = (kind, a, b, c, n1, n2, n3) => parts[kind].push([move(a), move(b), move(c), turnNormal(n1), turnNormal(n2 || n1), turnNormal(n3 || n1)]);

  const segments = 24;
  const profile = [[rimR * 0.98, -w / 2], [R - 0.03, -w / 2], [R, -w / 2 + 0.04], [R, w / 2 - 0.04], [R - 0.03, w / 2], [rimR * 0.98, w / 2]];
  for (let s = 0; s < segments; s++) {
    const a1 = (s / segments) * Math.PI * 2;
    const a2 = ((s + 1) / segments) * Math.PI * 2;
    for (let k = 0; k < profile.length - 1; k++) {
      const [r1, z1] = profile[k];
      const [r2, z2] = profile[k + 1];
      const l = Math.hypot(r2 - r1, z2 - z1) || 1;
      const nr = (z2 - z1) / l;
      const nz = -(r2 - r1) / l;
      const p = (r, z, a) => [r * Math.cos(a), r * Math.sin(a), z];
      const n = (a) => [nr * Math.cos(a), nr * Math.sin(a), nz];
      tri('Tire', p(r1, z1, a1), p(r2, z2, a1), p(r2, z2, a2), n(a1), n(a1), n(a2));
      tri('Tire', p(r1, z1, a1), p(r2, z2, a2), p(r1, z1, a2), n(a1), n(a2), n(a2));
    }
    const out = [0, 0, 1];
    const q = (r, a, z) => [r * Math.cos(a), r * Math.sin(a), z];
    tri('Trim', [0, 0, -w * 0.05], q(rimR, a1, -w * 0.05), q(rimR, a2, -w * 0.05), out);
    tri('Rim', q(rimR * 0.88, a1, w / 2 - 0.012), q(rimR, a1, w / 2 - 0.012), q(rimR, a2, w / 2 - 0.012), out);
    tri('Rim', q(rimR * 0.88, a1, w / 2 - 0.012), q(rimR, a2, w / 2 - 0.012), q(rimR * 0.88, a2, w / 2 - 0.012), out);
    tri('Rim', [0, 0, w / 2 - 0.01], q(rimR * 0.2, a1, w / 2 - 0.01), q(rimR * 0.2, a2, w / 2 - 0.01), out);
  }

  const spokes = [];
  for (let i = 0; i < wheel.spokes; i++) {
    const a = (i / wheel.spokes) * Math.PI * 2;
    if (wheel.style === 'split') {
      spokes.push(a - 0.11, a + 0.11);
    } else {
      spokes.push(a);
    }
  }
  const width = rimR * (wheel.style === 'multi' ? 0.11 : wheel.style === 'split' ? 0.1 : 0.19);
  spokes.forEach((a) => {
    const along = [Math.cos(a), Math.sin(a)];
    const across = [-Math.sin(a), Math.cos(a)];
    const z = w / 2 - 0.02;
    const p = (r, s) => [along[0] * r + across[0] * s, along[1] * r + across[1] * s, z];
    const a1 = p(rimR * 0.18, -width / 2);
    const a2 = p(rimR * 0.9, -width / 2);
    const a3 = p(rimR * 0.9, width / 2);
    const a4 = p(rimR * 0.18, width / 2);
    tri('Rim', a1, a2, a3, [0, 0, 1]);
    tri('Rim', a1, a3, a4, [0, 0, 1]);
  });

  if (calipers) {
    const a = 2.3;
    const z = w / 2 - 0.06;
    const p = (r, s) => [Math.cos(a) * r - Math.sin(a) * s, Math.sin(a) * r + Math.cos(a) * s, z];
    tri('Caliper', p(rimR * 0.5, -0.09), p(rimR * 0.78, -0.09), p(rimR * 0.78, 0.09), [0, 0, 1]);
    tri('Caliper', p(rimR * 0.5, -0.09), p(rimR * 0.78, 0.09), p(rimR * 0.5, 0.09), [0, 0, 1]);
  }
  return parts;
}

const LOOK = {
  Body_Paint: { color: [0.55, 0.55, 0.55], metal: 0.3, rough: 0.35 },
  Glass: { color: [0.012, 0.016, 0.02], metal: 0, rough: 0.05 },
  Trim: { color: [0.012, 0.012, 0.013], metal: 0, rough: 0.65 },
  Chrome: { color: [0.62, 0.65, 0.68], metal: 0.8, rough: 0.2 },
  Headlight: { color: [0.8, 0.79, 0.75], metal: 0, rough: 0.15, glow: [0.85, 0.82, 0.72] },
  Taillight: { color: [0.45, 0.01, 0.015], metal: 0, rough: 0.2, glow: [0.5, 0.01, 0.015] },
  Signal: { color: [0.6, 0.25, 0.02], metal: 0, rough: 0.2, glow: [0.45, 0.18, 0.01] },
  Plate: { color: [0.8, 0.8, 0.78], metal: 0, rough: 0.6 },
  Tire: { color: [0.01, 0.01, 0.011], metal: 0, rough: 0.9 },
  Rim: { color: [0.55, 0.57, 0.6], metal: 0.7, rough: 0.35 },
  Caliper: { color: [0.5, 0.02, 0.02], metal: 0, rough: 0.5 }
};

function writeGLB(file, meshes, name) {
  const json = {
    asset: { version: '2.0', generator: 'Show Off Your Cars beamng-to-glb' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: name }],
    meshes: [{ name: name, primitives: [] }],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: []
  };
  const chunks = [];
  let offset = 0;
  function add(array, target, type, componentType, bounds) {
    const buffer = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buffer.length, target: target });
    const accessor = { bufferView: json.bufferViews.length - 1, componentType: componentType, count: type === 'VEC3' ? array.length / 3 : array.length, type: type };
    if (bounds) {
      accessor.min = [Infinity, Infinity, Infinity];
      accessor.max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < array.length; i++) {
        accessor.min[i % 3] = Math.min(accessor.min[i % 3], array[i]);
        accessor.max[i % 3] = Math.max(accessor.max[i % 3], array[i]);
      }
    }
    json.accessors.push(accessor);
    chunks.push(buffer);
    offset += buffer.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      offset += pad;
    }
    return json.accessors.length - 1;
  }

  Object.entries(meshes).forEach(([kind, mesh], index) => {
    const look = LOOK[kind] || LOOK.Trim;
    const material = { name: kind, doubleSided: kind === 'Glass', pbrMetallicRoughness: { baseColorFactor: [...look.color, 1], metallicFactor: look.metal, roughnessFactor: look.rough } };
    if (look.glow) {
      material.emissiveFactor = look.glow;
    }
    json.materials.push(material);
    json.meshes[0].primitives.push({
      attributes: {
        POSITION: add(new Float32Array(mesh.positions), 34962, 'VEC3', 5126, true),
        NORMAL: add(new Float32Array(mesh.normals), 34962, 'VEC3', 5126, false)
      },
      indices: add(new Uint32Array(mesh.indices), 34963, 'SCALAR', 5125, false),
      material: index,
      mode: 4
    });
  });

  const binary = Buffer.concat(chunks);
  json.buffers.push({ byteLength: binary.length });
  let jsonBuffer = Buffer.from(JSON.stringify(json));
  jsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc((4 - (jsonBuffer.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuffer.length + 8 + binary.length, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(binary.length, 0);
  binaryHeader.writeUInt32LE(0x004e4942, 4);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, jsonHeader, jsonBuffer, binaryHeader, binary]));
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function convert(key, job) {
  const started = Date.now();
  const car = cars.find((option) => option.ownerTyped === job.owner);
  if (!car) {
    throw new Error(`No one named "${job.owner}" in data/cars.json`);
  }
  const folder = path.join(settings._unpacked, key, job.folder);
  keepInterior = Boolean(job.keepInterior);
  const config = parseJbeam(fs.readFileSync(path.join(folder, job.config), 'utf8'));
  const parts = loadParts(folder);
  const active = activeParts(parts, config);
  const wanted = meshNames(active);
  const info = loadMaterialInfo(folder, parts);
  console.log(`\n${key}: ${job.config} -> ${active.length} parts, ${wanted.size} meshes wanted`);

  const buckets = {};
  const found = new Set();
  for (const dae of job.dae) {
    const file = path.join(folder, dae);
    const scene = await readScene(file);
    const instances = scene.instances.filter((node) => wanted.has(node.name.toLowerCase()));
    instances.forEach((node) => found.add(node.name.toLowerCase()));
    const byGeometry = new Map();
    instances.forEach((node) => {
      if (!byGeometry.has(node.geometry.url)) {
        byGeometry.set(node.geometry.url, []);
      }
      byGeometry.get(node.geometry.url).push(node);
    });
    await readGeometries(file, new Set(byGeometry.keys()), (geometry) => {
      byGeometry.get(geometry.id).forEach((node) => addGeometry(buckets, geometry, node, scene.materials, info));
    });
  }
  const missing = [...wanted].filter((name) => !found.has(name));
  if (missing.length) {
    console.log(`  ${missing.length} meshes not in the .dae (often fine, they can be optional): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '...' : ''}`);
  }

  const middleX = (kind) => {
    const p = buckets[kind] && buckets[kind].positions;
    if (!p || p.length === 0) {
      return null;
    }
    let sum = 0;
    for (let i = 0; i < p.length; i += 3) {
      sum += p[i];
    }
    return sum / (p.length / 3);
  };
  const head = middleX('Headlight');
  const tail = middleX('Taillight');
  const flip = head !== null && tail !== null && head < tail;
  if (flip) {
    console.log('  turned around 180 degrees (headlights were at the back)');
    Object.values(buckets).forEach((bucket) => {
      for (let i = 0; i < bucket.positions.length; i += 3) {
        bucket.positions[i] *= -1;
        bucket.positions[i + 2] *= -1;
        bucket.normals[i] *= -1;
        bucket.normals[i + 2] *= -1;
      }
    });
  }

  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  Object.values(buckets).forEach((bucket) => {
    for (let i = 0; i < bucket.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        bounds.min[k] = Math.min(bounds.min[k], bucket.positions[i + k]);
        bounds.max[k] = Math.max(bounds.max[k], bucket.positions[i + k]);
      }
    }
  });
  const length = bounds.max[0] - bounds.min[0];

  if (job.cabinFill && buckets.Glass) {
    const cabinSpec = pickSpec(car);
    const beltY = bounds.min[1] + (bounds.max[1] - bounds.min[1]) * (cabinSpec.belt / cabinSpec.height) + 0.03;
    let roofTop = -Infinity;
    const paint = buckets.Body_Paint ? buckets.Body_Paint.positions : [];
    for (let i = 1; i < paint.length; i += 3) {
      roofTop = Math.max(roofTop, paint[i]);
    }
    if (roofTop === -Infinity) {
      roofTop = bounds.max[1];
    }
    const p = buckets.Glass.positions;
    const points = [];
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1] > beltY && p[i + 1] < roofTop) {
        points.push(new THREE.Vector3(p[i], p[i + 1], p[i + 2]));
      }
    }
    const center = new THREE.Vector3();
    points.forEach((point) => center.add(point));
    center.divideScalar(points.length);
    const hull = new ConvexHull().setFromPoints(points);
    const inward = (point) => point.clone().sub(center).normalize().multiplyScalar(-0.04).add(point);
    let added = 0;
    hull.faces.forEach((face) => {
      const corners = [];
      let edge = face.edge;
      do {
        corners.push(inward(edge.head().point));
        edge = edge.next;
      } while (edge !== face.edge);
      const n = [face.normal.x, face.normal.y, face.normal.z];
      for (let k = 1; k + 1 < corners.length; k++) {
        [corners[0], corners[k], corners[k + 1]].forEach((c) => {
          buckets.Glass.positions.push(c.x, c.y, c.z);
          buckets.Glass.normals.push(...n);
        });
        added++;
      }
    });
    console.log(`  filled the cabin behind the windows (${added} triangles)`);
  }
  const totalTriangles = Object.values(buckets).reduce((sum, bucket) => sum + bucket.positions.length / 9, 0);

  const budget = process.env.NO_SIMPLIFY ? Infinity : job.triangles || 35000;
  const weightOf = (kind) => (kind === 'Body_Paint' ? 3 : kind === 'Glass' ? 2 : 1);
  const weighted = Object.entries(buckets).reduce((sum, [kind, bucket]) => sum + (bucket.positions.length / 9) * weightOf(kind), 0);
  const baseRatio = budget / weighted;
  await MeshoptSimplifier.ready;
  MeshoptSimplifier.useExperimentalFeatures = true;
  const meshes = {};
  Object.entries(buckets).forEach(([kind, bucket]) => {
    meshes[kind] = simplifyBucket(bucket, Math.min(1, baseRatio * weightOf(kind)), kind === 'Body_Paint' || kind === 'Glass');
  });

  const spec = pickSpec(car);
  const details = car.details || {};
  const wheel = { ...spec.wheel, ...(details.wheel || {}) };
  const scale = length / spec.length;
  wheel.r *= scale;
  wheel.w *= scale;
  let wheelSpots;
  {
    const front = bounds.max[0] - spec.frontOverhang * scale;
    const rear = front - spec.wheelbase * scale;
    const groundY = bounds.min[1] - spec.clearance * scale * 0.6;
    wheelSpots = [];
    [front, rear].forEach((x) => {
      let fender = 0;
      const p = buckets.Body_Paint ? buckets.Body_Paint.positions : [];
      for (let i = 0; i < p.length; i += 3) {
        if (Math.abs(p[i] - x) < 0.35 && p[i + 1] < groundY + wheel.r * 2.6) {
          fender = Math.max(fender, Math.abs(p[i + 2]));
        }
      }
      if (fender === 0) {
        fender = (spec.width / 2) * scale;
      }
      const z = fender - wheel.w / 2 - 0.015;
      [-1, 1].forEach((side) => wheelSpots.push({ center: [x, groundY + wheel.r, side * z], side: side, front: x === front }));
    });
    console.log(`  wheels placed from the spec`);
  }
  if (job.wheelRadius) {
    wheel.r = job.wheelRadius;
  }
  const extra = {};
  wheelSpots.forEach((spot) => {
    let thisWheel = wheel;
    if (details.oddWheel && spot.front && spot.side > 0) {
      thisWheel = { ...wheel, style: 'cover', color: 'gunmetal', spokes: 8 };
    }
    const parts = wheelParts(spot.center, spot.side, thisWheel, details.redCalipers);
    Object.entries(parts).forEach(([kind, triangles]) => {
      if (!extra[kind]) {
        extra[kind] = { positions: [], normals: [], indices: [] };
      }
      triangles.forEach(([a, b, c, na, nb, nc]) => {
        const start = extra[kind].positions.length / 3;
        extra[kind].positions.push(...a, ...b, ...c);
        extra[kind].normals.push(...na, ...nb, ...nc);
        extra[kind].indices.push(start, start + 1, start + 2);
      });
    });
  });
  if (wheel.color === 'black') {
    LOOK.Rim = { color: [0.02, 0.02, 0.022], metal: 0.5, rough: 0.4 };
  } else if (wheel.color === 'gunmetal') {
    LOOK.Rim = { color: [0.09, 0.095, 0.1], metal: 0.6, rough: 0.35 };
  } else {
    LOOK.Rim = { color: [0.55, 0.57, 0.6], metal: 0.7, rough: 0.35 };
  }
  Object.entries(extra).forEach(([kind, mesh]) => {
    if (mesh.indices.length === 0) {
      return;
    }
    if (meshes[kind]) {
      const start = meshes[kind].positions.length / 3;
      meshes[kind].positions.push(...mesh.positions);
      meshes[kind].normals.push(...mesh.normals);
      meshes[kind].indices.push(...mesh.indices.map((i) => i + start));
    } else {
      meshes[kind] = mesh;
    }
  });

  const output = `assets/models/${slug(car.ownerTyped)}.glb`;
  writeGLB(output, meshes, `${car.year} ${car.title}`);
  const finalTriangles = Object.values(meshes).reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);
  const counts = Object.entries(meshes).map(([kind, mesh]) => `${kind} ${mesh.indices.length / 3}`).join(', ');
  console.log(`  ${Math.round(totalTriangles)} triangles -> ${finalTriangles} (${counts})`);
  console.log(`  size ${length.toFixed(2)} x ${(bounds.max[1] - bounds.min[1]).toFixed(2)} x ${(bounds.max[2] - bounds.min[2]).toFixed(2)} m -> ${output} (${(fs.statSync(output).size / 1e6).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(0)}s)`);
}

for (const [key, job] of Object.entries(settings)) {
  if (key.startsWith('_') || (onlyName && key !== onlyName)) {
    continue;
  }
  try {
    await convert(key, job);
  } catch (error) {
    console.log(`\n${key}: FAILED - ${error.message}`);
  }
}
