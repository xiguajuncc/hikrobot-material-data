/* csv-parser.js - CSV 解析器（纯函数） */
(function(global) {
        function parseCSV(csvText) {
            const rows = []; let currentRow = []; let currentField = ''; let inQuotes = false; let i = 0; const len = csvText.length;
            function pushField() { currentRow.push(currentField); currentField = ''; }
            while (i < len) {
                const ch = csvText[i];
                if (inQuotes) {
                    if (ch === '"') { if (i+1<len && csvText[i+1]==='"') { currentField+='"'; i+=2; continue; } else { inQuotes=false; i++; } }
                    else { currentField+=ch; i++; }
                } else {
                    if (ch === '"') { inQuotes=true; i++; }
                    else if (ch === ',') { pushField(); i++; }
                    else if (ch === '\n') { pushField(); rows.push(currentRow); currentRow=[]; i++; }
                    else if (ch === '\r') { i++; }
                    else { currentField+=ch; i++; }
                }
            }
            if (currentField || currentRow.length>0) { pushField(); rows.push(currentRow); }
            return rows.filter(row => row.length>0 && !(row.length===1 && row[0]===''));
        }
        function rowsToObjects(rows) {
            if(!rows.length) return [];
            const headers = rows[0].map(h=>h.trim());
            const result = [];
            for(let i=1;i<rows.length;i++) {
                const row = rows[i]; const obj={};
                headers.forEach((key,idx)=>{ obj[key] = idx<row.length ? row[idx].trim() : ''; });
                result.push(obj);
            }
            return result;
        }
        function robustParser(csvText) {
            csvText = csvText.replace(/^\ufeff/,'');
            const rows = parseCSV(csvText);
            const parsed = rowsToObjects(rows);
            // 基本结构校验：至少需要有"数据类型"列或其他核心列
            if (parsed.length > 0) {
                const keys = Object.keys(parsed[0]);
                const hasCoreCols = keys.some(k => k === "数据类型" || k === "分类" || k === "型号");
                if (!hasCoreCols) {
                    console.warn('CSV 缺少核心列（数据类型/分类/型号），解析结果可能不正确');
                }
            }
            return parsed;
        }
        function objectsToCSV(objArray) {
            if(!objArray || !objArray.length) return '';
            const allKeys = new Set();
            objArray.forEach(obj=>{ Object.keys(obj).forEach(k=>allKeys.add(k)); });
            const headers = Array.from(allKeys);
            const csvRows = [headers.map(h=>`"${h.replace(/"/g,'""')}"`).join(',')];
            objArray.forEach(obj=>{
                const row = headers.map(h=>`"${(obj[h]||'').toString().replace(/"/g,'""')}"`);
                csvRows.push(row.join(','));
            });
            return csvRows.join('\n');
        }


    global.parseCSV = parseCSV;
    global.rowsToObjects = rowsToObjects;
    global.robustParser = robustParser;
    global.objectsToCSV = objectsToCSV;
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { parseCSV, rowsToObjects, robustParser, objectsToCSV };
    }
})(typeof window !== "undefined" ? window : global);
