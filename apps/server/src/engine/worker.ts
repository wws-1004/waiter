import { realpath } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import type { OpenCode as Engine } from '@opencode/sdk'
import type { FromWorker, Task, ToWorker } from './index.js'
import { projectReading, readOnly } from './reading.js'
import { provider } from './provider.js'

const abort = new AbortController()
const decisions = new Map<string, (value: boolean) => void>()
let active: { oc: Engine.Interface; sessionID: string } | undefined

function send(message: FromWorker) {
  if (process.connected) process.send?.(message)
}
function stop() {
  if (abort.signal.aborted) return
  abort.abort()
  for (const reply of decisions.values()) reply(false)
  if (active) void active.oc.sessions.interrupt({ sessionID: active.sessionID }).catch(() => {})
  setTimeout(() => process.exit(1), 1900).unref()
}

function safeError(error: unknown, model: Task['model']) {
  if (!(error instanceof Error)) return 'OpenCode 启动失败，请检查目录和模型设置。'
  let message = error.message.split('\n')[0] || '模型请求失败'
  if (model.apiKey) message = message.replaceAll(model.apiKey, '[隐藏]')
  return message.replace(/Bearer\s+\S+/gi, '[隐藏]').slice(0, 400)
}

const read = ['read', 'glob', 'grep']
const normal = [...read, 'shell', 'edit']

// Session IDs come from Waiter's database, never from a caller-supplied path.
async function removeSession(dataDir: string, sessionID: string) {
  const offline = async (): Promise<never> => { throw new Error('禁止联网') }
  globalThis.fetch = offline
  const {OpenCode}=await import('@opencode/sdk')
  const oc=await OpenCode.create({
    database:{path:join(dataDir,'sessions.sqlite')},
    config:{project:false,claude:false}, instructions:{claude:false},
    fs:{filewatcher:false,fff:false}, models:{fetch:false}, fetch:offline,
  })
  try {
    await oc.sessions.remove({sessionID})
  } catch(error) {
    if ((error as {status?:number}).status !== 404) throw error
  } finally { await oc.close() }
}

