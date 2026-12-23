// 中文配单只读取公开库的签名清单及其指定的目录，授权与签名均由发布端处理。
(function () {
  'use strict';
  const repo = 'https://raw.githubusercontent.com/xiguajuncc/hikrobot-material-data/';
  const base = repo + 'refs/heads/main/selector/';
  const apiLatest = 'https://api.github.com/repos/xiguajuncc/hikrobot-material-data/contents/selector/latest.json?ref=main';
  const refreshMs = 60000;
  const apiRefreshMs = 180000;
  const apiBackoffMs = 600000;
  const publicKey = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEOUGoJJiw9FrQaMJeU7QIFAejs6vSYsckXAE8Bhj4HDA44M7pdKm6DzbVL5pn8ZpnbRwU8N+utbTpnNoeYWeyqg=='; // 方案 A，SPKI
  const savedKey = 'hk.signedSelector';
  const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  let apiBlockedUntil = 0, lastApiCheck = 0;

  async function verifyIndex(envelope) {
    if (typeof envelope?.payload !== 'string' || typeof envelope.signature !== 'string') {
      throw Error('版本清单不完整');
    }
    const key = await crypto.subtle.importKey('spki', bytes(publicKey),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key,
      bytes(envelope.signature), new TextEncoder().encode(envelope.payload));
    if (!valid) throw Error('版本清单签名无效');
    const index = JSON.parse(envelope.payload);
    if (!Number.isSafeInteger(index.release) || index.release < 20 ||
        !Number.isSafeInteger(index.rows) || index.rows < 1 ||
        !/^[a-f0-9]{64}$/.test(index.sha256)) throw Error('版本清单格式异常');
    return { ...index, envelope };
  }

  function checkVersion(index, ...known) {
    for (const prior of known) {
      if (!prior) continue;
      if (prior.release > index.release) throw Error('拒绝旧版本');
      if (prior.release === index.release && prior.sha256 && prior.sha256 !== index.sha256) {
        throw Error('同版本清单冲突');
      }
    }
  }

  async function decodeCatalog(data, index) {
    const header = new Uint8Array(data, 0, 2);
    if (header[0] === 31 && header[1] === 139) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
      data = await new Response(stream).arrayBuffer();
    }
    const hash = await crypto.subtle.digest('SHA-256', data);
    const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    if (digest !== index.sha256) throw Error('配单文件校验失败');
    const { format, release, rows, cam } = JSON.parse(new TextDecoder().decode(data));
    const required = ['数据类型', '分类', '型号', '版本', '物料编码', '相机标签', '匹配标签', '管理记录ID'];
    if (format !== 'selector-public-1' || release !== index.release || !cam || typeof cam !== 'object' ||
        Array.isArray(cam) || !Array.isArray(rows) || rows.length !== index.rows + 1 ||
        rows.some(row => !Array.isArray(row) || row.length !== 47 || row.some(v => typeof v !== 'string')) ||
        new Set(rows[0]).size !== 47 || !required.every(name => rows[0].includes(name))) throw Error('配单格式异常');
    const [type, category, model, version] = required.slice(0, 4).map(name => rows[0].indexOf(name));
    const cameras = rows.filter(row => row[type] === '相机');
    if (!cameras.length || cameras.some(row =>
      !cam[row[category]]?.models?.[row[model]]?.versions?.[row[version]])) {
      throw Error('相机参数与配单不一致');
    }
    return { release, rows, cam };
  }

  async function read(url) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000), credentials: 'omit', referrerPolicy: 'no-referrer',
      cache: 'no-store', redirect: 'error'
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    return response;
  }

  function decodeApiEnvelope(body) {
    if (!body || body.encoding !== 'base64' || typeof body.content !== 'string') {
      throw Error('版本清单不完整');
    }
    const raw = bytes(body.content.replace(/\s+/g, ''));
    return JSON.parse(new TextDecoder().decode(raw));
  }

  function recordApiLimit(response) {
    const reset = Number(response.headers?.get('x-ratelimit-reset'));
    const until = Number.isFinite(reset) && reset > 0 ? reset * 1000 : Date.now() + apiBackoffMs;
    apiBlockedUntil = Math.max(apiBlockedUntil, until);
  }

  async function readApiEnvelope() {
    const response = await fetch(apiLatest, {
      signal: AbortSignal.timeout(15000), credentials: 'omit', referrerPolicy: 'no-referrer',
      cache: 'no-store', redirect: 'error'
    });
    if (response.status === 403 || response.status === 429) {
      recordApiLimit(response);
      throw Error('API 限流 HTTP ' + response.status);
    }
    if (response.headers?.get('x-ratelimit-remaining') === '0') {
      recordApiLimit(response);
    }
    if (!response.ok) throw Error('HTTP ' + response.status);
    return decodeApiEnvelope(await response.json());
  }

  // Raw 的边缘缓存（max-age=300）可能忽略查询参数，导致两个 raw 地址同时命中旧缓存。
  // 在同一公开库内补充匿名 GitHub API 读取，所有成功返回的清单均严格走方案 A 验签与冲突检查；
  // API 遇限流或网络异常时自动降级到 raw 响应。
  async function latestIndex({ forceApi = true } = {}) {
    const now = Date.now();
    const path = 'latest.json?t=' + now;
    const tasks = [
      read(base + path).then(r => r.json()),
      read(repo + 'main/selector/' + path).then(r => r.json())
    ];
    const shouldQueryApi = now >= apiBlockedUntil && (forceApi || now - lastApiCheck >= apiRefreshMs);
    if (shouldQueryApi) {
      lastApiCheck = now;
      tasks.push(readApiEnvelope());
    }
    const results = await Promise.allSettled(tasks);
    const envelopes = results.filter(r => r.status === 'fulfilled').map(r => r.value);
    if (!envelopes.length) throw results[0].reason;
    // 连接失败或 API 限流可用其他响应。已返回的清单必须全部通过验签与冲突检查。
    const indices = await Promise.all(envelopes.map(envelope => verifyIndex(envelope)));
    const [newest, ...rest] = indices.sort((a, b) => b.release - a.release);
    checkVersion(newest, ...rest);
    return newest;
  }

  function resetApiState() {
    apiBlockedUntil = 0;
    lastApiCheck = 0;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { verifyIndex, checkVersion, decodeCatalog, latestIndex, resetApiState };
    return;
  }

  async function savedIndex() {
    try { return await verifyIndex(JSON.parse(localStorage.getItem(savedKey))); }
    catch { return null; }
  }

  const byId = id => document.getElementById(id);
  const dialog = byId('hk-remote-dlg');
  const action = byId('applyCatalog');
  let active = null, pending = null, highest = null;
  let busy = false, lastCheck = 0, announced = 0, revision = 0;
  let edited = false, applying = false, retry = false;
  document.addEventListener('input', () => { edited = true; }, { once: true });
  window.addEventListener('hik-camdb-ready', event => {
    revision++;
    active = event.detail.release ? { release: event.detail.release } : null;
    byId('hkrCurrentVer').textContent = event.detail.version || '本地 CSV';
  });

  function status(kind, text) {
    byId('hkrLatestVer').className = 'hkr-ver-val is-' + kind;
    byId('hkrLatestVer').textContent = text;
  }

  function setBusy(value) {
    busy = value;
    action.disabled = busy || !pending;
    byId('hkrLater').disabled = dialog.querySelector('.hkr-close').disabled = applying;
    action.textContent = applying ? '更新中...' : retry ? '重试更新' : '同意更新';
  }

  async function apply(index, restoring) {
    const start = revision;
    const relPath = 'r' + index.release + '/catalog.json.gz';
    let response;
    try {
      response = await read(base + relPath);
    } catch {
      response = await read(repo + 'main/selector/' + relPath);
    }
    const catalog = await decodeCatalog(await response.arrayBuffer(), index);
    checkVersion(index, active, highest, await savedIndex());
    // 重开时仅在用户尚未开始选型的情况下恢复曾同意的版本。
    if (revision !== start || (restoring && edited)) throw Error('本地数据已变更，请重新检查');
    window.hkApplyRemoteSelectorData(catalog);
    active = highest = index;
    window.dispatchEvent(new CustomEvent('hik-public-catalog-applied', { detail: catalog }));
    pending = null;
    announced = index.release;
    try { localStorage.setItem(savedKey, JSON.stringify(index.envelope)); }
    catch { /* 禁用本地存储时仅本次生效。 */ }
  }

  function announce() {
    if (!pending || announced >= pending.release || document.hidden || dialog.open ||
        document.querySelector('#material-panel[open], .p3d-modal-open, .modal-overlay--open, #p3dImageLightbox:not(.p3d-hidden)')) return;
    announced = pending.release;
    dialog.showModal();
  }

  async function check(restore = false, forceApi = true) {
    if (busy || (retry && dialog.open)) return;
    pending = null;
    lastCheck = Date.now();
    setBusy(true);
    status('loading', '检查中...');
    try {
      const saved = await savedIndex();
      if (restore && saved && !edited && saved.release > (active?.release || 0)) {
        try { await apply(saved, true); }
        catch { /* 保留内置配单，仍允许通过最新清单手动重试。 */ }
      }
      const index = await latestIndex({ forceApi });
      checkVersion(index, saved, highest, active);
      highest = index;
      if (active?.release === index.release) {
        status('latest', 'R' + index.release + '（暂未发现新版）');
      } else {
        pending = index;
        status('update', 'R' + index.release);
        if (dialog.open) announced = index.release;
        else announce();
      }
    } catch (err) {
      status('err', '检查失败：' + err.message);
    } finally {
      setBusy(false);
    }
  }

  action.onclick = async () => {
    if (!pending || busy) return;
    applying = true;
    retry = false;
    setBusy(true);
    status('loading', '正在下载 R' + pending.release);
    try {
      await apply(pending, false);
    } catch (err) {
      retry = true;
      status('err', '更新失败：' + err.message);
      return;
    } finally {
      applying = false;
      setBusy(false);
    }
    status('latest', 'R' + active.release + '（已应用）');
    dialog.close();
    window.showToast('配单已更新至 R' + active.release, 'success');
  };
  dialog.addEventListener('cancel', event => {
    if (applying) event.preventDefault();
  });
  dialog.addEventListener('close', () => { retry = false; });
  byId('hk-remote-btn').onclick = () => {
    byId('devPanel').classList.add('hidden');
    dialog.showModal();
    check(false, true);
  };
  dialog.querySelector('.hkr-close').onclick = byId('hkrLater').onclick = () => dialog.close();
  function resume(forceApi = false) {
    if (document.hidden || busy) return;
    if (Date.now() - lastCheck >= refreshMs) check(false, forceApi);
    else announce();
  }
  window.addEventListener('online', () => { lastCheck = 0; resume(true); });
  window.addEventListener('focus', () => resume(false));
  document.addEventListener('visibilitychange', () => resume(false));
  // 即使检查弹窗保持打开，也要在缓存过期后自动刷新结果。
  setInterval(() => { if (!document.hidden) check(false, false); }, refreshMs);
  window.addEventListener('hik-camdb-ready', () => {
    const startCheck = () => setTimeout(() => check(true, true), 400);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(startCheck);
    else startCheck();
  }, { once: true });
})();
