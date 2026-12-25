import {fixture} from './fixture.mjs'
import assert from 'node:assert/strict'
import {mkdtemp,rm, mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {strToU8,zipSync} from 'fflate'
import {build} from '../dist/runtime/app.js'

const dir=await mkdtemp(join(tmpdir(),'waiter-studio-'))
const app=await build(dir,resolve('apps/web/dist'))
const base=await app.listen({host:'127.0.0.1',port:0})
const sample=await fixture(dir)
let browser
const post=async(path,data)=>{
 const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'X-Waiter':'1','content-type':'application/json'},body:JSON.stringify(data)})
 assert.equal(r.status,200,path)
 return r.json()
}
const pdf=()=>{
 let doc='%PDF-1.4\n'
 const stream='BT /F1 14 Tf 10 150 Td (Waiter PDF) Tj ET'
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
 '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
 '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream']
 const offsets=[]
 for(const [i,obj] of objects.entries()){offsets.push(doc.length);doc+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'}
 const start=doc.length
 doc+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')
 return Buffer.from(doc+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF')
}
try{
 browser=await chromium.launch({channel:'chrome',headless:true})
 const p=await browser.newPage({viewport:{width:1300,height:880}})
 const issues=[]
 p.on('pageerror',e=>issues.push(e.message))
 p.setDefaultTimeout(9000)
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 const tools=()=>p.getByTitle('添加上下文').click()
 const menu=label=>p.locator('.palette-line').filter({hasText:label}).first().click()
 async function screenshot(page,name){
   if(!process.env.SCREEN_DIR)return
   await mkdir(process.env.SCREEN_DIR,{recursive:true})
   await page.waitForTimeout(350)
   await page.screenshot({path:join(process.env.SCREEN_DIR,name+'.png')})
 }
 await post('projects',{path:sample.path})
 await post('models',sample.connection)
 await p.goto(base)
 await p.getByTitle('切换项目').filter({hasText:'orbit-studio'}).waitFor()
 await p.getByLabel('任务内容').fill('/read 先梳理项目的技术栈和关键目录，再列出下一步建议。')
 await click('发送任务')
 await p.getByTitle('复制回复').waitFor({timeout:40000})
 const chat=(await (await fetch(base+'/api/state')).json()).chats[0]
 await screenshot(p,'conversation')
 await tools()
 await screenshot(p,'toolbox')
 await menu('目标')
 await p.locator('.studio textarea').fill('优先采用本地方案')
 await click('保存目标')
 await p.locator('.goal-chip').waitFor()
 await tools();await menu('录制技能')
 await p.getByPlaceholder('技能名称').fill('审查改动')
 await p.locator('.studio textarea').fill('归纳此次改动与测试范围')
 await click('保存技能')
 await tools();await menu('审查改动')
 assert.match(await p.getByLabel('任务内容').inputValue(),/归纳此次改动/)
 await tools();await menu('绘图')
 const canvas=p.locator('svg.sketch')
 const rect=await canvas.boundingBox()
 await p.mouse.move(rect.x+20,rect.y+30);await p.mouse.down();await p.mouse.move(rect.x+90,rect.y+110,{steps:14});await p.mouse.up()
 await click('附加草图')
 await p.locator('.attachment').filter({hasText:'草图.svg'}).waitFor()
 const docx=zipSync({'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Waiter DOCX</w:t></w:r></w:p></w:document>')})
 for(const [name,buffer,marker] of [['demo.docx',Buffer.from(docx),'Waiter DOCX'],['demo.pdf',pdf(),'Waiter PDF']]){
   await p.locator('input[type=file]').first().setInputFiles({name,buffer,mimeType:'application/octet-stream'})
   await p.locator('.attachment').getByText(name).click()
   assert.match(await p.locator('.preview pre').innerText(),new RegExp(marker))
   await p.locator('.preview button').click()
 }
 await p.route('https://api.figma.com/**',route=>route.fulfill({json:{nodes:{'1:2':{document:{type:'FRAME',name:'Example',children:[{type:'TEXT',name:'Title',characters:'Design context'}]}}}}}))
 await tools();await menu('Figma')
 await p.locator('.studio input').first().fill('https://www.figma.com/design/Example/Mock?node-id=1-2')
 await p.locator('.studio input[type=password]').fill('test-only')
 await click('导入设计信息')
 await p.locator('.attachment').getByText('Figma · Example').click()
 assert.match(await p.locator('.preview pre').innerText(),/Design context/)
 await p.locator('.preview button').click()
 const share=await post('share',{chatId:chat.id})
 const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 phone.setDefaultTimeout(9000)
 await phone.goto(share.url)
 await phone.getByPlaceholder('6 位配对码').fill(share.code)
 await phone.getByText('配对查看').click()
 await phone.locator('.mobile .history').waitFor()
 assert.equal(await phone.getByTitle('删除会话').count(),0)
 await phone.locator('textarea').fill('可以按优先级整理成一份清单吗？')
 await screenshot(phone,'phone')
 await phone.getByTitle('送到电脑').click()
 await p.getByText('加入草稿').click()
 assert.match(await p.getByLabel('任务内容').inputValue(),/按优先级/)
 assert.equal((await (await fetch(base+'/api/state')).json()).live,null)
 await phone.close()
 await post('models',{baseUrl:'http://127.0.0.1:11434/v1',name:'本地模型',model:'fixture'})
 await p.getByTitle('选择模型').click()
 await p.locator('.model-option').filter({hasText:'本地模型'}).click()
 await p.getByTitle('工具权限').click()
 await p.locator('.pick-line').nth(1).click()
 await p.getByTitle('工具权限').click()
 await screenshot(p,'permissions')
 await p.locator('.pick-line').last().click()
 await click('仅为本次聊天开启')
 await p.locator('.toolbar .danger').waitFor()
 await p.reload()
 await p.getByTitle('工具权限').filter({hasText:'帮我批准'}).waitFor()
 assert.deepEqual(issues,[])
 console.log('PASS goal, skills, sketch, DOCX, PDF, Figma fixture, mobile handoff, scoped permissions')
}finally{sample.close();await browser?.close();await app.close();await rm(dir,{recursive:true,force:true})}
