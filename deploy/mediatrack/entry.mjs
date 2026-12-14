import {createServer,createConnection} from 'node:net'
import {rmSync} from 'node:fs'
process.umask(0o077)
await import('./server.mjs')
const path='/run/ordiweft-apps/mediatrack.sock'
rmSync(path,{force:true})
const gate=createServer(socket=>{
 const upstream=createConnection({host:'127.0.0.1',port:18471})
 const stop=()=>{upstream.destroy();socket.destroy()}
 for(const s of [socket,upstream]){s.on('error',stop);s.on('close',stop)}
 socket.pipe(upstream).pipe(socket)
})
gate.listen(path)
process.once('SIGTERM',()=>gate.close())
process.once('SIGINT',()=>gate.close())
