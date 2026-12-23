const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { parseCSV, rowsToObjects } = require('../src/csv-parser.js');
const { matchAccessoryTags, toTags } = require('../src/tag-matcher.js');
const { validateCSV } = require('./validate-data.js');

const root = path.join(__dirname, '..');
const defaultBaseline = path.join(root, '硬件配单表数据源_V2.3.csv');
const cableTags = new Map([['6', '6pinCable'], ['12', '12pinCable']]);
const adapterTags = new Map([['6', '12v2.0a-6pin'], ['12', '24v1a-12pin']]);
const cableCategory = '电源IO线';

function seriesOptions(series = 'CH') {
    const code = series.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]*$/.test(code)) throw new Error(`相机系列无效 ${series}`);
    const label = `${code}系列`;
    const output = path.join(root, 'outputs', `${code.toLowerCase()}-io-pilot`);
    return { code, label, output, pages: path.join(output, `${label}_官网参数.json`) };
}

function isSeriesCamera(row, label) {
    return row['数据类型'] === '相机' && row['分类'].startsWith(label);
}

function normalizeModel(value) {
    return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase();
}

function referenceModels(value) {
    const model = normalizeModel(value);
    const base = model.replace(/[ _-]+V\d+(?:\.\d+)*$/, '');
    return base === model ? [model] : [base, model];
}

function productUrl(id, locale = 'cn') {
    if (locale !== 'cn' && locale !== 'en') throw new Error(`官网语言无效 ${locale}`);
    return `https://www.hikrobotics.com/${locale}/machinevision/productdetail/?id=${id}`;
}

