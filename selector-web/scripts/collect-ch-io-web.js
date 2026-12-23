const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { parseCSV, rowsToObjects } = require('../src/csv-parser.js');
const { normalizeModel, referenceModels, productUrl, seriesOptions, isSeriesCamera } = require('./ch-io-pilot.js');

const root = path.join(__dirname, '..');
const defaultBaseline = path.join(root, '硬件配单表数据源_V2.3.csv');

function selectProducts(baseline, catalog, label = 'CH系列') {
    const models = new Set(baseline.filter(row => isSeriesCamera(row, label))
        .flatMap(row => referenceModels(row['型号'])));
    return [...new Map(catalog.filter(product => Number.isSafeInteger(product.id) && product.id > 0 &&
        product.productModel && models.has(normalizeModel(product.productModel)))
        .map(product => [productUrl(product.id, product.locale), product])).values()];
}

function readParameters(rows) {
    const fields = { io: [], power: [] };
    for (const cells of rows) {
        const label = cells[0]?.normalize('NFKC').replace(/\s+/g, '').replace(/:$/, '').toLowerCase();
        const values = cells.slice(1).map(cell => cell.trim()).filter(Boolean);
        if (label === '数字i/o' || label === 'digitali/o') fields.io.push(...values);
        if (label === '供电' || label === 'powersupply') fields.power.push(...values);
    }
    return fields;
}

async function capture(page, product) {
    const response = await page.goto(productUrl(product.id, product.locale), { waitUntil: 'domcontentloaded', timeout: 20000 });
    const code = response?.status();
    if ([401, 403, 429].includes(code)) throw new Error(`官网返回 HTTP ${code}，采集已停止`);
    if (!response?.ok()) return { error: `页面加载失败 HTTP ${code ?? '未知'}` };
    const model = (await page.locator('.app-breadcrumb').innerText()).split('/').at(-1).trim();
    if (normalizeModel(model) !== normalizeModel(product.productModel)) return { error: `官网型号为 ${model}` };
    const tabName = product.locale === 'en' ? 'Specifications' : '详细参数';
    await page.getByRole('tab', { name: tabName, exact: true }).click();
    const parameterRows = page.getByRole('tabpanel', { name: tabName, exact: true }).getByRole('row');
    await parameterRows.first().waitFor({ state: 'visible' });
    const cells = await parameterRows.evaluateAll(rows => rows.map(row => Array.from(
        row.querySelectorAll('td, th, [role=cell], [role=columnheader], [role=rowheader]'), cell => cell.innerText)));
    const evidence = readParameters(cells);
    if (!evidence.io.length) return { error: '详细参数无数字 I/O 字段' };
    return { id: product.id, model, locale: product.locale, ...evidence };
}

async function main() {
    const { values } = parseArgs({ options: {
        baseline: { type: 'string', default: defaultBaseline },
        catalog: { type: 'string' },
        output: { type: 'string' },
        series: { type: 'string' },
        channel: { type: 'string', default: 'msedge' }
    } });
    const config = seriesOptions(values.series);
    const defaultCatalog = path.join(root, `_${config.code.toLowerCase()}_products.json`);
    const catalogFile = values.catalog ?? (fs.existsSync(defaultCatalog) ? defaultCatalog : config.pages);
    const output = values.output ?? config.pages;
    const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const baseline = rowsToObjects(parseCSV(read(values.baseline)));
    const catalog = JSON.parse(read(catalogFile));
    const entries = Array.isArray(catalog) ? catalog : catalog.pages.map(({ id, model, locale }) => ({ id, productModel: model, locale }));
    const products = selectProducts(baseline, entries, config.label);
    if (!products.length) throw new Error(`官网产品目录中没有对应的 ${config.label}相机`);

    const { chromium, errors } = require('playwright');
    const browser = await chromium.launch({ channel: values.channel });
    const pages = [];
    const skipped = [];
    try {
        const page = await browser.newPage({ locale: 'zh-CN' });
        page.setDefaultTimeout(8000);
        for (const product of products) {
            try {
                const entry = await capture(page, product);
                if (entry.error) skipped.push({ id: product.id, model: product.productModel, reason: entry.error });
                else pages.push(entry);
            } catch (error) {
                if (!(error instanceof errors.TimeoutError)) throw error;
                skipped.push({ id: product.id, model: product.productModel, reason: '详细参数加载超时' });
            }
        }
    } finally {
        await browser.close();
    }
    if (!pages.length) throw new Error('未采集到数字 I/O 参数');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({ capturedAt: new Date().toISOString(), pages, skipped }, null, 2) + '\n');
    console.log(`已采集 ${pages.length} 个单品页，${skipped.length} 个未能读取`);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { selectProducts, readParameters };
