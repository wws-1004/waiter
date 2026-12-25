import {useEffect, useRef, useState} from 'react'
import {AudioLines, Mic, Square, Volume2, X} from 'lucide-react'
import {toast, type Message} from './api'

type Recognition = {
  lang:string
  continuous:boolean
  interimResults:boolean
  start():void
  abort():void
  stop():void
  onstart:()=>void
  onresult:(event:{results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void
  onerror:(event:{error:string})=>void
  onend:()=>void
}
type Recognizer = new () => Recognition
const speechWindow=window as Window & {SpeechRecognition?:Recognizer;webkitSpeechRecognition?:Recognizer}
const hints:Record<string,string>={
  'not-allowed':'请在系统和浏览器中允许麦克风与语音识别',
  'service-not-allowed':'当前设备未允许语音服务',
  'audio-capture':'未找到可用的麦克风',
  network:'语音服务连接失败，请检查网络或使用系统听写',
  'no-speech':'没有听清，请再试一次',
  'language-not-supported':'语音服务不支持中文，请使用系统听写'
}
type Mode='dictate'|'talk'|'read'
type Phase='ready'|'starting'|'listening'|'sending'|'waiting'|'speaking'
type Status={mode:Mode;phase:Phase;partial?:string;messageId?:string}
type Turn={id:string;replyId?:string}
type Options={
  draft:string
  append:(text:string)=>void
  blocked:boolean
  talk?:{
    problem:string
    send:(text:string)=>Promise<Turn|undefined>
    chatId?:string
    last?:Message
    running:boolean
    scope:string
  }
}
function speechText(text:string){
  return text.replace(/```[\s\S]*?(?:```|$)/g,' 代码见屏幕。')
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1').replace(/https?:\/\/\S+/g,'链接')
    .replace(/[`*_#>|~]/g,'').replace(/\s+/g,' ').trim()
}

export function useVoice(options:Options){
  const latest=useRef(options)
  latest.current=options
  const [status,set]=useState<Status>()
  const [pending,wait]=useState<(Turn & {previous?:string})>()
  // Invalidate callbacks before abort/cancel. Some engines emit final events after either.
  const generation=useRef(0)
  const mic=useRef<Recognition|null>(null)
  const speaker=useRef<SpeechSynthesisUtterance|null>(null)
  const timer=useRef<number>(0)
  const scope=useRef('')
  function stop(){
    generation.current++
    clearTimeout(timer.current)
    const current=mic.current
    mic.current=null
    current?.abort()
    if(speaker.current){speaker.current=null;window.speechSynthesis.cancel()}
    wait(undefined)
    set(undefined)
  }
  function fail(reason:string){stop();toast(reason)}
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')stop()}
    const hidden=()=>{if(document.hidden)stop()}
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('pagehide',stop)
    window.addEventListener('keydown',escape)
    return ()=>{
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('pagehide',stop)
      window.removeEventListener('keydown',escape)
      stop()
    }
  },[])

  function listen(mode:'dictate'|'talk'){
    const {talk,blocked}=latest.current
    if(blocked||document.hidden)return stop()
    if(mode==='talk'&&talk?.problem)return fail(talk.problem)
    const Engine=speechWindow.SpeechRecognition||speechWindow.webkitSpeechRecognition
    if(!window.isSecureContext||!Engine){
      document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
      return fail(talk?'当前环境无法启动麦克风。请用键盘听写、Mac 听写或 Windows + H':'此页面无法使用麦克风，请用键盘听写填入草稿')
    }
    const id=++generation.current
    const valid=()=>generation.current===id
    set({mode,phase:'starting'})
    try{
      const r=new Engine()
      mic.current=r
      r.lang='zh-CN'
      r.continuous=false
      r.interimResults=true
      let final=''
      r.onstart=()=>{if(valid())set({mode,phase:'listening'})}
      r.onresult=e=>{
        if(!valid())return
        const parts=Array.from(e.results)
        final=parts.filter(p=>p.isFinal).map(p=>p[0].transcript).join('').trim()
        set({mode,phase:'listening',partial:parts.map(p=>p[0].transcript).join('')})
      }
      r.onerror=e=>{if(valid())fail(hints[e.error]||'语音识别已中断，请重试或使用系统听写')}
      r.onend=async()=>{
        if(!valid())return
        mic.current=null
        clearTimeout(timer.current)
        const turn=++generation.current
        const o=latest.current
        if(document.hidden||o.blocked)return stop()
        if(!final)return fail(hints['no-speech'])
        if(mode==='dictate'){
          stop()
          o.append(final)
          return
        }
        if(!o.talk||o.talk.scope!==scope.current)return stop()
        if(o.talk.problem)return fail(o.talk.problem)
        set({mode,phase:'sending',partial:final})
        const result=await o.talk.send(final)
        if(turn!==generation.current)return
        if(!result){
          stop()
          if(!latest.current.draft)latest.current.append(final)
          return
        }
        set({mode,phase:'waiting'})
        wait({...result,previous:o.talk.last?.id})
      }
      timer.current=window.setTimeout(()=>{if(valid())fail('听取超时，已关闭麦克风')},60000)
      r.start()
    }catch{fail('无法开启语音识别，请检查权限或使用系统听写')}
  }

  function speak(message:Message,mode:'talk'|'read'){
    if(!window.speechSynthesis||!window.SpeechSynthesisUtterance)return fail('当前环境不支持朗读')
    const chunks=speechText(message.text).match(/[^。？！!?]{1,90}[。？！!?]?|[。？！!?]/gu)
    if(!chunks?.length)return fail('没有可朗读的内容')
    const id=++generation.current
    set({mode,phase:'speaking',messageId:message.id})
    let index=0
    function next(){
      if(id!==generation.current)return
      clearTimeout(timer.current)
      if(document.hidden)return stop()
      if(!chunks||index>=chunks.length){
        speaker.current=null
        if(mode==='read')return stop()
        timer.current=window.setTimeout(()=>{if(id===generation.current)listen('talk')},400)
        return
      }
      try{
        const u=new SpeechSynthesisUtterance(chunks[index++])
        speaker.current=u
        u.lang='zh-CN'
        const local=window.speechSynthesis.getVoices?.().find(v=>v.localService&&/^zh[-_](CN|Hans)/i.test(v.lang))
        if(local)u.voice=local
        u.onend=()=>{if(speaker.current===u)next()}
        u.onerror=()=>{if(speaker.current===u)fail('朗读失败，请检查系统中文语音或点击回复下方的朗读按钮')}
        timer.current=window.setTimeout(()=>{if(speaker.current===u)fail('朗读超时，已结束语音')},45000)
        window.speechSynthesis.speak(u)
      }catch{fail('当前设备无法朗读')}
    }
    next()
  }
  const {talk,blocked}=options
  useEffect(()=>{
    if(!status)return
    if(blocked)return stop()
    if(status.mode!=='talk')return
    if(!talk||scope.current!==talk.scope)return stop()
    if(status.phase!=='waiting'&&status.phase!=='sending'&&talk.problem)return stop()
    if(!pending)return
    if(pending.id!==talk.chatId)return stop()
    if(talk.running||!talk.last||talk.last.role!=='assistant'||talk.last.id===pending.previous)return
    if(talk.last.error||!talk.last.text||(pending.replyId&&pending.replyId!==talk.last.id))return stop()
    wait(undefined)
    speak(talk.last,'talk')
  },[blocked,talk?.scope,talk?.problem,talk?.running,talk?.last,talk?.chatId,pending,status])

  function start(mode:'talk'|'dictate'){
    stop()
    if(mode==='talk'){
      if(!talk||talk.problem)return toast(talk?.problem||'无法开始语音对话')
      if(!window.speechSynthesis||!window.SpeechSynthesisUtterance)return toast('当前环境不支持朗读，请用语音输入')
      scope.current=talk.scope
    }
    if(mode==='dictate'&&sessionStorage.getItem('waiter.dictation'))listen(mode)
    else set({mode,phase:'ready'})
  }
  const labels={ready:'',starting:'正在打开麦克风…',listening:'正在听，请说话…',sending:'正在发送…',waiting:'等待回复，麦克风已关闭',speaking:'正在朗读…'}
  const talking=status?.mode==='talk'
  const dictating=status?.mode==='dictate'
  const hint=status?.phase==='ready'
  return {
    stop,
    reading:status?.messageId,
    read:(m:Message)=>{
      stop()
      if(status?.messageId!==m.id)speak(m,'read')
    },
    buttons:<>
      <button className={'icon voice'+(dictating?' active':'')} title={dictating?'取消听写':'语音输入'} onClick={()=>dictating?stop():start('dictate')}><Mic/></button>
      {talk&&<button className={'icon voice'+(talking?' active':'')} title={talking?'结束语音对话':'语音对话'} onClick={()=>talking?stop():start('talk')}><AudioLines/></button>}
    </>,
    panel:status&&status.mode!=='read'&&<div className="voice-panel">
      {status.phase==='speaking'?<Volume2/>:<AudioLines/>}
      <div aria-live="polite"><strong>{talking?'语音对话':'语音输入'}</strong>
      {hint?<p>{talking?'说完自动发送给当前模型，朗读回复后继续听。':'说完只填入草稿，可修改后再发送。'}系统语音服务可能联网处理，Waiter 不保存录音。</p>:
        <span className="ellipse">{status.partial||labels[status.phase]}</span>}</div>
      {hint&&<button className="primary" onClick={()=>{
        if(dictating)sessionStorage.setItem('waiter.dictation','1')
        listen(talking?'talk':'dictate')
      }}>开始</button>}
      {status.phase==='listening'&&<button className="secondary" onClick={()=>mic.current?.stop()}>{talking?'说完发送':'完成'}</button>}
      <button className="icon" title={hint?'取消':'结束语音'} onClick={stop}>{hint?<X/>:<Square fill="currentColor"/>}</button>
    </div>
  }
}
export type Voice=ReturnType<typeof useVoice>
