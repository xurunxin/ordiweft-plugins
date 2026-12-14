import http from 'node:http'
import net from 'node:net'
import {lookup} from 'node:dns/promises'
const allowed=/(^|\.)(mediatrack\.cn|mdl\.ink|myqcloud\.com|qcloud\.com|tencentcos\.cn|qq\.com|qpic\.cn|weixin\.com|wechat\.com|gtimg\.com|weixinbridge\.com)$/
const restricted=new net.BlockList()
for(const cidr of ['0/8','10/8','100.64/10','127/8','169.254/16','172.16/12','192.0.0/24','192.0.2/24','192.88.99/24','192.168/16','198.18/15','198.51.100/24','203.0.113/24','224/3']){
 const [ip,mask]=cidr.split('/')
 restricted.addSubnet((ip+'.0.0.0').split('.').slice(0,4).join('.'),+mask)
}
const server=http.createServer((_,res)=>{res.writeHead(403);res.end()})
server.on('connect',async (req,client,head)=>{
 client.on('error',()=>client.destroy())
 try{
 const [host,port,...extra]=req.url.split(':')
 if(port!=='443'||extra.length||!allowed.test(host)||!/^[a-z0-9.-]+$/.test(host))return client.destroy()
 const {address}=await lookup(host,{family:4})
 if(restricted.check(address)||client.destroyed)return client.destroy()
 const upstream=net.connect({host:address,port:443})
 upstream.setTimeout(180000,()=>upstream.destroy())
 upstream.on('error',()=>client.destroy())
 client.on('close',()=>upstream.destroy())
 upstream.on('close',()=>client.destroy())
 upstream.once('connect',()=>{
  client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  if(head.length)upstream.write(head)
  client.pipe(upstream).pipe(client)
 })
 }catch{client.destroy()}
})
server.listen(3128,'0.0.0.0')