function readCSV(file) {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function formatCSV(rows) {
    return '\uFEFF' + rows.map(row => row.map(value => {
        const cell = String(value ?? '');
        return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
    }).join(',')).join('\r\n') + '\r\n';
}

function connectorPins(fields) {
    const pins = new Set();
    for (const value of fields) {
        const normalized = value.normalize('NFKC').replace(/[‐‑–—−]/g, '-');
        const matches = [...normalized.matchAll(/\b(\d{1,2})\s*-?\s*pin\b(?:\s*(?:Hirose\s+)?([PM]\d{1,2})(?=\W|$)|\s*(Hirose)\b)?/gi)];
        if (!matches.length) return null;
        for (const [, count, namedConnector, brand] of matches) {
            const connector = (namedConnector || brand || '').toUpperCase();
            if (count === '6' && (connector === 'P7' || connector === 'HIROSE')) pins.add(count);
            else if (count === '12' && connector === 'P10') pins.add(count);
            else return null;
        }
    }
    return pins.size === 1 ? [...pins][0] : null;
}

function accessoryImpact(accessories, before, after) {
    const removed = [];
    const added = [];
    for (const part of accessories) {
        const wasVisible = matchAccessoryTags(part, before).visible;
        const isVisible = matchAccessoryTags(part, after).visible;
        if (wasVisible !== isVisible) (isVisible ? added : removed).push(part);
    }
    return { removed, added };
}

function run({ baseline = defaultBaseline, series, output, pagesFile } = {}) {
    const config = seriesOptions(series);
    output ??= config.output;
    pagesFile ??= config.pages;
    const candidatePath = path.join(output, `硬件配单表数据源_V2.3_${config.code}候选.csv`);
    if (fs.existsSync(candidatePath) && fs.realpathSync(candidatePath) === fs.realpathSync(baseline)) {
        throw new Error('候选文件与源数据指向同一文件，请使用其它输出目录');
    }
    const { capturedAt, pages } = JSON.parse(readCSV(pagesFile));
    if (!capturedAt || !Array.isArray(pages) || !pages.length) throw new Error('官网参数快照缺少采集时间或单品页记录');
    const pagesByModel = new Map();
    const pageIds = new Set();
    for (const page of pages) {
        if (!Number.isSafeInteger(page.id) || page.id <= 0 ||
            typeof page.model !== 'string' || !page.model.trim() || !Array.isArray(page.io) || !Array.isArray(page.power) ||
            [...page.io, ...page.power].some(value => typeof value !== 'string' || !value.trim())) {
            throw new Error(`官网参数快照记录无效 ${page.id}`);
        }
        const url = productUrl(page.id, page.locale);
        if (pageIds.has(url)) throw new Error(`官网参数快照记录重复 ${url}`);
        pageIds.add(url);
        const key = normalizeModel(page.model);
        if (!pagesByModel.has(key)) pagesByModel.set(key, []);
        pagesByModel.get(key).push(page);
    }

    const originalText = readCSV(baseline);
    const raw = parseCSV(originalText);
    const rows = rowsToObjects(raw);
    const before = validateCSV(originalText);
    if (!rows.length || before.errors.length) throw new Error(`源数据校验失败 ${before.errors.join(' / ')}`);
    const tagColumn = raw[0].findIndex(header => header.trim() === '相机标签');
    if (tagColumn === -1) throw new Error('缺少相机标签列');
    const accessories = rows.filter(row => row['数据类型'] === '配件' && row['自由配件'] !== '1');
    const details = [['型号', '版本', '物料编码', '状态', '原因', '官网单品页', '网页型号', '数字I/O', '供电', '当前标签', '候选标签', '新增可选配件', '移除可选配件', '待核对适配器']];
    const summary = { '候选变更': 0, '待复核': 0, '线缆标签一致': 0, '随 BOM 提供': 0 };
    const reviewReasons = {};
    let covered = 0;
    let baseReferences = 0;
    const describe = parts => parts.map(part => `${part['分类']} / ${part['型号']} / ${part['物料编码']}`).join('\n');
    for (const [index, row] of rows.entries()) {
        if (!isSeriesCamera(row, config.label)) continue;
        const models = referenceModels(row['型号']);
        const matchedModel = models.find(model => pagesByModel.has(model));
        const matched = pagesByModel.get(matchedModel) || [];
        const io = matched.flatMap(page => page.io);
        const power = [...new Set(matched.flatMap(page => page.power))];
        const pins = matched.every(page => page.io.length) ? connectorPins(io) : null;
        if (matched.length) covered++;
        if (matchedModel && matchedModel !== models.at(-1)) baseReferences++;
        const current = row['相机标签'];
        let proposed = current;
        let status = '待复核';
        let reason = '';
        let impact = { added: [], removed: [] };
        let suspectAdapters = [];
        if (!matched.length) reason = '本次未采集到对应型号的官网单品页';
        else if (!pins) reason = '官网详细参数未确认唯一受支持的电源 I/O 接头';
        else {
            const expected = cableTags.get(pins);
            const otherPins = pins === '6' ? '12' : '6';
            const other = cableTags.get(otherPins).toLowerCase();
            const tags = toTags(current);
            const opposingAdapter = adapterTags.get(otherPins);
            if (pins === '6' && tags.includes(opposingAdapter)) {
                proposed = current.split(';').filter(tag => tag.trim().toLowerCase() !== opposingAdapter).join(';');
                impact = accessoryImpact(accessories, current, proposed);
                status = '候选变更';
                reason = '6 针相机移除 12 针一体化适配器标签';
            } else if (tags.includes(opposingAdapter)) {
                reason = '现有一体化适配器标签与接头不一致，需核对配件规格及供电条件';
                suspectAdapters = accessories.filter(part => part['分类'] === '电源适配器' &&
                    matchAccessoryTags(part, current).matchedTags.includes(opposingAdapter));
            } else if (tags.includes(expected.toLowerCase()) && !tags.includes(other)) {
                status = '线缆标签一致';
            } else if (!tags.includes(other) || tags.includes(expected.toLowerCase())) {
                status = '随 BOM 提供';
                reason = '随整机 BOM 提供线缆或适配器';
            } else {
                proposed = current.split(';').map(tag => tag.trim().toLowerCase() === other ? expected : tag).join(';');
                impact = accessoryImpact(accessories, current, proposed);
                const changedParts = [...impact.added, ...impact.removed];
                const simpleCableChange = impact.added.length && impact.removed.length && changedParts.every(part =>
                    part['分类'] === cableCategory && !part['联动标签'] && !part['第二级联动标签'] && part['物料编码']);
                if (simpleCableChange) {
                    status = '候选变更';
                    reason = '按官网详细参数替换电源 I/O 线缆标签';
                } else {
                    reason = '可选配件变化超出单纯线缆替换，需检查完整 BOM';
                }
            }
        }
        summary[status]++;
        if (status === '候选变更') raw[index + 1][tagColumn] = proposed;
        if (status === '待复核') reviewReasons[reason] = (reviewReasons[reason] || 0) + 1;
        details.push([row['型号'], row['版本'], row['物料编码'], status, reason, matched.map(page => productUrl(page.id, page.locale)).join('\n'),
            [...new Set(matched.map(page => page.model))].join('\n'), [...new Set(io)].join('\n'), power.join('\n'), current, proposed,
            describe(impact.added), describe(impact.removed), describe(suspectAdapters)]);
    }

    const candidate = formatCSV(raw);
    const after = validateCSV(candidate);
    const warningCounts = new Map();
    for (const warning of before.warnings) warningCounts.set(warning, (warningCounts.get(warning) || 0) + 1);
    const addedWarnings = after.warnings.filter(warning => {
        const count = warningCounts.get(warning) || 0;
        warningCounts.set(warning, count - 1);
        return count === 0;
    });
    if (after.errors.length || addedWarnings.length) {
        throw new Error(`候选数据校验失败 ${[...after.errors, ...addedWarnings].join(' / ')}`);
    }
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, `${config.label}_核对明细.csv`), formatCSV(details));
    fs.writeFileSync(candidatePath, summary['候选变更'] ? candidate : fs.readFileSync(baseline));
    return { capturedAt, pages: pages.length, covered, baseReferences, summary, reviewReasons, warnings: after.warnings.length, candidatePath };
}

if (require.main === module) {
    const { values } = parseArgs({ options: {
        baseline: { type: 'string' }, output: { type: 'string' }, pages: { type: 'string' }, series: { type: 'string' }
    } });
    console.log(JSON.stringify(run({ baseline: values.baseline, series: values.series, output: values.output, pagesFile: values.pages }), null, 2));
}

module.exports = { run, normalizeModel, referenceModels, productUrl, seriesOptions, isSeriesCamera, formatCSV, connectorPins, accessoryImpact };
