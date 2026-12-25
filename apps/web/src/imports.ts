import type {FilePreview} from './api'

export async function parseFile(file: File): Promise<FilePreview> {
  const path=file.webkitRelativePath || file.name
  if(file.size > 12*1024*1024) throw Error('单个文件限 12 MB')
  if (/(^|\/)(\.|node_modules\/|dist\/|target\/|build\/|coverage\/)|(?:^|[\/._-])(?:token|credentials?|secrets?|password|id_rsa|api[_-]?key)(?:$|[\/._-])|\.(?:key|p12|pem|jks|db|sqlite)$/i.test(path)) throw Error('已跳过隐藏文件、依赖或敏感文件')
  const language=file.name.split('.').pop()?.toLowerCase()||'text'
  let content=''
  if(language==='pdf'){
    const [pdf,worker]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    pdf.GlobalWorkerOptions.workerSrc=worker.default
    const loader=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false})
    loader.onPassword=()=>{void loader.destroy()}
    try{
      const doc=await loader.promise
      for(let i=1;i<=Math.min(40,doc.numPages)&&content.length<24000;i++){
        const page=await doc.getPage(i)
        const {items}=await page.getTextContent()
        const line=items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('').trim()
        if(line)content+='\n第 '+i+' 页\n'+line+'\n'
      }
      if(doc.numPages>40) content+='\n仅提取前 40 页'
    }finally{await loader.destroy()}
  }else if(language==='docx'){
    const {unzipSync,strFromU8}=await import('fflate')
    const xml=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>e.name==='word/document.xml' && e.originalSize<=8*1024*1024})['word/document.xml']
    if(!xml)throw Error('文档损坏或正文超过 8 MB')
    const doc=new DOMParser().parseFromString(strFromU8(xml),'application/xml')
    content=Array.from(doc.getElementsByTagNameNS('*','p')).map(p=>p.textContent).join('\n')
  }else{
    if(file.size>512*1024)throw Error('文本文件上限为 512 KB')
    content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    if(content.includes('\0') || /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(content))throw Error('跳过二进制或密钥文件')
  }
  if(!content.trim())throw Error('未提取到文字，请选择有文本层的文件')
  if(content.length>24000)content=content.slice(0,23970)+'\n…（仅引用前 24,000 字符）'
  return {path,content,language}
}

export async function figmaContext(link:string,key:string):Promise<FilePreview>{
  const url=new URL(link)
  const file=url.pathname.match(/^\/(?:design|file|proto)\/([a-zA-Z0-9]+)/)?.[1]
  const id=url.searchParams.get('node-id')?.replace('-',':')
  if(!['www.figma.com','figma.com'].includes(url.hostname)||!file||!id||!/^\d+:\d+$/.test(id))throw Error('请在 Figma 选中一个图层后复制链接，链接里需要 node-id')
  if(!key.trim())throw Error('请输入 Figma 个人访问令牌')
  const r=await fetch('https://api.figma.com/v1/files/'+file+'/nodes?depth=4&ids='+encodeURIComponent(id),{
    headers:{'X-Figma-Token':key.trim()},redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)
  })
  if(!r.ok)throw Error(r.status===429?'Figma 请求过于频繁，请稍后重试':'无法读取节点，请检查令牌和文件权限（'+r.status+'）')
  const data=await r.json()
  const node=data.nodes?.[id]?.document
  if(!node)throw Error('此文件中没有找到指定图层')
  const rows:string[]=[]
  function visit(n:Record<string,any>,depth:number){
    if(rows.length>=120||n.visible===false)return
    const {width,height}=n.absoluteBoundingBox||{}
    const fill=n.fills?.find?.((x:any)=>x.type==='SOLID'&&x.visible!==false)?.color
    const hex=fill?'#'+['r','g','b'].map(c=>Math.round(255*fill[c]).toString(16).padStart(2,'0')).join(''):null
    const style=n.style
    rows.push('  '.repeat(depth)+[n.type,n.name,width?Math.round(width)+'×'+Math.round(height):'',hex,n.layoutMode,
      n.itemSpacing?'gap '+n.itemSpacing:'',n.cornerRadius?'radius '+n.cornerRadius:'',style?.fontFamily,style?.fontSize,n.characters].filter(Boolean).join(' · '))
    if(depth<4)n.children?.forEach((c:any)=>visit(c,depth+1))
  }
  visit(node,0)
  return {path:'Figma · '+node.name,language:'design',content:rows.join('\n').slice(0,22000)}
}

export function exportText(name:string,text:string){
  const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url
  link.download=name.replace(/[\\/:*?"<>|]/g,'-').slice(0,72)+'.md'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
