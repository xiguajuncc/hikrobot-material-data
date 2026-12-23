const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { parseCSV, rowsToObjects } = require('../src/csv-parser.js');
const { formatCSV, run } = require('../scripts/ch-io-pilot.js');
const { readParameters, selectProducts } = require('../scripts/collect-ch-io-web.js');

const model = 'MV-CH120-40XM-M58S-NN';
const readRows = file => parseCSV(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const columns = ['数据类型', '分类', '型号', '版本', '物料编码', '相机标签', '匹配标签'];
const writePages = (file, pages) => fs.writeFileSync(file, JSON.stringify({ capturedAt: '2026-12-01', pages }));

test('CH IO pilot corrects seeded cable and adapter tags and respects the supplied BOM', t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-io-pilot-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const input = path.join(folder, 'input.csv');
    const pagesFile = path.join(folder, 'pages.json');
    const rows = [
        columns,
        ['相机', 'CH系列CXP-6', model, '标配', 'CH01', '12pinCable;24V1A-12pin', ''],
        ['相机', 'CH系列万兆网', 'MV-CH050-90TC-C-NF', '标配', 'CH02', '6pinCable', ''],
        ['相机', 'CH系列CXP-6', 'MV-CH1510-10XC-M72-NF', '标配', 'CH03', '', ''],
        ['相机', 'CH系列CXP-12', 'MV-CH050-90Y1M-NN V2', '标配', 'CH04', '6pinCable', ''],
        ['配件', '电源IO线', 'MV-ACP-H12p', '', 'IO01', '', '12pinCable'],
        ['配件', '电源IO线', 'MV-ACP-H6p', '', 'IO02', '', '6pinCable'],
        ['配件', '电源适配器', 'MV-ACP-H12P-ADP24V1A-ST-4m', '', '310101863', '', '24V1A-12pin']
    ];
    const tagColumn = columns.indexOf('相机标签');
    const [, camera, adapterCamera] = rows;
    const correct = camera[tagColumn];
    camera[tagColumn] = correct.replace('12pinCable', '6pinCable');
    const correctAdapterTags = adapterCamera[tagColumn];
    adapterCamera[tagColumn] += ';24V1A-12pin';
    fs.writeFileSync(input, formatCSV(rows));
    writePages(pagesFile, [
        { id: 12035, model, io: ['12-pin P10'], power: [] },
        { id: 13495, model: 'MV-CH050-90TC-C-NF', io: ['6-pin P7'], power: [] },
        { id: 7912, model: 'MV-CH1510-10XC-M72-NF', io: ['12-pin P10'], power: [] },
        { id: 12696, model: 'MV-CH050-90Y1M-NN', io: ['6-pin P7'], power: [] }
    ]);

    const result = run({ baseline: input, output: folder, pagesFile });
    assert.equal(result.covered, 4);
    assert.equal(result.summary['候选变更'], 2);
    camera[tagColumn] = correct;
    adapterCamera[tagColumn] = correctAdapterTags;
    assert.deepEqual(readRows(result.candidatePath), rows);

    const audit = rowsToObjects(readRows(path.join(folder, 'CH系列_核对明细.csv')));
    const changed = audit.find(row => row['型号'] === model);
    assert.match(changed['新增可选配件'], /电源IO线 \/ MV-ACP-H12p/);
    assert.match(changed['移除可选配件'], /电源IO线 \/ MV-ACP-H6p/);
    const suspect = audit.find(row => row['型号'] === 'MV-CH050-90TC-C-NF' && row['版本'] === '标配');
    assert.equal(suspect['状态'], '候选变更');
    assert.match(suspect['官网单品页'], /id=13495$/);
    assert.match(suspect['移除可选配件'], /MV-ACP-H12P-ADP24V1A-ST-4m \/ 310101863/);
    assert.equal(suspect['新增可选配件'], '');
    const bundled = audit.find(row => row['型号'] === 'MV-CH1510-10XC-M72-NF');
    assert.equal(bundled['状态'], '随 BOM 提供');
    assert.equal(bundled['当前标签'], bundled['候选标签']);
    const versioned = audit.find(row => row['型号'] === 'MV-CH050-90Y1M-NN V2');
    assert.equal(versioned['网页型号'], 'MV-CH050-90Y1M-NN');
    assert.match(versioned['官网单品页'], /id=12696$/);
});

