/**
 * build.js - 将 src/ 下的源码合并为单 HTML 文件
 *
 * 用法: node build.js [CN输出文件名] [EN输出文件名]
 * 默认输出: Hikrobot_选型工具_V2.4.html / Hikrobot_Selection_Tool_V2.2.html
 */
const fs = require('fs');
const path = require('path');
const { validateCSV, formatReport } = require('./scripts/validate-data.js');

const SRC_DIR = path.join(__dirname, 'src');

// ===== HIKROBOT 设计系统资源 =====
// 开发态通过 link/@import 加载，构建态递归内联，确保导出的中文版仍可 file:// 离线打开。
const hkTokens = fs.readFileSync(path.join(SRC_DIR, 'hk-tokens.css'), 'utf-8');
const hkBase = fs.readFileSync(path.join(SRC_DIR, 'hk-base.css'), 'utf-8');
function inlineCssImports(cssText, baseDir) {
    return cssText.replace(/@import\s+url\(["']([^"']+)["']\)\s*;?/g, function(_, rel) {
        const filePath = path.resolve(baseDir, rel);
        return fs.existsSync(filePath) ? inlineCssImports(fs.readFileSync(filePath, 'utf-8'), path.dirname(filePath)) : _;
    });
}
function minifyCss(cssText) {
    // 安全精简 CSS：保留双/单引号字符串（如 data: URI）与 calc() 运算符空格，移除注释与多余空白
    const strings = [];
    const masked = cssText
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(["'])(?:\\.|(?!\1)[^\\\r\n])*\1/g, m => {
            strings.push(m);
            return '__CSS_STR_' + (strings.length - 1) + '__';
        });
    const compact = masked
        .replace(/\s*[\r\n]+\s*/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s*([{};,])\s*/g, '$1')
        .replace(/;\}/g, '}')
        .trim();
    return compact.replace(/__CSS_STR_(\d+)__/g, (_, i) => strings[Number(i)]);
}

const hkComponents = inlineCssImports(fs.readFileSync(path.join(SRC_DIR, 'hk-components.css'), 'utf-8'), SRC_DIR);
const hkDesignCss = minifyCss(hkTokens + '\n' + hkBase + '\n' + hkComponents);
const hkCriticalCss = minifyCss(fs.readFileSync(path.join(SRC_DIR, 'hk-critical.css'), 'utf-8'));

// ===== CSV 数据源 =====
const CSV_FILE = path.join(__dirname, '硬件配单表数据源_V2.3.csv');
const EN_CSV_FILE = path.join(__dirname, 'Overseas Data_V2.0_Sheet1.csv');

let enCsvData = '';
try { enCsvData = fs.readFileSync(EN_CSV_FILE, 'utf-8'); console.log('EN CSV 已加载: ' + EN_CSV_FILE + ' (' + (enCsvData.length / 1024).toFixed(0) + ' KB)'); }
catch(e) { console.warn('警告: 未找到 EN CSV 文件 (' + e.message + ')，英文版离线模式不可用'); }

function extractVersion(filePath) {
    const m = path.basename(filePath).match(/[Vv]?\d+\.\d+/);
    return m ? ((m[0][0] === 'V' || m[0][0] === 'v') ? 'V' + m[0].slice(1) : m[0]) : '';
}
/**
 * CSV 解析器 — 正确处理引号内换行（与 app.js parseCSV 一致）
 * 逐字符扫描而非按行分割，确保多行字段不被截断
 */
function parseCSV(text) {
    // 去除 BOM (U+FEFF)
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = [], rRow = [];
    let cur = '', inQuotes = false, i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (i + 1 < text.length && text[i + 1] === '"') { cur += '"'; i += 2; continue; }
                else { inQuotes = false; i++; }
            } else { cur += ch; i++; }
        } else {
            if (ch === '"') { inQuotes = true; i++; }
            else if (ch === ',') { rRow.push(cur); cur = ''; i++; }
            else if (ch === '\n') { rRow.push(cur); rows.push(rRow.slice()); rRow.length = 0; cur = ''; i++; }
            else if (ch === '\r') { i++; }
            else { cur += ch; i++; }
        }
    }
    if (cur || rRow.length > 0) { rRow.push(cur); rows.push(rRow); }
    return rows.filter(row => row.length > 0 && !(row.length === 1 && row[0] === ''));
}

