'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const assemblySrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'assembly.js'), 'utf8');
const assemblyCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'assembly.css'), 'utf8');

function createMockElement(id = '') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const el = {
    id,
    tagName: 'DIV',
    dataset: {},
    style: {},
    value: '',
    disabled: false,
    hidden: false,
    textContent: '',
    innerHTML: '',
    clientWidth: 960,
    clientHeight: 720,
    parentNode: null,
    children: [],
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (listeners.has(type)) listeners.get(type).delete(fn);
    },
    dispatch(type, event = {}) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) fn(event);
    },
    appendChild(child) {
      if (child && typeof child === 'object') {
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      if (child) child.parentNode = null;
      return child;
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k); },
    removeAttribute(k) { attrs.delete(k); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return createMockElement('viewport'); },
    focus() {},
    scrollIntoView() {},
  };
  return el;
}

function createMockThree() {
  const metrics = {
    rendererCreated: 0,
    renders: 0,
    clears: 0,
    disposedGeometries: 0,
    disposedMaterials: 0,
    disposedTextures: 0,
    lastPixelRatio: 0,
    lastSize: [0, 0],
    lastControls: null,
    parseCount: 0,
    dampingStepsRemaining: 0,
  };

  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setScalar(s) { this.x = s; this.y = s; this.z = s; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    normalize() {
      const l = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= l; this.y /= l; this.z /= l; return this;
    }
    crossVectors(a, b) {
      this.x = a.y * b.z - a.z * b.y;
      this.y = a.z * b.x - a.x * b.z;
      this.z = a.x * b.y - a.y * b.x;
      return this;
    }
    fromBufferAttribute(attr, idx) {
      this.x = attr.array[idx * 3];
      this.y = attr.array[idx * 3 + 1];
      this.z = attr.array[idx * 3 + 2];
      return this;
    }
    applyMatrix4(m) {
      const e = m.elements;
      const x = this.x, y = this.y, z = this.z;
      this.x = e[0] * x + e[4] * y + e[8] * z + e[12];
      this.y = e[1] * x + e[5] * y + e[9] * z + e[13];
      this.z = e[2] * x + e[6] * y + e[10] * z + e[14];
      return this;
    }
    applyMatrix3(m) {
      const e = m.elements;
      const x = this.x, y = this.y, z = this.z;
      this.x = e[0] * x + e[3] * y + e[6] * z;
      this.y = e[1] * x + e[4] * y + e[7] * z;
      this.z = e[2] * x + e[5] * y + e[8] * z;
      return this;
    }
  }

  class Matrix3 {
    constructor() { this.elements = [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
    getNormalMatrix(m4) {
      const e = m4.elements;
      this.elements = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]];
      return this;
    }
  }

  class Matrix4 {
    constructor(elements) {
      this.elements = elements || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    }
    determinant() {
      const e = this.elements;
      return e[0] * (e[5] * e[10] - e[6] * e[9])
        - e[4] * (e[1] * e[10] - e[2] * e[9])
        + e[8] * (e[1] * e[6] - e[2] * e[5]);
    }
  }

  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.count = Math.floor(array.length / itemSize);
    }
    getX(i) { return this.array[i * this.itemSize]; }
    getY(i) { return this.array[i * this.itemSize + 1]; }
    getZ(i) { return this.array[i * this.itemSize + 2]; }
  }

  class BufferGeometry {
    constructor() {
      this.attributes = {};
      this.index = null;
      this.disposed = false;
    }
    setAttribute(name, attr) { this.attributes[name] = attr; return this; }
    getAttribute(name) { return this.attributes[name]; }
    setIndex(idx) { this.index = idx; }
    computeVertexNormals() {
      const pos = this.attributes.position;
      if (!pos) return;
      const norms = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) norms[i * 3 + 2] = 1;
      this.attributes.normal = new BufferAttribute(norms, 3);
    }
    computeBoundingSphere() {}
    applyMatrix4(m) {
      const pos = this.attributes.position;
      if (!pos) return this;
      const v = new Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        pos.array[i * 3] = v.x;
        pos.array[i * 3 + 1] = v.y;
        pos.array[i * 3 + 2] = v.z;
      }
      return this;
    }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        metrics.disposedGeometries += 1;
      }
    }
  }

  class EdgesGeometry extends BufferGeometry {
    constructor(geo) {
      super();
      const pos = geo.getAttribute('position');
      if (pos && pos.count >= 2) {
        this.setAttribute('position', new BufferAttribute(new Float32Array([
          pos.array[0], pos.array[1], pos.array[2],
          pos.array[3], pos.array[4], pos.array[5],
        ]), 3));
      }
    }
  }

  class Material {
    constructor(opts = {}) { Object.assign(this, opts); this.disposed = false; }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        metrics.disposedMaterials += 1;
      }
    }
  }

  class Object3D {
    constructor() {
      this.children = [];
      this.position = new Vector3();
      this.quaternion = { x: 0, y: 0, z: 0, w: 1 };
      this.scale = new Vector3(1, 1, 1);
      this.up = new Vector3(0, 1, 0);
      this.visible = true;
      this.matrixAutoUpdate = true;
      this.matrixWorld = new Matrix4();
    }
    add(child) { this.children.push(child); }
    remove(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
    }
    updateMatrix() {}
    updateMatrixWorld() {}
    traverse(fn) {
      fn(this);
      for (const c of this.children) c.traverse(fn);
    }
  }

  class Mesh extends Object3D {
    constructor(geo, mat) {
      super();
      this.isMesh = true;
      this.geometry = geo;
      this.material = mat;
    }
  }

  class LineSegments extends Object3D {
    constructor(geo, mat) {
      super();
      this.isLineSegments = true;
      this.geometry = geo;
      this.material = mat;
    }
  }

  class PerspectiveCamera extends Object3D {
    constructor(fov, aspect, near, far) {
      super();
      this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
    }
    lookAt() {}
    updateProjectionMatrix() {}
  }

  class Box3 {
    setFromObject() { return this; }
    getSize(v) { return v.set(2, 2, 2); }
    getCenter(v) { return v.set(0, 0, 0); }
  }

  class WebGLRenderer {
    constructor() {
      metrics.rendererCreated += 1;
      this.domElement = createMockElement('webgl-canvas');
    }
    setPixelRatio(dpr) { metrics.lastPixelRatio = dpr; }
    setSize(w, h) { metrics.lastSize = [w, h]; }
    setClearColor() {}
    clear() { metrics.clears += 1; }
    render() { metrics.renders += 1; }
    dispose() {}
    forceContextLoss() {}
  }

  class OrbitControls {
    constructor(camera) {
      this.camera = camera;
      this.target = new Vector3();
      this.enableDamping = false;
      this._listeners = new Map();
      metrics.lastControls = this;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      if (this._listeners.has(type)) this._listeners.get(type).delete(fn);
    }
    emit(type) {
      const set = this._listeners.get(type);
      if (set) for (const fn of Array.from(set)) fn();
    }
    update() {
      if (metrics.dampingStepsRemaining > 0) {
        metrics.dampingStepsRemaining -= 1;
        this.camera.position.x += 0.05;
        this.emit('change');
      }
    }
    dispose() {}
  }

  class GLTFLoader {
    parse(_buffer, _path, onLoad) {
      metrics.parseCount += 1;
      const root = new Object3D();
      for (let i = 0; i < 3; i++) {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(new Float32Array([
          i, 0, 0, i + 1, 0, 0, i, 1, 0,
        ]), 3));
        root.add(new Mesh(g, new Material()));
      }
      onLoad({ scene: root, parser: { json: { materials: [] } } });
    }
  }

  const THREE = {
    Vector3,
    Matrix3,
    Matrix4,
    BufferAttribute,
    BufferGeometry,
    EdgesGeometry,
    MeshStandardMaterial: Material,
    LineBasicMaterial: Material,
    Group: Object3D,
    Scene: Object3D,
    Color: class { constructor(v) { this.v = v; } },
    HemisphereLight: Object3D,
    DirectionalLight: Object3D,
    AxesHelper: Object3D,
    Mesh,
    LineSegments,
    PerspectiveCamera,
    Box3,
    WebGLRenderer,
    DoubleSide: 2,
    SRGBColorSpace: 'srgb',
    ACESFilmicToneMapping: 4,
    MathUtils: { degToRad: (d) => d * Math.PI / 180 },
  };

  return { bundle: { THREE, OrbitControls, GLTFLoader }, metrics };
}

