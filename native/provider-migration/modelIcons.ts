import type {ModelBrand} from './modelBrands'
import officialIcons from './model-catalog-icons.json'
import acemusic from './model-brands/acemusic.png?url'
import apimart from './model-brands/apimart.svg?url'
import breeze from './model-brands/breeze.png?url'
import higgsfield from './model-brands/higgsfield.png?url'
import ideogram from './model-brands/ideogram.svg?url'
import lightricks from './model-brands/lightricks.svg?url'
import microsoft from './model-brands/microsoft.svg?url'
import muse from './model-brands/muse.svg?url'
import openbmb from './model-brands/openbmb.svg?url'
import remotion from './model-brands/remotion.png?url'
import sandai from './model-brands/sandai.svg?url'
import skyreels from './model-brands/skyreels.png?url'
import suno from './model-brands/suno.svg?url'
import tapnow from './model-brands/tapnow.png?url'
import videorebirth from './model-brands/videorebirth.svg?url'
import alibabacloud from './model-brands/alibabacloud.svg?url'
import bfl from './model-brands/bfl.svg?url'
import bilibili from './model-brands/bilibili.svg?url'
import claude from './model-brands/claude.svg?url'
import deepseek from './model-brands/deepseek.svg?url'
import doubao from './model-brands/doubao.svg?url'
import elevenlabs from './model-brands/elevenlabs.svg?url'
import fishaudio from './model-brands/fishaudio.svg?url'
import gemini from './model-brands/gemini.svg?url'
import grok from './model-brands/grok.svg?url'
import happywan from './model-brands/happywan.svg?url'
import hunyuan from './model-brands/hunyuan.svg?url'
import kimi from './model-brands/kimi.svg?url'
import kling from './model-brands/kling.svg?url'
import longcat from './model-brands/longcat.svg?url'
import meta from './model-brands/meta.svg?url'
import midjourney from './model-brands/midjourney.svg?url'
import minimax from './model-brands/minimax.svg?url'
import mistral from './model-brands/mistral.svg?url'
import openai from './model-brands/openai.svg?url'
import opencode from './model-brands/opencode.svg?url'
import pixverse from './model-brands/pixverse.svg?url'
import qwen from './model-brands/qwen.svg?url'
import recraft from './model-brands/recraft.svg?url'
import reflection from './model-brands/reflection.svg?url'
import reve from './model-brands/reve.svg?url'
import stepfun from './model-brands/stepfun.svg?url'
import subq from './model-brands/subq.svg?url'
import tencent from './model-brands/tencent.svg?url'
import vidu from './model-brands/vidu.svg?url'
import xiaomimimo from './model-brands/xiaomimimo.svg?url'
import zhipu from './model-brands/zhipu.svg?url'

export const brandSources:Record<ModelBrand,string>={acemusic,apimart,breeze,higgsfield,ideogram,lightricks,microsoft,muse,openbmb,remotion,sandai,skyreels,suno,tapnow,videorebirth,alibabacloud,bfl,bilibili,claude,deepseek,doubao,elevenlabs,fishaudio,gemini,grok,happywan,hunyuan,kimi,kling,longcat,meta,midjourney,minimax,mistral,openai,opencode,pixverse,qwen,recraft,reflection,reve,stepfun,subq,tencent,vidu,xiaomimimo,zhipu}
const icons:Record<string,string>=officialIcons
const colored=new Set<ModelBrand>(['subq','happywan','openbmb','videorebirth','muse','sandai','skyreels','breeze','higgsfield','remotion','acemusic','tapnow'])
export function monochromeBrand(brand?:ModelBrand){return !!brand&&!colored.has(brand)}
export function modelIconSource(model:{brand?:ModelBrand;modelId?:string;name?:string}){
 const key=model.modelId??(model.name==='gpt'?'gpt-image-2':'')
 const source=model.brand&&Object.hasOwn(brandSources,model.brand)?brandSources[model.brand]:undefined
 return source??(Object.hasOwn(icons,key)?icons[key]:'')
}

interface Mark {
  /** 给人看的名字，出现在 title 上 */
  label: string;
  /** 裁到内容实际外框的 viewBox，保证光学居中 */
  box: string;
  path: string;
}

/** OpenAI 六瓣互锁结（simple-icons 的官方 path）。box 是内容实际占的外框。 */
const OPENAI: Mark = {
  label: "OpenAI",
  box: "0.4 2.43 21.88 21.57",
  path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
};

export function modelIconMark(model:{name?:string;modelId?:string}):Mark|undefined{
 return (model.name??(model.modelId?.startsWith('gpt-')?'gpt':''))==='gpt'?OPENAI:undefined
}