// ===== CSV Tag 引用完整性校验 =====
function loadDevCSV() {
    console.warn('未配置物料包，使用本地 V2.3 CSV 构建 R0 开发版');
    const csvData = fs.readFileSync(CSV_FILE, 'utf-8');
    const validation = validateCSV(csvData);
    console.log(formatReport(validation, path.basename(CSV_FILE)));
    if (validation.errors.length > 0) {
        throw new Error('CSV 数据校验失败，请先修复错误后再构建');
    }
    (function() {
        function parseTags(str) {
            return (str || '').split(';').map(function(t) { return t.trim().toLowerCase(); }).filter(function(t) { return t !== ''; });
        }

        const rows = parseCSV(csvData);
        if (rows.length > 1) {
            var h = rows[0];
            function ci(name) { var idx = h.indexOf(name); return idx; }
            const col = {
                camTag: ci('相机标签'), linkTag: ci('联动标签'), linkTag2: ci('第二级联动标签'),
                matchTag: ci('匹配标签'), matchTag2: ci('第二级匹配标签'), matchTag3: ci('第三级匹配标签'),
                depTag: ci('依赖标签'),
                model: ci('型号'), desc: ci('描述'), code: ci('物料编码')
            };

            var sourceTags = {}, refTags = {};
            var tagSources = {}, tagRefs = {};

            for (var i = 1; i < rows.length; i++) {
                var row = rows[i];
                var label = row[col.desc] || row[col.code] || row[col.model] || ('行' + (i + 1));

                // 来源标签：相机标签 + 联动标签
                [col.camTag, col.linkTag, col.linkTag2].forEach(function(idx) {
                    if (idx < 0 || idx >= row.length) return;
                    parseTags(row[idx]).forEach(function(t) {
                        sourceTags[t] = true;
                        if (!tagSources[t]) tagSources[t] = [];
                        if (tagSources[t].indexOf(label) === -1) tagSources[t].push(label);
                    });
                });

                // 引用标签：匹配标签 + 依赖标签
                [col.matchTag, col.matchTag2, col.matchTag3, col.depTag].forEach(function(idx) {
                    if (idx < 0 || idx >= row.length) return;
                    parseTags(row[idx]).forEach(function(t) {
                        refTags[t] = true;
                        if (!tagRefs[t]) tagRefs[t] = [];
                        if (tagRefs[t].indexOf(label) === -1) tagRefs[t].push(label);
                    });
                });
            }

            var orphanTags = Object.keys(refTags).filter(function(t) { return !sourceTags[t]; });
            var unusedTags = Object.keys(sourceTags).filter(function(t) { return !refTags[t]; });

            console.log('\n[tag 校验] 共扫描 ' + (rows.length - 1) + ' 条数据');
            console.log('[tag 校验] 来源标签 (CAM_TAG + LINK_TAG): ' + Object.keys(sourceTags).length + ' 个');
            console.log('[tag 校验] 引用标签 (MATCH_TAG + DEP_TAG): ' + Object.keys(refTags).length + ' 个');

            if (orphanTags.length > 0) {
                console.log('\n⚠ 孤儿引用 (写了但没有来源打过):');
                orphanTags.forEach(function(t) {
                    var refs = (tagRefs[t] || []).slice(0, 3).join(', ');
                    console.log('  × "' + t + '" — 出现在 ' + refs + ' 的匹配/依赖标签');
                });
            }

            if (unusedTags.length > 0) {
                console.log('\nℹ 未使用的来源标签 (打出来了但没配件引用):');
                unusedTags.forEach(function(t) {
                    var srcs = (tagSources[t] || []).slice(0, 3).join(', ');
                    console.log('  → "' + t + '" — ' + srcs + ' 打了此标签');
                });
            }

            if (orphanTags.length > 0) {
                console.log('\n⚠ 发现 ' + orphanTags.length + ' 个孤儿引用，请检查 CSV 标签拼写\n');
            } else {
                console.log('\n[tag 校验] 通过 ✓\n');
            }
        }
    })();
    return parseCSVAndBuildCam(csvData, "CN");
}

