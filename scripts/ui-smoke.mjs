import {fixture} from './fixture.mjs'
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import {build} from '../dist/runtime/app.js'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'waiter-ui-'))
const app=await build(dir,resolve('apps/web/dist'))
const base=await app.listen({host:'127.0.0.1',port:0})
const sample=await fixture(dir)
let browser, vite
try{
 browser=await chromium.launch({channel:'chrome',headless:true})
 const p=await browser.newPage({viewport:{width:1366,height:850}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,180))})
 const screen=async name=>{if(process.env.SCREEN_DIR)await p.screenshot({path:join(process.env.SCREEN_DIR,name+'.png')})}
 const btn=name=>p.getByRole('button',{name,exact:true})
 p.setDefaultTimeout(12000)
 await p.goto(base)
 await btn('连接模型').waitFor()
 assert.equal(await p.title(),'Waiter')
 assert.doesNotMatch(await p.locator('body').innerText(),/本地运行|演示|waiter-demo|Ollama/)
 for(const [url,payload] of [['projects',{path:sample.path}],['models',sample.connection]]){
   const res=await p.request.post(base+'/api/'+url,{headers:{'X-Waiter':'1'},data:payload})
   assert.equal(res.status(),200)
 }
 await p.reload()
 await p.getByTitle('切换项目').filter({hasText:'orbit-studio'}).waitFor()
 await screen('landing')
 await p.setViewportSize({width:390,height:844})
 await p.reload()
 await p.getByTitle('切换项目').filter({hasText:'orbit-studio'}).waitFor()
 await screen('mobile')
 await p.setViewportSize({width:1366,height:850})
 await p.reload()
 await btn('分析项目').click()
 await btn('发送任务').click()
 await p.locator('.md').getByText(/绘图工具/).first().waitFor({timeout:40000})
 await p.getByTitle('复制回复').waitFor()
 await screen('task')
 await p.getByTitle('项目文件').click()
 await p.locator('.files').getByText('README.md',{exact:true}).click()
 await btn('引用到对话').click()
 await p.locator('.attachment').waitFor()
 await p.getByTitle('关闭文件').click()
 await p.locator('.new').click()
 await p.locator('.nav').filter({hasText:'搜索任务'}).click()
 await p.locator('.search-results button').first().click()
 await p.locator('.md').getByText(/绘图工具/).first().waitFor()
 await btn('模型连接').click()
 await screen('connect')
 assert.doesNotMatch(await p.locator('.models').innerText(),/演示|Ollama/)
 await btn('添加模型').click()
 assert.doesNotMatch(await p.locator('.form').innerText(),/演示|Ollama/)
 await p.getByPlaceholder('填写已安装或已开通的模型名').fill('test-model')
 await btn('保存并选用').click()
 await p.locator('.model').filter({hasText:'test-model'}).waitFor()
 await p.getByTitle('打开项目').first().click()
 await p.locator('.listing').waitFor(); await p.getByPlaceholder('输入绝对路径后回车').waitFor();await p.waitForFunction(()=>!!document.querySelector('.dialog input')?.value); await p.getByPlaceholder('输入绝对路径后回车').fill(dir)
 await btn('打开此目录').click()
 await p.getByTitle('切换项目').filter({hasText:'waiter-ui-'}).waitFor()
 await p.goto(base+'/#mobile')
 await p.reload()
 await p.getByText('连接 Waiter').waitFor()
 // Exercise real browser POSTs through Vite as well as the built, same-port UI.
 process.env.PORT = new URL(base).port
 vite = await createServer({
   root: resolve('apps/web'),
   cacheDir: join(dir, 'vite-cache'),
   server: { host: '127.0.0.1', port: 0, open: false },
 })
 await vite.listen()
 const dev = 'http://127.0.0.1:' + vite.httpServer.address().port
 await p.goto(dev)
 await p.getByTitle("在 orbit-studio 新建聊天").click()
 await p.getByTitle("切换项目").filter({hasText:"orbit-studio"}).waitFor()
 async function submit(path, button) {
   const [response] = await Promise.all([
     p.waitForResponse(r => r.url() === dev + '/api/' + path && r.request().method() === 'POST'),
     btn(button).click(),
   ])
   assert.equal(response.status(), 200, 'POST /api/' + path + ' through Vite')
   return response.json()
 }
 await p.getByTitle('选择模型').click()
 await p.locator('.model-option').filter({hasText:'studio-chat'}).click()
 await p.getByLabel('任务内容').fill('你好')
 await submit('run', '发送任务')
 await p.locator('.md').getByText(/收到消息/).first().waitFor({timeout:40000})
 await p.getByTitle('复制回复').waitFor()
 await btn('模型连接').click()
 await btn('添加模型').click()
 await btn('DeepSeek').click()
 await p.getByPlaceholder('填写已安装或已开通的模型名').fill('deepseek-v4-pro')
 await p.getByPlaceholder('默认使用模型 ID').fill('Example Model')
 await p.locator('input[type=password]').fill('test-only')
 const saved = await submit('models', '保存并选用')
 assert.equal(saved.hasKey, true)
 assert.equal(saved.apiKey, undefined)
 assert.equal(saved.baseUrl, 'https://api.deepseek.com/v1')
 await p.locator('.model').filter({hasText:'deepseek-v4-pro'}).waitFor()
 await p.reload()
 await p.locator('.model').filter({hasText:'deepseek-v4-pro'}).waitFor()
 await p.getByTitle('选择模型').click()
 await p.locator('.model-option').filter({hasText:'deepseek-v4-pro'}).getByText('Example Model').waitFor()
 for (const headers of [{ origin: base }, { origin: dev, 'sec-fetch-site': 'cross-site' }]) {
   const rejected = await p.request.post(dev + '/api/models', {
     headers: { ...headers, 'x-waiter': '1' }, data: {},
   })
   assert.equal(rejected.status(), 403)
 }
 console.log('PASS Vite: fixture reply, model save/selection after reload, cross-site rejection')
 assert.deepEqual(errors,[])
 console.log('PASS browser: startup, file read, history, files, connection, workspace, mobile')
}finally{sample.close();await browser?.close();await vite?.close();await app.close();await rm(dir,{recursive:true,force:true})}
