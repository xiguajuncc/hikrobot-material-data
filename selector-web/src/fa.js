/**
 * fa.js - FA镜头选型工具
 *
 * 参考 Hikrobot 官方选型工具逻辑：
 *   1. 用户输入传感器尺寸 + 目标视野(FOV) + 工作距离(WD)
 *   2. 计算所需倍率 β = Sensor / FOV
 *   3. 推荐焦距 f_recommended = WD * β / (1+β) （高斯公式）
 *   4. 逐镜头校验实际倍率 β_actual = f / (WD - f + x)
 *   5. 筛选条件: β_actual ≤ β_target、WD ≥ minWD、芯片匹配、β 范围
 *   6. 按焦距接近度排序
 */

/* ===== 传感器尺寸通过相机型号选择 ===== */

/** 懒加载 FA 镜头数据（优先复用 window.FA_LENSES，否则按需解析 #fa-lens-data-raw） */
function hkGetFaLenses() {
    if (Array.isArray(window.FA_LENSES) && window.FA_LENSES.length > 0) {
        return window.FA_LENSES;
    }
    var el = document.getElementById('fa-lens-data-raw');
    if (el && el.textContent && el.textContent.length > 2) {
        try {
            var parsed = JSON.parse(el.textContent);
            if (Array.isArray(parsed)) {
                window.FA_LENSES = parsed;
                return parsed;
            }
        } catch (e) { /* ignore */ }
    }
    return window.FA_LENSES || [];
}
window.hkGetFaLenses = hkGetFaLenses;

/* ===== 初始化 ===== */
function faInit() {
    // 初始化相机下拉（FA_CAMERA_DATA 已内联在页面中）
    faRefreshCameraSels();
    // 英文版隐藏版本号下拉（数据源版本为中文）
    if (typeof currLang !== 'undefined' && currLang === 'en') {
        var verSel = document.getElementById('fa-cam-ver');
        if (verSel) verSel.closest('.form-group').style.display = 'none';
    }
}

/* ===== 相机型号选择 ===== */

// 系列合并 + 中英翻译：将接口细分（USB/网口/CXP等）合并为统一的系列名，再译成英文
var FA_SERIES_EN = {
    'CH系列面阵相机': 'CH Series',
    'CE系列面阵相机': 'CE Series',
    'CU系列面阵相机': 'CU Series',
    'CA系列面阵相机': 'CA Series',
    'CS系列面阵相机': 'CS Series',
    'CT系列面阵相机': 'CT Series',
    'CB系列面阵相机': 'CB Series',
    'CI系列面阵相机': 'CI Series',
    'CL系列线阵相机': 'CL Series',
};
function faMergeCat(cat) {
    var prefix = cat.substring(0, 2);
    // 中文分类：先合并，再翻译
    var merged;
    if (prefix === 'CL') merged = 'CL系列线阵相机';
    else merged = prefix + '系列面阵相机';
    // 如果原始分类已经是合并后的中文名，直接用它
    if (cat.indexOf('系列') >= 0 && cat === merged) merged = cat;
    // 翻译成英文（仅英文版）
    if (typeof currLang !== 'undefined' && currLang === 'en') {
        return FA_SERIES_EN[merged] || merged;
    }
    return merged;
}

/** 获取 FA 镜头工具的相机数据（优先使用 #cam-data-raw 中的完整传感器数据，并缓存解析结果） */
function _faGetCamData() {
    if (window.__hkCamDataCache && Object.keys(window.__hkCamDataCache).length > 0) {
        window.FA_CAMERA_DATA = window.__hkCamDataCache;
        return window.__hkCamDataCache;
    }
    // 优先从 #cam-data-raw 加载（包含传感器参数）
    var el = document.getElementById('cam-data-raw');
    if (el && el.textContent && el.textContent.length > 10) {
        try {
            var data = JSON.parse(el.textContent);
            if (data && Object.keys(data).length > 0) {
                window.__hkCamDataCache = data;
                window.FA_CAMERA_DATA = data;
                return data;
            }
        } catch(e) { /* ignore */ }
    }
    // 回退到运行时构建的动态数据
    var data = window.FA_CAMERA_DATA || window.faCameraData;
    return data || {};
}

/** 展开合并后的系列名 → 原始分类列表 */
function faExpandCat(mergedCat) {
    var data = _faGetCamData();
    return Object.keys(data).filter(function(cat) {
        return faMergeCat(cat) === mergedCat;
    });
}

