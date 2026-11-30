import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { displayEarthName, earthState, pointAt } from './data.js';

const EARTH_RADIUS_KM = 6371;
const TAU = Math.PI * 2;

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 2, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.12, 'rgba(255,255,255,.8)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,.18)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function disposeGroup(group) {
  group.traverse((object) => {
    object.geometry?.dispose();
    if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
    else object.material?.dispose();
  });
  group.clear();
}

export class SpaceScene {
  constructor(canvas, container, labelLayer, onSelect) {
    this.canvas = canvas;
    this.container = container;
    this.labelLayer = labelLayer;
    this.onSelect = onSelect;
    this.mode = 'solar';
    this.paused = false;
    this.scale = 'log';
    this.selectedId = null;
    this.time = new Date();
    this.labels = [];
    this.pickables = [];
    this.missionObjects = new Map();
    this.cameraTween = null;
    this.glow = glowTexture();

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.05, 5000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 2400;
    this.controls.enablePan = true;

    this.scene.add(new THREE.AmbientLight(0x8bb8d2, 0.7));
    const sunlight = new THREE.DirectionalLight(0xfff0d0, 2.4);
    sunlight.position.set(-8, 5, 9);
    this.scene.add(sunlight);

    this.starfield = this.createStars();
    this.scene.add(this.starfield);
    this.solarReference = new THREE.Group();
    this.earthReference = new THREE.Group();
    this.dynamic = new THREE.Group();
    this.scene.add(this.solarReference, this.earthReference, this.dynamic);
    this.createSolarReference();
    this.createEarthReference();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerStart = null;
    canvas.addEventListener('pointerdown', (event) => { this.pointerStart = { x: event.clientX, y: event.clientY }; });
    canvas.addEventListener('pointerup', (event) => this.pick(event));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.resetCamera();
    this.animate = this.animate.bind(this);
    this.animationFrame = requestAnimationFrame(this.animate);
  }

