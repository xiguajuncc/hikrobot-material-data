'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign, webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const runtime = readFileSync(require.resolve('../src/material-updater.js'), 'utf8');
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const config = {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    release: 2, updatedAt: '2026-01-01', endpoint: 'https://example.invalid/selector-updates/v1',
    readHeader: 'a'.repeat(64)
};

function pack(release, changes = {}) {
    const payload = JSON.stringify({
        channel: 'github', schema: 1, release, updatedAt: '2026-02-01',
        rows: [['数据类型', '分类', '型号', '版本', '物料编码', '描述'],
            ['相机', 'CH', 'M', 'V1', '123', '</script><script>alert(1)</script>']],
        cam: { CH: { models: { M: { versions: { V1: {
            res: '', pixel: '', mount: '', sensor: '', bf: ''
        } } } } } }, ...changes
    });
    return { payload, signature: sign('sha256', Buffer.from(payload),
        { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64') };
}

function mockDB(slots, quota) {
    function req(result) {
        const request = { result };
        queueMicrotask(() => request.onsuccess());
        return request;
    }
    return { open: () => req({
        transaction() {
            const changes = { ...slots };
            const tx = { objectStore: () => ({
                get: k => req(slots[k]),
                delete: k => delete changes[k],
                put: (v, k) => { changes[k] = v; }
            }), abort() { tx.aborted = true; } };
            setImmediate(() => {
                if (!tx.oncomplete) return;
                if (quota || tx.aborted) return tx.onabort();
                for (const key of Object.keys(slots)) delete slots[key];
                Object.assign(slots, changes);
                tx.oncomplete();
            });
            return tx;
        }
    }) };
}

async function boot({ slots, quota, settings, status = 204, online, live } = {}) {
    const nodes = {};
    const get = id => nodes[id] ??= { toggleAttribute() {} };
    get('material-config').textContent = JSON.stringify({ ...config, ...settings });
    get('embedded-data').textContent = 'var __INJECTED_VERSION__ = "V2.3";';
    const state = { calls: [], starts: [], reloads: 0, el: name => get('material-' + name) };
    function root(content) {
        return {
            querySelector: id => content[id.slice(1)],
            cloneNode: () => root(structuredClone(Object.fromEntries(
                Object.entries(content).map(([id, n]) => [id, { textContent: n.textContent }])))),
            get outerHTML() { return JSON.stringify(content); }
        };
    }
    class LocalURL extends URL {
        static createObjectURL(blob) { state.blob = blob; return 'blob:test'; }
    }
    const append = node => { nodes[node.id] = node; };
    const context = {
        document: {
            documentElement: root(nodes), getElementById: id => id === 'lpc-camera' ? null : get(id),
            querySelector: id => id === '.app-nav' ? { append } : get(id.slice(1)),
            body: { append }, createElement: () => ({ setAttribute() {}, toggleAttribute() {}, click() {} })
        },
        indexedDB: slots && mockDB(slots, quota),
        crypto: webcrypto, TextEncoder, atob, btoa, Blob, URL: LocalURL, AbortController,
        setTimeout: (...args) => setTimeout(...args).unref(), clearTimeout,
        location: { protocol: 'file:', reload: () => state.reloads++ },
        confirm: msg => { state.prompt = msg; return state.accept; },
        onload() { state.starts.push(this.__INJECTED_VERSION__); },
        async fetch(url, options) {
            assert.equal(state.starts.length, 1);
            state.calls.push({ url, options });
            return { status, ok: status === 200, json: () => online };
        }
    };
    get('csv-json-data').textContent = '[]';
    get('cam-data-raw').textContent = '{}';
    context.window = context;
    if (live) {
        context.addEventListener = (name, listener) => { state[name] = listener; };
        context.hkApplyRemoteSelectorData = data => {
            if (state.failRefresh) throw Error('refresh failed');
            state.applied = data.release;
        };
        context.showToast = msg => { state.toast = msg; };
    }
    runInNewContext(runtime, context);
    await context.onload();
    state.import = async pkg => {
        const file = state.el('file');
        file.files = [{ text: () => JSON.stringify(pkg) }];
        await file.onchange();
    };
    state.message = () => state.el('status').textContent;
    return state;
}

test('file startup verifies backup before starting app and uses active release in exact-path request', async () => {
    const slots = { current: { ...pack(8), signature: pack(7).signature }, previous: pack(5) };
    const s = await boot({ slots });
    assert.deepEqual(s.starts, ['R5']);
    assert.match(s.el('date').textContent, /备份/);
    const { url, options } = s.calls[0];
    assert.equal(url.href, config.endpoint + '?current=5');
    assert.equal(options.headers['X-Selector-Read'], config.readHeader);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    await s.import(pack(6));
    await s.el('install').onclick();
    assert.match(s.prompt, /配单/);
    assert.equal(s.reloads, 0);
    s.accept = true;
    await s.el('install').onclick();
    assert.equal(s.reloads, 1);
    assert.equal(JSON.parse(slots.previous.payload).release, 5);
    const next = await boot({ slots });
    assert.deepEqual(next.starts, ['R6']);
    next.accept = true;
    await next.el('restore').onclick();
    assert.deepEqual(slots, {});
    assert.deepEqual((await boot({ slots })).starts, ['R2']);
});

test('endpoint isolation and update service statuses', async () => {
    for (const settings of [{ endpoint: '' }, { readHeader: '' }, { endpoint: 'http://example.invalid' },
        { endpoint: config.endpoint + '?extra=1' }]) {
        assert.equal((await boot({ settings })).calls.length, 0);
    }
    for (const [status, expected] of [[204, /最新/], [403, /未授权/], [404, /暂无/], [409, /拒绝降级/]]) {
        const s = await boot({ status, settings: { endpoint: config.endpoint + '/other' } });
        assert.deepEqual(Object.keys(s.calls[0].options.headers), []);
        assert.match(s.message(), expected);
    }
});

test('invalid signatures, schemas, channels, malformed rows and camera mismatches never install', async () => {
    const s = await boot({ slots: { current: pack(1), previous: {} } });
    assert.deepEqual(s.starts, ['R2']);
    for (const pkg of [{ ...pack(3), payload: pack(4).payload }, pack(3, { channel: 'other' }),
        pack(3, { schema: 2 }), pack(3, { rows: [['物料编码'], [1]] }), pack(3, { cam: {} }), pack(3.5)]) {
        await s.import(pkg);
        assert.match(s.message(), /失败/);
    }
    await s.import(pack(1));
    assert.match(s.message(), /拒绝降级/);
    assert.equal(s.reloads, 0);
});

test('background check only offers an update and export contains safe standalone data without cache', async () => {
    const s = await boot({ status: 200, online: pack(9) });
    for (let i = 0; s.el('check').disabled && i < 100; i++)
        await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(s.prompt, undefined);
    assert.match(s.el('install').textContent, /导出新版/);
    await s.el('install').onclick();
    const page = JSON.parse((await s.blob.text()).split('\n')[1]);
    assert.equal(JSON.parse(page['material-config'].textContent).release, 9);
    assert.match(page['embedded-data'].textContent, /R9/);
    assert.doesNotMatch(page['csv-json-data'].textContent, /</);
    assert.deepEqual(JSON.parse(page['cam-data-raw'].textContent), JSON.parse(pack(9).payload).cam);
    assert.equal(s.reloads, 0);
});

test('quota failures and concurrent updates preserve the existing cache', async () => {
    for (const quota of [true, false]) {
        const slots = { current: pack(4) };
        const s = await boot({ slots, quota });
        await s.import(pack(5));
        if (!quota) slots.current = pack(6);
        s.accept = true;
        await s.el('install').onclick();
        assert.equal(s.reloads, 0);
        assert.equal(JSON.parse(slots.current.payload).release, quota ? 4 : 6);
        assert.match(s.message(), quota ? /写入失败/ : /其他页面/);
    }
});


test('unconfigured standalone build starts without networking or a signing key', async () => {
    const s = await boot({ settings: { release: 0, publicKey: '', endpoint: '' } });
    assert.equal(s.calls.length, 0);
    assert.equal(s.starts.length, 1);
    assert.match(s.message(), /未配置/);
    assert.equal(s.el('import').disabled, true);
});

test('two corrupt slots fall back to embedded data and undated releases show receipt date', async () => {
    const slots = { current: {}, previous: pack(7, { schema: 3 }) };
    const s = await boot({ slots });
    assert.deepEqual(s.starts, ['R2']);
    assert.match(s.el('date').textContent, /损坏/);
    await s.import(pack(8, { updatedAt: undefined }));
    s.accept = true;
    await s.el('install').onclick();
    const next = await boot({ slots });
    assert.deepEqual(next.starts, ['R8']);
    assert.match(next.el('date').textContent, /接收于/);
});

test('签名包安装刷新失败保留旧缓存，重试成功后自动关闭并同步版本', async () => {
    const slots = { current: pack(4) };
    const s = await boot({ slots, live: true });
    let closed = 0;
    s.el('panel').close = () => closed++;
    await s.import(pack(5));
    s.accept = true;
    s.failRefresh = true;
    await s.el('install').onclick();
    assert.equal(closed, 0);
    assert.match(s.message(), /重试/);
    assert.equal(JSON.parse(slots.current.payload).release, 4);
    s.failRefresh = false;
    await s.el('install').onclick();
    assert.equal(closed, 1);
    assert.equal(s.reloads, 0);
    assert.equal(s.applied, 5);
    assert.match(s.toast, /R5/);
    assert.match(s.el('version').textContent, /R5/);
    assert.match(s.el('entry').textContent, /R5/);
    assert.deepEqual((await boot({ slots })).starts, ['R5']);
});

test('公开配单已应用时同步数据管理并清除旧的安装按钮', async () => {
    const s = await boot({ slots: {}, live: true });
    await s.import(pack(5));
    s['hik-public-catalog-applied']({ detail: JSON.parse(pack(6).payload) });
    assert.equal(s.el('install').hidden, true);
    assert.match(s.el('entry').textContent, /R6/);
    await s.import(pack(5));
    assert.match(s.message(), /拒绝降级/);
});
