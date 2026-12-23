const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { robustParser } = require('../src/csv-parser.js');
const { toTags } = require('../src/tag-matcher.js');
const { validateCSV } = require('./validate-data.js');
const { normalizeModel, referenceModels, productUrl, formatCSV, connectorPins, accessoryImpact } = require('./ch-io-pilot.js');

const root = path.join(__dirname, '..');
const auditDir = path.join(root, 'outputs', 'camera-series-audit');
const defaultFiles = [
    path.join(root, 'outputs', 'ch-io-pilot', 'CH系列_官网参数.json'),
    path.join(root, 'outputs', 'cs-io-pilot', 'CS系列_官网参数.json'),
    path.join(auditDir, '官网单品参数补充.json')
];

const common = { G: '网口', U: 'USB' };
const modelSuffixes = {
    CB: common, CS: common, CU: common,
    CH: { ...common, N: '2.5G网口', T: '万兆网', F: '万兆网', C: 'Camera Link', X: 'CXP-6', Y: 'CXP-12', V: 'USB', Q: 'XoFLink' },
    CL: { ...common, N: '2.5G', T: '万兆网', C: 'CameraLink', Y: 'CXP', F: 'XoFLink' },
    CT: { ...common, A: '同轴' }
};
const commonCableTags = new Set(['6pincable', '12pincable', 'm8iocable']);
const integratedAdapterTags = new Set(['12v2.0a-6pin', '24v1a-12pin']);

function classifyModel(model) {
    const normalized = normalizeModel(model);
    const [, family, token] = /^MV-(CIS|MZS|CB|CH|CI|CL|CM|CS|CT|CU)(?=\d|-)[A-Z0-9]*-([A-Z0-9]+)/.exec(normalized) || [];
    if (!family) return {};
    if (family === 'CIS') return { family, category: normalized.includes('套包') ? 'CIS套包' : 'CIS相机' };
    if (family === 'CM') return { family, category: 'HDMI显微相机' };
    if (family === 'MZS') return { family, category: '显微套包' };
    if (family === 'CI') {
        const wave = token === 'GL' ? '长波' : ({ GS: '短波', Y1S: '短波' })[token];
        return { family, token, category: wave && `CI系列${wave}` };
    }
    const code = /^[A-Z0-9]*?\d([A-Z])\d?[MCN](?:\d{2}|M)?$/.exec(token)?.[1];
    const suffix = modelSuffixes[family][code];
    return { family, token: code || token, category: suffix && `${family}系列${suffix}` };
}

function categoryFamily(category) {
    if (category === 'HDMI显微相机') return 'CM';
    if (category === '2.5D套包') return category;
    if (category === '显微套包') return 'MZS';
    if (category.startsWith('CIS')) return 'CIS';
    return category.match(/^([A-Z]+)系列/)?.[1];
}

function officialCategoryMatches(category, data) {
    if (!data.length) return false;
    const suffix = category.replace(/^[A-Z]+系列/, '');
    const patterns = {
        '网口': /^(?:Gigabit\s+Ethernet|GigE)\b/i,
        'USB': /^USB/i,
        '2.5G': /^2\.5\s*(?:Gigabit|GigE|G\b)/i,
        '2.5G网口': /^2\.5\s*(?:Gigabit|GigE|G\b)/i,
        '万兆网': /^10\s*(?:Gigabit|GigE|G\b)/i,
        'CXP': /^(?:CoaXPress|CXP)/i,
        'CXP-6': /^(?:CoaXPress|CXP)(?!\s*-?\s*12)/i,
        'CXP-12': /^(?:CoaXPress|CXP)(?!\s*-?\s*6)/i,
        'Camera Link': /^Camera\s*Link/i,
        'CameraLink': /^Camera\s*Link/i,
        'XoFLink': /^(?:XoFLink|(?:2)?LC光纤接口)/i,
        '同轴': /^XoCLink/i
    };
    return Boolean(patterns[suffix] && data.every(value => patterns[suffix].test(value)));
}

function linkedProductUrl(row) {
    const raw = row['超链接'];
    if (!raw) return undefined;
    let url;
    try { url = new URL(raw); } catch { return undefined; }
    if (url.protocol !== 'https:' || url.hostname !== 'www.hikrobotics.com') return undefined;
    const locale = /^\/(cn|en)\/machinevision\/productdetail\/?$/.exec(url.pathname)?.[1];
    const id = locale ? url.searchParams.get('id') : /^\/cn2\/source\/vision\/document\/.+?_(\d{3,6})_20\d{10}\.pdf$/i.exec(url.pathname)?.[1];
    return /^\d+$/.test(id || '') ? productUrl(Number(id), locale) : undefined;
}

