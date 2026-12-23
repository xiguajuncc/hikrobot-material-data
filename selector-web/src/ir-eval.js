/* 红外相机评估表 — 镜头计算 */
(function() {

// ===== 产品数据 =====
var IR_PRODUCTS = [
    { code: '306301514', model: 'MV-CI003-GL-T6', resX: 640, resY: 512, pixel: 17, focal: 6.3, aperture: 'F1.0', minWD: 0.6 },
    { code: '306301459', model: 'MV-CI003-GL-N6', resX: 640, resY: 512, pixel: 17, focal: 6.3, aperture: 'F1.0', minWD: 0.1 },
    { code: '306301389', model: 'MV-CI003-GL-N15', resX: 640, resY: 512, pixel: 17, focal: 15, aperture: 'F1.0', minWD: 0.1 },
    { code: '306301460', model: 'MV-CI003-GL-N25', resX: 640, resY: 512, pixel: 17, focal: 25, aperture: 'F1.0', minWD: 0.25 },
    { code: '306301461', model: 'MV-CI003-GL-N35', resX: 640, resY: 512, pixel: 17, focal: 35, aperture: 'F1.0', minWD: 0.45 }
];

// ===== 计算引擎 =====
function calcIR(p) {
    // p: { focal, pixel, resX, resY, WD, objLen, objWid }
    var pixelMM = p.pixel / 1000;          // um → mm
    var WD_mm = p.WD * 1000;               // m → mm
    var IFOV = +(p.pixel / p.focal).toFixed(4);       // mrad
    var IFOV_rad = pixelMM / p.focal;                 // rad
    var H_FOV = +(pixelMM * p.resX * WD_mm / p.focal).toFixed(1);
    var V_FOV = +(pixelMM * p.resY * WD_mm / p.focal).toFixed(1);
    var spotSize = +(IFOV_rad * WD_mm).toFixed(4);    // mm/pixel at object
    var hPixels = +(p.objLen / spotSize).toFixed(1);
    var vPixels = +(p.objWid / spotSize).toFixed(1);
    return { IFOV: IFOV, H_FOV: H_FOV, V_FOV: V_FOV, spotSize: spotSize, hPixels: hPixels, vPixels: vPixels };
}

function calcIR_WDfromFOV(p) {
    // p: { focal, pixel, resX, resY, HFOV, objLen, objWid }
    var pixelMM = p.pixel / 1000;
    // WD = H_FOV * focal / (pixel * resX)  — result in meters
    var WD = +(p.HFOV * p.focal / (pixelMM * p.resX) / 1000).toFixed(3);
    // Use calculated WD for rest of calc
    return calcIR({ focal: p.focal, pixel: p.pixel, resX: p.resX, resY: p.resY, WD: WD, objLen: p.objLen, objWid: p.objWid });
}

// ===== UI 渲染 =====
function renderIR() {
    var mode = document.querySelector('input[name="ir-mode"]:checked').value;
    var objLen = parseFloat(document.getElementById('ir-obj-len').value) || 4;
    var objWid = parseFloat(document.getElementById('ir-obj-wid').value) || 2;
    var tbody = document.getElementById('ir-results');
    var warnDiv = document.getElementById('ir-warning');
    warnDiv.classList.add('hidden');

    tbody.innerHTML = '';
    IR_PRODUCTS.forEach(function(prod) {
        var result;
        if (mode === 'wd') {
            var WD = parseFloat(document.getElementById('ir-wd').value) || 0.14;
            result = calcIR({ focal: prod.focal, pixel: prod.pixel, resX: prod.resX, resY: prod.resY, WD: WD, objLen: objLen, objWid: objWid });
        } else {
            var HFOV = parseFloat(document.getElementById('ir-hfov').value) || 500;
            var wdResult = calcIR_WDfromFOV({ focal: prod.focal, pixel: prod.pixel, resX: prod.resX, resY: prod.resY, HFOV: HFOV, objLen: objLen, objWid: objWid });
            result = wdResult;
        }

        var WD_val = mode === 'wd' ? (parseFloat(document.getElementById('ir-wd').value) || 0.14) : null;
        if (mode === 'fov') {
            // Extract WD from the reverse calc
            var pixelMM = prod.pixel / 1000;
            var HFOV_val = parseFloat(document.getElementById('ir-hfov').value) || 500;
            WD_val = +(HFOV_val * prod.focal / (pixelMM * prod.resX) / 1000).toFixed(3);
        }

        var wdOK = WD_val >= prod.minWD;
        var tr = document.createElement('tr');
        if (!wdOK) tr.className = 'ir-tr-warn';
        tr.innerHTML = '<td><strong>' + escHtml(prod.model) + '</strong>' +
            (prod.note ? '<br><span class="text-muted">' + escHtml(prod.note) + '</span>' : '') + '</td>' +
            '<td>' + prod.focal + 'mm</td>' +
            '<td>' + prod.aperture + '</td>' +
            '<td>' + result.IFOV + '</td>' +
            '<td>' + result.H_FOV + ' &times; ' + result.V_FOV + '</td>' +
            '<td>' + WD_val.toFixed(3) + 'm' +
            (!wdOK ? ' <span class="ir-tag-warn">' + (window.i18n ? i18n[currLang].irWDWarn : 'Below min WD') + '</span>' : '') +
            '<br><span class="text-muted">' + (window.i18n ? i18n[currLang].irMinPrefix : 'min') + ' ' + prod.minWD + 'm</span></td>' +
            '<td>' + result.hPixels + ' &times; ' + result.vPixels + '</td>' +
            '<td class="code-font" style="display:none">' + prod.code + '</td>';
        tbody.appendChild(tr);
    });

    // Warning if any product fails minWD
    var hasWarn = tbody.querySelector('.ir-tr-warn');
    if (hasWarn) {
        warnDiv.classList.remove('hidden');
    }
}

// ===== 模式切换 =====
function switchIRMode(mode) {
    document.querySelectorAll('.ir-mode-tab').forEach(function(t) {
        t.classList.toggle('active', t.getAttribute('data-ir-mode') === mode);
    });
    document.querySelectorAll('.ir-input-group').forEach(function(g) {
        g.classList.toggle('active', g.getAttribute('data-ir-mode') === mode);
    });
    renderIR();
}

// ===== 初始化 =====
function initIR() {
    // Set default values
    document.getElementById('ir-wd').value = '0.14';
    document.getElementById('ir-hfov').value = '500';
    document.getElementById('ir-obj-len').value = '4';
    document.getElementById('ir-obj-wid').value = '2';

    // Bind input events
    var inputs = document.querySelectorAll('#view-ireval input, #view-ireval select');
    for (var i = 0; i < inputs.length; i++) {
        inputs[i].addEventListener('input', renderIR);
        inputs[i].addEventListener('change', renderIR);
    }

    renderIR();
}

// Expose
window.switchIRMode = switchIRMode;

// 延迟初始化（首屏不渲染隐藏的长波红外评估表）
var _irInitialized = false;
function _ensureIrInit() {
    if (_irInitialized) return;
    _irInitialized = true;
    initIR();
}
document.addEventListener('selector-view', function(e) {
    if (e.detail === 'ireval') _ensureIrInit();
});
if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(_ensureIrInit, { timeout: 2500 });
} else {
    setTimeout(_ensureIrInit, 1000);
}

})();
