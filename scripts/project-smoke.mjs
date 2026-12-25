import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtemp, mkdir, realpath, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {build} from '../dist/runtime/app.js'

const dir = await realpath(await mkdtemp(join(tmpdir(),'waiter-project-')))
const root = join(dir,'orbit-studio')
await mkdir(root)
await writeFile(join(root,'README.md'),'Project fixture')
await writeFile(join(root,'main.ts'),'export const value = 42')
const app = await build(join(dir,'data'),resolve('apps/web/dist'))
const base = await app.listen({ host:'127.0.0.1',port:0 })
let calls = 0
let inspecting = false
const exposed = []
const mock = createServer(async(req,res)=>{
  let body=''
  for await (const chunk of req) body+=chunk.toString()
  if (inspecting) exposed.push(...JSON.parse(body).tools.map(t=>t.function.name))
  const id = 'call-' + (++calls)
  const tool = inspecting ? (JSON.parse(body).messages.at(-1).role==='tool' ? null : {name:'read',args:{path:'README.md'}})
    : calls <= 2 ? {name:'read',args:{path:calls===1?'README.md':'main.ts'}}
    : calls === 4 ? {name:'shell',args:{command:'ls',description:'查看文件'}} : null
  const delta = tool ? {tool_calls:[{index:0,id,type:'function',function:{name:tool.name,arguments:JSON.stringify(tool.args)}}]}
    : {content:'项目已阅读'}
  const frame = (delta,finish_reason=null)=>'data: '+JSON.stringify({
    id,model:'fake',created:Math.floor(Date.now()/1000),object:'chat.completion.chunk',
    choices:[{index:0,delta,finish_reason}]
  })+'\n\n'
  res.writeHead(200,{'content-type':'text/event-stream'})
  res.end(frame({role:'assistant',content:''})+frame(delta)+frame({},tool?'tool_calls':'stop')+'data: [DONE]\n\n')
})
let browser, p
try {
  mock.listen(0,'127.0.0.1')
  await once(mock,'listening')
  const post = async(path,body)=>{
    const r = await fetch(base+'/api/'+path,{method:'POST',headers:{'content-type':'application/json','X-Waiter':'1'},body:JSON.stringify(body)})
    assert.equal(r.status,200)
    return r.json()
  }
  const project = await post('projects',{path:root})
  const model = await post('models',{model:'fake',name:'测试模型',baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1'})
  browser = await chromium.launch({channel:'chrome',headless:true})
  p = await browser.newPage({viewport:{width:1070,height:760}})
  p.setDefaultTimeout(16000)
  const click = name=>p.getByRole('button',{name,exact:true}).click()
  const send = async(text)=>{
    await p.getByLabel('任务内容').fill(text)
    await click('发送任务')
  }
  const group = name=>p.locator('.project-group[aria-label="'+name+'"]')
  const tree = group('orbit-studio')
  const demo = group('waiter-demo')
  const approvals=[]
  p.on('request',req=>{if(req.url().endsWith('/api/approval'))approvals.push(req.postDataJSON())})
  p.on('pageerror',e=>console.error(e.message))
  await p.goto(base)
  await p.getByTitle('切换项目').filter({hasText:'waiter-demo'}).waitFor()
  await send('你好')
  await p.getByTitle('复制回复').waitFor()
  await p.getByTitle('在 orbit-studio 新建聊天').click()
  await p.getByTitle('选择模型').click()
  await p.locator('.model-option').filter({hasText:'测试模型'}).click()
  await send('帮我阅读这个项目')
  await click('本项目自动阅读')
  await p.locator('.md').getByText('项目已阅读').waitFor()
  assert.equal(approvals.length,2)
  assert.ok(approvals.every(a=>a.allow && a.id.startsWith('project-read:')))
  assert.equal(await tree.locator('.thread').count(),1)
  assert.equal(await demo.locator('.thread').count(),1)
  await p.reload()
  await tree.locator('.thread.active').waitFor()
  await p.locator('.author .model-code').filter({hasText:'fake'}).waitFor()
  assert.equal(await p.getByTitle('选择模型').innerText(),'fake')
  const share = await post('share',{chatId:(await (await fetch(base+'/api/state')).json()).chats.find(c=>c.projectId===project.id).id})
  const phone = await browser.newPage({viewport:{width:390,height:844}})
  await phone.goto(share.url)
  await phone.getByPlaceholder('6 位配对码').fill(share.code)
  await phone.getByText('配对查看').click()
  await phone.locator('.author .model-code').filter({hasText:'fake'}).waitFor()
  await phone.close()
  await p.getByTitle('工具权限').filter({hasText:'帮我批准'}).waitFor()
  await tree.locator('.project-row .nav').click()
  assert.equal(await tree.locator('.thread').count(),0)
  await demo.locator('.thread').click()
  await p.getByTitle('切换项目').filter({hasText:'waiter-demo'}).waitFor()
  await p.getByTitle('选择模型').click()
  await p.locator('.model-option').filter({hasText:'测试模型'}).click()
  await p.getByTitle('工具权限').filter({hasText:'请求批准'}).waitFor()
  await p.getByTitle('在 orbit-studio 新建聊天').click()
  await p.getByTitle('工具权限').filter({hasText:'帮我批准'}).waitFor()
  await send('检查目录')
  await p.getByText('允许执行这条命令？').waitFor()
  assert.equal(approvals.length,2)
  assert.equal(await tree.locator('.thread').count(),2)
  if(process.env.SCREEN_DIR)await p.screenshot({path:join(process.env.SCREEN_DIR,'projects.png')})
  await click('拒绝')
  await p.locator('.error').waitFor()
  assert.equal(approvals[2].allow,false)
  const {chats} = await (await fetch(base+'/api/state')).json()
  assert.equal(chats.filter(c=>c.projectId===project.id&&c.modelId===model.id).length,2)
  await p.getByTitle('工具权限').click()
  await p.locator('.permit-menu .pick-line').first().click()
  await p.getByTitle('工具权限').filter({hasText:'请求批准'}).waitFor()
  inspecting=true
  await p.getByTitle('在 orbit-studio 新建聊天').click()
  await click('分析项目')
  await p.locator('.read-notice').waitFor()
  await click('发送任务')
  await p.locator('.md').getByText('项目已阅读').waitFor()
  assert.ok(exposed.includes('read'))
  assert.ok(exposed.every(t=>['read','glob','grep'].includes(t)))
  assert.equal(approvals.length,3)
  await p.getByTitle('复制回复').waitFor()
  console.log('PASS read-only mode and model tool list', [...new Set(exposed)])
  console.log('PASS project tree, chat ownership, two checked reads, permission scope, shell review and revocation')
} catch(error) {
  if (p) console.log('Fixture state', calls, (await p.locator('body').innerText()).slice(-450))
  throw error
} finally {
  await browser?.close()
  mock.close()
  await app.close()
  await rm(dir,{recursive:true,force:true})
}
