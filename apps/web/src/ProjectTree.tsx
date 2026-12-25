import { useEffect, useState, useMemo } from 'react'
import { ChevronRight, Folder, FolderOpen, LoaderCircle, ShieldCheck, SquarePen } from 'lucide-react'
import type { Chat, Project, State } from './api'

function age(updated: number) {
  const elapsed = Date.now() - updated
  if (elapsed < 60000) return '刚刚'
  if (elapsed < 3600000) return Math.floor(elapsed / 60000) + ' 分钟'
  if (elapsed < 86400000) return Math.floor(elapsed / 3600000) + ' 小时'
  return new Date(updated).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

type Props = {
  data: State
  projectId?: string
  chatId?: string
  open: (chat: Chat) => void
  create: (project: Project) => void
}

export function ProjectTree({ data, projectId, chatId, open, create }: Props) {
  const [closed, setClosed] = useState(() => new Set<string>())
  function toggle(id: string, collapse: boolean) {
    setClosed(prev => {
      const next = new Set(prev)
      if (collapse) next.add(id)
      else next.delete(id)
      return next
    })
  }
  useEffect(() => {
    if (projectId) toggle(projectId, false)
  }, [projectId, chatId])

  const groups = useMemo(() => {
    const result = new Map<string, Chat[]>()
    for (const chat of data.chats) {
      const group = result.get(chat.projectId) ?? []
      group.push(chat)
      result.set(chat.projectId, group)
    }
    for (const group of result.values()) group.sort((a,b) => b.updated - a.updated)
    return result
  }, [data.chats])
  return <nav className="project-list" aria-label="项目与聊天">
    {data.projects.map(project => {
      const chats = groups.get(project.id) ?? []
      const expanded = !closed.has(project.id)
      const current = project.id === projectId
      const active = chats.some(c => data.live?.chatId === c.id)
      const waiting = !!data.live?.approvals.length
      function start() {
        toggle(project.id, false)
        create(project)
      }
      return <section key={project.id} aria-label={project.name} className="project-group">
        <div className={'project-row' + (current ? ' current' : '')}>
          <button className="nav" title={project.path} aria-expanded={chats.length ? expanded : undefined}
            onClick={() => chats.length ? toggle(project.id, expanded) : start()}>
            {expanded && chats.length ? <FolderOpen/> : <Folder/>}
            <span className="ellipse">{project.name}</span>
            {project.id === 'demo' && <em>示例</em>}
            {!expanded && active && (waiting ? <ShieldCheck className="needs-approval"/> : <LoaderCircle className="spin"/>)}
            {!expanded && <ChevronRight className="folded"/>}
          </button>
          <button className="icon create-chat" title={'在 ' + project.name + ' 新建聊天'} onClick={start}><SquarePen/></button>
        </div>
        {expanded && chats.map(chat => {
          const running = data.live?.chatId === chat.id
          return <button key={chat.id} className={'nav thread' + (chat.id === chatId ? ' active' : '')}
            title={chat.title} aria-current={chat.id === chatId ? 'page' : undefined} onClick={() => open(chat)}>
            <span className="ellipse">{chat.title}</span>
            {running ? waiting ? <ShieldCheck className="needs-approval" aria-label="等待授权"/> :
              <LoaderCircle className="spin" aria-label="运行中"/> : <time>{age(chat.updated)}</time>}
          </button>
        })}
      </section>
    })}
  </nav>
}
