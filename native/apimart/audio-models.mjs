// SPDX-License-Identifier: Apache-2.0
import { add, decimal, flag, generationMode, line, number, options, ref, sunoVersions, sunoModelVersions, sunoCustomModelID } from './definitions.mjs'

const flowPrompt = {required:false,label:'音乐风格',placeholder:'描述曲风、乐器与氛围，也可在歌词栏直接填写歌词'}
const flowFields = {
  lyrics:line(5000,{placement:'body',section:'common',control:'textarea',label:'歌词'}),title:line(120),
  bpm:number(1,undefined,120,{label:'速度（BPM）',section:'common'}),length:number(1,240,60,{section:'common',label:'时长（秒）',control:'duration'}),
  seed:line(32),
}
add('music','flowmusic',flowFields,[],{...generationMode('text','Lyria 3 Pro'),name:'Flow Music',promptKey:'sound_prompt',optionalPrompt:true,prompt:flowPrompt,action:'generate',usage:'填写风格提示词或歌词。'})
add('music','flowmusic-lyria-3.5',flowFields,[],{
  upstream:'flowmusic',...generationMode('text','Lyria 3.5',{manualOnly:true}),name:'Flow Music · Lyria 3.5',promptKey:'sound_prompt',optionalPrompt:true,prompt:flowPrompt,
  fixed:{version:'lyria-3.5'},action:'generate-lyria-3.5',usage:'填写风格提示词或歌词。',
})
add('music','flowmusic-lyria-4',{...flowFields,length:{...flowFields.length,maximum:300}},[],{
  upstream:'flowmusic',...generationMode('text','Lyria 4 · 最长 5 分钟',{manualOnly:true}),name:'Flow Music · Lyria 4',
  promptKey:'sound_prompt',optionalPrompt:true,prompt:flowPrompt,fixed:{version:'lyria-4'},action:'generate-lyria-4',usage:'填写风格描述或歌词。生成后可选中音轨续写、改编或替换片段。',
})
add('music','flowmusic-lyrics',{},[],{
  upstream:'flowmusic',...generationMode('text','生成歌词',{manualOnly:true}),name:'Flow Music · 生成歌词',
  endpoint:'/v1/music/generations/lyricsFlowMusic',action:'lyrics',outputKinds:['text'],maxPrompt:3000,
  prompt:{required:true,label:'歌词创意',placeholder:'描述主题、语言、情绪和段落结构',maxLength:3000},
  usage:'生成后可复制歌词，填入 Lyria 的歌词栏。',
})
add('music','flowmusic-upload',{},[ref('audio_url','audio',1,{min:1,role:'source_audio'})],{
  upstream:'flowmusic',...generationMode('reference','导入音频'),name:'Flow Music · 导入音频',
  promptKey:false,optionalPrompt:true,action:'upload_audio',endpoint:'/v1/music/generations/uploadAudioFlowMusic',usage:'导入一段音频，完成后从原音轨选择续作方式。',
})
const musicTool=(id,path,action,name,fields,refs=[],extra={})=>add('music','suno-'+id,fields,refs,{
  upstream:'suno',...generationMode(refs.length?'reference':'text',name,{manualOnly:true}),
  name:'AI 音乐（Suno） · '+name,endpoint:'/v1/music/generations/'+path,action,outputKinds:['text'],...extra,
})
musicTool('lyrics','lyrics','lyrics','生成歌词',{lyrics_model:options('classic remi',undefined,{label:'歌词模型',section:'common'})},[],{maxPrompt:3000,prompt:{label:'歌词创意',required:true,maxLength:3000}})
musicTool('tags','upsampleTags','upsample_tags','优化风格标签',{},[],{promptKey:'tags',maxPrompt:1000,prompt:{label:'原始风格标签',required:true,maxLength:1000}})
const audioFormat = options('mp3 m4a wav','mp3')
add('music','suno-sounds',{
  version:sunoVersions,audio_format:audioFormat,
  type:options('one-shot loop','one-shot',{label:'音效类型',optionLabels:{'one-shot':'单次',loop:'循环'}}),
  bpm:number(1,300,undefined,{label:'速度（BPM）',section:'common'}),key:line(24,{label:'调性'}),
},[],{upstream:'suno',...generationMode('text','生成音效',{manualOnly:true}),name:'AI 音乐（Suno） · 生成音效',endpoint:'/v1/music/generations/sounds',action:'sounds'})

