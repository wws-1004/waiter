import {create} from 'zustand'
export type Project={id:string;name:string;path:string}
export type Model={id:string;model:string;name:string;baseUrl:string;demo?:boolean;hasKey?:boolean}
export type Chat={id:string;title:string;projectId:string;modelId:string;modelName:string;modelCode?:string;updated:number}
export type Step={id:string;name:string;status:'running'|'done'|'error';detail:string}
export type Message={at:number;role:'user'|'assistant';id:string;text:string;steps:Step[];error?:string}
export type Share={url:string;code:string;chatId:string;expires:number;draft?:string}
export type Live={chatId:string;reply:Message;approvals:{id:string;description:string}[]}
export type State={capabilities?:{closeProject:boolean;phoneDelete:boolean};projects:Project[];models:Model[];chats:Chat[];live:Live|null;share:Share|null}
export type FilePreview={path:string;content:string;language:string}
export type Dialog='project'|'models'|'search'|'share'|'settings'|'rename'|'remove'|'closeProject'|'permission'|null
export async function api<T=unknown>(path:string,body?:unknown,method=body?'POST':'GET',token=''):Promise<T>{
 const res=await fetch('/api/'+path,{method,headers:{'X-Waiter':'1',...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'})
 const result=await res.json().catch(()=>null)
 if(!res.ok||result===null)throw new Error(result?.error||'无法连接本地服务')
 return result
}
type UI={
 dialog:Dialog;info:string; side:boolean; files:boolean; dark:boolean
 show:(dialog:Dialog)=>void; toast:(e:unknown)=>void
}
let timeout:number
export const ui=create<UI>((set)=>({
 dialog:null,info:'',side:innerWidth>760,files:false,dark:localStorage.getItem('waiter.mode')==='dark',
 show:dialog=>set({dialog}),
 toast:e=>{clearTimeout(timeout);set({info:e instanceof Error?e.message:String(e)});timeout=window.setTimeout(()=>set({info:''}),4200)}
}))
export const toast=ui.getState().toast
export const show=ui.getState().show
export function copy(text:string){
 if(navigator.clipboard)void navigator.clipboard.writeText(text).then(()=>toast('已复制')).catch(()=>toast('请手动复制'))
 else toast('请手动复制')
}