/** 刷新相机级联下拉（从 FA_CAMERA_DATA 读取） */
function faRefreshCameraSels() {
    var typeSel = document.getElementById('fa-cam-type');
    if (!typeSel) return;
    if (typeSel.options.length > 1) return;

    var data = _faGetCamData();
    var excludeCats = {'CIS套包':1, 'CIS相机':1, 'CI系列长波':1, 'CI系列短波':1};
    var excludeSeries = {'CI Series':1, 'CI系列面阵相机':1};
    var merged = {};
    Object.keys(data).forEach(function(cat) {
        if (!cat || cat.charAt(0) !== 'C' || excludeCats[cat]) return;
        var m = faMergeCat(cat);
        if (excludeSeries[m]) return;
        merged[m] = true;
    });
    Object.keys(merged).sort().forEach(function(m) {
        typeSel.add(new Option(m, m));
    });
}

function faUpdateFOVVDisabled() {
    var typeSel = document.getElementById('fa-cam-type');
    var fovV = document.getElementById('fa-fov-v');
    var isCL = typeSel.value === 'CL Series' || typeSel.value === 'CL系列线阵相机';
    fovV.disabled = isCL;
    if (isCL) {
        fovV.value = '';
        fovV.placeholder = i18n[currLang].faLineCamNoV;
    } else {
        fovV.placeholder = i18n[currLang].eg80;
    }
}

function faClearResults() {
    document.getElementById('fa-results-body').innerHTML = '';
    document.getElementById('fa-results').classList.add('hidden');
    document.getElementById('fa-empty').classList.add('hidden');
    document.getElementById('fa-count').textContent = '';
    document.getElementById('fa-recommend').classList.add('hidden');
    document.getElementById('fa-rec-warn').classList.add('hidden');
    document.getElementById('fa-conditions').classList.add('hidden');
}

function faOnTypeChange() {
    faClearResults();
    var typeSel = document.getElementById('fa-cam-type');
    var modelSel = document.getElementById('fa-cam-model');
    var verSel = document.getElementById('fa-cam-ver');
    modelSel.innerHTML = '<option value="">' + i18n[currLang].optModel + '</option>';
    verSel.innerHTML = '<option value="">' + i18n[currLang].optVer + '</option>';
    modelSel.disabled = true;
    verSel.disabled = true;
    if (!typeSel.value) return;
    faUpdateFOVVDisabled();
    var data = _faGetCamData();
    var origCats = faExpandCat(typeSel.value);
    var models = {};
    origCats.forEach(function(cat) {
        var catData = data[cat];
        if (!catData || !catData.models) return;
        Object.keys(catData.models).forEach(function(m) {
            models[m] = true;
        });
    });
    Object.keys(models).sort().forEach(function(m) {
        modelSel.add(new Option(m, m));
    });
    modelSel.disabled = false;
}

function faOnModelChange() {
    faClearResults();
    var typeSel = document.getElementById('fa-cam-type');
    var modelSel = document.getElementById('fa-cam-model');
    var verSel = document.getElementById('fa-cam-ver');
    verSel.innerHTML = '<option value="">' + i18n[currLang].optVer + '</option>';
    verSel.disabled = false;
    if (!typeSel.value || !modelSel.value) return;
    var data = _faGetCamData();
    var origCats = faExpandCat(typeSel.value);

    // 收集所有版本并按优先级排序
    var vers = [];
    origCats.forEach(function(cat) {
        var catData = data[cat];
        if (!catData || !catData.models) return;
        var modelData = catData.models[modelSel.value];
        if (!modelData || !modelData.versions) return;
        Object.keys(modelData.versions).forEach(function(v) {
            var d = modelData.versions[v];
            var res = d.res || '';
            var px = d.pixel || '';
            var hasData = res && px && res !== '#N/A' && px !== '#N/A'
                && /(\d+)\s*×\s*(\d+)/.test(res)
                && /([\d.]+)\s*[μµ]m/.test(px);
            vers.push({ ver: v, hasData: hasData });
        });
    });

    // 填充下拉
    var seen = {};
    vers.forEach(function(item) {
        if (!seen[item.ver]) {
            verSel.add(new Option(item.ver, item.ver));
            seen[item.ver] = true;
        }
    });

    // 自动选择最佳版本：优先 标配 有数据 > 中性 有数据 > 任何有数据 > 第一个
    var best = null;
    for (var p = 0; p < vers.length && !best; p++) {
        if (vers[p].ver === '标配' && vers[p].hasData) best = vers[p];
    }
    for (var p = 0; p < vers.length && !best; p++) {
        if (vers[p].ver === '中性' && vers[p].hasData) best = vers[p];
    }
    for (var p = 0; p < vers.length && !best; p++) {
        if (vers[p].hasData) best = vers[p];
    }
    if (!best && vers.length > 0) best = vers[0];

    if (best) {
        verSel.value = best.ver;
        verSel.disabled = true;
        faOnVerChange();
    }
}