const sunoStyle = {
  version:sunoModelVersions,custom_model_id:sunoCustomModelID,title:line(80),audio_format:audioFormat,auto_lyrics:flag(undefined),
  tags:line(1000,{control:'textarea',label:'风格标签'}),negative_tags:line(1000),
  style_weight:decimal(0,1,undefined,{step:0.01,control:'slider'}),audio_weight:decimal(0,1,undefined,{step:0.01,control:'slider'}),
  weirdness:decimal(0,1,undefined,{step:0.01,control:'slider',label:'创意度'}),
  vocal_gender:options('Male Female'),variety:options('off normal high extra max'),max_mode:flag(false,{label:'Max 模式（双倍费用）'}),
}
const persona = line(128,{visibleWhenAny:sunoVersions.enum.map(version=>({version}))})
const coverCustom = {custom:'custom'}
const coverStyle = Object.fromEntries(Object.entries(sunoStyle).map(([key, field]) => [key,
  ['version','custom_model_id','audio_format'].includes(key) ? field : {...field,visibleWhen:coverCustom},
]))
const oneAudio = [ref('audio_url','audio',1,{min:1,role:'source_audio'})]
const sunoAction = (path, action, name, intent, manualOnly = false) => ({
  ...generationMode(intent,name,{manualOnly}),
  upstream:'suno',name:'AI 音乐（Suno） · '+name,endpoint:'/v1/music/generations/'+path,musicTask:true,action,optionalPrompt:true,maxPrompt:5000,
})
add('music','suno-inspiration',sunoStyle,[ref('audio_urls','audio',4,{array:true,min:1})],sunoAction('inspo','inspo','参考音频创作','reference'))
add('music','suno-upload-cover',{...coverStyle,custom:options('custom inspiration','custom',{optionLabels:{custom:'自定义',inspiration:'灵感'}}),instrumental:flag(false),
  gpt_description:line(3000,{label:'灵感描述',control:'textarea',required:true,visibleWhen:{custom:'inspiration'}}),
  persona_id:{...persona,visibleWhen:coverCustom},duration_s:number(10,360,undefined,{label:'时长（秒）',control:'duration',visibleWhen:coverCustom})},
  oneAudio,sunoAction('uploadCover','upload_cover','翻唱','edit',true))
add('music','suno-upload-extend',{...sunoStyle,persona_id:persona,continue_at:decimal(0,undefined,undefined,{label:'续写起点（秒）',required:true}),
  duration_s:number(10,360,undefined,{label:'新增时长（秒）',control:'duration'})},oneAudio,sunoAction('uploadExtend','upload_extend','音乐续写','extend',true))

