import Fastify from 'fastify'
import serve from '@fastify/static'
import {z} from 'zod'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import type {ServerResponse} from 'node:http'
import {run,removeSession,type Model} from './engine/index.js'
import {browse,roots,openDirectory,readText,listFiles} from './workspace.js'
import {Store,msg,type Project,type Chat,type Message} from './store.js'
import {Share} from './share.js'

class Problem extends Error {
 constructor(text:string,public statusCode=400){super(text)}
}
async function fileOp<T>(fn:Promise<T>){
 try{return await fn}catch(e){throw new Problem((e as Error).message)}
}
const id=z.string().min(1).max(90)
const label=z.string().trim().min(1).max(80)
const directory=z.string().min(1).max(3000)
const modelSchema=z.object({
 id:id.optional(),name:label,model:z.string().trim().min(1).max(250),
 baseUrl:z.string().url().max(1000).transform(s=>s.replace(/\/+$/,'')).refine(s=>{
 const u=new URL(s)
 return !u.username&&!u.password&&!u.search&&!u.hash && (u.protocol==='https:'||
   (u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))
 }),
 apiKey:z.string().trim().max(4096).optional()
})
interface Active {
 chatId:string;reply:Message;cancel:AbortController;done?:Promise<void>
 pending:Map<string,{description:string;resolve:(b:boolean)=>void}>
}
export async function build(dataDir:string,webRoot:string){
 const db=new Store(dataDir)
 const share=new Share(webRoot)
 const app=Fastify({logger:false,bodyLimit:128*1024,forceCloseConnections:'idle'})
 let active:Active|null=null
 const subscribers=new Set<ServerResponse>()
 const notify=(type:'change'|'live')=>{
  const payload='data: '+JSON.stringify({type,live:live()})+'\n\n'
  for(const stream of subscribers){
   if(stream.writableLength>2*1024*1024){stream.destroy();subscribers.delete(stream)}
   else stream.write(payload)
  }
 }
 const live=()=>active?{chatId:active.chatId,reply:active.reply,
   approvals:[...active.pending].map(([id,{description}])=>({id,description}))}:null
 const ping=setInterval(()=>{for(const s of subscribers)s.write(': keepalive\n\n')},15000).unref()
 app.addHook('preClose',async()=>{
   clearInterval(ping)
   for(const s of subscribers)s.end()
   await share.stop()
   active?.cancel.abort()
   await active?.done
 })
 app.addHook('onClose',async()=>{db.db.close()})
 app.setErrorHandler((err,_,reply)=>{
  if(err instanceof Problem)return reply.code(err.statusCode).send({error:err.message})
  if(err instanceof z.ZodError)return reply.code(400).send({error:'请检查输入。模型地址请使用 HTTPS 或本机 HTTP 地址。'})
  if(err instanceof Error&&'statusCode' in err&&Number(err.statusCode)<500)return reply.code(400).send({error:'请求格式不正确'})
  return reply.code(500).send({error:'本地服务无法完成操作，请检查配置和目录权限'})
 })
 app.addHook('onRequest',async(req,res)=>{
  const host=req.headers.host||''
  if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))throw new Problem('只允许本机访问',403)
  const origin=req.headers.origin
  if((origin&&origin!=='http://'+host)||req.headers['sec-fetch-site']==='cross-site')throw new Problem('拒绝跨站请求',403)
  res.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY')
   .header('Content-Security-Policy',"default-src 'self'; worker-src 'self' blob:; connect-src 'self' https://api.figma.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
  if(req.url.startsWith('/api/')){
   res.header('Cache-Control','no-store')
   if(req.method!=='GET'&&req.headers['x-waiter']!=='1')throw new Problem('缺少本地请求标记',403)
  }
 })
 const must=<T>(kind:string,key:string)=>{
   const record=db.get<T>(kind,key)
   if(!record)throw new Problem('记录已不存在',404)
   return record
 }
 const project=(key:string)=>must<Project>('project',key)
 const chat=(key:string)=>must<Chat>('chat',key)
 const model=(key:string)=>must<Model>('model',key)
 const deleting=new Set<string>()
 function ensureIdle(id:string){
  if(active?.chatId===id)throw new Problem('请先停止正在运行的会话',409)
  if(deleting.has(id))throw new Problem('正在删除会话，请稍候',409)
 }
 async function deleteChat(key:string,phone=false){
  const target=chat(key)
  ensureIdle(key)
  deleting.add(key)
  try {
   if(target.engineId)await removeSession(join(db.dir,'engine'),target.engineId)
   db.remove('chat',key)
   if(!phone&&share.info()?.chatId===key)await share.stop()
   notify('change')
   return {ok:true}
  }finally{deleting.delete(key)}
 }
 const publicChat=({engineId,...c}:Chat)=>c
 const snapshot=(key:string)=>{
  const {title,modelId,modelName,modelCode,updated}=chat(key)
  const code = modelCode ?? db.get<Model>('model',modelId)?.model
  const messages=db.messages(key)
  if(active?.chatId===key)messages.push(active.reply)
  return {title,modelName,modelCode:code,updated,running:active?.chatId===key,messages:messages.map(({steps,...m})=>({...m,steps:steps.map(s=>({...s,detail:''}))}))}
 }
 app.get('/api/health',async()=>({ok:true,engine:'@opencode/sdk',version:'0.1.2'}))
 app.get('/api/state',async()=>{
  // Old sample records stay on disk. Never expose them as selectable workspaces.
  const projects=db.all<Project>('project').filter(p=>p.id!=='demo'&&!p.closed)
  const ids=new Set(projects.map(p=>p.id))
  return {projects,chats:db.all<Chat>('chat').filter(c=>ids.has(c.projectId)&&c.modelId!=='demo').map(publicChat),
   models:db.all<Model>('model').map(m=>({...m,hasKey:db.keys.has(m.id)})),live:live(),share:share.info(),
   capabilities:{closeProject:true,phoneDelete:true}}
 })
 app.get('/api/events',async(req,res)=>{
  res.hijack()
  const stream=res.raw
  stream.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Content-Type-Options':'nosniff'})
  subscribers.add(stream)
  stream.write('data: '+JSON.stringify({type:'sync',live:live()})+'\n\n')
  stream.on('close',()=>subscribers.delete(stream))
 })
 app.get('/api/browse',async(req)=>{
  const {path}=z.object({path:z.string().max(3000).optional()}).parse(req.query)
  const dirs=await fileOp(roots())
  return {...dirs,...await fileOp(browse(path||dirs.desktop))}
 })
 app.post('/api/projects',async req=>{
  const {path}=z.object({path:directory}).parse(req.body)
  const found=await fileOp(openDirectory(path))
  const item:Project=db.all<Project>('project').find(p=>p.id!=='demo'&&p.path===found.path)||{...found,id:randomUUID()}
  delete item.closed
  db.put('project',item);notify('change');return item
 })
 app.delete<{Params:{id:string}}>('/api/projects/:id',async req=>{
  const p=project(req.params.id)
  if(active&&chat(active.chatId).projectId===p.id)throw new Problem('请先停止项目中运行的会话',409)
  db.put('project',{...p,closed:true})
  const shared=share.info()
  if(shared&&db.get<Chat>('chat',shared.chatId)?.projectId===p.id)await share.stop()
  notify('change')
  return {ok:true}
 })
 app.get<{Params:{id:string}}>('/api/projects/:id/files',async(req)=>{
  const root=project(req.params.id)
  const {path,read}=z.object({path:z.string().max(3000).default(''),read:z.string().optional()}).parse(req.query)
  return read==='1'?fileOp(readText(root.path,path)):fileOp(listFiles(root.path,path))
 })
 app.post('/api/models',async(req)=>{
  const {apiKey,...m}=modelSchema.parse(req.body)
  if(m.id&&active&&chat(active.chatId).modelId===m.id)throw new Problem('请等待当前任务完成')
  const old=m.id?model(m.id):null
  const next={...m,id:m.id||randomUUID()}
  // Existing sessions must never silently send their history to a different service.
  if(old&&(old.baseUrl!==m.baseUrl||old.model!==m.model))throw new Problem('请新增连接来切换接口地址或模型')
  if(apiKey)db.keys.set(next.id,apiKey)
  else if(apiKey==='')db.keys.delete(next.id)
  db.put('model',next);notify('change')
  return {...next,hasKey:db.keys.has(next.id)}
 })
 app.delete<{Params:{id:string}}>('/api/models/:id',async(req)=>{
  const key=req.params.id
  if(active&&chat(active.chatId).modelId===key)throw new Problem('此连接正在使用')
  db.remove('model',key);notify('change');return {ok:true}
 })
 app.get<{Params:{id:string}}>('/api/chats/:id',async req=>({chat:publicChat(chat(req.params.id)),messages:db.messages(req.params.id)}))
 app.patch<{Params:{id:string}}>('/api/chats/:id',async req=>{
  const current=chat(req.params.id)
  if(deleting.has(current.id))throw new Problem('会话正在删除',409)
  db.put('chat',{...current,title:z.object({title:label}).parse(req.body).title});notify('change');return {ok:true}
 })
 app.delete<{Params:{id:string}}>('/api/chats/:id',async req=>deleteChat(req.params.id))
 async function perform(task:Active,c:Chat,p:Project,m:Model,text:string){
  const {reply,pending,cancel}=task
  const timeout=setTimeout(()=>cancel.abort('timeout'),20*60*1000)
  let throttled:NodeJS.Timeout|undefined
  try{
   await run({directory:p.path,dataDir:join(db.dir,'engine'),sessionId:c.engineId,
    model:{...m,apiKey:db.keys.get(m.id)},text,signal:cancel.signal,
    approve:(id,description)=>new Promise<boolean>(resolve=>{
     if(cancel.signal.aborted)return resolve(false)
     pending.set(id,{description,resolve});notify('live')
    }),
    emit(event){
     if(event.type==='session'){db.put('chat',{...chat(c.id),engineId:event.id});return}
     if(event.type==='delta')reply.text+=event.text
     if(event.type==='tool'){
      const {type,...step}=event
      const found=reply.steps.find(t=>t.id===step.id)
      if(found)Object.assign(found,step);else reply.steps.push(step)
     }
     throttled??=setTimeout(()=>{throttled=undefined;notify('live')},45)
    }
   })
  }catch(e){
   reply.error=cancel.signal.aborted?cancel.signal.reason==='timeout'?'任务超时':'任务已停止':(e as Error).message.slice(0,500)
  }finally{
   clearTimeout(timeout);clearTimeout(throttled)
   for(const p of pending.values())p.resolve(false)
   for(const step of reply.steps)if(step.status==='running')step.status='error'
   db.append(c.id,reply)
   active=null
   notify('change')
  }
 }
 app.post('/api/run',async(req)=>{
  const input=z.object({chatId:id.optional(),projectId:id,modelId:id,text:z.string().trim().min(1).max(32000)}).parse(req.body)
  const p=project(input.projectId)
  const m=model(input.modelId)
  if(p.closed||p.id==='demo')throw new Problem('请先打开项目')
  const c:Chat=input.chatId?chat(input.chatId):{
   id:randomUUID(),projectId:p.id,modelId:m.id,modelName:m.name,updated:Date.now(),title:input.text.replace(/^\/read\s+/,'').split('\n')[0].slice(0,46)}
  if(c.projectId!==p.id||c.modelId!==m.id)throw new Problem('切换项目或模型后请新建任务')
  if(active)throw new Problem('已有任务运行中，请先等待或停止',409)
  if(deleting.has(c.id))throw new Problem('会话正在删除',409)
  c.modelCode=m.model
  c.updated=Date.now();db.put('chat',c)
  db.append(c.id,msg('user',input.text))
  const task:Active={chatId:c.id,cancel:new AbortController(),reply:msg('assistant'),pending:new Map()}
  active=task
  notify('change')
  task.done=perform(task,c,p,m,input.text)
  return {...publicChat(c),replyId:task.reply.id}
 })
 app.post('/api/stop',async(req)=>{
  const {chatId}=z.object({chatId:id}).parse(req.body)
  if(active?.chatId===chatId)active.cancel.abort()
  return {ok:true}
 })
 app.post('/api/approval',async(req)=>{
  const input=z.object({chatId:id,id,allow:z.boolean()}).parse(req.body)
  const decision=active?.pending.get(input.id)
  if(!active||active.chatId!==input.chatId||!decision)throw new Problem('审批已结束')
  active.pending.delete(input.id);decision.resolve(input.allow);notify('live')
  return {ok:true}
 })
 app.post('/api/share',async(req)=>{
  const {chatId,allowDelete}=z.object({chatId:id,allowDelete:z.boolean().default(false)}).parse(req.body)
  const target=chat(chatId)
  if(project(target.projectId).closed||deleting.has(chatId))throw new Problem('会话不可用')
  const info=await share.start(chatId,()=>({...snapshot(chatId),allowDelete}),()=>notify('change'),
   allowDelete?()=>deleteChat(chatId,true):undefined)
  if(!db.get('chat',chatId)||project(target.projectId).closed){await share.stop();throw new Problem('会话不可用')}
  notify('change');return info
 })
 app.post('/api/share/draft/clear',async req=>{
  const {chatId}=z.object({chatId:id}).parse(req.body)
  share.clearDraft(chatId);notify('change');return {ok:true}
 })
 app.delete('/api/share',async()=>{await share.stop();notify('change');return {ok:true}})
 await app.register(serve,{root:webRoot,dotfiles:'deny',index:'index.html'})
 return app
}
