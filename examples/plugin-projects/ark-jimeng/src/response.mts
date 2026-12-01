export type ChannelResult={id:string;state:'done';route:'cli'|'api';media:{kind:string;url?:string;stored?:boolean}[];draft:unknown;metadata?:Record<string,unknown>};
export function channelResult(value:unknown,originalID:string,kind:string):ChannelResult{
 if(!value||typeof value!=='object')throw Error('Original result missing');
 const v=value as ChannelResult;
 const audio=kind==='audio';
 if(v.id!==originalID||v.state!=='done'||!['cli','api'].includes(v.route)||!Array.isArray(v.media)||
    v.media.length<1||v.media.length>(audio?1:100)||audio&&v.route!=='api'||
    v.media.some(x=>!x||x.kind!==kind||!(audio&&x.stored===true&&x.url===undefined||typeof x.url==='string'&&x.url.startsWith('https://'))))
  throw Error('Original channel result unconfirmed');
 return v;
}