function faOnVerChange() {
    faClearResults();
    var typeSel = document.getElementById('fa-cam-type');
    var modelSel = document.getElementById('fa-cam-model');
    var verSel = document.getElementById('fa-cam-ver');
    if (!typeSel.value || !modelSel.value || !verSel.value) return;
    var data = _faGetCamData();
    var origCats = faExpandCat(typeSel.value);
    var cam = null;
    for (var ci = 0; ci < origCats.length && !cam; ci++) {
        var catData = data[origCats[ci]];
        if (!catData || !catData.models) continue;
        var modelData = catData.models[modelSel.value];
        if (!modelData || !modelData.versions) continue;
        cam = modelData.versions[verSel.value];
    }
    if (!cam) return;

    var h = 0, v = 0, method = '';
    var modelName = modelSel.value;

    // 方法1：从分辨率 × 像元计算传感器尺寸
    var resStr = cam.res || '';
    var pxStr = cam.pixel || '';
    var resMatch = resStr.match(/(\d+)\s*×\s*(\d+)/);
    var pxMatch = pxStr.match(/([\d.]+)\s*[μµ]m/);
    if (resMatch && pxMatch) {
        var w = parseInt(resMatch[1], 10);
        var hPx = parseInt(resMatch[2], 10);
        var pxUm = parseFloat(pxMatch[1]);
        if (w > 0 && hPx > 0 && pxUm > 0) {
            h = w * pxUm / 1000;
            v = hPx * pxUm / 1000;
            method = i18n[currLang].faMethodResPx;
            // 保存分辨率用于单像素精度计算
            window._faResW = w;
            window._faResH = hPx;
        }
    }

    // 方法2：回退到传感器型号查询
    if (!h || !v) {
        var sensorRaw = cam.sensor || '';
        var dim = typeof faLookupSensor === 'function' ? faLookupSensor(sensorRaw) : null;
        if (dim) {
            h = dim.h;
            v = dim.v;
            method = i18n[currLang].faMethodSensor;
        }
    }

    if (h && v) {
        document.getElementById('fa-sensor-h').value = Math.round(h * 1000) / 1000;
        document.getElementById('fa-sensor-v').value = Math.round(v * 1000) / 1000;
        document.getElementById('fa-sensor-status').textContent = i18n[currLang].faRecognized + modelName + ' (' + method + ') → ' + (Math.round(h*100)/100) + '×' + (Math.round(v*100)/100) + 'mm';
        document.getElementById('fa-sensor-status').className = 'hint-text fa-sensor-ok';
    } else {
        document.getElementById('fa-sensor-h').value = '';
        document.getElementById('fa-sensor-v').value = '';
        document.getElementById('fa-sensor-status').textContent = i18n[currLang].faParseError;
        document.getElementById('fa-sensor-status').className = 'hint-text fa-sensor-warn';
    }

    // 保存相机镜头接口用于自动匹配
    var cameraMount = cam.mount || '';
    window._faCameraMount = cameraMount;
    window._faCameraModel = modelName;
    var mountDisplay = document.getElementById('fa-camera-mount');
    if (mountDisplay) {
        mountDisplay.textContent = cameraMount || i18n[currLang].faUnspecified;
        mountDisplay.className = cameraMount ? 'fa-mount-ok' : 'hint-text';
    }
    // 保存相机后焦信息用于 M72 镜头过滤
    window._faCameraBf = (cam.bf || '').trim();
    var bfDisplay = document.getElementById('fa-camera-bf');
    if (bfDisplay) {
        bfDisplay.textContent = window._faCameraBf || '--';
    }
    faUpdateDiag();
    faUpdateWorkConditions();
}

function faToggleManual() {
    var camDiv = document.getElementById('fa-camera-sel');
    var manualDiv = document.getElementById('fa-manual-sensor');
    var isCamHidden = camDiv.classList.contains('hidden');
    camDiv.classList.toggle('hidden', !isCamHidden);
    manualDiv.classList.toggle('hidden', isCamHidden);
    // 切入手动模式时清除旧传感器值，避免残留相机数据
    if (isCamHidden) {
        document.getElementById('fa-sensor-h').value = '';
        document.getElementById('fa-sensor-v').value = '';
        document.getElementById('fa-manual-sensor-display').textContent = i18n[currLang].faManualSensorDisplay || '传感器尺寸: --';
        faUpdateDiag();
    }
}