// ===== 读取所有源文件 =====
const html = fs.readFileSync(path.join(SRC_DIR, 'index.html'), 'utf-8');
const css  = fs.readFileSync(path.join(SRC_DIR, 'style.css'), 'utf-8');
const hkHelpers = fs.readFileSync(path.join(SRC_DIR, 'hk-helpers.js'), 'utf-8');

// 核心 JS（小，同步执行，不阻塞渲染）
const utils = fs.readFileSync(path.join(SRC_DIR, 'utils.js'), 'utf-8');
const store = fs.readFileSync(path.join(SRC_DIR, 'store.js'), 'utf-8');
	const i18nSrc = fs.readFileSync(path.join(SRC_DIR, 'i18n.js'), 'utf-8');
	// 解析 i18n，生成单一语言版本
	let CN_I18N, EN_I18N;
	(function() {
		global.window = {};
		var i18n, currLang;
		eval(i18nSrc);
		CN_I18N = 'var i18n, currLang;\ncurrLang = "cn";\ni18n = {cn: ' + JSON.stringify(i18n.cn) + '};\nwindow.currLang = currLang;';
		EN_I18N = 'var i18n, currLang;\ncurrLang = "en";\ni18n = {en: ' + JSON.stringify(i18n.en) + '};\nwindow.currLang = currLang;';
		delete global.window;
	})();
	const csvParser = fs.readFileSync(path.join(SRC_DIR, 'csv-parser.js'), 'utf-8');
	const tagMatcher = fs.readFileSync(path.join(SRC_DIR, 'tag-matcher.js'), 'utf-8');
const js   = fs.readFileSync(path.join(SRC_DIR, 'app.js'), 'utf-8');
const irEval = fs.readFileSync(path.join(SRC_DIR, 'ir-eval.js'), 'utf-8');
const faData = fs.readFileSync(path.join(SRC_DIR, 'fa-data.js'), 'utf-8');
const fa = fs.readFileSync(path.join(SRC_DIR, 'fa.js'), 'utf-8');
const lpc = fs.readFileSync(path.join(SRC_DIR, 'lens-param-calc.js'), 'utf-8');
const bundleTool = fs.readFileSync(path.join(SRC_DIR, 'bundle-tool.js'), 'utf-8');

// 镜头 JS（大，延迟加载）
const lens = fs.readFileSync(path.join(SRC_DIR, 'lens.js'), 'utf-8');
const lensUI = fs.readFileSync(path.join(SRC_DIR, 'lens-ui.js'), 'utf-8');
const lensDataLazy = fs.readFileSync(path.join(SRC_DIR, 'lens-data-lazy.js'), 'utf-8');

// ===== 将 lens-data.js 编译为纯 JSON（嵌入 text/plain script 标签） =====
// 好处：600 KB 数据不做 JS 解析，仅作为 DOM 文本节点，JSON.parse 延迟到首次使用
const lensDataSrc = fs.readFileSync(path.join(SRC_DIR, 'lens-data.js'), 'utf-8');
eval(lensDataSrc);
const lensJsonRaw = JSON.stringify({ LENS_HIK: LENS_HIK, LENS_COMP: LENS_COMP });
// 转义 </script 防止提前闭合标签（> 本身不需要转义，HTML 规范只认 </script\s*>）
const lensJsonEscaped = lensJsonRaw.replace(/<\/(?=script)/gi, '<\\/');
const lensDataBlock = '<script type="text/plain" id="lens-data-raw">\n' + lensJsonEscaped + '\n</script>';

