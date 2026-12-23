/* 远心镜头选型工具 — UI 交互 */
(function() {

var _selectedModel = null;

// 模式切换
window.switchLensMode = function(mode) {
    document.querySelectorAll('.lens-tab').forEach(function(t) {
        t.classList.toggle('active', t.getAttribute('data-lens-mode') === mode);
    });
    document.querySelectorAll('.lens-panel').forEach(function(p) {
        p.classList.remove('active');
    });
    document.getElementById('lens-' + mode + '-panel').classList.add('active');
};

// 英文版翻译映射
var FA_BRAND_EN = { '灿锐': 'CANRILL', '视清': 'COOLENS' };
var FA_COAXIAL_EN = { '是': 'Yes', '否': 'No' };
function _tr(v, m) { return (currLang==='en' && m && m[v]) ? m[v] : v; }
var FA_SENSOR_EN = { '1/1.8"及以下': '1/1.8"', '70mm以上': '70mm+' };

// 初始化下拉选项
function initDropdowns() {
    var brandSel = document.getElementById('lens-brand');
    if (brandSel && window.compBrands) {
        window.compBrands.forEach(function(b) {
            var opt = document.createElement('option');
            opt.value = b;
            opt.textContent = (currLang === 'en' && FA_BRAND_EN[b]) ? FA_BRAND_EN[b] : b;
            brandSel.appendChild(opt);
        });
    }
    var sensorSel = document.getElementById('lens-param-sensor');
    if (sensorSel && window.sensorOptions) {
        window.sensorOptions.forEach(function(s) {
            var opt = document.createElement('option');
            opt.value = s;
            opt.textContent = (currLang === 'en' && FA_SENSOR_EN[s]) ? FA_SENSOR_EN[s] : (s || i18n[currLang].unlimited);
            sensorSel.appendChild(opt);
        });
    }
    var mountSel = document.getElementById('lens-param-mount');
    if (mountSel && window.mountOptions) {
        window.mountOptions.forEach(function(m) {
            var opt = document.createElement('option');
            opt.value = m; opt.textContent = m || i18n[currLang].unlimited;
            mountSel.appendChild(opt);
        });
    }
    var coaxialSel = document.getElementById('lens-param-coaxial');
    if (coaxialSel && window.coaxialOptions) {
        window.coaxialOptions.forEach(function(c) {
            var opt = document.createElement('option');
            opt.value = c;
            opt.textContent = (currLang === 'en' && FA_COAXIAL_EN[c]) ? FA_COAXIAL_EN[c] : (c || i18n[currLang].unlimited);
            coaxialSel.appendChild(opt);
        });
    }
}

// 品牌筛选刷新
window.loadCompModels = function() {
    var input = document.getElementById('lens-search');
    if (input.value) onSearchInput(input.value);
};

// 搜索输入 → 自动补全
window.onSearchInput = function(value) {
    var suggest = document.getElementById('lens-suggest');
    if (!value) { suggest.classList.remove('active'); suggest.innerHTML = ''; return; }
    if (typeof window.searchCompModel !== 'function') {
        suggest.innerHTML = '<div class="lens-suggest-item">' + i18n[currLang].loadingData + '</div>';
        suggest.classList.add('active');
        return;
    }
    var results = window.searchCompModel(value);
    if (results.length === 0) { suggest.classList.remove('active'); suggest.innerHTML = ''; return; }
    var brand = document.getElementById('lens-brand').value;
    if (brand) results = results.filter(function(r) { return r.brand === brand; });
    if (results.length === 0) { suggest.classList.remove('active'); suggest.innerHTML = ''; return; }
    suggest.innerHTML = '';
    results.forEach(function(r) {
        var item = document.createElement('div');
        item.className = 'lens-suggest-item';
        var _brand = _tr(r.brand, FA_BRAND_EN);
        item.innerHTML = '<strong>' + escHtml(r.model) + '</strong> <span class="text-muted">' + escHtml(_brand) + '</span>';
        item.onclick = function() {
            selectModel(r.model);
            suggest.classList.remove('active');
            suggest.innerHTML = '';
        };
        suggest.appendChild(item);
    });
    suggest.classList.add('active');
};

function selectModel(model) {
    _selectedModel = model;
    document.getElementById('lens-search').value = model;
    document.getElementById('lens-selected-label').textContent = model;
    document.getElementById('lens-selected').classList.remove('hidden');
    document.getElementById('lens-suggest').classList.remove('active');
}

window.clearSelected = function() {
    _selectedModel = null;
    document.getElementById('lens-search').value = '';
    document.getElementById('lens-selected').classList.add('hidden');
    document.getElementById('lens-comp-result').classList.add('hidden');
};

// 执行型号选型
window.doCompMatch = function() {
    if (!_selectedModel) { showToast(i18n[currLang].lensSelectModel || 'Please search and select a competitor model', 'warning'); return; }
    var result = window.matchByCompetitorModel(_selectedModel);
    var infoDiv = document.getElementById('lens-comp-info');
    var resultsDiv = document.getElementById('lens-comp-results');
    document.getElementById('lens-comp-result').classList.remove('hidden');
    if (result.error) {
        infoDiv.innerHTML = '<div class="empty-state">' + escHtml(result.error) + '</div>';
        resultsDiv.innerHTML = ''; return;
    }
    var ci = result.compInfo;
    infoDiv.innerHTML = '<div class="lens-summary">' +
        '<span class="lens-badge">' + escHtml(currLang === "en" && FA_BRAND_EN[ci.brand] ? FA_BRAND_EN[ci.brand] : ci.brand) + '</span> ' +
        '<strong>' + escHtml(ci.model) + '</strong><br>' +
        i18n[currLang].lensMagLabel + ': <strong>' + ci.mag + 'x</strong> &nbsp;|&nbsp; ' +
        'WD: <strong>' + ci.wd + ' mm</strong> &nbsp;|&nbsp; ' +
        'Sensor: <strong>' + escHtml(ci.sensor) + '</strong>' +
        (ci.mount ? ' &nbsp;|&nbsp; ' + i18n[currLang].lensMountLabel + ': <strong>' + escHtml(ci.mount) + '</strong>' : '') +
        (ci.coaxial ? ' &nbsp;|&nbsp; ' + i18n[currLang].lensCoaxLabel + ': <strong>' + escHtml(currLang === "en" && FA_COAXIAL_EN[ci.coaxial] ? FA_COAXIAL_EN[ci.coaxial] : ci.coaxial) + '</strong>' : '') +
        '</div>';
    if (result.results.length === 0) {
        resultsDiv.innerHTML = '<div class="empty-state">' + i18n[currLang].lensNotFound + '</div>'; return;
    }
    var html = '<p class="hint-text">' + i18n[currLang].lensMatchCount.replace('{n}', result.results.length) + '</p>';
    html += '<div class="table-wrapper"><table class="lens-table">';
    html += '<thead><tr><th>' + i18n[currLang].faTH_Model + '</th><th>Sensor</th><th>' + i18n[currLang].lensMagTH + '</th><th>WD(mm)</th><th>' + i18n[currLang].lensCoaxTH + '</th><th>' + i18n[currLang].lensDOFTH + '</th><th>' + i18n[currLang].lensTeleTH + '</th><th>' + i18n[currLang].lensMatCodeTH + '</th><th>' + i18n[currLang].lensMountTH + '</th><th>' + i18n[currLang].lensScoreTH + '</th></tr></thead><tbody>';
    result.results.forEach(function(r) {
        html += '<tr' + (r.perfect ? ' class="lens-tr-perfect"' : '') + '>' +
            '<td><strong>' + escHtml(r.model) + '</strong></td>' +
            '<td>' + escHtml(r.sensor) + '</td>' +
            '<td>' + r.mag + 'x</td>' +
            '<td>' + (r.wd || '-') + '</td>' +
            '<td>' + escHtml(_tr(r.coaxial, FA_COAXIAL_EN)) + '</td>' +
            '<td>' + (r.dof || '-') + '</td>' +
            '<td>' + escHtml(_tr(r.telecentric, FA_COAXIAL_EN) || '-') + '</td>' +
            '<td class="code-font">' + escHtml(r.materialCode || '-') + '</td>' +
            '<td>' + escHtml(r.mount) + '</td>' +
            '<td>' + r.score.toFixed(4) + (r.perfect ? ' ★' : '') + '</td></tr>';
    });
    html += '</tbody></table></div>';
    resultsDiv.innerHTML = html;
};

// 执行参数选型
window.doParamMatch = function() {
    var params = {
        sensor: document.getElementById('lens-param-sensor').value,
        mag: document.getElementById('lens-param-mag').value,
        wd: document.getElementById('lens-param-wd').value,
        mount: document.getElementById('lens-param-mount').value,
        coaxial: document.getElementById('lens-param-coaxial').value
    };
    var result = window.matchByParams(params);
    var resultsDiv = document.getElementById('lens-param-results');
    document.getElementById('lens-param-result').classList.remove('hidden');
    if (result.error) { resultsDiv.innerHTML = '<div class="empty-state">' + escHtml(result.error) + '</div>'; return; }
    if (result.results.length === 0) { resultsDiv.innerHTML = '<div class="empty-state">' + i18n[currLang].lensNotFound + '</div>'; return; }
    var html = '<p class="hint-text">' + i18n[currLang].lensMatchCount.replace('{n}', result.results.length) + '</p>';
    html += '<div class="table-wrapper"><table class="lens-table">';
    html += '<thead><tr><th>' + i18n[currLang].faTH_Model + '</th><th>Sensor</th><th>' + i18n[currLang].lensMagTH + '</th><th>WD(mm)</th><th>' + i18n[currLang].lensCoaxTH + '</th><th>' + i18n[currLang].lensDOFTH + '</th><th>' + i18n[currLang].lensTeleTH + '</th><th>' + i18n[currLang].lensMatCodeTH + '</th><th>' + i18n[currLang].lensMountTH + '</th><th>' + i18n[currLang].lensScoreTH + '</th></tr></thead><tbody>';
    result.results.forEach(function(r) {
        var tags = '';
        if (r.mountMatch) tags += '<span class="lens-tag lens-tag-ok">' + i18n[currLang].lensMountTag + '</span> ';
        if (r.coaxialMatch) tags += '<span class="lens-tag lens-tag-ok">' + i18n[currLang].lensCoaxTag + '</span> ';
        html += '<tr>' +
            '<td><strong>' + escHtml(r.model) + '</strong></td>' +
            '<td>' + escHtml(r.sensor) + '</td>' +
            '<td>' + r.mag + 'x</td>' +
            '<td>' + (r.wd || '-') + '</td>' +
            '<td>' + escHtml(_tr(r.coaxial, FA_COAXIAL_EN)) + '</td>' +
            '<td>' + (r.dof || '-') + '</td>' +
            '<td>' + escHtml(_tr(r.telecentric, FA_COAXIAL_EN) || '-') + '</td>' +
            '<td class="code-font">' + escHtml(r.materialCode || '-') + '</td>' +
            '<td>' + escHtml(r.mount) + '</td>' +
            '<td>' + r.score.toFixed(4) + ' ' + tags + '</td></tr>';
    });
    html += '</tbody></table></div>';
    resultsDiv.innerHTML = html;
};

// 点击外部关闭自动补全
document.addEventListener('click', function(e) {
    var suggest = document.getElementById('lens-suggest');
    if (suggest && !e.target.closest('.lens-search-wrap')) {
        suggest.classList.remove('active');
    }
});

// 辅助函数 (escHtml 使用全局定义)

// 辅助函数 (使用全局 showToast 和 escHtml)

// 延迟初始化（首屏不渲染隐藏的远心镜头下拉框）
var _lensUiInitialized = false;
function _ensureLensUiInit() {
    if (_lensUiInitialized) return;
    _lensUiInitialized = true;
    initDropdowns();
}
document.addEventListener('selector-lens-tool', function(e) {
    if (e.detail === 'lens') _ensureLensUiInit();
});
if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(_ensureLensUiInit, { timeout: 2500 });
} else {
    setTimeout(_ensureLensUiInit, 1000);
}

})();