function faCalcManualSensor() {
    var resH = parseInt(document.getElementById('fa-manual-res-h').value, 10);
    var resV = parseInt(document.getElementById('fa-manual-res-v').value, 10);
    var pixel = parseFloat(document.getElementById('fa-manual-pixel').value);
    var display = document.getElementById('fa-manual-sensor-display');
    if (resH > 0 && resV > 0 && pixel > 0) {
        var h = resH * pixel / 1000;
        var v = resV * pixel / 1000;
        document.getElementById('fa-sensor-h').value = Math.round(h * 1000) / 1000;
        document.getElementById('fa-sensor-v').value = Math.round(v * 1000) / 1000;
        display.textContent = (i18n[currLang].faManualSensorDisplay || "传感器尺寸: ").replace(": --", "") + (Math.round(h*100)/100) + ' × ' + (Math.round(v*100)/100) + ' mm';
        faUpdateDiag();
        faUpdateWorkConditions();
    } else {
        document.getElementById('fa-sensor-h').value = '';
        document.getElementById('fa-sensor-v').value = '';
        display.textContent = '传感器尺寸: --';
        faUpdateDiag();
    }
}

function faUpdateDiag() {
    var h = parseFloat(document.getElementById('fa-sensor-h').value) || 0;
    var v = parseFloat(document.getElementById('fa-sensor-v').value) || 0;
    var d = h && v ? Math.round(Math.sqrt(h*h + v*v) * 100) / 100 : '--';
    document.getElementById('fa-sensor-diag').textContent = i18n[currLang].faDiag.replace('--', d);
}

/* ===== FOV 联动：修改 H 时自动计算 V，反之亦然 ===== */
var _faFOVGuard = false;

/* ===== 结果展示模式：1=按工作距离  2=按视野 ===== */
var _faResultsMode = 1;
var _faLastResults = null;   // 缓存最近一次匹配结果
var _faLastCtx = null;       // 渲染上下文

function faSetResultsMode(mode) {
    _faResultsMode = mode;
    document.querySelectorAll('.fa-res-tab').forEach(function(t) {
        t.classList.toggle('active', t.querySelector('input').value === String(mode));
    });
    // 切换模式时重新匹配，确保按视野模式的目标倍率、工作距离校验生效
    if (_faLastResults && _faLastCtx) {
        faRun();
    }
}

function faOnFOVChange(changed) {
    if (_faFOVGuard) return;
    _faFOVGuard = true;

    var sensorH = parseFloat(document.getElementById('fa-sensor-h').value) || 0;
    var sensorV = parseFloat(document.getElementById('fa-sensor-v').value) || 0;
    if (sensorH > 0 && sensorV > 0) {
        if (changed === 'h') {
            var h = parseFloat(document.getElementById('fa-fov-h').value) || 0;
            // 线阵相机（CL系列）FOV V 已禁用，不自动更新
            if (h > 0 && !document.getElementById('fa-fov-v').disabled) {
                document.getElementById('fa-fov-v').value = (h * sensorV / sensorH).toFixed(1);
            }
        } else {
            var v = parseFloat(document.getElementById('fa-fov-v').value) || 0;
            if (v > 0) {
                document.getElementById('fa-fov-h').value = (v * sensorH / sensorV).toFixed(1);
            }
        }
    }
    _faFOVGuard = false;
    faUpdateWorkConditions();
}

function faIsLineScan() {
    var typeSel = document.getElementById('fa-cam-type');
    return typeSel && (typeSel.value === 'CL Series' || typeSel.value === 'CL系列线阵相机');
}

/* ===== 实时更新中间参数（理论焦距、视角、倍率、精度） ===== */
function faUpdateWorkConditions() {
    var sensorH = parseFloat(document.getElementById('fa-sensor-h').value) || 0;
    var sensorV = parseFloat(document.getElementById('fa-sensor-v').value) || 0;
    var fovH = parseFloat(document.getElementById('fa-fov-h').value) || 0;
    var fovV = parseFloat(document.getElementById('fa-fov-v').value) || 0;
    var wd = parseFloat(document.getElementById('fa-wd').value) || 0;
    var isLineScan = faIsLineScan();

    var panel = document.getElementById('fa-conditions');
    // 线阵相机不要求 FOV V
    if (!sensorH || !sensorV || !fovH || !wd) {
        panel.classList.add('hidden');
        return;
    }
    if (!isLineScan && (!fovV || fovV <= 0)) {
        panel.classList.add('hidden');
        return;
    }
    if (sensorH <= 0 || sensorV <= 0 || fovH <= 0 || wd <= 0) {
        panel.classList.add('hidden');
        return;
    }

    var betaTarget = isLineScan ? (sensorH / fovH) : Math.max(sensorH / fovH, sensorV / fovV);
    var fRec = wd * betaTarget / (1 + betaTarget);

    // 视角（度）
    var hAngle = 2 * Math.atan(sensorH / (2 * fRec)) * 180 / Math.PI;
    var vAngle = isLineScan ? null : 2 * Math.atan(sensorV / (2 * fRec)) * 180 / Math.PI;

    // 单像素精度
    var resW = window._faResW || 0;
    var resH = window._faResH || 0;
    var precision = 0;
    if (isLineScan && resW > 0) {
        precision = fovH / resW;
    } else if (resW > 0 && resH > 0) {
        precision = Math.max(fovH / resW, fovV / resH);
    }

    document.getElementById('fa-conditions').classList.remove('hidden');
    document.getElementById('fa-th-f').textContent = fRec.toFixed(1) + ' mm';
    document.getElementById('fa-th-h-angle').textContent = hAngle.toFixed(1) + '°';
    document.getElementById('fa-th-v-angle').textContent = vAngle !== null ? vAngle.toFixed(1) + '°' : 'N/A';
    document.getElementById('fa-th-beta').textContent = betaFormat(betaTarget);
    document.getElementById('fa-th-precision').textContent = precision > 0 ? (precision * 1000).toFixed(2) + ' μm/px' : '--';
}

