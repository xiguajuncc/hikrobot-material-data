/* 镜头参数计算工具 — 多模式计算引擎 & UI */
(function() {
function t(k){var d=window.i18n&&window.i18n[window.currLang];return d&&d[k]!==undefined?d[k]:k;}

// ===== 内部状态 =====
var _selectedLens = null;
var _sensorH = 7.308;
var _sensorV = 5.580;

// ===== 传感器数据 =====
function calcSensorFromInputs() {
    var rH = parseInt(document.getElementById('lpc-res-h').value, 10);
    var rV = parseInt(document.getElementById('lpc-res-v').value, 10);
    var px = parseFloat(document.getElementById('lpc-pixel').value);
    var display = document.getElementById('lpc-sensor-display');
    if (rH > 0 && rV > 0 && px > 0) {
        _sensorH = rH * px / 1000;
        _sensorV = rV * px / 1000;
        display.textContent = _sensorH.toFixed(3) + ' × ' + _sensorV.toFixed(3) + ' mm';
        display.style.color = '';
    } else {
        display.textContent = '--';
        display.style.color = 'var(--text-secondary)';
    }
}

function _getCachedCamData() {
    if (window.__hkCamDataCache && Object.keys(window.__hkCamDataCache).length > 0) {
        return window.__hkCamDataCache;
    }
    try {
        var el = document.getElementById('cam-data-raw');
        if (el && el.textContent && el.textContent.length > 10) {
            var parsed = JSON.parse(el.textContent);
            if (parsed && Object.keys(parsed).length > 0) {
                window.__hkCamDataCache = parsed;
                return parsed;
            }
        }
    } catch(e) {}
    return window.FA_CAMERA_DATA || window.faCameraData || null;
}

function populateLPCCameras() {
    var data = _getCachedCamData();
    if (!data || Object.keys(data).length === 0) return;

    var sel = document.getElementById('lpc-camera');
    if (!sel) return;
    sel.options.length = 1;
    var frag = document.createDocumentFragment();
    var seen = {};
    Object.keys(data).forEach(function(cat) {
        var catData = data[cat];
        if (!catData || !catData.models) return;
        Object.keys(catData.models).forEach(function(model) {
            if (seen[model]) return;
            seen[model] = true;
            // 过滤掉 CIS / 2.5D套包 / CI003 / MV-CM / MV-MSZ 开头
            if (/^(CIS|2\.5D套包|CI003|MV-CM|MV-MSZ|MV-MZS|MV-CIS|MV-CI003)/.test(model)) return;
            var opt = document.createElement('option');
            opt.value = model;
            opt.textContent = model;
            frag.appendChild(opt);
        });
    });
    sel.appendChild(frag);
}

var _lpcInitialized = false;
window.addEventListener('hik-camdb-ready', function() {
    window.__hkCamDataCache = null;
    if (!_lpcInitialized) return;
    const select = document.getElementById('lpc-camera');
    const previous = select.value;
    populateLPCCameras();
    if (!previous) return;
    select.value = previous;
    if (!window.selectLPCCamera()) {
        select.value = '';
        ['lpc-res-h', 'lpc-res-v', 'lpc-pixel'].forEach(id => document.getElementById(id).value = '');
        _sensorH = _sensorV = 0;
        calcSensorFromInputs();
        document.getElementById('lpc-result-body').replaceChildren();
        document.getElementById('lpc-result').classList.add('hidden');
        document.getElementById('lpc-result-empty').classList.remove('hidden');
    }
});

// 从相机数据解析传感器 H/V
function parseSensorFromCam(modelName) {
    var data = _getCachedCamData();
    if (!data) return null;

    // 遍历所有分类查找该型号
    for (var cat in data) {
        var catData = data[cat];
        if (!catData || !catData.models) continue;
        var modelData = catData.models[modelName];
        if (!modelData || !modelData.versions) continue;
        var vers = Object.keys(modelData.versions);
        if (vers.length === 0) continue;

        // 取第一个版本的数据
        var cam = modelData.versions[vers[0]];

        // 方法1：从分辨率 × 像元计算
        var resStr = cam.res || '';
        var pxStr = cam.pixel || '';
        var resMatch = resStr.match(/(\d+)\s*×\s*(\d+)/);
        var pxMatch = pxStr.match(/([\d.]+)\s*[μµ]m/);
        if (resMatch && pxMatch) {
            var w = parseInt(resMatch[1], 10);
            var hPx = parseInt(resMatch[2], 10);
            var pxUm = parseFloat(pxMatch[1]);
            if (w > 0 && hPx > 0 && pxUm > 0) {
                return { resH: w, resV: hPx, pixel: pxUm, h: w * pxUm / 1000, v: hPx * pxUm / 1000 };
            }
        }

        // 方法2：回退到 sensor 型号查询
        var sensorRaw = cam.sensor || '';
        if (typeof window.faLookupSensor === 'function') {
            var dim = window.faLookupSensor(sensorRaw);
            if (dim) return dim;
        }

        return null;
    }
    return null;
}

window.selectLPCCamera = function() {
    var model = document.getElementById('lpc-camera').value;
    if (!model) return;
    var dim = parseSensorFromCam(model);
    if (dim) {
        document.getElementById('lpc-res-h').value = dim.resH;
        document.getElementById('lpc-res-v').value = dim.resV;
        document.getElementById('lpc-pixel').value = dim.pixel;
        calcSensorFromInputs();
        if (_selectedLens) {
            document.getElementById('lpc-result').classList.remove('hidden');
            document.getElementById('lpc-result-empty').classList.add('hidden');
            runCurrentMode();
        }
        return true;
    }
};

window.onLPCSensorChange = function() {
    // 手填参数独立于相机配单，更新时不覆盖。
    document.getElementById('lpc-camera').value = '';
    calcSensorFromInputs();
    if (_selectedLens) runCurrentMode();
};

// ===== 获取镜头数据 =====
function getLenses() {
    if (typeof window.hkGetFaLenses === 'function') return window.hkGetFaLenses();
    return window.FA_LENSES || [];
}

// ===== 过滤唯一值 =====
function getUnique(arr, field) {
    var set = {};
    for (var i = 0; i < arr.length; i++) {
        var v = arr[i][field];
        if (v !== null && v !== undefined && v !== '') set[v] = true;
    }
    var keys = Object.keys(set);
    // 数值（如焦距）转 Number 排序，字符串（如接口）直接字母排序
    if (keys.length > 0 && !isNaN(keys[0])) {
        return keys.map(Number).sort(function(a, b) { return a - b; });
    }
    return keys.sort();
}

// ===== 过滤镜头 =====
function getFilteredLenses(focal, mount) {
    var list = [];
    var lenses = getLenses();
    for (var i = 0; i < lenses.length; i++) {
        var l = lenses[i];
        if (focal && l.f !== focal) continue;
        if (mount && l.mo !== mount) continue;
        list.push(l);
    }
    return list;
}

// ===== 计算引擎 =====

// 基础公式：β = f / (WD + x - f)
function calcBetaFromWD(lens, wd) {
    if (!lens || !wd || wd <= 0) return null;
    var denom = wd + lens.x - lens.f;
    if (denom <= 0) return null;
    return lens.f / denom;
}

// FOV_H = Sensor_H / β, FOV_V = Sensor_V / β
function calcFOVFromBeta(sensorH, sensorV, beta) {
    if (!beta || beta <= 0) return null;
    return { h: sensorH / beta, v: sensorV / beta };
}

// Mode 1: WD → β + FOV
function calcMode1(lens, wd, sensorH, sensorV) {
    var beta = calcBetaFromWD(lens, wd);
    if (beta === null) return { error: t('lpcErrWDTooSmall').replace('{min}', (lens.f - lens.x).toFixed(2)) };
    var fov = calcFOVFromBeta(sensorH, sensorV, beta);
    if (!fov) return { error: t('lpcErrSensorInvalid') };
    return { beta: beta, fov_h: fov.h, fov_v: fov.v };
}

// Mode 2: FOV_H → β + WD
function calcMode2(lens, fovH, sensorH, sensorV) {
    if (!fovH || fovH <= 0) return { error: t('lpcErrFOVInvalid') };
    var beta = sensorH / fovH;
    if (beta <= 0) return { error: t('lpcErrBetaAbnormal') };
    var wd = lens.f * (1 + 1 / beta) - lens.x;
    var fov = calcFOVFromBeta(sensorH, sensorV, beta);
    return { beta: beta, wd: wd, fov_h: fov.h, fov_v: fov.v };
}

// Mode 3: WD (< wdm) → β + FOV + 延长环
function calcMode3(lens, wd, sensorH, sensorV) {
    if (wd >= lens.wdm) {
        return { error: t('lpcErrNoExtRing').replace('{wdm}', lens.wdm) };
    }
    var beta = calcBetaFromWD(lens, wd);
    if (beta === null) return { error: t('lpcErrWDTooSmall2') };
    var fov = calcFOVFromBeta(sensorH, sensorV, beta);
    if (!fov) return { error: t('lpcErrSensorInvalid') };
    var extension = (beta - lens.bx) * lens.f;
    if (extension < 0) extension = 0;
    var note = '';
    if (beta > lens.bx) {
        note = t('lpcNoteExtRing').replace('{bx}', lens.bx);
    }
    return { beta: beta, fov_h: fov.h, fov_v: fov.v, extension: extension, note: note };
}

// Mode 4: 延长环 → β + FOV + WD
function calcMode4(lens, extension, sensorH, sensorV) {
    if (extension === null || extension < 0) return { error: t('lpcErrExtRingInvalid') };
    var beta = extension / lens.f + lens.bx;
    if (beta <= 0) return { error: t('lpcErrBetaAbnormal') };
    var wd = lens.f * lens.f / (extension + lens.bx * lens.f) + lens.f - lens.x;
    var fov = calcFOVFromBeta(sensorH, sensorV, beta);
    return { beta: beta, wd: wd, fov_h: fov.h, fov_v: fov.v };
}

// Mode 5: DOF 景深计算
function calcMode5(lens, coc, fNumber, wd) {
    if (!coc || coc <= 0) return { error: t('lpcErrCoCInvalid') };
    if (!fNumber || fNumber <= 0) return { error: t('lpcErrFNumberInvalid') };
    if (!wd || wd <= 0) return { error: t('lpcErrWDInvalid') };
    var beta = lens.f / wd;
    if (beta <= 0) return { error: t('lpcErrBetaAbnormal') };
    var dof = 2 * fNumber * coc * (1 + beta) / (beta * beta);
    return { beta: beta, dof: dof };
}

// ===== UI 渲染 =====

function initUI() {
    // 镜头过滤
    var lenses = getLenses();
    if (!lenses.length) {
        document.getElementById('lpc-lens').innerHTML = '<option value="">' + t('lpcNoLensData') + '</option>';
        return;
    }

    // 焦距过滤
    var focals = getUnique(lenses, 'f');
    var focalSel = document.getElementById('lpc-focal');
    focals.forEach(function(f) {
        var opt = document.createElement('option');
        opt.value = f;
        opt.textContent = f + ' mm';
        focalSel.appendChild(opt);
    });

    // 接口过滤
    var mounts = getUnique(lenses, 'mo');
    var mountSel = document.getElementById('lpc-mount');
    mounts.forEach(function(m) {
        var opt = document.createElement('option');
        opt.value = m;
        opt.textContent = m;
        mountSel.appendChild(opt);
    });

    // 绑定事件
    focalSel.onchange = refreshLensList;
    mountSel.onchange = refreshLensList;

    // 模式切换
    var modeRadios = document.querySelectorAll('input[name="lpc-mode"]');
    for (var i = 0; i < modeRadios.length; i++) {
        modeRadios[i].onchange = function() {
            updateModeUI();
            runCurrentMode();
        };
    }

    // 各模式输入绑定
    bindModeInputs();

    refreshLensList();
    populateLPCCameras();
    calcSensorFromInputs();
    updateModeUI();
}

function bindModeInputs() {
    // Mode 1
    document.getElementById('lpc-wd1').oninput = runCurrentMode;
    // Mode 2
    document.getElementById('lpc-fov-h2').oninput = runCurrentMode;
    // Mode 3
    document.getElementById('lpc-wd3').oninput = runCurrentMode;
    // Mode 4
    document.getElementById('lpc-ext4').oninput = runCurrentMode;
    // Mode 5
    document.getElementById('lpc-coc').oninput = runCurrentMode;
    document.getElementById('lpc-coc').value = '0.035';
    document.getElementById('lpc-fn').oninput = runCurrentMode;
    document.getElementById('lpc-wd5').oninput = runCurrentMode;
    // Mode 6（大靶面）
    document.getElementById('lpc-large-beta').oninput = runCurrentMode;
}

function refreshLensList() {
    var focal = document.getElementById('lpc-focal').value;
    var mount = document.getElementById('lpc-mount').value;

    var focalNum = focal ? parseFloat(focal) : null;

    var list = getFilteredLenses(focalNum, mount || null);

    var sel = document.getElementById('lpc-lens');
    sel.innerHTML = '<option value="">-- ' + t('lpcSelectLensHint') + ' --</option>';

    list.forEach(function(l) {
        var opt = document.createElement('option');
        opt.value = l.m;
        opt.textContent = l.m;
        sel.appendChild(opt);
    });

    document.getElementById('lpc-count').textContent = t('lpcCountText').replace('{n}', list.length);
    document.getElementById('lpc-lens-info').innerHTML = '<div class="empty-state">' + t('lpcEmptyLens') + '</div>';
    document.getElementById('lpc-result').classList.add('hidden');
    document.getElementById('lpc-result-empty').classList.remove('hidden');
    // 重置：隐藏大靶面标签，切换回模式 1
    document.getElementById('lpc-mode-tab-large').classList.add('hidden');
    document.querySelector('input[name="lpc-mode"][value="1"]').checked = true;
    _selectedLens = null;
}

window.selectLPCLens = function() {
    var val = document.getElementById('lpc-lens').value;
    if (!val) {
        document.getElementById('lpc-lens-info').innerHTML = '<div class="empty-state">' + t('lpcEmptyLens') + '</div>';
        document.getElementById('lpc-result').classList.add('hidden');
        document.getElementById('lpc-result-empty').classList.remove('hidden');
        _selectedLens = null;
        return;
    }

    var lenses = getLenses();
    _selectedLens = null;
    for (var i = 0; i < lenses.length; i++) {
        if (lenses[i].m === val) { _selectedLens = lenses[i]; break; }
    }

    if (!_selectedLens) {
        document.getElementById('lpc-lens-info').innerHTML = '<div class="empty-state">' + t('lpcLensNotFound') + '</div>';
        document.getElementById('lpc-result').classList.add('hidden');
        document.getElementById('lpc-result-empty').classList.remove('hidden');
        return;
    }

    showLensInfo(_selectedLens);
    switchUIMode(_selectedLens);
    document.getElementById('lpc-result').classList.remove('hidden');
    document.getElementById('lpc-result-empty').classList.add('hidden');
    runCurrentMode();
};

function showLensInfo(lens) {
    var html = '<div class="lpc-info-grid">' +
        '<div class="lpc-info-item"><span class="lpc-label">' + t('lpcInfoModel') + '</span><span class="lpc-value">' + escHtml(lens.m) + '</span></div>' +
        '<div class="lpc-info-item"><span class="lpc-label">' + t('lpcInfoFocal') + '</span><span class="lpc-value">' + lens.f + ' mm</span></div>' +
        '<div class="lpc-info-item"><span class="lpc-label">' + t('lpcInfoMount') + '</span><span class="lpc-value">' + (lens.mo || '-') + '</span></div>' +
        '<div class="lpc-info-item"><span class="lpc-label">' + t('lpcInfoMinWD') + '</span><span class="lpc-value">' + lens.wdm + ' mm</span></div>' +
        '<div class="lpc-info-item"><span class="lpc-label">' + t('lpcInfoMagRange') + '</span><span class="lpc-value">' + lens.bn + ' ~ ' + lens.bx + '</span></div>' +
        '<div class="lpc-info-item"><span class="lpc-label">' + t('lpcInfoMaxImage') + '</span><span class="lpc-value">' + (lens.dm || '-') + ' mm</span></div>' +
        '</div>';
    document.getElementById('lpc-lens-info').innerHTML = html;
}

function getActiveMode() {
    var radios = document.querySelectorAll('input[name="lpc-mode"]');
    for (var i = 0; i < radios.length; i++) {
        if (radios[i].checked) return radios[i].value;
    }
    return '1';
}

function updateModeUI() {
    var mode = getActiveMode();
    // 隐藏所有模式输入组
    var groups = document.querySelectorAll('.lpc-mode-inputs');
    for (var i = 0; i < groups.length; i++) {
        groups[i].classList.add('hidden');
    }
    // 显示当前模式输入组
    var active = document.getElementById('lpc-inputs-' + mode);
    if (active) active.classList.remove('hidden');

    // 延长环模式下显示提示（模式 3、4）
    var extNote = document.getElementById('lpc-ext-ring-note');
    if (extNote) {
        extNote.classList.toggle('hidden', mode !== '3' && mode !== '4');
    }

    // 自动聚焦当前模式的第一个输入框
    if (active) {
        var firstInput = active.querySelector('input');
        if (firstInput) setTimeout(function() { firstInput.focus(); }, 100);
    }
}

// ===== 大靶面镜头模式（dm ≥ 30mm） =====

function switchUIMode(lens) {
    var isLarge = lens.dm >= 30;
    // 大靶面镜头：自动切换到模式 6（大靶面），同时保留模式标签可见
    document.getElementById('lpc-mode-tab-large').classList.toggle('hidden', !isLarge);
    if (isLarge) {
        var radio = document.querySelector('input[name="lpc-mode"][value="6"]');
        if (radio) radio.checked = true;
    }
    updateModeUI();
}

function runLargeFormat() {
    if (!_selectedLens) return;

    // 清除旧警告
    var warnDiv = document.getElementById('lpc-result-warn');
    warnDiv.classList.add('hidden');
    warnDiv.innerHTML = '';

    var beta = parseFloat(document.getElementById('lpc-large-beta').value);
    if (!beta || beta <= 0) {
        document.getElementById('lpc-result-body').innerHTML = '<div class="lpc-error">' + t('lpcErrBetaPrompt') + '</div>';
        return;
    }

    // 检查放大倍率是否在镜头支持范围内
    var bn = _selectedLens.bn;
    var bx = _selectedLens.bx;
    if (bn !== undefined && bn !== null && bx !== undefined && bx !== null) {
        if (beta < bn || beta > bx) {
            var msg = t('lpcWarnBetaRange').replace('{min}', bn).replace('{max}', bx);
            warnDiv.classList.remove('hidden');
            warnDiv.innerHTML = '<span class="lpc-warn-icon">&#9888;</span> ' + escHtml(msg);
        }
    }

    // 工作距离 = f/β + f - x
    var wd = _selectedLens.f / beta + _selectedLens.f - _selectedLens.x;
    // 物像距 = f/β + 2*f + f*β + d （d = 后焦，对应 Excel E 列）
    var hasBf = _selectedLens.d !== null && _selectedLens.d !== undefined;
    var imgDist = hasBf ? _selectedLens.f / beta + 2 * _selectedLens.f + _selectedLens.f * beta + _selectedLens.d : null;

    var html = '<div class="lpc-calc-grid">' +
        makeResultItem(t('lpcLargeBeta'), beta.toFixed(6), 'primary') +
        makeResultItem(t('lpcWD'), wd.toFixed(2) + ' mm', '') +
        (imgDist !== null ? makeResultItem(t('lpcImageDist'), imgDist.toFixed(2) + ' mm', 'primary') : '') +
        '</div>';
    document.getElementById('lpc-result-body').innerHTML = html;
}

function runCurrentMode() {
    if (!_selectedLens) {
        document.getElementById('lpc-result').classList.add('hidden');
        return;
    }
    var mode = getActiveMode();
    var resultDiv = document.getElementById('lpc-result-body');
    var warnDiv = document.getElementById('lpc-result-warn');

    resultDiv.innerHTML = '';
    warnDiv.classList.add('hidden');
    warnDiv.innerHTML = '';

    var result;
    switch (mode) {
        case '1': result = runMode1(); break;
        case '2': result = runMode2(); break;
        case '3': result = runMode3(); break;
        case '4': result = runMode4(); break;
        case '5': result = runMode5(); break;
        case '6': result = runLargeFormat(); break;
        default: return;
        case '6': runLargeFormat(); return;
        }

    if (result.error) {
        resultDiv.innerHTML = '<div class="lpc-error">' + escHtml(result.error) + '</div>';
        return;
    }

    if (result.note) {
        warnDiv.classList.remove('hidden');
        warnDiv.innerHTML = '<span class="lpc-warn-icon">&#9888;</span> ' + escHtml(result.note);
    }

    renderResult(mode, result);
}

function renderResult(mode, r) {
    var html = '';
    switch (mode) {
        case '1':
            html = '<div class="lpc-calc-grid">' +
                makeResultItem(t('lpcResultBeta'), r.beta.toFixed(6), 'primary') +
                makeResultItem(t('lpcResultFOVH'), r.fov_h.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultFOVV'), r.fov_v.toFixed(2) + ' mm', '') +
                '</div>';
            break;
        case '2':
            html = '<div class="lpc-calc-grid">' +
                makeResultItem(t('lpcResultBeta'), r.beta.toFixed(6), 'primary') +
                makeResultItem(t('lpcResultWD'), r.wd.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultFOVH'), r.fov_h.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultFOVV'), r.fov_v.toFixed(2) + ' mm', '') +
                '</div>';
            break;
        case '3':
            html = '<div class="lpc-calc-grid">' +
                makeResultItem(t('lpcResultBeta'), r.beta.toFixed(6), 'primary') +
                makeResultItem(t('lpcResultFOVH'), r.fov_h.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultFOVV'), r.fov_v.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultExt'), r.extension.toFixed(2) + ' mm', 'primary') +
                '</div>';
            break;
        case '4':
            html = '<div class="lpc-calc-grid">' +
                makeResultItem(t('lpcResultBeta'), r.beta.toFixed(6), 'primary') +
                makeResultItem(t('lpcResultWD'), r.wd.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultFOVH'), r.fov_h.toFixed(2) + ' mm', '') +
                makeResultItem(t('lpcResultFOVV'), r.fov_v.toFixed(2) + ' mm', '') +
                '</div>';
            break;
        case '5':
            html = '<div class="lpc-calc-grid">' +
                makeResultItem(t('lpcResultBetaApprox'), r.beta.toFixed(6), '') +
                makeResultItem(t('lpcResultDOF'), r.dof.toFixed(2) + ' mm', 'primary') +
                '</div>';
            break;
    }
    document.getElementById('lpc-result-body').innerHTML = html;

    // 结果出现动画
    var animDiv = document.getElementById('lpc-result-body');
    animDiv.style.animation = 'none';
    void animDiv.offsetWidth;
    animDiv.style.animation = '';
}

function makeResultItem(label, value, type) {
    var cls = type === 'primary' ? ' lpc-calc-main' : '';
    return '<div class="lpc-calc-item' + cls + '">' +
        '<span class="lpc-calc-label">' + escHtml(label) + '</span>' +
        '<span class="lpc-calc-value">' + value + '</span>' +
        '</div>';
}

// ===== 各模式运行函数 =====

function runMode1() {
    var wd = parseFloat(document.getElementById('lpc-wd1').value);
    if (!wd || wd <= 0) return { error: t('lpcErrWD') };
    return calcMode1(_selectedLens, wd, _sensorH, _sensorV);
}

function runMode2() {
    var fovH = parseFloat(document.getElementById('lpc-fov-h2').value);
    if (!fovH || fovH <= 0) return { error: t('lpcErrFOVH') };
    return calcMode2(_selectedLens, fovH, _sensorH, _sensorV);
}

function runMode3() {
    var wd = parseFloat(document.getElementById('lpc-wd3').value);
    if (!wd || wd <= 0) return { error: t('lpcErrWD') };
    if (wd >= _selectedLens.wdm) {
        return { error: t('lpcErrUseMode1').replace('{wdm}', _selectedLens.wdm) };
    }
    return calcMode3(_selectedLens, wd, _sensorH, _sensorV);
}

function runMode4() {
    var ext = parseFloat(document.getElementById('lpc-ext4').value);
    if (ext === null || ext === undefined || isNaN(ext) || ext < 0) return { error: t('lpcErrExtRingInvalid') };
    return calcMode4(_selectedLens, ext, _sensorH, _sensorV);
}

function runMode5() {
    var coc = parseFloat(document.getElementById('lpc-coc').value);
    var fn = parseFloat(document.getElementById('lpc-fn').value);
    var wd = parseFloat(document.getElementById('lpc-wd5').value);
    return calcMode5(_selectedLens, coc, fn, wd);
}

// ===== 辅助 =====
function escHtml(s) {
    if (!s) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ===== 延迟初始化（避免首屏解析相机索引并插入上千个隐藏 option 阻塞绘制） =====
function _ensureLpcInit() {
    if (_lpcInitialized) return;
    _lpcInitialized = true;
    initUI();
}
document.addEventListener('selector-lens-tool', function(e) {
    if (e.detail === 'ir') _ensureLpcInit();
});
document.addEventListener('selector-view', function(e) {
    if (e.detail === 'ir') _ensureLpcInit();
});
if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(_ensureLpcInit, { timeout: 2500 });
} else {
    setTimeout(_ensureLpcInit, 1000);
}

})();
