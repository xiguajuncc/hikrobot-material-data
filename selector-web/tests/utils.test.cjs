/**
 * utils.test.cjs — 纯工具函数单元测试
 * 使用 Node.js 内置 node:test + node:assert，无需安装依赖。
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { parseTags, clampQty, esc, escHtml, escAttr } = require('../src/utils.js');

// ========== parseTags ==========

describe('parseTags', () => {

    it('按分号拆分为小写数组', () => {
        assert.deepStrictEqual(parseTags('FA-Lens;GigE'), ['fa-lens', 'gige']);
    });

    it('空字符串返回空数组', () => {
        assert.deepStrictEqual(parseTags(''), []);
        assert.deepStrictEqual(parseTags(undefined), []);
        assert.deepStrictEqual(parseTags(null), []);
    });

    it('修剪前后空格', () => {
        assert.deepStrictEqual(parseTags(' FA-Lens ; GigE '), ['fa-lens', 'gige']);
    });

    it('单个标签正确返回', () => {
        assert.deepStrictEqual(parseTags('USB3'), ['usb3']);
    });

    it('连续分号不会产生空条目', () => {
        assert.deepStrictEqual(parseTags('A;;B'), ['a', 'b']);
    });

});

// ========== clampQty ==========

describe('clampQty', () => {

    it('正常值不变', () => {
        assert.strictEqual(clampQty(5), 5);
        assert.strictEqual(clampQty(100), 100);
    });

    it('低于 1 返回 1', () => {
        assert.strictEqual(clampQty(0), 1);
        assert.strictEqual(clampQty(-5), 1);
    });

    it('超过 999 返回 999', () => {
        assert.strictEqual(clampQty(1000), 999);
        assert.strictEqual(clampQty(9999), 999);
    });

    it('NaN 返回 1', () => {
        assert.strictEqual(clampQty(NaN), 1);
        assert.strictEqual(clampQty('abc'), 1);
    });

    it('小数四舍五入', () => {
        assert.strictEqual(clampQty(3.4), 3);
        assert.strictEqual(clampQty(3.6), 4);
    });

});

// ========== esc ==========

describe('esc', () => {

    it('转义反斜杠', () => {
        assert.strictEqual(esc('a\\b'), 'a\\\\b');
    });

    it('转义单引号', () => {
        assert.strictEqual(esc("it's"), "it\\'s");
    });

    it('双引号转为实体', () => {
        assert.strictEqual(esc('say "hi"'), 'say &quot;hi&quot;');
    });

    it('正常文本不变', () => {
        assert.strictEqual(esc('hello'), 'hello');
    });

    it('null/undefined 转空字符串', () => {
        assert.strictEqual(esc(null), '');
        assert.strictEqual(esc(undefined), '');
    });

});

// ========== escHtml ==========

describe('escHtml', () => {

    it('转义 & < > " \'', () => {
        assert.strictEqual(escHtml('<script>alert("xss")</script>'),
            '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    });

    it('保留正常文本', () => {
        assert.strictEqual(escHtml('hello world'), 'hello world');
    });

    it('null 返回空字符串', () => {
        assert.strictEqual(escHtml(null), '');
    });

});

// ========== escAttr ==========

describe('escAttr', () => {

    it('转义 HTML 特殊字符', () => {
        assert.strictEqual(escAttr('<test "attr">'), '&lt;test &quot;attr&quot;&gt;');
    });

    it('保留普通文本', () => {
        assert.strictEqual(escAttr('category123'), 'category123');
    });

});

console.log('\n所有测试已完成。');
