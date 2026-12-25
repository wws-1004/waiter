import {build} from './app.js'
import {homedir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
process.umask(0o077)
const root=fileURLToPath(new URL(import.meta.url.endsWith('.ts')?'../../../':'../../',import.meta.url))
const app=await build(resolve(process.env.WAITER_HOME||join(homedir(),'.waiter')),resolve(process.env.WAITER_WEB_ROOT||join(root,'apps/web/dist')))
const url=await app.listen({port:Number(process.env.PORT??4318),host:'127.0.0.1'})
console.log('WAITER_URL='+url)
let stopping=false
for(const sig of ['SIGINT','SIGTERM'] as const)process.on(sig,async()=>{
 if(stopping)return
 stopping=true
 setTimeout(()=>process.exit(1),5500).unref()
 await app.close()
 process.exit(0)
})
if(process.env.WAITER_PARENT_PID) setInterval(()=>{
 if(String(process.ppid)!==process.env.WAITER_PARENT_PID)process.kill(process.pid,'SIGTERM')
},2000).unref()