async function createAssemblyHarness(devicePixelRatio = 2) {
  const { bundle, metrics } = createMockThree();
  const ids = [
    'view-preview3d', 'p3dCatSelect', 'p3dSeriesSelect', 'p3dSearchInput', 'p3dModelSelect',
    'p3dSyncMeta', 'p3dRefreshBtn', 'p3dResetBtn', 'p3dNoticeBar', 'p3dResultsBar', 'p3dCardsGrid',
    'p3dPagination', 'p3dPageInfo', 'p3dPrevPageBtn', 'p3dNextPageBtn', 'p3dPageSelect',
    'p3dModal', 'p3dModalTitle', 'p3dModalBadge', 'p3dModalSubtitle', 'p3dCloseModalBtn',
    'p3dPresetBar', 'p3dToggleEdgesBtn', 'p3dToggleAxesBtn', 'p3dResetViewBtn',
    'p3dModalBanner', 'p3dCanvasHost', 'p3dViewportOverlay', 'p3dActiveHudTag',
    'p3dSideBackImgWrap', 'p3dSideSpecList', 'p3dImageLightbox', 'p3dLightboxImg',
    'p3dLightboxLabel', 'p3dLightboxCloseBtn', 'wireToggle', 'wireData',
  ];
  const elements = new Map(ids.map((id) => [id, createMockElement(id)]));
  const rafQueue = new Map();
  let nextRafId = 1;
  const timers = new Map();
  let nextTimerId = 1;

  // Fake valid GLB header + SHA-256 digest
  const fakeGlb = new Uint8Array(64);
  fakeGlb[0] = 0x67; fakeGlb[1] = 0x6c; fakeGlb[2] = 0x54; fakeGlb[3] = 0x46;
  const hashBuf = await webcrypto.subtle.digest('SHA-256', fakeGlb);
  const fakeSha = Array.from(new Uint8Array(hashBuf), (x) => x.toString(16).padStart(2, '0')).join('');

  let glbFetchCount = 0;
  const manifest = {
    paths: {
      cameraCatalog: 'data/camera_catalog.min.json',
      threeBundle: 'vendor/three_bundle.js',
      thumbDir: 'img/thumb',
      fullDir: 'img/full',
      modelsDir: 'models',
    },
  };
  const catalog = {
    stats: {},
    models: {
      'm-test': { f: 'models/m-test.glb.gz', b: 64, rb: 64, gs: 'sha-gz-1', s: fakeSha.slice(0, 16) },
    },
    cameras: [
      { m: 'MV-TEST-01', p: 1, d: '62x62mm', di: 'SDR', dp: 'Camera Link', io: '12-pin', g: 'm-test', ms: 'rep', cf: 1, rg: 'G1', rm: 'MV-TEST-01' },
    ],
  };

  const ctx = {
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    Promise,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Float32Array,
    TextEncoder,
    AbortController,
    encodeURIComponent,
    crypto: webcrypto,
    devicePixelRatio,
    __HK_THREE_BUNDLE__: bundle,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    async fetch(url) {
      if (url.includes('manifest.json')) {
        return { ok: true, status: 200, json: async () => manifest };
      }
      if (url.includes('camera_catalog.min.json')) {
        return { ok: true, status: 200, json: async () => catalog };
      }
      if (url.includes('three_bundle.js')) {
        return { ok: true, status: 200, text: async () => '' };
      }
      if (url.includes('m-test.glb.gz')) {
        glbFetchCount += 1;
        return {
          ok: true,
          status: 200,
          headers: { get: () => '0' },
          arrayBuffer: async () => fakeGlb.buffer.slice(0),
        };
      }
      return { ok: false, status: 404 };
    },
    document: {
      readyState: 'complete',
      body: createMockElement('body'),
      activeElement: null,
      getElementById: (id) => elements.get(id) || null,
      createElement: (tag) => Object.assign(createMockElement(), { tagName: tag.toUpperCase() }),
      createDocumentFragment: () => createMockElement('frag'),
      addEventListener() {},
    },
    addEventListener() {},
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;

  // Patch ensureThreeLoaded hash check for unit test by pre-setting window.__HK_THREE_BUNDLE__
  // and intercepting crypto.subtle.digest for three_bundle.js text check is avoided by loading bundle directly:
  const patchedSrc = assemblySrc.replace(
    'let threeBundle = null;',
    'let threeBundle = window.__HK_THREE_BUNDLE__ || null;'
  );

  vm.runInNewContext(patchedSrc, ctx);
  // Let initial loadPublicCameraAssets() microtasks settle
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  function flushRaf(maxSteps = 20) {
    let executed = 0;
    while (rafQueue.size > 0 && executed < maxSteps) {
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, fn] of batch) {
        executed += 1;
        fn(executed * 16);
      }
    }
    return executed;
  }

  function flushTimers() {
    const batch = Array.from(timers.entries());
    timers.clear();
    for (const [, item] of batch) item.fn();
  }

  return {
    ctx,
    elements,
    metrics,
    rafQueue,
    timers,
    flushRaf,
    flushTimers,
    getGlbFetchCount: () => glbFetchCount,
  };
}