/* ===== 镜头光学计算 ===== */

/**
 * 计算镜头实际倍率
 * β = f / (WD - f + x - ring)
 * ring 为正值时，分母减小，倍率增大（延长环使镜头前移，减小物距）
 */
function faCalcBeta(f, wd, x, ring) {
    ring = ring || 0;
    var denom = wd - f + x - ring;
    if (denom <= 0) return null;
    return f / denom;
}

/**
 * 计算为达到目标倍率所需的延长环长度
 * ring = WD - f + x - f/β_target
 * 返回负值表示无需延长环（镜头自然倍率已超过目标）
 */
function faCalcRing(f, wd, x, betaTarget) {
    return wd - f + x - f / betaTarget;
}

/* ===== dmax 分组排序（文档 2.5 节第 4 步） ===== */
/**
 * 按靶面接近度分组 + 组内焦距匹配规则：
 * 1. 按 |dmax - D| 升序
 * 2. 同一 dmax 组内：
 *    a. 若有镜头 f === fRec，只输出这些镜头
 *    b. 若无，输出最接近的两个焦距（一个小于 fRec、一个大于 fRec）对应的所有镜头
 *    组内按 |f - fRec| 排序
 */
function faSortByDmaxGroup(candidates, fRec, sensorDiag, mode, userWd, betaTarget) {
    // 按 dmax 分组
    var groups = {};
    candidates.forEach(function(c) {
        var dm = c.lens.dm;
        if (!groups[dm]) groups[dm] = [];
        groups[dm].push(c);
    });

    // dmax 按 |dm - D| 排序
    var dmSorted = Object.keys(groups).map(Number).sort(function(a, b) {
        return Math.abs(a - sensorDiag) - Math.abs(b - sensorDiag);
    });

    var output = [];
    dmSorted.forEach(function(dm) {
        var group = groups[dm];

        if (mode === 2) {
            // 按视野模式：按工作距离接近用户输入值排序
            group.forEach(function(c) {
                var wdBase = c.lens.f / betaTarget + c.lens.f - c.lens.x;
                var ring = 0;
                if (wdBase < c.lens.wdm && c.lens.mo === 'C Mount') {
                    var minB = (c.lens.bx > 0) ? c.lens.bx : 0.001;
                    ring = Math.ceil(minB * c.lens.f);
                }
                c._wdForMode2 = wdBase + ring;
                c._wdDiff = Math.abs(c._wdForMode2 - userWd);
            });
            group.sort(function(a, b) { return a._wdDiff - b._wdDiff; });
            output.push.apply(output, group);
        } else {
            // 模式 1（默认）：检查是否有镜头 f 等于 fRec
            var exact = group.filter(function(c) { return Math.abs(c.lens.f - fRec) < 0.001; });
            if (exact.length > 0) {
                exact.sort(function(a, b) { return a.fDiff - b.fDiff; });
                output.push.apply(output, exact);
            } else {
                // 按焦距排序，找最接近的两个焦距（一个 ≤ fRec，一个 ≥ fRec）
                group.sort(function(a, b) { return a.lens.f - b.lens.f; });
                var belowF = null, aboveF = null;
                for (var i = 0; i < group.length; i++) {
                    if (group[i].lens.f <= fRec) belowF = group[i].lens.f;
                    if (group[i].lens.f >= fRec && aboveF === null) aboveF = group[i].lens.f;
                }
                var selected = [];
                group.forEach(function(c) {
                    if (c.lens.f === belowF || c.lens.f === aboveF) {
                        selected.push(c);
                    }
                });
                selected.sort(function(a, b) { return a.fDiff - b.fDiff; });
                output.push.apply(output, selected);
            }
        }
    });

    return output;
}

