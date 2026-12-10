import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DRACO_PATH = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/';

const PAINT_NAMES = /paint|body|carpaint|car_paint|exterior|shell/i;

let loader = null;
const cache = new Map();

function getLoader() {
  if (!loader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath(DRACO_PATH);
    loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

function loadFile(url) {
  if (!cache.has(url)) {
    cache.set(url, getLoader().loadAsync(url).then((gltf) => gltf.scene));
  }
  return cache.get(url);
}

function addReflections(renderer, scene) {
  if (scene.environment) {
    return;
  }
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  generator.dispose();
}

function fitModel(original, car, length, settings = {}) {
  const model = original.clone(true);
  const holder = new THREE.Group();
  holder.add(model);

  model.updateMatrixWorld(true);
  let size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  const lengthwise = size.z > size.x ? Math.PI / 2 : 0;
  model.rotation.y = lengthwise + THREE.MathUtils.degToRad(settings.turn || 0);
  model.updateMatrixWorld(true);

  size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  const scale = length / Math.max(size.x, 0.001);
  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;

  const paintNames = Array.isArray(settings.paint) ? settings.paint : null;
  model.traverse((child) => {
    if (!child.isMesh) {
      return;
    }
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    const painted = materials.map((material) => {
      const isPaint = paintNames ? paintNames.includes(material.name) : PAINT_NAMES.test(material.name);
      if (settings.paint === false || !isPaint) {
        return material;
      }
      const copy = material.clone();
      copy.color = new THREE.Color(car.paint);
      copy.userData.ownedByCar = true;
      return copy;
    });
    child.material = Array.isArray(child.material) ? painted : painted[0];

    painted.forEach((material) => {
      if (material.metalness !== undefined && material.metalness > 0.5) {
        material.metalness = 0.5;
      }
    });
  });

  const finalSize = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
  holder.userData.fromFile = true;
  holder.userData.radius = Math.hypot(finalSize.x / 2, finalSize.z / 2);
  holder.userData.height = finalSize.y;
  return holder;
}

async function loadCarModel(car, length) {
  const original = await loadFile(car.model3d.url);
  return fitModel(original, car, length, car.model3d);
}

let shadowParts = null;

function addShadow(group, length, width) {
  if (!shadowParts) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    shadowParts = {
      geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false })
    };
  }
  const shadow = new THREE.Mesh(shadowParts.geometry, shadowParts.material);
  shadow.scale.set(length * 1.2, 1, width * 1.5);
  shadow.position.y = 0.012;
  shadow.renderOrder = -1;
  shadow.userData.shared = true;
  group.add(shadow);
}

function disposeCar(group) {
  group.traverse((mesh) => {
    if (!mesh.isMesh || mesh.userData.shared) {
      return;
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => {
      if (material.userData.ownedByCar) {
        material.dispose();
      }
    });
  });
}

async function placeCar(car, spinner, isCurrent = () => true) {
  if (!car.model3d) {
    return null;
  }
  try {
    const model = await loadCarModel(car, car.model3d.length);
    if (!isCurrent()) {
      disposeCar(model);
      return null;
    }
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    addShadow(model, size.x, size.z);
    spinner.add(model);
    return model;
  } catch (error) {
    console.warn(`Couldn't load ${car.model3d.url}`, error);
    return null;
  }
}

let turntableParts = null;

function buildTurntable(radius) {
  if (!turntableParts) {
    turntableParts = {
      base: new THREE.CylinderGeometry(1, 1.03, 1, 48),
      ring: new THREE.RingGeometry(0.93, 0.97, 64).rotateX(-Math.PI / 2),
      stripe: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      baseMaterial: new THREE.MeshPhongMaterial({ color: 0x2e3238, shininess: 50, specular: 0x444444 }),
      topMaterial: new THREE.MeshLambertMaterial({ color: 0x44484f }),
      glowMaterial: new THREE.MeshBasicMaterial({ color: 0xe3a95c })
    };
  }
  const height = 0.16;

  const turntable = new THREE.Group();
  const base = new THREE.Mesh(turntableParts.base, turntableParts.baseMaterial);
  base.scale.set(radius, height, radius);
  base.position.y = height / 2;
  turntable.add(base);

  const spinner = new THREE.Group();
  spinner.position.y = height;
  turntable.add(spinner);

  const ring = new THREE.Mesh(turntableParts.ring, turntableParts.glowMaterial);
  ring.scale.set(radius, 1, radius);
  ring.position.y = 0.004;
  spinner.add(ring);

  [0, Math.PI / 2].forEach((angle) => {
    const stripe = new THREE.Mesh(turntableParts.stripe, turntableParts.topMaterial);
    stripe.scale.set(radius * 1.8, 1, 0.08);
    stripe.rotation.y = angle;
    stripe.position.y = 0.003;
    spinner.add(stripe);
  });

  turntable.userData.spinner = spinner;
  return turntable;
}

const ZOOM_MIN = 0.65;
const ZOOM_MAX = 1.6;

function createViewer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.domElement.className = 'viewer-canvas';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);

  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x2a2826, 2.2));
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.8);
  sun.position.set(4, 8, 5);
  scene.add(sun);

  const turntable = buildTurntable(3.2);
  scene.add(turntable);
  const spinner = turntable.userData.spinner;

  let car = null;
  let showing = 0;
  let zoom = 1;
  let spinSpeed = 0.45;
  let dragging = false;
  let lastX = 0;
  let visible = true;
  let running = false;
  let lastTime = performance.now();

  function frame() {
    const radius = car ? car.userData.radius : 2.5;
    const distance = (radius * 2.6 + 1.2) * zoom;
    camera.position.set(distance * 0.82, distance * 0.42, distance * 0.82);
    camera.lookAt(0, car ? car.userData.height * 0.45 : 0.5, 0);
  }

  function resize() {
    const box = renderer.domElement.parentElement;
    if (!box) {
      return;
    }
    const width = box.clientWidth;
    const height = box.clientHeight;
    if (width === 0 || height === 0) {
      return;
    }
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function render() {
    if (!visible || !renderer.domElement.isConnected) {
      running = false;
      return;
    }
    const now = performance.now();
    const delta = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    if (!dragging) {
      spinner.rotation.y += spinSpeed * delta;
    }
    renderer.render(scene, camera);
    requestAnimationFrame(render);
  }

  function start() {
    if (!running) {
      running = true;
      lastTime = performance.now();
      requestAnimationFrame(render);
    }
  }

  const observer = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) {
      start();
    }
  });

  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (event) => {
    dragging = true;
    lastX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (dragging) {
      spinner.rotation.y += (event.clientX - lastX) * 0.01;
      lastX = event.clientX;
    }
  });
  canvas.addEventListener('pointerup', () => {
    dragging = false;
  });
  canvas.addEventListener('pointercancel', () => {
    dragging = false;
  });

  const resizeObserver = new ResizeObserver(resize);

  return {
    mount(slot) {
      slot.prepend(canvas);
      observer.disconnect();
      observer.observe(slot);
      resizeObserver.disconnect();
      resizeObserver.observe(slot);
      resize();
      frame();
      start();
    },

    showCar(data) {
      if (car) {
        spinner.remove(car);
        disposeCar(car);
        car = null;
      }
      showing += 1;
      const ticket = showing;

      if (data.model3d) {
        addReflections(renderer, scene);
      }
      placeCar(data, spinner, () => ticket === showing).then((model) => {
        if (model) {
          car = model;
          frame();
        }
      });
    },

    zoomBy(amount) {
      zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * amount));
      frame();
    }
  };
}

export default createViewer;
