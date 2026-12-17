import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cliDriver} from '../channels/ark-jimeng-channel/drivers.mjs';
import {klingPreviewModel as model} from '../channels/ark-jimeng-channel/contract.mjs';

// No node creation, uploads or submissions. Never print account or wallet data.
const [executable,digest,teamId,seconds='5']=process.argv.slice(2);
const duration=Number(seconds);
if(!executable||!digest||!teamId||!Number.isInteger(duration)||duration<3||duration>45)
 throw Error('Usage: node scripts/quote-jimeng-kling.mjs <absolute-executable> <sha256> <team-id> [seconds]');
const stateRoot=await mkdtemp(join(tmpdir(),'jimeng-kling-quote-'));
try{
 const cli=await cliDriver({executable,digest,teamId,stateRoot});
 for(const resolution of ['480p','1080p']){
  const r={model,prompt:'报价核对',parameters:{duration,resolution,ratio:'16:9'}};
  const result={model,resolution,duration,known:false};
  try{
   await cli.supports(r,{explain:true});
   const q=await cli.quote(r);
   if(q.known)Object.assign(result,{known:true,providerModel:q.binding.model,credits:q.estimatedCredits,
    creditsPerSecond:q.estimatedCredits/duration,observedAt:q.observedAt,expiresAt:q.expiresAt});
   else result.reason='cli_quote_unavailable';
  }catch(error){result.reason=error.code??'cli_probe_failed';}
  console.log(JSON.stringify(result));
  if(!result.known)process.exitCode=2;
 }
}finally{await rm(stateRoot,{recursive:true,force:true});}
