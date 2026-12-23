'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const { validateRows } = require('./validate-data');

function decode(value) {
    if (typeof value !== 'string' || !value || Buffer.from(value, 'base64').toString('base64') !== value)
        throw Error('签名或公钥不是标准 Base64');
    return Buffer.from(value, 'base64');
}

function validateCatalog({ channel, schema, release, rows, cam, updatedAt }) {
    if (channel !== 'github' || schema !== 1 || !Number.isSafeInteger(release) || release < 1 ||
        (updatedAt !== undefined && typeof updatedAt !== 'string'))
        throw Error('物料包渠道、格式或版本无效');
    validateTables(rows, cam);
}

function validateTables(rows, cam) {
    if (!Array.isArray(rows) || rows.length < 2 ||
        !rows.every(row => Array.isArray(row) && row.length === rows[0].length &&
            row.every(cell => typeof cell === 'string')) ||
        !['数据类型', '分类', '型号', '版本', '物料编码'].every(name => rows[0].includes(name)) ||
        new Set(rows[0]).size !== rows[0].length || validateRows(rows).errors.length)
        throw Error('物料包 rows 校验失败');

    // 与服务端 catalog.build 相同，每个分类、型号、版本只索引第一条记录。
    const expected = Object.create(null);
    const fields = { res: '分辨率', pixel: '像元', mount: '镜头接口', sensor: 'Sensor型号', bf: '法兰后焦' };
    const header = rows[0];
    for (const row of rows.slice(1)) {
        const get = name => row[header.indexOf(name)] ?? '';
        if (get('数据类型') !== '相机') continue;
        if (['分类', '型号', '版本'].some(name => Object.hasOwn(Object.prototype, get(name))))
            throw Error('物料包相机索引名称无效');
        const category = expected[get('分类')] ??= { models: Object.create(null) };
        const model = category.models[get('型号')] ??= { versions: Object.create(null) };
        model.versions[get('版本')] ??= Object.fromEntries(
            Object.entries(fields).map(([key, name]) => [key, get(name).trim()]));
    }
    if (!Object.keys(expected).length ||
        !require('node:util').isDeepStrictEqual(JSON.parse(JSON.stringify(expected)), cam))
        throw Error('物料包 cam 与 rows 不一致');
}

function loadMaterial(env = process.env) {
    const { MATERIAL_PACKAGE: file, MATERIAL_PUBLIC_KEY: publicKey, MATERIAL_ENDPOINT: endpoint } = env;
    const readHeader = env.MATERIAL_READ_HEADER;
    if ([file, publicKey, endpoint, readHeader].every(v => v === undefined)) return null;
    if (!file || !publicKey || !endpoint) throw Error('本地签名包构建须同时设置 MATERIAL_PACKAGE、MATERIAL_PUBLIC_KEY 和 MATERIAL_ENDPOINT');
    const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
    if (!url) throw Error('更新地址无效');
    if (readHeader && (!/^[a-f0-9]{64}$/.test(readHeader) ||
        endpoint !== url.origin + '/selector-updates/v1'))
        throw Error('客户端只读值或专用端点无效');
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
        throw Error('更新地址须使用 HTTPS 且不含凭据、查询或片段');

    const bytes = fs.readFileSync(file);
    const json = bytes[0] === 31 && bytes[1] === 139
        ? gunzipSync(bytes, { maxOutputLength: 64 * 1024 * 1024 }) : bytes;
    const { payload, signature } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
    const key = crypto.createPublicKey({ key: decode(publicKey), type: 'spki', format: 'der' });
    const sig = decode(signature);
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails.namedCurve !== 'prime256v1' ||
        key.export({ type: 'spki', format: 'der' }).toString('base64') !== publicKey ||
        typeof payload !== 'string' || sig.length !== 64 ||
        !crypto.verify('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' }, sig))
        throw Error('物料包签名无效');
    const data = JSON.parse(payload);
    validateCatalog(data);
    return { rows: data.rows, cam: data.cam, config: {
        release: data.release, endpoint, publicKey, ...(readHeader ? { readHeader } : {}), updatedAt: data.updatedAt || new Date().toISOString()
    } };
}

module.exports = { loadMaterial, validateTables };
