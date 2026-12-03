import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ChannelError} from './channel.mjs';

const required=['runtime/canvas.cjs','runtime/edit.cjs','runtime/xyq-canvas-command-runtime.cjs'];
export async function verifyCLIInstallation(executable,digest,runtimeDigests={}) {
 const root=path.dirname(executable);
 if(!path.isAbsolute(executable)||!/^[a-f0-9]{64}$/.test(digest)||!runtimeDigests||typeof runtimeDigests!=='object'||Array.isArray(runtimeDigests))throw new ChannelError('invalid_cli_binding');
 for(const [file,expected] of [[path.basename(executable),digest],...required.map(name=>[name,undefined]),...Object.entries(runtimeDigests)]) {
  if(!/^(?:[A-Za-z0-9_.-]+|runtime\/[A-Za-z0-9_.-]+)$/.test(file)||expected!==undefined&&!/^[a-f0-9]{64}$/.test(expected))throw new ChannelError('invalid_cli_binding');
  const target=path.join(root,file);
  let bytes;
  try {
   if(!(await fs.lstat(target)).isFile()||path.resolve(await fs.realpath(target)).toLowerCase()!==path.resolve(target).toLowerCase())throw Error('unsafe');
   bytes=await fs.readFile(target);
  } catch {throw new ChannelError('cli_installation_incomplete');}
  if(expected&&createHash('sha256').update(bytes).digest('hex')!==expected)throw new ChannelError('cli_binary_changed');
 }
}