test('CH IO pilot flags conflicting page parameters and requires the complete model', t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-io-web-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const pagesFile = path.join(folder, 'pages.json');
    const baseline = path.join(folder, 'input.csv');
    fs.writeFileSync(baseline, formatCSV([columns, ['相机', 'CH系列CXP-6', model, '标配', 'CH01', '12pinCable', '']]));
    for (const [pageModel, io, reason] of [
        [`${model} V4`, ['12-pin P10'], /未采集到对应型号/],
        [model, ['12-pin P10 或 8-pin M12 接头'], /唯一受支持的电源 I\/O 接头/],
        [model, ['6-pin Hirose', '12-pin P10'], /唯一受支持的电源 I\/O 接头/],
        [model, ['6-pin connector'], /唯一受支持的电源 I\/O 接头/],
        [model, ['12-pin P10 接头'], /^$/],
    ]) {
        writePages(pagesFile, [{ id: 12035, model: pageModel, io, power: ['12 ~ 24 VDC'] }]);
        const result = run({ baseline, output: folder, pagesFile });
        assert.equal(result.summary['候选变更'], 0);
        assert.deepEqual(fs.readFileSync(result.candidatePath), fs.readFileSync(baseline));
        const audit = rowsToObjects(readRows(path.join(folder, 'CH系列_核对明细.csv')));
        const checked = audit.find(row => row['型号'] === model);
        assert.match(checked['原因'], reason);
        assert.equal(checked['官网单品页'].endsWith('id=12035'), pageModel === model);
    }
});

test('CS IO pilot uses the published 6-pin Hirose value and preserves the original wording', t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-io-web-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const baseline = path.join(folder, 'input.csv');
    const pagesFile = path.join(folder, 'pages.json');
    const models = ['MV-CS060-10GC', 'MV-CS060-10GM'];
    fs.writeFileSync(baseline, formatCSV([columns,
        ['相机', 'CS系列网口', models[0], '标配', 'CS01', '6pinCable', ''],
        ['相机', 'CS系列网口', `${models[1]} V2`, '中性', 'CS02', '6pinCable', '']
    ]));
    writePages(pagesFile, models.map((model, index) => ({ id: index + 1, model, io: ['6-pin Hirose connector'], power: [] })));
    const result = run({ baseline, output: folder, series: 'CS', pagesFile });
    const audit = rowsToObjects(readRows(path.join(folder, 'CS系列_核对明细.csv')));
    assert.deepEqual(audit.map(row => row['网页型号']), models);
    for (const row of audit) {
        assert.equal(row['状态'], '线缆标签一致');
        assert.equal(row['数字I/O'], '6-pin Hirose connector');
        assert.equal(row['当前标签'], row['候选标签']);
    }
    assert.equal(result.summary['候选变更'], 0);
});

test('CH page collector selects the base and exact version and reads separate parameter fields', () => {
    const rows = [{ '数据类型': '相机', '分类': 'CH系列', '型号': 'MV-CH120-60Y1M-NN V2' }];
    const catalog = [
        { id: 12252, productModel: 'MV-CH120-60Y1M-NN' },
        { id: 14336, productModel: 'MV-CH120-60Y1M-NN V2' },
        { id: 14335, productModel: 'MV-CH120-60Y1C-NN V2' }
    ];
    assert.deepEqual(selectProducts(rows, catalog), catalog.slice(0, 2));
    assert.deepEqual(readParameters([['数据接口', 'CoaXPress'], ['数字 I/O：', '6-pin P7接头'], ['供电', '12 ~ 24 VDC']]),
        { io: ['6-pin P7接头'], power: ['12 ~ 24 VDC'] });
});
