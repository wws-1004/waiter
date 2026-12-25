import {useState} from 'react'
import {Check, ChevronDown, ChevronRight, Copy, FileText, LoaderCircle, Terminal, TriangleAlert} from 'lucide-react'
import {lazy,Suspense} from 'react'
const MessageBody=lazy(()=>import('./MessageBody'))
import {copy, type Message,type Step} from './api'
export function Tool({step:s}:{step:Step}){
 const [open,set]=useState(false)
 const title:Record<string,string>={read:'读取文件',write:'写入文件',edit:'修改文件',shell:'执行命令',grep:'搜索内容',glob:'查找文件'}
 return <div className="tool">
 <button onClick={()=>set(!open)} disabled={!s.detail}>
 {s.status==='running'?<LoaderCircle className="spin"/>:s.status==='done'?<Check color="#289362"/>:<TriangleAlert color="#d96333"/>}
 {s.name==='shell'?<Terminal/>:<FileText/>}{title[s.name]||s.name}
 <span className="ellipse">{s.detail.split('\n')[0]?.slice(-75)}</span>
 {s.detail&&(open?<ChevronDown/>:<ChevronRight/>)}
 </button>
 {open&&<pre>{s.detail}</pre>}</div>
}
export function History({messages,modelCode,running=false,remote=false}:{messages:Message[];modelCode?:string;running?:boolean;remote?:boolean}){
 return <div className="history">{messages.map((m,i)=>{
  const live=running&&i===messages.length-1
  return m.role==='user'?<div className="question" key={m.id}>{m.text}</div>:<article key={m.id}>
  <div className="author"><img src="/waiter.svg" alt=""/>Waiter{modelCode&&<span className="model-code ellipse" title={'请求模型 · '+modelCode}>{modelCode}</span>}{live&&<LoaderCircle className="spin"/>}</div>
  {m.steps.map(step=><Tool key={step.id} step={step}/>)}
  {live&&!m.text&&<div className="waiting">{m.steps.length?'正在处理工具结果':'正在思考'}<span>…</span></div>}
  {!!m.text&&<div className="md"><Suspense fallback={<div>{m.text}</div>}><MessageBody text={m.text} remote={remote}/></Suspense></div>}
  {m.error&&<div className="error"><TriangleAlert/>{m.error}</div>}
  {!live&&!remote&&m.text&&<button className="icon copy" title="复制回复" onClick={()=>copy(m.text)}><Copy/></button>}
  </article>
 })}</div>
}
