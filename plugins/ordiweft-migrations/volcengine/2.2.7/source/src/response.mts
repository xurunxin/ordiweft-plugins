export type ChannelResult={id:string;state:'done';route:'cli'|'api';media:{kind:string;url?:string;stored?:boolean;trackName?:string}[];draft:unknown;metadata?:Record<string,unknown>};
export function channelResult(value:unknown,originalID:string,kind:string,{stems=false,allowStored=true,allowCLI=false}={}):ChannelResult{
 if(!value||typeof value!=='object')throw Error('Original result missing');
 const v=value as ChannelResult;
 const audio=kind==='audio';
 if(v.id!==originalID||v.state!=='done'||!['cli','api'].includes(v.route)||!Array.isArray(v.media)||
    v.media.length<1||v.media.length>(stems?6:audio?1:100)||audio&&v.route!=='api'&&!allowCLI||
    v.media.some(x=>!x||x.kind!==kind||
     !(allowStored&&audio&&x.stored===true&&x.url===undefined||x.stored!==true&&typeof x.url==='string'&&x.url.startsWith('https://'))||
     (stems&&(typeof x.trackName!=='string'||!x.trackName.trim()||[...x.trackName].length>64)))||
    stems&&new Set(v.media.map(x=>x.trackName)).size!==v.media.length)
  throw Error('Original channel result unconfirmed');
 return v;
}
