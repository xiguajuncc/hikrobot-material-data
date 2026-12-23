const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { robustParser } = require('../src/csv-parser.js');
const { formatCSV } = require('../scripts/ch-io-pilot.js');
const { classifyModel, runAudit } = require('../scripts/audit-camera-series.js');

test('camera codes distinguish the interface and family for different naming formats', () => {
    for (const [model, category] of [
        ['MV-CU013-80UM V2', 'CU系列USB'],
        ['MV-CH1520-90YM-M72-TF', 'CH系列CXP-12'],
        ['MV-CH1510-10FM-M72-TF', 'CH系列万兆网'],
        ['MV-CL08T5-500Y4M', 'CL系列CXP'],
        ['MV-CL084-B1GC', 'CL系列网口'],
        ['MV-CB013-A0UMM', 'CB系列USB'],
        ['MV-CT050G-80AM01-MINI-C', 'CT系列同轴'],
        ['MV-CI013-GS-TF', 'CI系列短波'],
        ['MV-CIS-330mm-18-91F2M(国内中性)/1拖1套包', 'CIS套包']
    ]) assert.equal(classifyModel(model).category, category);
});

test('all-series report keeps exact evidence separate from nearby linked models', t => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-audit-'));
    t.after(() => fs.rmSync(output, { recursive: true, force: true }));
    const fixture = path.join(output, 'input.csv');
    const pages = path.join(output, 'pages.json');
    const chModel = 'MV-CH1520-90YM-M72-TF';
    const ctModel = 'MV-CT050G-80AM01-MINI-C';
    const product = id => `https://www.hikrobotics.com/cn/machinevision/productdetail/?id=${id}`;
    fs.writeFileSync(fixture, formatCSV([
        ['数据类型', '分类', '型号', '版本', '物料编码', '相机标签', '超链接'],
        ['相机', 'CH系列万兆网', chModel, '标配', 'CH01', '12pinCable', product(12199)],
        ['相机', 'CH系列万兆网', chModel, '中性', 'CH02', '12pinCable', product(12199)],
        ['相机', 'CL系列2.5G', 'MV-CL084-B1GC', '标配', 'CL01', '', product(12999)],
        ['相机', 'CT系列同轴', ctModel, '标配', 'CT01', 'M8IOCable;12V2.0A-6pin', ''],
        ['2.5D套包', '2.5D套包', 'MV-HLVS-4K200-L80-WF', '标配', 'KIT01', '', '']
    ]));
    fs.writeFileSync(pages, JSON.stringify({ capturedAt: '2026-12-02', pages: [
        { id: 14571, model: chModel, io: ['12-pin P10'], data: ['CoaXPress'], power: ['24 VDC'] },
        { id: 12199, model: 'MV-CH1520-90GM-M72-NN', io: ['12-pin P10'], data: ['Gigabit Ethernet'] },
        { id: 12999, model: 'MV-CL084-B1NC', io: ['12-pin P10'], data: ['2.5 Gigabit Ethernet'] },
        { id: 14000, model: ctModel, io: ['8-pin M8'], data: ['XoCLink'] }
    ] }));
    const result = runAudit({ baseline: fixture, files: [pages], output });
    const rows = robustParser(fs.readFileSync(path.join(output, '全系列_核对明细.csv'), 'utf8'));
    assert.equal(result.series, 3);
    assert.equal(rows.length, 5);
    assert.equal(result.summary['2.5D套包'].io['套包按 BOM 核对'], 1);
    const ch = rows.filter(row => row['型号'] === chModel);
    assert.equal(ch.length, 2);
    assert.ok(ch.every(row => row['命名核对'] === '官网确认错分' && row['其他型号官网单品页'].endsWith('id=12199')));
    const cl = rows.find(row => row['物料编码'] === 'CL01');
    assert.equal(cl['命名核对'], '型号与资料不一致');
    assert.equal(cl['官网数字I/O'], '');
    const ct = rows.find(row => row['物料编码'] === 'CT01');
    assert.equal(ct['I/O核对'], '标签待复核');
    assert.match(ct['I/O说明'], /12v2\.0a-6pin/);
});
