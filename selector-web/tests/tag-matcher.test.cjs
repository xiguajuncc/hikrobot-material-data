const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { matchAccessoryTags } = require('../src/tag-matcher.js');

const C = {
    MATCH_TAG: '匹配标签',
    MATCH_TAG2: '第二级匹配标签',
    MATCH_TAG3: '第三级匹配标签',
    DEP_TAG: '依赖标签'
};

describe('matchAccessoryTags', () => {
    it('匹配标签命中任意一个即可显示', () => {
        const result = matchAccessoryTags({ '匹配标签': 'GigE;USB3' }, ['usb3'], C);
        assert.equal(result.visible, true);
        assert.equal(result.reason, 'match');
        assert.deepEqual(result.matchedTags, ['usb3']);
    });

    it('依赖标签必须全部命中', () => {
        const item = { '依赖标签': 'xoclink;io' };
        assert.equal(matchAccessoryTags(item, ['xoclink'], C).visible, false);
        const result = matchAccessoryTags(item, ['xoclink', 'IO'], C);
        assert.equal(result.visible, true);
        assert.equal(result.reason, 'dependency');
    });

    it('匹配标签和依赖标签满足任一规则即可显示', () => {
        const result = matchAccessoryTags({ '匹配标签': 'gige', '依赖标签': 'camera-ready' }, ['camera-ready'], C);
        assert.equal(result.visible, true);
        assert.equal(result.reason, 'dependency');
    });

    it('没有规则的配件按无条件配件处理', () => {
        const result = matchAccessoryTags({}, [], C);
        assert.equal(result.visible, true);
        assert.equal(result.reason, 'unconditional');
    });

    it('标签比较忽略大小写和首尾空格', () => {
        const result = matchAccessoryTags({ '匹配标签': '  XoCLink  ' }, ['xoclink'], C);
        assert.equal(result.visible, true);
    });
});
