import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ChannelError} from './channel.mjs';

const run=promisify(execFile);
const options={timeout:30000,windowsHide:true,maxBuffer:65536};
const input=['-protocol_whitelist','file','-f','mov'];
async function inspect(file){
 const {stdout}=await run('ffprobe',['-v','error',...input,'-show_entries','stream=codec_type,codec_name,avg_frame_rate,r_frame_rate,nb_frames','-of','json',file],options);
 const {streams}=JSON.parse(stdout);
 const video=streams.find(s=>s.codec_type==='video');
 const [n,d]=video.avg_frame_rate.split('/').map(Number);
 return {fps:n/d,video,signature:JSON.stringify(streams.map(s=>[s.codec_type,s.codec_name,s.nb_frames]))};
}

// 41667 microseconds per frame is just below 24 fps. A 600 Hz track
// represents 24 fps exactly and rounds < 0.5 ticks of drift over 45 s.
export async function normalizeHappyWan(file){
 try{
  const before=await inspect(file);
  if(!(before.fps>=23.9997&&before.fps<24))return file;
  const output=file.replace(/\.(mov|mp4)$/,'.24fps.$1');
  await run('ffmpeg',['-nostdin','-v','error','-n',...input,'-i',file,'-map','0','-c','copy','-video_track_timescale','600',output],options);
  const after=await inspect(output);
  if(after.fps===24&&after.video.r_frame_rate==='24/1'&&before.signature===after.signature)return output;
 }catch{}
 throw new ChannelError('cli_video_normalization_failed');
}

export function frameRateFailure(message){
 const match=typeof message==='string'&&/^第([1-9]\d?)个参考素材（视频）帧率不符合模型规范（需 24-60 fps），请调整后重新上传。$/.exec(message);
 if(match)return {failure:{code:'reference_video_frame_rate',referenceIndex:Number(match[1]),minFps:24,maxFps:60}};
}
