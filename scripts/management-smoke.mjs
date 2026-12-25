import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {build} from '../dist/runtime/app.js'
import {fixture} from './fixture.mjs'

const dir=await realpath(await mkdtemp(join(tmpdir(),'waiter-manage-')))
const sample=await fixture(dir)
const app=await build(join(dir,'storage'),resolve('apps/web/dist'))
const base=await app.listen({host:'127.0.0.1',port:0})
const request=async(path,body,method=body?'POST':'GET')=>{
  const response=await fetch(base+'/api/'+path,{method,headers:{'X-Waiter':'1',...(body?{'Content-Type':'application/json'}:{})},body:JSON.stringify(body)})
  const json=await response.json()
  assert.equal(response.status,200,json.error||path)
  return json
}
let browser
try{
  const project=await request('projects',{path:sample.path})
  const model=await request('models',sample.connection)
  const ids=[]
  for(const text of ['整理绘图事件','检查画布尺寸','优化撤销与重做']){
    const {id}=await request('run',{projectId:project.id,modelId:model.id,text})
    ids.push(id)
    for(let i=0;(await request('state')).live;i++){
      assert.ok(i<300)
      await new Promise(r=>setTimeout(r,100))
    }
    const reply=(await request('chats/'+id)).messages.at(-1)
    assert.equal(reply.error,undefined)
  }
  browser=await chromium.launch({channel:'chrome',headless:true})
  const p=await browser.newPage({viewport:{width:1440,height:795}})
  p.setDefaultTimeout(15000)
  await p.goto(base)
  const button=name=>p.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const screen=async name=>{
    await p.waitForTimeout(200)
    if(process.env.SCREEN_DIR)await p.screenshot({path:join(process.env.SCREEN_DIR,name+'.png')})
  }
  await p.getByTitle('优化撤销与重做',{exact:true}).click()
  await p.locator('.author').waitFor()
  const width=(await p.locator('.history').boundingBox()).width
  assert.ok(width>1030 && width<1192,'history width: '+width)
  await p.keyboard.press('Control+k')
  const search=p.getByPlaceholder('搜索聊天或项目')
  await search.waitFor()
  const rows=p.locator('.search-results button')
  assert.equal(await rows.count(),3)
  assert.ok((await rows.first().boundingBox()).height<=44)
  await screen('search')
  await search.press('ArrowDown')
  await search.press('Enter')
  await p.locator('.page-title').filter({hasText:'检查画布尺寸'}).waitFor()
  await p.getByTitle('会话操作 · 整理绘图事件').click()
  await screen('manage')
  await click('重命名')
  await p.locator('.dialog input').fill('绘图逻辑')
  await click('保存')
  const more=p.getByTitle('会话操作 · 绘图逻辑')
  await more.click()
  await click('删除会话')
  await click('取消')
  await more.click()
  await click('删除会话')
  await click('确认删除')
  await more.waitFor({state:'detached'})
  assert.equal((await request('state')).chats.length,2)
  assert.equal(await p.locator('.page-title').innerText(),'检查画布尺寸')
  await p.getByTitle('项目操作 · orbit-studio').click()
  await click('移除项目')
  await click('确认移除')
  await p.locator('.project-group').waitFor({state:'detached'})
  assert.equal((await request('state')).chats.length,0)
  assert.equal((await request('projects',{path:sample.path})).id,project.id)
  await p.reload()
  await p.getByTitle('检查画布尺寸',{exact:true}).click()
  await p.locator('.author').waitFor()
  assert.equal(await p.locator('.thread').count(),2)
  await p.setViewportSize({width:390,height:844})
  await p.reload()
  await p.getByTitle('展开侧栏').click()
  await p.getByTitle('会话操作 · 检查画布尺寸').click()
  await click('删除会话')
  await click('确认删除')
  await p.locator('.dialog').waitFor({state:'detached'})
  assert.equal((await request('state')).chats.length,1)
  const share=await request('share',{chatId:ids[2],allowDelete:true})
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  await mobile.goto(share.url)
  await mobile.getByPlaceholder('6 位配对码').fill(share.code)
  await mobile.getByText('配对查看').click()
  await mobile.getByTitle('删除会话').click()
  await mobile.getByText('确认删除').click()
  await mobile.getByText('连接 Waiter',{exact:true}).waitFor({timeout:15000})
  const state=await request('state')
  assert.equal(state.chats.length,0)
  assert.equal(state.share,null)
  assert.equal(state.models.length,1)
  assert.match(await readFile(join(sample.path,'README.md'),'utf8'),/Orbit Studio/)
  console.log('PASS search keyboard, width',width,'rename, cancel, delete, close/restore, touch, paired phone, intact files')
}finally{
  await browser?.close()
  await app.close()
  sample.close()
  await rm(dir,{recursive:true,force:true})
}
