// Loopback test provider for browser and packaged-runtime tests. Never bundled.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

export async function fixture(dir){
  const path=join(dir,'orbit-studio')
  await mkdir(path)
  await writeFile(join(path,'README.md'),'# Orbit Studio\nTypeScript · Vite · Canvas')
  const server=createServer(async (req,res)=>{
    let raw=''
    for await(const chunk of req)raw+=chunk
    const {model,messages}=JSON.parse(raw)
    const last=messages.at(-1)
    const id='read-1'
    const read=last.role==='user' && /项目|README/.test(JSON.stringify(last.content))
    const delta=read?{tool_calls:[{index:0,id,type:'function',function:{name:'read',arguments:JSON.stringify({path:'README.md'})}}]}:
      {content:last.role==='tool' && JSON.stringify(last.content).includes('Canvas')
        ? '根据 `README.md`，**Orbit Studio** 是一款使用 TypeScript 和 Canvas 搭建的绘图工具。\n\n- **TypeScript** 定义图形和画布状态。\n- **Vite** 负责开发与构建。\n- **Canvas** 负责绘制图形。\n\n建议先检查绘图事件与状态管理之间的依赖，再为撤销和重做补充测试。'
        : '收到消息'}
    const frame=(delta,finish_reason=null)=>'data: '+JSON.stringify({id,model,object:'chat.completion.chunk',created:1,choices:[{index:0,delta,finish_reason}]})+'\n\n'
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.end(frame({role:'assistant',content:''})+frame(delta)+frame({},read?'tool_calls':'stop')+'data: [DONE]\n\n')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {
    path,
    connection:{model:'studio-chat',name:'Studio',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'},
    close:()=>server.close()
  }
}
