// 联网回归，需 Playwright 和 Edge。先构建，再用 node tests/catalog-refresh.browser.js [中文 HTML 路径] 运行。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const url = pathToFileURL(process.argv[2] || 'Hikrobot_选型工具_V2.4.html').href;

for (const manual of [false, true]) {
    test(manual ? '稍后更新、手动检查、失败重试与选择保留' : '自动提示、成功关闭、重开恢复', async t => {
        const browser = await chromium.launch({ channel: 'msedge' });
        t.after(() => browser.close());
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(url);
        const dialog = page.locator('#hk-remote-dlg');
        const apply = page.locator('#applyCatalog');
        const current = page.locator('#hkrCurrentVer');
        await dialog.waitFor();
        const initial = await current.textContent();
        const release = await page.locator('#hkrLatestVer.is-update').textContent();
        if (manual) {
            await page.click('#hkrLater');
            await page.click('[data-view=camera]');
            await page.selectOption('#camType', 'CL系列XoFLink');
            await page.fill('#camSearch', '16K5-110');
            await page.selectOption('#camModel', 'MV-CL16K5-110F2M');
            await page.selectOption('#camVer', '标配');
            await page.click('#material-entry');
            await page.click('#material-check');
            assert.equal(await page.locator('#material-panel').isVisible(), false);
            await page.route('**/selector/r*/catalog.json.gz', route =>
                route.fulfill({ body: 'damaged catalog' }), { times: 1 });
            await apply.click();
            await page.locator('#hkrLatestVer.is-err').waitFor();
            assert.equal(await current.textContent(), initial);
            assert.equal(await apply.innerText(), '重试更新');
            assert.equal(await dialog.isVisible(), true);
        }

        await apply.click();
        await dialog.waitFor({ state: 'hidden' });
        const applied = await current.textContent();
        assert.match(applied, /^R\d+$/);
        assert.equal(applied, release);
        assert.ok((await page.locator('#devVersionInfo').textContent()).includes(applied));
        assert.ok((await page.locator('#material-entry').textContent()).includes(applied));
        if (manual) {
            assert.equal(await page.inputValue('#camSearch'), '16K5-110');
            assert.equal(await page.inputValue('#camModel'), 'MV-CL16K5-110F2M');
            assert.equal(await page.inputValue('#camVer'), '标配');
            const qty = await page.evaluate(() => window.camDB.find(row =>
                row.型号 === 'MV-CL16K5-110F2M' && row.版本 === '标配').数据线);
            assert.equal(await page.inputValue('[data-cat="数据线"] .qty-box'), qty || '1');
        }
        await page.reload();
        await page.waitForFunction(version =>
            document.getElementById('hkrCurrentVer').textContent === version, applied);
        assert.equal(await dialog.isVisible(), false);
        assert.deepEqual(errors, []);
    });
}
