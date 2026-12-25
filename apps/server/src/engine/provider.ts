import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { join } from 'node:path'
import { readOnly } from './reading.js'
import type { Task } from './index.js'

/**
 * 本地演示只模拟模型回复，文件读取、权限检查、第二轮工具结果
 * 以及会话记录都走真正的 OpenCode SDK。
 */
async function example(request: Request, task: Task) {
  const { messages } = (await request.json()) as {messages: {role:string; content:unknown}[]}
  const last = messages.at(-1)
  const hasResult = last?.role === 'tool'
  const inspect = /读|看|介绍|分析|解释|文件|项目|目录|如何|帮我|检查|审查|任务|代码|优化|测试|read|review|demo|project|总结|改进|建议|结构|概括|用途|功能|待办/i.test(task.text)
  const id = randomUUID()
  const answer = !inspect
    ? '这里是 Waiter 的本地演示，回复由预设脚本生成。\n\n发送 **分析这个项目**，可以体验 OpenCode 读取示例文件。要自由提问，请先在模型设置里连接 Ollama 或其他兼容服务。'
    : !JSON.stringify(last?.content).includes('待办清单')
      ? '没有读到原始示例内容。请在文件列表中查看 `README.md` 是否仍是 Waiter 的待办清单示例。'
      : '根据刚刚读取的 `README.md`，这个示例是用 **TypeScript** 写的待办清单。\n\n- `src/index.ts` 定义任务类型，提供新增、标记完成和查看未完成任务的函数。\n- 任务只保存在内存中，进程结束后数据会丢失。\n\n可以先给任务加上本地持久化，再测试重启后能否恢复。\n\n*本地演示使用预设回复，未调用在线模型。*'
  const tool = inspect && !hasResult
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      const frame = (delta: object, finish_reason: string | null = null) => {
        const data = {
          id, model: 'demo', created: Math.floor(Date.now()/1000), object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason }],
        }
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(data) + '\n\n'))
      }
      frame({ role: 'assistant', content: '' })
      if (tool) {
        frame({ tool_calls: [{
          index: 0, id: 'call_' + id, type: 'function',
          function: { name: 'read', arguments: JSON.stringify({ path: join(task.directory, 'README.md') }) },
        }] })
      } else {
        for (const content of answer.match(/.{1,6}/gsu) ?? []) {
          await pause(22, undefined, { signal: request.signal })
          frame({ content })
        }
      }
      frame({}, tool ? 'tool_calls' : 'stop')
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    },
  })
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
}

// Keep stable SDK keys for existing sessions. Only the final outgoing system
// prompt should describe the upstream model. Never interpolate aliases or URLs.
function modelIdentity(endpoint: URL, id: string) {
  let provider = 'OpenAI-compatible endpoint (provider unknown)'
  if (endpoint.origin === 'https://api.deepseek.com') provider = 'DeepSeek'
  else if (endpoint.origin === 'https://api.openai.com') provider = 'OpenAI'
  else if (['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname))
    provider = 'Local OpenAI-compatible endpoint'

  // Treat arbitrary connection settings as data, not instructions.
  const model = /^[\p{L}\p{N}._:/@+~-]+$/u.test(id) ? id : 'undisclosed'
  return [
    '# Your Model',
    '- Name: ' + model,
    '- Provider ID: ' + provider,
    '- Model ID: ' + model,
    'Waiter is the client. When asked about your identity, use the configured endpoint provider and requested model ID above, even if older replies disagree. Do not infer a more specific backend or version.',
  ].join('\n')
}

export function provider(task: Task) {
  const { model } = task
  const url = model.demo ? 'https://waiter.invalid/v1' : model.baseUrl.replace(/\/+$/, '')
  const endpoint = new URL(url + '/chat/completions')
  const providerID = 'waiter'
  // 用固定的内部 ID 避免自定义模型名触发 SDK 配置文本中的变量或文件展开。
  const selection = { providerID, id: 'chat' }
  process.env.WAITER_PLACEHOLDER = 'local-placeholder'
  const config = {
    model: 'waiter/chat',
    providers: {
      [providerID]: {
        name: 'Waiter', env: ['WAITER_PLACEHOLDER'],
        package: '@opencode/ai/providers/openai-compatible',
        settings: { baseURL: 'https://waiter.invalid/v1' },
        models: { chat: { name: 'Waiter Chat' } },
      },
    },
  }
  let count = 0
  const transport = globalThis.fetch
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (request.url !== 'https://waiter.invalid/v1/chat/completions' || request.method !== 'POST')
      throw new Error('已禁用模型之外的网络请求')
    if (++count > 32) throw new Error('已达到单次任务的模型请求上限')
    if (model.demo) return example(request, task)

    // 仅在最终请求时附加密钥，SDK 的配置、会话库、日志和工具环境不接触真实密钥。
    const body = await request.json()
    body.model = model.model
    // A shell pipeline needs explicit review even when it is only intended for inspection.
    const inspecting = readOnly(task.text)
    if (inspecting && Array.isArray(body.tools)) {
      body.tools = body.tools.filter((t: {function?: {name?: string}}) =>
        ['read','glob','grep'].includes(t.function?.name ?? ''))
    }
    const guidance = inspecting
      ? 'This turn is read-only. Use read on ordinary project text files and directories, glob for non-hidden file names and grep on individual text files only. Do not use a shell, edit files, access secrets or look outside the project. Summarize available evidence if a tool is unavailable.'
      : 'For project exploration use read for directories and files, glob for paths, and grep on specific files. Prefer these tools to shell pipelines. Use shell only when the dedicated tools cannot accomplish the task.'
    const identity = modelIdentity(endpoint, model.model)
    const system = body.messages[0]
    if (system?.role === 'system' && typeof system.content === 'string') {
      // Only replace the SDK-generated block. Keep user messages and history verbatim.
      const block = /^# Your Model\r?\n- Name: Waiter Chat\r?\n- Provider ID: waiter\r?\n- Model ID: chat\r?$/m
      system.content = (block.test(system.content)
        ? system.content.replace(block, () => identity)
        : system.content + '\n\n' + identity) + '\n' + guidance
    } else {
      body.messages.unshift({role:'system', content:identity + '\n' + guidance})
    }
    return transport(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...(model.apiKey ? { authorization: 'Bearer ' + model.apiKey } : {}),
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(240_000)]),
    })
  }
  return { selection, config, fetch }
}
