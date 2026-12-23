// Appended to the Chinese build before the load event.
(() => {
    'use strict';
    const byId = id => document.getElementById(id);
    const config = JSON.parse(byId('material-config').textContent);
    const start = window.onload;
    // Preserve clean markup before dropdowns, BOMs and dialogs are populated (captured lazily at onload before mutations).
    let template = null;
    function ensureTemplate() {
        if (!template) template = document.documentElement.cloneNode(true);
        return template;
    }
    const encode = value => JSON.stringify(value).replace(/</g, '\\u003c');
    const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const isText = value => typeof value === 'string';
    const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const version = value => Number.isSafeInteger(value) && value >= 0;
    let db, snapshot, saved, pending;
    let active = config;
    const label = () => active.release ? 'R' + active.release : (window.__INJECTED_VERSION__ || '内嵌版');
    let source = '内嵌版';

    // Match the publisher's first-row-per-version camera index, regardless of key order.
    function matchesCameraIndex(rows, cam) {
        const fields = { res: '分辨率', pixel: '像元', mount: '镜头接口', sensor: 'Sensor型号', bf: '法兰后焦' };
        const expected = Object.create(null);
        for (const row of rows.slice(1)) {
            const get = name => row[rows[0].indexOf(name)] ?? '';
            if (get('数据类型') !== '相机') continue;
            const keys = ['分类', '型号', '版本'].map(get);
            if (keys.some(key => Object.hasOwn(Object.prototype, key))) return false;
            const group = expected[keys[0]] ??= { models: Object.create(null) };
            const model = group.models[keys[1]] ??= { versions: Object.create(null) };
            model.versions[keys[2]] ??= Object.fromEntries(
                Object.entries(fields).map(([k, column]) => [k, get(column).trim()]));
        }
        function same(a, b) {
            return isText(a) ? a === b : record(b) && Object.keys(a).length === Object.keys(b).length &&
                Object.keys(a).every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
        }
        return Object.keys(expected).length && same(expected, cam);
    }

    async function verify(pkg) {
        if (!record(pkg) || !isText(pkg.payload) || !isText(pkg.signature)) throw Error();
        const key = await crypto.subtle.importKey('spki', bytes(config.publicKey),
            { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        const signature = bytes(pkg.signature);
        if (signature.length !== 64 || btoa(atob(pkg.signature)) !== pkg.signature || !await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' }, key, signature, new TextEncoder().encode(pkg.payload)
        )) throw Error();

        const data = JSON.parse(pkg.payload);
        const { rows, cam } = data;
        if (data.channel !== 'github' || data.schema !== 1 || !version(data.release) ||
            !Array.isArray(rows) || rows.length < 2 || !Array.isArray(rows[0]) ||
            !rows.every(row => Array.isArray(row) && row.length === rows[0].length && row.every(isText)) ||
            !['数据类型', '分类', '型号', '版本', '物料编码'].every(name => rows[0].includes(name)) ||
            data.release < 1 || (data.updatedAt !== undefined && !isText(data.updatedAt)) ||
            new Set(rows[0]).size !== rows[0].length || !matchesCameraIndex(rows, cam)) throw Error();
        return data;
    }

    function inject(root, data) {
        root.querySelector('#csv-json-data').textContent = encode(data.rows);
        root.querySelector('#cam-data-raw').textContent = encode(data.cam);
    }

    function download(data) {
        const page = ensureTemplate().cloneNode(true);
        if (typeof page.querySelectorAll === 'function') {
            page.querySelectorAll('[data-hk-runtime-injected]').forEach(node => node.remove());
        }
        if (data !== config) {
            inject(page, data);
            page.querySelector('#material-config').textContent = encode({
                ...config, release: data.release, updatedAt: dateOf(data), receivedAt: data.receivedAt
            });
        }
        const script = page.querySelector('#embedded-data');
        if (script && data.release) script.textContent = script.textContent.replace(
            /var __INJECTED_VERSION__ = "[^"]*";/, 'var __INJECTED_VERSION__ = "R' + data.release + '";');
        const link = document.createElement('a');
        link.download = 'Hikrobot_选型工具_V2.4_R' + data.release + '.html';
        link.href = URL.createObjectURL(new Blob(['<!DOCTYPE html>\n', page.outerHTML],
            { type: 'text/html;charset=utf-8' }));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }

    function request(req) {
        return new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = req.onblocked = () => reject(Error());
        });
    }

    async function readCache() {
        const open = indexedDB.open('hik-official-v1-' + config.publicKey.slice(-20), 1);
        open.onupgradeneeded = () => open.result.createObjectStore('versions');
        const connection = await request(open);
        connection.onversionchange = () => connection.close();
        const store = connection.transaction('versions').objectStore('versions');
        const [current, previous] = await Promise.all(['current', 'previous'].map(k => request(store.get(k))));
        const result = { connection, current };
        for (const pkg of [current, previous]) {
            if (pkg === undefined) continue;
            try {
                const data = await verify(pkg);
                if (data.release > config.release) {
                    data.receivedAt = pkg.receivedAt;
                    Object.assign(result, { pkg, data });
                }
                break;
            } catch {
                result.damaged = true;
            }
        }
        return result;
    }

    // A concurrent tab may have installed a newer release since our startup.
    function commit(pkg) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction('versions', 'readwrite');
            const store = tx.objectStore('versions');
            const old = store.get('current');
            let conflict = false;
            tx.oncomplete = () => resolve(true);
            tx.onabort = () => conflict ? resolve(false) : reject(tx.error);
            old.onsuccess = () => {
                if (old.result?.payload !== snapshot?.payload || old.result?.signature !== snapshot?.signature) {
                    conflict = true;
                    tx.abort();
                    return;
                }
                if (pkg && saved) store.put(saved, 'previous');
                else store.delete('previous');
                if (pkg) store.put(pkg, 'current');
                else store.delete('current');
            };
        });
    }

    function dateOf(data) {
        const date = data.updatedAt || data.publishedAt || data.createdAt;
        return isText(date) ? date.slice(0, 10) : '';
    }

    function endpoint() {
        if (!config.endpoint) return;
        const url = new URL(config.endpoint);
        if (url.protocol !== 'https:' || url.username || url.password) throw Error();
        const headers = {};
        if (url.pathname === '/selector-updates/v1') {
            if (config.endpoint !== url.origin + url.pathname || !isText(config.readHeader) || !config.readHeader.trim()) return;
            url.searchParams.set('current', String(active.release));
            headers['X-Selector-Read'] = config.readHeader;
        }
        return { url, headers };
    }

    function mount() {
        const entry = document.createElement('button');
        entry.id = 'material-entry';
        entry.type = 'button';
        entry.setAttribute('aria-haspopup', 'dialog');
        const panel = document.createElement('dialog');
        panel.id = 'material-panel';
        panel.setAttribute('aria-labelledby', 'material-title');
        panel.innerHTML = `
<style>
#material-entry{font-family:inherit;font-size:13px;background:#ffffff12;color:#fff;border:1px solid #ffffff40;border-radius:6px;padding:5px 12px;white-space:nowrap;cursor:pointer}
#material-entry:hover,#material-entry[data-new]{background:#fff;color:#173755}
#material-entry[data-new]::before{content:'';display:inline-block;width:7px;height:7px;background:#ff7024;margin-right:7px;border-radius:50%}
#material-panel{width:min(384px,92vw);box-sizing:border-box;margin:auto;padding:22px;border:0;border-radius:12px;background:white;color:#1e293b;box-shadow:0 18px 64px #071d3830;font:14px/1.6 "Microsoft YaHei",sans-serif}
#material-panel::backdrop{background:#0c1d3566}
#material-panel header,#material-panel section{display:flex;align-items:center;justify-content:space-between;gap:8px}
#material-panel header{font-size:18px;font-weight:600;margin-bottom:16px}
#material-panel small{display:block;color:#607186;font-size:13px;margin-top:4px}
#material-panel p{margin:16px 0;background:#f0f6fc;color:#23578a;padding:10px 12px;border-radius:6px;font-size:13px}
#material-panel button{cursor:pointer;padding:7px 10px;font:inherit;font-size:13px;color:inherit;border:1px solid #d5dce5;background:white;border-radius:5px}
#material-panel button:hover{border-color:#357ac4;color:#1468ba}
#material-panel button:disabled{opacity:.5;cursor:default}
#material-panel #material-install{background:#156bc1;color:white;width:100%;margin-bottom:12px}
#material-panel #material-close,#material-panel #material-restore{border:0;color:#607186;padding:0 4px}
#material-panel #material-close{font-size:22px}
#material-panel #material-restore{margin-top:16px}
#material-panel [hidden]{display:none}
</style>
<header><span id="material-title">数据管理</span><button id="material-close" aria-label="关闭">×</button></header>
<strong id="material-version"></strong>
<small id="material-date"></small>
<p id="material-status" role="status"></p>
<button id="material-install" hidden></button>
<section>
<button id="material-check">检查更新</button>
<button id="material-import">导入签名包</button>
<button id="material-export">导出 HTML</button>
</section>
<input hidden type="file" accept=".json,application/json" id="material-file">
<button id="material-restore">恢复内嵌版</button>`;
        (document.querySelector('.app-nav') || document.body).append(entry);
        document.body.append(panel);
        const el = name => byId('material-' + name);
        const check = el('check'), install = el('install'), file = el('file');
        const restore = el('restore'), choose = el('import');
        const report = message => { el('status').textContent = message; };
        function refreshPanel() {
            entry.textContent = '数据管理 · ' + label();
            entry.toggleAttribute('data-new', false);
            el('version').textContent = '程序 V2.4　·　数据 ' + label();
            const received = isText(active.receivedAt) && active.receivedAt.slice(0, 10);
            const date = dateOf(active) || (received ? '接收于 ' + received : '发布日期未知');
            el('date').textContent = source + '　·　' + date;
            restore.hidden = !db || (active === config && !source.includes('损坏'));
            install.hidden = true;
        }
        refreshPanel();
        entry.onclick = () => panel.showModal();
        el('close').onclick = () => panel.close();
        el('export').onclick = () => download(active);

        const canRefresh = typeof window.hkApplyRemoteSelectorData === 'function';
        if (canRefresh) {
            // 公开配单已通过验签并应用，顶栏、版本比较与导出应同步到当前页面。
            window.addEventListener('hik-public-catalog-applied', ({ detail }) => {
                active = detail;
                source = '公开配单';
                pending = null;
                refreshPanel();
                restore.hidden = true;
                report('已更新至 ' + label());
            });
        }
        if (!config.publicKey && canRefresh) {
            choose.disabled = true;
            report('可检查公开配单更新，也可导出当前数据。');
            check.onclick = () => {
                panel.close();
                byId('hk-remote-btn').click();
            };
            return;
        }
        choose.onclick = () => file.click();

        function busy(value) {
            for (const button of [check, install, choose, restore]) button.disabled = value;
        }

        async function inspect(pkg) {
            const data = await verify(pkg);
            if (data.release <= active.release) {
                report(data.release === active.release ? '已是当前版本' : '版本较旧，已拒绝降级');
                return;
            }
            if (pending && pending.data.release > data.release) {
                report('已有更高版本待更新');
                return;
            }
            data.receivedAt = new Date().toLocaleDateString('sv-SE');
            pending = { data, pkg: { payload: pkg.payload, signature: pkg.signature, receivedAt: data.receivedAt } };
            entry.toggleAttribute('data-new', true);
            entry.textContent = '数据管理 · 有更新';
            install.hidden = false;
            install.textContent = (db ? '更新至 R' : '导出新版 HTML · R') + data.release;
            report('签名已验证' + (dateOf(data) ? ' · ' + dateOf(data) : '') +
                (db ? (canRefresh ? '，可直接更新当前页面' : '，请先保存配单') : '，请打开导出的文件使用新版'));
        }

        async function change(update) {
            if (update && !db) return download(pending.data);
            const action = update ? '更新至 R' + pending.data.release : '清除本地更新并恢复内嵌版 R' + config.release;
            const refresh = update && canRefresh;
            const prompt = refresh ? '？将按新版数据重新匹配当前选型。' : '？页面将重新加载，未保存的配单会丢失。请先保存配单。';
            if (!confirm(action + prompt)) return;
            busy(true);
            try {
                if (!await commit(update ? pending.pkg : null)) {
                    report('其他页面已更改缓存，请保存配单后刷新');
                    return;
                }
                if (!refresh) return location.reload();
                snapshot = pending.pkg;
                try {
                    window.hkApplyRemoteSelectorData(pending.data);
                } catch {
                    // 当前页面已回滚，恢复先前缓存，不覆盖并发写入。
                    if (await commit(saved)) snapshot = saved;
                    report('页面刷新失败，已保留当前配单，请重试');
                    return;
                }
                saved = pending.pkg;
                active = pending.data;
                source = '本地缓存';
                pending = null;
                refreshPanel();
                report('已更新至 ' + label());
                panel.close();
                window.showToast('配单已更新至 ' + label(), 'success');
            } catch {
                report('缓存写入失败，当前数据未变' + (update ? '，可导出新版使用' : ''));
                if (update) {
                    db = null;
                    restore.hidden = true;
                    install.textContent = '导出新版 HTML · R' + pending.data.release;
                }
            } finally {
                busy(false);
            }
        }
        install.onclick = () => change(true);
        restore.onclick = () => change(false);
        file.onchange = async () => {
            const selected = file.files[0];
            if (!selected) return;
            busy(true);
            try {
                await inspect(JSON.parse(await selected.text()));
            } catch {
                report('更新包格式或签名校验失败，保留当前数据');
            } finally {
                file.value = '';
                busy(false);
            }
        };

        check.onclick = async () => {
            let target;
            try { target = endpoint(); }
            catch { return report('更新地址无效，仅支持 HTTPS'); }
            if (!target) return report('在线更新未配置，可导入签名包');
            busy(true);
            report('正在检查更新…');
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 7000);
            try {
                const response = await fetch(target.url, {
                    headers: target.headers, credentials: 'omit', referrerPolicy: 'no-referrer',
                    cache: 'no-store', redirect: 'error', signal: controller.signal
                });
                const status = {
                    204: '已是最新版', 403: '在线更新未授权',
                    404: '暂无已发布数据', 409: '当前版本较新，已拒绝降级'
                }[response.status];
                if (status) return report(status);
                if (!response.ok) return report('检查失败，继续使用当前数据');
                try { await inspect(await response.json()); }
                catch { report('更新包格式或签名校验失败，保留当前数据'); }
            } catch {
                report('无法连接更新服务，可离线使用');
            } finally {
                clearTimeout(timer);
                busy(false);
            }
        };
        if (!window.crypto?.subtle || !config.publicKey) {
            check.disabled = choose.disabled = true;
            report(config.publicKey ? '签名验证不可用，继续使用内嵌版' : '更新未配置，继续使用内嵌版');
        } else {
            check.onclick();
        }
    }

    const cache = config.publicKey && window.crypto?.subtle ? readCache().catch(() => null) : null;
    window.onload = async function (event) {
        ensureTemplate();
        let timer;
        try {
            const result = await Promise.race([cache, new Promise(resolve => {
                timer = setTimeout(() => resolve(null), 1500);
            })]);
            if (!result) throw Error();
            db = result.connection;
            snapshot = result.current;
            saved = result.pkg;
            if (result.data) {
                active = result.data;
                inject(document, active);
                window.__hkCamDataCache = null;
                source = result.damaged ? '缓存损坏，使用备份' : '本地缓存';
                // The lens calculator populates this list earlier, at DOMContentLoaded.
                const select = byId('lpc-camera');
                if (select) {
                    select.options.length = 1;
                    const models = new Set(Object.values(active.cam).flatMap(group => Object.keys(group.models)));
                    for (const model of models) {
                        if (!/^(CIS|2\.5D套包|CI003|MV-CM|MV-MSZ|MV-MZS|MV-CIS|MV-CI003)/.test(model))
                            select.add(new Option(model, model));
                    }
                }
            } else if (result.damaged) source = '缓存损坏，使用内嵌版';
        } catch {
            source = config.publicKey ? '缓存不可用，使用内嵌版' : '开发版，使用内嵌数据';
        } finally {
            clearTimeout(timer);
            window.__INJECTED_VERSION__ = label();
            start.call(window, event);
        }
        mount();
    };
})();