test('assembly.css removes expensive backdrop-filter blur on 3D modal backdrop', () => {
  const match = assemblyCss.match(/\.p3d-modal-backdrop\s*\{[^}]*\}/);
  assert.ok(match, '.p3d-modal-backdrop rule should exist');
  assert.doesNotMatch(match[0], /backdrop-filter/i);
  assert.match(assemblyCss, /\.p3d-viewport\s*\{[^}]*contain:\s*layout style paint/i);
});

test('computePixelRatio caps resting DPR at 1.5 and interactive DPR at 1.0', async () => {
  const { ctx } = await createAssemblyHarness(2);
  const perf = ctx.__HK_P3D_PERF__;
  assert.equal(perf.computePixelRatio(2.5, false), 1.5);
  assert.equal(perf.computePixelRatio(2.0, false), 1.5);
  assert.equal(perf.computePixelRatio(1.25, false), 1.25);
  assert.equal(perf.computePixelRatio(1.0, false), 1.0);
  assert.equal(perf.computePixelRatio(2.5, true), 1.0);
  assert.equal(perf.computePixelRatio(1.5, true), 1.0);
  assert.equal(perf.computePixelRatio(0, false), 1.0);
});

test('createLruCache enforces maxEntries, maxBytes, and LRU ordering', async () => {
  const { ctx } = await createAssemblyHarness(2);
  const cache = ctx.__HK_P3D_PERF__.createLruCache(2, 100);
  assert.equal(cache.set('a', { byteLength: 40 }), true);
  assert.equal(cache.set('b', { byteLength: 40 }), true);
  assert.deepEqual({ ...cache.stats() }, { entries: 2, totalBytes: 80 });
  // Touch 'a' so 'b' becomes oldest
  assert.ok(cache.get('a'));
  // Adding 'c' should evict 'b'
  assert.equal(cache.set('c', { byteLength: 40 }), true);
  assert.equal(cache.has('a'), true);
  assert.equal(cache.has('b'), false);
  assert.equal(cache.has('c'), true);
  // Adding 'd' of 70 bytes exceeds 100 bytes with 'a'(40)+'c'(40), should evict oldest until <=100
  assert.equal(cache.set('d', { byteLength: 70 }), true);
  assert.equal(cache.has('a'), false);
  assert.equal(cache.has('c'), false);
  assert.equal(cache.has('d'), true);
  // Single entry larger than maxBytes is rejected
  assert.equal(cache.set('huge', { byteLength: 101 }), false);
});

