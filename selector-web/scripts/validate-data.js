/* CSV 数据源校验器：可被构建脚本调用，也可独立运行。 */
const fs = require('fs');
const path = require('path');

const ALLOWED_TYPES = new Set(['相机', '配件', '2.5D套包']);
const REQUIRED_COLUMNS = ['数据类型', '分类', '型号', '版本'];
const SOURCE_TAG_COLUMNS = ['相机标签', '联动标签', '第二级联动标签'];
const REFERENCE_TAG_COLUMNS = ['匹配标签', '第二级匹配标签', '第三级匹配标签', '依赖标签'];

function parseCSV(text) {
    text = String(text || '').replace(/^\ufeff/, '');
    const rows = [], row = [];
    let field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (ch === '"') quoted = false;
            else field += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') { row.push(field); field = ''; }
        else if (ch === '\n') { row.push(field); rows.push(row.splice(0)); field = ''; }
        else if (ch !== '\r') field += ch;
    }
    if (field || row.length) { row.push(field); rows.push(row.splice(0)); }
    return rows.filter(r => r.length && !(r.length === 1 && r[0] === ''));
}

function rowsToObjects(rows) {
    if (!rows.length) return [];
    const headers = rows[0].map(h => String(h).trim());
    return rows.slice(1).map(row => {
        const item = {};
        headers.forEach((header, i) => { item[header] = String(row[i] || '').trim(); });
        return item;
    });
}

function tags(value) {
    return String(value || '').split(';').map(t => t.trim().toLowerCase()).filter(Boolean);
}

function materialCode(item) {
    return String((item && (item['物料编码'] || item['物料代码'])) || '').trim();
}

function validateRows(rows, options = {}) {
    const report = { errors: [], warnings: [], stats: { rows: rows.length, types: {}, cameras: 0, accessories: 0, bundles: 0 } };
    const headers = rows.length ? rows[0].map(h => String(h).trim()) : [];
    const missing = REQUIRED_COLUMNS.filter(col => !headers.includes(col));
    missing.forEach(col => report.errors.push(`缺少必填列：${col}`));
    if (missing.length) return report;

    const items = rowsToObjects(rows);
    const keys = new Map();
    const sourceTags = new Set();
    const refTags = new Map();
    const categories = new Set(items.filter(i => i['数据类型'] === '配件').map(i => i['分类']).filter(Boolean));

    items.forEach((item, index) => {
        const line = index + 2;
        const type = item['数据类型'];
        report.stats.types[type] = (report.stats.types[type] || 0) + 1;
        if (type === '相机') report.stats.cameras++;
        if (type === '配件') report.stats.accessories++;
        if (type === '2.5D套包') report.stats.bundles++;
        if (!ALLOWED_TYPES.has(type)) report.errors.push(`第 ${line} 行数据类型无效：${type || '空'}`);
        if (!item['分类']) report.errors.push(`第 ${line} 行缺少分类`);
        if (!item['型号']) report.errors.push(`第 ${line} 行缺少型号`);
        if (type === '相机' && !item['版本']) report.errors.push(`第 ${line} 行缺少版本：${type || '(无类型)'} / ${item['分类'] || '(无分类)'} / ${item['型号'] || '(无型号)'}`);
        // 自由配件入口是“类目选项”，不对应可交付物料；选择入口后再映射到有物料编码的具体型号。
        const isFreeAccessoryCategory = item['自由配件'] === '1';
        if (!materialCode(item) && !isFreeAccessoryCategory) {
            report.errors.push(`第 ${line} 行缺少物料编码：${item['型号'] || '(无型号)'}`);
        }

        const key = [type, item['分类'], item['型号'], item['版本']].join('|');
        if (keys.has(key)) report.warnings.push(`重复数据键：第 ${keys.get(key)} 行与第 ${line} 行相同（${key}）`);
        else keys.set(key, line);

        SOURCE_TAG_COLUMNS.forEach(col => tags(item[col]).forEach(tag => sourceTags.add(tag)));
        REFERENCE_TAG_COLUMNS.forEach(col => tags(item[col]).forEach(tag => {
            if (!refTags.has(tag)) refTags.set(tag, []);
            refTags.get(tag).push(`${line}:${item['型号'] || item['分类']}`);
        }));
    });

    for (const [tag, locations] of refTags) {
        if (!sourceTags.has(tag)) report.warnings.push(`孤儿标签引用：${tag}（${locations.slice(0, 3).join('、')}）`);
    }
    const materialCodes = new Map();
    items.forEach((item, index) => {
        const code = materialCode(item);
        if (!code) return;
        if (materialCodes.has(code)) report.warnings.push(`物料编码重复：${code}（第 ${materialCodes.get(code)} 行与第 ${index + 2} 行）`);
        else materialCodes.set(code, index + 2);
    });

    items.forEach((item, index) => {
        if (item['场景'] !== '1') return;
        Object.keys(item).forEach(col => {
            if (!categories.has(col) || item[col] === '') return;
            const value = Number(item[col]);
            if (!Number.isFinite(value) || value < 0) report.errors.push(`第 ${index + 2} 行场景数量无效：${col}=${item[col]}`);
        });
    });

    if (options.strict && report.warnings.length) {
        report.errors.push(`严格模式：存在 ${report.warnings.length} 条警告`);
    }
    return report;
}

function validateCSV(text, options = {}) {
    return validateRows(parseCSV(text), options);
}

function formatReport(report, sourceName = '') {
    const lines = [];
    lines.push(`[数据校验] ${sourceName || 'CSV'}`);
    lines.push(`[数据校验] 行数：${report.stats.rows}，相机：${report.stats.cameras}，配件：${report.stats.accessories}，套包：${report.stats.bundles}`);
    lines.push(`[数据校验] 错误：${report.errors.length}，警告：${report.warnings.length}`);
    report.errors.slice(0, 30).forEach(e => lines.push(`  ERROR ${e}`));
    report.warnings.slice(0, 30).forEach(w => lines.push(`  WARN  ${w}`));
    if (report.errors.length > 30 || report.warnings.length > 30) lines.push('  ... 其余问题请使用 JSON 接口查看');
    return lines.join('\n');
}

if (require.main === module) {
    const input = process.argv[2] && !process.argv[2].startsWith('--')
        ? process.argv[2]
        : path.join(__dirname, '..', '硬件配单表数据源_V2.3.csv');
    const strict = process.argv.includes('--strict');
    try {
        const text = fs.readFileSync(input, 'utf8');
        const report = validateCSV(text, { strict });
        console.log(formatReport(report, input));
        process.exitCode = report.errors.length ? 1 : 0;
    } catch (error) {
        console.error(`[数据校验] 无法读取文件：${input}\n${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { parseCSV, rowsToObjects, validateRows, validateCSV, formatReport };
