/* tag-matcher.js - 配件标签匹配引擎（无 DOM 依赖） */
(function(global) {
    var DEFAULT_COLUMNS = {
        match: '匹配标签',
        match2: '第二级匹配标签',
        match3: '第三级匹配标签',
        dep: '依赖标签'
    };

    function toTags(value) {
        if (Array.isArray(value)) {
            return value.map(function(t) { return String(t || '').trim().toLowerCase(); }).filter(Boolean);
        }
        return String(value || '').split(';').map(function(t) {
            return t.trim().toLowerCase();
        }).filter(Boolean);
    }

    function unique(values) {
        return Array.from(new Set(values));
    }

    function resolveColumns(columns) {
        var source = columns || {};
        return {
            match: source.MATCH_TAG || source.match || DEFAULT_COLUMNS.match,
            match2: source.MATCH_TAG2 || source.match2 || DEFAULT_COLUMNS.match2,
            match3: source.MATCH_TAG3 || source.match3 || DEFAULT_COLUMNS.match3,
            dep: source.DEP_TAG || source.dep || DEFAULT_COLUMNS.dep
        };
    }

    // 管理记录 ID 可能为 0。排除规则按记录生效，不影响同标签的其他相机。
    function isCameraExcluded(item, camera) {
        const blocked = item?.['排除相机记录ID'];
        if (blocked == null || blocked === '') return false;
        const id = camera?.['管理记录ID'];
        if (id == null || String(id).trim() === '') return false;
        return String(blocked).split(';').some(value => value.trim() === String(id).trim());
    }

    function matchAccessoryTags(item, activeTags, columns, camera) {
        var c = resolveColumns(columns);
        var active = new Set(toTags(activeTags));
        var matchTags = unique([].concat(
            toTags(item && item[c.match]),
            toTags(item && item[c.match2]),
            toTags(item && item[c.match3])
        ));
        var depTags = unique(toTags(item && item[c.dep]));
        var matchedTags = matchTags.filter(function(tag) { return active.has(tag); });
        var missingDependencies = depTags.filter(function(tag) { return !active.has(tag); });
        var hasRules = matchTags.length > 0 || depTags.length > 0;
        var matchedByMatchTag = matchedTags.length > 0;
        var dependenciesMet = depTags.length > 0 && missingDependencies.length === 0;
        var excluded = isCameraExcluded(item, camera);
        var visible = !excluded && (!hasRules || matchedByMatchTag || dependenciesMet);

        return {
            visible: visible,
            reason: excluded ? 'excluded' : !hasRules ? 'unconditional' : (matchedByMatchTag ? 'match' : (dependenciesMet ? 'dependency' : 'no-match')),
            activeTags: Array.from(active),
            matchTags: matchTags,
            dependencyTags: depTags,
            matchedTags: matchedTags,
            missingDependencies: missingDependencies,
            matchedByMatchTag: matchedByMatchTag,
            dependenciesMet: dependenciesMet
        };
    }

    global.matchAccessoryTags = matchAccessoryTags;
    global.tagMatcher = { matchAccessoryTags: matchAccessoryTags, toTags: toTags, isCameraExcluded: isCameraExcluded };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { matchAccessoryTags: matchAccessoryTags, toTags: toTags, isCameraExcluded: isCameraExcluded };
    }
})(typeof window !== 'undefined' ? window : global);