const operationIs = operation => ({operation})
const only = (field, operation) => ({...field,visibleWhen:operationIs(operation)})
const followUpAudio = {...audioFormat,visibleWhenAny:["extend","cover","replace","stem","stems","remaster","sample","add_stem","download"].map(operationIs)}
const sourceMusic = (id, label, sources) => ({
  upstream:id,name:label,hidden:true,promptKey:false,prompt:{required:false,label:"原音乐"},
  taskContinuation:{sourceModels:sources,actionLabel:label},usage:"沿用选中的原音轨，设置操作后确认生成。",
})
const interval = {
  start_s:only(decimal(0,undefined,undefined,{label:"替换起点（秒）",required:true}),"replace"),
  end_s:only(decimal(0,undefined,undefined,{label:"替换终点（秒）",required:true}),"replace"),
}
const actions = {extend:"续写",cover:"翻唱",replace:"替换片段",stem:"提取单轨",stems:"提取全部分轨"}
Object.assign(actions,{crop:"裁剪片段",remove_section:"移除片段",fade_in:"淡入",fade_out:"淡出",adjust_speed:"调整速度",remaster:"重新混音",sample:"片段采样",add_stem:"加录音轨",download:"导出音频",video:"生成音乐视频"})
const musicTextOps = ["extend","cover","replace","sample","add_stem"].map(operationIs)
const vocalOps = ["extend","cover","sample","add_stem"].map(operationIs)
const asCustom = ["extend","cover","add_stem","sample"].map(operation=>({operation,custom:"custom"}))
const asInspiration = ["extend","cover","add_stem","sample"].map(operation=>({operation,custom:"inspiration"}))
const customStyle = Object.fromEntries(["title","tags","negative_tags","style_weight","weirdness","audio_weight"].map(key=>[key,{...sunoStyle[key],visibleWhenAny:["title","tags","negative_tags"].includes(key)?[...asCustom,operationIs("replace")]:asCustom}]))
add("music","suno-follow-up",{
  operation:options(Object.keys(actions),"extend",{label:"续作方式",placement:"body",section:"common",optionLabels:actions}),
  version:{...sunoModelVersions,visibleWhenAny:musicTextOps},audio_format:followUpAudio,
  custom_model_id:{...sunoCustomModelID,visibleWhenAny:musicTextOps.map(rule=>({...rule,version:"custom"}))},
  custom:options("custom inspiration","custom",{label:"创作方式",visibleWhenAny:vocalOps,optionLabels:{custom:"自定义",inspiration:"灵感"}}),
  prompt:line(5000,{label:"歌词或修改要求",control:"textarea",visibleWhenAny:[...asCustom,operationIs("replace")]}),
  gpt_description:line(3000,{label:"灵感描述",control:"textarea",visibleWhenAny:asInspiration}),
  continue_at:only(decimal(0,undefined,undefined,{label:"续写起点（秒）",required:true}),"extend"),
  duration_s:number(10,360,undefined,{label:"目标时长（秒）",visibleWhenAny:asCustom.filter(r=>["extend","cover"].includes(r.operation))}),
  auto_lyrics:flag(undefined,{visibleWhenAny:asCustom.filter(r=>["extend","sample"].includes(r.operation))}),
  variety:{...sunoStyle.variety,visibleWhenAny:musicTextOps},
  vocal_gender:{...sunoStyle.vocal_gender,visibleWhenAny:vocalOps.filter(r=>r.operation!=="add_stem")},
  max_mode:{...sunoStyle.max_mode,visibleWhenAny:[...asCustom,operationIs("replace")]},
  persona_id:line(128,{label:"Persona ID",visibleWhenAny:asCustom.filter(r=>["extend","cover"].includes(r.operation)).flatMap(rule=>sunoVersions.enum.map(version=>({...rule,version})))}),
  ...customStyle,
  ...Object.fromEntries(Object.entries(interval).map(([key,{visibleWhen,...field}])=>[key,{...field,label:key==='start_s'?'起点（秒）':'终点（秒）',section:'common',visibleWhenAny:['replace','crop','remove_section','sample'].map(operationIs)}])),
  speed:only(decimal(0.25,4,1,{label:'播放倍速',section:'common',required:true}),'adjust_speed'),
  keep_pitch:only(flag(true,{label:'保持音高',section:'common'}),'adjust_speed'),
  fade_seconds:decimal(0.01,undefined,2,{label:'渐变时长（秒）',required:true,section:'common',visibleWhenAny:['fade_in','fade_out'].map(operationIs)}),
  variation_category:only(options('subtle normal high','normal',{section:'common',label:'重制强度',optionLabels:{subtle:'轻微',normal:'标准',high:'强烈'}}),'remaster'),
  instrumental:only(flag(false),'sample'),
  infill_lyrics:only(line(5000,{label:"片段歌词",control:"textarea"}),"replace"),
  stem_type:only(options("lead_vocal drum_kit bass backing_vocals piano electric_guitar percussion string_section synth acoustic_guitar sound_effects synth_pad synth_bass guitar brass_section organ electronic_drum_kit lead_electric_guitar synth_keys rhythm_electric_guitar electric_piano upright_bass keyboards distorted_electric_guitar kick snare risers synth_strings synth_lead woodwinds flute harp tambourine trumpet arpeggiator accordion fiddle pedal_steel_guitar synth_voice violin digital_piano synth_brass mandolin choir banjo bells clarinet tenor_saxophone trombone shaker french_horn glockenspiel electric_bass cello timpani harmonica marimba vibraphone lap_steel_guitar saxophone orchestra horns cymbals hand_clap oboe celesta congas drone alto_saxophone double_bass ukulele harpsichord baritone_saxophone xylophone tuba bass_guitar whistle lead_guitar rhodes 808 bongos bassoon cowbell viola sitar steel_drums piccolo theremin bagpipes hi_hat music_box melodica tabla koto djembe taiko didgeridoo","lead_vocal",{label:"分轨类型"}),"stem"),
},[],{...sourceMusic("suno","Suno 音乐续作",["suno","suno-inspiration","suno-upload-cover","suno-upload-extend"]),outputKinds:["audio","video"],outputCount:[{when:{operation:'stems'},maximum:32},{maximum:16}]})
add("music","flowmusic-follow-up",{
  operation:options("extend cover replace stems download_audio video_clip","extend",{label:"音轨操作",placement:"body",section:"common",optionLabels:{extend:actions.extend,replace:actions.replace,stems:actions.stems,cover:"重新编曲",download_audio:"导出音频",video_clip:"制作音乐视频"}}),
  version:options("lyria-3-pro lyria-3.5 lyria-4","lyria-3-pro",{visibleWhenAny:["extend","cover","replace"].map(operationIs),optionLabels:{"lyria-3-pro":"Lyria 3 Pro","lyria-3.5":"Lyria 3.5","lyria-4":"Lyria 4"}}),
  format:only(options("mp3 wav","wav",{section:"common",label:"导出格式"}),"download_audio"),
  preset:only(options("simple modern player","simple",{section:"common",label:"视频模板",optionLabels:{simple:"简约",modern:"现代",player:"播放器"}}),"video_clip"),
  instruction:line(5000,{section:"common",placement:"body",label:"音乐编辑指令",control:"textarea",required:true,visibleWhenAny:["extend","cover","replace"].map(operationIs)}),
  title:line(120,{visibleWhenAny:["extend","cover","replace"].map(operationIs)}),
  extend_from_s:only(decimal(0,undefined,undefined,{label:"续写起点（秒）",required:true}),"extend"),
  extend_s:only(decimal(0.01,164,undefined,{label:"续写时长（秒）",required:true}),"extend"),
  strength:only(decimal(0,1,undefined,{label:"改编强度",required:true}),"cover"),
  ...interval,seed:line(32,{visibleWhenAny:["extend","cover"].map(operationIs)}),
  replacement_seed:only(number(undefined,undefined,undefined,{label:"随机种子"}),"replace"),
},[],{...sourceMusic("flowmusic","Flow Music 音乐续作",["flowmusic","flowmusic-lyria-3.5","flowmusic-lyria-4","flowmusic-upload"]),outputKinds:["audio","audio-archive","video"],outputCount:[{when:{operation:"stems"},maximum:32},{maximum:16}]})
add('speech','gpt-audio-mini',{
  voice:options('alloy ash ballad coral echo sage shimmer verse','alloy'),
  response_format:options('wav mp3','wav'),
},[],{
  name:'GPT Audio Mini',maxPrompt:4096,endpoint:'/v1/chat/completions',defaultDisabled:true,
  usage:'生成语音回复。使用兼容 Chat Completions 的音频输出参数，启用前需核对账号兼容性。',
})
