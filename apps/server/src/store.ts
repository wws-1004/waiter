import { DatabaseSync } from 'node:sqlite'
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Model } from './engine/index.js'

export interface Project { id:string; name:string; path:string }
export interface Chat { id:string; title:string; projectId:string; modelId:string; modelName:string; modelCode?:string; updated:number; engineId?:string }
export interface Step {id:string;name:string;detail:string;status:'running'|'done'|'error'}
export interface Message {id:string; at:number; role:'user'|'assistant'; text:string; steps:Step[]; error?:string}
export const demo:Model={id:'demo', name:'本地演示',baseUrl:'',model:'demo',demo:true}
export function msg(role:Message['role'],text=''):Message{return {id:randomUUID(),at:Date.now(),role,text,steps:[]}}
const readme = `# Waiter Demo

一个用 TypeScript 编写的待办清单示例，所有数据都在内存中。

## 目录

- src/index.ts — 定义任务类型，提供新增任务、完成任务和查看未完成任务的函数。
- README.md — 你正在阅读的说明。

## 试一试

让 Waiter 分析项目，看看 OpenCode 如何读取这个文件。演示使用预设回复，不会修改项目，也不需要网络模型。
`
const code=`export interface Task {
  id: number
  title: string
  done: boolean
}

const tasks: Task[] = []

export function addTask(title: string) {
  const task = { id: tasks.length + 1, title, done: false }
  tasks.push(task)
  return task
}

export function complete(id: number) {
  const task = tasks.find(item => item.id === id)
  if (task) task.done = true
}

export const pending = () => tasks.filter(task => !task.done)
`
function seed(path:string, text:string) {
 try {writeFileSync(path,text,{flag:'wx',mode:0o600})}
 catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST') throw e}
}
export class Store {
 db:DatabaseSync
 keys=new Map<string,string>()
 dir:string
 constructor(dir:string){
  mkdirSync(dir,{recursive:true,mode:0o700})
  this.dir=realpathSync(dir)
  const dbPath=join(this.dir,'waiter.sqlite')
  this.db=new DatabaseSync(dbPath)
  chmodSync(dbPath,0o600)
  this.db.exec(`PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS entities (kind TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(kind,id));
   CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY,chat TEXT NOT NULL,body TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS by_chat ON messages(chat);`)
  const path=join(this.dir,'waiter-demo')
  mkdirSync(join(path,'src'),{recursive:true})
  seed(join(path,'README.md'),readme)
  seed(join(path,'src','index.ts'),code)
  this.put('project',{id:'demo',name:'waiter-demo',path})
  mkdirSync(join(this.dir,'engine'),{recursive:true,mode:0o700})
 }
 put(kind:string,item:{id:string;[key:string]:any}){
   this.db.prepare('INSERT OR REPLACE INTO entities VALUES(?,?,?)').run(kind,item.id,JSON.stringify(item))
 }
 all<T>(kind:string):T[]{
   return this.db.prepare('SELECT body FROM entities WHERE kind=? ORDER BY rowid DESC').all(kind).map(x=>JSON.parse(String(x.body)))
 }
 get<T>(kind:string,id:string):T|undefined{
  const r=this.db.prepare('SELECT body FROM entities WHERE kind=? AND id=?').get(kind,id)
  if(r)return JSON.parse(String(r.body))
 }
 remove(kind:string,id:string){
  this.db.prepare('DELETE FROM entities WHERE kind=? AND id=?').run(kind,id)
  if(kind==='chat')this.db.prepare('DELETE FROM messages WHERE chat=?').run(id)
  if(kind==='model')this.keys.delete(id)
 }
 append(id:string,message:Message){
   this.db.prepare('INSERT INTO messages VALUES(?,?,?)').run(message.id,id,JSON.stringify(message))
 }
 messages(id:string):Message[]{
  return this.db.prepare('SELECT body FROM messages WHERE chat=? ORDER BY rowid').all(id).map(r=>JSON.parse(String(r.body)))
 }
}
