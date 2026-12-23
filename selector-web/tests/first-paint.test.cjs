'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function buildTempHtml(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-paint-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const cnPath = path.join(dir, 'cn.html');
    const enPath = path.join(dir, 'en.html');
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
        if (/^MATERIAL_/i.test(key)) delete env[key];
    }
    const res = spawnSync(process.execPath, [path.join(ROOT, 'build.js'), cnPath, enPath], {
        env,
        encoding: 'utf8'
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    return {
        cn: fs.readFileSync(cnPath, 'utf8'),
        en: fs.readFileSync(enPath, 'utf8')
    };
}

test('中英文构建产物 <head> 不包含外链阻塞资源且精简后体积受控', t => {
    const { cn, en } = buildTempHtml(t);
    for (const [label, html] of [['CN', cn], ['EN', en]]) {
        const headEnd = html.indexOf('</head>');
        assert.ok(headEnd > 0, `${label} 应包含 </head>`);
        const head = html.slice(0, headEnd);

        // 禁止任何外网 stylesheet / script / @import / @font-face 阻塞首屏渲染
        assert.doesNotMatch(head, /<link[^>]+href\s*=\s*["']https?:\/\//i, `${label} <head> 禁止外链 <link>`);
        assert.doesNotMatch(head, /<script[^>]+src\s*=\s*["']https?:\/\//i, `${label} <head> 禁止外链 <script>`);
        assert.doesNotMatch(head, /@import\s+url\(\s*["']?https?:\/\//i, `${label} <head> 禁止外链 @import`);
        assert.doesNotMatch(head, /@font-face\s*\{[^}]*https?:\/\//i, `${label} <head> 禁止外链 @font-face`);
        assert.doesNotMatch(head, /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com/i,
            `${label} <head> 禁止 Google Fonts / 公共 CDN`);

        // 仅保留首屏关键样式，<head> 体积应控制在 30 KB 以内（原 257 KB）
        const headKB = Buffer.byteLength(head, 'utf8') / 1024;
        assert.ok(headKB < 30, `${label} <head> 体积 ${headKB.toFixed(1)} KB 应小于 30 KB`);

        // 统计所有同步可执行 <script> 体积，应控制在 10 KB 以内（原 440 KB）
        let syncJsBytes = 0;
        const scriptRe = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
        let m;
        while ((m = scriptRe.exec(html)) !== null) {
            const typeMatch = m[1].match(/type\s*=\s*["']([^"']+)["']/i);
            const type = typeMatch ? typeMatch[1].toLowerCase() : 'text/javascript';
            if (type.includes('javascript')) syncJsBytes += Buffer.byteLength(m[0], 'utf8');
        }
        const syncJsKB = syncJsBytes / 1024;
        assert.ok(syncJsKB < 10, `${label} 同步可执行 JS 体积 ${syncJsKB.toFixed(1)} KB 应小于 10 KB`);

        // 验证大体积样式与业务脚本已转为 text/plain 并由 FCP 门控的 hk-boot 按需启动
        assert.match(html, /<script type="text\/plain" id="hk-deferred-styles">/);
        assert.match(html, /<script type="text\/plain" id="hk-core-js">/);
        assert.match(html, /<script type="text\/plain" id="hk-lens-js">/);
        assert.match(html, /<script id="hk-boot">[\s\S]*__hkBootNow[\s\S]*first-contentful-paint/);

        // FA 镜头数据不再重复打包进可执行 coreJS，改为按需解析 #fa-lens-data-raw
        const coreStart = html.indexOf('id="hk-core-js"');
        const coreEnd = html.indexOf('</script>', coreStart);
        const coreContent = html.slice(coreStart, coreEnd);
        assert.doesNotMatch(coreContent, /window\.FA_LENSES\s*=\s*\[/, `${label} coreJS 不应重复内联 FA_LENSES 数据数组`);
    }
});

test('首屏早期点击视图切换可同步触发 __hkBootNow 且导出时清理运行时注入节点', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
    assert.match(indexHtml, /function\s+switchView\(name\)[\s\S]{0,160}__hkBootNow/);
    const appJs = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');
    assert.match(appJs, /\[data-hk-runtime-injected\]/);
    const updaterJs = fs.readFileSync(path.join(ROOT, 'src', 'material-updater.js'), 'utf8');
    assert.match(updaterJs, /\[data-hk-runtime-injected\]/);
});

test('首屏首页不包含 opacity:0 入场延迟与卡片 backdrop-filter 模糊阻塞', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
    assert.doesNotMatch(indexHtml, /@keyframes\s+toolCardIn/i);
    assert.doesNotMatch(indexHtml, /@keyframes\s+toolTitleIn/i);
    assert.match(indexHtml, /body\.is-hydrated\s+\.view\.active/);

    const toolCardRule = indexHtml.match(/\.tool-card\s*\{[^}]*\}/);
    assert.ok(toolCardRule, '.tool-card 样式应存在');
    assert.doesNotMatch(toolCardRule[0], /backdrop-filter/i);
});

test('弯头线缆装配参考首屏默认不触发外网目录请求，仅在进入视图时按需加载', () => {
    const assemblyJs = fs.readFileSync(path.join(ROOT, 'src', 'assembly.js'), 'utf8');
    assert.match(assemblyJs, /if\s*\(dom\.root\.classList\.contains\('active'\)\)\s*\{\s*loadPublicCameraAssets\(\);/);
    assert.match(assemblyJs, /event\.detail\s*===\s*'preview3d'[\s\S]*loadPublicCameraAssets\(\)/);
});

test('material-updater 不在脚本解析期同步 cloneNode 整棵 DOM', () => {
    const updaterJs = fs.readFileSync(path.join(ROOT, 'src', 'material-updater.js'), 'utf8');
    assert.doesNotMatch(updaterJs, /const\s+template\s*=\s*document\.documentElement\.cloneNode\(true\)/);
    assert.match(updaterJs, /function\s+ensureTemplate\(\)/);
});

test('首页不包含多余的平台能力标签行（数据驱动 / 支持 BOM 导出 / 可离线交付）', t => {
    const { cn, en } = buildTempHtml(t);
    for (const [label, html] of [['CN', cn], ['EN', en]]) {
        assert.doesNotMatch(html, /id="homeMeta"|class="home-meta"|renderHomeMeta|homeMetaData|homeMetaBom|homeMetaOffline/,
            `${label} 构建产物不应包含 homeMeta 相关 DOM、样式或脚本`);
        assert.doesNotMatch(html, /数据驱动|支持 BOM 导出|可离线交付|Data-driven|Offline-ready/,
            `${label} 构建产物不应包含多余的首页能力标签文案`);
        const heroMatch = html.match(/<div class="home-hero">[\s\S]*?<\/div>/);
        assert.ok(heroMatch, `${label} 应包含 .home-hero 区块`);
        assert.doesNotMatch(heroMatch[0], /hk-tag|hk-space/, `${label} .home-hero 不应渲染标签行`);
    }
});
