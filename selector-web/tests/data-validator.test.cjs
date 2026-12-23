const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { validateCSV } = require('../scripts/validate-data.js');

describe('validate-data', () => {
    it('报告缺少必填列', () => {
        const report = validateCSV('数据类型,型号\n相机,MV-1\n');
        assert.ok(report.errors.some(e => e.includes('缺少必填列')));
    });

    it('把没有物料编码的行作为错误', () => {
        const report = validateCSV('数据类型,分类,型号,版本,物料编码\n相机,CU,MV-1,标配,\n');
        assert.ok(report.errors.some(e => e.includes('缺少物料编码')));
    });

    it('允许自由配件类目入口没有物料编码', () => {
        const report = validateCSV('数据类型,分类,型号,版本,物料编码,自由配件\n配件,镜头,C口FA镜头,, ,1\n');
        assert.equal(report.errors.some(e => e.includes('缺少物料编码')), false);
    });

    it('检查标签孤儿引用和重复物料编码', () => {
        const csv = [
            '数据类型,分类,型号,版本,物料编码,相机标签,匹配标签,依赖标签,场景',
            '相机,CU,MV-1,标配,100,known,,,',
            '配件,网线,Cable-1,标配,200,,unknown,,',
            '配件,电源,Power-1,标配,200,,known,missing,1'
        ].join('\n');
        const report = validateCSV(csv);
        assert.ok(report.warnings.some(e => e.includes('孤儿标签引用')));
        assert.ok(report.warnings.some(e => e.includes('物料编码重复')));
    });
});
