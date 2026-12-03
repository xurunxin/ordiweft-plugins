export function arkAPIKey(env=process.env){
 const ark=env.ARK_API_KEY||'',volc=env.VOLCENGINE_API_KEY||'';
 if(ark&&volc&&ark!==volc)throw Error('conflicting_ark_api_keys');
 return ark||volc;
}
