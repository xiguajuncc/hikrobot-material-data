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

// 按需解析：仅在进入远心镜头选型页或实际调用匹配函数时解析 600KB JSON，避免首屏期间占用主线程
document.addEventListener('selector-lens-tool', function(e) {
    if (e.detail === 'lens') _ensureLensData();
});
