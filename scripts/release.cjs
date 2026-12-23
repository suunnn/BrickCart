'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {createZip,verifyZip}=require('./zip.cjs');
const { iconFiles } = require('./icons.cjs');

const root=path.resolve(__dirname,'..');
const src=path.join(root,'src');
const dist=path.join(root,'dist');
const files=[
  'manifest.json','index.html','open.js','app.js','batch.js','catalog.js',
  'core.js','page.js','style.css','manual.html','manual.css','LICENSE'
].sort();
const devBlock=/<!-- dev-only -->[\s\S]*?<!-- \/dev-only -->|\/\* dev-only \*\/[\s\S]*?\/\* \/dev-only \*\//g;
const devTraces=['dev-only','dev.js','revision.js','local.json','devpanel','devState',
  'brickRevision','brickReady','devReturn','lastDevTest','127.0.0.1',
  'chrome.runtime.reload','淘宝预演（不加购）','本地开发'];

function checkedVersion(version,packageVersion,tag){
  if(typeof version!=='string'||!/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(version))
    throw Error('版本号应为三段数字，例如 1.0.0');
  const parts=version.split('.').map(Number);
  if(!parts.some(Boolean)||Math.max(...parts)>65535||version!==packageVersion)
    throw Error('请核对 Chrome 版本范围及 package.json 与 manifest.json 的版本');
  if(tag!==undefined&&tag!=='v'+version)throw Error('发布标签须为 v'+version);
  return version;
}

function publicFile(name){
  const file=path.join(name==='LICENSE'?root:src,name);
  if(!fs.lstatSync(file).isFile())throw Error('需要普通文件 '+name);
  const text=fs.readFileSync(file,'utf8').replace(/\r\n?/g,'\n').replace(devBlock,'');
  const trace=devTraces.find(marker=>text.includes(marker));
  if(trace)throw Error(name+' 仍含开发内容 '+trace);
  return Buffer.from(text);
}

function build(tag){
  const entries=new Map(files.map(name=>[name,publicFile(name)]));
  for (const [name, png] of iconFiles()) {
    entries.set(name, png);
  }
  const manifest=JSON.parse(entries.get('manifest.json').toString());
  const version=checkedVersion(manifest.version,require('../package.json').version,tag);
  if(fs.lstatSync(dist,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('dist 不能是符号链接');
  fs.mkdirSync(dist,{recursive:true});
  const temp=fs.mkdtempSync(path.join(dist,'.build-'));
  try{
    const name='BrickCart-v'+version+'.zip';
    const archive=path.join(temp,name);
    fs.writeFileSync(archive,createZip(entries));
    const zip=fs.readFileSync(archive);
    const unpacked=path.join(temp,'unpacked');
    fs.mkdirSync(unpacked);
    for(const [file,data] of verifyZip(zip,entries))fs.writeFileSync(path.join(unpacked,file),data);
    execFileSync(process.execPath,[path.join(root,'tests/release-smoke.js'),unpacked],{stdio:'inherit',timeout:25000});
    const digest=createHash('sha256').update(zip).digest('hex');
    fs.writeFileSync(archive+'.sha256',digest+'  '+name+'\n');
    for(const output of [name,name+'.sha256']){
      const target=path.join(dist,output);
      fs.renameSync(path.join(temp,output),target);
      console.log(target);
    }
  }finally{
    fs.rmSync(temp,{recursive:true,force:true});
  }
}

if(require.main===module){
  const args=process.argv.slice(2);
  try{
    if(args.length&&(args.length!==2||args[0]!=='--tag'))throw Error('用法 node scripts/release.cjs [--tag v1.0.0]');
    build(args[1]);
  }catch(error){
    console.error(error.message);
    process.exitCode=1;
  }
}

module.exports={checkedVersion};
