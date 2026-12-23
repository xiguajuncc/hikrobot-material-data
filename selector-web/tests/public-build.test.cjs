const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPublicMaterial, verifyOutput } = require('../scripts/build-public.cjs');
const { validateTables } = require('../scripts/material-package');
const [oldIndex, currentIndex] = require('./fixtures/public-index.json');

const repo = 'https://raw.githubusercontent.com/xiguajuncc/hikrobot-material-data/';
const apiLatest = 'https://api.github.com/repos/xiguajuncc/hikrobot-material-data/contents/selector/latest.json?ref=main';
const apiBody = envelope => Response.json({
    encoding: 'base64',
    content: Buffer.from(JSON.stringify(envelope)).toString('base64')
});

function mockPublic(t, first, second, apiResponse, packageResponse) {
    const requests = [];
    t.mock.method(global, 'fetch', async (url, options) => {
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'error');
        assert.equal(options.cache, 'no-store');
        assert.equal(options.headers, undefined);
        requests.push(url.split('?')[0]);
        const item = [first, second, apiResponse, packageResponse][requests.length - 1];
        return item instanceof Response ? item : Response.json(item);
    });
    return requests;
}

test('公开构建匿名选择较高已签名版本（含 API 及时发现新版），文件损坏时中止', async t => {
    const requests = mockPublic(t, oldIndex, oldIndex, apiBody(currentIndex), new Response('broken'));
    await assert.rejects(loadPublicMaterial(), /Git blob ID 不一致/);
    assert.deepEqual(requests, [
        repo + 'refs/heads/main/selector/latest.json',
        repo + 'main/selector/latest.json',
        apiLatest.split('?')[0],
        repo + 'refs/heads/main/selector/r' + JSON.parse(currentIndex.payload).release + '/catalog.json.gz'
    ]);
});

test('公开构建遇到 API 限流时自动降级到双 Raw 响应', async t => {
    const requests = mockPublic(t, oldIndex, currentIndex, new Response(null, { status: 403 }), new Response('broken'));
    await assert.rejects(loadPublicMaterial(), /Git blob ID 不一致/);
    assert.equal(requests.length, 4);
});

test('清单原文被修改时不下载，不使用旧版本', async t => {
    const requests = mockPublic(t, oldIndex, { ...currentIndex, payload: currentIndex.payload + ' ' }, new Response(null, { status: 403 }));
    await assert.rejects(loadPublicMaterial(), /签名无效/);
    assert.equal(requests.length, 3);
});

test('公开库 API 清单被篡改时中止构建', async t => {
    const tampered = { ...currentIndex, payload: currentIndex.payload + ' ' };
    const requests = mockPublic(t, oldIndex, oldIndex, apiBody(tampered));
    await assert.rejects(loadPublicMaterial(), /签名无效/);
    assert.equal(requests.length, 3);
});

test('任一 Raw 清单读取失败即终止正式构建', async t => {
    const requests = mockPublic(t, new Response(null, { status: 403 }), oldIndex, apiBody(currentIndex));
    await assert.rejects(loadPublicMaterial(), /HTTP 403/);
    assert.equal(requests.length, 3);
});

test('最新包缺失时不退回旧包或本地 CSV', async t => {
    const requests = mockPublic(t, currentIndex, oldIndex, apiBody(currentIndex), new Response(null, { status: 404 }));
    await assert.rejects(loadPublicMaterial(), /HTTP 404/);
    assert.equal(requests.length, 4);
});

test('相机参数与表格须逐项相符，中文成品回读须与验签内容一致', () => {
    const rows = [['数据类型', '分类', '型号', '版本', '物料编码', '分辨率'], ['相机', 'C', 'M', 'V', '1', '1024']];
    const cam = { C: { models: { M: { versions: { V: { res: '1024', pixel: '', mount: '', sensor: '', bf: '' } } } } } };
    validateTables(rows, cam);
    const config = { release: 45, publicKey: '', endpoint: '', updatedAt: '' };
    const material = { rows, cam, config };
    const block = (id, data) => '<script id="' + id + '">' + JSON.stringify(data) + '</script>';
    const en = block('csv-json-data', rows);
    const cn = en + block('cam-data-raw', cam) + block('material-config', config) +
        'var __INJECTED_VERSION__ = "R45"; id="hk-remote-dlg" hik-public-catalog-applied';
    verifyOutput(cn, en, material);
    assert.throws(() => verifyOutput(cn.replace('R45', 'R0'), en, material), /版本/);
    assert.throws(() => verifyOutput(cn, cn, material), /英文/);
    rows[1][5] = '2048';
    assert.throws(() => validateTables(rows, cam), /不一致/);
    assert.throws(() => verifyOutput(cn, en, material), /回读不一致/);
});
