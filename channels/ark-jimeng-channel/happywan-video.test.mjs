import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {normalizeHappyWan,frameRateFailure} from './happywan-video.mjs';
import {cliProtocol} from './drivers.mjs';

test('preserve original and compressed packets at the 24 fps boundary',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'wan-rate-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const rate of ['1000000/41667','24','24000/1001','30']){
  const src=path.join(dir,rate.replace('/','-')+'.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=64x64:rate='+rate,'-f','lavfi','-i','sine','-t','4.04','-c:v','libx264','-video_track_timescale',rate==='1000000/41667'?'1000000':'24000','-c:a','aac',src]);
  const original=await fs.readFile(src);
  const dst=await normalizeHappyWan(src);
  if(rate!=='1000000/41667'){assert.equal(dst,src);continue;}
  assert.notEqual(src,dst);
  assert.deepEqual(await fs.readFile(src),original);
  const hash=file=>execFileSync('ffmpeg',['-v','error','-i',file,'-map','0','-c','copy','-f','streamhash','-']).toString().replace(/^#tb .*$/gm,'');
  assert.equal(hash(src),hash(dst));
 }
 await assert.rejects(normalizeHappyWan(path.join(dir,'missing.mp4')),{code:'cli_video_normalization_failed'});
});

test('observe only the original run and expose a structured frame rate diagnosis',async()=>{
 const message='第2个参考素材（视频）帧率不符合模型规范（需 24-60 fps），请调整后重新上传。';
 assert.equal(frameRateFailure(message+' private'),undefined);
 const cli=cliProtocol({verifyAccount:async()=>{},command:async args=>{
  assert.ok(args.includes('--no-canvas'));
  return {status:'success',data:{run_id:'r',thread_id:'t',status:'failed',error_message:message}};
 }});
 const result=await cli.observe({runId:'r',threadId:'t'},{model:'happywan'});
 assert.equal(result.errorCode,'cli_original_failed');
 assert.deepEqual(result.metadata.failure,{code:'reference_video_frame_rate',referenceIndex:2,minFps:24,maxFps:60});
});
