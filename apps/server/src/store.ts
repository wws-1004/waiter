import { DatabaseSync } from 'node:sqlite'
import { chmodSync, mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface Project { id:string; name:string; path:string; closed?:boolean }
export interface Chat { id:string; title:string; projectId:string; modelId:string; modelName:string; modelCode?:string; updated:number; engineId?:string }
export interface Step {id:string;name:string;detail:string;status:'running'|'done'|'error'}
export interface Message {id:string; at:number; role:'user'|'assistant'; text:string; steps:Step[]; error?:string}
export function msg(role:Message['role'],text=''):Message{return {id:randomUUID(),at:Date.now(),role,text,steps:[]}}
export class Store {
 db:DatabaseSync
 keys=new Map<string,string>()
 dir:string
 constructor(dir:string){
  mkdirSync(dir,{recursive:true,mode:0o700})
  this.dir=realpathSync.native(dir)
  const dbPath=join(this.dir,'waiter.sqlite')
  this.db=new DatabaseSync(dbPath)
  chmodSync(dbPath,0o600)
  this.db.exec(`PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS entities (kind TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(kind,id));
   CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY,chat TEXT NOT NULL,body TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS by_chat ON messages(chat);`)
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
  this.db.exec('BEGIN IMMEDIATE')
  try {
    this.db.prepare('DELETE FROM entities WHERE kind=? AND id=?').run(kind,id)
    if(kind==='chat')this.db.prepare('DELETE FROM messages WHERE chat=?').run(id)
    this.db.exec('COMMIT')
  } catch(e) {
    this.db.exec('ROLLBACK')
    throw e
  }
  if(kind==='model')this.keys.delete(id)
 }
 append(id:string,message:Message){
   this.db.prepare('INSERT INTO messages VALUES(?,?,?)').run(message.id,id,JSON.stringify(message))
 }
 messages(id:string):Message[]{
  return this.db.prepare('SELECT body FROM messages WHERE chat=? ORDER BY rowid').all(id).map(r=>JSON.parse(String(r.body)))
 }
}
