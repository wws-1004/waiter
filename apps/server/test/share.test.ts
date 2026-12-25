import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { Share } from '../src/share.js'

const origin = 'http://127.0.0.1:41117'
const headers = { host: '127.0.0.1:41117', origin }
class TestShare extends Share {
  app!: FastifyInstance
  host = ''
  override async listen(app:FastifyInstance,host:string) {
    this.app=app
    this.host=host
    await app.ready()
    return origin
  }
  pair(code:string) {
    return this.app.inject({method:'POST',url:'/api/pair',headers,payload:{code}})
  }
  view(token:string) {
    return this.app.inject({method:'GET',url:'/api/view',headers:{...headers,authorization:'Bearer ' + token}})
  }
}

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(os.tmpdir(),'waiter-share-'))
  const web = join(root,'dist')
  const share = new TestShare(web)
  t.after(async()=>{
    await share.stop()
    await rm(root,{recursive:true,force:true})
  })
  await mkdir(join(web,'assets'),{recursive:true})
  await writeFile(join(web,'index.html'),'<h1>Waiter</h1>')
  await writeFile(join(web,'assets','app-92x.js'),'console.log("Waiter")')
  await writeFile(join(root,'secret.txt'),'private')
  await symlink(join(root,'secret.txt'),join(web,'assets','linked.js'))
  return share
}

test('分享默认关闭，只提供查看器资源和配对后的一项任务',async t=>{
  const share=await fixture(t)
  assert.equal(share.info(),null)
  let views=0
  const info=await share.start('target',()=>({text:'hello',version:++views}))
  assert.equal(info.url,origin+'/#viewer')
  assert.match(info.code,/^\d{6}$/)
  assert.equal(info.chatId,'target')
  assert.equal((await share.app.inject({url:'/',headers})).body,'<h1>Waiter</h1>')
  assert.equal((await share.app.inject({url:'/assets/app-92x.js',headers})).statusCode,200)
  for(const url of ['/assets/linked.js','/assets/..%2f..%2fsecret.txt','/.env','/api/chat','/api/projects']){
    const response=await share.app.inject({url,headers})
    assert.equal(response.statusCode,404)
    assert.doesNotMatch(response.body,/private/)
  }
  assert.equal((await share.view('undefined')).statusCode,401)
  assert.equal((await share.pair('invalid')).statusCode,403)
  const result=await share.pair(info.code)
  assert.equal(result.statusCode,200)
  assert.equal(result.headers['cache-control'],'no-store')
  const {token}=result.json()
  assert.match(token,/^[\w-]{43}$/)
  assert.equal(share.info()?.code,'')
  assert.equal((await share.pair(info.code)).statusCode,410)
  assert.equal((await share.view('wrong')).statusCode,401)
  assert.equal(views,0)
  assert.deepEqual((await share.view(token)).json(),{text:'hello',version:1})
  assert.deepEqual((await share.view(token)).json(),{text:'hello',version:2})
  const old=share.app
  await share.start('second',()=>({text:'other'}))
  assert.equal((await share.view(token)).statusCode,401)
  await assert.rejects(old.inject({url:'/',headers}))
  await share.stop()
  assert.equal(share.info(),null)
  await assert.rejects(share.app.inject({url:'/',headers}))
})

test('只选择私有 IPv4，校验 Host、来源和网络',async t=>{
  const share=await fixture(t)
  const ip=(address:string)=>({address,family:'IPv4' as const,internal:false,netmask:'255.255.255.0',mac:'',cidr:''})
  t.mock.method(os,'networkInterfaces',()=>({en1:[ip('10.1.2.3')],en0:[ip('192.168.0.2')]}))
  await share.start('a',()=>({}))
  assert.equal(share.host,'192.168.0.2')
  for(const bad of [{...headers,host:'untrusted.example'},{...headers,origin:'https://untrusted.example'},{...headers,origin:'null'}]){
    assert.equal((await share.app.inject({url:'/',headers:bad})).statusCode,403)
  }
  assert.equal((await share.app.inject({url:'/',headers,remoteAddress:'203.0.113.2'})).statusCode,403)
  t.mock.method(os,'networkInterfaces',()=>({en0:[ip('203.0.113.1')]}))
  await share.start('b',()=>({}))
  assert.equal(share.host,'127.0.0.1')
})

test('限制配对尝试次数，超时后撤销配对码与访问令牌',async t=>{
  const share=await fixture(t)
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const info=await share.start('a',()=>({}))
  for(let i=0;i<5;i++) assert.equal((await share.pair('wrong')).statusCode,403)
  assert.equal((await share.pair(info.code)).statusCode,429)
  now+=5*60_000
  assert.equal((await share.pair(info.code)).statusCode,410)
  assert.equal(share.info(),null)
  const current=await share.start('b',()=>({}))
  const {token}=(await share.pair(current.code)).json()
  now=current.expires
  assert.equal((await share.view(token)).statusCode,410)
  assert.equal(share.info(),null)
})

test('启动中的分享可以立刻取消',async t=>{
  const share=await fixture(t)
  const starting=share.start('test',()=>({}))
  await share.stop()
  await assert.rejects(starting,/已取消分享/)
  assert.equal(share.info(),null)
})

test('手机配对后只能暂存一份草稿，不能直接发送任务',async t=>{
  const share=await fixture(t)
  let changes=0
  const info=await share.start('chat',()=>({title:'demo'}),()=>changes++)
  const send=(token:string,text:string)=>share.app.inject({method:'POST',url:'/api/draft',headers:{...headers,authorization:'Bearer '+token},payload:{text}})
  assert.equal((await send('invalid','测试')).statusCode,401)
  const {token}=(await share.pair(info.code)).json()
  assert.equal((await send(token,'第一条')).statusCode,200)
  assert.equal(changes,1)
  assert.equal((await send(token,'覆盖')).statusCode,409)
  share.clearDraft('other')
  assert.equal(share.info()?.draft,'第一条')
  share.clearDraft('chat')
  assert.equal(share.info()?.draft,undefined)
  assert.equal((await share.app.inject({method:'POST',url:'/api/run',headers:{...headers,authorization:'Bearer '+token},payload:{}})).statusCode,404)
})

test('只有电脑明确授权时，配对手机才能删除当前会话', async t=>{
  const share=await fixture(t)
  let deleted=0
  const remove=()=>{deleted++;return Promise.resolve()}
  const request=(token:string)=>share.app.inject({
    method:'DELETE',url:'/api/view',headers:{...headers,authorization:'Bearer '+token}
  })
  const first=await share.start('a',()=>({}))
  const oldToken=(await share.pair(first.code)).json().token
  assert.equal((await request(oldToken)).statusCode,404)
  const next=await share.start('b',()=>({}),()=>{},remove)
  const token=(await share.pair(next.code)).json().token
  assert.equal((await request(oldToken)).statusCode,401)
  assert.equal(deleted,0)
  assert.equal((await request(token)).statusCode,200)
  assert.equal(deleted,1)
  assert.equal(share.info(),null)
})