// ===== 将 FA 镜头数据编译为纯 JSON（嵌入 text/plain script 标签） =====
global.window = {};
eval(faData);
const faJsonRaw = JSON.stringify(global.window.FA_LENSES || []);
delete global.window;
const faJsonEscaped = faJsonRaw.replace(/<\/(?=script)/gi, '<\\/');
const faDataBlock = '<script type="text/plain" id="fa-lens-data-raw">\n' + faJsonEscaped + '\n</script>';

// ===== Logo base64 内联 =====
const logoPath = path.join(SRC_DIR, 'logo-white.png');
let logoDataUri = '';
if (fs.existsSync(logoPath)) {
    const logoBuf = fs.readFileSync(logoPath);
    logoDataUri = 'data:image/png;base64,' + logoBuf.toString('base64');
}

// ===== 分组 JS =====
// 核心 JS（去重 faData，改为按需解析 #fa-lens-data-raw，且在首帧绘制后再惰性注入执行）
function makeCoreJS(i18nBlock) {
	return hkHelpers.trim() + '\n\n' + utils.trim() + '\n\n' + store.trim() + '\n\n' + i18nBlock + '\n\n' + csvParser.trim() + '\n\n' + tagMatcher.trim() + '\n\n' + js.trim() + '\n\n' + bundleTool.trim() + '\n\n' + fa.trim() + '\n\n' + lpc.trim() + '\n\n' + irEval.trim();
}

// ===== CSV 解析工厂（为每个语言版本分别解析） =====
function parseCSVAndBuildCam(csvText, label) {
    var result = { rows: [], camBlock: "", version: "" };
    if (!csvText) return result;
    result.rows = parseCSV(csvText);
    console.log(label + " CSV 解析完成: " + result.rows.length + " 行（含表头）");
    if (result.rows.length > 1) {
        var h = result.rows[0];
        function colIdx(name) { var idx = h.indexOf(name); return idx >= 0 ? idx : -1; }
        var c = {
            cat: colIdx("分类"), model: colIdx("型号"), ver: colIdx("版本"),
            res: colIdx("分辨率"), pixel: colIdx("像元"),
            sensor: colIdx("Sensor型号"), mount: colIdx("镜头接口"), bf: colIdx("法兰后焦")
        };
        var camData = {};
        for (var i = 1; i < result.rows.length; i++) {
            var r = result.rows[i];
            if ((r[0] || "").trim() !== "相机") continue;
            var cat = (r[c.cat] || "").trim(), model = (r[c.model] || "").trim(), ver = (r[c.ver] || "").trim();
            if (!cat || !model || !ver) continue;
            if (!camData[cat]) camData[cat] = { models: {} };
            if (!camData[cat].models[model]) camData[cat].models[model] = { versions: {} };
            if (!camData[cat].models[model].versions[ver]) {
                camData[cat].models[model].versions[ver] = {
                    res: (r[c.res] || "").trim(), pixel: (r[c.pixel] || "").trim(),
                    mount: (r[c.mount] || "").trim(), sensor: (r[c.sensor] || "").trim(),
                    bf: (r[c.bf] || "").trim()
                };
            }
        }
        var jsonRaw = JSON.stringify(camData);
        var jsonEsc = jsonRaw.replace(/<\/(?=script)/gi, "<\\/");
        result.camBlock = "<script type=\"text/plain\" id=\"cam-data-raw\">\n" + jsonEsc + "\n</script>";
        console.log(label + " 相机数据已构建");
    }
    return result;
}

function inlineJSON(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c');
}
const updater = fs.readFileSync(path.join(SRC_DIR, 'material-updater.js'), 'utf8');
if (!updater.trim() || /<\/script/i.test(updater)) throw Error('更新脚本为空或无法内联');
var enData = parseCSVAndBuildCam(enCsvData, "EN");

