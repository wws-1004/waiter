import { useEffect, useState, useMemo } from 'react'
import { Popover } from 'radix-ui'
import { Ellipsis, Trash2, Pencil, FolderMinus, ChevronRight, Folder, FolderOpen, LoaderCircle, ShieldCheck, SquarePen } from 'lucide-react'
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
  actions: (item:Chat|Project,action:'rename'|'remove'|'closeProject')=>void
}

export function ProjectTree({ data, projectId, chatId, open, create, actions }: Props) {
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
  function menu(item:Chat|Project,busy:boolean){
    const chat='projectId' in item
    const label=chat?'会话操作 · '+item.title:'项目操作 · '+item.name
    return <Popover.Root><Popover.Trigger asChild>
      <button className="icon row-more" title={label} aria-label={label}><Ellipsis/></button>
    </Popover.Trigger><Popover.Portal>
      <Popover.Content align="start" sideOffset={4} collisionPadding={10} className="popup row-actions" onCloseAutoFocus={e=>e.preventDefault()}>
        {chat&&<Popover.Close className="line" onClick={()=>actions(item,'rename')}><Pencil/>重命名</Popover.Close>}
        <Popover.Close className={'line'+(chat?' delete-action':'')} disabled={busy}
          onClick={()=>actions(item,chat?'remove':'closeProject')}>
          {chat?<Trash2/>:<FolderMinus/>}{chat?'删除会话':'移除项目'}
        </Popover.Close>
        {busy&&<small>请先停止正在运行的会话</small>}
      </Popover.Content>
    </Popover.Portal></Popover.Root>
  }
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

            {!expanded && active && (waiting ? <ShieldCheck className="needs-approval"/> : <LoaderCircle className="spin"/>)}
            {!expanded && <ChevronRight className="folded"/>}
          </button>
          <button className="icon create-chat" title={'在 ' + project.name + ' 新建聊天'} onClick={start}><SquarePen/></button>
          {menu(project,active)}
        </div>
        {expanded && chats.map(chat => {
          const running = data.live?.chatId === chat.id
          return <div key={chat.id} className={'thread-row'+(chat.id===chatId?' selected':'')}>
            <button className={'nav thread' + (chat.id === chatId ? ' active' : '')}
            title={chat.title} aria-current={chat.id === chatId ? 'page' : undefined} onClick={() => open(chat)}>
            <span className="ellipse">{chat.title}</span>
            {running ? waiting ? <ShieldCheck className="needs-approval" aria-label="等待授权"/> :
              <LoaderCircle className="spin" aria-label="运行中"/> : <time>{age(chat.updated)}</time>}
            </button>
            {menu(chat,running)}
          </div>
        })}
      </section>
    })}
  </nav>
}
