/* bundle-tool.js — 2.5D 套包选型工具（参数表单匹配 + accDB 级联） */
(function() {
    'use strict';

    var COL = window.COL;

    function t(k) {
        var d = window.i18n && window.i18n[window.currLang];
        return d && d[k] !== undefined ? d[k] : k;
    }

    // ===== 状态 =====
    var _allBundles = [];
    var _allAcc = [];
    var _selectedBundleRow = null;
    var _params = {};     // { '2.5D类型': '', '版本': '', '光源类型': '', '光源长度': '', '相机': '', '相机数量': '' }
    var _formOptions = {  // 每个字段的可选值列表
        bundleModel: [],
        version: [],
        lightType: [],
        lightSize: [],
        camera: [],
        qty: []
    };
    var _savedOptions = {};

    var FIELD_MAP = {
        'bundleModel': '2.5D类型',
        'version': '版本',
        'lightType': '光源类型',
        'lightSize': '光源长度',
        'camera': '相机',
        'qty': '相机数量'
    };

    // ===== 数据加载 =====
    function loadData() {
        _allBundles = window.bundleDB || [];
        _allAcc = window.accDB || [];
    }

    function getBundles() {
        return _allBundles.filter(function(b) { return b[COL.DATA_TYPE] === '2.5D套包'; });
    }

    // ===== 参数解析 =====
    function collectParams() {
        var bundles = getBundles();

        var schemes = {};
        var vers = {};
        var lts = {};
        var lsz = {};
        var cams = {};
        var qtys = {};

        bundles.forEach(function(b) {
            var v = (b[COL.VERSION] || '').trim();
            if (v) vers[v] = true;

            var content = (b[COL.BUNDLE_CONTENT] || '').split(';').map(function(s) { return s.trim(); }).filter(function(s) { return s !== ''; });
            content.forEach(function(item) {
                if (item.indexOf('方案') >= 0) schemes[item] = true;
                else if (item.indexOf('光源') >= 0) lts[item] = true;
                else if (/^\d+$/.test(item)) qtys[item] = true;
                else if (/mm$/.test(item)) lsz[item] = true;
                else if (item.indexOf('相机') >= 0) cams[item] = true;
            });
        });

        _formOptions.bundleModel = sortKeys(schemes);
        _formOptions.version = sortKeys(vers);
        _formOptions.lightType = sortKeys(lts);
        _formOptions.lightSize = sortKeys(lsz);
        _formOptions.camera = sortKeys(cams);
        _formOptions.qty = sortKeys(qtys);

        _savedOptions.lightType = _formOptions.lightType.slice();
        _savedOptions.lightSize = _formOptions.lightSize.slice();
        _savedOptions.camera = _formOptions.camera.slice();
        _savedOptions.qty = _formOptions.qty.slice();
        _savedOptions.version = _formOptions.version.slice();
    }

    function sortKeys(obj) {
        return Object.keys(obj).sort(function(a, b) { return a.localeCompare(b); });
    }

    // 当前数据源直接在套包内容中记录光源/尺寸；优先从套包内容取值，兼容旧版 accDB 分类。
    function getBundleContentItemsForScheme(schemeModel, predicate) {
        if (!schemeModel) return [];
        var values = {};
        getBundles().forEach(function(b) {
            var content = (b[COL.BUNDLE_CONTENT] || '').split(';').map(function(s) { return s.trim(); }).filter(Boolean);
            if (content.indexOf(schemeModel) < 0) return;
            content.forEach(function(item) {
                if (predicate(item)) values[item] = true;
            });
        });
        return sortKeys(values);
    }

    function isLightTypeItem(item) {
        return item.indexOf('光源') >= 0 && item !== '光源长度' && item !== '光源直径' && item !== '光源颜色';
    }

    // ===== accDB 级联查询：根据方案获取可选光源类型 =====
    function getLightTypesForScheme(schemeModel) {
        var bundleLightTypes = getBundleContentItemsForScheme(schemeModel, isLightTypeItem);
        if (bundleLightTypes.length) return bundleLightTypes;

        if (!_allAcc.length || !schemeModel) return [];
        for (var i = 0; i < _allAcc.length; i++) {
            var a = _allAcc[i];
            if (a[COL.CATEGORY] === '2.5D类型' && a[COL.MODEL] === schemeModel) {
                var tags = (a[COL.LINK_TAG] || '').split(';').map(function(s) { return s.trim(); }).filter(Boolean);
                var lightCats = [];
                tags.forEach(function(t) {
                    if (t.indexOf('光源') >= 0 && t !== '光源长度' && t !== '光源直径' && t !== '光源颜色') {
                        lightCats.push(t);
                    }
                });
                if (!lightCats.length) return [];
                var models = [];
                _allAcc.forEach(function(acc) {
                    if (lightCats.indexOf(acc[COL.CATEGORY]) >= 0) {
                        models.push(acc[COL.MODEL]);
                    }
                });
                return models.sort(function(x, y) { return x.localeCompare(y); });
            }
        }
        return [];
    }

    function isDiameterScheme(schemeModel) {
        if (schemeModel && schemeModel.indexOf('直径') >= 0) return true;
        if (!_allAcc.length || !schemeModel) return false;
        for (var i = 0; i < _allAcc.length; i++) {
            var a = _allAcc[i];
            if (a[COL.CATEGORY] === '2.5D类型' && a[COL.MODEL] === schemeModel) {
                var tags = (a[COL.LINK_TAG] || '').split(';').map(function(s) { return s.trim(); }).filter(Boolean);
                return tags.indexOf('光源直径') >= 0;
            }
        }
        return false;
    }

    function getSizeOptionsForScheme(schemeModel) {
        var bundleSizes = getBundleContentItemsForScheme(schemeModel, function(item) { return /mm$/.test(item); });
        if (bundleSizes.length) return bundleSizes;

        if (!_allAcc.length) return [];
        var sizeCat = isDiameterScheme(schemeModel) ? '光源直径' : '光源长度';
        var models = [];
        _allAcc.forEach(function(acc) {
            if (acc[COL.CATEGORY] === sizeCat) {
                models.push(acc[COL.MODEL]);
            }
        });
        return models.sort(function(x, y) { return x.localeCompare(y); });
    }

    var SCHEME_DISPLAY = {
        '相位方案': '相位偏折方案'
    };

    // ===== 表单渲染 =====
    function renderForm() {
        var fields = [
            { id: 'bundle-model', optKey: 'bundleModel', label: t('bundleParamModel') },
            { id: 'bundle-light-type', optKey: 'lightType', label: t('bundleParamLightType') },
            { id: 'bundle-light-size', optKey: 'lightSize', label: t('bundleParamLightSize') },
            { id: 'bundle-camera', optKey: 'camera', label: t('bundleParamCamera') },
            { id: 'bundle-qty', optKey: 'qty', label: t('bundleParamQty') },
            { id: 'bundle-ver', optKey: 'version', label: t('bundleParamVer') }
        ];

        fields.forEach(function(f) {
            var sel = document.getElementById(f.id);
            if (!sel) return;
            var opts = _formOptions[f.optKey] || [];
            sel.innerHTML = '<option value="">-- ' + t('bundleSelectHint') + ' --</option>';
            opts.forEach(function(v) {
                var opt = document.createElement('option');
                opt.value = v;
                opt.textContent = (f.optKey === 'bundleModel' && SCHEME_DISPLAY[v]) ? SCHEME_DISPLAY[v] : v;
                sel.appendChild(opt);
            });
            if (_params[f.optKey]) sel.value = _params[f.optKey];
        });
    }

    // ===== 参数变更 → 级联 → 过滤 → 更新结果 =====
    function onParamChange() {
        // 记录变更前的值
        var prev = {};
        var order = ['bundleModel', 'lightType', 'lightSize', 'camera', 'qty', 'version'];
        order.forEach(function(k) { prev[k] = _params[k]; });

        _params.bundleModel = document.getElementById('bundle-model').value;
        _params.version = document.getElementById('bundle-ver').value;
        _params.lightType = document.getElementById('bundle-light-type').value;
        _params.lightSize = document.getElementById('bundle-light-size').value;
        _params.camera = document.getElementById('bundle-camera').value;
        _params.qty = document.getElementById('bundle-qty').value;

        // 找到变更的字段，清空其后面的所有字段（恢复到"请选择"）
        var idMap = { bundleModel:'bundle-model', version:'bundle-ver', lightType:'bundle-light-type', lightSize:'bundle-light-size', camera:'bundle-camera', qty:'bundle-qty' };
        for (var i = 0; i < order.length; i++) {
            if (_params[order[i]] !== prev[order[i]]) {
                for (var j = i + 1; j < order.length; j++) {
                    _params[order[j]] = '';
                    var el = document.getElementById(idMap[order[j]]);
                    if (el) el.value = '';
                }
                break;
            }
        }

        cascadeFields();
        updateMatchResults();
    }

    function cascadeFields() {
        var scheme = _params.bundleModel;
        var bundles = getBundles();
        var hasAny = _params.bundleModel || _params.version || _params.lightType || _params.lightSize || _params.camera || _params.qty;

        // 无任何选择 → 恢复全部选项
        if (!hasAny) {
            ['lightType', 'lightSize', 'camera', 'qty'].forEach(function(k) {
                if (_savedOptions[k]) _formOptions[k] = _savedOptions[k].slice();
            });
            renderDropdown('bundle-light-type', _formOptions.lightType, 'lightType');
            renderDropdown('bundle-light-size', _formOptions.lightSize, 'lightSize');
            renderDropdown('bundle-camera', _formOptions.camera, 'camera');
            renderDropdown('bundle-qty', _formOptions.qty, 'qty');
            var sl = document.querySelector('label[data-i18n="bundleParamLightSize"]');
            if (sl) sl.textContent = '光源长度';
            return;
        }

        // 根据当前所有已选参数筛选匹配的套包
        var matching = bundles.filter(function(b) {
            var c = (b[COL.BUNDLE_CONTENT] || '').split(';').map(function(s) { return s.trim(); }).filter(Boolean);
            if (_params.bundleModel && c.indexOf(_params.bundleModel) < 0) return false;
            if (_params.version && b[COL.VERSION] !== _params.version) return false;
            if (_params.lightType && c.indexOf(_params.lightType) < 0) return false;
            if (_params.lightSize && c.indexOf(_params.lightSize) < 0) return false;
            if (_params.camera && c.indexOf(_params.camera) < 0) return false;
            if (_params.qty && c.indexOf(_params.qty) < 0) return false;
            return true;
        });

        // 从匹配套包中提取各字段的可选值
        var avail = { lts: {}, lsz: {}, cams: {}, qtys: {} };
        matching.forEach(function(b) {
            (b[COL.BUNDLE_CONTENT] || '').split(';').forEach(function(s) {
                var item = s.trim();
                if (!item) return;
                if (item.indexOf('光源') >= 0) avail.lts[item] = true;
                else if (/^\d+$/.test(item)) avail.qtys[item] = true;
                else if (/mm$/.test(item)) avail.lsz[item] = true;
                else if (item.indexOf('相机') >= 0) avail.cams[item] = true;
            });
        });

        // 级联更新各个未填字段的下拉选项
        if (!_params.lightType) {
            var ltOpts = scheme ? getLightTypesForScheme(scheme).filter(function(t) { return avail.lts[t]; }) : sortKeys(avail.lts);
            _formOptions.lightType = ltOpts.length ? ltOpts : (scheme ? getLightTypesForScheme(scheme) : sortKeys(avail.lts));
            renderDropdown('bundle-light-type', _formOptions.lightType, 'lightType');
        }

        if (!_params.lightSize) {
            var szOpts = scheme ? getSizeOptionsForScheme(scheme).filter(function(s) { return avail.lsz[s]; }) : sortKeys(avail.lsz);
            _formOptions.lightSize = szOpts.length ? szOpts : (scheme ? getSizeOptionsForScheme(scheme) : sortKeys(avail.lsz));
            renderDropdown('bundle-light-size', _formOptions.lightSize, 'lightSize');
        }

        if (!_params.camera) {
            _formOptions.camera = sortKeys(avail.cams);
            renderDropdown('bundle-camera', _formOptions.camera, 'camera');
        }

        if (!_params.qty) {
            _formOptions.qty = sortKeys(avail.qtys);
            renderDropdown('bundle-qty', _formOptions.qty, 'qty');
        }

        // 更新光源尺寸标签
        var sizeLabel = document.querySelector('label[data-i18n="bundleParamLightSize"]');
        if (sizeLabel) sizeLabel.textContent = (scheme && isDiameterScheme(scheme)) ? '光源直径' : '光源长度';
    }

    function renderDropdown(id, options, paramKey) {
        var sel = document.getElementById(id);
        if (!sel) return;
        sel.innerHTML = '<option value="">-- ' + t('bundleSelectHint') + ' --</option>';
        options.forEach(function(v) {
            var opt = document.createElement('option');
            opt.value = v;
            opt.textContent = v;
            sel.appendChild(opt);
        });
        if (_params[paramKey]) sel.value = _params[paramKey];
    }

    function filterBundles() {
        var bundles = getBundles();
        var hasAnyParam = _params.bundleModel || _params.version || _params.lightType || _params.lightSize || _params.camera || _params.qty;
        if (!hasAnyParam) return [];

        return bundles.filter(function(b) {
            var content = (b[COL.BUNDLE_CONTENT] || '').split(';').map(function(s) { return s.trim(); }).filter(function(s) { return s !== ''; });

            if (_params.bundleModel && content.indexOf(_params.bundleModel) < 0) return false;
            if (_params.version && b[COL.VERSION] !== _params.version) return false;
            if (_params.lightType && content.indexOf(_params.lightType) < 0) return false;
            if (_params.lightSize && content.indexOf(_params.lightSize) < 0) return false;
            if (_params.camera && content.indexOf(_params.camera) < 0) return false;
            if (_params.qty && content.indexOf(_params.qty) < 0) return false;

            return true;
        });
    }

    function updateMatchResults() {
        var matches = filterBundles();
        var area = document.getElementById('bundle-matches-area');
        var list = document.getElementById('bundle-matches-list');
        var empty = document.getElementById('bundle-matches-empty');
        var count = document.getElementById('bundle-match-count');

        var hasAnyParam = _params.bundleModel || _params.version || _params.lightType || _params.lightSize || _params.camera || _params.qty;

        if (!hasAnyParam) {
            area.classList.add('hidden');
            _selectedBundleRow = null;
            clearBOM();
            return;
        }

        area.classList.remove('hidden');

        if (count) {
            count.textContent = t('bundleMatchFound') + ' ' + matches.length + ' ' + t('bundleMatchUnit');
        }

        if (matches.length === 0) {
            list.innerHTML = '';
            empty.classList.remove('hidden');
            _selectedBundleRow = null;
            clearBOM();
            return;
        }

        empty.classList.add('hidden');

        list.innerHTML = '';
        matches.forEach(function(row) {
            var card = document.createElement('div');
            card.className = 'bundle-match-card' + (_selectedBundleRow === row ? ' selected' : '');
            card._row = row;

            var radio = document.createElement('div');
            radio.className = 'bundle-match-radio';
            card.appendChild(radio);

            var info = document.createElement('div');
            info.className = 'bundle-match-info';

            var titleLine = document.createElement('div');
            titleLine.className = 'bundle-match-title';
            var ver = row[COL.VERSION] || '-';
            var titleText = (row[COL.MODEL] || '-') + '  v' + ver;
            titleLine.textContent = titleText;
            titleLine.title = titleText;
            info.appendChild(titleLine);

            if (row[COL.DESC]) {
                var descLine = document.createElement('div');
                descLine.className = 'bundle-match-desc';
                descLine.textContent = row[COL.DESC];
                descLine.title = row[COL.DESC];
                info.appendChild(descLine);
            }

            var codeLine = document.createElement('div');
            codeLine.className = 'bundle-match-code';
            codeLine.textContent = (row[COL.MATERIAL_CODE] || '-');
            codeLine.title = codeLine.textContent;
            info.appendChild(codeLine);

            card.appendChild(info);

            card.onclick = function() {
                selectBundle(row);
            };

            list.appendChild(card);
        });

        if (matches.length === 1 && _selectedBundleRow !== matches[0]) {
            selectBundle(matches[0]);
        }
    }

    function selectBundle(row) {
        _selectedBundleRow = row;

        var cards = document.querySelectorAll('.bundle-match-card');
        cards.forEach(function(c) {
            c.classList.toggle('selected', c._row === row);
        });

        var content = (row[COL.BUNDLE_CONTENT] || '').split(';').map(function(s) { return s.trim(); }).filter(function(s) { return s !== ''; });
        content.forEach(function(item) {
            if (item.indexOf('光源') >= 0 && !_params.lightType) {
                _params.lightType = item;
                var el = document.getElementById('bundle-light-type');
                if (el) el.value = item;
            } else if (/mm$/.test(item) && !_params.lightSize) {
                _params.lightSize = item;
                var el = document.getElementById('bundle-light-size');
                if (el) el.value = item;
            } else if (item.indexOf('相机') >= 0 && !_params.camera) {
                _params.camera = item;
                var el = document.getElementById('bundle-camera');
                if (el) el.value = item;
            } else if (/^\d+$/.test(item) && !_params.qty) {
                _params.qty = item;
                var el = document.getElementById('bundle-qty');
                if (el) el.value = item;
            }
        });

        generateBOM(row);
    }

    // ===== BOM =====
    function generateBOM(row) {
        var resultDiv = document.getElementById('bundle-result-body');
        var emptyDiv = document.getElementById('bundle-result-empty');
        var bomArea = document.getElementById('bundle-result');

        if (!row) {
            bomArea.classList.add('hidden');
            emptyDiv.classList.remove('hidden');
            return;
        }

        var selectedQty = _params.qty || '1';
        var html = '';

        // 套包 SKU 行 — 高亮显示
        html += '<tr class="bundle-bom-package">' +
            '<td class="code-font">' + escHtml(row[COL.CATEGORY] || '') + '</td>' +
            '<td class="code-font">' + escHtml(row[COL.MATERIAL_CODE] || '') + '</td>' +
            '<td>' + escHtml(row[COL.MODEL] || '') + '</td>' +
            '<td>' + escHtml(row[COL.DESC] || '') + '</td>' +
            '<td>' + escHtml(row[COL.VERSION] || '') + '</td>' +
            '<td class="cell--numeric">' + selectedQty + '</td>' +
            '</tr>';

        // 遍历 O 列套包内容，以子项形式展示
        var content = (row[COL.BUNDLE_CONTENT] || '').split(';').map(function(s) { return s.trim(); }).filter(function(s) { return s !== ''; });
        var lightItems = [];
        var lightDetails = [];
        var componentItems = [];
        content.forEach(function(item) {
            if (item.indexOf('方案') >= 0) return; // 方案是筛选条件，不作为 BOM 组件
            if (isLightTypeItem(item)) {
                lightItems.push(item);
                return;
            }
            if (/mm$/.test(item) || (item.endsWith('光') && !item.endsWith('光源'))) {
                lightDetails.push(item); // 光源长度、光源颜色与光源合并展示
                return;
            }
            if (/^\d+$/.test(item)) return;      // 跳过纯数字（数量参数）
            if (item === '标配' || item === '中性') return; // 跳过版本标记
            componentItems.push({ model: item, lookupModel: item });
        });
        if (lightItems.length) {
            var lightModel = lightItems.join('、');
            if (lightDetails.length) lightModel += '（' + lightDetails.join('，') + '）';
            componentItems.unshift({ model: lightModel, lookupModel: lightItems[0] });
        }

        var compHtml = '';
        componentItems.forEach(function(component) {
            var acc = findAccByModel(component.lookupModel);
            compHtml += '<tr class="bundle-bom-component">' +
                '<td>' + escHtml(acc ? (acc[COL.CATEGORY] || '') : '') + '</td>' +
                '<td class="code-font">' + escHtml(acc ? (acc[COL.MATERIAL_CODE] || '') : '') + '</td>' +
                '<td>' + escHtml(component.model) + '</td>' +
                '<td>' + escHtml(acc ? (acc[COL.DESC] || '') : '') + '</td>' +
                '<td>' + escHtml(acc ? (acc[COL.VERSION] || '') : '') + '</td>' +
                '<td class="cell--numeric">1</td>' +
                '</tr>';
        });
        if (compHtml) {
            html += '<tr class="bundle-bom-components-header"><td colspan="6">' + t('bundleContains') + '</td></tr>' + compHtml;
        }

        resultDiv.innerHTML = html;
        bomArea.classList.remove('hidden');
        emptyDiv.classList.add('hidden');
    }

    function findAccByModel(model) {
        if (!_allAcc.length || !model) return null;
        for (var i = 0; i < _allAcc.length; i++) {
            if (_allAcc[i][COL.MODEL] && _allAcc[i][COL.MODEL].trim() === model) {
                return _allAcc[i];
            }
        }
        return null;
    }

    function clearBOM() {
        document.getElementById('bundle-result').classList.add('hidden');
        document.getElementById('bundle-result-empty').classList.remove('hidden');
        document.getElementById('bundle-result-body').innerHTML = '';
    }

    // ===== 初始化 =====
    function initUI() {
        collectParams();
        renderForm();

        ['bundle-model', 'bundle-ver', 'bundle-light-type', 'bundle-light-size', 'bundle-camera', 'bundle-qty'].forEach(function(id) {
            var el = document.getElementById(id);
            if (el) el.onchange = onParamChange;
        });

        document.getElementById('bundle-matches-area').classList.add('hidden');
        document.getElementById('bundle-result').classList.add('hidden');
    }

    // 配单切换后使下拉框与结果引用同一版数据；首次处于隐藏态时延迟到进入 2.5D 视图再渲染 DOM。
    var _bundleInitialized = false;
    var _bundlePendingRefresh = false;
    function refreshBundleUI() {
        _bundleInitialized = true;
        _bundlePendingRefresh = false;
        const prior = _selectedBundleRow;
        const filters = _params;
        _params = {};
        loadData();
        _selectedBundleRow = null;
        clearBOM();
        initUI();
        if (!Object.values(filters).some(Boolean)) return;
        // 逐项恢复仍能匹配套包的条件，重新生成结果和 BOM。
        for (const key of ['bundleModel', 'lightType', 'lightSize', 'camera', 'qty', 'version']) {
            if (!filters[key]) continue;
            _params[key] = filters[key];
            if (!filterBundles().length) _params[key] = '';
        }
        renderForm();
        cascadeFields();
        updateMatchResults();
        if (prior && !_selectedBundleRow) {
            const row = filterBundles().find(item => item[COL.MATERIAL_CODE] === prior[COL.MATERIAL_CODE] &&
                item[COL.MODEL] === prior[COL.MODEL] && item[COL.VERSION] === prior[COL.VERSION]);
            if (row) selectBundle(row);
        }
    }

    document.addEventListener('selector-view', function(e) {
        if (e.detail === 'bundle' && _bundlePendingRefresh) {
            refreshBundleUI();
        }
    });

    window.addEventListener('hik-camdb-ready', function() {
        var viewEl = document.getElementById('view-bundle');
        if (!_bundleInitialized && (!viewEl || !viewEl.classList.contains('active'))) {
            _bundlePendingRefresh = true;
            return;
        }
        refreshBundleUI();
    });

    // ===== 辅助 =====
    function escHtml(s) {
        if (!s) return '';
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

})();
