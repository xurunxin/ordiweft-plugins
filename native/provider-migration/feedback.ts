// Read-only compatibility for old, unstructured receipts. Never parse a
// supplier's text when the job already carries a structured failure code.
export const legacyPromptFilterCode='minimax_prompt_content_filter'

export function legacyFailureBrief(first:string){
 return first.replace(/^(?:TapNow Web|TapNow|ComfyUI|IndexTTS|Fish Audio|MiniMax|Breeze)[：: ]+/, '')
}

export function legacyPromptFilter(message:string){
 return message.startsWith('MiniMax 提示词触发上游内容过滤（HTTP 451）')||
  message.startsWith('MiniMax 订阅渠道拒绝了生成请求（HTTP 451）')
}

export function legacyFailureLabel(upstreamCode?:string){
 switch(upstreamCode){
  case 'credit_balance_exhausted':return '渠道额度'
  case 'cli_prompt_reference_unbound':return '参考素材未绑定'
  case 'cli_video_quote_changed':return '报价变化'
  case 'ark_audio_duration_invalid':return '参考音频时长'
 }
}

export function legacyFailurePresentation(message:string){
 const show=(title:string,hint:string,recovery?:'model')=>({title,hint,brief:title,detail:message,recovery})
 if(/方舟素材入库与审核/.test(message))return show('方舟人像素材需要审核','从相关上游图片的右键菜单执行「方舟素材入库与审核」。先核实原任务，审核后由你决定是否再次生成。')
 if(/^MiniMax 订阅渠道拒绝了生成请求/.test(message))return show('订阅渠道拒绝了生成请求','先核对原任务和计费回执。')
 if(/^TapNow Web：TapNow 积分不足/.test(message))return show('Tapies 不足','请管理员补充 Tapies，或减少时长、分辨率与份数。','model')
 if(/^TapNow Web：TapNow 团队额度受限/.test(message))return show('TapNow 团队额度受限','请管理员核对成员的团队额度与权限。')
 if(/^TapNow Web：TapNow 最新估价超过本次确认上限/.test(message))return show('最新估价超过确认上限','刷新 Tapies 报价并重新确认。')
 if(/^TapNow Web：参考素材未通过上游审核/.test(message))return show('参考素材未通过上游审核','请更换未通过审核的素材。')
 if(/^TapNow Web：TapNow 登录已失效/.test(message))return show('TapNow 登录已失效','请联系管理员重新连接 TapNow Web 账号。')
 if(message.startsWith('火山方舟服务内部错误（HTTP 500）'))return show('火山方舟服务内部错误','先核对原任务状态，确认可以再次提交后再重试。')
}
