/**
 * store.js - 状态管理模块
 * 封装 memoSelections（主配件选型）和 freeCards（自由配件卡片）的读写，
 * 统一变更入口，避免全局变量散落赋值。
 */
const Store = (function() {
    // ---------- 内部状态 ----------
    var _memo = {};     // Record<分类名, {item, qty, userSet}>
    var _free = [];     // Array<{id, category, item, qty, filterKeyword, userSet}>
    var _idGen = 0;     // 自增 ID 计数器

    // ---------- API ----------
    return {

        // ========== memoSelections ==========

        /** 获取某个分类的选型记录，或不传 cat 返回全部 */
        getMemo: function(cat) {
            return cat !== undefined ? _memo[cat] : _memo;
        },

        /** 设置某个分类的选型记录 */
        setMemo: function(cat, val) {
            _memo[cat] = val;
        },

        /** 更新某个分类选型记录的局部属性（如 qty） */
        patchMemo: function(cat, props) {
            if (_memo[cat]) {
                for (var k in props) {
                    if (props.hasOwnProperty(k)) {
                        _memo[cat][k] = props[k];
                    }
                }
            }
        },

        /** 删除某个分类的选型记录 */
        deleteMemo: function(cat) {
            delete _memo[cat];
        },

        /** 清空 memoSelections（可带条件函数 predicate(cat, entry)） */
        clearMemos: function(predicate) {
            if (typeof predicate === 'function') {
                var cats = Object.keys(_memo);
                for (var i = 0; i < cats.length; i++) {
                    if (predicate(cats[i], _memo[cats[i]])) {
                        delete _memo[cats[i]];
                    }
                }
            } else {
                _memo = {};
            }
        },

        // ========== freeCards ==========

        /** 获取全部自由配件卡片 */
        getFree: function() {
            return _free;
        },

        /** 设置自由配件卡片列表（全量替换） */
        setFree: function(arr) {
            _free = arr;
        },

        /** 添加一张自由配件卡片 */
        addFree: function(card) {
            _free.push(card);
        },

        /** 查找某张卡片 */
        findFree: function(predicate) {
            for (var i = 0; i < _free.length; i++) {
                if (predicate(_free[i])) return _free[i];
            }
            return null;
        },

        /** 更新某张卡片的局部属性 */
        patchFree: function(id, props) {
            for (var i = 0; i < _free.length; i++) {
                if (_free[i].id === id) {
                    for (var k in props) {
                        if (props.hasOwnProperty(k)) {
                            _free[i][k] = props[k];
                        }
                    }
                    break;
                }
            }
        },

        /** 删除某张卡片 */
        removeFree: function(id) {
            var result = [];
            for (var i = 0; i < _free.length; i++) {
                if (_free[i].id !== id) result.push(_free[i]);
            }
            _free = result;
        },

        /** 过滤自由配件卡片（替换 filter + 重新赋值） */
        filterFree: function(predicate) {
            var result = [];
            for (var i = 0; i < _free.length; i++) {
                if (predicate(_free[i])) result.push(_free[i]);
            }
            _free = result;
        },

        // ========== ID 生成 ==========

        nextId: function() {
            return ++_idGen;
        },

        // ========== 重置 ==========

        reset: function() {
            _memo = {};
            _free = [];
            _idGen = 0;
        },

        /** 仅重置 freeCards + ID（保留 memoSelections） */
        resetFree: function() {
            _free = [];
            _idGen = 0;
        },

    };
})();
