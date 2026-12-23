'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const { iconFiles } = require('./scripts/icons.cjs');
const supplied=process.argv[3]&&path.resolve(process.argv[3]);
process.chdir(__dirname);
const cmd=process.argv[2]||'test',config='.local-target';
const getTarget=()=>fs.existsSync(config)?fs.readFileSync(config,'utf8').trim():path.resolve('BrickCart');
const files=()=>fs.readdirSync('src').filter(x=>!x.startsWith('.')).sort();
const icons = iconFiles();
function digest(){
 const hash=crypto.createHash('sha256');
 for (const [name, data] of icons) {
   hash.update(name).update(data);
 }
 for(const name of files()){
   if(!fs.lstatSync('src/'+name).isFile()||!/^[-a-zA-Z0-9_.\u4e00-\u9fff]+$/.test(name))throw Error('src 只支持单层普通文件');
   hash.update(name+'\0').update(fs.readFileSync('src/'+name)).update('\0');
 }
 return hash.digest('hex').slice(0,16);
}
function run(args){
 execFileSync(process.execPath,args,{stdio:'inherit',timeout:25000});
}
function test(){
 const version=digest();
 JSON.parse(fs.readFileSync('src/manifest.json','utf8'));
 for(const name of files().filter(x=>x.endsWith('.js')))run(['--check','src/'+name]);
 for(const file of fs.readdirSync('tests').filter(x=>x.endsWith('.cjs')&&x!=='fixture-xml.cjs').sort())run(['tests/'+file]);
 if(version!==digest())throw Error('测试中源码发生变化，请重试');
 return version;
}
function validate(dir){
 if(!fs.existsSync(dir))throw Error('目录不存在');
 if(!fs.lstatSync(dir).isDirectory()||path.resolve(dir)===path.resolve('src'))throw Error('请指定旧插件目录');
 const {name}=JSON.parse(fs.readFileSync('src/manifest.json','utf8'));
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
 if(typeof name!=='string'||!name.trim()||manifest.name!==name||manifest.manifest_version!==3||
 !['index.html','app.js','open.js'].every(file=>fs.lstatSync(path.join(dir,file),{throwIfNoEntry:false})?.isFile()))
   throw Error('未识别为 BrickCart，请检查所选的目录');
}
function atomic(dest,contents){
 const temp=dest+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
 try{fs.writeFileSync(temp,contents,{flag:'wx',mode:0o600});fs.renameSync(temp,dest)}
 finally{fs.rmSync(temp,{force:true})}
}
function build(dir=getTarget()){
 const revision=test();
 const standard=dir===path.resolve('BrickCart');
 if(standard&&!fs.existsSync(dir))fs.mkdirSync(dir);
 if(!standard||fs.readdirSync(dir).length)validate(dir);
 const entries=files().map(name=>[name,fs.readFileSync('src/'+name)]);
 entries.push(...icons);
 if(revision!==digest())throw Error('源码已更新，重试');
 entries.push(['revision.js',Buffer.from("globalThis.brickRevision='"+revision+"';\n")]);
 // Publish the marker last, after every runtime file is in place.
 entries.push(['local.json',Buffer.from(JSON.stringify({revision}))]);
 const rollback=[];
 try{
  // Only retire the exact XML shipped with earlier builds. Leave custom files intact.
  const sample=path.join(dir,'arm.xml');
  if(fs.lstatSync(sample,{throwIfNoEntry:false})?.isFile()){
   const prev=fs.readFileSync(sample);
   if(crypto.createHash('sha256').update(prev).digest('hex')==='4bf77108f1508aa98f32c75cee1af9c5aa7e82793a14e81a0c95e8da32ed5e5c'){
    fs.unlinkSync(sample);rollback.push([sample,prev]);
   }
  }
  for(const [name,data] of entries){
   const target=path.join(dir,name);
   if(fs.existsSync(target)&&!fs.lstatSync(target).isFile())throw Error('目标不是普通文件');
   const prev=fs.existsSync(target)?fs.readFileSync(target):null;
   if(prev&&prev.equals(data))continue;
   atomic(target,data);rollback.push([target,prev]);
  }
 }catch(e){
   for(const [target,prev] of rollback.reverse())prev===null?fs.rmSync(target,{force:true}):atomic(target,prev);
   throw e;
 }
 console.log('构建通过',revision,dir);
 return revision;
}
function link(){
 if(!supplied)throw Error('用 node dev.cjs link "原 BrickCart 目录"');
 const target=fs.realpathSync(supplied);
 validate(target);
 if(target===__dirname||target===path.resolve('src')||target.startsWith(path.resolve('backup')+path.sep))throw Error('请选择原插件路径');
 const dest=path.resolve('backup',String(Date.now()));
 fs.mkdirSync(dest,{recursive:true});
 for(const name of [...files(), ...icons.map(([name]) => name), 'local.json','revision.js','arm.xml']){
  const src=path.join(target,name);
  if(fs.existsSync(src)&&fs.lstatSync(src).isFile())fs.copyFileSync(src,path.join(dest,name));
 }
 console.log('原文件备份',dest);
 build(target);atomic(config,target);
 console.log('已关联。首次请在 chrome://extensions/ 重新加载，随后打开清单。');
}
function probe(test){
 const dir=getTarget(),revision=build(dir),dest=path.join(dir,'local.json');
 const token=crypto.randomBytes(24).toString('hex');
 const end=()=>{
  clearTimeout(timer);
  if(fs.existsSync(dest)&&JSON.parse(fs.readFileSync(dest,'utf8')).token===token)atomic(dest,JSON.stringify({revision}));
  server.close();
 };
 // A short-lived, loopback-only result receiver. It cannot issue browser commands.
 const server=http.createServer((req,res)=>{
  const origin=req.headers.origin||'';
  if(req.url!=='/'+token||!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)){res.writeHead(403).end();return}
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Methods','POST');
  res.setHeader('Access-Control-Allow-Headers','content-type');
  if(req.method==='OPTIONS'){res.writeHead(204).end();return}
  if(req.method!=='POST'){res.writeHead(405).end();return}
  let body='';
  req.on('data',c=>{body+=c;if(body.length>1024)req.destroy()});
  req.on('end',()=>{
   let data;try{data=JSON.parse(body)}catch{res.writeHead(400).end();return}
   if(data?.revision!==revision||typeof data.ok!=='boolean'||!['panel','busy','read','quantity','search','done'].includes(data.stage)){
     res.writeHead(400).end();return;
   }
   console.log('浏览器结果',JSON.stringify({ok:data.ok,stage:data.stage,count:Number.isInteger(data.count)?data.count:undefined,observed:Number.isInteger(data.observed)?data.observed:undefined,revision}));
   process.exitCode=data.ok?0:1;res.writeHead(204).end();end();
  });
 });
 const timer=setTimeout(()=>{process.exitCode=1;console.error('未收到回执，请打开清单查看底部状态，并检查浏览器是否允许本机回执。');end()},test==='live'?155000:65000);
 server.listen(0,'127.0.0.1',()=>{
  atomic(dest,JSON.stringify({revision,test,port:server.address().port,token,time:Date.now()}));
  console.log('请保持插件清单打开，等待浏览器返回结果。');
 });
}
function watch(){
 let last=build(),pending='';
 console.log('监听 src。按 Ctrl+C 停止。');
 setInterval(()=>{
  try{
   const id=digest();
   if(id===last){pending='';return}
   if(id!==pending){pending=id;return}
   last=id;pending='';build();
  }catch(e){console.error('未发布',e.message)}
 },1000);
}
try{
 switch(cmd){
  case 'test':console.log('本地测试通过',test());break;
  case 'update':build();break;
  case 'watch':watch();break;
  case 'link':link();break;
  case 'check':case 'live':probe(cmd);break;
  default:throw Error('可用命令 test / update / watch / link / check / live');
 }
}catch(e){console.error(e.message);process.exitCode=1}
