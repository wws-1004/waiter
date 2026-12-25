import assert from 'node:assert/strict'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store, msg } from '../src/store.js'

test('空工作区不创建演示数据，删除后只清理目标会话和消息', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'waiter-store-'))
  const db=new Store(dir)
  t.after(async()=>{db.db.close();await rm(dir,{recursive:true,force:true})})
  assert.equal((await readdir(dir)).includes('waiter-demo'),false)
  assert.deepEqual(db.all('project'),[])
  for(const id of ['a','b']){
    db.put('chat',{id})
    db.append(id,msg('user',id))
  }
  db.remove('chat','a')
  assert.equal(db.get('chat','a'),undefined)
  assert.deepEqual(db.messages('a'),[])
  assert.equal(db.messages('b')[0].text,'b')
})
