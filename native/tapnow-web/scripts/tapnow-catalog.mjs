import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {transformFingerprint} from './tapnow-transform-fingerprint.mjs';
import {publishedEntry} from './tapnow-public-entry.mjs';
const require=createRequire(import.meta.url);
const {parse}=require('@babel/parser');
const generate=n=>({code:code.slice(n.start,n.end)});
async function publicText(raw){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port||!['app.tapnow.ai','fe-assets.tapnow.media'].includes(u.hostname))throw Error('Unexpected public asset origin');const res=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(20000)});if(!res.ok)throw Error('Public asset HTTP '+res.status);const chunks=[];let size=0;for await(const chunk of res.body){size+=chunk.length;if(size>8*1024*1024)throw Error('Public asset too large');chunks.push(chunk)}return Buffer.concat(chunks).toString('utf8')}
let asset,code;
if(process.argv[2]==='--input'){asset=process.argv[4];code=await fs.readFile(process.argv[3],'utf8')}else{
 const html=await publicText('https://app.tapnow.ai/');const entryURL=new URL(publishedEntry(html));const entryCode=await publicText(entryURL.href);const vendor=entryCode.match(/from\s*["'](\.\/vendor-pkg-tap-models-[^"']+\.js)["']/)?.[1]??entryCode.match(/from\s*["'](\.\/vendor-packages-[^"']+\.js)["']/)?.[1];if(!vendor)throw Error('Model configuration module not found');asset=new URL(vendor,entryURL).href;code=await publicText(asset);
}
const ast=parse(code,{sourceType:'module'}),defs=new Map(),cache=new Map(),enums=new Map();
function walk(n,fn){if(!n||typeof n!=='object')return;fn(n);for(const [k,v]of Object.entries(n)){if(['loc','start','end','extra'].includes(k))continue;if(Array.isArray(v))v.forEach(x=>walk(x,fn));else if(v&&typeof v==='object')walk(v,fn)}}
for(const n of ast.program.body)if(n.type==='VariableDeclaration')for(const d of n.declarations)if(d.id.type==='Identifier')defs.set(d.id.name,d.init);
for(const n of ast.program.body)if(n.type==='FunctionDeclaration')defs.set(n.id.name,n);
// TypeScript string enum IIFEs; never execute downloaded code.
function readEnum(name,c){if(!name||c?.type!=='CallExpression'||!['FunctionExpression','ArrowFunctionExpression'].includes(c.callee.type))return;const p=c.callee.params[0]?.name,values={};walk(c.callee.body,x=>{if(x.type==='AssignmentExpression'&&x.left.type==='MemberExpression'&&x.left.object.name===p&&staticString(x.right)!==undefined){const key=x.left.computed?staticString(x.left.property):x.left.property.name;if(key)values[key]=staticString(x.right)}});if(Object.keys(values).length)enums.set(name,values)}
walk(ast,c=>{const arg=c.type==='CallExpression'?c.arguments[0]:undefined;if(arg?.type==='LogicalExpression'&&arg.left.type==='Identifier')readEnum(arg.left.name,c)});
for(const [name,node]of defs)readEnum(name,node);
const active=new Set();
function staticString(n){if(n?.type==='StringLiteral')return n.value;if(n?.type==='TemplateLiteral'&&n.expressions.length===0)return n.quasis[0].value.cooked;return undefined}
// Convert only pure conditional option callbacks to declarative data. No eval/import of website code.
function ruleExpression(n,bindings){if(!n)return undefined;
 if(n.type==='Identifier')return Object.hasOwn(bindings,n.name)?bindings[n.name]:value(n);
 if(n.type==='MemberExpression'){const object=ruleExpression(n.object,bindings),key=n.computed?value(n.property):n.property.name;if(object?.root)return {parameter:key};return object?.[key]}
 if(n.type==='ConditionalExpression'){const test=ruleExpression(n.test,bindings),yes=ruleExpression(n.consequent,bindings),no=ruleExpression(n.alternate,bindings);if(test===undefined||yes===undefined||no===undefined)return undefined;return {if:test,then:yes,else:no}}
 if(n.type==='BinaryExpression'||n.type==='LogicalExpression'){const left=ruleExpression(n.left,bindings),right=ruleExpression(n.right,bindings);if(left===undefined||right===undefined||!['===','!==','>','>=','<','<=','||','&&'].includes(n.operator))return undefined;return {op:n.operator,left,right}}
 if(n.type==='UnaryExpression'&&n.operator==='!'){const x=ruleExpression(n.argument,bindings);return x===undefined?undefined:x&&typeof x==='object'?{op:'!',left:x}:!x}
 if(n.type==='CallExpression'&&n.callee.type==='MemberExpression'&&n.callee.property.name==='filter'){const array=value(n.callee.object),f=n.arguments[0];if(!Array.isArray(array)||f?.type!=='ArrowFunctionExpression')return undefined;const out=[];for(const item of array){const test=ruleExpression(f.body,{...bindings,[f.params[0].name]:item});if(!test||typeof test!=='object'||!['>','>=','<','<='].includes(test.op))return undefined;const a=test.left,b=test.right;if(typeof a!=='number'||typeof b!=='number')return undefined;if(test.op==='>'?a>b:test.op==='>='?a>=b:test.op==='<'?a<b:a<=b)out.push(item)}return out}
 return value(n);
}
function optionRule(node){let f=node;if(f?.type==='Identifier')f=defs.get(f.name);if(!f||!['ArrowFunctionExpression','FunctionExpression','FunctionDeclaration','ObjectMethod'].includes(f.type))return undefined;const bindings={};const param=f.params[0];if(param?.type==='Identifier')bindings[param.name]={root:true};else if(param?.type==='ObjectPattern')for(const p of param.properties)if(p.type==='ObjectProperty')bindings[p.value.name]={parameter:p.key.name};
 if(f.body.type!=='BlockStatement')return ruleExpression(f.body,bindings);
 for(const statement of f.body.body){if(statement.type==='VariableDeclaration'){for(const d of statement.declarations){if(d.id.type!=='Identifier')return undefined;bindings[d.id.name]=ruleExpression(d.init,bindings)}}else if(statement.type==='ReturnStatement')return ruleExpression(statement.argument,bindings);else return undefined}return undefined;
}
function value(n,env={}){if(!n)return undefined;switch(n.type){
case 'StringLiteral':case 'NumericLiteral':case 'BooleanLiteral':return n.value;
case 'TemplateLiteral':return staticString(n);
case 'NullLiteral':return null;
case 'Identifier':if(n.name in env)return env[n.name];if(enums.has(n.name))return enums.get(n.name);if(cache.has(n.name))return cache.get(n.name);if(active.has(n.name))return undefined;active.add(n.name);const r=value(defs.get(n.name),env);active.delete(n.name);cache.set(n.name,r);return r;
case 'UnaryExpression':{const a=value(n.argument,env);if(n.operator==='!'&&a!==undefined)return !a;if(n.operator==='-'&&typeof a==='number')return -a;return undefined}
case 'BinaryExpression':{
 const a=value(n.left,env),b=value(n.right,env);
 if(a===undefined||b===undefined)return undefined;
 if(n.operator==='===')return a===b;
 if(n.operator==='!==')return a!==b;
 if(n.operator==='+'&&typeof a==='number'&&typeof b==='number')return a+b;
 return undefined;
}
case 'LogicalExpression':{
 const a=value(n.left,env);
 if(a===undefined)return undefined;
 if(n.operator==='||')return a||value(n.right,env);
 if(n.operator==='&&')return a&&value(n.right,env);
 return undefined;
}
case 'ConditionalExpression':{
 const test=value(n.test,env);
 return test===undefined?undefined:value(test?n.consequent:n.alternate,env);
}
case 'ArrayExpression':return n.elements.flatMap(e=>e?.type==='SpreadElement'?(value(e.argument,env)??[]):[value(e,env)]);
case 'ObjectExpression':{const o={};for(const p of n.properties){if(p.type==='SpreadElement'){Object.assign(o,value(p.argument,env));continue}if(!['ObjectProperty','ObjectMethod'].includes(p.type))continue;const k=p.computed?value(p.key,env):p.key.name??p.key.value;if(['icon'].includes(k))continue;const expression=p.type==='ObjectMethod'?p:p.value;const v=value(expression,env);if(v!==undefined)o[k]=v;else if(expression.type==='UnaryExpression'&&expression.operator==='void')delete o[k];else if(expression.type.includes('Function')||expression.type==='ObjectMethod'||expression.type==='Identifier'&&defs.get(expression.name)?.type?.includes('Function')){o[k+'Dynamic']=true;const rule=optionRule(expression);if(rule!==undefined)o[k+'Rule']=rule;}}return o}
case 'OptionalMemberExpression':
case 'MemberExpression':{const o=value(n.object,env),k=n.computed?value(n.property,env):n.property.name;return o?.[k]}
case 'OptionalCallExpression':
case 'CallExpression':{
 if(!['MemberExpression','OptionalMemberExpression'].includes(n.callee.type)||n.callee.computed)return undefined;
 const {object,property}=n.callee;
 if(['map','filter'].includes(property.name)){
  const array=value(object,env),f=n.arguments[0];
  if(!Array.isArray(array)||f?.type!=='ArrowFunctionExpression'||f.body.type==='BlockStatement')return undefined;
  const values=array.map((item,index)=>value(f.body,{...env,[f.params[0]?.name]:item,[f.params[1]?.name]:index}));
  if(property.name==='map')return values;
  if(values.every(v=>typeof v==='boolean'))return array.filter((_,index)=>values[index]);
  return undefined;
 }
 if(property.name==='from'&&object.type==='Identifier'&&object.name==='Array'){
  const length=value(n.arguments[0],env)?.length,f=n.arguments[1];
  if(Number.isInteger(length)&&length>=0&&length<=250&&f?.type==='ArrowFunctionExpression'&&f.body.type!=='BlockStatement'){
   const choices=Array.from({length},(_,i)=>value(f.body,{...env,[f.params[0]?.name]:undefined,[f.params[1]?.name]:i}));
   if(choices.every(Number.isFinite))return choices;
  }
 }
 return undefined;
}
default:return undefined;
}}
const models=[];
let imageRoot,videoRoot;
for(const [name,n]of defs){if(n?.type!=='ObjectExpression')continue;const v=value({type:'Identifier',name});if(v?.['nano-banana-flash']?.provider)imageRoot=v;if(v?.['seedance-2.5']?.provider)videoRoot=v;}
if(!imageRoot||!videoRoot)throw Error('Model configuration shape changed');
for(const [type,root]of [['image',imageRoot],['video',videoRoot]])for(const [id,m]of Object.entries(root)){if(m&&typeof m==='object'&&m.model&&m.provider)models.push({id,type,...m})}
const modelIDs=new Set(models.map(m=>m.id)),transformHashes=new Map();
const transformSources={};
for(const [,node]of defs){if(node?.type!=='ObjectExpression')continue;for(const p of node.properties){if(p.type!=='ObjectProperty')continue;const id=p.computed?value(p.key):p.key.name??p.key.value;const fn=p.value?.type==='Identifier'?defs.get(p.value.name):p.value;if(!modelIDs.has(id)||fn?.type!=='FunctionDeclaration')continue;transformHashes.set(id,transformFingerprint(fn,defs,enums));transformSources[id]=generate(fn).code;}}
const auditFlag=process.argv.indexOf('--audit-transforms');if(auditFlag>=0){if(!process.argv[auditFlag+1])throw Error('Audit output path required');const definitions=Object.fromEntries([...defs].filter(([,n])=>n?.type==='FunctionDeclaration'||n?.type==='ObjectExpression').map(([k,n])=>[k,generate(n).code]));await fs.writeFile(process.argv[auditFlag+1],JSON.stringify({asset,transforms:transformSources,definitions},null,2));}
for(const m of models)m.transformHash=transformHashes.get(m.id);
// Use the published English labels, while keeping the exact wire ID and aliases separate.
let labels;
walk(ast,n=>{if(labels||n.type!=='ObjectExpression'||!n.properties.some(p=>(p.key?.name??p.key?.value)==='imageModels'))return;const o=value(n);if(o?.imageModels?.name&&o?.videoModels?.name&&String(o.imageModels.descriptions?.gptImage2).includes('Advanced AI'))labels=o;});
for(const m of models){const display=String(m.name??'').split('.').reduce((o,k)=>o?.[k],labels);if(typeof display==='string')m.displayName=display;}
const objects=[...defs].filter(([,n])=>n?.type==='ObjectExpression').map(([name])=>value({type:'Identifier',name}));
function uniqueTable(predicate,label){const candidates=objects.filter(predicate);const distinct=[...new Map(candidates.map(x=>[JSON.stringify(x),x])).values()];if(distinct.length!==1)throw Error('Ambiguous or missing '+label+' table');return distinct[0]}
const tables={
 O2:uniqueTable(x=>x?.['1K']?.['1:1']==='1024x1024'&&typeof x?.['4K']?.['16:9']==='string','GPT size'),
 SY:uniqueTable(x=>x?.['3:2']==='1536x1024'&&x?.['2:3']==='1024x1536','GPT1 size'),
 hY:uniqueTable(x=>typeof x?.['Auto(4K)']==='string'&&typeof x?.['1:1']==='string','Seedream size'),
 mY:uniqueTable(x=>x?.['1:1']?.width===1024&&x?.['16:9']?.width===1280&&Object.keys(x).length===5,'Flux size'),
 Tr:uniqueTable(x=>typeof x?.['480P']?.['16:9']==='string'&&typeof x?.['720P']?.['1:1']==='string','Wan size'),
};
const output={observedAt:new Date().toISOString(),source:'https://app.tapnow.ai',asset,sha256:createHash('sha256').update(code).digest('hex'),models,tables};
process.stdout.write(JSON.stringify(output,null,2));