// 镜头逻辑（不含数据，同步执行 — 注册 match 函数 + requestIdleCallback 延迟解析）
const lensJS = lensDataLazy.trim() + "\n\n" + lens.trim() + "\n\n" + lensUI.trim();

// 公开配单是中文数据源，英文版继续独立使用海外 CSV。
const assemblyCss = fs.readFileSync(path.join(SRC_DIR, 'assembly.css'), 'utf8');
const assemblyJS = ['assembly.js', 'catalog-update.js']
    .map(file => fs.readFileSync(path.join(SRC_DIR, file), 'utf8')).join('\n');

// ===== 首帧后按需启动器（保证首次绘制不被大体积样式和脚本阻塞） =====
const bootScript = `<script id="hk-boot">
(function(){
    var booted = false;
    function runBlock(id) {
        var el = document.getElementById(id);
        if (!el || !el.textContent) return;
        var s = document.createElement('script');
        s.setAttribute('data-hk-runtime-injected', '1');
        s.textContent = el.textContent;
        document.body.appendChild(s);
    }
    function boot() {
        if (booted) return;
        booted = true;
        var cssEl = document.getElementById('hk-deferred-styles');
        if (cssEl && cssEl.textContent) {
            var st = document.createElement('style');
            st.setAttribute('data-hk-runtime-injected', '1');
            st.textContent = cssEl.textContent;
            document.head.appendChild(st);
        }
        runBlock('hk-core-js');
        try { if (typeof hk !== 'undefined') window.__hk = hk; } catch (e) {}
        runBlock('hk-lens-js');
        runBlock('material-updater');
        if (typeof window.onload === 'function') window.onload(new Event('load'));
        if (typeof window.renderHomeMeta === 'function') window.renderHomeMeta();
    }
    window.__hkBootNow = boot;
    if (typeof PerformanceObserver === 'function') {
        try {
            var po = new PerformanceObserver(function(list) {
                var entries = list.getEntries();
                for (var i = 0; i < entries.length; i++) {
                    if (entries[i].name === 'first-contentful-paint') {
                        po.disconnect();
                        setTimeout(boot, 0);
                        return;
                    }
                }
            });
            po.observe({ type: 'paint', buffered: true });
        } catch (e) {}
    }
    setTimeout(boot, 450);
})();
</script>`;

function escapeScriptText(code) {
    return code.replace(/<\/(?=script)/gi, '<\\/');
}

