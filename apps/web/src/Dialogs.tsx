import {useState,useEffect,type ReactNode} from 'react'
import {Dialog} from 'radix-ui'
import {ArrowUp,Check,ChevronRight,Copy,Folder,FolderClosed,House,Monitor,Plus,Search,Settings2,Trash2,X,SlidersHorizontal,PanelRight,FileText,MessageSquare,ShieldCheck,Smartphone} from 'lucide-react'
import {api,ui,toast,show,copy,type State,type Chat,type Model,type FilePreview,type Project, type Share} from './api'
function Frame({title,children}:{title:string;children:ReactNode}){
 return <Dialog.Root open onOpenChange={v=>{if(!v)show(null)}}><Dialog.Portal>
 <Dialog.Overlay className="shade"/><Dialog.Content aria-describedby={undefined} className="dialog">
 <header><Dialog.Title>{title}</Dialog.Title><Dialog.Close className="icon" aria-label="关闭"><X/></Dialog.Close></header>
 {children}
 </Dialog.Content></Dialog.Portal></Dialog.Root>
}
type Dir={path:string;parent:string|null;home:string;desktop:string;folders:{name:string,path:string}[]}
function OpenProject({choose}:{choose:(v:Project)=>void}){
 const [data,set]=useState<Dir>(),[value,path]=useState(''),[loading,busy]=useState(false)
 async function go(p=''){
  busy(true)
  try{const r=await api<Dir>('browse?path='+encodeURIComponent(p))
  set(r);path(r.path)}catch(e){toast(e)}finally{busy(false)}
 }
 useEffect(()=>{void go()},[])
 return <Frame title="打开项目">
 <div className="dir-short"><button onClick={()=>go(data?.home)}><House/>主目录</button><button onClick={()=>go(data?.desktop)}><Monitor/>桌面</button></div>
 <form className="flex gap-2" onSubmit={e=>{e.preventDefault();go(value)}}>
 <button type="button" className="icon" title="上一级" disabled={!data?.parent} onClick={()=>go(data!.parent!)}><ArrowUp/></button>
 <input placeholder="输入绝对路径后回车" value={value} onChange={e=>path(e.target.value)}/>
 <button className="secondary" disabled={loading}>前往</button></form>
 <div className="listing">{data?.folders.map(f=><button key={f.path} onClick={()=>go(f.path)}><Folder/><span className="ellipse">{f.name}</span><ChevronRight/></button>)}
 {!data?.folders.length&&<small>{loading?'加载中…':'没有可见子目录，可以选择当前目录。'}</small>}</div>
 <p className="note">在本机打开项目。仅选择你信任的目录，连接模型后才可执行真实任务。</p>
 <footer><button className="secondary" onClick={()=>show(null)}>取消</button><button className="primary" disabled={!value.trim()||loading} onClick={()=>api<Project>('projects',{path:value}).then(choose).catch(toast)}>打开此目录</button></footer>
 </Frame>
}
type Entry={name:string;path:string;dir:boolean}
export function Files({project,close,attach}:{project:Project;close:()=>void;attach:(file:FilePreview)=>void}){
 const [dir,path]=useState(''),[file,preview]=useState<FilePreview>(),[items,list]=useState<Entry[]>([]),[loading,busy]=useState(false)
 const root='projects/'+project.id+'/files?path='
 useEffect(()=>{let ok=true;busy(true);list([])
 api<Entry[]>(root+encodeURIComponent(dir)).then(data=>ok&&list(data)).catch(toast).finally(()=>ok&&busy(false))
 return()=>{ok=false}},[dir,root])
 return <aside className="files">
 <header><PanelRight/>项目文件<button title="关闭文件" className="icon ml-auto" onClick={close}><X/></button></header>
 <div className="path"><button onClick={()=>{preview(undefined);path('')}}>{project.name}</button> / {file?.path||dir}</div>
 {file?<><button className="line" onClick={()=>preview(undefined)}><ArrowUp/>返回目录</button><pre>{file.content}</pre>
 <button className="secondary" onClick={()=>attach(file)}><Plus/>引用到对话</button></>:<>
 {dir&&<button className="line" onClick={()=>path(dir.split('/').slice(0,-1).join('/'))}><ArrowUp/>上一级</button>}
 {items.map(f=><button className="line" key={f.path} onClick={()=>f.dir?path(f.path):api<FilePreview>(root+encodeURIComponent(f.path)+'&read=1').then(preview).catch(toast)}>{f.dir?<FolderClosed/>:<FileText/>}<span className="ellipse">{f.name}</span></button>)}
 {!items.length&&<small>{loading?'正在读取…':'没有可预览的文件'}</small>}
 </>}
 </aside>
}
function Models({data,pick,reload,current}:{data:State;pick:(m:Model)=>void;reload:()=>void;current:string}){
 const [edit,set]=useState<Model|undefined>(),[secret,key]=useState(''),[pending,wait]=useState(false)
 const [local,models]=useState<string[]>([])
 async function detect(){
 wait(true)
 try{const data=await api<{models:string[]}>('ollama',{});models(data.models)
 if(!data.models.length)toast('已连接 Ollama，暂未检测到本地模型。')
 }catch(e){toast(e)}finally{wait(false)}
 }
 const newModel=()=>set({id:'',name:'',baseUrl:'http://127.0.0.1:11434/v1',model:''})
 if(edit)return <Frame title={edit.id?'编辑连接':'添加模型'}>
 <form className="form" onSubmit={async e=>{
 e.preventDefault();wait(true)
 try {const next=await api<Model>('models',{...edit,id:edit.id||undefined,name:edit.name.trim()||edit.model,apiKey:secret||undefined});reload();pick(next);toast('已保存模型连接')}
 catch(err){toast(err)}finally{wait(false)}}}>
 {!edit.id&&<div className="presets">{[['Ollama','http://127.0.0.1:11434/v1'],['OpenAI','https://api.openai.com/v1'],['DeepSeek','https://api.deepseek.com/v1'],['自定义','']].map(([name,url])=><button key={name} type="button" className={edit.baseUrl===url?'selected':''} onClick={()=>{key('');models([]);set({...edit,baseUrl:url,model:''})}}>{name}</button>)}</div>}
 <label>接口地址<input type="url" required disabled={!!edit.id} placeholder="https://example.com/v1" value={edit.baseUrl} onChange={e=>set({...edit,baseUrl:e.target.value})}/></label>
 <label>模型 ID<input required disabled={!!edit.id} placeholder="填写已安装或已开通的模型名" value={edit.model} onChange={e=>set({...edit,model:e.target.value})}/></label>
 {!edit.id&&edit.baseUrl==='http://127.0.0.1:11434/v1'&&<div className="detection"><button type="button" className="secondary" disabled={pending} onClick={detect}>检测本机模型</button>
 {local.map(name=><button disabled={pending} className="secondary" key={name} type="button" onClick={()=>set({...edit,model:name})}>{name}</button>)}</div>}
 <label>显示名称<input placeholder="默认使用模型 ID" maxLength={80} value={edit.name} onChange={e=>set({...edit,name:e.target.value})}/></label>
 <label>API Key <small>仅本次运行有效</small><input type="password" autoComplete="off" placeholder={edit.hasKey?'已设置，留空保留':'本地 Ollama 可留空'} value={secret} onChange={e=>key(e.target.value)}/></label>
 <p className="note">仅支持 OpenAI 兼容的 Chat Completions 流式接口。使用本地模型无需购买 API。在线服务可能计费，消息及批准读取的内容会发往所选接口。</p>
 <footer><button className="secondary" type="button" onClick={()=>{set(undefined);key('');models([])}}>返回</button><button disabled={pending} className="primary">保存并选用</button></footer>
 </form></Frame>
 return <Frame title="模型连接">
 <div className="models">{data.models.map(m=><div className="row" key={m.id}>
 <button className="choose" onClick={()=>pick(m)}><span className="model-icon">{m.demo?'W':m.name.charAt(0).toUpperCase()}</span><div className="ellipse">{m.name}<small className="ellipse">{m.demo?'离线预设回复 · 仅限示例项目':m.model+' · '+(m.hasKey?'已设置密钥':'无密钥')}</small></div>{m.id===current&&<Check color="var(--accent)"/>}</button>
 {!m.demo&&<><button className="icon" title="编辑模型" onClick={()=>set(m)}><Settings2/></button>
 <button className="icon" title="移除模型" onClick={()=>{if(window.confirm('移除该连接？已有任务将保留为只读记录。'))api('models/'+m.id,undefined,'DELETE').then(reload).catch(toast)}}><Trash2/></button></>}
 </div>)}</div>
 <p className="note">连接本机 Ollama 或其他兼容服务，即可在自己的项目中工作。切换模型将开启新任务。</p>
 <footer><button className="primary" onClick={newModel}><Plus/>添加模型</button></footer></Frame>
}
export function Dialogs({autoRead,setAutoRead,workspace,data,reload,current,model,open,project,pick,closeChat}:{autoRead:boolean;setAutoRead:(v:boolean)=>void;workspace?:Project;data:State;reload:()=>void;current?:Chat;model:string;open:(c:Chat)=>void;project:(v:Project)=>void;pick:(v:Model)=>void;closeChat:()=>void}){
 const {dialog,dark}=ui()
 const [value,set]=useState(''),[share,sharing]=useState<Share|null>(data.share)
 useEffect(()=>{if(dialog!=='share')return
 const timer=setInterval(()=>{api<State>('state').then(s=>{sharing(s.share);if(!!s.share!==!!data.share)reload()}).catch(()=>{})},2500)
 return()=>clearInterval(timer)},[dialog])
 if(dialog==='project')return <OpenProject choose={project}/>
 if(dialog==='settings')return <Frame title="设置">
 <button className="setting" onClick={()=>show('models')}><SlidersHorizontal/>模型连接<ChevronRight className="ml-auto"/></button>
 <button className="setting" onClick={()=>show('permission')}><ShieldCheck/>工具权限<ChevronRight className="ml-auto"/></button>
 <label className="setting"><Monitor/>深色模式<input type="checkbox" checked={dark} onChange={()=>{ui.setState({dark:!dark});localStorage.setItem('waiter.mode',dark?'light':'dark')}}/></label>
 <div className="about"><img src="/waiter.svg" alt=""/>Waiter 0.1.0 <small>OpenCode SDK 2.6.7 · 本地运行</small></div></Frame>
 if(dialog==='permission'){
 const connection=data.models.find(m=>m.id===model)
 return <Frame title="工具权限">
 {connection&&!connection.demo&&workspace?<div className="note roomy">
 <p className="ellipse">{workspace.name} · {connection.name}</p>
 <b>只读分析</b><p>点击输入框的「＋ → 只读分析」，或输入 /read 加问题。本轮自动读取普通项目文件并发给当前模型，禁止命令和修改。</p>
 <label className="setting permission-switch">本项目自动阅读<input type="checkbox" checked={autoRead} onChange={e=>setAutoRead(e.target.checked)}/></label>
 <p>在当前浏览器记住此项目和模型。自动允许查看项目目录、查找文件名、阅读普通文本和在单个文本文件内搜索。内容会发送给所选模型。</p>
 <b>完全访问权限</b><p>只在本次打开的聊天有效，一旦确认将自动批准终端命令和文件修改，可能联网或访问其他文件。切换聊天或刷新可退出。</p>
 <b>帮我批准下仍需确认</b><p>修改文件、执行终端命令、跨文件内容搜索和未通过检查的读取。关闭自动阅读后，普通对话每次调用工具都会询问。</p>
 </div>:<div className="note roomy"><b>本地演示</b><p>仅自动读取 waiter-demo 的 README.md。选择真实模型后可为项目开启自动阅读。</p></div>}
 <footer><button className="primary" onClick={()=>show(null)}>完成</button></footer></Frame>
 }
 if(dialog==='models')return <Models data={data} pick={pick} reload={reload} current={model}/>
 if(dialog==='search'){
 const projectNames=new Map(data.projects.map(p=>[p.id,p.name]))
 const matches=data.chats.filter(c=>(c.title+' '+(projectNames.get(c.projectId)||'')).toLowerCase().includes(value.toLowerCase()))
 return <Frame title="搜索任务"><div className="flex gap-2 items-center"><Search/><input autoFocus placeholder="搜索聊天或项目" value={value} onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&matches[0])open(matches[0])}}/></div>
 <div className="listing">{matches.map(c=><button key={c.id} onClick={()=>open(c)}><MessageSquare/><span className="ellipse">{c.title}</span><small className="ellipse ml-auto">{projectNames.get(c.projectId)}</small></button>)}{!matches.length&&<small>{data.chats.length?'没有匹配的任务':'发送第一条消息后，任务会出现在这里。'}</small>}</div></Frame>
 }
 if(dialog==='share'){
 const sharingThis=share&&share.chatId===current?.id
 return <Frame title="手机查看">
 <div className="note roomy">{share?<><b>{sharingThis?'正在分享当前任务':'正在分享其他任务'}</b>
 <p>在同一可信局域网内，用手机浏览器打开此地址。</p>
 <button className="url" onClick={()=>copy(share.url)}>{share.url}<Copy/></button>
 {share.url.includes('127.0.0.1')&&<p>未检测到局域网地址，当前仅本机可查看。</p>}
 {share.code?<><div className="pair-code">{share.code}</div><p>配对码 5 分钟内有效，仅可使用一次。</p></>:<p>设备已连接</p>}
 <p>分享将在 {new Date(share.expires).toLocaleTimeString()} 结束。</p></>:<>
 <Smartphone size={26}/><p>选择一个任务，开启后可在手机浏览器或移动端查看对话和实时进度。手机可向电脑发送待确认草稿，不能直接调用模型或批准工具。</p>
 <p>仅限可信局域网。HTTP 明文传输，本任务内的消息和代码片段也会被分享。请勿分享敏感内容。</p></>}</div>
 <footer>{share?<button className="primary" onClick={()=>api('share',undefined,'DELETE').then(()=>{sharing(null);reload()}).catch(toast)}>结束分享</button>:current?<button className="primary" onClick={()=>api<Share>('share',{chatId:current.id}).then(s=>{sharing(s);reload()}).catch(toast)}>开启手机配对</button>:<button className="secondary" onClick={()=>show(null)}>请先打开任务</button>}</footer></Frame>
 }
 if(!current)return null
 const remove=dialog==='remove'
 return <Frame title={remove?'从列表移除任务':'重命名任务'}><form onSubmit={async e=>{
  e.preventDefault()
  try{await api('chats/'+current.id,remove?undefined:{title:value||current.title},remove?'DELETE':'PATCH');show(null);if(remove)closeChat();reload()}catch(err){toast(err)}
 }}>
 {remove?<p className="note">移除「{current.title}」？项目文件和 OpenCode 本地记录会保留。</p>:<input defaultValue={current.title} onChange={e=>set(e.target.value)} required maxLength={80}/>}
 <footer><button type="button" className="secondary" onClick={()=>show(null)}>取消</button><button className="primary">{remove?'移除':'保存'}</button></footer></form></Frame>
}