/* ===== 主计算逻辑 ===== */
function faRun() {
    var sensorH = parseFloat(document.getElementById('fa-sensor-h').value);
    var sensorV = parseFloat(document.getElementById('fa-sensor-v').value);
    var fovH = parseFloat(document.getElementById('fa-fov-h').value);
    var fovV = parseFloat(document.getElementById('fa-fov-v').value);
    var wd = parseFloat(document.getElementById('fa-wd').value);
    var isLineScan = faIsLineScan();

    if (!sensorH || !sensorV || !fovH || !wd) {
        showToast('请填写传感器尺寸、目标视野和工作距离', 'warning');
        return;
    }
    if (!isLineScan && (!fovV || fovV <= 0)) {
        showToast('请填写目标视野 V', 'warning');
        return;
    }
    if (sensorH <= 0 || sensorV <= 0 || fovH <= 0 || wd <= 0) {
        showToast('参数必须大于 0', 'warning');
        return;
    }

    var sensorDiag = isLineScan ? sensorH : Math.sqrt(sensorH * sensorH + sensorV * sensorV);
    // 所需倍率（线阵相机仅用 H 方向）
    var betaTarget = isLineScan ? (sensorH / fovH) : Math.max(sensorH / fovH, sensorV / fovV);
    // 推荐焦距（高斯透镜公式）
    var fRec = wd * betaTarget / (1 + betaTarget);

    // 显示推荐焦距
    document.getElementById('fa-rec-value').textContent = fRec.toFixed(1) + ' mm';
    document.getElementById('fa-recommend').classList.remove('hidden');
    document.getElementById('fa-rec-label').textContent = i18n[currLang].faRecLabel;

    // 清空旧结果
    var tbody = document.getElementById('fa-results-body');
    var empty = document.getElementById('fa-empty');
    var card = document.getElementById('fa-results');
    var count = document.getElementById('fa-count');
    tbody.innerHTML = '';
    card.classList.add('hidden');
    empty.classList.add('hidden');
    count.textContent = '';

    var cameraMount = window._faCameraMount || '';
    var lenses = hkGetFaLenses();
    var candidates = [];

    for (var i = 0; i < lenses.length; i++) {
        var lens = lenses[i];
        // 自动匹配相机镜头接口 + 转接环支持
        var adapter = '';
        if (cameraMount) {
            if (lens.mo === cameraMount) {
                // 原生接口匹配，无需转接环
            } else if (typeof faFindAdapter === 'function') {
                adapter = faFindAdapter(cameraMount, lens.mo, isLineScan, window._faCameraModel || '');
                if (!adapter) continue;
            } else {
                continue;
            }
        } else if (window._faCameraModel) {
            // 已选相机但无镜头接口信息，无法匹配任何镜头
            continue;
        }

        // 步骤1b：法兰后焦匹配（M72 镜头）
        var cameraBf = window._faCameraBf || '';
        var lensBf = (lens.bf || '').trim();
        if (cameraBf && lensBf) {
            var lensBfs = lensBf.split(';');
            if (lensBfs.indexOf(cameraBf) < 0) continue;
        }

        // 步骤2：芯片靶面匹配（传感器对角线 ≤ 镜头靶面范围上限）

        if (sensorDiag > lens.dm) continue;

        // 延长环计算：仅 C Mount 镜头可在 WD 低于最小工作距离时加环（用于近摄聚焦）
        var ringFinal = 0, betaActual, hfinal, vfinal;
        if (wd < lens.wdm && lens.mo === 'C Mount') {
            var minB = (lens.bx > 0) ? lens.bx : 0.001;
            ringFinal = Math.ceil(minB * lens.f);
        }
        // 计算实际倍率
        betaActual = faCalcBeta(lens.f, wd, lens.x, ringFinal);
        if (betaActual === null) continue;
        hfinal = sensorH / betaActual;
        vfinal = sensorV / betaActual;

        // 步骤3：β 范围校验
        var bn = lens.bn || 0;
        if (betaActual < bn) continue;
        // 使用延长环时，bx 上限自然会被突破（环用于近摄工况），跳过校验
        if (ringFinal <= 0) {
            var bx = lens.bx || Infinity;
            if (bx === 0) bx = Infinity;
            if (betaActual > bx) continue;
        }

        // 按视野模式还要校验“目标倍率”本身，否则镜头可能在用户输入 WD
        // 下满足倍率范围，但按目标 FOV 反算出的 WD/倍率已经超出镜头能力。
        if (_faResultsMode === 2) {
            var targetWdBase = lens.f / betaTarget + lens.f - lens.x;
            var targetNeedsExtension = targetWdBase < lens.wdm;
            var targetBx = lens.bx || Infinity;

            // 目标倍率也不能低于镜头的最小倍率。
            if (betaTarget < bn) continue;

            // 目标工作距离低于镜头最小工作距离时，仅 C Mount 支持延长环补偿。
            if (targetNeedsExtension && lens.mo !== 'C Mount') continue;

            // 目标倍率超过镜头上限时，仅允许“C Mount + 需要延长环”的近摄场景。
            if (betaTarget > targetBx && !(targetNeedsExtension && lens.mo === 'C Mount')) continue;
        }

        candidates.push({
            lens: lens,
            betaActual: betaActual,
            ringFinal: ringFinal,
            adapter: adapter,
            fovH: hfinal,
            fovV: vfinal,
            fDiff: Math.abs(lens.f - fRec),
            dDiff: Math.abs(lens.dm - sensorDiag)
        });
    }

    // 按 dmax 分组排序
    var results = faSortByDmaxGroup(candidates, fRec, sensorDiag, _faResultsMode || 1, wd, betaTarget);

    // 取前 10 个
    if (results.length > 10) results.length = 10;

    // 缓存结果和上下文用于模式切换时重新渲染
    _faLastResults = results;
    _faLastCtx = {
        fovH: fovH, fovV: fovV, sensorH: sensorH, sensorV: sensorV,
        wd: wd, isLineScan: isLineScan, betaTarget: betaTarget,
        tbody: tbody, empty: empty, card: card, count: count
    };
    faRenderResults(results, _faLastCtx);

    // 无结果提示
    if (results.length === 0) {
        document.getElementById('fa-rec-warn').textContent = i18n[currLang].faEmpty;
        document.getElementById('fa-rec-warn').classList.remove('hidden');
    } else {
        document.getElementById('fa-rec-warn').classList.add('hidden');
    }
}

