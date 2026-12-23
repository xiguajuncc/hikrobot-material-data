const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { loadMaterial } = require('../scripts/material-package');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const data = {
    schema: 1, channel: 'github', release: 42, updatedAt: '2026-01-01T00:00:00Z',
    rows: [['数据类型', '分类', '型号', '版本', '物料编码', '描述'],
        ['相机', 'C', 'M', '标配', '123', '</script><!--$&$$']],
    cam: { C: { models: { M: { versions: { 标配: { res: '', pixel: '', mount: '', sensor: '', bf: '' } } } } } }
};

function sign(overrides = {}) {
    const payload = JSON.stringify({ ...data, ...overrides }, null, 2);
    const signature = crypto.sign('sha256', Buffer.from(payload),
        { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
    return { payload, signature };
}

function fixture(t) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'material-build-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'latest.json.gz');
    const env = { MATERIAL_PACKAGE: file, MATERIAL_ENDPOINT: 'https://example.org/latest.json',
        MATERIAL_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
    const cn = path.join(dir, 'cn.html'), en = path.join(dir, 'en.html');
    function build(options) {
        const clean = { ...process.env };
        for (const key of Object.keys(clean)) if (/^MATERIAL_/i.test(key)) delete clean[key];
        return spawnSync(process.execPath, [path.resolve(__dirname, '../build.js'), cn, en],
            { env: { ...clean, ...options }, encoding: 'utf8' });
    }
    return { env, file, cn, en, build };
}

function block(html, id) {
    const start = html.indexOf('>', html.indexOf('id="' + id + '"')) + 1;
    return JSON.parse(html.slice(start, html.indexOf('</script>', start)));
}

test('无配置 R0 与正式 gzip 构建，英文输出一致，中文数据可安全往返', t => {
    const { env, file, cn, en, build } = fixture(t);
    let result = build({});
    assert.equal(result.status, 0, result.stderr);
    const dev = fs.readFileSync(cn, 'utf8');
    assert.deepEqual(block(dev, 'material-config'), { release: 0, endpoint: '', publicKey: '', updatedAt: '' });
    assert.ok(block(dev, 'csv-json-data').length > 100);
    const english = fs.readFileSync(en, 'utf8');
    assert.doesNotMatch(english, /id="material-(config|updater)"/);
    fs.writeFileSync(file, gzipSync(JSON.stringify(sign())));
    result = build(env);
    assert.equal(result.status, 0, result.stderr);
    const html = fs.readFileSync(cn, 'utf8');
    assert.equal(fs.readFileSync(en, 'utf8'), english);
    assert.deepEqual(block(html, 'csv-json-data'), data.rows);
    assert.deepEqual(block(html, 'cam-data-raw'), data.cam);
    assert.deepEqual(block(html, 'material-config'), { release: 42,
        endpoint: env.MATERIAL_ENDPOINT, publicKey: env.MATERIAL_PUBLIC_KEY, updatedAt: data.updatedAt });
    assert.match(html, /var __INJECTED_VERSION__ = "R42";/);
    assert.ok(html.indexOf('id="material-updater"') > html.indexOf('id="material-config"'));
    assert.ok(html.indexOf('id="material-updater"') < html.lastIndexOf('</body>'));
});

test('JSON 原文验签，错误包阻断构建且不回退 CSV', t => {
    const { env, file, cn, en, build } = fixture(t);
    const pkg = sign();
    fs.writeFileSync(file, JSON.stringify(pkg));
    assert.deepEqual(loadMaterial(env).rows, data.rows);
    assert.throws(() => loadMaterial({ MATERIAL_PACKAGE: file }));
    assert.throws(() => loadMaterial({ ...env, MATERIAL_READ_HEADER: 'a'.repeat(64) }));
    const dedicated = { ...env, MATERIAL_ENDPOINT: 'https://example.org/selector-updates/v1' };
    assert.throws(() => loadMaterial({ ...dedicated, MATERIAL_READ_HEADER: 'bad' }));
    assert.equal(loadMaterial({ ...dedicated, MATERIAL_READ_HEADER: 'a'.repeat(64) }).config.readHeader, 'a'.repeat(64));
    for (const changes of [{ schema: 2 }, { channel: 'local' }, { release: 0 }, { release: 1.5 },
        { cam: {} }, { rows: [[]] }]) {
        fs.writeFileSync(file, JSON.stringify(sign(changes)));
        assert.throws(() => loadMaterial(env));
    }
    fs.writeFileSync(file, JSON.stringify({ ...pkg, payload: pkg.payload + ' ' }));
    const result = build(env);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /签名无效/);
    assert.ok(!fs.existsSync(cn) && !fs.existsSync(en));
});
