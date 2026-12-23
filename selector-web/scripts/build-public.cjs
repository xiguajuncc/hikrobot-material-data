'use strict';

// 正式构建只使用公开清单。与浏览器共用方案 A 公钥和配单校验，不读取私库配置。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const { isDeepStrictEqual } = require('node:util');
const { verifyIndex, checkVersion, decodeCatalog } = require('../src/catalog-update');
const { validateTables } = require('./material-package');

const repo = 'https://raw.githubusercontent.com/xiguajuncc/hikrobot-material-data/';
const base = repo + 'refs/heads/main/selector/';
const apiLatest = 'https://api.github.com/repos/xiguajuncc/hikrobot-material-data/contents/selector/latest.json?ref=main';

async function read(url) {
    const response = await fetch(url, {
        credentials: 'omit', redirect: 'error', cache: 'no-store',
        referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) throw Error('公开库下载失败 HTTP ' + response.status + ' ' + url);
    return response;
}

async function readApiIndex() {
    let response;
    try {
        response = await fetch(apiLatest, {
            credentials: 'omit', redirect: 'error', cache: 'no-store',
            referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000)
        });
    } catch {
        return null;
    }
    if (response.status === 403 || response.status === 429) return null;
    if (!response.ok) return null;
    const body = await response.json();
    if (!body || body.encoding !== 'base64' || typeof body.content !== 'string') {
        throw Error('公开库 API 清单格式异常');
    }
    const envelope = JSON.parse(Buffer.from(body.content.replace(/\s+/g, ''), 'base64').toString('utf8'));
    return verifyIndex(envelope);
}

async function loadPublicMaterial() {
    // 两个 Raw 地址可能命中不同边缘缓存。正式构建要求两份 Raw 响应都可验证，
    // 同时补充同一公开库的匿名 GitHub API 清单（若返回则同样严格验签，遇限流则降级）。
    const file = 'latest.json?t=' + Date.now();
    const [raw1, raw2, apiIndex] = await Promise.all([
        read(base + file).then(r => r.json()).then(verifyIndex),
        read(repo + 'main/selector/' + file).then(r => r.json()).then(verifyIndex),
        readApiIndex()
    ]);
    const indices = [raw1, raw2].concat(apiIndex ? [apiIndex] : []);
    const [index, ...rest] = indices.sort((a, b) => b.release - a.release);
    checkVersion(index, ...rest);
    for (const other of rest) {
        if (index.release === other.release && (index.blob !== other.blob || index.rows !== other.rows))
            throw Error('同版本配单元数据冲突');
    }
    if (!/^[0-9a-f]{40}$/.test(index.blob)) throw Error('清单缺少有效的 Git blob ID');

    const response = await read(base + 'r' + index.release + '/catalog.json.gz');
    const packed = Buffer.from(await response.arrayBuffer());
    // Git blob ID 标识压缩文件。内容完整性另由签名清单中的 SHA-256 校验。
    const blob = createHash('sha1').update('blob ' + packed.length + '\0').update(packed).digest('hex');
    if (blob !== index.blob) throw Error('配单压缩文件与签名清单的 Git blob ID 不一致');
    const raw = gunzipSync(packed, { maxOutputLength: 64 * 1024 * 1024 });
    const { rows, cam, release } = await decodeCatalog(Uint8Array.from(raw).buffer, index);
    validateTables(rows, cam);
    console.log('公开配单 R%d，%d 条，SHA-256 %s', release, rows.length - 1, index.sha256);
    // 空私库配置让数据管理继续使用网页内置的公开更新入口。
    return { rows, cam, config: { release, endpoint: '', publicKey: '', updatedAt: '' } };
}

function block(html, id) {
    const match = html.match(new RegExp('<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</script>'));
    if (!match) throw Error('HTML 缺少数据块 ' + id);
    return JSON.parse(match[1]);
}

function verifyOutput(cn, en, material) {
    for (const [id, expected] of [['csv-json-data', material.rows], ['cam-data-raw', material.cam],
        ['material-config', material.config]]) {
        if (!isDeepStrictEqual(block(cn, id), expected)) throw Error('中文 HTML 回读不一致 ' + id);
    }
    if (!cn.includes('var __INJECTED_VERSION__ = "R' + material.config.release + '";') ||
        !cn.includes('id="hk-remote-dlg"') || !cn.includes('hik-public-catalog-applied'))
        throw Error('中文 HTML 版本或公开更新入口异常');
    if (block(en, 'csv-json-data').length < 2 || /id="material-(config|updater)"/.test(en))
        throw Error('英文 HTML 数据或更新入口异常');
}

async function main() {
    const material = await loadPublicMaterial();
    const dir = path.resolve(__dirname, '../dist/public-html');
    fs.mkdirSync(dir, { recursive: true });
    const cn = path.join(dir, 'Hikrobot_选型工具_V2.4.html');
    const en = path.join(dir, 'Hikrobot_Selection_Tool_V2.2.html');
    require('../build').build(material, cn, en);
    verifyOutput(fs.readFileSync(cn, 'utf8'), fs.readFileSync(en, 'utf8'), material);
    const { release } = material.config;
    console.log('HTML 回读通过 R' + release);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'release=' + release + '\n');
}

if (require.main === module) main().catch(error => {
    console.error('正式构建失败', error);
    process.exitCode = 1;
});

module.exports = { loadPublicMaterial, verifyOutput };
