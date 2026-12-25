import {useEffect,useState,useRef,type ReactNode} from 'react'
import {Dialog,Popover} from 'radix-ui'
import {BookOpen, Check, FileText, Folder, Plus, Target, Lightbulb, PenTool, Puzzle, ScanSearch, Trash2, X, Download, Paperclip, ListChecks, FileBox, ShieldCheck, ChevronDown, LockKeyhole, ShieldAlert, Sparkles, ArrowUpRight} from 'lucide-react'
import {show,toast,ui,type FilePreview} from './api'
import {parseFile,figmaContext,exportText} from './imports'

function Panel({name,children,close}:{name:string;children:ReactNode;close:()=>void}){
 return <Dialog.Root open onOpenChange={on=>{if(!on)close()}}><Dialog.Portal>
 <Dialog.Overlay className="shade"/><Dialog.Content className="dialog studio" aria-describedby={undefined}>
 <header><Dialog.Title>{name}</Dialog.Title><button className="icon" title="关闭" onClick={close}><X/></button></header>
 {children}</Dialog.Content></Dialog.Portal></Dialog.Root>
}
function FigmaMark(){
 return <svg viewBox="0 0 20 25" aria-hidden="true"><path d="M10 1H6a4 4 0 0 0 0 8h4" fill="#f24e1e"/><path d="M10 1h4a4 4 0 0 1 0 8h-4" fill="#ff7262"/><path d="M10 9H6a4 4 0 0 0 0 8h4" fill="#a259ff"/><circle cx="14" cy="13" r="4" fill="#1abcfe"/><path d="M10 17H6a4 4 0 1 0 4 4" fill="#0acf83"/></svg>
}
export function PermissionPicker({auto,enable,full,unlock,demo,reading}:{auto:boolean;enable:(v:boolean)=>void;full:boolean;unlock:(v:boolean)=>void;demo:boolean;reading:boolean}){
 const [open,set]=useState(false)
 const [warning,warn]=useState(false)
 const active=full?2:auto?1:0
 const choices=[
   {icon:LockKeyhole,title:'请求批准',text:'普通对话中，每次工具调用前询问'},
   {icon:ShieldCheck,title:'帮我批准',text:'自动阅读项目，执行命令和写入仍需确认'},
   {icon:ShieldAlert,title:'完全访问权限',text:'本次聊天自动批准命令和编辑，可能访问项目外文件和网络'}
 ]
 function choose(i:number){
   set(false)
   if(i===2){if(!full)warn(true);return}
   unlock(false);enable(i===1)
 }
 return <><Popover.Root open={open} onOpenChange={set}><Popover.Trigger asChild>
 <button title="工具权限" className={'control policy'+(full?' danger':'')}><ShieldCheck/><span>{reading?'只读分析':demo?'演示权限':choices[active].title}</span><ChevronDown/></button>
 </Popover.Trigger><Popover.Portal><Popover.Content className="popup permit-menu" side="top" align="start" collisionPadding={12} sideOffset={8}>
 <small>如何批准 Waiter 的操作？<button onClick={()=>{set(false);show('permission')}}>了解更多</button></small>
 {demo?<p className="note">演示仅可读取示例 README。选用真实模型后可设置权限。</p>:choices.map((item,i)=>
 <button key={item.title} className={'pick-line'+(i===2?' danger':'')} onClick={()=>choose(i)}>
 <item.icon/><span>{item.title}<small>{item.text}</small></span>{active===i&&<Check/>}</button>)}
 </Popover.Content></Popover.Portal></Popover.Root>
 {warning&&<Panel name="允许完全访问？" close={()=>warn(false)}>
 <p>此聊天中的模型将以你的系统用户权限执行命令，可能修改或删除文件、联网以及读取项目以外的数据。仅在信任项目和模型时使用。</p>
 <p className="note">当前正在等待的工具也会获批。切换聊天、项目、模型或刷新页面后失效。只读分析仍禁止命令和写入。</p>
 <footer><button onClick={()=>warn(false)} className="secondary">取消</button><button className="primary risky" onClick={()=>{warn(false);unlock(true)}}>仅为本次聊天开启</button></footer>
 </Panel>}
 </>
}

