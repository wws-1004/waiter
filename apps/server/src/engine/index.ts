import { fork } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export type Model = {
  id: string
  name: string
  model: string
  baseUrl: string
  apiKey?: string
}
export type EngineEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; id: string; name: string; status: 'running' | 'done' | 'error'; detail: string }
  | { type: 'approval'; id: string; description: string }
  | { type: 'session'; id: string }

export interface Task {
  directory: string
  dataDir: string
  sessionId?: string
  model: Model
  text: string
}

interface Input extends Task {
  signal: AbortSignal
  emit: (event: EngineEvent) => void
  approve: (id: string, description: string) => Promise<boolean>
}
export type ToWorker =
  | { type: 'start'; task: Task }
  | { type: 'remove'; dataDir: string; sessionID: string }
  | { type: 'cancel' }
  | { type: 'decision'; id: string; approved: boolean }
export type FromWorker = EngineEvent | { type: 'finish'; error?: string }

// 每次运行都在独立的 Node 进程里加载 SDK，避免读取用户已有的 OpenCode
// 账号、插件或 API Key。通过 IPC 传递设置，命令行和子进程环境不含密钥。
export async function run({ signal, emit, approve, ...task }: Input): Promise<void> {
  return dispatch({ type: 'start', task }, task.dataDir, signal, emit, approve)
}

export function removeSession(dataDir:string, sessionID:string) {
  return dispatch({type:'remove', dataDir, sessionID}, dataDir, AbortSignal.timeout(30000), ()=>{}, async()=>false)
}

async function dispatch(command: ToWorker, dataDir: string, signal: AbortSignal, emit: Input['emit'], approve: Input['approve']) {
  signal.throwIfAborted()
  const home = resolve(dataDir, 'opencode')
  const temp = join(home, 'tmp')
  await mkdir(temp, { recursive: true, mode: 0o700 })
  signal.throwIfAborted()
  const source = import.meta.url.endsWith('.ts')
  const worker = new URL(source ? 'worker.ts' : 'worker.js', import.meta.url)
  const child = fork(worker, [], {
    cwd: home,
    execArgv: source ? ['--import', import.meta.resolve('tsx')] : [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      PATH: process.env.PATH,
      LANG: process.env.LANG ?? 'en_US.UTF-8',
      SYSTEMROOT: process.env.SYSTEMROOT,
      COMSPEC: process.env.COMSPEC,
      PATHEXT: process.env.PATHEXT,
      HOME: home,
      USERPROFILE: home,
      TMPDIR: temp, TMP: temp, TEMP: temp,
      XDG_DATA_HOME: join(home, 'data'),
      XDG_CACHE_HOME: join(home, 'cache'),
      XDG_CONFIG_HOME: join(home, 'config'),
      XDG_STATE_HOME: join(home, 'state'),
      APPDATA: join(home, 'data'),
      LOCALAPPDATA: join(home, 'data'),
      OPENCODE_DISABLE_FREE_MODELS: 'true',
      GIT_TERMINAL_PROMPT: '0',
      CI: '1',
    },
  })
  await new Promise<void>((done, fail) => {
    let timer: NodeJS.Timeout | undefined
    let result: Extract<FromWorker, { type: 'finish' }> | undefined
    const send = (value: ToWorker) => {
      if (child.connected) child.send(value)
    }
    const stop = () => {
      send({ type: 'cancel' })
      timer = setTimeout(() => child.kill('SIGKILL'), 2400)
    }
    signal.addEventListener('abort', stop, { once: true })
    child.on('message', (value: FromWorker) => {
      if (signal.aborted) return
      if (value.type === 'finish') result = value
      else if (value.type === 'approval') {
        const respond = (approved: boolean) => {
          if (!signal.aborted && !result) send({ type: 'decision', id: value.id, approved })
        }
        void approve(value.id, value.description).then(respond, () => respond(false))
      } else emit(value)
    })
    child.on('error', () => {
      result = { type: 'finish', error: '无法启动本地 OpenCode 进程' }
    })
    child.once('close', () => {
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      if (signal.aborted) fail(signal.reason)
      else if (!result || result.error) fail(new Error(result?.error || 'OpenCode 进程意外退出'))
      else done()
    })
    send(command)
  })
}
