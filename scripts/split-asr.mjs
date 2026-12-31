// Source-only conversion. Refuse overwrites and changes to the reviewed input.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const path = 'plugins/ordiweft-migrations/minimax-api/1.0.0/source';
const source = join(root,path);
const id = 'minimax-asr', version = '1.0.0', model = 'asr-1.0';
const dest = join(process.argv[2],id,version,'source');
const sha = data => createHash('sha256').update(data).digest('hex');
const dump = data => JSON.stringify(data,null,2)+'\n';
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v==='object' ?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])) : v;
const read = name => readFileSync(join(source,name));
const release = JSON.parse(read('release.json'));
const inventory = release.files;
function original(name) {
  const data = read(name);
  if(sha(data)!==inventory.find(item=>item.path===name)?.sha256) throw Error('source changed');
  return data;
}
mkdirSync(dirname(dest),{recursive:true});
mkdirSync(dest);
release.files=[];
function save(path,value) {
  const bytes=Buffer.isBuffer(value)?value:Buffer.from(typeof value==='string'?value:dump(value));
  mkdirSync(dirname(join(dest,path)),{recursive:true});
  writeFileSync(join(dest,path),bytes,{flag:'wx'});
  release.files.push({path,sha256:sha(bytes),bytes:bytes.length});
}
release.packageId='ordiweft-migrations/'+id;
release.contributions=[{id,kind:'provider'}];
release.channelAccounts={subscription:'',slots:[{purpose:id,label:'MiniMax ASR',scope:'仅用于语音转写，使用独立订阅凭据'}]};
release.gatewayMappings={[model]:{...release.gatewayMappings[model],channelId:id+'/api'}};
const g=release.generation;
Object.assign(g,{id,name:'MiniMax ASR',nodes:[],models:g.models.filter(m=>m.id===model)});
const required=release.compatibility.channel;
required.capabilities=required.capabilities.filter(c=>!['channel.voice-scope','channel.audio-reference'].includes(c.id));
required.capabilities.find(c=>c.id==='channel.provider-minimax-api').id='channel.provider-'+id;
const connection=JSON.parse(original('fixtures/connection.json'));
connection.negotiation.required=required;
for(const [name,op] of Object.entries(connection.operations)){
  if(!op.jsonPolicy)continue;
  const file='fixtures/policies/'+name+'.json';
  const policy=JSON.parse(original(file));
  policy.models={[model]:model};
  delete policy.body.voices;
  for(const [k,v] of Object.entries(policy.body.parameters)){
    if(v?.$host==='parameter' && !Object.hasOwn(g.models[0].fields,v.name)) delete policy.body.parameters[k];
  }
  const order=['version','models','body','modelPointer','countPointer','singleOutput','queryOnly'];
  op.jsonPolicy.digest=sha(JSON.stringify(Object.fromEntries(order.filter(k=>k in policy).map(k=>[k,sorted(policy[k])]))));
  save(file,policy);
}
save('fixtures/connection.json',connection);
save('fixtures/connection.template.json',connection);
const fixture=JSON.parse(original('fixtures/verification.json'));
fixture.generation.provider=id;
const offer={version:1,implementationVersion:version,capabilities:required.capabilities};
for(const item of fixture.exchanges)if(item.channelProbe)item.body=Buffer.from(JSON.stringify({...offer,profile:sha(JSON.stringify(sorted(offer)))})).toString('base64');
save('fixtures/verification.json',fixture);
for(const name of ['LICENSE','host.mjs','preflight.mjs'])save(name,original(name));
save('NOTICE','MiniMax ASR from '+path+'\n\n'+original('NOTICE'));
save('package.json',{...JSON.parse(original('package.json')),name:'@'+release.packageId});
save('adapter.mjs',original('adapter.mjs').toString().replace(/const models = \{[\s\S]+?\};/,'const models = {"asr-1.0":"speech.transcribe"};').replaceAll('minimax-api',id));
save('response.mjs',original('response.mjs').toString().replaceAll('minimax-api',id));
save('README.md','# MiniMax ASR\n\n仅供管理员选择语音转写后端。单独配置 CHANNEL_URL、CHANNEL_TOKEN 和 minimax-asr 授权。不得与生成服务共用密钥或任务目录。未知结果只查原回执。\n');
release.files.sort((a,b)=>a.path<b.path?-1:1);
writeFileSync(join(dest,'release.json'),dump(release),{flag:'wx'});
const recipe=JSON.parse(read('../recipe.json'));
recipe.packageId=release.packageId;
Object.assign(recipe.source,{path,commit:'8dd2020b9900e48ba3fe3de1095a007452d13380'});
recipe.conversion={generatorSHA256:sha(readFileSync(fileURLToPath(import.meta.url))),declarationsSHA256:sha(JSON.stringify(sorted(release.gatewayMappings)))};
writeFileSync(join(dest,'../recipe.json'),dump(recipe),{flag:'wx'});
