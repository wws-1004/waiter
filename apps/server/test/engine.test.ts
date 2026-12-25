import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { run, type EngineEvent, type Model } from '../src/engine/index.js'

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'waiter-agent-')))
  t.after(() => rm(root, {recursive:true, force:true}))
  const directory = join(root, 'waiter-demo')
  const dataDir = join(root,'engine')
  await mkdir(directory)
  await writeFile(join(directory, 'README.md'), '# 待办清单示例\n\nMarker-Q')
  return { directory, dataDir, text:'分析这个项目' }
}

test('本地示例通过 OpenCode 读文件、流式输出，拒绝读取外部目录', async t=>{
  const task=await fixture(t)
  const model:Model={id:'demo',name:'演示',model:'demo',baseUrl:'',demo:true}
  const events:EngineEvent[]=[]
  const input={...task,model,signal:AbortSignal.timeout(30000), emit:(e:EngineEvent)=>events.push(e),approve:async()=>false}
  await run(input)
  assert.deepEqual(events.filter(e=>e.type==='tool').map(e=>[e.name,e.detail,e.status]),[['read','README.md','running'],['read','README.md','done']])
  const deltas=events.filter(e=>e.type==='delta')
  assert.ok(deltas.length>1)
  assert.match(deltas.map(e=>e.text).join(''),/待办清单/)
  await assert.rejects(run({...input,directory:task.dataDir}),/示例项目/)
})

test('兼容接口只发往指定本地端点，重启恢复上下文，验证批准、拒绝、停止和密钥隔离', async t=>{
  const task=await fixture(t)
  const key='local-test-only-key-456'
  const prompts: string[]=[]
  const replies: string[]=[]
  let calls=0
  let invalidRequest=false
  const http=createServer(async(req,res)=>{
    let raw=''
    for await(const chunk of req)raw+=chunk.toString()
    const {messages,model}=JSON.parse(raw)
    prompts.push(messages[0].content)
    if(req.url!=='/v1/chat/completions'||model!=='example/model:7b'||req.headers.authorization!=='Bearer '+key){
      invalidRequest=true
      res.writeHead(400).end()
      return
    }
    const id='call-'+(++calls)
    const answer=messages.at(-1).role==='tool'
    if(answer)replies.push(messages.at(-1).content)
    const delta=answer?{content:'读取完成'}:{tool_calls:[{
      id,type:'function',index:0,
      function:{name:'read',arguments:JSON.stringify({path:'README.md'})}
    }]}
    const frame=(delta:object,finish_reason:string|null=null)=>'data: '+JSON.stringify({
      id,model,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),
      choices:[{index:0,delta,finish_reason}]
    })+'\n\n'
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.end(frame({role:'assistant',content:''})+frame(delta)+frame({},answer?'stop':'tool_calls')+'data: [DONE]\n\n')
  })
  try{
    http.listen(0,'127.0.0.1')
    await once(http,'listening')
  }catch(error){
    if((error as NodeJS.ErrnoException).code==='EPERM')return t.skip('当前环境禁止监听本地 HTTP 端口')
    throw error
  }
  t.after(()=>{http.close()})
  const address=http.address()
  assert.ok(address&&typeof address==='object')
  const model:Model={id:'local',name:'本地模拟',apiKey:key,model:'example/model:7b',baseUrl:'http://127.0.0.1:'+address.port+'/v1'}
  let sessionId:string|undefined
  for (const action of ['approve','deny','stop']) {
    const events:EngineEvent[]=[]
    const approvals:string[]=[]
    const ctrl=new AbortController()
    const output=run({...task,model,sessionId,signal:AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
      emit:event=>events.push(event),
      async approve(id, description){
        approvals.push(id + ' ' + description)
        if(action==='stop')ctrl.abort()
        return action==='approve'
      }
    })
    if(action==='approve')await output
    else await assert.rejects(output,action==='deny'?/已拒绝/:{name:'AbortError'})
    const id=events.find(e=>e.type==='session')?.id
    assert.ok(id)
    if(sessionId)assert.equal(sessionId,id)
    sessionId=id
    assert.equal(approvals.length,1)
    assert.match(approvals[0],/^project-read:/)
    assert.match(approvals[0],/README\.md/)
  }
  assert.equal(invalidRequest,false)
  assert.equal(calls,4)
  for(const prompt of prompts){
    assert.ok(prompt.includes('- Model ID: example/model:7b'))
    assert.doesNotMatch(prompt,/Waiter Chat|Provider ID: waiter|Model ID: chat|本地模拟/)
  }
  assert.equal(replies.length,1)
  assert.match(replies[0],/Marker-Q/)
  const db=await readFile(join(task.dataDir,'sessions.sqlite'))
  assert.equal(db.includes(key),false)
})

test('DeepSeek 接口收到配置的模型身份，保留旧回复和用户原文',async t=>{
  const {provider}=await import('../src/engine/provider.js')
  const sdk='# Your Model\n- Name: Waiter Chat\n- Provider ID: waiter\n- Model ID: chat'
  const history=[{role:'assistant',content:'我是 Waiter Chat'},{role:'user',content:sdk}]
  const captured:{model:string;messages:typeof history}[]=[]
  t.mock.method(globalThis,'fetch',async(_url:URL,init:RequestInit)=>{
    captured.push(JSON.parse(String(init.body)))
    return new Response()
  })
  const task={directory:'.',dataDir:'.',text:'你是什么模型',model:{
    id:'test',name:'My Alias',model:'deepseek-flash',baseUrl:'https://api.deepseek.com/v1'
  }}
  for(const baseUrl of [task.model.baseUrl,'https://api.deepseek.com.example.org/v1']){
    const adapter=provider({...task,model:{...task.model,baseUrl}})
    await adapter.fetch('https://waiter.invalid/v1/chat/completions',{method:'POST',
      body:JSON.stringify({model:'chat',messages:[{role:'system',content:'Before\n'+sdk+'\nAfter'},...history]})})
  }
  const [official,custom]=captured
  assert.equal(official.model,'deepseek-flash')
  assert.deepEqual(official.messages.slice(1),history)
  const prompt=official.messages[0].content
  assert.match(prompt,/Provider ID: DeepSeek\n- Model ID: deepseek-flash/)
  assert.match(prompt,/Before[\s\S]*After/)
  assert.doesNotMatch(prompt,/Waiter Chat|Provider ID: waiter|Model ID: chat|My Alias/)
  assert.doesNotMatch(custom.messages[0].content,/Provider ID: DeepSeek/)
})
