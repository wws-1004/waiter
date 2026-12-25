import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
export default function MessageBody({text,remote}:{text:string;remote:boolean}){return <Markdown remarkPlugins={[remarkGfm]} components={{img:({alt})=><span>{alt||'图片'}</span>,a:({children,href})=> /^https?:\/\//i.test(href||'')&&!remote?<a target="_blank" rel="noreferrer" href={href}>{children}</a>:<span>{children}</span>}}>{text}</Markdown>}
