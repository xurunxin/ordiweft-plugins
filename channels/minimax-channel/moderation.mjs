import {canonical,hash} from './contract.mjs';

// Exact, provider-owned phrases only. Never persist free-form messages.
const reasons=new Map([
 ['image blocked by safety check','reference_image_content_filter'],
 ['输入的图片未通过安全审核，请检查图片内容后重试','reference_image_content_filter'],
 ['your input image failed safety check. please check your image and try again.','reference_image_content_filter'],
 ['text blocked by safety check','prompt_content_filter'],
 ['prompt blocked by safety check','prompt_content_filter'],
 ['输入的文本未通过安全审核，请检查文本内容后重试','prompt_content_filter'],
 ['输入的提示词未通过安全审核，请检查提示词内容后重试','prompt_content_filter'],
]);
export function reviewReason(data){
 const error=data?.error;
 if(error?.type!=='content_blocked'||data.task_id||data.task?.id||data.output?.task_id)return;
 const matches=new Set();
 for(const text of [error.message,error.user_message]){
  if(text==null||text==='')continue;
  if(typeof text!=='string'||text.length>256)return;
  const code=reasons.get(text.trim().toLowerCase());
  if(!code)return;
  matches.add(code);
 }
 if(matches.size===1)return [...matches][0];
}

// Earlier journals retained the digest of the full response without its text.
// Only the exact documented fixture can be recovered from those records.
const imageDenial=hash(canonical({type:'error',error:{type:'content_blocked',
 message:'image blocked by safety check',user_message:'输入的图片未通过安全审核，请检查图片内容后重试'}}));
export function denialCode(receipt){
 if(receipt.reviewReason==='reference_image_content_filter'||receipt.reviewReason==='prompt_content_filter')return receipt.reviewReason;
 return receipt.responseDigest===imageDenial?'reference_image_content_filter':'subscription_provider_http_451';
}