// ===== 构建输出（分别生成中英文版本） =====
function buildLangOutput(i18nBlock, csvDataRef, camBlock, version, langCode, materialBlocks = "") {
    var coreJS = makeCoreJS(i18nBlock);
    if (langCode === 'cn') coreJS += '\n' + assemblyJS;
    var deferredCss = hkDesignCss + '\n' + minifyCss(css) + (langCode === 'cn' ? '\n' + minifyCss(assemblyCss) : '');
    var result = html
        .replace(/<!-- cn-only -->([\s\S]*?)<!-- \/cn-only -->/g, (_, block) => langCode === 'cn' ? block : '')
        .replace(/\s*<link rel="stylesheet" href="assembly\.css">/g, '')
        .replace("<link rel=\"stylesheet\" href=\"style.css\">", () => "<style>\n" + hkCriticalCss + "\n</style>")
        .replace(/\s*<link rel="stylesheet" href="hk-(?:tokens|base|components)\.css">/g, '')
        .replace(/<script\s+src="[^"]+\.js"><\/script>\s*/g, "")
        .replace("src=\"logo-white.png\"", "src=\"" + logoDataUri + "\"")
        // 移除语言切换按钮
        .replace(/<button[^>]*lang-toggle-btn[^>]*>[\s\S]*?<\/button>/, "")
        // 修改浏览器标签页标题
        .replace("<title>Hikrobot 选型平台</title>", "<title>" + (langCode === "en" ? "Hikrobot Selection Platform" : "Hikrobot 选型平台") + "</title>");

    // 英文版 2.5D 标签改为 wip
    if (langCode === "en") {
        result = result.replace('class="tool-tag ready" data-i18n="tagReady">', 'class="tool-tag wip" data-i18n="tagWip">');
    }


    let csvJsonBlock = '';
    if (csvDataRef.rows.length > 0) {
        const jsonStr = JSON.stringify(csvDataRef.rows);
        const jsonEscaped = langCode === "cn" ? inlineJSON(csvDataRef.rows) : jsonStr.replace(/<\/(?=script)/gi, "<\\/");
        csvJsonBlock = "<script type=\"text/plain\" id=\"csv-json-data\">\n" + jsonEscaped + "\n</script>";
        result = result
            .replace("var isOfflineMode = false;", "var isOfflineMode = true;")
            .replace("var __INJECTED_VERSION__ = \"\";", "var __INJECTED_VERSION__ = \"" + version + "\";");
    }

    const deferredStylesBlock = '<script type="text/plain" id="hk-deferred-styles">\n' + escapeScriptText(deferredCss) + '\n</script>';
    const runtimeBlocks = "\n" + deferredStylesBlock + "\n"
        + lensDataBlock + "\n"
        + camBlock + "\n"
        + faDataBlock + "\n"
        + csvJsonBlock + "\n"
        + '<script type="text/plain" id="hk-core-js">\n' + escapeScriptText(coreJS) + "\n</script>\n"
        + '<script type="text/plain" id="hk-lens-js">\n' + escapeScriptText(lensJS) + "\n</script>\n"
        + materialBlocks
        + bootScript + "\n";
    // 将数据块和运行时脚本放在 body 结束标签之前，避免部分浏览器对
    // </html> 之后的 script 忽略或延迟执行，导致页面显示“缺少数据源”。
    if (result.includes('</body>')) {
        result = result.replace('</body>', () => runtimeBlocks + '</body>');
    } else {
        result += runtimeBlocks;
    }

    return { result: result, coreJS: coreJS };
}

function build(material, CN_OUT = 'Hikrobot_选型工具_V2.4.html', EN_OUT = 'Hikrobot_Selection_Tool_V2.2.html') {
    const config = material?.config ?? { release: 0, endpoint: '', publicKey: '', updatedAt: '' };
    const materialBlocks = '<script id="material-config" type="application/json">' + inlineJSON(config)
        + '</script>\n<script type="text/plain" id="material-updater">\n' + escapeScriptText(updater) + '\n</script>\n';
    const cnData = material ? {
        rows: material.rows,
        camBlock: '<script type="text/plain" id="cam-data-raw">\n' + inlineJSON(material.cam) + '\n</script>'
    } : loadDevCSV();
    var cn = buildLangOutput(CN_I18N, cnData, cnData.camBlock, "R" + config.release, "cn", materialBlocks);
    var en = buildLangOutput(EN_I18N, enData, enData.camBlock, extractVersion(EN_CSV_FILE), "en");

    // 中文版本
    fs.writeFileSync(path.resolve(__dirname, CN_OUT), cn.result, "utf-8");
    var cnKB = (cn.result.length / 1024).toFixed(0);
    var cnCoreKB = (cn.coreJS.length / 1024).toFixed(0);
    var lkb = (lensJS.length / 1024).toFixed(0);
    console.log("构建完成: " + CN_OUT + " (CN) (" + cnKB + " KB, 核心 " + cnCoreKB + " KB + 镜头 " + lkb + " KB)");

    // 英文版本
    fs.writeFileSync(path.resolve(__dirname, EN_OUT), en.result, "utf-8");
    var enKB = (en.result.length / 1024).toFixed(0);
    var enCoreKB = (en.coreJS.length / 1024).toFixed(0);
    console.log("构建完成: " + EN_OUT + " (EN) (" + enKB + " KB, 核心 " + enCoreKB + " KB + 镜头 " + lkb + " KB)");
}

if (require.main === module) {
    build(require('./scripts/material-package').loadMaterial(), process.argv[2], process.argv[3]);
}
module.exports = { build };