  createStars() {
    const random = seededRandom(20261128);
    const count = 4200;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      const radius = 180 + random() * 700;
      const theta = random() * TAU;
      const phi = Math.acos(2 * random() - 1);
      positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[index * 3 + 1] = radius * Math.cos(phi);
      positions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
      const brightness = 0.28 + random() ** 2 * 0.9;
      colors[index * 3] = brightness * (0.62 + random() * 0.2);
      colors[index * 3 + 1] = brightness * (0.8 + random() * 0.16);
      colors[index * 3 + 2] = brightness;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.65, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending }));
  }

  createSolarReference() {
    const sun = new THREE.Mesh(new THREE.SphereGeometry(0.86, 40, 24), new THREE.MeshBasicMaterial({ color: 0xffd28a }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffa94d, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.set(7, 7, 1);
    this.solarReference.add(sun, halo);

    this.solarReticle = new THREE.Group();
    for (const [radius, opacity] of [[1.28, 0.24], [1.72, 0.1]]) {
      const points = Array.from({ length: 129 }, (_, index) => {
        const angle = index / 128 * TAU;
        return new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      });
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineDashedMaterial({ color: 0xffc56b, transparent: true, opacity, dashSize: 0.08, gapSize: 0.12, depthWrite: false }));
      ring.computeLineDistances();
      this.solarReticle.add(ring);
    }
    const ticks = [];
    for (let index = 0; index < 48; index += 1) {
      const angle = index / 48 * TAU;
      const inner = index % 4 === 0 ? 1.48 : 1.55;
      ticks.push(new THREE.Vector3(Math.cos(angle) * inner, 0, Math.sin(angle) * inner), new THREE.Vector3(Math.cos(angle) * 1.64, 0, Math.sin(angle) * 1.64));
    }
    this.solarReticle.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), new THREE.LineBasicMaterial({ color: 0xffc56b, transparent: true, opacity: 0.18, depthWrite: false })));
    this.solarReference.add(this.solarReticle);
    this.addLabel(this.solarReference, '太阳', new THREE.Vector3(0, 1.25, 0), 'planet', '#ffc46b');

    const textureLoader = new THREE.TextureLoader();
    textureLoader.load(`${import.meta.env.BASE_URL}assets/earth.jpg`, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      this.earthTexture = texture;
      if (this.earthMesh?.material) {
        this.earthMesh.material.map = texture;
        this.earthMesh.material.needsUpdate = true;
      }
    });

    this.orbitRings = new THREE.Group();
    this.solarReference.add(this.orbitRings);
    this.rebuildOrbitRings();
  }

  rebuildOrbitRings() {
    disposeGroup(this.orbitRings);
    for (const [radiusAu, opacity] of [[0.39, 0.12], [0.72, 0.12], [1, 0.22], [1.52, 0.14], [5.2, 0.1], [9.58, 0.09], [19.2, 0.07], [30.1, 0.06]]) {
      const points = Array.from({ length: 181 }, (_, index) => {
        const angle = index / 180 * TAU;
        return this.solarVector([radiusAu * Math.cos(angle), radiusAu * Math.sin(angle), 0]);
      });
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x5d8498, transparent: true, opacity, depthWrite: false }));
      this.orbitRings.add(line);
    }
  }

  createEarthReference() {
    const material = new THREE.MeshPhongMaterial({ color: 0x2b6f91, shininess: 12, specular: 0x183746 });
    this.earthMesh = new THREE.Mesh(new THREE.SphereGeometry(2.2, 64, 40), material);
    if (this.earthTexture) {
      this.earthMesh.material.map = this.earthTexture;
      this.earthMesh.material.needsUpdate = true;
    }
    const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(2.27, 48, 32), new THREE.MeshBasicMaterial({ color: 0x55c9ef, transparent: true, opacity: 0.08, side: THREE.BackSide, depthWrite: false }));
    const equator = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 129 }, (_, index) => {
      const angle = index / 128 * TAU;
      return new THREE.Vector3(Math.cos(angle) * 2.24, 0, Math.sin(angle) * 2.24);
    })), new THREE.LineBasicMaterial({ color: 0x77e4f4, transparent: true, opacity: 0.16 }));
    this.earthReference.add(this.earthMesh, atmosphere, equator);
    this.addLabel(this.earthReference, '地球', new THREE.Vector3(0, 2.65, 0), 'planet', '#77e4f4');
    this.earthReference.visible = false;
  }

  solarVector(positionAu) {
    const [x, y, z] = positionAu;
    const radius = Math.hypot(x, y, z);
    const factor = this.scale === 'log' ? 10 * Math.log10(1 + radius) / (radius || 1) : 10;
    return new THREE.Vector3(x * factor, z * factor, -y * factor);
  }

  earthVector(positionKm) {
    const factor = 2.2 / EARTH_RADIUS_KM;
    return new THREE.Vector3(positionKm[0] * factor, positionKm[2] * factor, -positionKm[1] * factor);
  }

  addLabel(parent, text, position, className = '', color = '#77e4f4') {
    const element = document.createElement('div');
    element.className = `map-label ${className}`;
    element.textContent = text;
    element.style.setProperty('--label-color', color);
    this.labelLayer.append(element);
    const label = { element, parent, position, className };
    this.labels.push(label);
    return label;
  }

  makeLabelInteractive(label) {
    if (!label.missionId || label.element.dataset.interactive) return;
    label.element.dataset.interactive = 'true';
    label.element.setAttribute('role', 'button');
    label.element.tabIndex = 0;
    label.element.addEventListener('click', (event) => {
      event.stopPropagation();
      this.onSelect?.(label.missionId);
    });
    label.element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.onSelect?.(label.missionId);
    });
  }

  removeLabelsFor(parent) {
    this.labels = this.labels.filter((label) => {
      if (label.parent !== parent) return true;
      label.element.remove();
      return false;
    });
  }

  setMode(mode) {
    this.mode = mode;
    this.paused = mode === 'data';
    this.solarReference.visible = mode === 'solar';
    this.earthReference.visible = mode === 'earth';
    this.dynamic.visible = mode === 'solar' || mode === 'earth';
    this.labelLayer.style.opacity = mode === 'data' ? '0' : '1';
    if (mode === 'solar' && this.missionData) this.renderSolarMissions();
    if (mode === 'earth' && this.earthObjects) this.renderEarthObjects();
    if (mode !== 'data') this.resetCamera();
  }

  setScale(scale) {
    this.scale = scale;
    this.rebuildOrbitRings();
    if (this.missionData) this.renderSolarMissions();
    if (this.mode === 'solar') this.resetCamera();
  }

  setSolarData(missionData) {
    this.missionData = missionData;
    this.renderSolarMissions();
  }

  renderSolarMissions() {
    disposeGroup(this.dynamic);
    this.removeLabelsFor(this.dynamic);
    this.pickables = [];
    this.missionObjects.clear();
    if (!this.missionData) return;

    if (this.missionData.earth_position?.position_au) {
      const position = this.solarVector(this.missionData.earth_position.position_au);
      const earth = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 16), new THREE.MeshPhongMaterial({ color: 0x4aa6d4, emissive: 0x082b3d, shininess: 18 }));
      if (this.earthTexture) earth.material.map = this.earthTexture;
      earth.position.copy(position);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0x62cfff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1.6, 1.6, 1);
      earth.add(halo);
      this.dynamic.add(earth);
      this.addLabel(this.dynamic, '地球', position.clone().add(new THREE.Vector3(0, 0.65, 0)), 'planet', '#77e4f4');
    }

    for (const mission of this.missionData.missions.filter((item) => item.category === 'deep' && item.trajectory.length)) {
      const group = new THREE.Group();
      const color = new THREE.Color(mission.color);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), new THREE.MeshBasicMaterial({ color }));
      core.userData.missionId = mission.id;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1.2, 1.2, 1);
      group.add(core, halo);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.23, 0.245, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
      group.add(ring);
      this.dynamic.add(group);
      this.pickables.push(core);

      const pathPoints = mission.trajectory.filter((_, index) => index % 3 === 0).map((point) => this.solarVector(point.position_au));
      const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pathPoints), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }));
      path.userData.missionId = mission.id;
      this.dynamic.add(path);

      const label = this.addLabel(this.dynamic, mission.status === 'ended' ? `${mission.code} · 已结束` : mission.code, new THREE.Vector3(), '', mission.color);
      label.missionId = mission.id;
      this.makeLabelInteractive(label);
      this.missionObjects.set(mission.id, { mission, group, core, halo, ring, path, label, position: new THREE.Vector3() });
    }
    this.updateTime(this.time);
    this.setSelected(this.selectedId);
  }

  setEarthData(objects, missions) {
    this.earthObjects = objects;
    this.earthMissions = missions;
    if (this.mode === 'earth') this.renderEarthObjects();
  }

  renderEarthObjects() {
    disposeGroup(this.dynamic);
    this.removeLabelsFor(this.dynamic);
    this.pickables = [];
    this.missionObjects.clear();
    if (!this.earthObjects) return;

    for (const object of this.earthObjects) {
      const id = `norad-${object.NORAD_CAT_ID}`;
      const group = new THREE.Group();
      const color = new THREE.Color(object.OBJECT_NAME.includes('ISS') ? '#77e4f4' : object.OBJECT_NAME.includes('CSS') ? '#ffc46b' : '#8aa8b8');
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), new THREE.MeshBasicMaterial({ color }));
      core.userData.missionId = id;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(0.5, 0.5, 1);
      group.add(core, halo);
      this.dynamic.add(group);
      this.pickables.push(core);
      const label = this.addLabel(this.dynamic, displayEarthName(object.OBJECT_NAME), new THREE.Vector3(), '', `#${color.getHexString()}`);
      label.missionId = id;
      this.makeLabelInteractive(label);
      this.missionObjects.set(id, { mission: { id, name: displayEarthName(object.OBJECT_NAME), code: object.OBJECT_NAME, category: 'earth-gp', color: `#${color.getHexString()}`, object }, group, core, halo, label, position: new THREE.Vector3(), path: null });
    }

    for (const mission of (this.earthMissions ?? []).filter((item) => ['earth', 'catalog'].includes(item.category) && item.trajectory?.length && item.id !== 'iss')) {
      const group = new THREE.Group();
      const color = new THREE.Color(mission.color);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color }));
      core.userData.missionId = mission.id;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(0.55, 0.55, 1);
      group.add(core, halo);
      this.dynamic.add(group);
      this.pickables.push(core);
      const label = this.addLabel(this.dynamic, mission.code, new THREE.Vector3(), '', mission.color);
      label.missionId = mission.id;
      this.makeLabelInteractive(label);
      this.missionObjects.set(mission.id, { mission, group, core, halo, label, position: new THREE.Vector3(), path: null });
    }
    this.updateTime(this.time);
    this.setSelected(this.selectedId);
  }

  updateTime(time) {
    this.time = time;
    if (this.mode === 'solar' && this.missionData) {
      for (const [id, item] of this.missionObjects) {
        if (!item.mission.trajectory?.length) continue;
        const point = pointAt(item.mission.trajectory, time);
        if (!point) continue;
        item.position.copy(this.solarVector(point.position_au));
        item.group.position.copy(item.position);
        item.label.position.copy(item.position).add(new THREE.Vector3(0, 0.55, 0));
        item.currentPoint = point;
      }
    }
    if (this.mode === 'earth') this.updateEarthPositions(time);
  }

  updateEarthPositions(time) {
    for (const [id, item] of this.missionObjects) {
      if (item.mission.category === 'earth-gp') {
        const state = earthState(item.mission.object, time);
        if (!state) continue;
        item.position.copy(this.earthVector(state.position_km));
        item.currentPoint = state;
      } else {
        const point = pointAt(item.mission.trajectory, time);
        if (!point) continue;
        item.position.copy(this.earthVector(point.position_km));
        item.currentPoint = point;
      }
      item.group.position.copy(item.position);
      item.label.position.copy(item.position).add(new THREE.Vector3(0, 0.32, 0));
    }
  }

  setSelected(id) {
    this.selectedId = id;
    for (const [missionId, item] of this.missionObjects) {
      const selected = missionId === id;
      item.core.scale.setScalar(selected ? 1.7 : 1);
      item.halo.material.opacity = selected ? 1 : 0.55;
      item.label.element.classList.toggle('active', selected);
      if (item.path) item.path.material.opacity = selected ? 0.65 : 0.12;
      if (item.ring) item.ring.material.opacity = selected ? 0.9 : 0.35;
    }
  }

  focusSelected() {
    const item = this.missionObjects.get(this.selectedId);
    if (!item) return false;
    const target = item.position.clone();
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    const distance = this.mode === 'earth' ? 7 : Math.max(7, target.length() * 0.75);
    this.cameraTween = { start: performance.now(), fromPosition: this.camera.position.clone(), toPosition: target.clone().add(direction.multiplyScalar(distance)), fromTarget: this.controls.target.clone(), toTarget: target };
    return true;
  }

  resetCamera() {
    this.cameraTween = null;
    if (this.mode === 'earth') {
      this.camera.position.set(6.8, 4.8, 9.6);
      this.controls.target.set(0, 0, 0);
      this.controls.minDistance = 3.2;
    } else if (this.scale === 'linear') {
      this.camera.position.set(0, 420, 920);
      this.controls.target.set(0, 0, 0);
      this.controls.minDistance = 2;
    } else {
      this.camera.position.set(0, 31, 53);
      this.controls.target.set(0, 0, 0);
      this.controls.minDistance = 3;
    }
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  pick(event) {
    if (!this.pointerStart || Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) > 5) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    if (hit?.object.userData.missionId) this.onSelect(hit.object.userData.missionId);
  }

  updateLabels() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const cameraDirection = new THREE.Vector3();
    this.camera.getWorldDirection(cameraDirection);
    for (const label of this.labels) {
      const world = label.position.clone();
      if (label.parent !== this.scene) label.parent.localToWorld(world);
      const toPoint = world.clone().sub(this.camera.position);
      const behind = toPoint.dot(cameraDirection) <= 0;
      const projected = world.project(this.camera);
      const parentVisible = (label.parent !== this.solarReference || this.mode === 'solar') && (label.parent !== this.earthReference || this.mode === 'earth');
      const visible = parentVisible && !behind && projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 1.08 && Math.abs(projected.y) < 1.08;
      label.element.style.opacity = visible ? '1' : '0';
      label.element.style.pointerEvents = visible && label.missionId ? 'auto' : 'none';
      label.element.style.left = `${(projected.x * 0.5 + 0.5) * width}px`;
      label.element.style.top = `${(-projected.y * 0.5 + 0.5) * height}px`;
      if (label.missionId && this.mode === 'earth' && label.missionId !== this.selectedId && !label.missionId.includes('25544') && !label.textContent.includes('空间站') && !label.textContent.includes('实验舱')) {
        label.element.style.opacity = '0';
        label.element.style.pointerEvents = 'none';
      }
    }
  }

  resize() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  animate(now) {
    this.animationFrame = requestAnimationFrame(this.animate);
    if (this.paused || document.hidden) return;
    if (this.cameraTween) {
      const progress = Math.min(1, (now - this.cameraTween.start) / 850);
      const eased = 1 - (1 - progress) ** 3;
      this.camera.position.lerpVectors(this.cameraTween.fromPosition, this.cameraTween.toPosition, eased);
      this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, eased);
      if (progress === 1) this.cameraTween = null;
    }
    if (this.earthMesh) this.earthMesh.rotation.y = now * 0.000025;
    if (this.starfield) this.starfield.rotation.y = now * 0.0000015;
    if (this.solarReticle) this.solarReticle.rotation.y = -now * 0.00004;
    for (const item of this.missionObjects.values()) {
      if (item.ring) item.ring.quaternion.copy(this.camera.quaternion);
      if (item.halo) {
        const pulse = 1 + Math.sin(now * 0.002 + item.position.x) * 0.08;
        item.halo.scale.setScalar((item.core.scale.x > 1 ? 1.5 : 1.1) * pulse);
      }
    }
    this.controls.update();
    this.updateLabels();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
