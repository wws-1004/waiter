import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import os from 'node:os'
import fastify, { type FastifyInstance } from 'fastify'
import fastifyStatic from '@fastify/static'

interface ShareInfo { url: string; code: string; chatId: string; expires: number; draft?: string }
interface ActiveShare {
  app: FastifyInstance
  info: ShareInfo
  pairBy: number
  token?: string
  timer?: NodeJS.Timeout
}

const minute = 60_000
const privateIp = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/
function lanHost() {
  const networks = os.networkInterfaces()
  for (const name of ['en0', ...Object.keys(networks)]) {
    const address = networks[name]?.find(ip => !ip.internal && ip.family === 'IPv4' && privateIp.test(ip.address))
    if (address) return address.address
  }
  return '127.0.0.1'
}

function matches(value: unknown, expected: string) {
  if (typeof value !== 'string') return false
  const actual = Buffer.from(value)
  const wanted = Buffer.from(expected)
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
}

// 只允许 Vite 的公开页面与静态资源，不挂载桌面端的项目或 API 路由。
async function isAsset(root: string, name: string) {
  if (!/^(?:index\.html|[\w.-]+\.(?:svg|ico|png)|assets\/[\w.-]+\.(?:css|js|mjs|svg|png|jpe?g|webp|woff2?|ttf))$/.test(name)) return false
  const file = join(root, name)
  try {
    const stat = await lstat(file)
    return stat.isFile() && stat.nlink === 1 && await realpath(file) === file
  } catch {
    return false
  }
}

export class Share {
  private active?: ActiveShare
  private starting = false
  private revision = 0

  constructor(private readonly webRoot: string) {}

  protected listen(app: FastifyInstance, host: string) {
    return app.listen({ host, port: 0 })
  }

  info(): ShareInfo | null {
    const current = this.active
    return current && this.valid(current) ? { ...current.info } : null
  }

  private valid(current: ActiveShare) {
    return this.active === current && Date.now() < (current.token ? current.info.expires : current.pairBy)
  }

  private scheduleStop(current: ActiveShare) {
    clearTimeout(current.timer)
    const ends = current.token ? current.info.expires : current.pairBy
    current.timer = setTimeout(() => {
      if (this.active === current) void this.stop().catch(() => {})
    }, ends - Date.now()).unref()
  }

  async stop() {
    this.revision++
    const current = this.active
    if (!current) return
    this.active = undefined
    clearTimeout(current.timer)
    await current.app.close()
  }

  clearDraft(chatId:string){
    if(this.active?.info.chatId===chatId)delete this.active.info.draft
  }

  async start(chatId: string, snapshot: () => unknown, notify:()=>void=()=>{}, remove?:()=>Promise<unknown>): Promise<ShareInfo> {
    if (this.starting) throw new Error('正在启动分享，请稍后再试')
    this.starting = true
    try {
      const closing = this.stop()
      const revision = this.revision
      await closing
      const root = await realpath(this.webRoot).catch(() => '')
      if (!root || !(await isAsset(root, 'index.html'))) throw new Error('缺少分享页面，请先构建 Web 端')
      const app = fastify({ forceCloseConnections: true, requestTimeout: 10_000, connectionTimeout: 10_000, bodyLimit: 1024, exposeHeadRoutes: false })
      const current: ActiveShare = {
        app, pairBy: Date.now() + 5 * minute,
        info: { chatId, url: '', code: randomInt(1_000_000).toString().padStart(6,'0'), expires: Date.now() + 30 * minute }
      }
      let origin = ''
      let attempts = 0
      let windowEnd = 0

      app.addHook('onRequest', async (request, reply) => {
        reply.headers({
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
        })
        if (!this.valid(current)) return reply.code(410).send({error:'分享已结束'})
        const {host, origin: from} = request.headers
        if (!host || 'http://' + host !== origin || (from !== undefined && from !== origin)
          || (request.ip !== '127.0.0.1' && !privateIp.test(request.ip))) {
          return reply.code(403).send({error:'禁止访问'})
        }
      })

      app.setErrorHandler((error, _request, reply) => {
        const status = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500
        reply.code(status).send({error: status < 500 ? '请求无效' : '暂时无法查看任务'})
      })
      app.setNotFoundHandler((_request, reply) => reply.code(404).send({error:'页面不存在'}))

      app.post('/api/pair', async (request, reply) => {
        if (!this.valid(current)) return reply.code(410).send({error:'分享已结束'})
        if (current.token) return reply.code(410).send({error:'配对码已使用'})
        const now = Date.now()
        if (now >= windowEnd) {
          windowEnd = now + minute
          attempts = 0
        }
        if (++attempts > 5)
          return reply.header('Retry-After', Math.ceil((windowEnd - now) / 1000)).code(429).send({error:'尝试次数过多，请稍后重试'})
        if (!matches((request.body as {code?:unknown} | undefined)?.code, current.info.code))
          return reply.code(403).send({error:'配对码错误'})
        current.info.code = ''
        current.token = randomBytes(32).toString('base64url')
        this.scheduleStop(current)
        return {token: current.token}
      })

      // The phone can only stage text. Execution always requires an explicit send on the host.
      app.post('/api/draft',{bodyLimit:128*1024},async (request,reply)=>{
        if(!current.token || !matches(request.headers.authorization,'Bearer '+current.token))
          return reply.code(401).send({error:'请先配对'})
        const draft=(request.body as {text?:unknown})?.text
        if(typeof draft!=='string'||!draft.trim()||draft.length>30000)
          return reply.code(400).send({error:'草稿应在 1 至 30000 个字符内'})
        if(current.info.draft)return reply.code(409).send({error:'上一条草稿仍在等待电脑确认'})
        current.info.draft=draft
        notify()
        return {ok:true}
      })

      // A host can explicitly grant deletion of this single chat. Never accept an ID.
      if (remove) app.delete('/api/view',async (request,reply)=>{
        if(!current.token || !matches(request.headers.authorization,'Bearer '+current.token))
          return reply.code(401).send({error:'请先配对'})
        try { await remove() }
        catch { return reply.code(409).send({error:'无法删除，请确认会话已停止后重试'}) }
        current.token=undefined
        current.pairBy=0
        reply.raw.once('finish',()=>{
          if(this.active===current)void this.stop().then(notify)
        })
        return {ok:true}
      })

      app.get('/api/view', async (request, reply) => {
        if (!current.token || !matches(request.headers.authorization, 'Bearer ' + current.token))
          return reply.code(401).send({error:'请先配对'})
        const data = await snapshot()
        if (data == null || !this.valid(current)) return reply.code(410).send({error:'分享已结束'})
        return data
      })

      try {
        await app.register(fastifyStatic, {root,serve:false,cacheControl:false})
        app.get('/*', async (request, reply) => {
          const name = (request.params as {'*':string})['*'] || 'index.html'
          if (!(await isAsset(root, name))) return reply.callNotFound()
          return reply.sendFile(name)
        })
        if (revision !== this.revision) throw new Error('已取消分享')
        origin = await this.listen(app, lanHost())
        if (revision !== this.revision) throw new Error('已取消分享')
      } catch {
        await app.close()
        if (revision !== this.revision) throw new Error('已取消分享')
        throw new Error('无法启动本地分享，请检查局域网与防火墙设置')
      }
      current.info.url = origin + '/#viewer'
      this.active = current
      this.scheduleStop(current)
      return { ...current.info }
    } finally {
      this.starting = false
    }
  }
}
