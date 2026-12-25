import {useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {LockKeyhole, Wifi} from 'lucide-react'
import {ui,api,type Message} from './api'
import {History} from './History'
import App from './App'
import './style.css'
import './studio.css'
import {Toolkit} from './Toolkit'
import {exportText} from './imports'
import {toast,type FilePreview} from './api'
import {ArrowUp, Download} from 'lucide-react'

function Mobile({link}:{link:boolean}){
 const [draft,write]=useState(''),[files,attach]=useState<FilePreview[]>([]),[loading,busy]=useState(false)
 const [addr,set]=useState(''),[token,auth]=useState(sessionStorage.getItem('waiter.viewer')||''),[err,error]=useState(''),[data,refresh]=useState<{title:string;modelCode?:string;messages:Message[];running:boolean}>()
 useEffect(()=>{
 if(!token||link)return
 let ok=true, timer=0
 async function check(){
 try{
 const info=await api<NonNullable<typeof data>>('view',undefined,'GET',token)
 if(ok){refresh(info);timer=window.setTimeout(check,1800)}
 }catch{if(ok){auth('');sessionStorage.removeItem('waiter.viewer');refresh(undefined);error('连接已结束。请在电脑上重新开启分享。')}}
 }
 void check()
 return()=>{ok=false;clearTimeout(timer)}
 },[link,token])
 async function submit(){
 try{
 if(link){
  const url=new URL(addr.includes('://')?addr:'http://'+addr)
  if(!['http:','https:'].includes(url.protocol)||!(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.1$)/.test(url.hostname)&&/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)))throw Error('请输入电脑上显示的局域网地址')
  location.assign(url.origin+'/#viewer');return
 }
 const value=await api<{token:string}>('pair',{code:addr})
 sessionStorage.setItem('waiter.viewer',value.token);auth(value.token);error('')
 }catch(e){error((e as Error).message)}
 }
 const transcript=data?.messages.map(m=>'## '+(m.role==='user'?'我':'Waiter')+'\n\n'+m.text).join('\n\n')||''
 async function handoff(){
   if(!draft.trim()||loading)return
   busy(true)
   try{
     await api('draft',{text:draft+files.map(f=>'\n\n引用文件 '+f.path+'\n'+f.content).join('')},'POST',token)
     toast('已送到电脑，等待确认');write('');attach([])
   }catch(e){toast(e)}finally{busy(false)}
 }
 return <div className="mobile">
 {data?<><header className="top"><img src="/waiter.svg" width="27"/><b className="ellipse">{data.title}</b><small className="ml-auto">{data.running?'运行中':'已配对'}</small><button className="icon" title="导出聊天" onClick={()=>exportText(data.title,transcript)}><Download/></button></header><History messages={data.messages} modelCode={data.modelCode} running={data.running} remote/>
 <div className="handoff composer">
 {files.map((f,i)=><button key={i} className="ellipse attachment" onClick={()=>attach(files.filter(x=>x!==f))}>{f.path} ×</button>)}
 <textarea value={draft} onChange={e=>write(e.target.value)} placeholder="写一条草稿，在电脑上确认发送" maxLength={30000}/>
 <div className="toolbar"><Toolkit mobile project="" draft={draft} write={write} goal="" setGoal={()=>{}} transcript={transcript} add={items=>attach([...files,...items])}/><small>只传草稿，不执行操作</small><button className="send" title="送到电脑" disabled={!draft.trim()||loading} onClick={handoff}><ArrowUp/></button></div></div></>:
 <form onSubmit={e=>{e.preventDefault();submit()}}><img width="54" src="/waiter.svg"/><h2>连接 Waiter</h2><span className="phone-badge">局域网 · 单次配对</span>
 <p className="note">{link?'与电脑连接同一个可信 Wi-Fi，在桌面任务右上角开启手机查看，输入显示的地址。':'输入电脑上的 6 位配对码，查看这个任务的对话与进度。'}</p>
 <input autoComplete="off" inputMode={link?'url':'numeric'} placeholder={link?'192.168.1.10:12345':'6 位配对码'} required value={addr} onChange={e=>set(e.target.value.trim())}/>
 {err&&<div className="error">{err}</div>}
 <button className="primary">{link?<Wifi/>:<LockKeyhole/>}{link?'连接电脑':'配对查看'}</button></form>}
 </div>
}
function Root(){
 const text=ui(s=>s.info)
 return <>{location.hash==='#mobile'||location.hash==='#viewer'?<Mobile link={location.hash==='#mobile'}/>:<App/>}{text&&<div className="toast" role="status">{text}</div>}</>
}
createRoot(document.getElementById('root')!).render(<Root/>)