/* ===== 按当前模式渲染结果表 ===== */
function faRenderResults(results, ctx) {
    var mode = _faResultsMode || 1;
    var tbody = ctx.tbody;
    var empty = ctx.empty;
    var card = ctx.card;
    var count = ctx.count;
    tbody.innerHTML = '';

    if (results.length === 0) {
        card.classList.add('hidden');
        empty.classList.remove('hidden');
        return;
    }

    card.classList.remove('hidden');
    empty.classList.add('hidden');
    count.textContent = i18n[currLang].faMatchCount.replace('{n}', results.length);

    for (var i = 0; i < results.length; i++) {
        var r = results[i];
        var tr = document.createElement('tr');
        var displayWD, displayH, displayV, displayBeta, ringDisplay;
        var lens = r.lens;

        if (mode === 1) {
            // 按工作距离：显示用户输入的 WD 和计算的理论 FOV
            displayWD = ctx.wd;
            displayH = r.fovH;
            displayV = r.fovV;
            displayBeta = r.betaActual;
            ringDisplay = r.ringFinal;
        } else {
            // 按视野：重新计算达到目标 FOV 所需的 WD 和接圈
            var wdBase = lens.f / ctx.betaTarget + lens.f - lens.x;
            var ringDisplay2 = 0;
            if (wdBase < lens.wdm && lens.mo === 'C Mount') {
                var minB = (lens.bx > 0) ? lens.bx : 0.001;
                ringDisplay2 = Math.ceil(minB * lens.f);
            }
            displayWD = wdBase + ringDisplay2;
            displayH = ctx.fovH;
            displayV = ctx.fovV;
            displayBeta = ctx.betaTarget;
            ringDisplay = ringDisplay2;
        }

        tr.innerHTML =
            '<td class="fa-model">' + lens.m + '</td>' +
            '<td>' + lens.f + '</td>' +
            '<td>' + displayWD.toFixed(1) + '</td>' +
            '<td>' + betaFormat(displayBeta) + '</td>' +
            '<td>' + (ringDisplay > 0 ? ringDisplay : '/') + '</td>' +
            '<td>' + (r.adapter || '/') + '</td>' +
            '<td>' + displayH.toFixed(1) + '</td>' +
            '<td>' + (ctx.isLineScan ? 'N/A' : displayV.toFixed(1)) + '</td>' +
            '<td>' + (lens.ch || '--') + '</td>' +
            '<td>' + lens.mo + '</td>';
        tbody.appendChild(tr);
    }
}

/* ===== 辅助格式化 ===== */
function betaFormat(b) {
    if (b >= 1) return b.toFixed(3);
    if (b >= 0.01) return b.toFixed(4);
    return b.toFixed(6);
}

function formatWDMax(f, x, wdmin) {
    // 估算最大可用工作距离（β = bn 时）
    var bn = 0.001; // 假设最小有用倍率
    var wdmax = f / bn + f - x;
    if (wdmax > 10000) return '>10m';
    if (wdmax > 1000) return (wdmax/1000).toFixed(1) + 'm';
    return Math.round(wdmax) + '';
}

/* ===== 从 CSV camDB 动态构建 FA 相机数据 ===== */

