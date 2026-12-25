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
  browser=await chromium.launch({channel:'chrome',headless:true})
  const p=await browser.newPage({viewport:{width:1220,height:750}})
  p.setDefaultTimeout(15000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const runs=[]
  p.on('request',r=>{if(r.url().endsWith('/api/run'))runs.push(r.postDataJSON())})
  await p.addInitScript(()=>{
    window.listens=0
    window.reads=[]
    window.SpeechRecognition=class {
      start(){window.rec=this;window.listens++;this.onstart()}
      stop(){this.onend()}
      abort(){this.onend()}
    }
    window.say=(transcript,isFinal=true)=>{
      window.rec.onresult({results:[{0:{transcript},isFinal}]})
      if(isFinal)window.rec.onend()
    }
    Object.defineProperty(window,'speechSynthesis',{value:{
      speak(u){window.reads.push(u.text);window.currentSpeech=u},
      cancel(){window.currentSpeech?.onend()}
    }})
  })
  await p.goto(base)
  const click=name=>p.getByTitle(name,{exact:true}).first().click()
  const start=async name=>{
    await click(name)
    await p.locator('.voice-panel .primary').click()
    await p.locator('.voice-panel .secondary').waitFor()
  }
  const input=p.locator('.composer textarea')
  await p.locator('.model').filter({hasText:model.model}).waitFor()
  await input.fill('请')
  await start('语音输入')
  await p.evaluate(()=>window.say('检查',false))
  assert.equal(await input.inputValue(),'请')
  await p.evaluate(()=>window.say('检查画布'))
  await p.waitForFunction(()=>document.querySelector('textarea').value==='请检查画布')
  await click('语音对话')
  await p.getByText('请先处理已有草稿和附件').waitFor()
  assert.equal(runs.length,0)
  await input.fill('')
  await p.waitForSelector('.toast',{state:'hidden'})
  await start('语音对话')
  await p.evaluate(()=>window.say('请解释一下撤销和重做的区别',false))
  await p.getByText('请解释一下撤销和重做的区别',{exact:true}).waitFor()
  assert.equal(runs.length,0)
  if(process.env.SCREEN_DIR)await p.screenshot({path:join(process.env.SCREEN_DIR,'voice.png')})
  await p.evaluate(()=>window.say('请解释一下撤销和重做的区别'))
  await p.waitForFunction(()=>window.reads.length===1)
  assert.equal(await p.evaluate(()=>window.reads[0]),'收到消息')
  assert.equal(await p.evaluate(()=>window.listens),2)
  await p.evaluate(()=>window.currentSpeech.onend())
  await p.waitForFunction(()=>window.listens===3)
  await p.evaluate(()=>window.say('举个例子'))
  await p.waitForFunction(()=>window.reads.length===2)
  assert.equal(runs[0].projectId,project.id)
  assert.equal(runs[1].chatId,(await request('state')).chats[0].id)
  await p.keyboard.press('Escape')
  await p.waitForTimeout(550)
  assert.equal(await p.evaluate(()=>window.listens),3)
  await click('朗读回复')
  await click('停止朗读')
  await start('语音对话')
  await p.getByText('新建任务',{exact:false}).first().click()
  await p.evaluate(()=>window.say('不应该发送'))
  await click('语音输入')
  await p.evaluate(()=>window.rec.onerror({error:'not-allowed'}))
  await p.getByText(/请在系统和浏览器中允许/).waitFor()
  await start('语音对话')
  await p.evaluate(()=>{
    Object.defineProperty(document,'hidden',{value:true,configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
    window.say('切到后台后也不能发送')
  })
  await p.locator('.voice-panel').waitFor({state:'hidden'})
  await p.setViewportSize({width:320,height:700})
  assert.ok(await p.locator('.toolbar').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await p.evaluate(()=>{window.SpeechRecognition=window.webkitSpeechRecognition=undefined})
  await click('语音输入')
  await p.getByText(/请用键盘听写/).waitFor()
  assert.equal(runs.length,2)
  const share=await request('share',{chatId:runs[1].chatId})
  await p.goto(share.url)
  await p.getByPlaceholder('6 位配对码').fill(share.code)
  await p.getByText('配对查看').click()
  await click('朗读回复')
  await click('停止朗读')
  assert.equal(await p.getByTitle('语音对话').count(),0)
  if(await p.evaluate(()=>window.isSecureContext)){
    await start('语音输入')
    await p.evaluate(()=>window.say('仅发送为草稿'))
    await p.waitForFunction(()=>document.querySelector('textarea').value==='仅发送为草稿')
    assert.equal((await request('state')).share.draft,undefined)
  }else{
    await click('语音输入')
    await p.locator('.voice-panel .primary').click()
    await p.getByText(/请用键盘听写/).waitFor()
    await input.fill('仅发送为草稿')
  }
  await click('送到电脑')
  await p.getByText('已送到电脑，等待确认').waitFor()
  assert.equal((await request('state')).share.draft,'仅发送为草稿')
  assert.equal(runs.length,2)
  assert.deepEqual(errors,[])
  console.log('PASS editable dictation, interim, two voice turns, speech/recognition exclusion, escape, replay, switch, denial, unsupported, narrow screen, paired playback and draft')
}finally{
  await browser?.close()
  await app.close()
  sample.close()
  await rm(dir,{recursive:true,force:true})
}
