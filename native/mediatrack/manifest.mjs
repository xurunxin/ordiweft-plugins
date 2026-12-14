// Data-only packaging input. Do not import the browser worker while assembling a release.
const field={type:'string',minLength:1,maxLength:128,pattern:'^[a-zA-Z0-9_-]+$'}
const title={type:'string',minLength:1,maxLength:160}
const project={projectId:field}
const video={...project,videoId:field}
const thread={...video,commentId:field}
const ms={type:'integer',minimum:0,maximum:86400000}
const preview={...video,session:field}
const hash={type:'string',pattern:"^[a-f0-9]{64}$"}
const upload={...project,title,offset:{type:'integer',minimum:0,maximum:4294967295},total:{type:'integer',minimum:1,maximum:4294967296},fingerprint:hash,partHash:hash,folderId:field,nodeId:field,assetId:field,sha256:{type:'string',pattern:'^[a-f0-9]{64}$'}}
const op=(name,description,readOnly,properties={},required=Object.keys(properties))=>({
 name,description,readOnly,...(name==='upload_video'?{video:true}:{}),
 inputSchema:{type:'object',additionalProperties:false,properties,required}
})
export const tools=[
 op('list_projects','列出当前分秒帧团队中本人可见的项目。',true),
 op('list_assets','列出项目根目录或指定文件夹内的视频和文件夹。',true,{...project,folderId:field},['projectId']),
 op('list_reviews','按时间码读取当前画布关联视频的批注。',true,{videoId:field},[]),
 op('get_thread','读取指定批注的回复。',true,thread),
 op('list_todos','读取画布共享待办和本人未读状态。',true,{videoId:field},[]),
 op('get_upload_status','按原请求编号核对上传结果，不重发。',true,{requestId:field}),
 op('create_project','以当前账号创建分秒帧项目。需要逐次确认。',false,{title}),
 op('upload_video','上传画布已保存视频并关联。提供原 assetId 和 sha256，title 含扩展名。',false,upload,['projectId','title']),
 op('reply_comment','以当前分秒帧成员身份回复指定批注。',false,{...thread,text:{...title,maxLength:1800}}),
 op('create_comment','给关联视频发批注。begin、end 为毫秒，时间点取同值。annotation 为归一化涂鸦 JSON。需用户确认。',false,{...video,begin:ms,end:ms,text:{type:'string',maxLength:1800},annotation:{type:'string',maxLength:8000}},['projectId','videoId','begin','end','text']),
 op('set_todo_status','更新当前画布共享待办，不修改分秒帧原批注。',false,{...thread,done:{type:'boolean'}})
]
export function manifest(main){
 return {version:1,id:'mediatrack',name:'分秒帧审片',ui:{actions:{toolbar:'分秒帧',video:'发送至分秒帧'},hud:'',windows:{main}},
  accounts:true,services:[...tools,
   op('import_review','通过分秒帧审阅链接只读导入',false,{url:{type:'string',minLength:1,maxLength:2048},password:{type:'string',maxLength:128}},['url']),
   op('account','查看绑定状态',true),op('login','打开本人登录',false,{consent:field},[]),
   op('login_status','查看扫码状态',true,{teamId:field},[]),op('disconnect','断开本人账号',false),
   op('link_asset','关联当前画布',false,video),op('unlink_asset','取消关联',false,video),
   op('preview_seek','打开关联视频并定位',true,{...preview,ms,play:{type:'boolean'}}),
   op('preview_chunk','接收预览片段',true,preview),op('preview_close','关闭预览',true,preview),
   op('preview_frame','查看原批注时间点画面',true,thread),op('mark_read','记录本人已读状态',false,{...thread,marker:field}),
   op('list_uploads','获取个人上传记录',true),op('cancel_upload','取消上传',false,{requestId:field})
  ],mcp:tools.map(t=>t.name)}
}
