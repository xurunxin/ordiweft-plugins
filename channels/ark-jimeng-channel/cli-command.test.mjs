import {readFileSync} from 'node:fs';
import test from 'node:test';import assert from 'node:assert/strict';import {runCLICommand} from './cli-command.mjs';
test('CLI timeout terminates its owned canvas-runtime descendant before returning the execution slot',async()=>{
 const script=`const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});console.log(JSON.stringify({pid:child.pid}));setInterval(()=>{},1000);`;
 const result=await runCLICommand(process.execPath,['-e',script],{},700);
 const {pid}=JSON.parse(result.stdout.trim());assert.ok(pid>0);
 if (process.platform === 'linux') {
   // A container init may leave an exited grandchild waiting to be reaped.
   try {
     const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
     assert.equal(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0], 'Z');
   } catch (error) {
     if (error.code !== 'ENOENT') throw error;
   }
 } else {
   assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
 }
});
