/* 全局变量：供外部模块（fa.js / lens.js / lens-ui.js）通过 bare identifier 访问 */
(function(){
        // ========== CSV 列名常量表 ==========
        const COL = {
            DATA_TYPE: "数据类型",
            CATEGORY: "分类",
            MODEL: "型号",
            VERSION: "版本",
            MATERIAL_CODE: "物料编码",
            MATERIAL_CODE_ALT: "物料代码",
            DESC: "描述",
            CAM_TAG: "相机标签",
            LINK_TAG: "联动标签",
            LINK_TAG2: "第二级联动标签",
            MATCH_TAG: "匹配标签",
            MATCH_TAG2: "第二级匹配标签",
            MATCH_TAG3: "第三级匹配标签",
            DEP_TAG: "依赖标签",
            SCENE: "场景",
            SELECT_DESC: "选型描述",
            VER_FLAG: "版本标识",
            FILTER_ENABLE: "筛选框使能",
            FREE_ACC: "自由配件",
            QTY: "数量",
            URL: "超链接",
            REMARK: "备注",
            RESOLUTION: "分辨率",
            FRAMERATE: "帧率",
            PIXEL: "像元",
            SENSOR: "Sensor型号",
            INTERFACE: "数据接口",
            COLOR: "颜色",
            MOUNT: "镜头接口",
            BUNDLE_CONTENT: "2.5D套包内容"
        };



        // ---------- 全局变量 ----------
        let allData = [], camDB = [], accDB = [], bundleDB = [];
        var _dataReady = false;
        function _onDataReady(fn) { if (_dataReady) { fn(); return; } var _chk = setInterval(function() { if (_dataReady) { clearInterval(_chk); fn(); } }, 50); }
        // 暴露给外部模块（FA 镜头工具等）使用
        window.camDB = camDB;
        window.accDB = accDB;
        window.bundleDB = bundleDB;
        window._onDataReady = _onDataReady;
        window.COL = COL;
          // { id, category, item, qty, filterKeyword, userSet }
        
        let camQty = 1;
                let currentDataVersion = "";

        // 预览搜索相关
        let currentSearchResults = [];
        let currentSearchIndex = -1;

        

        function extractVersionFromFileName(fileName) {
            if (!fileName) return "";
            const match = fileName.match(/[Vv]?(\d+\.\d+)/);
            if (match) {
                var v = match[0]; // "V1.13", "v1.13", or "1.13"
                // 统一格式：V + 版本号
                if (v[0] === 'V' || v[0] === 'v') return 'V' + v.slice(1);
                return v;
            }
            return "";
        }

        function updateVersionDisplay() {
            var versionSpan = document.getElementById('versionTag');
            if (versionSpan) {
                if (currentDataVersion) {
                    versionSpan.innerText = i18n[currLang].verPrefix + currentDataVersion;
                    versionSpan.classList.remove('hidden');
                } else {
                    versionSpan.innerText = '';
                    versionSpan.classList.add('hidden');
                }
            }
            // 开发者面板版本信息
            var devVerEl = document.getElementById('devVersionInfo');
            if (devVerEl) {
                devVerEl.textContent = currentDataVersion ? i18n[currLang].verPrefix + currentDataVersion : i18n[currLang].noDataVersion;
            }
        }

        

        const sel = { t: document.getElementById('camType'), m: document.getElementById('camModel'), v: document.getElementById('camVer') };
        const selG = document.getElementById('camGroup');

        // ===== 相机大类分组 =====
        // 规则: CL/CIS→线阵, CB→板级, CI→红外, HDMI/显微→显微测量, 2.5D→2.5D测量, 其余(CU/CS/CT/CH)→面阵
        function camGroupOfCategory(cat) {
            if (!cat) return '';
            if (cat.indexOf('CL系列') === 0 || cat.indexOf('CIS') === 0) return 'line';
            if (cat.indexOf('CB系列') === 0) return 'board';
            if (cat.indexOf('CI系列') === 0) return 'ir';
            if (cat.indexOf('HDMI') === 0 || cat.indexOf('显微') >= 0) return 'micro';
            if (cat === '2.5D套包' || cat.indexOf('2.5D') === 0) return '25d';
            // CU/CS/CT/CH 及默认 → 面阵
            return 'area';
        }
        function camGroupLabel(key) {
            const t = i18n[currLang];
            return { area: t.camGroupArea, line: t.camGroupLine, board: t.camGroupBoard, ir: t.camGroupIR, micro: t.camGroupMicro, '25d': t.camGroup25D }[key] || '';
        }
        function camGroupAllKey() { return ''; }
        // 产品系列按大类过滤（返回 camDB 中符合当前大类的分类集合，保持原有分类出现顺序）
        function camCategoriesForGroup(groupKey) {
            const all = [...new Set(camDB.map(c=>c[COL.CATEGORY]).filter(function(c){return c!=="2.5D套包" || groupKey === '25d';}))];
            if (!groupKey || groupKey === camGroupAllKey()) {
                // "全部" 时排除 2.5D套包（默认场景），2.5D 由独立工具处理
                return all.filter(c=>camGroupOfCategory(c) !== '25d');
            }
            if (groupKey === '25d') {
                // 2.5D 大类: 返回空（触发跳转到 2.5D 工具）
                return all.filter(c=>camGroupOfCategory(c) === '25d');
            }
            return all.filter(c=>camGroupOfCategory(c) === groupKey);
        }

        window.camGroupOfCategory = camGroupOfCategory;
        window.camCategoriesForGroup = camCategoriesForGroup;

        function getField(obj, fieldNames) {
            for(let name of fieldNames) {
                if(obj[name] !== undefined && obj[name] !== '') return obj[name];
            }
            return '';
        }

        function computeDefaultQuantity(cat) {
            const cam = camDB.find(c=>c[COL.MODEL]===sel.m.value && c[COL.VERSION]===sel.v.value);
            let dv=1;
            if(cam && cam[cat]) dv=parseFloat(cam[cat]);
            if(isNaN(dv)) dv=1;
            return dv;
        }

        function selectedCamera() {
            return camDB.find(c => c[COL.MODEL] === sel.m.value && c[COL.VERSION] === sel.v.value);
        }

        function getAllItemsForCategory(cat) {
            const camera = selectedCamera();
            return accDB.filter(a => a[COL.CATEGORY] === cat && !tagMatcher.isCameraExcluded(a, camera));
        }

        // 核心：从上级配件行读取列名为配件分类的数值
        function getPresetQtyFromSourceItem(category, sourceItem) {
            if (!sourceItem) return 1;
            let val = sourceItem[category];
            if (val !== undefined && val !== '') {
                let qty = parseFloat(val);
                if (!isNaN(qty) && qty > 0) return qty;
            }
            return 0;
        }

        function getCurrentActiveTagsSet() {
            const cam = camDB.find(c=>c[COL.MODEL]===sel.m.value && c[COL.VERSION]===sel.v.value);
            if(!cam) return new Set();
            let tags = parseTags(cam[COL.CAM_TAG]);
            Object.values(Store.getMemo()).forEach(s=>{ if(s?.item) tags = [...tags, ...parseTags(s.item[COL.LINK_TAG]), ...parseTags(s.item[COL.LINK_TAG2])]; });
            Store.getFree().forEach(card=>{ if(card.item) tags = [...tags, ...parseTags(card.item[COL.LINK_TAG]), ...parseTags(card.item[COL.LINK_TAG2])]; });
            return new Set(tags);
        }

        // 重新构建依赖配件：遍历场景配件行的所有属性，找出值为正数且分类在 accDB 中存在的列
        // 仅操作非用户手动选中的条目
        function rebuildDependentAccessoriesFromCSVColumns(scenarioItem) {
            if (!scenarioItem) return;
            const allCategories = new Set(accDB.map(acc => acc[COL.CATEGORY]));
            const categoriesToSet = new Map();
            for (let key in scenarioItem) {
                if (allCategories.has(key)) {
                    let qty = parseFloat(scenarioItem[key]);
                    if (!isNaN(qty) && qty > 0) {
                        categoriesToSet.set(key, qty);
                    }
                }
            }
            categoriesToSet.forEach((qty, cat) => {
                const existing = Store.getMemo(cat);
                if (existing) {
                    if (!existing.manualQty) Store.patchMemo(cat, { qty });
                } else {
                    Store.setMemo(cat, { item: null, qty: qty, userSet: false });
                }
            });
            for (let cat in Store.getMemo()) {
                if (!categoriesToSet.has(cat)) {
                    const entry = Store.getMemo(cat);
                    if (entry && !entry.userSet && (!entry.item || entry.item[COL.SCENE] !== "1")) {
                        Store.deleteMemo(cat);
                    }
                }
            }
        }

        // 核心联动 (主选型)
        function hSync(cat, isP) {
            const card = document.querySelector('.acc-dom[data-cat="' + escAttr(cat) + '"]');
            if(!card) return;
            const tags = getActiveTags();
            const items = getAllItemsForCategory(cat).filter(a =>
                a[COL.FREE_ACC] !== '1' && matchAccessoryTags(a, tags, COL).visible);
            if(!items.length) return;
            const pf = (items[0][COL.SELECT_DESC]==="1")?"型号":"描述";
            const pv = card.querySelector('.a-primary')?.value;
            if(!pv) {
                const input = card.querySelector('.qty-box');
                if (!isP && input) {
                    const qty = clampQty(+input.value);
                    input.value = qty;
                    Store.setMemo(cat, { item: null, qty, manualQty: true });
                    return;
                }
                Store.deleteMemo(cat);
                updateHierarchy(false);
                return;
            }
            const sets = items.filter(a=>a[pf]===pv);
            const setsV = card.querySelector('.a-ver')?.value;
            const newItem = (isP?sets[0]:(setsV?sets.find(i=>i[COL.VERSION]===setsV):sets[0]));
            if(!newItem) {
                Store.deleteMemo(cat);
                updateHierarchy(false);
                return;
            }
            const oldItem = Store.getMemo(cat)?.item;
            const isScenarioChange = (newItem[COL.SCENE]==="1") && (!oldItem || oldItem[COL.MODEL] !== newItem[COL.MODEL] || oldItem[COL.VERSION] !== newItem[COL.VERSION]);

            const prior = Store.getMemo(cat);
            const qty = clampQty(parseFloat(card.querySelector('.qty-box')?.value || 1));
            const manualQty = prior?.manualQty || qty !== prior?.qty;
            Store.setMemo(cat, { item: newItem, qty, manualQty, userSet: true });
            if (isScenarioChange) rebuildDependentAccessoriesFromCSVColumns(newItem);

            let changed=true;
            while(changed){
                changed=false;
                const ct=getActiveTags();
                for(let k in Store.getMemo()){
                    const s=Store.getMemo(k);
                    if(!s?.item)continue;
                    if(s.userSet) continue;
                    if(!matchAccessoryTags(s.item, ct, COL, selectedCamera()).visible){
                        Store.deleteMemo(k);
                        changed=true;
                    }
                }
                Store.filterFree(function(card) {
                    if(!card.item) return true;
                    if(card.userSet) return true;
                    return matchAccessoryTags(card.item, ct, COL, selectedCamera()).visible;
                });
            }
            updateHierarchy(true);
        }

        function getActiveTags() {
            const cam = camDB.find(c=>c[COL.MODEL]===sel.m.value && c[COL.VERSION]===sel.v.value);
            if(!cam) return [];
            let ts=parseTags(cam[COL.CAM_TAG]);
            Object.values(Store.getMemo()).forEach(s=>{ if(s?.item) ts=[...ts,...parseTags(s.item[COL.LINK_TAG]),...parseTags(s.item[COL.LINK_TAG2])]; });
            Store.getFree().forEach(card=>{ if(card.item) ts=[...ts,...parseTags(card.item[COL.LINK_TAG]),...parseTags(card.item[COL.LINK_TAG2])]; });
            return [...new Set(ts)];
        }


function addFreeCardWithItem(item, qty, category) {
            const count = clampQty(parseInt(qty) || 1);
            for(let i=0;i<count;i++) {
                let newItem = null;
                if(item) {
                    newItem = { ...item };
                }
                Store.addFree({
                    id: Store.nextId(),
                    category: category || (item ? item[COL.CATEGORY] : ""),
                    item: newItem,
                    qty: 1,
                    filterKeyword: '',
                    userSet: true
                });
            }
            updateHierarchy(false);
        }

        function addFreeCardsForSecondaryCategories(secondaryCategories, count) {
            console.debug('[free] addFreeCardsForSecondaryCategories cats:', secondaryCategories, 'count:', count);
            let scenarioItem = null;
            for(let sCat in Store.getMemo()) {
                const entry = Store.getMemo(sCat);
                if(entry && entry.item && entry.item[COL.SCENE]==="1") {
                    scenarioItem = entry.item;
                    break;
                }
            }
            const n = clampQty(parseInt(count) || 1);
            for(let i=0;i<n;i++) {
                secondaryCategories.forEach(cat => {
                    let presetQty = 1;
                    if (scenarioItem) {
                        let val = scenarioItem[cat];
                        if (val !== undefined && val !== '') {
                            let q = parseFloat(val);
                            if (!isNaN(q) && q > 0) presetQty = q;
                        }
                    }
                    Store.addFree({
                        id: Store.nextId(),
                        category: cat,
                        item: null,
                        qty: presetQty,
                        filterKeyword: '',
                        userSet: true
                    });
                });
            }
            console.debug('[free] after push, Store.getFree().length:', Store.getFree().length);
            updateHierarchy(false);
        }

        function findTargetCategoryForFreeItem(item, sourceCategory) {
            var linkTags = [...parseTags(item[COL.LINK_TAG]), ...parseTags(item[COL.LINK_TAG2])];
            if (linkTags.length === 0) return null;
            var matchedCats = {};
            const camera = selectedCamera();
            for (var idx = 0; idx < accDB.length; idx++) {
                var acc = accDB[idx];
                if (acc[COL.CATEGORY] === sourceCategory || tagMatcher.isCameraExcluded(acc, camera)) continue;
                var accMatchTags = [...parseTags(acc[COL.MATCH_TAG]), ...parseTags(acc[COL.MATCH_TAG2]), ...parseTags(acc[COL.MATCH_TAG3])];
                if (accMatchTags.some(function(t) { return linkTags.indexOf(t) !== -1; })) {
                    matchedCats[acc[COL.CATEGORY]] = true;
                }
            }
            var cats = Object.keys(matchedCats);
            return cats.length > 0 ? cats[0] : null;
        }

        function removeFreeCard(cardId) {
            Store.removeFree(cardId);
            updateHierarchy(false);
        }

        function updateFreeCardFilterOnly(cardId, keyword) {
            const card = Store.findFree(c => c.id === cardId);
            if(card) {
                card.filterKeyword = keyword;
            }
        }

        function updateFreeCard(cardId, field, value) {
            const card = Store.findFree(c => c.id === cardId);
            if(!card) return;
            if(field === 'primary') {
                const items = getAllItemsForCategory(card.category);
                if(!items.length) return;
                const pf = (items[0][COL.SELECT_DESC]==="1")?"型号":"描述";
                if(!value) card.item = null;
                else {
                    const matched = items.find(i=>i[pf]===value);
                    card.item = matched ? { ...matched } : null;
                    if (card.item) {
                        card.qty = clampQty(parseFloat(card.item[COL.QTY]) || 1);
                    }
                }
                card.userSet = true;
            } else if(field === 'version') {
                if(!card.item) return;
                const items = getAllItemsForCategory(card.category);
                const pf = (items[0][COL.SELECT_DESC]==="1")?"型号":"描述";
                const matched = items.find(i=>i[pf]===card.item[pf] && i[COL.VERSION]===value);
                if(matched) card.item = { ...matched };
                if (card.item) card.qty = clampQty(parseFloat(card.item[COL.QTY]) || 1);
                card.userSet = true;
            } else if(field === 'qty') {
                card.qty = clampQty(parseFloat(value) || 1);
                card.userSet = true;
            }
            updateHierarchy(false);
        }




        function applyFilterToCard(cardElement) {
            if (!cardElement) return;
            const filterInput = cardElement.querySelector('.filter-input');
            const keyword = filterInput ? filterInput.value.toLowerCase() : '';
            const selects = cardElement.querySelectorAll('select');
            selects.forEach(sel => {
                const options = sel.querySelectorAll('option');
                options.forEach(opt => {
                    if (opt.value === "") return;
                    const match = keyword === '' || opt.text.toLowerCase().includes(keyword);
                    opt.classList.toggle('option--hidden', !match);
                });
            });
        }

        function attachGlobalFilterTrigger() {
            document.body.addEventListener('mousedown', function(e) {
                const target = e.target;
                if (target.tagName === 'SELECT') {
                    let card = target.closest('.acc-dom, .free-card');
                    if (card) {
                        applyFilterToCard(card);
                    }
                }
            }, true);
        }

        // ---------- 预览搜索功能 ----------
        function clearPreviewHighlight() {
            if (currentSearchResults.length) {
                currentSearchResults.forEach(row => {
                    row.classList.remove('preview-search-highlight');
                });
            }
            currentSearchResults = [];
            currentSearchIndex = -1;
        }

        function performPreviewSearch() {
            const searchInput = document.getElementById('previewSearchInput');
            const keyword = searchInput ? searchInput.value.trim() : '';
            clearPreviewHighlight();
            if (keyword === '') return;

            const contentDiv = document.getElementById('preview-content');
            if (!contentDiv) return;
            const allRows = contentDiv.querySelectorAll('table tbody tr');
            const matches = [];
            allRows.forEach(row => {
                const cells = row.querySelectorAll('td');
                if (cells.length >= 3) {
                    const code = cells[0]?.textContent || '';
                    const model = cells[1]?.textContent || '';
                    const desc = cells[2]?.textContent || '';
                    const text = (code + ' ' + model + ' ' + desc).toLowerCase();
                    if (text.includes(keyword.toLowerCase())) {
                        matches.push(row);
                    }
                }
            });
            if (matches.length === 0) {
                const t = i18n[currLang];
                showToast(t.noMatch || '未找到匹配项', 'warning');
                return;
            }
            currentSearchResults = matches;
            currentSearchIndex = 0;
            highlightAndScrollToRow(currentSearchResults[0]);
        }

        function highlightAndScrollToRow(row) {
            currentSearchResults.forEach(r => r.classList.remove('preview-search-highlight'));
            row.classList.add('preview-search-highlight');
            row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        function goPrevMatch() {
            if (currentSearchResults.length === 0) {
                performPreviewSearch();
                return;
            }
            currentSearchIndex = (currentSearchIndex - 1 + currentSearchResults.length) % currentSearchResults.length;
            highlightAndScrollToRow(currentSearchResults[currentSearchIndex]);
        }

        function goNextMatch() {
            if (currentSearchResults.length === 0) {
                performPreviewSearch();
                return;
            }
            currentSearchIndex = (currentSearchIndex + 1) % currentSearchResults.length;
            highlightAndScrollToRow(currentSearchResults[currentSearchIndex]);
        }

        function resetPreviewSearch() {
            const searchInput = document.getElementById('previewSearchInput');
            if (searchInput) searchInput.value = '';
            clearPreviewHighlight();
        }

        function updateHierarchy(isFullReset=false) {
            const cam = camDB.find(c=>c[COL.MODEL]===sel.m.value && c[COL.VERSION]===sel.v.value);
            if(!cam) return;
            document.getElementById('camMemoTop').innerHTML = cam[COL.REMARK] ? '<span class="memo-top">' + escHtml(i18n[currLang].memo_prefix) + escHtml(cam[COL.REMARK]) + '</span>' : "";
            document.getElementById('emptyTip').classList.add('hidden');
            document.getElementById('activeUI').classList.remove('hidden');
            let tags = parseTags(cam[COL.CAM_TAG]);
            Object.values(Store.getMemo()).forEach(s=>{ if(s?.item) tags=[...tags,...parseTags(s.item[COL.LINK_TAG]),...parseTags(s.item[COL.LINK_TAG2])]; });
            Store.getFree().forEach(card=>{ if(card.item) tags=[...tags,...parseTags(card.item[COL.LINK_TAG]),...parseTags(card.item[COL.LINK_TAG2])]; });
            const activeTags = [...new Set(tags)];
            const matches = accDB.filter(a=>{
                // 自由配件入口只是类目导航，不参与自动场景/配件卡片渲染。
                // 用户通过“添加自由配件”选择入口后，再映射到有物料编码的具体分类。
                if (a[COL.FREE_ACC] === "1") return false;
                return matchAccessoryTags(a, activeTags, COL, cam).visible;
            });
            const mGrid = document.getElementById('mainAccGrid'), sGrid = document.getElementById('scenarioGrid');
            if(isFullReset) { mGrid.innerHTML=''; sGrid.innerHTML=''; }

            const activeCats = [...new Set(matches.map(a=>a[COL.CATEGORY]))];
            activeCats.forEach(cat=>{
                const catM = matches.filter(a=>a[COL.CATEGORY]===cat);
                let card = document.querySelector('.acc-dom[data-cat="' + escAttr(cat) + '"]');
                if(!card){
                    card = document.createElement('div');
                    card.className = 'acc-dom';
                    card.dataset.cat = cat;
                    (catM[0][COL.SCENE]==="1"?sGrid:mGrid).appendChild(card);
                }
                let dv = computeDefaultQuantity(cat);
                if(Store.getMemo(cat) && Store.getMemo(cat).qty!==undefined) dv = Store.getMemo(cat).qty;
                else if(!Store.getMemo(cat)) Store.setMemo(cat, { item: null, qty: dv });
                renderMainCard(card, catM, dv, cat);
            });
            document.querySelectorAll('.acc-dom').forEach(c=>{ if(!activeCats.includes(c.dataset.cat)){ c.remove(); Store.deleteMemo(c.dataset.cat); } });

            // 自由配件卡片 — 显示所有自由配件卡片（含未选型和已选型）
            mGrid.querySelectorAll('.free-card').forEach(c => c.remove());
            Store.getFree().forEach(function(cardData) {
                try {
                    var cat = cardData.category;
                    var catAllItems = getAllItemsForCategory(cat);
                    if (!catAllItems || !catAllItems.length) return;
                    var cardDiv = document.createElement('div');
                    cardDiv.className = 'acc-card free-card';
                    cardDiv.dataset.freeId = cardData.id;
                    renderFreeCard(cardDiv, catAllItems, cardData);
                    mGrid.appendChild(cardDiv);
                } catch(e) {
                    console.error('[free] render error for card id=', cardData.id, 'cat=', cardData.category, e);
                }
            });

            document.getElementById('scenarioArea').classList.toggle('hidden', sGrid.children.length===0);
            drawBOM();
        }

        function renderMainCard(card, fullMatches, dv, cat) {
            const saved = Store.getMemo(cat);
            const t = i18n[currLang];
            const isS = (fullMatches[0][COL.SCENE]==="1");
            const pf = (fullMatches[0][COL.SELECT_DESC]==="1")?"型号":"描述";
            const enableFilter = (fullMatches[0][COL.FILTER_ENABLE] === "1");

            let filterHtml = "";
            if(enableFilter) {
                filterHtml = '<input type="text" class="filter-input" placeholder="' + escHtml('\u{1F50D} ' + t.search) + '" autocomplete="off">';
            }

            let curKV = (saved && saved.item) ? saved.item[pf] : "";
            let mMemo = (saved && saved.item) ? saved.item[COL.REMARK] : "";
            let showVer = (saved && saved.item) ? (saved.item[COL.VER_FLAG]=="1") : (fullMatches[0][COL.VER_FLAG]=="1");
            let vOpts = '<option value="">' + escHtml(t.optVer) + '</option>';
            if(curKV) {
                let sets = fullMatches.filter(a=>a[pf]===curKV);
                vOpts += sets.map(v=>'<option value="' + escHtml(v[COL.VERSION]) + '" ' + (saved?.item && saved.item[COL.VERSION]===v[COL.VERSION]?'selected':'') + '>' + escHtml(v[COL.VERSION]) + '</option>').join('');
            }
            let allOptions = fullMatches.map(m=>m[pf]);
            let uniqueOptions = [...new Set(allOptions)];
            let optionsHtml = '';
            for(let val of uniqueOptions) {
                optionsHtml += '<option value="' + escHtml(val) + '" class="match-valid" ' + (curKV===val?'selected':'') + '>' + escHtml(val) + '</option>';
            }
            let mainHtml = '<div class="card-header"><span class="card-header__title">' + escHtml(cat) + '</span>' + (isS?'':'<input type="number" class="qty-box" value="' + dv + '" min="1" max="999" onchange="hSync(\'' + esc(cat) + '\', false)">') + '</div>'
                + (mMemo?'<span class="memo-top memo-top--tight">' + escHtml(t.memo_prefix) + escHtml(mMemo) + '</span>':'')
                + '<select class="a-primary" onchange="hSync(\'' + esc(cat) + '\', true)"><option value="">' + escHtml(t.optAcc) + '</option>' + optionsHtml + '</select>'
                + '<div class="version-select-wrapper">' + (showVer?'<select class="a-ver" onchange="hSync(\'' + esc(cat) + '\', false)">' + vOpts + '</select>':'') + '</div>';
            card.innerHTML = filterHtml + mainHtml;
            card.className = isS ? 'scenario-card acc-dom' : 'acc-card acc-dom';
        }

        function renderFreeCard(cardDiv, allItems, cardData) {
            const cat = cardData.category;
            const t = i18n[currLang];
            const pf = (allItems[0][COL.SELECT_DESC]==="1")?"型号":"描述";
            const enableFilter = (allItems[0][COL.FILTER_ENABLE] === "1");
            const showVerGlobal = allItems[0][COL.VER_FLAG]=="1";

            let filterHtml = "";
            if(enableFilter) {
                filterHtml = '<input type="text" class="filter-input" placeholder="' + escHtml('\u{1F50D} ' + t.search) + '" autocomplete="off" value="' + escHtml(cardData.filterKeyword || '') + '" oninput="updateFreeCardFilterOnly(' + cardData.id + ', this.value)">';
            }

            let curKV = cardData.item ? cardData.item[pf] : "";
            let mMemo = cardData.item ? cardData.item[COL.REMARK] : "";
            let showVer = cardData.item ? (cardData.item[COL.VER_FLAG]=="1") : showVerGlobal;
            let vOpts = '<option value="">' + escHtml(t.optVer) + '</option>';
            if(curKV) {
                let sets = allItems.filter(a=>a[pf]===curKV);
                vOpts += sets.map(v=>'<option value="' + escHtml(v[COL.VERSION]) + '" ' + (cardData.item && cardData.item[COL.VERSION]===v[COL.VERSION]?'selected':'') + '>' + escHtml(v[COL.VERSION]) + '</option>').join('');
            }
            let allOptions = [...new Set(allItems.map(m=>m[pf]))];
            let optionsHtml = '';
            for(let val of allOptions) {
                optionsHtml += '<option value="' + escHtml(val) + '" class="match-valid" ' + (curKV===val?'selected':'') + '>' + escHtml(val) + '</option>';
            }
            // 渲染与主卡片完全一致的结构（qty 放入 card-header 内）
            let mainHtml = '<div class="card-header"><span class="card-header__title">' + escHtml(cat) + '</span>'
                + '<input type="number" class="qty-box" value="' + cardData.qty + '" min="1" max="999" onchange="updateFreeCard(' + cardData.id + ', \'qty\', this.value)">'
                + '</div>'
                + (mMemo?'<span class="memo-top memo-top--tight">' + escHtml(t.memo_prefix) + escHtml(mMemo) + '</span>':'')
                + '<select class="free-primary" onchange="updateFreeCard(' + cardData.id + ', \'primary\', this.value)"><option value="">' + escHtml(t.optAcc) + '</option>' + optionsHtml + '</select>'
                + '<div class="version-select-wrapper">' + (showVer?'<select class="free-ver" onchange="updateFreeCard(' + cardData.id + ', \'version\', this.value)">' + vOpts + '</select>':'') + '</div>';
            cardDiv.innerHTML = filterHtml + mainHtml;
        }

        function drawBOM() {
            const body = document.getElementById('bomBody'), t = i18n[currLang], layout = document.getElementById('bomLayout');
            body.innerHTML = '';
            if(!sel.m.value || !sel.v.value) { layout.classList.add('hidden'); return; }
            const cam = camDB.find(c=>c[COL.MODEL]===sel.m.value && c[COL.VERSION]===sel.v.value);
            if(!cam) { layout.classList.add('hidden'); return; }                layout.classList.remove('hidden');
                addBOMRow(body, t.tag_cam, cam[COL.MATERIAL_CODE], cam[COL.MODEL], cam[COL.DESC], cam[COL.VERSION], camQty, cam[COL.URL],
                    function(nq) { camQty = nq; updateHierarchy(false); }
                );
                // 收集所有主配件和自由配件，按型号+版本合并
                var allAccItems = [];
                Object.keys(Store.getMemo()).sort().forEach(function(k) {
                    var s = Store.getMemo(k);
                    if (s && s.item && s.item[COL.SCENE] !== "1") {
                        allAccItems.push({
                            category: k,
                            source: s,
                            item: s.item,
                            qty: s.qty || 1
                        });
                    }
                });
                Store.getFree().forEach(function(card) {
                    if (card.item && card.item[COL.SCENE] !== "1") {
                        allAccItems.push({
                            category: card.category,
                            source: card,
                            item: card.item,
                            qty: card.qty
                        });
                    }
                });
                var mergedRows = {};
                allAccItems.forEach(function(entry) {
                    var key = entry.item[COL.MATERIAL_CODE] + '||' + (entry.item[COL.VERSION] || '');
                    if (mergedRows[key]) {
                        mergedRows[key].qty += entry.qty;
                        mergedRows[key].sources.push(entry.source);
                    } else {
                        mergedRows[key] = {
                            category: entry.category,
                            materialCode: entry.item[COL.MATERIAL_CODE],
                            model: entry.item[COL.MODEL],
                            desc: entry.item[COL.DESC],
                            version: entry.item[COL.VERSION],
                            qty: entry.qty,
                            url: entry.item[COL.URL],
                            sources: [entry.source]
                        };
                    }
                });
                Object.keys(mergedRows).sort().forEach(function(key) {
                    var r = mergedRows[key];
                    addBOMRow(body, r.category, r.materialCode, r.model, r.desc, r.version, r.qty, r.url,
                        function(nq) {
                            if (r.sources.length > 1) {
                                // 按比例分配，先算再赋值
                                var oldTotal = r.qty;
                                var newQtys = [];
                                var sumPrev = 0;
                                for (var si = 0; si < r.sources.length; si++) {
                                    var proportion = r.sources[si].qty / oldTotal;
                                    var newQ = Math.max(1, Math.round(proportion * nq));
                                    if (si === r.sources.length - 1) {
                                        newQ = Math.max(1, nq - sumPrev);
                                    }
                                    newQtys.push(newQ);
                                    sumPrev += newQ;
                                }
                                for (var si = 0; si < r.sources.length; si++) {
                                    r.sources[si].qty = newQtys[si];
                                    r.sources[si].manualQty = true;
                                }
                            } else {
                                r.sources[0].qty = nq;
                                r.sources[0].manualQty = true;
                            }
                            updateHierarchy(false);
                        }
                    );
                });
        }
        function addBOMRow(b, c, co, m, d, v, q, url, onQtyChange) {
            const tr = b.insertRow();
            const data = [c, co, m, d, v, String(q)];
            data.forEach((val, i) => {
                const td = tr.insertCell();
                if (i === 1) td.className = 'code-font';
                if (i === 5) {
                    td.classList.add('cell--numeric');
                    if (typeof onQtyChange === 'function') {
                        const inp = document.createElement('input');
                        inp.type = 'number';
                        inp.value = val;
                        inp.min = 1; inp.max = 999;
                        inp.className = 'bom-qty-input';
                        inp.onchange = function() {
                            onQtyChange(clampQty(parseInt(this.value) || 1));
                        };
                        td.appendChild(inp);
                    } else {
                        td.textContent = val;
                    }
                } else {
                    td.textContent = val;
                }
            });
        }

        function resetAccessories() {
            for(let cat in Store.getMemo()) {
                const entry = Store.getMemo(cat);
                if(entry && entry.item && entry.item[COL.SCENE] !== "1") {
                    Store.deleteMemo(cat);
                }
            }
            Store.resetFree();
            
            updateHierarchy(false);
        }

        function resetInternal() { Store.clearMemos(); Store.resetFree();  camQty=1; document.getElementById('camMemoTop').innerHTML=''; document.getElementById('activeUI').classList.add('hidden'); document.getElementById('bomLayout').classList.add('hidden'); document.getElementById('mainAccGrid').innerHTML=''; document.getElementById('scenarioGrid').innerHTML=''; document.getElementById('emptyTip').classList.remove('hidden'); }
        function softReset() { resetInternal(); const s=document.getElementById('camSearch'); if(s){ s.value=""; filterSel('camModel',''); } sel.t.value=""; sel.m.value=""; sel.v.value=""; sel.m.disabled=true; sel.v.disabled=true; if(selG && selG.value){ selG.value=""; const cats=camCategoriesForGroup(''); sel.t.innerHTML='<option value="">-- ' + escHtml(i18n[currLang].series) + ' --</option>'; cats.forEach(x=>sel.t.add(new Option(x,x))); } }
        function filterSel(id,v){ const el=document.getElementById(id); Array.from(el.options).forEach(o=>{ if(o.value) o.classList.toggle('option--hidden', v && !o.text.toLowerCase().includes(v.toLowerCase())); }); }

        
                
        function updateStrings() {
            const t=i18n[currLang], d=document;
            // Global elements
            // Home page
            const homeTitle = d.querySelector('#view-home h1');
            if(homeTitle) homeTitle.innerText = t.homeTitle;
            const homeSub = d.querySelector('#view-home .subtitle');
            if(homeSub) homeSub.innerText = t.homeSubtitle;
            if(typeof window.renderHomeMeta === 'function') window.renderHomeMeta();
            var cards = d.querySelectorAll('.tool-card h2');
            if(cards.length>=3) { cards[0].innerText=t.camCardTitle; cards[1].innerText=t.lensCardTitle; cards[2].innerText=t.irCardTitle; }
            var descs = d.querySelectorAll('.tool-card p');
            if(descs.length>=3) { descs[0].innerText=t.camCardDesc; descs[1].innerText=t.lensCardDesc; descs[2].innerText=t.irCardDesc; }
            var tags = d.querySelectorAll('.tool-tag.ready');
            if(tags.length>0) { for(var ti=0;ti<tags.length;ti++) tags[ti].innerText=t.tagReady; }
            // Camera tool
            const logo = d.getElementById('logo');
            if(logo) {
                const span = logo.querySelector('span:first-child');
                if(span) span.innerText = t.branding;
            }
            d.getElementById('btn_export').innerText=t.export;
            d.getElementById('btn_refresh').innerText=t.refresh;
            d.getElementById('h2_config').innerText=t.config;
            const lblGroup = d.getElementById('lbl_camGroup');
            if(lblGroup) lblGroup.innerText = t.camGroup;
            d.getElementById('lbl_series').innerText=t.series;
            d.getElementById('lbl_model').innerText=t.model;
            d.getElementById('camSearch').placeholder=t.search;
            d.getElementById('lbl_ver').innerText=t.ver;
            d.getElementById('h2_param').innerText=t.param;
            d.getElementById('h2_acc').innerText=t.acc;
            d.getElementById('emptyTip').innerText=t.empty;
            d.getElementById('h2_bom').innerText=t.bom;
            d.getElementById('footerText').innerText=t.footer;
            d.getElementById('bomHeader').innerHTML = '<tr>' + t.ths.map((h,i) => '<th' + (i===5?' class="cell--numeric"':'') + '>' + escHtml(h) + '</th>').join('') + '</tr>';
            const resetBtn = d.getElementById('resetAccessoriesBtn');
            if(resetBtn) resetBtn.innerText = t.resetAccessories;
            const globalBtn = d.getElementById('globalAddFreeBtn');
            if(globalBtn && t.addFreePlus) globalBtn.innerText = t.addFreePlus;
            // Lens subnav
            const subnavTitle = d.querySelector('.lens-subnav-title');
            if(subnavTitle) subnavTitle.innerText = t.lensSubnavTitle;
            var lensTabs = d.querySelectorAll('.lens-tools-tab');
            if(lensTabs.length>=3) { lensTabs[0].innerText=t.faTab; lensTabs[1].innerText=t.lensTab; lensTabs[2].innerText=t.lpcTab; }
            // Telecentric lens - mode tabs
            var lensModeTabs = d.querySelectorAll('.lens-tab:not(.lens-tools-tab)');
            if(lensModeTabs.length>=2) { lensModeTabs[0].innerText=t.lensModeModel; lensModeTabs[1].innerText=t.lensModeParam; }
            // IR tool
            const irTitle = d.querySelector('#view-ireval .section-title--gradient');
            if(irTitle) irTitle.innerText = t.irTitle;
            const irDesc = d.querySelector('#view-ireval .card:first-child .hint-text');
            if(irDesc) irDesc.innerText = t.irDesc;
            // Data preview
            const previewSearchInput = d.getElementById('previewSearchInput');
            if(previewSearchInput) previewSearchInput.placeholder = t.previewSearchPlaceholder;
            const previewTitleSpan = d.getElementById('previewTitle');
            if(previewTitleSpan) previewTitleSpan.innerText=t.previewTitle;
            const previewBtn = d.getElementById('btn_preview');
            if(previewBtn) previewBtn.innerText = (currLang==='cn'?'数据预览':'Data Preview');
            // data-i18n takes precedence if set on the element
            if(previewBtn && previewBtn.getAttribute('data-i18n')) {
                var pk = previewBtn.getAttribute('data-i18n');
                if(t[pk] !== undefined) previewBtn.innerText = t[pk];
            }
            // Clear FA sensor status so it regenerates in new language
            var faStatus = d.getElementById('fa-sensor-status');
            if(faStatus) faStatus.textContent = '';
            updateVersionDisplay();
            // Generic data-i18n handler
            d.querySelectorAll("[data-i18n]").forEach(function(el) {
                var key = el.getAttribute("data-i18n");
                if(t[key] !== undefined) el.innerText = t[key];
            });
            d.querySelectorAll("[data-i18n-placeholder]").forEach(function(el) {
                var key = el.getAttribute("data-i18n-placeholder");
                if(t[key] !== undefined) el.placeholder = t[key];
            });
            d.querySelectorAll("[data-i18n-option]").forEach(function(el) {
                var key = el.getAttribute("data-i18n-option");
                if(t[key] !== undefined) el.textContent = t[key];
            });
        }

        function renderPreview(preserve) {
            const tabsBox = document.getElementById('preview-tabs'), contentBox = document.getElementById('preview-content');
            if(!allData.length){ contentBox.innerHTML='<div>' + escHtml(i18n[currLang].noData) + '</div>'; return; }
            const t = i18n[currLang];
            // 按数据类型分类构建 type→category→items 映射
            const typeCatMap = {};
            allData.forEach(d => {
                const typ = d[COL.DATA_TYPE], cat = d[COL.CATEGORY];
                if(!typ || !cat) return;
                const code = getField(d, ["物料编码", "物料代码"]);
                if(!code || code === '0') return;
                if(!typeCatMap[typ]) typeCatMap[typ] = {};
                if(!typeCatMap[typ][cat]) typeCatMap[typ][cat] = [];
                typeCatMap[typ][cat].push(d);
            });
            // 按固定顺序取有数据的数据类型
            const typeOrder = ['相机','配件','2.5D套包'];
            const types = typeOrder.filter(typ => typeCatMap[typ]);
            if(!types.length){ contentBox.innerHTML='<div>' + escHtml(i18n[currLang].noData) + '</div>'; return; }
            const priorType = preserve && tabsBox.querySelector('.p-tab.active')?.dataset.rawtype;
            let activeType = types.includes(priorType) ? priorType : types[0];
            let activeCat = preserve && document.getElementById('preview-cat-select')?.value;
            const query = preserve && document.getElementById('previewSearchInput').value;
            const draw = (curType) => {
                // 数据类型 tab
                tabsBox.innerHTML = types.map(typ =>
                    '<div class="p-tab' + (typ===curType?' active':'') + '" data-rawtype="' + escHtml(typ) + '">' + escHtml(t.typeMap[typ]||typ) + '</div>'
                ).join('');
                // 当前数据类型下的分类列表
                const cats = Object.keys(typeCatMap[curType]).sort((a,b) => a.localeCompare(b,'zh-CN'));
                if(!cats.length){ contentBox.innerHTML='<div>' + escHtml(i18n[currLang].noData) + '</div>'; return; }
                if(!cats.includes(activeCat)) activeCat = cats[0];
                // 分类下拉 + 表格
                let html = '<div style="margin-bottom:12px"><select id="preview-cat-select" class="preview-cat-select">';
                html += cats.map(cat =>
                    '<option value="' + escHtml(cat) + '"' + (cat===activeCat?' selected':'') + '>' + escHtml(cat) + ' (' + typeCatMap[curType][cat].length + ')</option>'
                ).join('');
                html += '</select></div>';
                html += '<div class="table-wrapper"><table><thead><tr><th>' + escHtml(t.previewCols.code) + '</th><th>' + escHtml(t.previewCols.model) + '</th><th>' + escHtml(t.previewCols.desc) + '</th><th>' + escHtml(t.previewCols.ver) + '</th></tr></thead><tbody>';
                const items = typeCatMap[curType][activeCat];
                html += items.map(i => {
                    const code = escHtml(getField(i, ["物料编码", "物料代码"]));
                    const model = escHtml(getField(i, [COL.MODEL]));
                    const desc = escHtml(getField(i, [COL.DESC]));
                    const ver = escHtml(getField(i, [COL.VERSION]));
                                        return '<tr><td class="code-font">' + code + '</td><td>' + model + '</td><td>' + desc + '</td><td>' + ver + '</td></tr>';
                }).join('');
                html += '</tbody></table></div>';
                contentBox.innerHTML = html;
                // 分类下拉切换
                const catSel = document.getElementById('preview-cat-select');
                if(catSel) catSel.onchange = function(){ activeCat = this.value; draw(curType); };
                resetPreviewSearch();
            };
            tabsBox.onclick = (e) => { const tab = e.target.closest('.p-tab'); if(tab){ const raw = tab.getAttribute('data-rawtype'); if(raw){ activeType=raw; draw(raw); } } };
            draw(activeType);
            if (query) {
                document.getElementById('previewSearchInput').value = query;
                performPreviewSearch();
            }
        }

        function initSels() {
            const t=i18n[currLang];
            // 大类下拉初始化
            if (selG) {
                selG.innerHTML = '<option value="">' + escHtml(t.camGroupAll) + '</option>'
                    + '<option value="area">' + escHtml(t.camGroupArea) + '</option>'
                    + '<option value="line">' + escHtml(t.camGroupLine) + '</option>'
                    + '<option value="board">' + escHtml(t.camGroupBoard) + '</option>'
                    + '<option value="ir">' + escHtml(t.camGroupIR) + '</option>'
                    + '<option value="micro">' + escHtml(t.camGroupMicro) + '</option>'
                    + '<option value="25d">' + escHtml(t.camGroup25D) + '</option>';
                selG.onchange = function() {
                    const g = selG.value;
                    // 2.5D 大类 → 跳转到 2.5D 工具
                    if (g === '25d') {
                        if (typeof switchView === 'function') switchView('bundle');
                        resetInternal();
                        sel.t.value = ''; sel.m.innerHTML='<option value="">' + escHtml(t.optModel) + '</option>'; sel.m.disabled=true; sel.v.disabled=true;
                        return;
                    }
                    resetInternal();
                    // 重建产品系列下拉
                    const cats = camCategoriesForGroup(g);
                    sel.t.innerHTML='<option value="">-- ' + escHtml(t.series) + ' --</option>';
                    cats.forEach(x=>sel.t.add(new Option(x,x)));
                    sel.t.value = '';
                    sel.m.innerHTML='<option value="">' + escHtml(t.optModel) + '</option>'; sel.m.disabled=true; sel.v.disabled=true;
                    sel.m.value=''; sel.v.value='';
                    updateVersionDisplay();
                };
            }
            sel.t.innerHTML='<option value="">-- ' + escHtml(t.series) + ' --</option>';
            // 默认(全部): 排除 2.5D套包 分类（与旧行为一致）
            camCategoriesForGroup('').forEach(x=>sel.t.add(new Option(x,x)));
            sel.t.onchange=()=>{ resetInternal(); sel.m.innerHTML='<option value="">' + escHtml(t.optModel) + '</option>'; [...new Set(camDB.filter(c=>c[COL.CATEGORY]===sel.t.value).map(m=>m[COL.MODEL]))].forEach(m=>sel.m.add(new Option(m,m))); sel.m.disabled=false; sel.v.disabled=true; };
            sel.m.onchange=()=>{ resetInternal(); sel.v.innerHTML='<option value="">' + escHtml(t.optVer) + '</option>'; [...new Set(camDB.filter(c=>c[COL.MODEL]===sel.m.value).map(v=>v[COL.VERSION]))].forEach(v=>sel.v.add(new Option(v,v))); sel.v.disabled=false; };
            sel.v.onchange=()=>{ resetInternal(); updateHierarchy(true); };
        }

        // 只保存用户的选择。更新后要从新配单取回物料、标签和默认用量。
        function captureSelection() {
            return {
                group: selG.value, type: sel.t.value, model: sel.m.value, version: sel.v.value,
                search: document.getElementById('camSearch').value, camQty,
                memo: Store.getMemo(), free: Store.getFree(),
                filters: new Map(Array.from(document.querySelectorAll('.acc-dom'), card =>
                    [card.dataset.cat, card.querySelector('.filter-input')?.value]))
            };
        }

        function restoreSelection(saved) {
            const choose = (select, value) => {
                if (!value || !Array.from(select.options).some(o => o.value === value)) return false;
                select.value = value;
                return true;
            };
            sel.m.replaceChildren(new Option(i18n[currLang].optModel, ''));
            sel.v.replaceChildren(new Option(i18n[currLang].optVer, ''));
            document.getElementById('bomBody').replaceChildren();
            document.getElementById('camSearch').value = saved.search;
            if (saved.group !== '25d' && choose(selG, saved.group)) selG.onchange();
            if (choose(sel.t, saved.type)) sel.t.onchange();
            populateParamFilterOptions();
            if (!sel.t.value) return;
            applyParamFilters();
            filterSel('camModel', saved.search);
            if (!choose(sel.m, saved.model)) return;
            sel.m.onchange();
            if (!choose(sel.v, saved.version)) return;
            const camera = selectedCamera();
            if (!camera) return;
            camQty = saved.camQty;

            function matchItem(items, old) {
                if (!old) return null;
                return items.find(row => row[COL.MODEL] === old[COL.MODEL] &&
                    row[COL.VERSION] === old[COL.VERSION] &&
                    row[COL.MATERIAL_CODE] === old[COL.MATERIAL_CODE] &&
                    (row[COL.MATERIAL_CODE] || row[COL.DESC] === old[COL.DESC]));
            }
            for (const card of saved.free) {
                const items = getAllItemsForCategory(card.category);
                const item = matchItem(items, card.item);
                if (items.length && (!card.item || item)) {
                    Store.addFree({ ...card, id: Store.nextId(), item });
                }
            }

            // 从相机和自由配件开始，按新标签逐层恢复可达的主配件。
            let pending = Object.entries(saved.memo).map(([cat, entry]) => ({
                cat, entry, item: matchItem(getAllItemsForCategory(cat), entry.item)
            })).filter(({ item }) => item && item[COL.FREE_ACC] !== '1');
            while (pending.length) {
                const tags = getActiveTags();
                const remaining = pending.filter(({ cat, entry, item }) => {
                    if (!matchAccessoryTags(item, tags, COL, camera).visible) return true;
                    Store.setMemo(cat, { ...entry, item, qty: computeDefaultQuantity(cat) });
                    return false;
                });
                if (remaining.length === pending.length) break;
                pending = remaining;
            }
            for (const { item } of Object.values(Store.getMemo())) {
                if (item?.[COL.SCENE] === '1') rebuildDependentAccessoriesFromCSVColumns(item);
            }
            for (const [cat, entry] of Object.entries(saved.memo)) {
                if (!entry.manualQty) continue;
                const restored = Store.getMemo(cat);
                if (entry.item && !restored?.item) continue;
                Store.setMemo(cat, { ...restored, qty: entry.qty, manualQty: true });
            }
            updateHierarchy(true);
            for (const card of document.querySelectorAll('.acc-dom')) {
                const input = card.querySelector('.filter-input');
                if (input) input.value = saved.filters.get(card.dataset.cat) || '';
            }
        }

        function rebuildDBs(release = null, selection = null) {
            if (_dataReady) softReset();
            camDB = []; accDB = []; bundleDB = [];
            for (var _i = 0; _i < allData.length; _i++) {
                var _r = allData[_i]; var _t = _r[COL.DATA_TYPE];
                if (_t === "相机") camDB.push(_r);
                else if (_t === "配件") accDB.push(_r);
                else if (_t === "2.5D套包") bundleDB.push(_r);
            }
            // 暴露 camDB 供 FA 工具等外部模块使用
            window.camDB = camDB;
            window.accDB = accDB;
            window.bundleDB = bundleDB;
            // 从 camDB 动态重建 FA 镜头工具的相机数据（覆盖静态 fa-camera-data.js）
            if (typeof faBuildCameraDataFromDB === 'function') {
                faBuildCameraDataFromDB(camDB);
            }
            if (typeof faForceRefresh === 'function') {
                faForceRefresh(Boolean(selection));
            }
            _dataReady = true;
            if(camDB.length>0) initSels();
            else softReset();
            if (selection) restoreSelection(selection);
            if (document.querySelector('#view-datapreview.active')) renderPreview(true);
            window.dispatchEvent(new CustomEvent('hik-camdb-ready', {
                detail: { version: currentDataVersion, release }
            }));
        }

        // 同步替换两块数据后再刷新选型、镜头、套包与装配参考。
        window.hkApplyRemoteSelectorData = function({ rows, cam, release }) {
            const next = rowsToObjects(rows);
            const csvBlock = document.getElementById('csv-json-data');
            const camBlock = document.getElementById('cam-data-raw');
            if (!csvBlock || !camBlock) throw Error('缺少内置数据块');
            const encode = value => JSON.stringify(value).replace(/</g, '\\u003c');
            const selection = captureSelection();
            const prior = {
                csv: csvBlock.textContent, cam: camBlock.textContent, fa: window.FA_CAMERA_DATA,
                data: allData, version: currentDataVersion, injected: window.__INJECTED_VERSION__
            };
            try {
                csvBlock.textContent = encode(rows);
                camBlock.textContent = encode(cam);
                window.FA_CAMERA_DATA = cam;
                window.__hkCamDataCache = null;
                allData = next;
                currentDataVersion = window.__INJECTED_VERSION__ = 'R' + release;
                updateVersionDisplay();
                rebuildDBs(release, selection);
            } catch (error) {
                csvBlock.textContent = prior.csv;
                camBlock.textContent = prior.cam;
                window.FA_CAMERA_DATA = prior.fa;
                window.__hkCamDataCache = null;
                allData = prior.data;
                currentDataVersion = prior.version;
                window.__INJECTED_VERSION__ = prior.injected;
                updateVersionDisplay();
                rebuildDBs(/^R\d+$/.test(prior.version) ? Number(prior.version.slice(1)) : null, selection);
                throw error;
            }
        };

        function processCSV(txt, fileName) {
            if(!txt) return;
            const newData = robustParser(txt);
            // 修复：加载新 CSV 时完整替换所有数据，避免多次加载时配件数据重复叠加
            allData = newData;
            if(fileName) {
                currentDataVersion = extractVersionFromFileName(fileName);
                updateVersionDisplay();
            }
            rebuildDBs();
        }

        function autoLoad(f) {
            fetch(f).then(r=>r.ok?r.text():null).then(txt=>{
                if(txt) {
                    currentDataVersion = "";
                    updateVersionDisplay();
                    processCSV(txt, null);
                } else {
                    hideLoading();
                }
            }).catch(function(){ hideLoading(); });
        }

        function exportSelf() {
            if(allData.length===0){ showToast(i18n[currLang].noDataExport || "没有数据可导出", 'warning'); return; }
            const rows = [Object.keys(allData[0])].concat(allData.map(function(obj) {
                return Object.keys(allData[0]).map(function(k) { return (obj[k] || '').toString(); });
            }));
            const jsonStr = JSON.stringify(rows);
            const snapshot = document.documentElement.cloneNode(true);
            snapshot.querySelectorAll('[data-hk-runtime-injected]').forEach(node => node.remove());
            snapshot.querySelector('#hk-remote-dlg')?.removeAttribute('open');
            snapshot.querySelectorAll('#material-entry, #material-panel').forEach(node => node.remove());
            snapshot.querySelector('#toastContainer')?.replaceChildren();
            snapshot.querySelector('#p3dCardsGrid')?.replaceChildren();
            snapshot.querySelector('#devPanel')?.classList.add('hidden');
            let html = snapshot.outerHTML;
            // 替换 #csv-json-data 内容
            var escaped = jsonStr.replace(/<\/(?=script)/gi, '<\\/');
            var newBlock = '<script type="text/plain" id="csv-json-data">\n' + escaped + '\n<\/script>';
            html = html.replace(/<script type="text\/plain" id="csv-json-data">[\s\S]*?<\/script>/, () => newBlock);
            // 替换 #fa-lens-data-raw 内容
            var faEl = document.getElementById('fa-lens-data-raw');
            if (faEl && faEl.textContent) {
                var faEscaped = faEl.textContent.replace(/<\/(?=script)/gi, '<\\/');
                var faBlock = '<script type="text/plain" id="fa-lens-data-raw">\n' + faEscaped + '\n<\/script>';
                html = html.replace(/<script type="text\/plain" id="fa-lens-data-raw">[\s\S]*?<\/script>/, () => faBlock);
            }
            // 更新离线模式和版本标记
            let out = html
                .replace('var isOfflineMode = false;', 'var isOfflineMode = true;')
                .replace(/currLang\s*=\s*['"]cn['"]/, 'currLang = \'' + currLang + '\'')
                .replace(/var __INJECTED_VERSION__ = "[^"]*";/, () =>
                    'var __INJECTED_VERSION__ = ' + JSON.stringify(currentDataVersion).replace(/</g, '\\u003c') + ';');
            out = out.replace(/if\(isOfflineMode\)[\s\S]*?document\.getElementById\('langBtn'\)\.classList\.add\('hidden'\);/g, '');
            const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([out],{type:'text/html'})); a.download='Selection_' + currLang.toUpperCase() + '.html'; a.click();
        }

                                function exportBOM() {
            const t=i18n[currLang]; const rows=Array.from(document.getElementById('bomBody').rows);
            // 提取数据，清理换行符和多余空格
            var data = [t.ths.slice()];
            rows.forEach(function(r) {
                var cells = Array.from(r.cells);
                var row = [];
                cells.forEach(function(c) {
                    var inp = c.querySelector('input');
                    var val = (inp ? inp.value : c.innerText).replace(/\u{1F517}/gu,'').trim();
                    // 去掉换行和制表符，防止 Excel 解析错位
                    val = val.replace(/\s+/g, ' ');
                    row.push(val);
                });
                data.push(row);
            });
            // 尝试用 SheetJS (CDN 异步加载)，不可用时回退 CSV
            if (typeof XLSX !== 'undefined' && XLSX.utils) {
                var wb = XLSX.utils.book_new();
                var ws = XLSX.utils.aoa_to_sheet(data);
                ws['!cols'] = data[0].map(function(h, i) {
                    var maxLen = 8;
                    data.forEach(function(r) { if (r[i]) maxLen = Math.max(maxLen, r[i].length); });
                    return { wch: Math.min(maxLen + 3, 40) };
                });
                XLSX.utils.book_append_sheet(wb, ws, 'BOM');
                XLSX.writeFile(wb, 'BOM.xlsx');
            } else {
                // CSV 回退：UTF-8 BOM，清理过的数据，逗号分隔
                var csv = '\ufeff' + data.map(function(r) {
                    return r.map(function(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',');
                }).join('\n');
                var a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
                a.download = 'BOM.csv';
                a.click();
            }
        }

        function hasSecondaryAccessories(item) {
            const linkTags = [...parseTags(item[COL.LINK_TAG]), ...parseTags(item[COL.LINK_TAG2])];
            if(linkTags.length === 0) return false;
            return accDB.some(acc => {
                if(acc[COL.MATERIAL_CODE] === item[COL.MATERIAL_CODE]) return false;
                const depTags = parseTags(acc[COL.DEP_TAG]);
                return depTags.some(dt => linkTags.includes(dt));
            });
        }

        function getSecondaryCategoriesForItem(item) {
            const linkTags = [...parseTags(item[COL.LINK_TAG]), ...parseTags(item[COL.LINK_TAG2])];
            if(linkTags.length === 0) return [];
            const categories = new Set();
            const camera = selectedCamera();
            accDB.forEach(acc => {
                if (tagMatcher.isCameraExcluded(acc, camera)) return;
                if(acc[COL.MATERIAL_CODE] === item[COL.MATERIAL_CODE]) return;
                const depTags = parseTags(acc[COL.DEP_TAG]);
                if(depTags.some(dt => linkTags.includes(dt))) {
                    categories.add(acc[COL.CATEGORY]);
                }
            });
            if (categories.size === 0) {
                let scenarioItem = null;
                for(let sCat in Store.getMemo()) {
                    const entry = Store.getMemo(sCat);
                    if(entry && entry.item && entry.item[COL.SCENE]==="1") {
                        scenarioItem = entry.item;
                        break;
                    }
                }
                if (scenarioItem) {
                    for (let key in scenarioItem) {
                        if (key === item[COL.CATEGORY]) continue;
                        let qty = parseFloat(scenarioItem[key]);
                        if (!isNaN(qty) && qty > 0) {
                            categories.add(key);
                        }
                    }
                }
            }
            return Array.from(categories);
        }

        const freeDialogState = { categories: [], category: '', options: [], selectedIndex: -1, query: '', focusReturn: null };

        function renderFreeDialogOptions() {
            const t = i18n[currLang];
            const list = document.getElementById('freeOptionList');
            const scrollTop = list.scrollTop;
            const query = freeDialogState.query.trim().toLowerCase();
            const visible = freeDialogState.options.map((item, index) => ({ item, index }))
                .filter(({ item }) => item.label.toLowerCase().includes(query));
            if (freeDialogState.selectedIndex >= 0 && !visible.some(x => x.index === freeDialogState.selectedIndex)) {
                freeDialogState.selectedIndex = -1;
            }
            list.innerHTML = visible.length
                ? visible.map(({ item }) => hk.button({ text: item.label, type: 'default', size: 'medium', cls: 'free-dialog__option' })).join('')
                : '<p class="free-dialog__empty">' + escHtml(t.freeNoMatch) + '</p>';
            list.scrollTop = scrollTop;
            list.querySelectorAll('.free-dialog__option').forEach((button, position) => {
                const index = visible[position].index;
                const selected = index === freeDialogState.selectedIndex;
                button.dataset.optionIndex = String(index);
                button.classList.toggle('is-selected', selected);
                button.setAttribute('aria-pressed', String(selected));
                button.title = visible[position].item.label;
            });
            document.getElementById('freeOptionCount').textContent = (query ? visible.length + ' / ' : '') + freeDialogState.options.length + ' ' + t.freeOptionCount;
            document.getElementById('freeAddBtn').disabled = freeDialogState.selectedIndex < 0;
        }

        function selectFreeDialogCategory(index) {
            const category = freeDialogState.categories[index];
            if (!category) return;
            freeDialogState.category = category;
            freeDialogState.selectedIndex = -1;
            freeDialogState.query = '';
            const items = getAllItemsForCategory(category).filter(item => item[COL.FREE_ACC] === '1');
            const field = items[0]?.[COL.SELECT_DESC] === '1' ? COL.MODEL : COL.DESC;
            const seen = new Set();
            freeDialogState.options = items.filter(item => {
                const label = item[field] || item[COL.MODEL];
                if (!label || seen.has(label)) return false;
                seen.add(label);
                return true;
            }).map(item => ({ item, label: item[field] || item[COL.MODEL] }));
            document.querySelectorAll('#freeCategoryList .free-dialog__category').forEach((button, position) => {
                const selected = position === index;
                button.classList.toggle('is-active', selected);
                button.setAttribute('aria-pressed', String(selected));
            });
            document.getElementById('freeSearchInput').value = '';
            document.getElementById('freeQtyInput').value = '1';
            document.getElementById('freeOptionList').scrollTop = 0;
            renderFreeDialogOptions();
        }

        function openFreeDialog() {
            const t = i18n[currLang];
            if (!camDB.some(cam => cam[COL.MODEL] === sel.m.value && cam[COL.VERSION] === sel.v.value)) {
                showToast(t.empty, 'info');
                return;
            }
            const freeCategories = [...new Set(accDB.filter(a => a[COL.FREE_ACC] === '1').map(a => a[COL.CATEGORY]))]
                .filter(cat => getAllItemsForCategory(cat).some(item => item[COL.FREE_ACC] === '1'));
            if (!freeCategories.length) {
                showToast(t.noFreeAcc, 'info');
                return;
            }
            freeDialogState.categories = freeCategories;
            freeDialogState.focusReturn = document.activeElement;
            document.getElementById('dialogTitle').textContent = t.addFreeTitle;
            document.getElementById('freeDialogIntro').textContent = t.freeIntro;
            document.getElementById('freeCategoryLabel').textContent = t.freeCategory;
            document.getElementById('freeOptionLabel').textContent = t.freeOption;
            document.getElementById('freeQtyLabel').textContent = t.freeQty;
            const closeHost = document.getElementById('freeDialogClose');
            closeHost.innerHTML = hk.button({ text: t.closeBtn, type: 'default', size: 'small', cls: 'free-dialog__close' });
            closeHost.querySelector('button').onclick = closeFreeDialog;
            const categoryList = document.getElementById('freeCategoryList');
            categoryList.innerHTML = freeCategories.map(cat => hk.button({ text: cat, type: 'default', size: 'small', cls: 'free-dialog__category' })).join('');
            categoryList.querySelectorAll('button').forEach((button, index) => {
                button.dataset.categoryIndex = String(index);
                button.onclick = () => selectFreeDialogCategory(index);
            });
            document.getElementById('freeSearchBox').innerHTML = hk.input({ placeholder: t.freeSearch, cls: 'free-dialog__search-input' });
            const searchInput = document.querySelector('#freeSearchBox .hk-input__inner');
            searchInput.id = 'freeSearchInput';
            searchInput.setAttribute('aria-label', t.freeSearch);
            searchInput.oninput = () => {
                freeDialogState.query = searchInput.value;
                document.getElementById('freeOptionList').scrollTop = 0;
                renderFreeDialogOptions();
            };
            document.getElementById('freeQtyBox').innerHTML = hk.input({ type: 'number', value: '1', cls: 'free-dialog__qty-input' });
            const qtyInput = document.querySelector('#freeQtyBox .hk-input__inner');
            qtyInput.id = 'freeQtyInput';
            qtyInput.min = '1';
            qtyInput.max = '999';
            qtyInput.step = '1';
            document.getElementById('freeAddAction').innerHTML = hk.button({ text: t.freeAddOne, type: 'primary', size: 'medium', cls: 'free-dialog__add' });
            const addButton = document.querySelector('#freeAddAction button');
            addButton.id = 'freeAddBtn';
            addButton.onclick = window.addSelectedFreeItem;
            document.getElementById('freeOptionList').onclick = event => {
                const button = event.target.closest('.free-dialog__option');
                if (!button) return;
                freeDialogState.selectedIndex = Number(button.dataset.optionIndex);
                renderFreeDialogOptions();
            };
            selectFreeDialogCategory(0);
            const dialog = document.getElementById('free-item-dialog');
            dialog.onkeydown = event => {
                if (event.key === 'Escape') closeFreeDialog();
            };
            dialog.onclick = event => {
                if (event.target === dialog) closeFreeDialog();
            };
            dialog.classList.add('modal-overlay--open');
            dialog.setAttribute('aria-hidden', 'false');
            document.documentElement.classList.add('free-dialog-open');
            searchInput.focus();
        }

        window.addSelectedFreeItem = function() {
            try {
                const t = i18n[currLang];
                const selected = freeDialogState.options[freeDialogState.selectedIndex];
                if (!selected) {
                    showToast(t.noSelection, 'warning');
                    return;
                }
                const qtyInput = document.getElementById('freeQtyInput');
                const enteredQty = Number(qtyInput.value);
                if (!Number.isInteger(enteredQty) || enteredQty < 1 || enteredQty > 999) {
                    showToast(currLang === 'cn' ? '数量请输入 1 至 999 的整数' : 'Enter a whole number from 1 to 999', 'warning');
                    qtyInput.focus();
                    return;
                }
                const qty = clampQty(enteredQty);
                const selectedItem = selected.item;
                if (hasSecondaryAccessories(selectedItem)) {
                    const secondaryCats = getSecondaryCategoriesForItem(selectedItem);
                    if (!secondaryCats.length) {
                        showToast(t.noSecondary, 'warning');
                        return;
                    }
                    addFreeCardsForSecondaryCategories(secondaryCats, qty);
                } else {
                    const targetCat = findTargetCategoryForFreeItem(selectedItem, freeDialogState.category);
                    const targetItems = targetCat ? getAllItemsForCategory(targetCat).filter(item => item[COL.MATERIAL_CODE]) : [];
                    if (!targetItems.length && !selectedItem[COL.MATERIAL_CODE]) {
                        showToast(t.noItem, 'warning');
                        return;
                    }
                    for (let index = 0; index < qty; index++) {
                        Store.addFree({
                            id: Store.nextId(),
                            category: targetItems.length ? targetCat : freeDialogState.category,
                            item: targetItems.length ? null : { ...selectedItem },
                            qty: 1,
                            filterKeyword: '',
                            userSet: true
                        });
                    }
                }
                updateHierarchy(false);
                freeDialogState.selectedIndex = -1;
                qtyInput.value = '1';
                renderFreeDialogOptions();
                showToast(t.freeAdded + '「' + selected.label + '」× ' + qty, 'success');
            } catch(e) {
                console.error('[free] Error in addSelectedFreeItem:', e, e.stack);
                showToast('添加失败: ' + e.message, 'error');
            }
        };

        function closeFreeDialog() {
            const dialog = document.getElementById('free-item-dialog');
            dialog.classList.remove('modal-overlay--open');
            dialog.setAttribute('aria-hidden', 'true');
            document.documentElement.classList.remove('free-dialog-open');
            if (freeDialogState.focusReturn?.focus) freeDialogState.focusReturn.focus();
        }

        document.getElementById('csvIn').onchange = e => {
            const file = e.target.files[0];
            if(!file) return;
            const fileName = file.name;
            const reader = new FileReader();
            reader.onload = v => processCSV(v.target.result, fileName);
            reader.readAsText(file);
        };

        // ===== 镜头数据导入/导出（JSON 格式） =====
        window.exportLensData = function() {
            var el = document.getElementById('lens-data-raw');
            if (!el || !el.textContent || el.textContent.length < 10) {
                showToast('没有镜头数据可导出', 'warning');
                return;
            }
            var blob = new Blob([el.textContent], {type: 'application/json'});
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'lens-data.json';
            a.click();
            showToast('镜头数据已导出', 'success');
        };

        window.importLensData = function() { document.getElementById('lensJsonIn').click(); };

        document.getElementById('lensJsonIn').onchange = function(e) {
            var file = e.target.files[0];
            if (!file) return;
            showLoading('正在导入镜头数据...', file.name);
            var reader = new FileReader();
            reader.onload = function(evt) {
                try {
                    var text = evt.target.result;
                    // 检测是否为 CSV
                    if (file.name.match(/\.csv$/i)) {
                        importLensFromCSV(text);
                    } else {
                        importLensFromJSON(text);
                    }
                } catch(e) {
                    showToast('镜头数据解析失败：' + (e.message || e), 'error', 5000);
                    hideLoading();
                }
            };
            reader.readAsText(file);
        };

        function importLensFromJSON(text) {
            var data = JSON.parse(text);
            if (!data.LENS_HIK && !data.LENS_COMP) {
                showToast('JSON 格式无效：需要包含 LENS_HIK 或 LENS_COMP', 'error', 4000);
                hideLoading(); return;
            }
            var raw = JSON.stringify(data);
            var escaped = raw.replace(/<\/(?=script)/gi, '<\\/');
            var curEl = document.getElementById('lens-data-raw');
            if (curEl) curEl.textContent = escaped;
            _lensDataLoaded = false;
            _ensureLensData();
            hideLoading();
            var count = (data.LENS_HIK ? data.LENS_HIK.length : 0) + (data.LENS_COMP ? data.LENS_COMP.length : 0);
            showToast('镜头数据导入成功！共 ' + count + ' 条', 'success', 3000);
        }

        // ===== 透镜镜头 CSV 列定义 =====
        var HIK_COLUMNS = ['分类','型号','靶面','倍率','工作距离','是否同轴光','景深','是否可调','物料编码','长度','接口','保修'];
        var COMP_COLUMNS = ['型号','品牌','靶面','倍率','工作距离','像方景深','物方景深','远心度','光圈','畸变','长度','视野','类型','传感器计算值','是否同轴光','接口','延长环','适配器','光源','资料','类别','工作距离计算值'];
        var FA_COLUMNS = ['型号','焦距mm','最小工作距离mm','最大倍率','最小倍率','前焦点位置mm','后焦mm','最大像面mm','接口','像面尺寸描述','法兰后焦mm'];

        function detectLensCSVType(headers) {
            var h = headers.join(',');
            if (h.indexOf('焦距mm') >= 0) return 'fa';
            if (h.indexOf('分类') >= 0 && h.indexOf('靶面') >= 0 && h.indexOf('倍率') >= 0) return 'hik';
            if (h.indexOf('品牌') >= 0 && h.indexOf('靶面') >= 0 && h.indexOf('倍率') >= 0) return 'comp';
            return null;
        }

        function parseLensCSV(text, columns) {
            var rows = parseCSV(text);
            if (rows.length < 2) return [];
            var headers = rows[0].map(function(h) { return h.trim(); });
            // 为每个标准列找到在 CSV 中的索引
            var colIndex = [];
            for (var i = 0; i < columns.length; i++) {
                var idx = headers.indexOf(columns[i]);
                colIndex.push(idx);
            }
            var result = [];
            for (var r = 1; r < rows.length; r++) {
                var row = rows[r];
                var item = [];
                for (var c = 0; c < columns.length; c++) {
                    var idx = colIndex[c];
                    if (idx >= 0 && idx < row.length) {
                        var val = row[idx].trim();
                        // 数值型列转 Number（倍率、焦距、工作距离等）
                        if (columns[c].match(/倍率|焦距|工作距离|后焦|前焦点|像面|长度|景深|远心度|光圈|畸变|视野|传感器/)) {
                            var num = parseFloat(val);
                            if (!isNaN(num)) val = num;
                        }
                        item.push(val);
                    } else {
                        item.push('');
                    }
                }
                // 跳过全空行
                if (item.some(function(v) { return v !== ''; })) {
                    result.push(item);
                }
            }
            return result;
        }

        function importLensFromCSV(text) {
            var firstLine = text.split('\n')[0];
            var headers = firstLine.split(',').map(function(h) { return h.replace(/^"|"$/g,'').trim(); });
            var type = detectLensCSVType(headers);
            if (!type) {
                showToast('无法识别 CSV 类型，请使用模板文件', 'error', 5000);
                hideLoading(); return;
            }
            if (type === 'fa') {
                // 导入 FA 镜头数据
                var columns = FA_COLUMNS;
                var rows = parseCSV(text);
                if (rows.length < 2) { showToast('CSV 数据为空', 'error'); hideLoading(); return; }
                // 找列索引
                var csvHeaders = rows[0].map(function(h) { return h.trim(); });
                var lensList = [];
                for (var r = 1; r < rows.length; r++) {
                    var row = rows[r];
                    var obj = {};
                    for (var c = 0; c < columns.length; c++) {
                        var idx = csvHeaders.indexOf(columns[c]);
                        if (idx >= 0 && idx < row.length) {
                            obj[columns[c]] = row[idx].trim();
                        }
                    }
                    if (obj['型号']) {
                        lensList.push({
                            m: obj['型号'],
                            f: parseFloat(obj['焦距mm']) || 0,
                            wdm: parseFloat(obj['最小工作距离mm']) || 0,
                            bx: parseFloat(obj['最大倍率']) || 0,
                            bn: parseFloat(obj['最小倍率']) || 0,
                            x: obj['前焦点位置mm'] ? parseFloat(obj['前焦点位置mm']) : null,
                            d: obj['后焦mm'] ? parseFloat(obj['后焦mm']) : null,
                            dm: parseFloat(obj['最大像面mm']) || 0,
                            mo: obj['接口'] || '',
                            ch: obj['像面尺寸描述'] || '',
                            bf: obj['法兰后焦mm'] || ''
                        });
                    }
                }
                if (lensList.length === 0) {
                    showToast('未解析到有效的 FA 镜头数据', 'error'); hideLoading(); return;
                }
                window.FA_LENSES = lensList;
                // 持久化存储
                var jsonRaw = JSON.stringify(lensList);
                var jsonEsc = jsonRaw.replace(/<\/(?=script)/gi, '<\\/');
                var el = document.getElementById('fa-lens-data-raw');
                if (!el) {
                    el = document.createElement('script');
                    el.id = 'fa-lens-data-raw';
                    el.type = 'text/plain';
                    document.body.appendChild(el);
                }
                el.textContent = jsonEsc;
                // 刷新 FA 工具 UI
                if (typeof faForceRefresh === 'function') faForceRefresh();
                hideLoading();
                showToast('FA 镜头数据导入成功！共 ' + lensList.length + ' 条', 'success', 3000);
            } else {
                // 导入海康/友商镜头数据
                var columns = (type === 'hik') ? HIK_COLUMNS : COMP_COLUMNS;
                var data = parseLensCSV(text, columns);
                if (data.length === 0) {
                    showToast('未解析到有效的镜头数据', 'error'); hideLoading(); return;
                }
                var jsonData = {};
                if (type === 'hik') {
                    jsonData.LENS_HIK = data;
                    jsonData.LENS_COMP = [];
                } else {
                    jsonData.LENS_HIK = [];
                    jsonData.LENS_COMP = data;
                }
                var raw = JSON.stringify(jsonData);
                var escaped = raw.replace(/<\/(?=script)/gi, '<\\/');
                var curEl = document.getElementById('lens-data-raw');
                if (curEl) curEl.textContent = escaped;
                _lensDataLoaded = false;
                _ensureLensData();
                hideLoading();
                showToast('镜头数据导入成功！共 ' + data.length + ' 条', 'success', 3000);
            }
        }

        function importFALensCSV(text) {
            var columns = FA_COLUMNS;
            var rows = parseCSV(text);
            if (rows.length < 2) { showToast('CSV 数据为空', 'error'); return; }
            var csvHeaders = rows[0].map(function(h) { return h.trim(); });
            var lensList = [];
            for (var r = 1; r < rows.length; r++) {
                var row = rows[r];
                var obj = {};
                for (var c = 0; c < columns.length; c++) {
                    var idx = csvHeaders.indexOf(columns[c]);
                    if (idx >= 0 && idx < row.length) {
                        obj[columns[c]] = row[idx].trim();
                    }
                }
                if (obj['型号']) {
                    lensList.push({
                        m: obj['型号'],
                        f: parseFloat(obj['焦距mm']) || 0,
                        wdm: parseFloat(obj['最小工作距离mm']) || 0,
                        bx: parseFloat(obj['最大倍率']) || 0,
                        bn: parseFloat(obj['最小倍率']) || 0,
                        x: obj['前焦点位置mm'] ? parseFloat(obj['前焦点位置mm']) : null,
                        d: obj['后焦mm'] ? parseFloat(obj['后焦mm']) : null,
                        dm: parseFloat(obj['最大像面mm']) || 0,
                        mo: obj['接口'] || '',
                        ch: obj['像面尺寸描述'] || '',
                        bf: obj['法兰后焦mm'] || ''
                    });
                }
            }
            if (lensList.length === 0) { showToast('未解析到有效的 FA 镜头数据', 'error'); return; }
            window.FA_LENSES = lensList;
            // 持久化存储
            var jsonRaw = JSON.stringify(lensList);
            var jsonEsc = jsonRaw.replace(/<\/(?=script)/gi, '<\\/');
            var el = document.getElementById('fa-lens-data-raw');
            if (!el) {
                el = document.createElement('script');
                el.id = 'fa-lens-data-raw';
                el.type = 'text/plain';
                document.body.appendChild(el);
            }
            el.textContent = jsonEsc;
            // 刷新 FA 工具
            if (typeof faForceRefresh === 'function') faForceRefresh();
            showToast('FA 镜头数据导入成功！共 ' + lensList.length + ' 条', 'success', 3000);
        }

        document.getElementById('faCsvIn').onchange = function(e) {
            var file = e.target.files[0];
            if (!file) return;
            showLoading('正在导入 FA 镜头数据...', file.name);
            var reader = new FileReader();
            reader.onload = function(evt) {
                try {
                    importFALensCSV(evt.target.result);
                } catch(e) {
                    showToast('FA 镜头数据解析失败：' + (e.message || e), 'error', 5000);
                }
                hideLoading();
            };
            reader.readAsText(file);
        };

        
                const footer=document.getElementById('footerText');
        window.toggleDevPanel=function(){ var p=document.getElementById('devPanel'); if(p) p.classList.toggle('hidden'); };

        function bindPreviewSearchEvents() {
            const searchBtn = document.getElementById('previewSearchBtn');
            const searchBtnPrev = document.getElementById('previewSearchPrev');
            const searchBtnNext = document.getElementById('previewSearchNext');
            const searchInput = document.getElementById('previewSearchInput');
            if (searchBtn) searchBtn.onclick = performPreviewSearch;
            if (searchBtnPrev) searchBtnPrev.onclick = goPrevMatch;
            if (searchBtnNext) searchBtnNext.onclick = goNextMatch;
            if (searchInput) searchInput.onkeypress = (e) => { if (e.key === 'Enter') performPreviewSearch(); };
        }

        window._showDataPreview=()=>{
            const t = i18n[currLang];
            if(allData.length===0){ showToast(t.noData || "没有可预览的数据", 'info'); return; }
            renderPreview();
            bindPreviewSearchEvents();
            resetPreviewSearch();
        };
         window.filterSel=filterSel; window.exportSelf=exportSelf; window.exportBOM=exportBOM; window.softReset=softReset; window.showToast=showToast;
        window.hSync=hSync; window.updateFreeCard=updateFreeCard; window.removeFreeCard=removeFreeCard;
        window.updateFreeCardFilterOnly = updateFreeCardFilterOnly;
        window.openFreeDialog=openFreeDialog; window.closeFreeDialog=closeFreeDialog; window.addSelectedFreeItem=window.addSelectedFreeItem;
        window.resetAccessories = resetAccessories;
        window.performPreviewSearch = performPreviewSearch;
        window.goPrevMatch = goPrevMatch;
        window.goNextMatch = goNextMatch;

        document.getElementById('globalAddFreeBtn').onclick = openFreeDialog;
        document.getElementById('resetAccessoriesBtn').onclick = resetAccessories;

        // ========== Toast 通知系统 ==========
        function showToast(message, type, duration) {
            type = type || 'info';
            duration = duration || 3000;
            var container = document.getElementById('toastContainer');
            if (!container) {
                container = document.createElement('div');
                container.className = 'toast-container';
                container.id = 'toastContainer';
                document.body.appendChild(container);
            }
            const icons = { info: 'ℹ️', success: '✅', error: '❌', warning: '⚠️' };
            const toast = document.createElement('div');
            toast.className = 'toast toast--' + type;
            toast.innerHTML = '<span class="toast-icon">' + (icons[type] || '') + '</span><span>' + escHtml(message) + '</span>';
            container.appendChild(toast);
            setTimeout(function() {
                toast.style.animation = 'toastOut 0.3s ease forwards';
                setTimeout(function() { toast.remove(); }, 300);
            }, duration);
        }

        // ========== Loading 加载动效 ==========
        function showLoading(text, subtext) {
            var overlay = document.getElementById('loadingOverlay');
            if (!overlay) return;
            var textEl = document.getElementById('loadingText');
            var subEl = document.getElementById('loadingSubtext');
            if (textEl) textEl.textContent = text || '正在加载数据...';
            if (subEl) subEl.textContent = subtext || '请稍候';
            overlay.classList.add('loading-overlay--show');
        }
        function hideLoading() {
            var overlay = document.getElementById('loadingOverlay');
            if (overlay) overlay.classList.remove('loading-overlay--show');
        }

        // ========== 参数过滤系统 ==========
        var paramFiltersOpen = false;
        function toggleParamFilter() {
            paramFiltersOpen = !paramFiltersOpen;
            var body = document.getElementById('paramFilterBody');
            var arrow = document.getElementById('paramFilterArrow');
            if (body) body.classList.toggle('param-filter-body--open', paramFiltersOpen);
            if (arrow) arrow.textContent = paramFiltersOpen ? '▼' : '▶';
        }
        function populateParamFilterOptions() {
            var paramCols = ['分辨率', '帧率', '像元', 'Sensor型号', '数据接口', '颜色'];
            var rangeFields = { '分辨率': true, '帧率': true, '像元': true };
            var currentType = document.getElementById('camType').value;
            var typeCameras = currentType ? camDB.filter(function(c) { return c[COL.CATEGORY] === currentType; }) : camDB;
            paramCols.forEach(function(col) {
                if (rangeFields[col]) {
                    // 范围字段不需要 populate 选项
                    return;
                }
                var sel = document.getElementById('filter_' + col);
                if (!sel) return;
                var currentVal = sel.value;
                var values = [];
                var seen = {};
                typeCameras.forEach(function(c) {
                    var v = c[col];
                    if (v && v.trim() && !seen[v]) {
                        values.push(v);
                        seen[v] = true;
                    }
                });
                values.sort();
                var html = '<option value="">全部</option>';
                values.forEach(function(v) {
                    html += '<option value="' + escHtml(v) + '"' + (currentVal === v ? ' selected' : '') + '>' + escHtml(v) + '</option>';
                });
                sel.innerHTML = html;
            });
            updateFilterCount();
        }
        function applyResFilter(candidates, range) {
            return candidates.filter(function(c) {
                var w = parseResWidth(c[COL.RESOLUTION]);
                var h = parseResHeight(c[COL.RESOLUTION]);
                if (isNaN(w) || isNaN(h)) return false;
                if (range.wMin !== null && w < range.wMin) return false;
                if (range.wMax !== null && w > range.wMax) return false;
                if (range.hMin !== null && h < range.hMin) return false;
                if (range.hMax !== null && h > range.hMax) return false;
                return true;
            });
        }
        function applyScalarFilter(candidates, col, fn, range) {
            return candidates.filter(function(c) {
                var cv = fn(c[col]);
                if (isNaN(cv)) return false;
                if (range.min !== null && cv < range.min) return false;
                if (range.max !== null && cv > range.max) return false;
                return true;
            });
        }
        function updateFilterCount() {
            var paramCols = ['分辨率', '帧率', '像元', 'Sensor型号', '数据接口', '颜色'];
            var rangeFields = { '分辨率': true, '帧率': true, '像元': true };
            var parseFns = { '帧率': parseFps, '像元': parsePixelUm };
            var currentType = document.getElementById('camType').value;
            var total = currentType ? camDB.filter(function(c) { return c[COL.CATEGORY] === currentType; }).length : camDB.length;
            var countEl = document.getElementById('filterCount');
            if (!countEl) return;
            var filters = {};
            paramCols.forEach(function(col) {
                if (col === '分辨率') {
                    var r = getResRangeFilter();
                    if (r) filters[col] = r;
                } else if (rangeFields[col]) {
                    var r = getRangeFilter(col);
                    if (r) filters[col] = r;
                } else {
                    var sel = document.getElementById('filter_' + col);
                    if (sel && sel.value) filters[col] = sel.value;
                }
            });
            if (Object.keys(filters).length === 0) {
                countEl.textContent = '';
                return;
            }
            var candidates = currentType ? camDB.filter(function(c) { return c[COL.CATEGORY] === currentType; }) : camDB;
            Object.keys(filters).forEach(function(col) {
                if (col === '分辨率') {
                    candidates = applyResFilter(candidates, filters[col]);
                } else if (rangeFields[col]) {
                    candidates = applyScalarFilter(candidates, col, parseFns[col], filters[col]);
                } else {
                    candidates = candidates.filter(function(c) { return c[col] === filters[col]; });
                }
            });
            countEl.textContent = '筛选出 ' + candidates.length + '/' + total + ' 个型号';
        }
        // ========== 参数解析函数（用于范围筛选） ==========
        function parseResWidth(val) {
            if (!val) return NaN;
            var m = String(val).match(/(\d+\.?\d*)\s*[×xX]/);
            return m ? parseFloat(m[1]) : NaN;
        }
        function parseResHeight(val) {
            if (!val) return NaN;
            var m = String(val).match(/[×xX]\s*(\d+\.?\d*)/);
            return m ? parseFloat(m[1]) : NaN;
        }
        function parseFps(val) {
            if (!val) return NaN;
            var m = String(val).match(/(\d+\.?\d*)\s*fps/);
            return m ? parseFloat(m[1]) : NaN;
        }
        function parsePixelUm(val) {
            if (!val) return NaN;
            var m = String(val).match(/(\d+\.?\d*)\s*[μu]m/);
            return m ? parseFloat(m[1]) : NaN;
        }
        function getRangeFilter(col) {
            var minEl = document.getElementById('filter_' + col + '_min');
            var maxEl = document.getElementById('filter_' + col + '_max');
            var minVal = minEl && minEl.value !== '' ? parseFloat(minEl.value) : null;
            var maxVal = maxEl && maxEl.value !== '' ? parseFloat(maxEl.value) : null;
            if (minVal !== null || maxVal !== null) {
                return { min: minVal, max: maxVal };
            }
            return null;
        }
        function getResRangeFilter() {
            var wMin = document.getElementById('filter_分辨率_w_min');
            var wMax = document.getElementById('filter_分辨率_w_max');
            var hMin = document.getElementById('filter_分辨率_h_min');
            var hMax = document.getElementById('filter_分辨率_h_max');
            var wMinVal = wMin && wMin.value !== '' ? parseFloat(wMin.value) : null;
            var wMaxVal = wMax && wMax.value !== '' ? parseFloat(wMax.value) : null;
            var hMinVal = hMin && hMin.value !== '' ? parseFloat(hMin.value) : null;
            var hMaxVal = hMax && hMax.value !== '' ? parseFloat(hMax.value) : null;
            if (wMinVal !== null || wMaxVal !== null || hMinVal !== null || hMaxVal !== null) {
                return { wMin: wMinVal, wMax: wMaxVal, hMin: hMinVal, hMax: hMaxVal };
            }
            return null;
        }
        function applyParamFilters() {
            var paramCols = ['分辨率', '帧率', '像元', 'Sensor型号', '数据接口', '颜色'];
            var rangeFields = { '分辨率': true, '帧率': true, '像元': true };
            var parseFns = { '帧率': parseFps, '像元': parsePixelUm };
            var currentType = document.getElementById('camType').value;
            var filters = {};
            paramCols.forEach(function(col) {
                if (col === '分辨率') {
                    var r = getResRangeFilter();
                    if (r) filters[col] = r;
                } else if (rangeFields[col]) {
                    var r = getRangeFilter(col);
                    if (r) filters[col] = r;
                } else {
                    var sel = document.getElementById('filter_' + col);
                    if (sel && sel.value) filters[col] = sel.value;
                }
            });
            var candidates = currentType ? camDB.filter(function(c) { return c[COL.CATEGORY] === currentType; }) : camDB;
            Object.keys(filters).forEach(function(col) {
                if (col === '分辨率') {
                    candidates = applyResFilter(candidates, filters[col]);
                } else if (rangeFields[col]) {
                    candidates = applyScalarFilter(candidates, col, parseFns[col], filters[col]);
                } else {
                    candidates = candidates.filter(function(c) { return c[col] === filters[col]; });
                }
            });
            var t = i18n[currLang];
            var modelSel = document.getElementById('camModel');
            var oldValue = modelSel.value;
            modelSel.innerHTML = '<option value="">' + escHtml(t.optModel) + '</option>';
            var models = [];
            var seen = {};
            candidates.forEach(function(c) {
                var m = c[COL.MODEL];
                if (m && !seen[m]) { models.push(m); seen[m] = true; }
            });
            models.forEach(function(m) { modelSel.add(new Option(m, m)); });
            if (models.indexOf(oldValue) !== -1) modelSel.value = oldValue;
            updateFilterCount();
        }
        function resetParamFilters() {
            var paramCols = ['分辨率', '帧率', '像元', 'Sensor型号', '数据接口', '颜色'];
            var rangeFields = { '帧率': true, '像元': true };
            paramCols.forEach(function(col) {
                if (col === '分辨率') {
                    ['w_min','w_max','h_min','h_max'].forEach(function(suffix) {
                        var el = document.getElementById('filter_分辨率_' + suffix);
                        if (el) el.value = '';
                    });
                } else if (rangeFields[col]) {
                    var minEl = document.getElementById('filter_' + col + '_min');
                    var maxEl = document.getElementById('filter_' + col + '_max');
                    if (minEl) minEl.value = '';
                    if (maxEl) maxEl.value = '';
                } else {
                    var sel = document.getElementById('filter_' + col);
                    if (sel) sel.value = '';
                }
            });
            applyParamFilters();
        }

        // ========== 标签匹配 Tooltip 构建 ==========
        function buildTagTooltipHTML(cat, fullMatches, saved) {
            var activeTags = getActiveTags();
            if (!activeTags.length && !saved) return '';
            var T = i18n[currLang];
	            var html = '<div class="tag-tooltip">';

            // '+ T.ttActiveTags + '
            html += '<div class="tt-label">' + T.ttActiveTags + '</div>';
            if (activeTags.length) {
                html += activeTags.map(function(t) { return '<span class="tt-tag">' + escHtml(t) + '</span>'; }).join('');
            } else {
                html += '<span style="color:#94a3b8">'+ T.ttNone + '</span>';
            }

            if (fullMatches && fullMatches.length) {
                var item = fullMatches[0];
                // 匹配标签
                var matchTags = parseTags(item[COL.MATCH_TAG]);
                var matchTags2 = parseTags(item[COL.MATCH_TAG2]);
                var matchTags3 = parseTags(item[COL.MATCH_TAG3]);
                var allMatchTags = [].concat(matchTags, matchTags2, matchTags3);
                if (allMatchTags.length) {
                    html += '<div class="tt-label">' + T.ttMatchTags + '</div>';
                    allMatchTags.forEach(function(t) {
                        var hit = activeTags.indexOf(t) !== -1;
                        html += '<span class="tt-tag ' + (hit ? 'tt-hit' : 'tt-idle') + '">' + escHtml(t) + (hit ? ' ✓' : '') + '</span>';
                    });
                }
                // 依赖标签
                var depTags = parseTags(item[COL.DEP_TAG]);
                if (depTags.length) {
                    html += '<div class="tt-label">' + T.ttDepTags + '</div>';
                    depTags.forEach(function(t) {
                        var hit = activeTags.indexOf(t) !== -1;
                        html += '<span class="tt-tag ' + (hit ? 'tt-hit' : 'tt-miss') + '">' + escHtml(t) + (hit ? ' ✓' : ' ✗') + '</span>';
                    });
                    var allHit = depTags.every(function(t) { return activeTags.indexOf(t) !== -1; });
                    html += '<div style="margin-top:4px;color:' + (allHit ? '#6ee7b7' : '#fca5a5') + ';font-weight:600;">'
                        + (allHit ? ''+ T.ttAllMet + '' : ''+ T.ttDepNotMet + '')
                        + '</div>';
                } else if (allMatchTags.length) {
                    var anyHit = allMatchTags.some(function(t) { return activeTags.indexOf(t) !== -1; });
                    html += '<div style="margin-top:4px;color:' + (anyHit ? '#6ee7b7' : '#fca5a5') + ';font-weight:600;">'
                        + (anyHit ? ''+ T.ttMatchHit + '' : ''+ T.ttNotMatch + '')
                        + '</div>';
                } else {
                    html += '<div style="margin-top:4px;color:#94a3b8;">'+ T.ttAlways + '</div>';
                }
            }

            html += '</div>';
            return html;
        }

        // 修改 processCSV 加入 loading
        var _origProcessCSV = processCSV;
        processCSV = function(txt, fileName) {
            if (!txt) { hideLoading(); return; }
            showLoading('正在解析数据...', '请稍候');
            // 使用 setTimeout 让 loading 先渲染
            setTimeout(function() {
                try {
                    var newData = robustParser(txt);
                    allData = newData;
                    if (fileName) {
                        currentDataVersion = extractVersionFromFileName(fileName);
                        updateVersionDisplay();
                    }
                    rebuildDBs();
                    showToast('数据加载完成：共 ' + allData.length + ' 条记录', 'success', 2000);
                } catch(e) {
                    showToast('数据解析失败：' + (e.message || e), 'error', 5000);
                }
                hideLoading();
            }, 50);
        };
        // 修改 autoLoad 加入 loading
        var _origAutoLoad = autoLoad;
        autoLoad = function(f) {
            showLoading('正在加载数据...', '从服务器获取中');
            _origAutoLoad(f);
        };
        // 修改 csvIn onchange 加入 loading（通过拦截 onchange 设置）
        // 注意：csvIn.onchange 在下面设置，我们需要在那之后覆盖

        // 为 2.5D 标签准备 tooltip 数据 —— 通过重写 renderMainCard 和 renderFreeCard 添加 tooltip
        var _origRenderMain = renderMainCard;
        renderMainCard = function(card, fullMatches, dv, cat) {
            _origRenderMain(card, fullMatches, dv, cat);
            // 追加 tooltip
            var saved = Store.getMemo(cat);
            var ttHTML = buildTagTooltipHTML(cat, fullMatches, saved);
            if (ttHTML) {
                card.insertAdjacentHTML('beforeend', ttHTML);
            }
        };
        var _origRenderFree = renderFreeCard;
        renderFreeCard = function(cardDiv, allItems, cardData) {
            _origRenderFree(cardDiv, allItems, cardData);
            // 追加 tooltip
            var ttHTML = buildTagTooltipHTML(cardData.category, allItems, cardData);
            if (ttHTML) {
                cardDiv.insertAdjacentHTML('beforeend', ttHTML);
            }
        };

        attachGlobalFilterTrigger();
        bindPreviewSearchEvents();

        // 覆盖 csvIn.onchange 以加入 loading
        (function() {
            var origHandler = document.getElementById('csvIn').onchange;
            document.getElementById('csvIn').onchange = function(e) {
                var file = e.target.files[0];
                if (!file) return;
                showLoading('正在读取文件...', file.name);
                var fileName = file.name;
                var reader = new FileReader();
                reader.onload = function(v) { processCSV(v.target.result, fileName); };
                reader.readAsText(file);
            };
        })();

        // 给 camType 增加参数过滤联动（用 addEventListener 避免与 initSels 冲突）
        document.getElementById('camType').addEventListener('change', function() {
            setTimeout(function() {
                populateParamFilterOptions();
                applyParamFilters();
            }, 10);
        });

        window.toggleParamFilter = toggleParamFilter;
        window.applyParamFilters = applyParamFilters;
        window.resetParamFilters = resetParamFilters;

        var _csvLoadStarted = false;
        function loadOfflineCsvNow() {
            if (_csvLoadStarted) return;
            var csvJsonEl = document.getElementById('csv-json-data');
            if (!csvJsonEl || !csvJsonEl.textContent || csvJsonEl.textContent.length <= 100) return;
            _csvLoadStarted = true;
            isOfflineMode = true;
            if (window.performance) performance.mark('data-start');
            try {
                var rows = JSON.parse(csvJsonEl.textContent);
                if (window.performance) performance.mark('data-jsonParse');
                allData = rowsToObjects(rows);
                if (window.performance) performance.mark('data-rowsToObjects');
                if (typeof __INJECTED_VERSION__ !== 'undefined' && __INJECTED_VERSION__) {
                    currentDataVersion = __INJECTED_VERSION__;
                    updateVersionDisplay();
                }
                rebuildDBs(/^R\d+$/.test(currentDataVersion) ? Number(currentDataVersion.slice(1)) : null);
                if (window.performance) performance.mark('data-rebuildDBs');
                _logPerf();
            } catch(e) {
                console.error('CSV JSON 数据解析失败:', e);
            }
        }
        window.hkEnsureCsvLoaded = loadOfflineCsvNow;

        window.onload = function() {
            if (window.performance) performance.mark('init-start');
            updateStrings();
            if (window.performance) performance.mark('init-updateStrings');

            // 等首帧绘制完成后再解析内嵌大 JSON，避免阻塞首屏绘制与交互
            var csvJsonEl = document.getElementById('csv-json-data');
            if (csvJsonEl && csvJsonEl.textContent && csvJsonEl.textContent.length > 100) {
                isOfflineMode = true;
                var scheduleCsv = function() {
                    if (typeof requestIdleCallback === 'function') {
                        requestIdleCallback(function() { loadOfflineCsvNow(); }, { timeout: 1500 });
                    } else {
                        setTimeout(loadOfflineCsvNow, 120);
                    }
                };
                if (typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(scheduleCsv);
                } else {
                    scheduleCsv();
                }
            } else { autoLoad('data.csv'); }
            // 确保 FA 镜头数据持久化到 DOM（用于导出离线 HTML）
            if (!document.getElementById('fa-lens-data-raw') && window.FA_LENSES && window.FA_LENSES.length) {
                var faRaw = JSON.stringify(window.FA_LENSES);
                var faEsc = faRaw.replace(/<\/(?=script)/gi, '<\\/');
                var el = document.createElement('script');
                el.id = 'fa-lens-data-raw';
                el.type = 'text/plain';
                el.textContent = faEsc;
                document.body.appendChild(el);
            }
            if (window.performance) {
                performance.mark('init-done');
                performance.measure('init-total', 'init-start', 'init-done');
                performance.measure('init-updateStrings', 'init-start', 'init-updateStrings');
                console.log('[perf] init-onload (updateStrings)', performance.getEntriesByName('init-updateStrings')[0].duration.toFixed(1), 'ms');
                console.log('[perf] init-onload total', performance.getEntriesByName('init-total')[0].duration.toFixed(1), 'ms');
            }
        };

        function _logPerf() {
            if (!window.performance) return;
            var measures = [
                ['data-jsonParse', 'data-start', 'data-jsonParse'],
                ['data-rowsToObjects', 'data-jsonParse', 'data-rowsToObjects'],
                ['data-rebuildDBs', 'data-rowsToObjects', 'data-rebuildDBs'],
            ];
            measures.forEach(function(m) {
                try {
                    performance.measure(m[0], m[1], m[2]);
                    var entry = performance.getEntriesByName(m[0])[0];
                    if (entry) console.log('[perf]', m[0], entry.duration.toFixed(1), 'ms');
                } catch(e) {}
            });
        }
    })();

    // Debug mode: show datapreview tab via ?debug=1 URL param or double-click brand
    (function() {
        function showDebugTab() {
            var tab = document.querySelector('.nav-tab-debug');
            if (tab) tab.classList.add('visible');
        }
        if (location.search.indexOf('debug=1') >= 0) {
            showDebugTab();
        }
        // Double-click brand area toggles debug tab
        document.addEventListener('dblclick', function(e) {
            var brand = e.target.closest('.brand-text, .brand-subtitle, .lang-toggle-btn');
            if (brand) showDebugTab();
        });
    })();
