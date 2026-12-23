/* 远心镜头选型工具 — 匹配逻辑 */
(function() {

// ===== 传感器格式 → 数值转换 =====
function sensorToNumber(s) {
    if (!s) return 0;
    s = s.replace(/[及以下上下]+/g, '').trim();
    // "X/Y" → (X/Y)*16
    var m = s.match(/^(\d+)\s*\/\s*(\d+)/);
    if (m) return parseFloat(m[1]) / parseFloat(m[2]) * 16;
    // "X" 或 "X.Y" → X*16
    m = s.match(/^(\d+\.?\d*)/);
    if (m) return parseFloat(m[1]) * 16;
    // "X-Ymm" → (X+Y)/2
    m = s.match(/^(\d+)\s*-\s*(\d+)/);
    if (m) return (parseFloat(m[1]) + parseFloat(m[2])) / 2;
    return 0;
}

// ===== 型号选型：按友商型号匹配 =====
function matchByCompetitorModel(compModel) {
    _ensureLensData();
    if (!compModel || !LENS_COMP) return { error: i18n[currLang].lensEnterModel, results: [] };

    // 在友商数据库中查找
    var comp = null;
    for (var i = 0; i < LENS_COMP.length; i++) {
        if (LENS_COMP[i][0] === compModel) { comp = LENS_COMP[i]; break; }
    }
    if (!comp) return { error: i18n[currLang].lensModelNotFound, results: [] };

    // 提取匹配参数
    var targetMag = parseFloat(comp[3]) || 0;         // col 3: mag
    var targetWD = parseFloat(comp[4]) || 0;           // col 4: wd
    var targetSensor = parseFloat(comp[13]) || sensorToNumber(comp[2]); // col 13: sensor_calc
    var targetWDC = parseFloat(comp[21]) || targetWD;  // col 21: wd_calc

    // 搜索海康数据库
    var candidates = [];
    for (var i = 0; i < LENS_HIK.length; i++) {
        var h = LENS_HIK[i];
        var hMag = h[3];   // mag
        var hWD = h[4];    // wd
        var hSensor = h[9]; // sensor_match

        // 筛选条件
        if (hSensor < targetSensor - 2 || hSensor > targetSensor + 5) continue;
        if (hMag < targetMag - 0.25 || hMag > targetMag + 0.25) continue;
        if (hWD < targetWDC - 50 || hWD > targetWDC + 50) continue;

        // 计算匹配得分（越小越好）
        var score = 0;
        score += Math.abs(hMag - targetMag);
        score += Math.abs(hWD - targetWDC) / 1000;
        // 是否是完美匹配（3项都在极小误差内）
        var perfect = (Math.abs(hMag - targetMag) < 0.001 && Math.abs(hWD - targetWDC) < 0.001 && Math.abs(hSensor - targetSensor) < 0.001);

        candidates.push({
            data: h,
            score: score,
            perfect: perfect
        });
    }

    // 排序：完美匹配优先，然后按得分
    candidates.sort(function(a, b) {
        if (a.perfect && !b.perfect) return -1;
        if (!a.perfect && b.perfect) return 1;
        return a.score - b.score;
    });

    var top5 = candidates.slice(0, 5);
    return {
        error: null,
        compInfo: {
            brand: comp[1],
            model: comp[0],
            mag: targetMag,
            wd: targetWD,
            sensor: comp[2],
            mount: comp[15],
            coaxial: comp[14]
        },
        results: top5.map(function(c) {
            return {
                model: c.data[1],
                sensor: c.data[2],
                mag: c.data[3],
                wd: c.data[4],
                coaxial: c.data[5],
                dof: c.data[6],
                telecentric: c.data[7],
                materialCode: c.data[8],
                mount: c.data[10],
                score: c.score,
                perfect: c.perfect
            };
        })
    };
}

// ===== 参数选型：按规格参数匹配 =====
function matchByParams(params) {
    _ensureLensData();
    var targetSensor = sensorToNumber(params.sensor) || 0;
    var targetMag = parseFloat(params.mag) || 0;
    var targetWD = parseFloat(params.wd) || 0;

    if (!targetMag || !targetWD) return { error: i18n[currLang].lensMagWDRequired, results: [] };

    var candidates = [];
    for (var i = 0; i < LENS_HIK.length; i++) {
        var h = LENS_HIK[i];
        var hMag = h[3];
        var hWD = h[4];
        var hSensor = h[9];

        if (hSensor < targetSensor - 2 || hSensor > targetSensor + 5) continue;
        if (hMag < targetMag - 0.25 || hMag > targetMag + 0.25) continue;
        if (hWD < targetWD - 50 || hWD > targetWD + 50) continue;

        var score = 0;
        score += Math.abs(hMag - targetMag);
        score += Math.abs(hWD - targetWD) / 1000;

        // Mount 偏好加分
        if (params.mount && h[10] === params.mount) score -= 0.001;
        // Coaxial 偏好加分
        if (params.coaxial === '是' && h[5] === '是') score -= 0.001;

        candidates.push({
            data: h,
            score: score,
            mountMatch: params.mount && h[10] === params.mount,
            coaxialMatch: params.coaxial === '是' && h[5] === '是'
        });
    }

    candidates.sort(function(a, b) { return a.score - b.score; });

    var top5 = candidates.slice(0, 5);
    return {
        error: null,
        results: top5.map(function(c) {
            return {
                model: c.data[1],
                sensor: c.data[2],
                mag: c.data[3],
                wd: c.data[4],
                coaxial: c.data[5],
                dof: c.data[6],
                telecentric: c.data[7],
                materialCode: c.data[8],
                mount: c.data[10],
                score: c.score,
                mountMatch: c.mountMatch,
                coaxialMatch: c.coaxialMatch
            };
        })
    };
}

// ===== 友商型号搜索（用于自动补全/建议） =====
function searchCompModel(keyword) {
    _ensureLensData();
    if (!keyword || keyword.length < 1) return [];
    var kw = keyword.toUpperCase();
    var results = [];
    for (var i = 0; i < LENS_COMP.length; i++) {
        if (LENS_COMP[i][0].toUpperCase().indexOf(kw) >= 0) {
            results.push({
                model: LENS_COMP[i][0],
                brand: LENS_COMP[i][1]
            });
            if (results.length >= 20) break;
        }
    }
    return results;
}

// ===== 曝光全局接口 =====
window.matchByCompetitorModel = matchByCompetitorModel;
window.matchByParams = matchByParams;
window.searchCompModel = searchCompModel;
window.sensorOptions = [
    '', '1/1.8"及以下', '2/3"', '1/2"', '1"', '1.1"', '1.2"', '2"', '1.75"',
    '25-35mm', '35-45mm', '50-70mm', '70mm以上'
];
window.mountOptions = ['', 'C', 'CS', 'F', 'M42', 'M58', 'M72', 'M95'];
window.coaxialOptions = ['', '是', '否'];
window.compBrands = ['灿锐', '视清'];

})();
