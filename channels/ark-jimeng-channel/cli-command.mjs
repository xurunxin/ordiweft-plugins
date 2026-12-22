import {spawn,execFile} from 'node:child_process';
import path from 'node:path';

// A CLI can spawn a canvas runtime. Terminate the owned tree before releasing
// local execution capacity; killing only the wrapper can leave that runtime alive.
export function runCLICommand(executable,args,options={},timeoutMS=60000){
 return new Promise((resolve,reject)=>{
  const {signal,...spawnOptions}=options;
  if(signal?.aborted){resolve({stdout:'',exitCode:null,timedOut:false,aborted:true});return;}
  const child=spawn(executable,args,{...spawnOptions,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
  const chunks=[];let size=0,stopping=false,stopError,termination=Promise.resolve();
  const stop=()=>{
   if(stopping||!child.pid)return;stopping=true;
   if(process.platform==='win32')termination=new Promise(done=>execFile(path.join(process.env.SystemRoot??'C:/Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true},error=>{if(error)stopError=error;done();}));
   else try{process.kill(-child.pid,'SIGKILL')}catch(error){stopError=error;}
  };
  const onAbort=()=>stop();
  if(signal)signal.addEventListener('abort',onAbort,{once:true});
  const cleanup=()=>{if(signal)signal.removeEventListener('abort',onAbort);};
  let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;stop();},timeoutMS);
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size>2<<20){stop();return}chunks.push(chunk);});
  child.stderr.on('data',chunk=>{size+=chunk.length;if(size>2<<20)stop();});
  child.once('error',error=>{clearTimeout(timer);cleanup();reject(error);});
  child.once('close',async code=>{clearTimeout(timer);cleanup();await termination;if(stopError){reject(Error('cli_process_exit_unconfirmed'));return}resolve({stdout:Buffer.concat(chunks).toString('utf8'),exitCode:code,timedOut});});
 });
}
