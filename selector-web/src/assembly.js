(function () {
  'use strict';

  const NO_MODEL_PROMPT = '暂无 3D 模型，请联系售前确认';
  const PAGE_SIZE = 24;
  const MODEL_NORMALIZE_SIZE = 2.0;
  const EDGE_THRESHOLD_ANGLE = 25;
  const VIEWPORT_BG = 0x1e1e1e;
  const CAMERA_FOV = 34;
  const MAX_RESTING_DPR = 1.5;
  const INTERACTIVE_DPR_CAP = 1.0;
  const HD_RESTORE_DELAY_MS = 140;
  const MODEL_CACHE_MAX_ENTRIES = 6;
  const MODEL_CACHE_MAX_BYTES = 48 * 1024 * 1024;
  const DAMPING_EPSILON_SQ = 1e-6;

  const VIEW_PRESETS = {
    pz: { label: '+Z 视图', dir: [0, 0, 1], up: [0, 1, 0], fill: 0.62 },
    nz: { label: '-Z 视图', dir: [0, 0, -1], up: [0, 1, 0], fill: 0.62 },
    px: { label: '+X 视图', dir: [1, 0, 0], up: [0, 1, 0], fill: 0.62 },
    nx: { label: '-X 视图', dir: [-1, 0, 0], up: [0, 1, 0], fill: 0.62 },
    py: { label: '+Y 视图', dir: [0, 1, 0.001], up: [0, 0, -1], fill: 0.62 },
    ny: { label: '-Y 视图', dir: [0, -1, 0.001], up: [0, 0, 1], fill: 0.62 },
    iso: { label: '等轴测', dir: [0.68, 0.42, 0.72], up: [0, 1, 0], fill: 0.64 },
  };
  const DEFAULT_VIEW_KEY = 'pz';

  const CATEGORY_DEFS = [
    { key: '', label: '全部相机' },
    { key: 'area', label: '面阵相机' },
    { key: 'line', label: '线阵相机' },
    { key: 'board', label: '板级相机' },
    { key: 'ir', label: '红外相机' },
    { key: 'micro', label: '显微测量系统' },
    { key: '25d', label: '2.5D测量系统', redirectBundle: true },
  ];

  // 相机资源固定在公开库 xiguajuncc/hikrobot-material-data 的已校验提交。
  const assetBases = [
    "https://raw.githubusercontent.com/xiguajuncc/hikrobot-material-data/d5ca6948bba388678638eb2a7e0bc409189aaaac/camera-3d/v2/",
    "https://raw.githubusercontent.com/xiguajuncc/hikrobot-material-data/main/camera-3d/v2/"
  ];
  function joinRemoteUrl(baseUrl, relPath) {
    if (!assetBases.includes(baseUrl)) return '';
    const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRel || cleanRel.indexOf('..') >= 0) return '';
    return baseUrl + cleanRel;
  }

  // ===== 内存运行态（零本地持久化） =====

  const assetState = {
    candidateBases: assetBases,
    activeBaseUrl: assetBases[0] || '',
    loading: false,
    paths: {
      cameraCatalog: 'data/camera_catalog.min.json',
      threeBundle: 'vendor/three_bundle.js',
      thumbDir: 'img/thumb',
      fullDir: 'img/full',
      modelsDir: 'models',
    },
  };
  let threeBundle = null;
  let threeLoadPromise = null;

  const state = {
    loaded: false,
    loading: false,
    error: null,
    stats: null,
    modelsIndex: {},
    rawCameras: [],
    cameras: [],
    cameraByModel: new Map(),
    failedModelKeys: new Map(),
    selectedCategory: '',
    selectedSeries: '',
    selectedModel: '',
    search: '',
    page: 1,
    filtered: [],
    availableSeries: [],
  };

  function createLruCache(maxEntries, maxBytes) {
    const entries = new Map();
    let totalBytes = 0;
    const evictIfNeeded = () => {
      while (entries.size > maxEntries || (totalBytes > maxBytes && entries.size > 1)) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) break;
        const oldVal = entries.get(oldestKey);
        entries.delete(oldestKey);
        totalBytes -= (oldVal && oldVal.byteLength) || 0;
      }
    };
    return {
      get(key) {
        if (!entries.has(key)) return undefined;
        const val = entries.get(key);
        entries.delete(key);
        entries.set(key, val);
        return val;
      },
      set(key, val) {
        const size = (val && val.byteLength) || 0;
        if (size > maxBytes) return false;
        if (entries.has(key)) {
          const prev = entries.get(key);
          totalBytes -= (prev && prev.byteLength) || 0;
          entries.delete(key);
        }
        entries.set(key, val);
        totalBytes += size;
        evictIfNeeded();
        return true;
      },
      has(key) { return entries.has(key); },
      delete(key) {
        if (!entries.has(key)) return false;
        const prev = entries.get(key);
        totalBytes -= (prev && prev.byteLength) || 0;
        return entries.delete(key);
      },
      clear() { entries.clear(); totalBytes = 0; },
      stats() { return { entries: entries.size, totalBytes }; },
    };
  }

  function computePixelRatio(deviceDpr, interactive) {
    const base = Math.max(Number(deviceDpr) || 1, 1);
    const resting = Math.min(base, MAX_RESTING_DPR);
    return interactive ? Math.min(resting, INTERACTIVE_DPR_CAP) : resting;
  }

  const modelCache = createLruCache(MODEL_CACHE_MAX_ENTRIES, MODEL_CACHE_MAX_BYTES);

  const viewer = {
    isOpen: false,
    sessionId: 0,
    requestId: 0,
    activeModelName: '',
    activeRecord: null,
    activeModelUrl: '',
    activeView: DEFAULT_VIEW_KEY,
    showEdges: true,
    showAxes: false,
    lastTriggerEl: null,
    abortController: null,
    timeoutId: null,
    renderer: null,
    scene: null,
    camera: null,
    controls: null,
    loader: null,
    currentModelGroup: null,
    currentEdgeLines: [],
    currentBoundsSize: null,
    axesHelper: null,
    rafId: 0,
    inRenderFrame: false,
    needsRender: false,
    isInteracting: false,
    currentPixelRatio: 0,
    hdRestoreTimer: null,
    resizeObserver: null,
    contextLostHandler: null,
    contextRestoredHandler: null,
    controlsStartHandler: null,
    controlsChangeHandler: null,
    controlsEndHandler: null,
    wheelHandler: null,
    pagehideBound: false,
  };

  let dom = {};
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function normStr(val) {
    return typeof val === 'string' ? val.trim() : '';
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs || 25000);
    const parentSignal = options && options.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) controller.abort();
      else parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    try {
      return await fetch(url, Object.assign({
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      }, options || {}, { signal: controller.signal }));
    } finally {
      window.clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  async function fetchAssetWithFallback(relPath, querySuffix, parseFn, signal, fetchOptions) {
    const tried = [];
    const bases = assetState.activeBaseUrl
      ? [assetState.activeBaseUrl].concat(assetState.candidateBases.filter((b) => b !== assetState.activeBaseUrl))
      : assetState.candidateBases.slice();
    if (!bases.length) throw new Error('未配置公开相机资源地址。');
    let lastErr = null;
    for (let i = 0; i < bases.length; i++) {
      const b = bases[i];
      const path = joinRemoteUrl(b, relPath);
      if (!path) throw new Error('相机资源路径无效');
      const url = path + (querySuffix || '');
      tried.push(b);
      try {
        const res = await fetchWithTimeout(url, Object.assign({ signal }, fetchOptions || {}));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const val = await parseFn(res);
        assetState.activeBaseUrl = b;
        return val;
      } catch (err) {
        if (err && err.name === 'AbortError' && signal && signal.aborted) throw err;
        lastErr = err;
      }
    }
    throw new Error((lastErr instanceof Error ? lastErr.message : '加载失败') + '（已尝试 ' + tried.length + ' 个源）');
  }

  // ===== 公开相机 3D 资源加载（免登录、免令牌、无本地服务） =====
  async function loadPublicCameraAssets() {
    if (assetState.loading) return;
    assetState.loading = true;
    state.loading = true;
    state.error = null;
    renderAll();

    try {
      const manifest = await fetchAssetWithFallback('manifest.json', '', (r) => r.json());
      if (!manifest || typeof manifest !== 'object' || !manifest.paths) {
        throw new Error('公开资源 manifest.json 格式异常。');
      }
      const p = manifest.paths || {};
      assetState.paths = {
        cameraCatalog: normStr(p.cameraCatalog) || 'data/camera_catalog.min.json',
        threeBundle: normStr(p.threeBundle) || 'vendor/three_bundle.js',
        thumbDir: normStr(p.thumbDir) || 'img/thumb',
        fullDir: normStr(p.fullDir) || 'img/full',
        modelsDir: normStr(p.modelsDir) || 'models',
      };

      const catalog = await fetchAssetWithFallback(assetState.paths.cameraCatalog, '', (r) => r.json());
      applyCatalogPayload(catalog);
      if (viewer.isOpen) openViewerModal(viewer.activeModelName, viewer.lastTriggerEl);
    } catch (err) {
      const msg = err && err.name === 'AbortError'
        ? '连接公开相机资源超时，请检查网络后重试。'
        : (err instanceof Error ? err.message : '加载公开相机资源失败。');
      state.error = msg;
      if (viewer.isOpen && !state.loaded) showViewportOverlay({ title: '相机目录不可用', desc: msg, retry: loadPublicCameraAssets });
    } finally {
      assetState.loading = false;
      state.loading = false;
      renderAll();
    }
  }

  // ===== 按需加载 Three.js 经典包（仅点击有 3D 模型的相机时触发） =====
  async function ensureThreeLoaded() {
    if (threeBundle) return threeBundle;
    if (threeLoadPromise) return threeLoadPromise;

    threeLoadPromise = (async () => {
      const code = await fetchAssetWithFallback(assetState.paths.threeBundle, '', (r) => r.text(), undefined, { cache: 'default' });
      if (!code || code.length < 1000) throw new Error('3D 引擎响应内容异常。');
      const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));
      if (Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('') !== '3fdd4a21dbaa51c48a47c66b0bcccffcfe1f34775d0213c853593ab4ec4cb439') throw new Error('3D 引擎完整性校验失败');
      const fn = new Function('window', 'globalThis', code);
      fn(window, window);
      if (!window.__HK_THREE_BUNDLE__ || !window.__HK_THREE_BUNDLE__.THREE) {
        throw new Error('3D 引擎初始化失败。');
      }
      threeBundle = window.__HK_THREE_BUNDLE__;
      return threeBundle;
    })();

    try {
      return await threeLoadPromise;
    } catch (err) {
      threeLoadPromise = null;
      throw err;
    }
  }

  // ===== 640 款分类与映射解析 =====
  function getCategoryLookup() {
    const map = new Map();
    if (Array.isArray(window.camDB)) {
      for (let i = 0; i < window.camDB.length; i++) {
        const row = window.camDB[i];
        const m = normStr(row['型号']);
        const c = normStr(row['分类']);
        if (m && c && !map.has(m)) map.set(m, c);
      }
    }
    return map;
  }

  function classifyCamera(modelName, dataProtocol, selectorCatLookup) {
    const model = normStr(modelName);
    const selectorCat = selectorCatLookup.get(model) || '';
    if (selectorCat) {
      if (typeof window.camGroupOfCategory === 'function') {
        const g = window.camGroupOfCategory(selectorCat);
        if (g) return { groupKey: g, seriesCat: selectorCat, fromSelector: true };
      }
      if (selectorCat.indexOf('CL系列') === 0 || selectorCat.indexOf('CIS') === 0) return { groupKey: 'line', seriesCat: selectorCat, fromSelector: true };
      if (selectorCat.indexOf('CB系列') === 0) return { groupKey: 'board', seriesCat: selectorCat, fromSelector: true };
      if (selectorCat.indexOf('CI系列') === 0) return { groupKey: 'ir', seriesCat: selectorCat, fromSelector: true };
      if (selectorCat.indexOf('HDMI') === 0 || selectorCat.indexOf('显微') >= 0) return { groupKey: 'micro', seriesCat: selectorCat, fromSelector: true };
      if (selectorCat === '2.5D套包' || selectorCat.indexOf('2.5D') === 0) return { groupKey: '25d', seriesCat: selectorCat, fromSelector: true };
      return { groupKey: 'area', seriesCat: selectorCat, fromSelector: true };
    }
    const upper = model.toUpperCase();
    const proto = normStr(dataProtocol).toUpperCase();
    if (upper.indexOf('MV-CL') === 0 || upper.indexOf('MV-CIS') === 0) {
      return { groupKey: 'line', seriesCat: upper.indexOf('MV-CIS') === 0 ? 'CIS系列' : 'CL系列线阵', fromSelector: false };
    }
    if (upper.indexOf('MV-CB') === 0) return { groupKey: 'board', seriesCat: 'CB系列板级', fromSelector: false };
    if (upper.indexOf('MV-CI') === 0) return { groupKey: 'ir', seriesCat: 'CI系列红外', fromSelector: false };
    if (upper.indexOf('MV-CM') === 0 || proto.indexOf('HDMI') >= 0) return { groupKey: 'micro', seriesCat: 'HDMI显微相机', fromSelector: false };
    if (upper.indexOf('MV-CT') === 0) return { groupKey: 'area', seriesCat: 'CT系列面阵', fromSelector: false };
    if (upper.indexOf('MV-CS') === 0) return { groupKey: 'area', seriesCat: 'CS系列面阵', fromSelector: false };
    if (upper.indexOf('MV-CU') === 0) return { groupKey: 'area', seriesCat: 'CU系列面阵', fromSelector: false };
    if (upper.indexOf('MV-CH') === 0) return { groupKey: 'area', seriesCat: 'CH系列面阵', fromSelector: false };
    if (upper.indexOf('MV-CE') === 0) return { groupKey: 'area', seriesCat: 'CE系列面阵', fromSelector: false };
    return { groupKey: 'area', seriesCat: '其他面阵相机', fromSelector: false };
  }

  function getGroupLabel(key) {
    const def = CATEGORY_DEFS.find((d) => d.key === key);
    return def ? def.label : '全部相机';
  }

  function loadPhoto(img,url) {
    const base = assetState.candidateBases.find(b=>url.startsWith(b));
    if (!base) return;
    const sources = [base,...assetState.candidateBases.filter(b=>b!==base)];
    let next = 0;
    img.referrerPolicy='no-referrer';
    img.crossOrigin='anonymous';
    img.onerror = e=>{
      if (next+1<sources.length) {
        e.stopImmediatePropagation();
        img.src = sources[++next]+url.slice(base.length);
      }
    };
    img.src = url;
  }
  function resolveImageUrls(imgHash) {
    const h = normStr(imgHash);
    if (!h || !/^[a-f0-9]{8,64}$/i.test(h)) return { thumb: '', full: '' };
    const base = assetState.activeBaseUrl || assetState.candidateBases[0] || '';
    return {
      thumb: joinRemoteUrl(base, assetState.paths.thumbDir + '/' + h + '.webp'),
      full: joinRemoteUrl(base, assetState.paths.fullDir + '/' + h + '.webp'),
    };
  }

  function enrichCameraRecord(raw, modelsIndex, selectorCatLookup) {
    const model = normStr(raw.m);
    const physicalData = normStr(raw.di);
    const protocolData = normStr(raw.dp);
    const ioText = normStr(raw.io);
    const cls = classifyCamera(model, protocolData, selectorCatLookup);
    const confirmed = raw.cf === 1 || raw.cf === true;
    const assignedGroupId = normStr(raw.rg);
    const assignedRepModel = normStr(raw.rm);
    const modelKey = normStr(raw.g);
    const ms = normStr(raw.ms) || 'ua';
    const imgHash = normStr(raw.ih);
    const imgs = resolveImageUrls(imgHash);

    let previewable = false;
    let previewMode = ms;
    let previewReason = '';
    let previewMessage = NO_MODEL_PROMPT;
    let activeModelUrl = '';
    let activeModelRel = '';
    let activeModelLabel = '';
    let activeModelSize = 0;
    let activeModelRawSize = 0;
    let activeModelGzSha = '';

    if (modelKey && Object.prototype.hasOwnProperty.call(modelsIndex, modelKey)) {
      const mInfo = modelsIndex[modelKey];
      const rel = normStr(mInfo.f) || (assetState.paths.modelsDir + '/' + modelKey + '.glb.gz');
      const gzSha = normStr(mInfo.gs);
      const base = assetState.activeBaseUrl || assetState.candidateBases[0] || '';
      const baseUrl = joinRemoteUrl(base, rel);
      const fullUrl = baseUrl ? (gzSha ? baseUrl + '?v=' + encodeURIComponent(gzSha) : baseUrl) : '';
      activeModelRel = rel;
      activeModelUrl = fullUrl;
      activeModelSize = Number(mInfo.b || 0);
      activeModelRawSize = Number(mInfo.rb || 0);
      activeModelGzSha = gzSha;

      if (state.failedModelKeys.has(modelKey)) {
        previewMode = 'file_invalid';
        previewReason = state.failedModelKeys.get(modelKey) || '远程模型加载失败';
        previewMessage = NO_MODEL_PROMPT + '（' + previewReason + '）';
      } else if (fullUrl) {
        previewable = true;
        if (ms === 'rep') {
          previewMode = 'rep_direct';
          activeModelLabel = '已确认代表 · ' + model;
          previewMessage = '已人工确认本机为目录代表（' + assignedGroupId + '），使用自有 3D 模型（无损压缩）';
        } else if (ms === 'reuse') {
          previewMode = 'confirmed_reuse';
          activeModelLabel = '已确认复用 · ' + assignedRepModel;
          previewMessage = '已人工确认归入代表 ' + assignedRepModel + '（' + assignedGroupId + '），复用代表 3D 模型（无损压缩）';
        } else {
          previewMode = 'rep_direct';
          activeModelLabel = '目录代表 · ' + model;
          previewMessage = '本机为目录代表 ' + assignedGroupId + '，使用自有 3D 模型（无损压缩）';
        }
      }
    } else if (ms === 'cm') {
      previewReason = '已人工确认归入代表 ' + (assignedRepModel || '未知') + '（' + (assignedGroupId || '—') + '），但该代表暂无 3D 模型';
      previewMessage = NO_MODEL_PROMPT + '（' + previewReason + '）';
    } else if (ms === 'rm') {
      previewReason = '目录代表 ' + (assignedGroupId || model) + ' 自身暂无 3D 模型';
      previewMessage = NO_MODEL_PROMPT + '（' + previewReason + '）';
    } else {
      previewReason = '未人工分组，且自身无对应 3D 模型（不自动套用其他型号）';
      previewMessage = NO_MODEL_PROMPT + '（' + previewReason + '）';
    }

    const searchBlob = [model, String(raw.p || ''), cls.seriesCat, getGroupLabel(cls.groupKey), physicalData, protocolData, ioText, assignedGroupId, assignedRepModel].join(' ').toLowerCase();

    return {
      model,
      productId: raw.p,
      dimensions: normStr(raw.d),
      dataInterface: physicalData,
      dataProtocol: protocolData,
      ioInterface: ioText,
      hasImage: Boolean(imgHash && imgs.thumb),
      imgHash,
      thumbUrl: imgs.thumb,
      fullImageUrl: imgs.full,
      groupKey: cls.groupKey,
      seriesCat: cls.seriesCat,
      confirmed,
      assignedGroupId,
      assignedRepModel,
      modelKey,
      hasModel: previewable,
      previewMode,
      previewReason,
      previewMessage,
      activeModelUrl,
      activeModelRel,
      activeModelLabel,
      activeModelSize,
      activeModelRawSize,
      activeModelGzSha,
      searchBlob,
    };
  }

  function buildUnmatchedRecord(modelName) {
    const clean = normStr(modelName);
    const cls = classifyCamera(clean, '', getCategoryLookup());
    const reason = '当前目录中未匹配到该完整型号（不自动套用其他型号模型）';
    return {
      model: clean, productId: null, dimensions: '', dataInterface: '', dataProtocol: '', ioInterface: '',
      hasImage: false, imgHash: '', thumbUrl: '', fullImageUrl: '',
      groupKey: cls.groupKey, seriesCat: cls.seriesCat, confirmed: false, assignedGroupId: '', assignedRepModel: '', modelKey: '',
      hasModel: false, previewMode: 'unmatched', previewReason: reason, previewMessage: NO_MODEL_PROMPT + '（' + reason + '）',
      activeModelUrl: '', activeModelRel: '', activeModelLabel: '', activeModelSize: 0, activeModelRawSize: 0, activeModelGzSha: '',
      searchBlob: clean.toLowerCase(),
    };
  }

  function applyCatalogPayload(catalog) {
    if (!catalog || !Array.isArray(catalog.cameras) || typeof catalog.models !== 'object') {
      throw new Error('camera_catalog.min.json 数据结构异常。');
    }
    state.failedModelKeys = new Map();
    state.stats = catalog.stats || {};
    state.modelsIndex = catalog.models || {};
    state.rawCameras = catalog.cameras;
    rebuildCameraList();
  }

  function rebuildCameraList() {
    const selectorCatLookup = getCategoryLookup();
    state.cameras = state.rawCameras.map((raw) => enrichCameraRecord(raw, state.modelsIndex, selectorCatLookup));
    state.cameraByModel = new Map(state.cameras.map((c) => [c.model, c]));
    state.loaded = true;
    syncSeriesOptions();
    syncModelOptions();
    applyFilters({ resetPage: false });
  }

  // ===== 型号筛选（01. 相机选型 + 24 卡懒加载 WebP） =====
  function getSeriesListForGroup(groupKey) {
    const presentSet = new Set();
    for (let i = 0; i < state.cameras.length; i++) {
      if (!groupKey || state.cameras[i].groupKey === groupKey) presentSet.add(state.cameras[i].seriesCat);
    }
    const ordered = [];
    if (typeof window.camCategoriesForGroup === 'function' && Array.isArray(window.camDB) && window.camDB.length > 0) {
      const selectorOrder = window.camCategoriesForGroup(groupKey || '');
      for (let i = 0; i < selectorOrder.length; i++) {
        if (presentSet.has(selectorOrder[i]) && ordered.indexOf(selectorOrder[i]) === -1) ordered.push(selectorOrder[i]);
      }
    }
    const rest = Array.from(presentSet).filter((s) => ordered.indexOf(s) === -1).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    return ordered.concat(rest);
  }

  function populateCategoryOptions() {
    if (!dom.catSelect) return;
    dom.catSelect.innerHTML = '';
    CATEGORY_DEFS.forEach((def) => {
      const opt = el('option', '', def.label);
      opt.value = def.key;
      dom.catSelect.appendChild(opt);
    });
    dom.catSelect.value = state.selectedCategory;
  }

  function syncSeriesOptions() {
    if (!dom.seriesSelect) return;
    const prev = state.selectedSeries;
    const list = getSeriesListForGroup(state.selectedCategory);
    state.availableSeries = list;
    dom.seriesSelect.innerHTML = '';
    const defOpt = el('option', '', '-- 产品系列 --'); defOpt.value = '';
    dom.seriesSelect.appendChild(defOpt);
    list.forEach((s) => { const opt = el('option', '', s); opt.value = s; dom.seriesSelect.appendChild(opt); });
    state.selectedSeries = list.indexOf(prev) >= 0 ? prev : '';
    dom.seriesSelect.value = state.selectedSeries;
  }

  function matchesCriteria(c, includeSelectedModel) {
    if (state.selectedCategory && c.groupKey !== state.selectedCategory) return false;
    if (state.selectedSeries && c.seriesCat !== state.selectedSeries) return false;
    const tokens = state.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length && !tokens.every((t) => c.searchBlob.indexOf(t) >= 0)) return false;
    if (includeSelectedModel && state.selectedModel && c.model !== state.selectedModel) return false;
    return true;
  }

  function syncModelOptions() {
    if (!dom.modelSelect) return;
    const hasFilter = Boolean(state.selectedSeries || state.search.trim());
    const prev = state.selectedModel;
    dom.modelSelect.innerHTML = '';
    const defOpt = el('option', '', '-- 请选择 --'); defOpt.value = '';
    dom.modelSelect.appendChild(defOpt);
    if (!hasFilter) {
      dom.modelSelect.disabled = true;
      state.selectedModel = '';
      dom.modelSelect.value = '';
      return;
    }
    const candidates = state.cameras.filter((c) => matchesCriteria(c, false));
    candidates.forEach((c) => { const opt = el('option', '', c.model); opt.value = c.model; dom.modelSelect.appendChild(opt); });
    dom.modelSelect.disabled = candidates.length === 0;
    state.selectedModel = candidates.some((c) => c.model === prev) ? prev : '';
    dom.modelSelect.value = state.selectedModel;
  }

  function hasActiveQuery() {
    return Boolean(state.selectedCategory || state.selectedSeries || state.selectedModel || state.search.trim());
  }

  function applyFilters({ resetPage = true } = {}) {
    state.filtered = state.cameras.filter((c) => matchesCriteria(c, true));
    if (resetPage) state.page = 1;
    else {
      const maxPage = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));
      if (state.page > maxPage) state.page = maxPage;
    }
  }

  function renderAll() {
    if (!dom.root) return;
    dom.refreshBtn.textContent = '刷新资源';

    if (state.loaded) dom.syncMeta.textContent = '公开资源 · ' + 'v2.0.0';
    else if (state.loading) dom.syncMeta.textContent = '正在加载...';
    else dom.syncMeta.textContent = '加载失败';

    if (state.error) {
      dom.noticeBar.classList.remove('p3d-hidden');
      dom.noticeBar.textContent = '公开相机资源读取失败：' + state.error;
    } else {
      dom.noticeBar.classList.add('p3d-hidden');
      dom.noticeBar.textContent = '';
    }

    if (dom.catSelect.value !== state.selectedCategory) dom.catSelect.value = state.selectedCategory;
    if (dom.seriesSelect.value !== state.selectedSeries) dom.seriesSelect.value = state.selectedSeries;
    dom.resetBtn.classList.toggle('p3d-hidden', !hasActiveQuery());

    if (state.loading && !state.loaded) {
      dom.resultsBar.textContent = '正在读取公开相机目录...';
      dom.cardsGrid.innerHTML = '';
      dom.cardsGrid.appendChild(buildStateBox({ loading: true, title: '正在读取 640 款相机目录', desc: assetState.activeBaseUrl }));
      dom.pagination.classList.add('p3d-hidden');
      return;
    }
    if (state.error && !state.loaded) {
      dom.resultsBar.textContent = '相机目录不可用';
      dom.cardsGrid.innerHTML = '';
      dom.cardsGrid.appendChild(buildStateBox({ title: '无法加载公开相机资源', desc: state.error, actionLabel: '重试读取', onAction: loadPublicCameraAssets }));
      dom.pagination.classList.add('p3d-hidden');
      return;
    }
    renderResults();
  }

  function buildStateBox({ loading = false, title, desc, actionLabel, onAction }) {
    const box = el('div', 'p3d-state-box');
    box.style.gridColumn = '1 / -1';
    if (loading) box.appendChild(el('div', 'p3d-spinner'));
    box.appendChild(el('h3', 'p3d-state-title', title));
    if (desc) box.appendChild(el('p', 'p3d-state-desc', desc));
    if (actionLabel && onAction) {
      const btn = el('button', 'p3d-btn p3d-btn-primary p3d-btn-sm', actionLabel);
      btn.type = 'button';
      btn.addEventListener('click', onAction);
      box.appendChild(btn);
    }
    return box;
  }

  function renderResults() {
    const totalFiltered = state.filtered.length;
    const maxPage = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
    if (state.page > maxPage) state.page = maxPage;
    const start = (state.page - 1) * PAGE_SIZE;
    const slice = state.filtered.slice(start, start + PAGE_SIZE);

    dom.resultsBar.textContent = totalFiltered === 0
      ? '未找到匹配型号'
      : '共 ' + totalFiltered + ' 款 · 第 ' + state.page + ' / ' + maxPage + ' 页（当前显示 ' + (start + 1) + '–' + (start + slice.length) + '）';

    dom.cardsGrid.innerHTML = '';
    if (slice.length === 0) {
      const q = state.search.trim();
      dom.cardsGrid.appendChild(buildStateBox({
        title: q ? ('未匹配到型号 · ' + NO_MODEL_PROMPT) : '没有符合条件的相机型号',
        desc: q ? '当前目录中未找到“' + q + '”对应记录，不会自动套用其他型号。' + NO_MODEL_PROMPT + '。' : '请切换相机大类、产品系列或清空快速筛选。',
        actionLabel: '重置筛选',
        onAction: resetFilters,
      }));
      dom.pagination.classList.add('p3d-hidden');
      return;
    }

    const frag = document.createDocumentFragment();
    slice.forEach((cam) => frag.appendChild(buildCameraCard(cam)));
    dom.cardsGrid.appendChild(frag);

    if (maxPage > 1) {
      dom.pagination.classList.remove('p3d-hidden');
      dom.pageInfo.textContent = '第 ' + state.page + ' / ' + maxPage + ' 页';
      dom.prevPageBtn.disabled = state.page <= 1;
      dom.nextPageBtn.disabled = state.page >= maxPage;
      dom.pageSelect.innerHTML = '';
      for (let i = 1; i <= maxPage; i++) {
        const opt = el('option', '', i + ' / ' + maxPage); opt.value = String(i);
        dom.pageSelect.appendChild(opt);
      }
      dom.pageSelect.value = String(state.page);
    } else {
      dom.pagination.classList.add('p3d-hidden');
    }
  }

  function buildCameraCard(cam) {
    const card = el('button', 'p3d-cam-card');
    card.type = 'button';
    card.dataset.model = cam.model;
    card.setAttribute('aria-label', cam.model + (cam.hasModel ? '，点击预览 3D' : '，' + NO_MODEL_PROMPT));

    if (cam.hasImage && cam.thumbUrl) {
      const thumbBox = el('div', 'p3d-thumb-box');
      const loadImg = (bust) => {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.alt = cam.model + ' 背部图';
        img.decoding = 'async';
        loadPhoto(img, cam.thumbUrl + (bust ? '?r=' + Date.now() : ''));
        img.addEventListener('error', () => {
          thumbBox.classList.add('is-missing');
          thumbBox.innerHTML = '';
          const txt = el('span', '', '背图加载失败（点此重试）');
          txt.style.cursor = 'pointer';
          txt.addEventListener('click', (ev) => {
            ev.stopPropagation();
            thumbBox.classList.remove('is-missing');
            thumbBox.innerHTML = '';
            loadImg(true);
          });
          thumbBox.appendChild(txt);
        });
        thumbBox.appendChild(img);
      };
      loadImg(false);
      card.appendChild(thumbBox);
    } else {
      card.appendChild(el('div', 'p3d-thumb-box is-missing', '官网缺背图'));
    }

    const label = el('div', 'p3d-card-label');
    label.appendChild(el('div', 'p3d-model-name', cam.model));
    if (!cam.hasModel || !cam.hasImage) {
      const flags = el('div', 'p3d-card-flags');
      if (!cam.hasModel) flags.appendChild(el('span', 'p3d-badge p3d-badge-danger', '暂无 3D 模型'));
      if (!cam.hasImage) flags.appendChild(el('span', 'p3d-badge p3d-badge-warn', '缺背图'));
      label.appendChild(flags);
    }
    card.appendChild(label);
    card.addEventListener('click', () => openViewerModal(cam.model, card));
    return card;
  }

  function resetFilters() {
    state.selectedCategory = ''; state.selectedSeries = ''; state.selectedModel = ''; state.search = ''; state.page = 1;
    dom.catSelect.value = ''; dom.searchInput.value = '';
    syncSeriesOptions(); syncModelOptions(); applyFilters({ resetPage: true }); renderAll();
  }

  function openImageLightbox(cam) {
    if (!cam || !cam.hasImage || !cam.fullImageUrl) return;
    dom.lightboxImg.crossOrigin = 'anonymous'; dom.lightboxImg.referrerPolicy = 'no-referrer';
    loadPhoto(dom.lightboxImg,cam.fullImageUrl); dom.lightboxImg.alt = cam.model + ' 高清背部图';
    dom.lightboxLabel.textContent = cam.model + ' · 高清背部图（WebP）';
    dom.lightbox.classList.remove('p3d-hidden');
  }
  function closeImageLightbox() { dom.lightbox.classList.add('p3d-hidden'); dom.lightboxImg.removeAttribute('src'); }

  // ===== Three.js 渲染与无损 gzip 解压 =====
  function showViewportOverlay({ loading = false, title, desc, code, progress = null, retry = null }) {
    dom.overlay.innerHTML = ''; dom.overlay.classList.remove('p3d-hidden');
    if (dom.viewport) dom.viewport.classList.add('is-overlay-active');
    if (loading) dom.overlay.appendChild(el('div', 'p3d-spinner'));
    dom.overlay.appendChild(el('h3', '', title));
    if (desc) dom.overlay.appendChild(el('p', '', desc));
    if (typeof progress === 'number') {
      const track = el('div', 'p3d-progress-track');
      const fill = el('div', 'p3d-progress-fill');
      fill.style.width = Math.round(Math.max(0, Math.min(1, progress)) * 100) + '%';
      track.appendChild(fill); dom.overlay.appendChild(track);
    }
    if (code) dom.overlay.appendChild(el('div', 'p3d-overlay-code', code));
    if (retry) {
      const btn = el('button', 'p3d-btn p3d-btn-primary p3d-btn-sm', '重试加载');
      btn.type = 'button'; btn.addEventListener('click', retry); dom.overlay.appendChild(btn);
    }
  }
  function hideViewportOverlay() {
    dom.overlay.classList.add('p3d-hidden'); dom.overlay.innerHTML = '';
    if (dom.viewport) dom.viewport.classList.remove('is-overlay-active');
  }
  function cancelActiveLoad() {
    viewer.requestId += 1;
    if (viewer.timeoutId !== null) { window.clearTimeout(viewer.timeoutId); viewer.timeoutId = null; }
    if (viewer.abortController) { viewer.abortController.abort(); viewer.abortController = null; }
  }
  function disposeObjectTree(root) {
    if (!root) return;
    const gs = new Set(), ms = new Set(), ts = new Set();
    root.traverse((o) => {
      if (o.geometry && o.geometry.dispose) gs.add(o.geometry);
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
          if (!m) return; ms.add(m);
          Object.keys(m).forEach((k) => { const v = m[k]; if (v && v.isTexture && v.dispose) ts.add(v); });
        });
      }
    });
    ts.forEach((t) => t.dispose()); ms.forEach((m) => m.dispose()); gs.forEach((g) => g.dispose());
  }
  function clearCurrentModel() {
    if (viewer.scene && viewer.currentModelGroup) viewer.scene.remove(viewer.currentModelGroup);
    disposeObjectTree(viewer.currentModelGroup);
    viewer.currentModelGroup = null; viewer.currentEdgeLines = []; viewer.currentBoundsSize = null; viewer.activeModelUrl = '';
  }

  function stopRenderLoop() {
    if (viewer.rafId) { window.cancelAnimationFrame(viewer.rafId); viewer.rafId = 0; }
    if (viewer.hdRestoreTimer !== null) { window.clearTimeout(viewer.hdRestoreTimer); viewer.hdRestoreTimer = null; }
    viewer.needsRender = false;
    viewer.isInteracting = false;
  }

  function applyRendererPixelRatio(nextDpr) {
    if (!viewer.renderer || !dom.canvasHost) return;
    const dpr = Math.max(Number(nextDpr) || 1, 0.5);
    const w = Math.max(dom.canvasHost.clientWidth || 1, 1);
    const h = Math.max(dom.canvasHost.clientHeight || 1, 1);
    if (Math.abs(viewer.currentPixelRatio - dpr) > 0.01) {
      viewer.renderer.setPixelRatio(dpr);
      viewer.currentPixelRatio = dpr;
    }
    viewer.renderer.setSize(w, h, false);
  }

  function enterInteractiveQuality() {
    if (viewer.hdRestoreTimer !== null) {
      window.clearTimeout(viewer.hdRestoreTimer);
      viewer.hdRestoreTimer = null;
    }
    applyRendererPixelRatio(computePixelRatio(window.devicePixelRatio, true));
  }

  function scheduleHighResRestore() {
    if (viewer.hdRestoreTimer !== null) window.clearTimeout(viewer.hdRestoreTimer);
    viewer.hdRestoreTimer = window.setTimeout(() => {
      viewer.hdRestoreTimer = null;
      if (!viewer.isOpen || !viewer.renderer || viewer.isInteracting) return;
      applyRendererPixelRatio(computePixelRatio(window.devicePixelRatio, false));
      requestRender();
    }, HD_RESTORE_DELAY_MS);
  }

  function renderFrame() {
    viewer.rafId = 0;
    if (!viewer.isOpen || !viewer.renderer || !viewer.scene || !viewer.camera) return;
    const cam = viewer.camera;
    const ctrl = viewer.controls;
    const px = cam.position.x, py = cam.position.y, pz = cam.position.z;
    const qx = cam.quaternion.x, qy = cam.quaternion.y, qz = cam.quaternion.z, qw = cam.quaternion.w;
    const tx = ctrl ? ctrl.target.x : 0, ty = ctrl ? ctrl.target.y : 0, tz = ctrl ? ctrl.target.z : 0;

    viewer.inRenderFrame = true;
    try {
      if (ctrl) ctrl.update();
      viewer.renderer.render(viewer.scene, cam);
    } finally {
      viewer.inRenderFrame = false;
    }
    viewer.needsRender = false;

    const dPos = (cam.position.x - px) ** 2 + (cam.position.y - py) ** 2 + (cam.position.z - pz) ** 2;
    const dQuat = (cam.quaternion.x - qx) ** 2 + (cam.quaternion.y - qy) ** 2 + (cam.quaternion.z - qz) ** 2 + (cam.quaternion.w - qw) ** 2;
    const dTgt = ctrl ? ((ctrl.target.x - tx) ** 2 + (ctrl.target.y - ty) ** 2 + (ctrl.target.z - tz) ** 2) : 0;
    const moved = dPos > DAMPING_EPSILON_SQ || dQuat > DAMPING_EPSILON_SQ || dTgt > DAMPING_EPSILON_SQ;

    if ((viewer.isInteracting || moved) && !viewer.rafId) {
      viewer.rafId = window.requestAnimationFrame(renderFrame);
    } else if (!viewer.rafId && viewer.currentPixelRatio < computePixelRatio(window.devicePixelRatio, false) - 0.01) {
      scheduleHighResRestore();
    }
  }

  function requestRender() {
    viewer.needsRender = true;
    if (viewer.inRenderFrame || !viewer.isOpen || !viewer.renderer || viewer.rafId) return;
    viewer.rafId = window.requestAnimationFrame(renderFrame);
  }

  function initRenderer() {
    if (!threeBundle) return false;
    const { THREE, OrbitControls, GLTFLoader } = threeBundle;
    const host = dom.canvasHost;
    const width = Math.max(host.clientWidth || 800, 1);
    const height = Math.max(host.clientHeight || 500, 1);

    if (viewer.renderer) {
      if (viewer.renderer.domElement.parentNode !== host) {
        host.innerHTML = '';
        host.appendChild(viewer.renderer.domElement);
      }
      if (viewer.resizeObserver) {
        viewer.resizeObserver.disconnect();
        viewer.resizeObserver.observe(host);
      }
      viewer.camera.aspect = width / height;
      viewer.camera.updateProjectionMatrix();
      applyRendererPixelRatio(computePixelRatio(window.devicePixelRatio, false));
      return true;
    }

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, stencil: false, powerPreference: 'high-performance' });
    } catch (err) {
      showViewportOverlay({ title: '无法初始化 3D 渲染器', desc: '当前浏览器未启用 WebGL。', code: String(err) });
      return false;
    }
    const restingDpr = computePixelRatio(window.devicePixelRatio, false);
    renderer.setPixelRatio(restingDpr);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(VIEWPORT_BG, 1);
    host.innerHTML = ''; host.appendChild(renderer.domElement);

    const scene = new THREE.Scene(); scene.background = new THREE.Color(VIEWPORT_BG);
    scene.add(new THREE.HemisphereLight(0xdce6f2, 0x353c48, 1.15));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.75); keyLight.position.set(3.2, 4.2, 5.2); scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xd6e2f0, 1.15); fillLight.position.set(-3.8, -2.2, -4.2); scene.add(fillLight);

    const axesHelper = new THREE.AxesHelper(1.35); axesHelper.visible = viewer.showAxes; axesHelper.matrixAutoUpdate = false; axesHelper.updateMatrix(); scene.add(axesHelper);
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height, 0.02, 100); camera.position.set(0, 0, 4.5);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.14; controls.screenSpacePanning = true;
    controls.minDistance = 0.35; controls.maxDistance = 18; controls.update();

    const onStart = () => { viewer.isInteracting = true; enterInteractiveQuality(); requestRender(); };
    const onChange = () => { requestRender(); };
    const onEnd = () => { viewer.isInteracting = false; requestRender(); scheduleHighResRestore(); };
    const onWheel = () => { enterInteractiveQuality(); requestRender(); scheduleHighResRestore(); };
    controls.addEventListener('start', onStart);
    controls.addEventListener('change', onChange);
    controls.addEventListener('end', onEnd);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true });

    const onLost = (e) => {
      e.preventDefault();
      stopRenderLoop();
      if (viewer.isOpen) showViewportOverlay({ title: 'WebGL 上下文中断', desc: '可点击重试重新加载。', retry: () => { if (viewer.activeRecord) { disposeRenderer(); loadModelForRecord(viewer.activeRecord); } } });
    };
    const onRestored = () => {
      if (viewer.isOpen && viewer.currentModelGroup) {
        hideViewportOverlay();
        requestRender();
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored, false);

    const ro = new ResizeObserver(() => {
      if (!viewer.isOpen || !viewer.renderer || !viewer.camera) return;
      const w = Math.max(host.clientWidth || 1, 1), h = Math.max(host.clientHeight || 1, 1);
      viewer.camera.aspect = w / h;
      viewer.camera.updateProjectionMatrix();
      applyRendererPixelRatio(computePixelRatio(window.devicePixelRatio, viewer.isInteracting));
      requestRender();
    });
    ro.observe(host);

    viewer.renderer = renderer; viewer.scene = scene; viewer.camera = camera; viewer.controls = controls;
    viewer.axesHelper = axesHelper; viewer.loader = new GLTFLoader(); viewer.resizeObserver = ro;
    viewer.currentPixelRatio = restingDpr;
    viewer.contextLostHandler = onLost; viewer.contextRestoredHandler = onRestored;
    viewer.controlsStartHandler = onStart; viewer.controlsChangeHandler = onChange; viewer.controlsEndHandler = onEnd;
    viewer.wheelHandler = onWheel;
    if (!viewer.pagehideBound) {
      viewer.pagehideBound = true;
      window.addEventListener('pagehide', disposeRenderer);
    }
    return true;
  }

  function disposeRenderer() {
    stopRenderLoop();
    if (viewer.resizeObserver) { viewer.resizeObserver.disconnect(); viewer.resizeObserver = null; }
    clearCurrentModel();
    if (viewer.axesHelper) { if (viewer.scene) viewer.scene.remove(viewer.axesHelper); disposeObjectTree(viewer.axesHelper); viewer.axesHelper = null; }
    if (viewer.controls) {
      if (viewer.controlsStartHandler) viewer.controls.removeEventListener('start', viewer.controlsStartHandler);
      if (viewer.controlsChangeHandler) viewer.controls.removeEventListener('change', viewer.controlsChangeHandler);
      if (viewer.controlsEndHandler) viewer.controls.removeEventListener('end', viewer.controlsEndHandler);
      viewer.controls.dispose();
      viewer.controls = null;
    }
    if (viewer.renderer) {
      const c = viewer.renderer.domElement;
      if (c) {
        if (viewer.contextLostHandler) c.removeEventListener('webglcontextlost', viewer.contextLostHandler);
        if (viewer.contextRestoredHandler) c.removeEventListener('webglcontextrestored', viewer.contextRestoredHandler);
        if (viewer.wheelHandler) c.removeEventListener('wheel', viewer.wheelHandler);
      }
      try { viewer.renderer.dispose(); viewer.renderer.forceContextLoss(); } catch {}
      if (c && c.parentNode) c.parentNode.removeChild(c);
      viewer.renderer = null;
    }
    viewer.scene = null; viewer.camera = null; viewer.loader = null; viewer.currentPixelRatio = 0;
    viewer.controlsStartHandler = null; viewer.controlsChangeHandler = null; viewer.controlsEndHandler = null; viewer.wheelHandler = null;
  }

  function freezeStaticTransforms(root) {
    if (!root) return;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
  }

  function mergeStaticMeshList(meshes, THREE) {
    let totalVerts = 0;
    let totalIndices = 0;
    let allHaveUv = meshes.length > 0;
    let allHaveColor = meshes.length > 0;
    const prepared = [];

    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      const geo = m.geometry;
      const posAttr = geo && geo.getAttribute('position');
      if (!posAttr || posAttr.count <= 0) continue;
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();
      const normAttr = geo.getAttribute('normal');
      const uvAttr = geo.getAttribute('uv');
      const colorAttr = geo.getAttribute('color');
      if (!uvAttr) allHaveUv = false;
      if (!colorAttr) allHaveColor = false;
      const idxAttr = geo.index;
      const idxCount = idxAttr ? idxAttr.count : posAttr.count;
      prepared.push({ mesh: m, posAttr, normAttr, uvAttr, colorAttr, idxAttr, vertCount: posAttr.count, idxCount });
      totalVerts += posAttr.count;
      totalIndices += idxCount;
    }
    if (prepared.length === 0 || totalVerts === 0) return null;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = allHaveUv ? new Float32Array(totalVerts * 2) : null;
    const colors = allHaveColor ? new Float32Array(totalVerts * 3) : null;
    const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3();
    let vOff = 0;
    let iOff = 0;

    for (let i = 0; i < prepared.length; i++) {
      const item = prepared[i];
      const mat4 = item.mesh.matrixWorld;
      const flipWinding = mat4.determinant() < 0;
      normalMatrix.getNormalMatrix(mat4);

      for (let j = 0; j < item.vertCount; j++) {
        v.fromBufferAttribute(item.posAttr, j).applyMatrix4(mat4);
        const p3 = (vOff + j) * 3;
        positions[p3] = v.x; positions[p3 + 1] = v.y; positions[p3 + 2] = v.z;
        n.fromBufferAttribute(item.normAttr, j).applyMatrix3(normalMatrix).normalize();
        normals[p3] = n.x; normals[p3 + 1] = n.y; normals[p3 + 2] = n.z;
        if (uvs && item.uvAttr) {
          const u2 = (vOff + j) * 2;
          uvs[u2] = item.uvAttr.getX(j);
          uvs[u2 + 1] = item.uvAttr.getY(j);
        }
        if (colors && item.colorAttr) {
          colors[p3] = item.colorAttr.getX(j);
          colors[p3 + 1] = item.colorAttr.getY(j);
          colors[p3 + 2] = item.colorAttr.getZ(j);
        }
      }

      if (item.idxAttr) {
        for (let k = 0; k < item.idxCount; k += 3) {
          const i0 = vOff + item.idxAttr.getX(k);
          const i1 = vOff + item.idxAttr.getX(k + 1);
          const i2 = vOff + item.idxAttr.getX(k + 2);
          if (flipWinding) {
            indices[iOff + k] = i0; indices[iOff + k + 1] = i2; indices[iOff + k + 2] = i1;
          } else {
            indices[iOff + k] = i0; indices[iOff + k + 1] = i1; indices[iOff + k + 2] = i2;
          }
        }
      } else {
        for (let k = 0; k < item.idxCount; k += 3) {
          const i0 = vOff + k, i1 = vOff + k + 1, i2 = vOff + k + 2;
          if (flipWinding) {
            indices[iOff + k] = i0; indices[iOff + k + 1] = i2; indices[iOff + k + 2] = i1;
          } else {
            indices[iOff + k] = i0; indices[iOff + k + 1] = i1; indices[iOff + k + 2] = i2;
          }
        }
      }
      vOff += item.vertCount;
      iOff += item.idxCount;
    }

    return { positions, normals, uvs, colors, indices };
  }

  function extractMergedEdgePositions(meshes, THREE) {
    const chunks = [];
    let totalFloats = 0;
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      if (!m.geometry) continue;
      try {
        const eg = new THREE.EdgesGeometry(m.geometry, EDGE_THRESHOLD_ANGLE);
        const pos = eg.attributes && eg.attributes.position;
        if (pos && pos.count > 0) {
          eg.applyMatrix4(m.matrixWorld);
          const arr = new Float32Array(pos.array.length);
          arr.set(pos.array);
          chunks.push(arr);
          totalFloats += arr.length;
        }
        eg.dispose();
      } catch {}
    }
    if (totalFloats === 0) return null;
    const merged = new Float32Array(totalFloats);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      merged.set(chunks[i], offset);
      offset += chunks[i].length;
    }
    return merged;
  }

  function buildGeometryFromArrays(arrays, THREE) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arrays.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(arrays.normals, 3));
    if (arrays.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(arrays.uvs, 2));
    if (arrays.colors) geo.setAttribute('color', new THREE.BufferAttribute(arrays.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(arrays.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  }

  function buildModelGroupFromPrepared(prepared) {
    const THREE = threeBundle.THREE;
    const wrapper = new THREE.Group();
    const edgeLines = [];
    const mat = new THREE.MeshStandardMaterial({
      color: 0x7a818a,
      roughness: 0.5,
      metalness: 0.24,
      side: THREE.DoubleSide,
      flatShading: Boolean(prepared.useFlat),
    });
    const meshGeo = buildGeometryFromArrays(prepared.meshArrays, THREE);
    const mesh = new THREE.Mesh(meshGeo, mat);
    wrapper.add(mesh);

    if (prepared.edgePositions && prepared.edgePositions.length > 0) {
      const edgeGeo = new THREE.BufferGeometry();
      edgeGeo.setAttribute('position', new THREE.BufferAttribute(prepared.edgePositions, 3));
      edgeGeo.computeBoundingSphere();
      const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0.68, depthTest: true });
      const line = new THREE.LineSegments(edgeGeo, edgeMat);
      line.name = '__cad_edges__';
      line.visible = viewer.showEdges;
      line.renderOrder = 2;
      wrapper.add(line);
      edgeLines.push(line);
    }

    freezeStaticTransforms(wrapper);
    const normalizedSize = new THREE.Vector3(
      prepared.normalizedSize[0],
      prepared.normalizedSize[1],
      prepared.normalizedSize[2]
    );
    return { wrapper, edgeLines, normalizedSize };
  }

  function prepareModelFromGltf(gltf) {
    const THREE = threeBundle.THREE;
    const hasMats = Array.isArray(gltf.parser && gltf.parser.json && gltf.parser.json.materials) && gltf.parser.json.materials.length > 0;
    const norm = normalizeModelGroup(gltf.scene);
    const meshes = [];
    let useFlat = false;
    gltf.scene.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes.push(o);
      if (!o.geometry.getAttribute('normal')) useFlat = true;
    });
    if (meshes.length === 0) throw new Error('GLB 不含可渲染网格。');

    const edgePositions = extractMergedEdgePositions(meshes, THREE);

    if (!hasMats) {
      const meshArrays = mergeStaticMeshList(meshes, THREE);
      if (!meshArrays) throw new Error('GLB 不含可渲染网格。');
      const byteLength =
        meshArrays.positions.byteLength +
        meshArrays.normals.byteLength +
        (meshArrays.uvs ? meshArrays.uvs.byteLength : 0) +
        (meshArrays.colors ? meshArrays.colors.byteLength : 0) +
        meshArrays.indices.byteLength +
        (edgePositions ? edgePositions.byteLength : 0);
      const prepared = {
        kind: 'merged_cad',
        meshArrays,
        edgePositions,
        useFlat,
        normalizedSize: [norm.normalizedSize.x, norm.normalizedSize.y, norm.normalizedSize.z],
        byteLength,
      };
      disposeObjectTree(norm.wrapper);
      return { built: buildModelGroupFromPrepared(prepared), cacheEntry: prepared };
    }

    // 带材质模型：按材质合并静态单材质网格，同时将全部轮廓线合并为单次 draw call
    const wrapper = new THREE.Group();
    const buckets = new Map();
    const passthrough = [];
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      if (!m.material || Array.isArray(m.material) || m.isSkinnedMesh || m.isInstancedMesh) {
        passthrough.push(m);
        continue;
      }
      const key = m.material;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(m);
    }

    const usedMaterials = new Set();
    buckets.forEach((groupMeshes, material) => {
      const arrays = mergeStaticMeshList(groupMeshes, THREE);
      if (!arrays) return;
      const mergedMesh = new THREE.Mesh(buildGeometryFromArrays(arrays, THREE), material);
      wrapper.add(mergedMesh);
      usedMaterials.add(material);
    });

    for (let i = 0; i < passthrough.length; i++) {
      const m = passthrough[i];
      m.geometry = m.geometry.clone();
      m.geometry.applyMatrix4(m.matrixWorld);
      m.position.set(0, 0, 0);
      m.rotation.set(0, 0, 0);
      m.scale.set(1, 1, 1);
      m.updateMatrix();
      wrapper.add(m);
      if (Array.isArray(m.material)) m.material.forEach((mm) => usedMaterials.add(mm));
      else if (m.material) usedMaterials.add(m.material);
    }

    // 释放已被合并的原始几何体（保留已复用的材质与贴图）
    const oldGeos = new Set();
    meshes.forEach((m) => { if (m.geometry && !passthrough.includes(m)) oldGeos.add(m.geometry); });
    oldGeos.forEach((g) => g.dispose && g.dispose());

    const edgeLines = [];
    if (edgePositions && edgePositions.length > 0) {
      const edgeGeo = new THREE.BufferGeometry();
      edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
      edgeGeo.computeBoundingSphere();
      const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0.68, depthTest: true });
      const line = new THREE.LineSegments(edgeGeo, edgeMat);
      line.name = '__cad_edges__';
      line.visible = viewer.showEdges;
      line.renderOrder = 2;
      wrapper.add(line);
      edgeLines.push(line);
    }

    freezeStaticTransforms(wrapper);
    return { built: { wrapper, edgeLines, normalizedSize: norm.normalizedSize }, cacheEntry: null };
  }

  function normalizeModelGroup(gltfScene) {
    const THREE = threeBundle.THREE;
    const wrapper = new THREE.Group(); wrapper.add(gltfScene); wrapper.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltfScene);
    const size = new THREE.Vector3(); box.getSize(size);
    const center = new THREE.Vector3(); box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = MODEL_NORMALIZE_SIZE / Math.max(maxDim, 1e-8);
    gltfScene.scale.setScalar(scale);
    gltfScene.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    wrapper.updateMatrixWorld(true);
    return { wrapper, normalizedSize: size.multiplyScalar(scale) };
  }

  function applyViewPreset(presetKey) {
    const THREE = threeBundle.THREE;
    const preset = VIEW_PRESETS[presetKey] || VIEW_PRESETS[DEFAULT_VIEW_KEY];
    viewer.activeView = VIEW_PRESETS[presetKey] ? presetKey : DEFAULT_VIEW_KEY;
    dom.presetBar.querySelectorAll('button[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === viewer.activeView));
    if (!viewer.camera || !viewer.controls || !viewer.currentBoundsSize) return;
    const dir = new THREE.Vector3(...preset.dir).normalize();
    const up = new THREE.Vector3(...preset.up).normalize();
    const right = new THREE.Vector3().crossVectors(up, dir).normalize();
    const orthoUp = new THREE.Vector3().crossVectors(dir, right).normalize();
    const half = viewer.currentBoundsSize.clone().multiplyScalar(0.5);
    const ex = Math.abs(right.x)*half.x + Math.abs(right.y)*half.y + Math.abs(right.z)*half.z;
    const ey = Math.abs(orthoUp.x)*half.x + Math.abs(orthoUp.y)*half.y + Math.abs(orthoUp.z)*half.z;
    const ez = Math.abs(dir.x)*half.x + Math.abs(dir.y)*half.y + Math.abs(dir.z)*half.z;
    const vFov = THREE.MathUtils.degToRad(viewer.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(viewer.camera.aspect || 1, 0.25));
    const dist = Math.max(ey / ((preset.fill || 0.62) * Math.tan(vFov / 2)), ex / ((preset.fill || 0.62) * Math.tan(hFov / 2)), 0.6) + ez * 1.1;
    const pd = viewer.controls.enableDamping; viewer.controls.enableDamping = false;
    viewer.camera.up.copy(orthoUp); viewer.controls.target.set(0, 0, 0);
    viewer.camera.position.copy(dir.multiplyScalar(dist)); viewer.camera.lookAt(0, 0, 0);
    viewer.camera.near = Math.max(dist / 100, 0.01); viewer.camera.far = Math.max(dist * 15, 50); viewer.camera.updateProjectionMatrix();
    viewer.controls.minDistance = Math.max(Math.min(ez, 0.4) * 0.6, 0.25); viewer.controls.maxDistance = Math.max(dist * 5, 10);
    viewer.controls.update(); viewer.controls.enableDamping = pd;
    if (viewer.activeRecord && viewer.currentModelGroup) {
      dom.activeHudTag.textContent = viewer.activeRecord.activeModelLabel + ' · ' + VIEW_PRESETS[viewer.activeView].label;
      dom.activeHudTag.classList.remove('p3d-hidden');
    }
    applyRendererPixelRatio(computePixelRatio(window.devicePixelRatio, false));
    requestRender();
  }

  function setViewerControlsEnabled(enabled) {
    if (dom.modal) dom.modal.classList.toggle('is-controls-hidden', !enabled);
    dom.presetBar.querySelectorAll('button[data-view]').forEach((b) => { b.disabled = !enabled; });
    dom.toggleEdgesBtn.disabled = !enabled; dom.toggleAxesBtn.disabled = !enabled; dom.resetViewBtn.disabled = !enabled;
  }

  async function decompressIfGzip(rawBuffer) {
    if (!rawBuffer || rawBuffer.byteLength < 12) throw new Error('模型文件过小。');
    const hdr = new Uint8Array(rawBuffer, 0, 4);
    if (hdr[0] === 0x67 && hdr[1] === 0x6c && hdr[2] === 0x54 && hdr[3] === 0x46) return rawBuffer;
    if (hdr[0] === 0x1f && hdr[1] === 0x8b) {
      if (typeof DecompressionStream !== 'function') throw new Error('浏览器不支持 DecompressionStream(gzip) 无损解压。');
      const out = await new Response(new Blob([rawBuffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const oh = new Uint8Array(out, 0, 4);
      if (oh[0] !== 0x67 || oh[1] !== 0x6c || oh[2] !== 0x54 || oh[3] !== 0x46) throw new Error('gzip 解压后非有效 GLB。');
      return out;
    }
    throw new Error('模型格式既非 GLB 也非 gzip 流。');
  }

  async function fetchGlbBuffer(relPath, gzSha, signal, onProgress, expectedRawBytes) {
    const qs = gzSha ? ('?v=' + encodeURIComponent(gzSha)) : '';
    const glbBuffer = await fetchAssetWithFallback(relPath, qs, async (res) => {
      const len = Number(res.headers.get('content-length') || '0');
      let rawBuffer;
      if (res.body && len > 0 && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader(); const chunks = []; let got = 0;
        while (true) {
          const step = await reader.read(); if (step.done) break;
          chunks.push(step.value); got += step.value.byteLength; onProgress(Math.min(got / len, 1));
        }
        const merged = new Uint8Array(got); let off = 0;
        for (let i = 0; i < chunks.length; i++) { merged.set(chunks[i], off); off += chunks[i].byteLength; }
        rawBuffer = merged.buffer;
      } else {
        rawBuffer = await res.arrayBuffer();
      }
      const unpacked = await decompressIfGzip(rawBuffer);
      const meta = Object.values(state.modelsIndex).find(m=>m.f===relPath);
      const hash = await crypto.subtle.digest('SHA-256',unpacked);
      const digest = Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
      if (!meta?.s || !digest.startsWith(meta.s)) throw new Error('模型校验失败');
      return unpacked;
    }, signal, gzSha ? { cache: 'default' } : undefined);
    if (expectedRawBytes && expectedRawBytes > 0 && glbBuffer.byteLength !== expectedRawBytes) {
      throw new Error('模型解压大小校验不匹配。');
    }
    return glbBuffer;
  }

  function parseGlbBuffer(loader, buffer) {
    return new Promise((ok, no) => {
      try { loader.parse(buffer, '', ok, (e) => no(e instanceof Error ? e : new Error('GLB 解析失败。'))); }
      catch (e) { no(e instanceof Error ? e : new Error('GLB 解析失败。')); }
    });
  }

  function renderModalMeta(cam) {
    dom.modalTitle.textContent = cam.model;
    dom.modalSubtitle.innerHTML = '';
    dom.modalSubtitle.appendChild(el('span', '', '分类：' + getGroupLabel(cam.groupKey) + ' · ' + cam.seriesCat));
    if (cam.productId) dom.modalSubtitle.appendChild(el('span', '', '产品ID：' + cam.productId));
    if (cam.dimensions) dom.modalSubtitle.appendChild(el('span', '', '外形：' + cam.dimensions));

    dom.modalBadge.className = 'p3d-badge';
    if (cam.hasModel && cam.previewMode === 'confirmed_reuse') { dom.modalBadge.classList.add('p3d-badge-ok'); dom.modalBadge.textContent = '已确认复用 · ' + cam.assignedGroupId; }
    else if (cam.hasModel && cam.previewMode === 'rep_direct' && cam.confirmed) { dom.modalBadge.classList.add('p3d-badge-ok'); dom.modalBadge.textContent = '已确认代表 · ' + cam.assignedGroupId; }
    else if (cam.hasModel && cam.previewMode === 'rep_direct') { dom.modalBadge.classList.add('p3d-badge-rep'); dom.modalBadge.textContent = '目录代表 · ' + cam.assignedGroupId; }
    else { dom.modalBadge.classList.add('p3d-badge-danger'); dom.modalBadge.textContent = '暂无 3D 模型'; }

    dom.modalBanner.className = 'p3d-modal-banner';
    dom.modalBanner.textContent = cam.hasModel ? cam.previewMessage : (cam.previewMessage || NO_MODEL_PROMPT);
    if (cam.hasModel && cam.confirmed) dom.modalBanner.classList.add('is-ok');
    else if (cam.hasModel && cam.assignedGroupId) dom.modalBanner.classList.add('is-rep');
    else dom.modalBanner.classList.add('is-danger');

    dom.sideBackImgWrap.innerHTML = '';
    if (cam.hasImage && cam.fullImageUrl) {
      dom.sideBackImgWrap.className = 'p3d-backimg-wrap'; dom.sideBackImgWrap.title = '点击查看大图';
      const img = document.createElement('img'); img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer';
      loadPhoto(img,cam.fullImageUrl); img.alt = cam.model + ' 背部图';
      img.addEventListener('error', () => {
        dom.sideBackImgWrap.className = 'p3d-backimg-wrap is-missing';
        dom.sideBackImgWrap.textContent = '背图加载失败（点击重试）';
        dom.sideBackImgWrap.onclick = () => renderModalMeta(cam);
      });
      dom.sideBackImgWrap.appendChild(img); dom.sideBackImgWrap.onclick = () => openImageLightbox(cam);
    } else {
      dom.sideBackImgWrap.className = 'p3d-backimg-wrap is-missing'; dom.sideBackImgWrap.textContent = '官网缺背图'; dom.sideBackImgWrap.onclick = null;
    }

    dom.sideSpecList.innerHTML = '';
    const addSpec = (k, v, cls) => {
      const row = el('div', 'p3d-spec-row');
      row.appendChild(el('span', 'p3d-spec-k', k));
      row.appendChild(el('span', 'p3d-spec-v ' + (cls || ''), v));
      dom.sideSpecList.appendChild(row);
    };
    addSpec('数据接口（物理）', cam.dataInterface || '未列物理接口（仅协议）', cam.dataInterface ? '' : 'is-warn');
    addSpec('数据协议 / 传输', cam.dataProtocol || '未标注（缺失）', cam.dataProtocol ? '' : 'is-missing');
    addSpec('IO 接口', cam.ioInterface || '未标注（缺失）', cam.ioInterface ? '' : 'is-missing');








  }

  async function loadModelForRecord(cam) {
    cancelActiveLoad();
    stopRenderLoop();
    const cs = viewer.sessionId, cr = viewer.requestId;
    clearCurrentModel(); setViewerControlsEnabled(false); dom.activeHudTag.classList.add('p3d-hidden');
    if (!cam.hasModel || !cam.activeModelRel) {
      if (viewer.renderer) viewer.renderer.clear();
      const canRetry = cam.previewMode === 'file_invalid' && cam.modelKey;
      showViewportOverlay({
        title: NO_MODEL_PROMPT, desc: cam.previewReason || cam.previewMessage,
        code: cam.activeModelRel ? ('模型路径：' + cam.activeModelRel) : '',
        retry: canRetry ? () => {
          state.failedModelKeys.delete(cam.modelKey); rebuildCameraList(); renderAll();
          const re = state.cameraByModel.get(cam.model) || cam; viewer.activeRecord = re; renderModalMeta(re); loadModelForRecord(re);
        } : null,
      });
      return;
    }

    const cacheKey = (cam.modelKey || cam.activeModelRel) + '@' + (cam.activeModelGzSha || '');
    const cached = modelCache.get(cacheKey);

    if (!cached) {
      showViewportOverlay({ loading: true, title: '正在按需加载并无损解压 3D 模型...', desc: cam.activeModelLabel + '（' + cam.activeModelRel + '）', progress: 0 });
    } else {
      showViewportOverlay({ loading: true, title: '正在载入缓存的 3D 模型...', desc: cam.activeModelLabel });
    }
    try {
      await ensureThreeLoaded();
      if (!viewer.isOpen || viewer.sessionId !== cs || viewer.requestId !== cr) return;
      if (!initRenderer()) return;

      let built;
      if (cached && cached.kind === 'merged_cad') {
        built = buildModelGroupFromPrepared(cached);
      } else {
        let buffer = cached && cached.kind === 'glb' ? cached.buffer : null;
        if (!buffer) {
          const ac = new AbortController(); viewer.abortController = ac;
          viewer.timeoutId = window.setTimeout(() => ac.abort(), 45000);
          buffer = await fetchGlbBuffer(cam.activeModelRel, cam.activeModelGzSha, ac.signal, (ratio) => {
            if (!viewer.isOpen || viewer.sessionId !== cs || viewer.requestId !== cr) return;
            const fill = dom.overlay.querySelector('.p3d-progress-fill'); if (fill) fill.style.width = Math.round(ratio * 100) + '%';
          }, cam.activeModelRawSize);
          if (!viewer.isOpen || viewer.sessionId !== cs || viewer.requestId !== cr) return;
        }
        const gltf = await parseGlbBuffer(viewer.loader, buffer);
        if (!viewer.isOpen || viewer.sessionId !== cs || viewer.requestId !== cr || !viewer.scene) { disposeObjectTree(gltf.scene); return; }

        const prepared = prepareModelFromGltf(gltf);
        built = prepared.built;
        if (prepared.cacheEntry) {
          modelCache.set(cacheKey, prepared.cacheEntry);
        } else {
          modelCache.set(cacheKey, { kind: 'glb', buffer, byteLength: buffer.byteLength });
        }
      }

      if (!viewer.isOpen || viewer.sessionId !== cs || viewer.requestId !== cr || !viewer.scene) {
        disposeObjectTree(built.wrapper);
        return;
      }

      viewer.scene.add(built.wrapper);
      viewer.currentModelGroup = built.wrapper; viewer.currentEdgeLines = built.edgeLines; viewer.currentBoundsSize = built.normalizedSize;
      viewer.activeModelUrl = cam.activeModelUrl;
      setViewerControlsEnabled(true); applyViewPreset(DEFAULT_VIEW_KEY); hideViewportOverlay();
      requestRender();
    } catch (err) {
      if (!viewer.isOpen || viewer.sessionId !== cs || viewer.requestId !== cr) return;
      const msg = err && err.name === 'AbortError' ? '模型下载超时' : (err instanceof Error ? err.message : '模型加载失败');
      if (cam.modelKey) state.failedModelKeys.set(cam.modelKey, msg);
      rebuildCameraList(); renderAll();
      const updated = state.cameraByModel.get(cam.model) || cam; viewer.activeRecord = updated;
      stopRenderLoop(); clearCurrentModel(); if (viewer.renderer) viewer.renderer.clear();
      renderModalMeta(updated);
      showViewportOverlay({
        title: NO_MODEL_PROMPT, desc: '原因：' + msg + '（未回退或显示其他型号模型）', code: cam.activeModelRel,
        retry: () => {
          if (cam.modelKey) state.failedModelKeys.delete(cam.modelKey); rebuildCameraList(); renderAll();
          const re = state.cameraByModel.get(cam.model) || cam; viewer.activeRecord = re; renderModalMeta(re); loadModelForRecord(re);
        },
      });
    } finally {
      if (viewer.requestId === cr) {
        if (viewer.timeoutId !== null) { window.clearTimeout(viewer.timeoutId); viewer.timeoutId = null; }
        viewer.abortController = null;
      }
    }
  }

  function openViewerModal(modelName, triggerEl) {
    const cam = state.cameraByModel.get(modelName) || (normStr(modelName) ? buildUnmatchedRecord(modelName) : null);
    if (!cam) return;
    cancelActiveLoad(); stopRenderLoop(); clearCurrentModel();
    viewer.sessionId += 1; viewer.isOpen = true; viewer.activeModelName = cam.model; viewer.activeRecord = cam;
    viewer.activeView = DEFAULT_VIEW_KEY; viewer.lastTriggerEl = triggerEl || document.activeElement;
    dom.modal.classList.remove('p3d-hidden'); dom.modal.setAttribute('aria-hidden', 'false'); document.body.classList.add('p3d-modal-open');
    renderModalMeta(cam);
    if (state.loading && !state.loaded) showViewportOverlay({ loading: true, title: '正在读取相机目录...' });
    else loadModelForRecord(cam);
    dom.closeModalBtn.focus();
  }

  function closeViewerModal() {
    if (!viewer.isOpen) return;
    viewer.isOpen = false; viewer.sessionId += 1;
    cancelActiveLoad(); stopRenderLoop(); clearCurrentModel();
    if (viewer.resizeObserver) viewer.resizeObserver.disconnect();
    if (viewer.renderer) { try { viewer.renderer.clear(); } catch {} }
    viewer.activeModelName = ''; viewer.activeRecord = null; viewer.activeModelUrl = '';
    dom.modal.classList.add('p3d-hidden'); dom.modal.setAttribute('aria-hidden', 'true'); document.body.classList.remove('p3d-modal-open');
    hideViewportOverlay(); dom.activeHudTag.classList.add('p3d-hidden');
    if (viewer.lastTriggerEl && viewer.lastTriggerEl.focus) viewer.lastTriggerEl.focus();
    viewer.lastTriggerEl = null;
  }

  function jumpToPreviewModel(modelName) {
    if (typeof window.switchView === 'function') window.switchView('preview3d');
    if (!state.loaded && !state.loading) loadPublicCameraAssets();
    const clean = normStr(modelName); if (!clean) return;
    state.selectedCategory = ''; state.selectedSeries = ''; state.selectedModel = ''; state.search = clean;
    if (dom.catSelect) dom.catSelect.value = ''; if (dom.searchInput) dom.searchInput.value = clean;
    syncSeriesOptions(); syncModelOptions(); applyFilters({ resetPage: true }); renderAll(); openViewerModal(clean);
  }

  function bindEvents() {
    dom.refreshBtn.addEventListener('click', loadPublicCameraAssets);
    dom.resetBtn.addEventListener('click', resetFilters);
    dom.catSelect.addEventListener('change', (e) => {
      if (e.target.value === '25d') { if (typeof window.switchView === 'function') window.switchView('bundle'); dom.catSelect.value = state.selectedCategory; return; }
      state.selectedCategory = e.target.value; state.selectedSeries = ''; state.selectedModel = '';
      syncSeriesOptions(); syncModelOptions(); applyFilters({ resetPage: true }); renderAll();
    });
    dom.seriesSelect.addEventListener('change', (e) => { state.selectedSeries = e.target.value; state.selectedModel = ''; syncModelOptions(); applyFilters({ resetPage: true }); renderAll(); });
    dom.searchInput.addEventListener('input', (e) => { state.search = e.target.value; state.selectedModel = ''; syncModelOptions(); applyFilters({ resetPage: true }); renderAll(); });
    dom.modelSelect.addEventListener('change', (e) => { state.selectedModel = e.target.value; applyFilters({ resetPage: true }); renderAll(); });
    dom.prevPageBtn.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; renderAll(); dom.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    dom.nextPageBtn.addEventListener('click', () => { const mp = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE)); if (state.page < mp) { state.page += 1; renderAll(); dom.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    dom.pageSelect.addEventListener('change', (e) => { const t = parseInt(e.target.value, 10); if (Number.isFinite(t) && t >= 1) { state.page = t; renderAll(); dom.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    dom.closeModalBtn.addEventListener('click', closeViewerModal);
    dom.modal.addEventListener('click', (e) => { if (e.target === dom.modal) closeViewerModal(); });
    dom.presetBar.addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b && !b.disabled) applyViewPreset(b.dataset.view); });
    dom.toggleEdgesBtn.addEventListener('click', () => { viewer.showEdges = !viewer.showEdges; dom.toggleEdgesBtn.classList.toggle('active', viewer.showEdges); dom.toggleEdgesBtn.setAttribute('aria-pressed', viewer.showEdges); viewer.currentEdgeLines.forEach((l) => { l.visible = viewer.showEdges; }); requestRender(); });
    dom.toggleAxesBtn.addEventListener('click', () => { viewer.showAxes = !viewer.showAxes; dom.toggleAxesBtn.classList.toggle('active', viewer.showAxes); dom.toggleAxesBtn.setAttribute('aria-pressed', viewer.showAxes); if (viewer.axesHelper) viewer.axesHelper.visible = viewer.showAxes; requestRender(); });
    dom.resetViewBtn.addEventListener('click', () => { if (viewer.currentModelGroup) applyViewPreset(DEFAULT_VIEW_KEY); });
    dom.lightboxCloseBtn.addEventListener('click', closeImageLightbox);
    dom.lightbox.addEventListener('click', (e) => { if (e.target === dom.lightbox) closeImageLightbox(); });
    document.addEventListener('keydown', (e) => {
      if (!dom.lightbox.classList.contains('p3d-hidden')) { if (e.key === 'Escape') { e.preventDefault(); closeImageLightbox(); } return; }
      if (viewer.isOpen) {
        if (e.key === 'Escape') { e.preventDefault(); closeViewerModal(); }
        else if ((e.key === 'r' || e.key === 'R') && viewer.currentModelGroup) { e.preventDefault(); applyViewPreset(DEFAULT_VIEW_KEY); }
      }
    });
  }

  function initDomRefs() {
    const q = (id) => document.getElementById(id);
    dom = {
      root: q('view-preview3d'), catSelect: q('p3dCatSelect'), seriesSelect: q('p3dSeriesSelect'), searchInput: q('p3dSearchInput'),
      modelSelect: q('p3dModelSelect'), syncMeta: q('p3dSyncMeta'), refreshBtn: q('p3dRefreshBtn'),
      resetBtn: q('p3dResetBtn'), noticeBar: q('p3dNoticeBar'), resultsBar: q('p3dResultsBar'), cardsGrid: q('p3dCardsGrid'),
      pagination: q('p3dPagination'), pageInfo: q('p3dPageInfo'), prevPageBtn: q('p3dPrevPageBtn'), nextPageBtn: q('p3dNextPageBtn'),
      pageSelect: q('p3dPageSelect'), modal: q('p3dModal'), modalTitle: q('p3dModalTitle'), modalBadge: q('p3dModalBadge'),
      modalSubtitle: q('p3dModalSubtitle'), closeModalBtn: q('p3dCloseModalBtn'),
      presetBar: q('p3dPresetBar'), toggleEdgesBtn: q('p3dToggleEdgesBtn'), toggleAxesBtn: q('p3dToggleAxesBtn'), resetViewBtn: q('p3dResetViewBtn'),
      modalBanner: q('p3dModalBanner'), viewport: q('p3dCanvasHost') ? q('p3dCanvasHost').closest('.p3d-viewport') : null,
      canvasHost: q('p3dCanvasHost'), overlay: q('p3dViewportOverlay'), activeHudTag: q('p3dActiveHudTag'),
      sideBackImgWrap: q('p3dSideBackImgWrap'), sideSpecList: q('p3dSideSpecList'),
      lightbox: q('p3dImageLightbox'), lightboxImg: q('p3dLightboxImg'), lightboxLabel: q('p3dLightboxLabel'), lightboxCloseBtn: q('p3dLightboxCloseBtn'),
    };
  }


  function init() {
    initDomRefs();
    if (!dom.root) return;
    populateCategoryOptions();
    bindEvents();
    document.addEventListener('selector-view', (event) => {
      if (event.detail === 'preview3d') {
        if (!state.loaded && !state.loading) loadPublicCameraAssets();
      } else if (viewer.isOpen) {
        closeViewerModal();
      }
    });
    window.addEventListener('hik-camdb-ready',()=>{
      if (state.rawCameras.length) { rebuildCameraList(); renderAll(); }
    });
    window.openCamera3DPreview = jumpToPreviewModel;
    window.__HK_P3D_PERF__ = {
      MAX_RESTING_DPR,
      INTERACTIVE_DPR_CAP,
      HD_RESTORE_DELAY_MS,
      MODEL_CACHE_MAX_ENTRIES,
      MODEL_CACHE_MAX_BYTES,
      createLruCache,
      computePixelRatio,
      mergeStaticMeshList,
      disposeObjectTree,
      getCacheStats: () => modelCache.stats(),
      clearCache: () => modelCache.clear(),
      getViewerState: () => ({
        isOpen: viewer.isOpen,
        rafActive: Boolean(viewer.rafId),
        hasRenderer: Boolean(viewer.renderer),
        hasModel: Boolean(viewer.currentModelGroup),
        currentPixelRatio: viewer.currentPixelRatio,
        edgeLinesCount: viewer.currentEdgeLines.length,
      }),
    };
    const toggle = document.getElementById('wireToggle');
    if (toggle) {
      toggle.onclick = () => {
        const panel = document.getElementById('wireData');
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' });
      };
    }
    // 延迟至首次进入“弯头线缆装配参考”视图或显式跳转时再加载公开相机目录，避免首页启动即发起外网请求
    if (dom.root.classList.contains('active')) {
      loadPublicCameraAssets();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
