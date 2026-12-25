import {fixture} from './fixture.mjs'
// 使用安装包中实际携带的 Node 与 DLL/动态库，在隔离目录跑一轮模拟工具调用。
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { mkdtemp, rm, readFile, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

const host = resolve(process.argv[2] ?? 'dist/native-host')
const web = resolve(process.argv[3] ?? 'apps/web/dist')
assert.equal(fileURLToPath(pathToFileURL(process.execPath)),join(host,process.platform === 'win32'?'node.exe':'node'))
const { build } = await import(pathToFileURL(join(host, 'app.js')).href)
// On Windows the runner's TEMP may use an 8.3 alias. Exercise the canonical
// user directory the desktop application receives from the OS.
const data = await realpath(await mkdtemp(join(tmpdir(), 'waiter-host-')))
const sample=await fixture(data)
try {
  const server = await build(data, web)
  const request = async (url, payload) => {
    const r = await server.inject({ method: payload ? 'POST' : 'GET', url, headers: { host:'127.0.0.1:4444','x-waiter':'1' }, payload })
    assert.equal(r.statusCode, 200, r.body.slice(0, 240))
    return r.json()
  }
  try {
    assert((await readFile(join(web, 'index.html'))).length > 0)
    assert.equal((await request('/api/health')).ok, true)
    const initial=await request('/api/state')
    assert.equal(initial.projects.length+initial.models.length,0)
    const project=await request('/api/projects',{path:sample.path})
    const model=await request('/api/models',sample.connection)
    const {id} = await request('/api/run',{ projectId:project.id,modelId:model.id,text:'/read 分析项目结构' })
    const deadline = Date.now() + 50000
    while ((await request('/api/state')).live) {
      if (Date.now() > deadline) throw new Error('读取项目超时')
      await delay(100)
    }
    const message = (await request('/api/chats/' + id)).messages.at(-1)
    assert(!message.error,message.error)
    assert.match(message.text,/Orbit Studio/)
    assert(message.steps.some(s => s.status === 'done'))
    console.log('Waiter · Node',process.version,'· OpenCode 离线工具调用通过')
  } finally {
    await server.close()
  }
} finally {
  sample.close()
  await rm(data, { force:true,recursive:true })
}