function inspectClassification(row, naming, data, otherSource) {
    if (!naming.family) return { status: '型号无法识别', reason: '型号未识别出相机系列前缀' };
    if (naming.family !== categoryFamily(row['分类'])) {
        return { status: '系列疑似错分', reason: '型号系列前缀和平台分类所属系列不同' };
    }
    if (!naming.category) return { status: '子类编码待确认', reason: '型号接口段未命中该系列已有命名规则' };
    if (row['分类'] === naming.category) return { status: '命名一致', reason: '' };
    if (officialCategoryMatches(naming.category, data)) {
        return { status: '官网确认错分', reason: '型号接口编码与官网数据接口支持建议分类' };
    }
    if (otherSource) return { status: '型号与资料不一致', reason: `链接内产品 ID 对应官网 ${otherSource.model}，先核实物料对应型号` };
    return { status: '子类疑似错分', reason: '平台分类与型号接口编码不一致，需核对官网或物料主数据' };
}

function modelReferences(row) {
    const model = normalizeModel(row['型号']);
    if (row['分类'] !== 'CIS套包') return referenceModels(model);
    return referenceModels(model.replace(/\((?:国内标配|国内中性)\)(?=\/\d+拖\d+套包$)/, ''));
}

function assessIo(row, family, pages, accessories) {
    const current = row['相机标签'];
    const result = { status: '', reason: '', tags: current, added: [], removed: [], suspectAdapters: [] };
    const tags = toTags(current);
    const cableTags = tags.filter(tag => commonCableTags.has(tag));
    const adapterTags = tags.filter(tag => integratedAdapterTags.has(tag));
    const io = pages.flatMap(page => page.io);
    let cable;
    let incompatibleAdapters;
    if (row['分类'].includes('套包')) {
        result.status = '套包按 BOM 核对';
        return result;
    }
    if (!pages.length) {
        result.status = '未定位官网单品';
        return result;
    }
    if (pages.every(page => page.io.length && page.io.every(value => /\b8\s*-?\s*pin\s+M8\b/i.test(value)))) {
        cable = 'm8iocable';
        incompatibleAdapters = adapterTags;
    } else {
        const pins = pages.every(page => page.io.length) ? connectorPins(io) : null;
        if (pins) {
            cable = `${pins}pincable`;
            incompatibleAdapters = adapterTags.filter(tag => !tag.endsWith(`-${pins}pin`));
        } else if (family === 'CB' || family === 'CM') {
            result.status = cableTags.length || adapterTags.length ? '标签待复核' : '专用接口';
            result.reason = family === 'CB' ? '官网为板级接口，检查通用线或一体化适配器是否被推荐' : '官网为 HDMI 显微相机，检查通用线是否被推荐';
            return result;
        } else {
            result.status = '官网接头待确认';
            return result;
        }
    }
    if (incompatibleAdapters.length) {
        result.status = '标签待复核';
        result.reason = `一体化适配器接头与官网证据冲突 ${incompatibleAdapters.join('、')}`;
        const withoutWrongAdapters = current.split(';').filter(tag => !incompatibleAdapters.includes(tag.trim().toLowerCase())).join(';');
        result.suspectAdapters = accessoryImpact(accessories, current, withoutWrongAdapters).removed.filter(part => part['分类'] === '电源适配器');
    } else if (cableTags.length === 0 || cableTags.length > 1) {
        result.status = '随 BOM 提供';
    } else if (cableTags[0] === cable) {
        result.status = '线缆标签一致';
    } else {
        result.status = '标签待复核';
        result.reason = `官网接头与现有线缆标签冲突 ${cableTags[0]} → ${cable}`;
        const expectedTag = { '6pincable': '6pinCable', '12pincable': '12pinCable', m8iocable: 'M8IOCable' }[cable];
        const proposed = current.split(';').map(tag => tag.trim().toLowerCase() === cableTags[0] ? expectedTag : tag).join(';');
        const impact = accessoryImpact(accessories, current, proposed);
        if (impact.added.length && impact.removed.length && [...impact.added, ...impact.removed].every(part =>
            part['分类'] === '电源IO线' && !part['联动标签'] && !part['第二级联动标签'] && part['物料编码'])) {
            Object.assign(result, impact, { status: '候选替换线缆', tags: proposed });
        }
    }

    if (cable === '6pincable' && incompatibleAdapters.includes('24v1a-12pin')) {
        result.tags = current.split(';').filter(tag => tag.trim().toLowerCase() !== '24v1a-12pin').join(';');
        Object.assign(result, accessoryImpact(accessories, current, result.tags));
        result.status = '候选移除适配器';
    }
    return result;
}

function loadPages(files) {
    const byUrl = new Map();
    for (const file of files) {
        const snapshot = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        for (const page of snapshot.pages) byUrl.set(productUrl(page.id, page.locale), { ...page, capturedAt: snapshot.capturedAt });
    }
    const byModel = new Map();
    for (const page of byUrl.values()) {
        const model = normalizeModel(page.model);
        if (!byModel.has(model)) byModel.set(model, []);
        byModel.get(model).push(page);
    }
    return { byUrl, byModel };
}