async function execute(task: Task) {
  const { model, dataDir, directory } = task
  if (await realpath(directory).catch(()=>null) !== directory) throw new Error('项目目录已更改，请重新选择。')
  const { config, fetch, selection } = provider(task)
  globalThis.fetch = fetch
  const { OpenCode } = await import('@opencode/sdk')
  process.chdir(directory)
  const oc = await OpenCode.create({
    database: { path: join(dataDir, 'sessions.sqlite') },
    config: { project: false, claude: false, content: JSON.stringify(config) },
    instructions: { claude: false },
    fs: { filewatcher: false, fff: false },
    models: { fetch: false },
    fetch,
  })
  try {
    const inspecting = readOnly(task.text)
    const actions = inspecting ? read : normal
    const permissions = [
      { action: '*', resource: '*', effect: 'deny' as const },
      ...actions.map(action => ({ action, resource: '*', effect: 'ask' as const })),
    ]
    const s = task.sessionId
      ? await oc.sessions.get({ sessionID: task.sessionId })
      : await oc.sessions.create({
          location: { directory }, model: selection, title: task.text.slice(0, 50), permissions,
        })
    const sessionID = s.id
    if (s.location?.directory !== directory) throw new Error('会话目录不匹配，请新建会话。')
    if (task.sessionId) await oc.sessions.update({ sessionID, permissions })
    active = { oc, sessionID }
    send({ type: 'session', id: sessionID })
    const tools = new Map<string, { name: string; detail: string; args?: Record<string, unknown> }>()
    let content = ''
    let sent = false
    let rejected = false
    const events = oc.events.subscribe({ signal: abort.signal, types: [
      'session.tool.input.started','session.tool.called','session.tool.success','session.tool.failed',
      'session.text.started','session.text.delta','session.text.ended',
      'session.execution.succeeded','session.execution.failed','session.execution.interrupted',
      'session.retry.scheduled','permission.asked',
    ] })
    for await (const event of events) {
      abort.signal.throwIfAborted()
      if (event.type === 'server.connected') {
        if (!sent) {
          sent = true
          await oc.sessions.prompt({ sessionID, text: inspecting ? task.text.replace(/^\/read\s+/, '') : task.text })
        }
        continue
      }
      if (event.data.sessionID !== sessionID) continue
      switch (event.type) {
        case 'session.text.started':
          content = ''
          break
        case 'session.text.delta':
          content += event.data.delta
          send({ type: 'delta', text: event.data.delta })
          break
        case 'session.text.ended':
          if (!content && event.data.text) send({ type: 'delta', text: event.data.text })
          break
        case 'session.tool.input.started':
          tools.set(event.data.id, { name: event.data.name, detail: '' })
          break
        case 'session.tool.called': {
          const { id, input } = event.data
          const tool = tools.get(id) ?? { name: 'tool', detail: '' }
          const path = typeof input.path === 'string' ? relative(directory, resolve(directory, input.path)) : ''
          tool.detail = String(path || input.command || input.pattern || input.path || tool.name).slice(0, 400)
          tool.args = input
          tools.set(id, tool)
          send({ type:'tool', id, name:tool.name, status:'running', detail:tool.detail })
          break
        }
        case 'session.tool.success':
        case 'session.tool.failed': {
          const { id } = event.data
          const tool = tools.get(id)
          const detail = event.type === 'session.tool.failed'
            ? safeError(new Error(event.data.error.message), model)
            : tool?.detail ?? ''
          send({ type:'tool', id, name:tool?.name || 'tool', status: event.type === 'session.tool.success' ? 'done':'error', detail })
          break
        }
        case 'permission.asked': {
          const { id, action, resources, source } = event.data
          const tool = source && tools.get(source.id)
          let allowed = false
          if (actions.includes(action) && tool && [...normal, 'write'].includes(tool.name)) {
            // Mark only worker-verified read requests as eligible for project-scoped consent.
            const checked = await projectReading(directory, action, resources, tool)
            abort.signal.throwIfAborted()
            if (inspecting) {
              allowed = checked
            } else {
              const approvalId = (checked ? 'project-read:' : 'manual:') + id
              const description = tool.name + ' · ' + resources.join(', ') + '\n' + JSON.stringify(tool.args, null, 2)
              allowed = await new Promise<boolean>(reply => {
                decisions.set(approvalId, reply)
                send({ type: 'approval', id: approvalId, description })
              })
              decisions.delete(approvalId)
            }
          }
          rejected ||= !allowed
          await oc.permission.reply({ sessionID, requestID:id, decision:allowed ? 'once' : 'reject' })
          break
        }
        case 'session.retry.scheduled':
        case 'session.execution.failed':
          throw new Error('模型请求失败，请检查服务地址与配置。' + event.data.error.message)
        case 'session.execution.interrupted':
          if (rejected && inspecting) throw new Error('只读分析已阻止超出阅读范围的请求。')
          throw new Error(rejected ? '已拒绝工具请求，任务已停止。' : '任务已中断')
        case 'session.execution.succeeded':
          return
      }
    }
    throw new Error('OpenCode 事件流已关闭')
  } finally {
    active = undefined
    await oc.close()
  }
}

process.once('disconnect', stop)
process.once('SIGTERM', stop)
process.on('message', async (message: ToWorker) => {
  if (message.type === 'cancel') return stop()
  if (message.type === 'decision') return decisions.get(message.id)?.(message.approved)
  try {
    if(message.type==='remove')await removeSession(message.dataDir,message.sessionID)
    else await execute(message.task)
    if(process.connected) process.send?.({type:'finish'},()=>process.exit(0))
  } catch (error) {
    if(process.connected) process.send?.({ type: 'finish', error: message.type==='remove'?'无法清理会话记录，请稍后重试':safeError(error, message.task.model) },()=>process.exit(1))
  }
  if(!process.connected) process.exit(1)
})