type Props={
 draft:string;write:(t:string)=>void;goal:string;setGoal:(g:string)=>void;add:(files:FilePreview[])=>void
 transcript:string;mobile?:boolean;demo?:boolean;project:string;plugins?:boolean;closePlugins?:()=>void
}
type Skill={name:string;text:string}
function savedSkills():Skill[]{try{return JSON.parse(localStorage.getItem('waiter.skills')||'[]')}catch{return []}}
type View='goal'|'figma'|'sketch'|'skills'|'plugins'|'notes'
const plugins=[
 {id:'figma',name:'Figma',icon:FigmaMark,summary:'导入图层、颜色与排版',color:'#098c7b'},
 {id:'doc',name:'Documents',icon:FileText,summary:'提取 Word 和 Markdown 正文',color:'#4576ea'},
 {id:'pdf',name:'PDF',icon:FileBox,summary:'在本机读取 PDF 文本',color:'#e56356'},
 {id:'notes',name:'笔记',icon:BookOpen,summary:'编写或下载 Markdown',color:'#d6922b'}
] as const
export function Toolkit({draft,write,goal,setGoal,add,transcript,mobile,demo,project,plugins:external,closePlugins}:Props){
 const [open,menu]=useState(false),[view,set]=useState<View>(),[a,A]=useState(''),[b,B]=useState(''),[loading,busy]=useState(false)
 const [skills,save]=useState(savedSkills)
 const [paths,draw]=useState<string[]>([])
 const dragging=useRef(false),file=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null)
 const current=external?'plugins':view
 const close=()=>{set(undefined);closePlugins?.();A('');B('');draw([])}
 function enter(v:View){menu(false);closePlugins?.();set(v);A(v==='goal'?goal:'');B(v==='skills'||v==='notes'?draft:'')}
 function saveSkills(list:Skill[]){localStorage.setItem('waiter.skills',JSON.stringify(list));save(list)}
 function pick(kind:string){
   close();menu(false)
   if(kind==='folder'){folder.current?.setAttribute('webkitdirectory','');folder.current?.click();return}
   if(!file.current)return
   file.current.accept=kind==='pdf'?'.pdf':kind==='doc'?'.docx,.md,.txt,.csv,.json,.rst':''
   file.current.click()
 }
 async function load(files:File[]){
   if(!files.length)return
   busy(true)
   try{
     const accepted:FilePreview[]=[]
     let size=0,reason=''
     for(const f of files.slice(0,200)){
       if(accepted.length===12)break
       try{
         const item=await parseFile(f)
         if(size+item.content.length>26000)continue
         size+=item.content.length
         accepted.push(item)
       }catch(e){reason=(e as Error).message}
     }
     if(accepted.length)add(accepted)
     if(accepted.length!==files.length)toast(accepted.length?'已添加 '+accepted.length+' 个文件，跳过超限、敏感或不支持的文件':reason||'没有可导入的文件')
   }finally{busy(false)}
 }
 useEffect(()=>{
  if(mobile)return
  function shortcut(e:KeyboardEvent){
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='u'&&!document.querySelector('[role=dialog]')){e.preventDefault();pick('text')}
  }
  window.addEventListener('keydown',shortcut)
  return ()=>window.removeEventListener('keydown',shortcut)
 })
 function insert(text:string){write([draft,text].filter(Boolean).join('\n'));close();menu(false)}
 function openPlugin(id:string){
   if(id==='figma'||id==='notes')enter(id)
   else pick(id)
 }
 const renderPlugins=plugins.filter(p=>!mobile||p.id!=='figma').map(p=><button className="line palette-line" key={p.id} onClick={()=>openPlugin(p.id)}><p.icon style={{color:p.color}}/>{p.name}<span>{p.summary}</span></button>)
 const actions=[
   {icon:Paperclip,name:'添加文件',info:'⌘ U',run:()=>pick('text')},
   {icon:Folder,name:'导入文件夹',info:'最多 12 个文本文件',run:()=>pick('folder')},
   ...(!mobile?[{icon:FileText,name:'引用项目文件',info:'从当前项目选择',run:()=>ui.setState({files:true,side:innerWidth>760&&ui.getState().side})},
   {icon:Target,name:'目标',info:goal?'编辑项目目标':'跟随此项目的对话',run:()=>enter('goal')}]:[]),
   {icon:Lightbulb,name:'计划',info:'先拆解步骤和验收标准',run:()=>{write((demo?'':'/read ')+'请先制定计划，列出具体步骤、依赖、风险和验收标准，暂不修改文件。\n'+draft.replace(/^\/read\s*/,''))}},
   ...(!demo?[{icon:ScanSearch,name:'只读分析',info:'禁用命令和写入',run:()=>write('/read '+draft.trimStart().replace(/^\/read\s*/,''))}]:[]),
   {icon:ListChecks,name:'录制技能',info:'保存指令，随时复用',run:()=>enter('skills')},
   {icon:PenTool,name:'绘图',info:'附加一张 SVG 草图',run:()=>enter('sketch')}
 ]
 return <>
 <input hidden multiple type="file" ref={file} onChange={e=>{void load(Array.from(e.target.files||[]));e.target.value=''}}/>
 <input hidden multiple type="file" ref={folder} onChange={e=>{void load(Array.from(e.target.files||[]));e.target.value=''}}/>
 <Popover.Root open={open} onOpenChange={menu}><Popover.Trigger asChild><button title="添加上下文" className="icon add" disabled={loading}><Plus/></button></Popover.Trigger>
 <Popover.Portal><Popover.Content className="popup palette" side="top" align="start" sideOffset={9} collisionPadding={10} onCloseAutoFocus={e=>e.preventDefault()}>
 <small>添加</small>{actions.map(item=><button className="line palette-line" key={item.name} onClick={()=>{menu(false);item.run()}}><item.icon/>{item.name}<span>{item.info}</span></button>)}
 {!!skills.length&&<small>我的技能</small>}{skills.map(s=><button key={s.name} className="line palette-line" onClick={()=>insert(s.text)}><Sparkles/>{s.name}</button>)}
 <small>插件</small>{renderPlugins}
 </Popover.Content></Popover.Portal></Popover.Root>
 {current==='plugins'&&<Panel name="插件与技能" close={close}><p className="note">选取资料后先预览，发送消息时才会交给模型。</p>{renderPlugins}<hr/><button className="line" onClick={()=>enter('skills')}><Puzzle/>管理技能<ArrowUpRight className="ml-auto"/></button></Panel>}
 {current==='goal'&&<Panel name="项目目标" close={close}><p className="note">{project} · 自动附加到这个项目后续的消息中</p>
 <textarea maxLength={800} placeholder="例如：为离线环境优化，避免引入外部依赖" value={a} onChange={e=>A(e.target.value)}/>
 <footer><button className="secondary" onClick={()=>{setGoal('');close()}}>清除</button><button className="primary" onClick={()=>{setGoal(a.trim());close()}}>保存目标</button></footer></Panel>}
 {current==='skills'&&<Panel name="录制技能" close={close}>
 <p className="note">将常用指令存到此浏览器的「＋」菜单。点击技能会把指令放进输入框。</p>
 {skills.map(s=><div key={s.name} className="skill-row"><button className="line" onClick={()=>insert(s.text)}><Sparkles/>{s.name}</button><button className="icon" aria-label={'删除'+s.name} onClick={()=>saveSkills(skills.filter(x=>x!==s))}><Trash2/></button></div>)}
 <input placeholder="技能名称" value={a} maxLength={30} onChange={e=>A(e.target.value)}/><textarea placeholder="写下想复用的步骤" maxLength={6000} value={b} onChange={e=>B(e.target.value)}/>
 <footer><button className="primary" disabled={!a.trim()||!b.trim()} onClick={()=>{saveSkills([{name:a.trim(),text:b.trim()},...skills.filter(x=>x.name!==a.trim())]);close();toast('已存入我的技能')}}>保存技能</button></footer></Panel>}
 {current==='figma'&&<Panel name="导入 Figma 图层" close={close}>
 <p className="note">复制选中图层的链接。令牌仅直接发送至 Figma，需有 file_content:read 权限，不保存到 Waiter。</p>
 <input placeholder="https://www.figma.com/design/…?node-id=…" value={a} onChange={e=>A(e.target.value)}/>
 <input type="password" autoComplete="off" placeholder="Figma 个人访问令牌" value={b} onChange={e=>B(e.target.value)}/>
 <footer><button className="primary" disabled={loading||!a||!b} onClick={async()=>{busy(true);try{const item=await figmaContext(a,b);add([item]);close()}catch(e){toast(e)}finally{busy(false)}}}>{loading?'正在读取…':'导入设计信息'}</button></footer></Panel>}
 {current==='notes'&&<Panel name="Markdown 笔记" close={close}><input value={a} placeholder="笔记名称" onChange={e=>A(e.target.value)}/><textarea value={b} placeholder="在这里写笔记…" onChange={e=>B(e.target.value)}/>
 <footer>{transcript&&<button className="secondary" onClick={()=>B(transcript)}>导入本次聊天</button>}<button className="secondary" disabled={!b} onClick={()=>exportText(a||'笔记',b)}><Download/>下载</button><button className="primary" disabled={!b||b.length>24000} onClick={()=>{add([{path:(a||'笔记')+'.md',content:b,language:'md'}]);close()}}>附加</button></footer></Panel>}
 {current==='sketch'&&<Panel name="绘制草图" close={close}><p className="note">用鼠标或手指勾勒布局，作为 SVG 路径文本发送给模型。</p>
 <svg className="sketch" viewBox="0 0 560 320" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);dragging.current=true;const pt=point(e);draw(v=>[...v,'M'+pt])}} onPointerMove={e=>{if(!dragging.current)return;const pt=point(e);draw(v=>[...v.slice(0,-1),v[v.length-1]+' L'+pt])}} onLostPointerCapture={()=>dragging.current=false}>{paths.map((d,i)=><path key={i} d={d} stroke="#413e60" strokeWidth="3" strokeLinecap="round" fill="none"/>)}</svg>
 <footer><button className="secondary" onClick={()=>draw(paths.slice(0,-1))}>撤销</button><button className="primary" disabled={!paths.length} onClick={()=>{add([{path:'草图.svg',language:'svg',content:'<svg viewBox="0 0 560 320">'+paths.map(s=>'<path fill="none" stroke="black" d="'+s+'"/>').join('')+'</svg>'}]);close()}}>附加草图</button></footer></Panel>}
 </>
}
function point(e:React.PointerEvent<SVGSVGElement>){
 const r=e.currentTarget.getBoundingClientRect()
 return Math.round(560*(e.clientX-r.left)/r.width)+' '+Math.round(320*(e.clientY-r.top)/r.height)
}
