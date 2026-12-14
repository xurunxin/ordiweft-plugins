import {readFile} from 'node:fs/promises'
export async function serveVideo(route){
 const bytes=await readFile(process.env.MT_TEST_WEBM)
 const range=route.request().headers().range
 const offset=Number(range?.match(/bytes=(\d+)/)?.[1]||0)
 return route.fulfill({
  status:range?206:200,
  headers:{'Accept-Ranges':'bytes',...(range?{'Content-Range':'bytes '+offset+'-'+(bytes.length-1)+'/'+bytes.length}:{})},
  body:bytes.subarray(offset),contentType:'video/webm'
 })
}
