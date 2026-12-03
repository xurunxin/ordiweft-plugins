import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {verifyCLIInstallation} from './cli-installation.mjs';

test('an executable-only CLI deployment fails before account or generation commands; complete pinned runtime is required',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-install-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const executable=path.join(root,'jimeng.exe'),digest=createHash('sha256').update('fixture').digest('hex');
 await fs.writeFile(executable,'fixture');
 await assert.rejects(verifyCLIInstallation(executable,digest),/cli_installation_incomplete/);
 await fs.mkdir(path.join(root,'runtime'));
 const runtimeDigests={};
 for(const name of ['canvas.cjs','edit.cjs','xyq-canvas-command-runtime.cjs']){
  await fs.writeFile(path.join(root,'runtime',name),'fixture');runtimeDigests['runtime/'+name]=digest;
 }
 await verifyCLIInstallation(executable,digest,runtimeDigests);
 await fs.writeFile(path.join(root,'runtime','canvas.cjs'),'changed');
 await assert.rejects(verifyCLIInstallation(executable,digest,runtimeDigests),/cli_binary_changed/);
 await assert.rejects(verifyCLIInstallation(executable,digest,{'runtime/../escape':digest}),/invalid_cli_binding/);
});