/**
 * 从 CSV 解析后的 camDB 数组构建 FA_CAMERA_DATA 对象
 * CSV 列索引: 1=分类, 2=型号, 3=版本, 6=分辨率, 8=像元, 9=Sensor, 12=镜头接口
 */
function faBuildCameraDataFromDB(camDB) {
    if (!camDB || camDB.length === 0) return false;
    // 如果 #cam-data-raw 已有完整数据，不覆盖（保留传感器参数）
    var el = typeof document !== 'undefined' && document.getElementById('cam-data-raw');
    if (el && el.textContent && el.textContent.length > 10) {
        try {
            var existing = JSON.parse(el.textContent);
            if (existing && Object.keys(existing).length > 0) {
                window.FA_CAMERA_DATA = existing;
                return true;
            }
        } catch(e) { /* ignore */ }
    }
    var data = {};
    // camDB 行是对象（key=列名），不是数组
    var K_CAT = '分类', K_MODEL = '型号', K_VER = '版本';
    var K_RES = '分辨率', K_PIXEL = '像元', K_SENSOR = 'Sensor型号', K_MOUNT = '镜头接口', K_BF = '法兰后焦';
    camDB.forEach(function(row) {
        var cat = (row[K_CAT] || '').trim();
        var model = (row[K_MODEL] || '').trim();
        var ver = (row[K_VER] || '').trim();
        if (!cat || !model || !ver) return;
        if (!data[cat]) data[cat] = { models: {} };
        if (!data[cat].models[model]) data[cat].models[model] = { versions: {} };
        // 只保留第一个出现的版本（后续行可能是配件/联动，覆盖不必要）
        if (!data[cat].models[model].versions[ver]) {
            data[cat].models[model].versions[ver] = {
                res: (row[K_RES] || '').trim(),
                pixel: (row[K_PIXEL] || '').trim(),
                mount: (row[K_MOUNT] || '').trim(),
                sensor: (row[K_SENSOR] || '').trim(),
                bf: (row[K_BF] || '').trim()
            };
        }
    });
    window.FA_CAMERA_DATA = data;
    return true;
}

/** 强制刷新 FA 相机选择下拉（在数据更新后调用） */
function faForceRefresh(preserve) {
    var typeSel = document.getElementById('fa-cam-type');
    if (!typeSel) return;
    const priorType = typeSel.value;
    const priorModel = document.getElementById('fa-cam-model').value;
    const manual = !document.getElementById('fa-manual-sensor').classList.contains('hidden');
    const rerun = !document.getElementById('fa-results').classList.contains('hidden') ||
        !document.getElementById('fa-empty').classList.contains('hidden');
    typeSel.innerHTML = '<option value="">' + i18n[currLang].faSelSeries + '</option>';
    var modelSel = document.getElementById('fa-cam-model');
    var verSel = document.getElementById('fa-cam-ver');
    if (modelSel) { modelSel.innerHTML = '<option value="">' + i18n[currLang].optModel + '</option>'; modelSel.disabled = true; }
    if (verSel) { verSel.innerHTML = '<option value="">' + i18n[currLang].optVer + '</option>'; verSel.disabled = true; }
    // 清空结果显示
    faClearResults();
    _faLastResults = _faLastCtx = null;
    faRefreshCameraSels();
    if (!preserve) return;
    window._faResW = window._faResH = 0;
    window._faCameraMount = window._faCameraModel = window._faCameraBf = '';
    document.getElementById('fa-camera-mount').textContent = i18n[currLang].faUnspecified;
    document.getElementById('fa-camera-bf').textContent = '--';
    document.getElementById('fa-sensor-status').textContent = '';
    document.getElementById('fa-sensor-h').value = '';
    document.getElementById('fa-sensor-v').value = '';
    faUpdateDiag();
    if (manual) {
        faCalcManualSensor();
    } else {
        typeSel.value = priorType;
        faUpdateFOVVDisabled();
        faOnTypeChange();
        modelSel.value = priorModel;
        if (modelSel.value) faOnModelChange();
    }
    if (rerun && document.getElementById('fa-sensor-h').value) faRun();
}

/* ===== 延迟初始化（避免首屏解析 148KB cam-data-raw 阻塞绘制） ===== */
var _faInitialized = false;
function _ensureFaInit() {
    if (_faInitialized) return;
    _faInitialized = true;
    faInit();
}
document.addEventListener('selector-view', function(e) {
    if (e.detail === 'lens-tools' || e.detail === 'fa') _ensureFaInit();
});
document.addEventListener('selector-lens-tool', function(e) {
    if (e.detail === 'fa') _ensureFaInit();
});
if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(_ensureFaInit, { timeout: 2000 });
} else {
    setTimeout(_ensureFaInit, 800);
}