function runAudit({ baseline = path.join(root, '硬件配单表数据源_V2.3.csv'), files = defaultFiles, output = auditDir } = {}) {
    const text = fs.readFileSync(baseline, 'utf8');
    const validation = validateCSV(text);
    if (validation.errors.length) throw new Error(validation.errors.join('\n'));
    const rows = robustParser(text);
    const accessories = rows.filter(row => row['数据类型'] === '配件' && row['自由配件'] !== '1');
    const { byUrl, byModel } = loadPages(files);
    const header = ['系列', '型号', '版本', '物料编码', '当前分类', '命名建议分类', '型号接口编码', '命名核对', '命名说明', '官网单品页', '官网型号', '官网数据接口', '官网数字I/O', '官网供电', '官网采集日期', '当前链接关联的其他型号', '其他型号官网单品页', 'I/O核对', 'I/O说明', '数据配件提示', '待复核适配器', '当前标签', '建议标签', '新增可选配件', '移除可选配件'];
    const details = [header];
    const issues = [header];
    const summary = {};
    const describeParts = parts => parts.map(part => `${part['分类']} / ${part['型号']} / ${part['物料编码']}`).join('\n');
    const getValues = (pages, key) => [...new Set(pages.flatMap(page => page[key] || []))];
    for (const row of rows) {
        const is25dKit = row['数据类型'] === '2.5D套包';
        if (!is25dKit && row['数据类型'] !== '相机') continue;
        let naming = classifyModel(row['型号']);
        if (is25dKit) {
            const kitPrefix = /^MV-(HLVS|PMDA|PSA|PSL)-/.exec(normalizeModel(row['型号']))?.[1];
            if (kitPrefix) naming = { family: '2.5D套包', category: '2.5D套包', token: kitPrefix };
        }
        const family = naming.family || categoryFamily(row['分类']) || '待识别';
        const modelKeys = modelReferences(row);
        const matched = modelKeys.map(model => byModel.get(model)).find(Boolean) || [];
        const linked = byUrl.get(linkedProductUrl(row));
        const otherSource = linked && referenceModels(linked.model)[0] !== modelKeys[0] ? linked : null;
        const data = getValues(matched, 'data');
        const classification = inspectClassification(row, naming, data, otherSource);
        const audit = assessIo(row, family, matched, accessories);
        const dataHint = classification.status === '官网确认错分' && /CXP/.test(naming.category) &&
            toTags(row['相机标签']).some(tag => /^10gige/.test(tag)) ? '当前有 10GigE 配件标签，按 CXP-12 重新核对数据线和采集卡' : '';
        const evidence = matched.map(page => productUrl(page.id, page.locale));
        const record = [family, row['型号'], row['版本'], row['物料编码'], row['分类'], naming.category, naming.token, classification.status, classification.reason,
            evidence.join('\n'), getValues(matched, 'model').join('\n'), data.join('\n'), getValues(matched, 'io').join('\n'), getValues(matched, 'power').join('\n'),
            getValues(matched, 'capturedAt').join('\n'), otherSource?.model, otherSource ? productUrl(otherSource.id, otherSource.locale) : '',
            audit.status, audit.reason, dataHint, describeParts(audit.suspectAdapters), row['相机标签'], audit.tags, describeParts(audit.added), describeParts(audit.removed)];
        const counts = summary[family] ??= { rows: 0, covered: 0, naming: {}, io: {}, linkedMismatch: 0 };
        counts.rows++;
        if (matched.length) counts.covered++;
        counts.naming[classification.status] = (counts.naming[classification.status] || 0) + 1;
        counts.io[audit.status] = (counts.io[audit.status] || 0) + 1;
        if (otherSource) counts.linkedMismatch++;
        details.push(record);
        if (classification.status !== '命名一致' || otherSource || ['标签待复核', '候选移除适配器', '候选替换线缆'].includes(audit.status)) issues.push(record);
    }
    const ioStatuses = ['线缆标签一致', '随 BOM 提供', '专用接口', '套包按 BOM 核对', '候选移除适配器', '候选替换线缆', '标签待复核', '官网接头待确认', '未定位官网单品'];
    const namingStatuses = ['命名一致', '官网确认错分', '型号与资料不一致', '子类疑似错分', '系列疑似错分', '子类编码待确认', '型号无法识别'];
    const totals = [['系列', '记录数', '有官网单品证据', '链接关联其他型号', ...namingStatuses, ...ioStatuses]];
    for (const family of Object.keys(summary).sort()) {
        const item = summary[family];
        totals.push([family, item.rows, item.covered, item.linkedMismatch, ...namingStatuses.map(key => item.naming[key] || 0), ...ioStatuses.map(key => item.io[key] || 0)]);
    }
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, '全系列_核对明细.csv'), formatCSV(details));
    fs.writeFileSync(path.join(output, '全系列_问题清单.csv'), formatCSV(issues));
    fs.writeFileSync(path.join(output, '全系列_汇总.csv'), formatCSV(totals));
    return { series: Object.keys(summary).filter(family => family !== '2.5D套包').length, officialPages: byUrl.size, issues: issues.length - 1, validation: { warnings: validation.warnings.length }, summary };
}

if (require.main === module) {
    const { values } = parseArgs({ options: { baseline: { type: 'string' }, output: { type: 'string' }, pages: { type: 'string', multiple: true } } });
    console.log(JSON.stringify(runAudit({ baseline: values.baseline, output: values.output, files: values.pages }), null, 2));
}

module.exports = { classifyModel, runAudit };
