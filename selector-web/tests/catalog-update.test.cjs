const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { verifyIndex, checkVersion, decodeCatalog, latestIndex, resetApiState } = require('../src/catalog-update.js');
const { matchAccessoryTags, isCameraExcluded } = require('../src/tag-matcher.js');

// 公开库已发布的方案 A 签名清单。离线测试只需公钥。
const [published, nextPublished] = require('./fixtures/public-index.json');
const apiBody = envelope => Response.json({
    encoding: 'base64',
    content: Buffer.from(JSON.stringify(envelope)).toString('base64')
});

test('只接受方案 A 签署的原始清单', async () => {
    const index = await verifyIndex(published);
    assert.equal(index.release, 20);
    assert.equal(index.rows, 3971);
    await assert.rejects(verifyIndex({ ...published, payload: published.payload + ' ' }), /签名无效/);
    await assert.rejects(verifyIndex({ payload: published.payload }), /不完整/);
});

test('禁止降级与同版本摘要冲突', () => {
    const known = { release: 20, sha256: 'a' };
    assert.throws(() => checkVersion({ release: 19 }, null, known), /旧版本/);
    assert.throws(() => checkVersion({ ...known, sha256: 'b' }, known), /冲突/);
    checkVersion(known, known);
    checkVersion({ release: 21 }, known);
});

test('验证解压后的摘要、行列结构及镜头参数索引', async () => {
    const fields = ['数据类型', '分类', '型号', '版本', '物料编码', '相机标签', '匹配标签', '管理记录ID'];
    const header = fields.concat(Array.from({ length: 39 }, (_, i) => '字段' + i));
    const rows = [header, ['相机', 'CH', 'M', '标配', '123', '', '', '0', ...Array(39).fill('')]];
    const cam = { CH: { models: { M: { versions: { 标配: {} } } } } };
    const catalog = { format: 'selector-public-1', release: 20, rows, cam };
    const raw = Buffer.from(JSON.stringify(catalog));
    const hash = data => createHash('sha256').update(data).digest('hex');
    const index = { release: 20, rows: 1, sha256: hash(raw) };
    const zipped = Uint8Array.from(gzipSync(raw)).buffer;
    assert.deepEqual(await decodeCatalog(zipped, index), { release: 20, rows, cam });
    await assert.rejects(decodeCatalog(zipped, { ...index, sha256: hash(new Uint8Array(zipped)) }), /校验失败/);
    await assert.rejects(decodeCatalog(zipped, { ...index, rows: 2 }), /格式异常/);
    await assert.rejects(decodeCatalog(zipped, { ...index, release: 21 }), /格式异常/);
    const bad = Buffer.from(JSON.stringify({ ...catalog, cam: {} }));
    await assert.rejects(decodeCatalog(Uint8Array.from(bad).buffer, { ...index, sha256: hash(bad) }), /不一致/);
});

test('R20 采集卡排除优先于标签，0 也是有效记录 ID', () => {
    const card = { 型号: 'MV-GT1104P', 匹配标签: '10GigE-FG', 排除相机记录ID: '644;679' };
    const match = id => matchAccessoryTags(card, ['10GigE-FG'], {}, { 管理记录ID: id });
    for (const id of ['644', '679']) {
        assert.equal(match(id).visible, false);
        assert.equal(match(id).reason, 'excluded');
    }
    assert.equal(match('64').visible, true);
    assert.equal(match(undefined).visible, true);
    assert.equal(isCameraExcluded({ 排除相机记录ID: '1; 0' }, { 管理记录ID: 0 }), true);
    assert.equal(isCameraExcluded({ 排除相机记录ID: 0 }, { 管理记录ID: '0' }), true);
});

test('同一个 main 清单存在不同边缘缓存时，选择验签通过的较高版本（含公开库 API 及时发现与限流降级）', async t => {
    const base = 'https://raw.githubusercontent.com/xiguajuncc/hikrobot-material-data/';
    const api = 'https://api.github.com/repos/xiguajuncc/hikrobot-material-data/contents/selector/latest.json';
    const requests = [];
    let responses;
    t.mock.method(global, 'fetch', async (url, options) => {
        requests.push(url.split('?')[0]);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.cache, 'no-store');
        assert.equal(options.redirect, 'error');
        const item = responses.shift();
        if (!item) throw Error('连接失败');
        return item instanceof Response ? item : Response.json(item);
    });

    for (const triple of [
        [published, nextPublished, new Response(null, { status: 403 })],
        [nextPublished, published, null],
        [null, nextPublished, new Response(null, { status: 429 })],
        [published, published, apiBody(nextPublished)]
    ]) {
        resetApiState();
        responses = triple;
        const index = await latestIndex();
        assert.equal(index.release, 21);
        assert.deepEqual(requests.splice(0), [
            base + 'refs/heads/main/selector/latest.json',
            base + 'main/selector/latest.json',
            api
        ]);
    }

    // API 遇 403 限流后进入退避期，后续检查仅走 Raw 而不重复打 API
    resetApiState();
    responses = [published, published, new Response(null, { status: 403, headers: { 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) } })];
    assert.equal((await latestIndex()).release, 20);
    requests.splice(0);
    responses = [published, nextPublished];
    assert.equal((await latestIndex()).release, 21);
    assert.deepEqual(requests.splice(0), [
        base + 'refs/heads/main/selector/latest.json',
        base + 'main/selector/latest.json'
    ]);

    // 后台定时轮询（forceApi: false）在冷却期内不重复请求 API
    resetApiState();
    responses = [published, published, apiBody(published)];
    assert.equal((await latestIndex({ forceApi: true })).release, 20);
    requests.splice(0);
    responses = [published, published];
    assert.equal((await latestIndex({ forceApi: false })).release, 20);
    assert.deepEqual(requests.splice(0), [
        base + 'refs/heads/main/selector/latest.json',
        base + 'main/selector/latest.json'
    ]);

    // 任一响应（含 API）被篡改时拒绝
    resetApiState();
    responses = [published, { ...nextPublished, payload: nextPublished.payload + ' ' }, apiBody(published)];
    await assert.rejects(latestIndex(), /签名无效/);
    resetApiState();
    responses = [published, published, apiBody({ ...nextPublished, payload: nextPublished.payload + ' ' })];
    await assert.rejects(latestIndex(), /签名无效/);
    resetApiState();
    responses = [null, null, null];
    await assert.rejects(latestIndex(), /连接失败/);
});

test('同一页面先收到旧缓存，复查可发现随后发布的签名更新', async t => {
    resetApiState();
    let envelope = published;
    t.mock.method(global, 'fetch', async url =>
        url.startsWith('https://api.github.com/') ? apiBody(envelope) : Response.json(envelope));
    const initial = await latestIndex();
    envelope = nextPublished;
    const next = await latestIndex();
    assert.ok(next.release > initial.release);
    checkVersion(next, initial);
    assert.throws(() => checkVersion(initial, next), /旧版本/);
});
