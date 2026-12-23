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

        // 精简后的 <head> 应显著小于未精简前的 335 KB
        const headKB = Buffer.byteLength(head, 'utf8') / 1024;
        assert.ok(headKB < 270, `${label} <head> 体积 ${headKB.toFixed(1)} KB 应小于 270 KB`);
    }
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
