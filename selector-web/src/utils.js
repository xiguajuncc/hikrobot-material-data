/**
 * utils.js — 纯工具函数（无外部依赖）
 * 同时在浏览器和 Node.js 测试环境中可用。
 */
(function(global) {

    // ---------- 转义函数 ----------

    // esc: 用于 HTML 属性 + JS 字符串上下文
    function esc(s) {
        return (s || "").toString()
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/"/g, '&quot;');
    }

    // escHtml: 用于 HTML 内容上下文
    function escHtml(s) {
        return (s || "").toString()
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // escAttr: 用于 HTML 属性选择器
    function escAttr(s) {
        return (s || "").toString()
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    // ---------- 标签解析 ----------

    // parseTags: 将分号分隔的标签字符串解析为小写数组
    function parseTags(str) {
        return (str || "").split(';').map(function(t) { return t.trim().toLowerCase(); }).filter(function(t) { return t !== ""; });
    }

    // ---------- 数量钳位 ----------

    // clampQty: 数量值钳位，正整数，最大 999
    function clampQty(val) {
        if (isNaN(val) || val < 1) return 1;
        if (val > 999) return 999;
        return Math.round(val);
    }

    // ---------- 导出 ----------

    // 浏览器环境：挂到全局
    global.esc = esc;
    global.escHtml = escHtml;
    global.escAttr = escAttr;
    global.parseTags = parseTags;
    global.clampQty = clampQty;

    // Node.js / ESM 环境
    if (typeof exports !== 'undefined') {
        exports.esc = esc;
        exports.escHtml = escHtml;
        exports.escAttr = escAttr;
        exports.parseTags = parseTags;
        exports.clampQty = clampQty;
    }

})(typeof window !== 'undefined' ? window : global);
