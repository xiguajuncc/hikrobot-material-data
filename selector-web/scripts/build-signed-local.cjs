'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {loadMaterial} = require('./material-package');
const root = path.resolve(__dirname, '..');
const file = path.resolve(process.argv[2] || path.join(os.homedir(),'Downloads','Hikrobot-GitHub.json'));
if (!fs.existsSync(file)) throw Error('请提供发布中心下载的 Hikrobot-GitHub.json 或 latest.json.gz');
const env = {...process.env, MATERIAL_PACKAGE:file,
  MATERIAL_PUBLIC_KEY:'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEOUGoJJiw9FrQaMJeU7QIFAejs6vSYsckXAE8Bhj4HDA44M7pdKm6DzbVL5pn8ZpnbRwU8N+utbTpnNoeYWeyqg==',
  MATERIAL_ENDPOINT:'https://www.u3024146.nyat.app:15752/selector-updates/v1'};
const dir = path.join(root,'dist','html');
fs.mkdirSync(dir,{recursive:true});
const temp = fs.mkdtempSync(path.join(dir,'.verify-'));
try {
  env.MATERIAL_PACKAGE = path.join(temp,'package');
  fs.copyFileSync(file,env.MATERIAL_PACKAGE);
  const {config,rows,cam}=loadMaterial(env);
  const name = 'Hikrobot_选型工具_V2.4_R'+config.release+(config.readHeader?'_联网':'_离线')+'.html';
  const cn = path.join(temp,name);
  const result = spawnSync(process.execPath,['build.js',cn,path.join(temp,'en.html')],{cwd:root,env,stdio:'inherit'});
  if (result.status!==0) throw Error('构建失败');
  const html=fs.readFileSync(cn,'utf8');
  for (const [id,expected] of [['csv-json-data',rows],['cam-data-raw',cam]]) {
    const block=html.match(new RegExp('<script[^>]*id="'+id+'"[^>]*>([\\s\\S]*?)</script>'));
    if(!block || JSON.stringify(JSON.parse(block[1]))!==JSON.stringify(expected)) throw Error('内嵌数据回读失败 '+id);
  }
  fs.copyFileSync(cn,path.join(dir,name),fs.constants.COPYFILE_EXCL);
  console.log(name,rows.length-1,'条物料',config.readHeader?'联网配置已嵌入，须联调':'支持手动导入签名包');
} finally {fs.rmSync(temp,{recursive:true,force:true});}
