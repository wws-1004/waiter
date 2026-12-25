import { useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { api, toast, type Live } from './api'

type Request = Live['approvals'][number]
type Props = {
  request: Request
  chatId: string
  full: boolean
  auto: boolean
  enable: () => void
}

export function Approval({ request, chatId, full, auto, enable }: Props) {
  const checked = request.id.startsWith('project-read:')
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)
  const submitted = useRef(false)
  const automatic = (full || (checked && auto)) && !failed

  async function answer(allow: boolean) {
    if (submitted.current) return
    submitted.current = true
    setPending(true)
    try {
      await api('approval', { chatId, id: request.id, allow })
    } catch (e) {
      submitted.current = false
      setPending(false)
      setFailed(true)
      toast(e)
    }
  }
  useEffect(() => {
    if (automatic) void answer(true)
  }, [automatic, request.id, chatId])
  if (automatic) return null

  const [label, ...lines] = request.description.split('\n')
  const command = label.startsWith('shell · ')
  let details = request.description
  if (command) {
    try {
      const {command: text, description, ...rest} = JSON.parse(lines.join('\n'))
      if (typeof text === 'string') {
        details = (typeof description === 'string' ? description + '\n' : '') + text + (Object.keys(rest).length ? '\n' + JSON.stringify(rest, null, 2) : '')
      }
    } catch { /* Keep the full request for unrecognized tool formats. */ }
  }
  return <div className="approval">
    <b><ShieldCheck/>{command ? '允许执行这条命令？' : checked ? '允许阅读项目？' : '工具请求授权'}</b>
    <pre>{details}</pre>
    {checked && !auto && <small>可为当前项目和模型开启自动阅读。读取的内容会发送给所选模型。</small>}
    <footer>
      <button className="secondary" disabled={pending} onClick={() => answer(false)}>拒绝</button>
      {checked && !auto && <button className="secondary" disabled={pending} onClick={enable}>本项目自动阅读</button>}
      <button className="primary" disabled={pending} onClick={() => answer(true)}>允许一次</button>
    </footer>
  </div>
}
