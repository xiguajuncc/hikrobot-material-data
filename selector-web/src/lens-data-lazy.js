/* 远心镜头数据 — 延迟加载 */
var LENS_HIK = null;
var LENS_COMP = null;
var _lensDataLoaded = false;

function _ensureLensData() {
    if (!_lensDataLoaded) {
        _lensDataLoaded = true;
        try {
            var el = document.getElementById('lens-data-raw');
            if (!el) return;
            var data = JSON.parse(el.textContent);
            LENS_HIK = data.LENS_HIK;
            LENS_COMP = data.LENS_COMP;
        } catch(e) {
            console.error('镜头数据解析失败:', e);
        }
    }
}

// 预加载：页面空闲时提前解析数据
var _lensPreloader = ('requestIdleCallback' in window)
    ? requestIdleCallback(function() { _ensureLensData(); })
    : setTimeout(function() { _ensureLensData(); }, 200);
