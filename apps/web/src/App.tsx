import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react'
import {Popover} from 'radix-ui'
import { ArrowUp, Check, ChevronDown, CodeXml, Ellipsis, FileText, Folder, FolderPlus, LoaderCircle, MonitorSmartphone, PanelLeft, PanelRight, Pencil, Plus, Search, Settings, ShieldCheck, SlidersHorizontal, Square, SquarePen, Trash2, X, Box, ScanSearch, FlaskConical, ArrowUpRight, Paperclip, Cpu } from 'lucide-react'
import {ui,show,api,toast,type Chat,type Project,type Model,type State,type Live,type Message,type FilePreview} from './api'
import {Approval} from './Approval'
import {ProjectTree} from './ProjectTree'
import {Toolkit, PermissionPicker} from './Toolkit'
import {exportText} from './imports'
import {Puzzle, Download, Target} from 'lucide-react'
import {Dialogs,Files} from './Dialogs'
import {useVoice} from './Voice'
import {History} from './History'
const prompts=[
 {icon:ScanSearch,label:'分析项目',value:'分析这个项目的技术栈、目录结构和核心功能。',tone:'#e07432'},
 {icon:CodeXml,label:'审查代码',value:'审查项目中的核心代码，找出潜在问题并给出修复建议。',tone:'#507bd5'},
 {icon:FileText,label:'编写文档',value:'阅读项目文件并起草一份包含运行步骤的 README。',tone:'#8a6bcb'},
 {icon:FlaskConical,label:'生成测试',value:'分析项目的核心逻辑，列出值得测试的场景并生成测试用例。',tone:'#2c9a81'}
]
function MenuBox({button,children,align='start',side='bottom'}:{button:ReactNode;children:ReactNode;align?:'start'|'end';side?:'bottom'|'top'}){
 return <Popover.Root><Popover.Trigger asChild>{button}</Popover.Trigger><Popover.Portal><Popover.Content side={side} className="popup" align={align} sideOffset={6} collisionPadding={10} onCloseAutoFocus={e=>e.preventDefault()}>{children}</Popover.Content></Popover.Portal></Popover.Root>
}
function Item({children,action}:{children:ReactNode;action:()=>void}){
 return <Popover.Close className="line" onClick={action}>{children}</Popover.Close>
}
const empty:State={projects:[],models:[],chats:[],share:null,live:null}
function closeMobile(){if(window.innerWidth<=760)ui.setState({side:false,files:false})}
export default function App(){
 const {side,files,dialog,dark}=ui()
 const [data,set]=useState<State>(empty),[online,status]=useState(true)
 const [pid,selectProject]=useState(localStorage.getItem('waiter.project')||'')
 const [mid,selectModel]=useState(localStorage.getItem('waiter.model')||'')
 const [cid,select]=useState<string|undefined>(()=>sessionStorage.getItem('waiter.chat')||undefined),[history,messages]=useState<{id:string;list:Message[]}>()
 const [draft,write]=useState(''),[attachments,attach]=useState<FilePreview[]>([]),[sending,busy]=useState(false)
 const [target,chooseTarget]=useState<Chat|Project>()
 const [plugins,openPlugins]=useState(false),[full,unlock]=useState(false)
 const [preview,viewFile]=useState<FilePreview>()
 const [goals,goalsChanged]=useState<Record<string,string>>({})
 const input=useRef<HTMLTextAreaElement>(null),scroll=useRef<HTMLDivElement>(null)
 const seq=useRef(0),activeId=useRef(cid),follow=useRef(true)
 useEffect(()=>{
   if(cid)sessionStorage.setItem('waiter.chat',cid)
   else sessionStorage.removeItem('waiter.chat')
 },[cid])
 useEffect(()=>{
   const narrow=window.matchMedia('(max-width:760px)')
   narrow.addEventListener('change',closeMobile)
   return ()=>narrow.removeEventListener('change',closeMobile)
 },[])
 const firstSync=useRef(true)
 const reload=useCallback(async()=>{
  const key=++seq.current
  try{
    const next=await api<State>('state')
    if(key!==seq.current)return
    // Retain compatibility with a service still running during an upgrade.
    const hidden=new Set(localStorage.getItem('waiter.closed')?.split(',').filter(Boolean))
    next.projects=next.projects.filter(p=>p.id!=='demo'&&!hidden.has(p.id))
    next.models=next.models.filter(m=>!m.demo&&m.id!=='demo')
    next.chats=next.chats.filter(c=>c.projectId!=='demo'&&c.modelId!=='demo'&&!hidden.has(c.projectId))
    set(next);status(true)
    if(firstSync.current){
      firstSync.current=false
      const running=next.chats.find(c=>c.id===next.live?.chatId)
      if(!activeId.current&&running&&running.projectId===localStorage.getItem('waiter.project')){
        activeId.current=running.id
        select(running.id)
      }
    }
    const id=activeId.current
    if(!id)return
    if(!next.chats.some(c=>c.id===id)){unlock(false);activeId.current=undefined;select(undefined);messages(undefined);write('');attach([]);return}
    const detail=await api<{messages:Message[]}>('chats/'+id)
    if(key===seq.current&&id===activeId.current)messages({id,list:detail.messages})
  }catch{status(false)}
 },[])
 useEffect(()=>{
   void reload()
   const stream=new EventSource('/api/events')
   stream.onmessage=e=>{
    const batch=JSON.parse(e.data) as {type:string;live:Live|null}
    if(batch.type==='live')set(v=>({...v,live:batch.live}))
    else void reload()
   }
   stream.onerror=()=>status(false)
   return()=>stream.close()
 },[reload])
 useEffect(()=>{document.documentElement.dataset.mode=dark?'dark':'light'},[dark])
 const selected=data.chats.find(c=>c.id===cid)
 const project=data.projects.find(p=>p.id===(selected?.projectId??pid))||data.projects[0]
 const model=data.models.find(m=>m.id===(selected?.modelId??mid))||(!selected?data.models[0]:undefined)
 const modelCode=selected?.modelCode??model?.model
 const permissionKey=project&&model?'waiter.read.'+project.id+'.'+model.id:undefined
 const [,refreshPermission]=useState(0)
 const autoRead=!!permissionKey&&localStorage.getItem(permissionKey)==='1'
 useEffect(()=>{
   const sync=(e:StorageEvent)=>{if(e.key===permissionKey||!e.key)refreshPermission(v=>v+1)}
   window.addEventListener('storage',sync)
   return ()=>window.removeEventListener('storage',sync)
 },[permissionKey])
 function setAutoRead(enabled:boolean){
   if(!permissionKey)return
   if(enabled)localStorage.setItem(permissionKey,'1')
   else localStorage.removeItem(permissionKey)
   refreshPermission(v=>v+1)
 }
 const goalKey='waiter.goal.'+(project?.id||'')
 const goal=goals[goalKey]??localStorage.getItem(goalKey)??''
 function setGoal(text:string){localStorage.setItem(goalKey,text);goalsChanged(v=>({...v,[goalKey]:text}))}
 const live=data.live&&data.live.chatId===cid?data.live:null
 const list=history&&history.id===cid?history.list:[]
 const allMessages=live?[...list,live.reply]:list
 function focus(){
   requestAnimationFrame(()=>{
     if(!ui.getState().dialog&&!document.querySelector('[data-radix-popper-content-wrapper]'))input.current?.focus()
   })
 }
 function switchTo(next?:Chat,proj?:Project,conn?:Model){
   voice.stop();unlock(false);viewFile(undefined);openPlugins(false)
   const nextP=next?.projectId||proj?.id||project?.id||''
   const nextM=next?.modelId||conn?.id||model?.id||''
   selectProject(nextP);selectModel(nextM)
   localStorage.setItem('waiter.project',nextP);localStorage.setItem('waiter.model',nextM)
   activeId.current=next?.id;select(next?.id);messages(undefined)
   follow.current=true
   write('');attach([]);show(null);closeMobile()
   void reload();focus()
 }
 function newTask(){switchTo()}
 function actions(item:Chat|Project,action:'rename'|'remove'|'closeProject'){
   chooseTarget(item)
   show(action)
 }
 function afterRemoval(item:Chat|Project){
   if(!('projectId' in item)){
     if(!data.capabilities?.closeProject){
       const previous=localStorage.getItem('waiter.closed')||''
       localStorage.setItem('waiter.closed',[previous,item.id].filter(Boolean).join(','))
     }
     for(const conn of data.models)localStorage.removeItem('waiter.read.'+item.id+'.'+conn.id)
     if(project?.id===item.id){
       ui.setState({files:false})
       const next=data.projects.find(p=>p.id!==item.id)
       switchTo(undefined,next)
       if(!next){selectProject('');localStorage.removeItem('waiter.project')}
     }
   }else if(item.id===cid)newTask()
   void reload()
 }
 function useProject(p:Project){
   const hidden=localStorage.getItem('waiter.closed')
   if(hidden)localStorage.setItem('waiter.closed',hidden.split(',').filter(id=>id!==p.id).join(','))
   const last=data.chats.filter(c=>c.projectId===p.id).sort((a,b)=>b.updated-a.updated)[0]
   const previous=data.models.find(m=>m.id===last?.modelId)
   if(!project&&!selected){
     selectProject(p.id);localStorage.setItem('waiter.project',p.id)
     show(null);closeMobile();void reload();focus()
   }else switchTo(undefined,p,previous)
 }
 function useModel(m:Model){
   voice.stop()
   unlock(false)
   if(selected?.modelId===m.id){show(null);void reload();return}
   if(selected){switchTo(undefined,project,m);return}
   selectModel(m.id);localStorage.setItem('waiter.model',m.id)
   show(null);void reload();focus()
 }
 const transcript=allMessages.map(m=>'## '+(m.role==='assistant'?'Waiter':'我')+'\n\n'+m.text).join('\n\n')
 function addFiles(files:FilePreview[]){
   const next=[...attachments,...files]
   if(next.length>12||next.reduce((n,f)=>n+f.content.length,0)>26000){toast('一次最多引用 12 项，共 26,000 个字符');return}
   attach(next);closeMobile();focus()
 }
 function addFile(f:FilePreview){addFiles([f])}
 useEffect(()=>{
  function shortcut(e:KeyboardEvent){
   if(e.key==='Escape'&&!dialog)closeMobile()
   if(dialog||(!e.ctrlKey&&!e.metaKey))return
   if(e.key.toLowerCase()==='k'){e.preventDefault();show('search')}
   if(e.key.toLowerCase()==='n'){e.preventDefault();newTask()}
   if(e.key===','){e.preventDefault();show('settings')}
  }
  window.addEventListener('keydown',shortcut);return()=>window.removeEventListener('keydown',shortcut)
 })
 useEffect(()=>{
  const area=input.current
  if(area){area.style.height='0px';area.style.height=Math.min(area.scrollHeight,170)+'px'}
 },[draft,cid,dialog])
 useEffect(()=>{const el=scroll.current;if(el&&follow.current)el.scrollTop=el.scrollHeight},[history,live,cid])
 async function send(text=draft,spoken=false){
  if(!spoken)voice.stop()
  if(!text.trim()||sending||live)return
  if(!project){show('project');return}
  if(text.trim()==='/read'){toast('请在 /read 后输入想了解的问题');return}
  if(!model){show('models');return}
  if(data.live){toast('已有任务在运行中，请等待或停止后继续');return}
  const prompt=text.trim()+(goal?'\n\n项目目标：'+goal:'')+attachments.map(f=>'\n\n引用文件 '+f.path+'\n\n'+f.content).join('')
  if(prompt.length>32000){toast('消息和附件总长度不能超过 32,000 个字符');return}
  busy(true)
  try{
    const chat=await api<Chat & {replyId?:string}>('run',{chatId:cid,text:prompt,projectId:project.id,modelId:model.id})
    if(activeId.current!==cid)return
    select(chat.id);activeId.current=chat.id;follow.current=true
    write(current=>current===draft?'':current);attach(current=>current.filter(f=>!attachments.includes(f)))
    await reload()
    return chat
  }catch(err){toast(err)}finally{busy(false)}
 }
 const voice=useVoice({
   draft,blocked:!!dialog||!!preview||plugins||!online||(side&&innerWidth<=760),
   append:text=>{
     if(draft.length+text.length>32000)return toast('语音和草稿总长度超出限制')
     write(draft+text);focus()
   },
   talk:{
     problem:!project||!model?'请先选择项目和模型':full?'请先退出完全访问权限':
       draft.trim()||attachments.length?'请先处理已有草稿和附件':data.live||sending?'请等待当前任务结束':
       cid&&history?.id!==cid?'正在加载会话':'',
     scope:JSON.stringify([project?.id,model?.id,modelCode,goal,full]),
     chatId:cid,last:list.at(-1),running:!!data.live,send:text=>send(text,true)
   }
 })
 const newButton=<button className="nav new" onClick={newTask}><SquarePen/>新建任务<kbd>⌘ N</kbd></button>
 const fileAction=()=>{ui.setState({files:!files,...(innerWidth<=760?{side:false}:{})})}
 const taskMenu=selected&&<MenuBox align="end" button={<button className="icon" aria-label="任务菜单"><Ellipsis/></button>}>
 <Item action={()=>actions(selected,'rename')}><Pencil/>重命名</Item><Item action={()=>show('share')}><MonitorSmartphone/>手机查看</Item>
 <Item action={()=>exportText(selected.title,transcript)}><Download/>导出 Markdown</Item>
 <Item action={()=>actions(selected,'remove')}><Trash2/>删除会话</Item></MenuBox>
 const modelMenu=<MenuBox side="top" button={<button className="control model" title="选择模型"><Box/><span className="ellipse">{model?(modelCode||model.name):selected?'连接已移除':'选择模型'}</span><ChevronDown/></button>}>
 <small>{selected?'切换模型将新建任务':'选择模型'}</small>
 {data.models.map(m=><Item key={m.id} action={()=>useModel(m)}><Box/><span className="model-option ellipse" title={m.model}>
 <span className="ellipse">{m.model}</span>
 {m.name!==m.model&&<small className="ellipse">{m.name}</small>}
 </span>{m.id===model?.id&&<Check className="ml-auto"/>}</Item>)}
 <hr/><Item action={()=>show('models')}><SlidersHorizontal/>管理模型</Item></MenuBox>
 const inspecting=/^\/read(?:\s|$)/.test(draft.trimStart())
 const phoneDraft=cid&&data.share?.chatId===cid?data.share.draft:undefined
 async function resolvePhone(accept:boolean){
   if(accept&&phoneDraft){unlock(false);write(draft?draft+'\n'+phoneDraft:phoneDraft);focus()}
   await api('share/draft/clear',{chatId:cid}).catch(toast)
 }
 const composer=<div className="compose-wrap">
 {phoneDraft&&<div className="approval"><b><MonitorSmartphone/>手机草稿 · 仅添加到输入框</b><pre>{phoneDraft}</pre>
 <footer><button className="secondary" onClick={()=>resolvePhone(false)}>忽略</button><button className="primary" onClick={()=>resolvePhone(true)}>加入草稿</button></footer></div>}
 {live?.approvals.map(a=><Approval key={a.id} request={a} chatId={live.chatId}
   full={!!selected&&full&&permissionKey!==undefined} auto={!!selected && autoRead} enable={()=>setAutoRead(true)}/>)}
 {(!project||!model)&&<div className="setup-steps">
 {!project&&<button className="secondary" onClick={()=>show('project')}><FolderPlus/>打开项目</button>}
 {!model&&<button className="secondary" onClick={()=>show('models')}><Cpu/>连接模型</button>}
 </div>}
 <div className="composer">
 {inspecting&&<button className="read-notice" onClick={()=>write(draft.trimStart().replace(/^\/read\s*/,''))} title="退出只读分析"><ShieldCheck/><span>本轮自动阅读项目并发给当前模型，禁用命令和写入</span><X/></button>}
 {goal&&<button className="goal-chip" onClick={()=>{if(window.confirm('清除此项目目标？'))setGoal('')}} title={goal}><Target/><span className="ellipse">{goal}</span><X/></button>}
 {!!attachments.length&&<div className="references">{attachments.map((f,i)=><div className="attachment" key={i}>
 <button title="预览附件" onClick={()=>viewFile(f)}><Paperclip/><span className="ellipse">{f.path}</span></button>
 <button aria-label={'移除 '+f.path} onClick={()=>attach(attachments.filter((_,n)=>i!==n))}><X/></button></div>)}</div>}
 {voice.panel}
 <textarea ref={input} aria-label="任务内容" value={draft} rows={1} placeholder={cid?'继续描述你的需求…':'描述你的任务，或输入 / 查看快捷指令'} onChange={e=>{voice.stop();write(e.target.value)}} maxLength={32000} onKeyDown={e=>{
  if(e.nativeEvent.isComposing)return
  if(e.key==='Escape'&&draft==='/')write('')
  if(e.key==='Enter'&&!e.shiftKey&&draft!=='/'&&innerWidth>650){e.preventDefault();void send()}
 }}/>
 {draft==='/'&&<div className="slash popup">{prompts.map(p=><button className="line" key={p.label} onClick={()=>{write(p.label==='分析项目'?'/read '+p.value:p.value);focus()}}><p.icon/>{p.label}</button>)}</div>}
 <div className="toolbar">
 <Toolkit key={project?.id} project={project?.name||''} draft={draft} write={write} goal={goal} setGoal={setGoal} add={addFiles} transcript={transcript} plugins={plugins} closePlugins={()=>openPlugins(false)}/>
 {project&&model&&<PermissionPicker auto={autoRead} enable={setAutoRead} full={full} unlock={unlock} reading={inspecting}/>}
 {modelMenu}
 {voice.buttons}
 {live?<button className="send" title="停止任务" onClick={()=>{voice.stop();void api('stop',{chatId:cid}).catch(toast)}}><Square size={14} fill="currentColor"/></button>:
 <button aria-label="发送任务" className="send" disabled={!draft.trim()||sending||!online} onClick={()=>send()}>{sending?<LoaderCircle className="spin"/>:<ArrowUp/>}</button>}
 </div></div>
 </div>
 return <div className="app">
 {side&&<><button className="mobile-cover" aria-label="收起侧栏" onClick={closeMobile}/><aside className="sidebar">
 <div className="brand"><img src="/waiter.svg" alt=""/><strong>Waiter</strong><button className="icon ml-auto" onClick={()=>ui.setState({side:false})} title="收起侧栏"><PanelLeft/></button></div>
 {newButton}
 <button className="nav" onClick={()=>show('search')}><Search/>搜索任务<kbd>⌘ K</kbd></button>
 <button className="nav" onClick={()=>{closeMobile();openPlugins(true)}}><Puzzle/>插件与技能</button>
 <div className="group-title">项目<button title="打开项目" className="icon" onClick={()=>show('project')}><FolderPlus/></button></div>
 <ProjectTree data={data} projectId={project?.id} chatId={cid} open={c=>switchTo(c)} create={useProject} actions={actions}/>
 <div className="sidefoot"><button className="nav" onClick={()=>show('models')}><Box/>模型连接</button>
 <button className="nav" onClick={()=>show('settings')}><Settings/>设置<kbd>⌘ ,</kbd></button></div>
 </aside></>}
 <main>
 <header className="top">
 {!side&&<button className="icon" title="展开侧栏" onClick={()=>ui.setState({side:true})}><PanelLeft/></button>}
 <MenuBox button={<button className="control directory" title="切换项目"><Folder/><span className="ellipse">{project?.name||'选择项目'}</span><ChevronDown/></button>}>
 <small>选择项目</small>
 {data.projects.map(p=><Item key={p.id} action={()=>useProject(p)}><Folder/><span className="ellipse">{p.name}</span>{p.id===project?.id&&<Check className="ml-auto"/>}</Item>)}
 <hr/><Item action={()=>show('project')}><FolderPlus/>打开项目</Item></MenuBox>
 {selected&&<><span className="divider">/</span><span className="page-title ellipse">{selected.title}</span></>}
 <div className="tools">{taskMenu}
 <button className={'icon '+(data.share?'active':'')} onClick={()=>show('share')} title="手机查看"><MonitorSmartphone/></button>
 <button className={'control '+(files?'active':'')} title="项目文件" onClick={()=>project?fileAction():show('project')}><PanelRight/><span>文件</span></button>
 </div>
 </header>
 {!online&&<div className="offline">连接已断开，正在重连…</div>}
 {!cid?<div className="stage"><section className="welcome">
 <div className="greeting"><div className="mark"><img src="/waiter.svg" alt=""/></div>
 <h1>今天想做点什么？</h1></div>
 {composer}
 <div className="suggestions">{prompts.map(p=><button key={p.label} onClick={()=>{write(p.label==='分析项目'?'/read '+p.value:p.value);focus()}}><p.icon style={{color:p.tone}}/>{p.label}</button>)}</div>
 </section></div>:<>
 <div className="conversation" ref={scroll} onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<100}}>
 <History voice={voice} messages={allMessages} modelCode={modelCode} running={!!live}/></div>
 <div className="bottom">{composer}</div></>}
 </main>
 {files&&project&&<Files key={project.id} project={project} close={()=>ui.setState({files:false})} attach={addFile}/>}
 {preview&&<><button aria-label="关闭预览" className="shade" onClick={()=>viewFile(undefined)}/><section className="dialog preview"><header><b className="ellipse">{preview.path}</b><button className="icon" onClick={()=>viewFile(undefined)}><X/></button></header><pre>{preview.content}</pre></section></>}
 {dialog&&<Dialogs key={dialog} data={data} reload={reload} current={selected} autoRead={autoRead} setAutoRead={setAutoRead} workspace={project} model={model?.id||''} open={c=>switchTo(c)} project={useProject} pick={useModel} target={target} removed={afterRemoval}/>}
 </div>
}