test('mergeStaticMeshList merges multiple meshes and flips winding for mirrored matrices', async () => {
  const { ctx } = await createAssemblyHarness(2);
  const { bundle } = createMockThree();
  const THREE = bundle.THREE;
  const perf = ctx.__HK_P3D_PERF__;

  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  const m1 = new THREE.Mesh(g1, new THREE.MeshStandardMaterial());

  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  const m2 = new THREE.Mesh(g2, new THREE.MeshStandardMaterial());
  // Negative X scale -> negative determinant
  m2.matrixWorld = new THREE.Matrix4([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  const merged = perf.mergeStaticMeshList([m1, m2], THREE);
  assert.ok(merged);
  assert.equal(merged.positions.length, 18);
  assert.deepEqual(Array.from(merged.indices), [0, 1, 2, 3, 5, 4]);
});

test('on-demand rendering stops when idle, scales DPR during drag, reuses renderer, and caches model', async () => {
  const h = await createAssemblyHarness(2);
  const perf = h.ctx.__HK_P3D_PERF__;

  h.ctx.openCamera3DPreview('MV-TEST-01');
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(h.metrics.rendererCreated, 1);
  assert.equal(h.metrics.parseCount, 1);
  assert.equal(h.getGlbFetchCount(), 1);
  assert.equal(h.metrics.lastPixelRatio, 1.5);
  assert.equal(perf.getViewerState().edgeLinesCount, 1);

  // Initial render should settle in 1 frame and leave 0 pending RAFs
  const initialFrames = h.flushRaf(10);
  assert.equal(initialFrames, 1);
  assert.equal(h.rafQueue.size, 0);
  assert.equal(perf.getViewerState().rafActive, false);

  // Simulate drag with damping steps: switches to interactive DPR (1.0), no exponential RAF recursion
  h.metrics.dampingStepsRemaining = 3;
  h.metrics.lastControls.emit('start');
  assert.equal(h.metrics.lastPixelRatio, 1.0);
  assert.equal(h.rafQueue.size, 1);
  h.metrics.lastControls.emit('end');
  const dragFrames = h.flushRaf(20);
  assert.equal(dragFrames, 4); // 3 damping steps + 1 settled frame
  assert.equal(h.rafQueue.size, 0);

  // Flush HD restore timer -> restores resting DPR (1.5) and schedules 1 crisp frame
  h.flushTimers();
  assert.equal(h.metrics.lastPixelRatio, 1.5);
  assert.equal(h.flushRaf(10), 1);
  assert.equal(h.rafQueue.size, 0);

  // Close modal -> disposes GPU geometries & materials, clears framebuffer, keeps single renderer
  const disposedBeforeClose = h.metrics.disposedGeometries;
  h.elements.get('p3dCloseModalBtn').dispatch('click');
  assert.equal(perf.getViewerState().isOpen, false);
  assert.equal(perf.getViewerState().hasModel, false);
  assert.equal(perf.getViewerState().hasRenderer, true);
  assert.ok(h.metrics.disposedGeometries > disposedBeforeClose);
  assert.ok(h.metrics.clears >= 1);

  // Reopen same model -> hits LRU cache (no second fetch or GLB parse) and reuses single renderer
  h.ctx.openCamera3DPreview('MV-TEST-01');
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(h.metrics.rendererCreated, 1);
  assert.equal(h.getGlbFetchCount(), 1);
  assert.equal(h.metrics.parseCount, 1);
  assert.equal(h.flushRaf(10), 1);
  assert.equal(h.rafQueue.size, 0);
});
