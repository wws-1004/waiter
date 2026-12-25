import { constants } from 'node:fs'
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve, parse, sep } from 'node:path'

const maxBytes = 512 * 1024
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const privateFolders = new Set([
  '.git', '.hg', '.svn', '.ssh', '.gnupg', '.aws', '.azure', '.docker', '.kube', '.password-store',
  '.terraform', '.npm', '.pki', '.netrc', '.vault', '.codex', '.claude', '.opencode', 'keychains', 'login data',
])
const publicDotfiles = new Set(['.gitignore', '.gitattributes', '.editorconfig', '.prettierignore', '.dockerignore'])
const invalid = /[\u0000-\u001f\u007f]/
const sensitive = /(?:^|[._-])(?:secrets?|credentials?|passwords?|api[-_]?keys?|service[-_]?account|private[-_]?key|id_(?:rsa|dsa|ecdsa|ed25519))(?:$|[._-])|^(?:auth|tokens?)(?:$|\.(?:json|ya?ml|toml|txt)$)|\.(?:pem|p12|pfx|key|jks|keystore|kdbx|(?:sqlite3?|db)(?:-wal|-shm)?)$/i
const languages: Record<string, string> = {
  ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript',
  md: 'markdown', mdx: 'markdown', py: 'python', rb: 'ruby', rs: 'rust', sh: 'bash', zsh: 'bash',
  yml: 'yaml', yaml: 'yaml', json: 'json', jsonc: 'json', css: 'css', scss: 'scss', html: 'html',
  vue: 'vue', svelte: 'svelte', java: 'java', go: 'go', kt: 'kotlin', swift: 'swift', dart: 'dart',
  cpp: 'cpp', c: 'c', h: 'c', cs: 'csharp', php: 'php', sql: 'sql', xml: 'xml', toml: 'toml',
}

class WorkspaceError extends Error {}

function deny(message = '不允许访问这个路径'): never {
  throw new WorkspaceError(message)
}

// 文件系统异常含有本机绝对路径，只返回适合显示给用户的信息。
async function guarded<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action()
  } catch (err) {
    if (err instanceof WorkspaceError) throw err
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') deny('文件或目录不存在')
    if (code === 'EPERM' || code === 'EACCES') deny('没有权限访问此位置')
    deny('无法读取此位置，请检查文件或目录')
  }
}

function isVisible(name: string, folder: boolean) {
  const lower = name.toLowerCase()
  if (!name || invalid.test(name) || /[\\/:]|[. ]$/.test(name)) return false
  if (lower.startsWith('.')) return !folder && publicDotfiles.has(lower)
  if (folder) return lower !== 'node_modules' && !privateFolders.has(lower)
  return !sensitive.test(name)
}

async function directory(input: string) {
  if (typeof input !== 'string' || !isAbsolute(input) || invalid.test(input) || /^[\\/]{2}/.test(input))
    deny('请选择本机的绝对目录路径')
  const path = await realpath(input)
  if (path.split(sep).some(part => privateFolders.has(part.toLowerCase()))) deny()
  if (process.platform !== 'win32' && /^\/(dev|sys|proc)(?:\/|$)/.test(path)) deny()
  if (!(await stat(path)).isDirectory()) deny('请选择一个目录')
  return path
}

export async function roots() {
  return guarded(async () => {
    const home = await directory(homedir())
    const desktop = await directory(join(home, 'Desktop')).catch(() => home)
    return { home, desktop }
  })
}

export async function browse(input: string) {
  return guarded(async () => {
    const path = await directory(input)
    const parent = dirname(path)
    const folders = (await readdir(path, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && isVisible(entry.name, true))
      .map(({ name }) => ({ name, path: join(path, name) }))
      .sort((a, b) => collator.compare(a.name, b.name))
    return { path, parent: parent === path ? null : parent, folders }
  })
}

export async function openDirectory(input: string) {
  return guarded(async () => {
    const path = await directory(input)
    if (path === parse(path).root) deny('请选择具体的项目目录')
    return { name: basename(path), path }
  })
}

// 项目根目录取自已打开项目的记录，文件路径只接受以 / 分隔的相对路径。
async function target(root: string, relative: string, folder: boolean) {
  const { path: base } = await openDirectory(root)
  // macOS 的 /tmp 和 /var 是系统别名。其它根路径变化可能来自项目被替换为符号链接。
  const expected = process.platform === 'darwin'
    ? resolve(root).replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1')
    : resolve(root)
  if (expected !== base) deny()
  if (typeof relative !== 'string') deny()
  const parts = folder && (relative === '' || relative === '.') ? [] : relative.split('/')
  let path = base
  for (const [i, part] of parts.entries()) {
    const needDir = folder || i < parts.length - 1
    if (!isVisible(part, needDir)) deny()
    path = join(path, part)
    const info = await lstat(path)
    if (info.isSymbolicLink() || (needDir ? !info.isDirectory() : !info.isFile())) deny()
  }
  if (await realpath(path) !== path) deny()
  return { path, relative: parts.join('/') }
}

export async function listFiles(root: string, relative: string) {
  return guarded(async () => {
    const dir = await target(root, relative, true)
    return (await readdir(dir.path, { withFileTypes: true }))
      .filter(entry => (entry.isDirectory() || entry.isFile()) && isVisible(entry.name, entry.isDirectory()))
      .map(entry => ({
        name: entry.name,
        path: dir.relative ? dir.relative + '/' + entry.name : entry.name,
        dir: entry.isDirectory(),
      }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || collator.compare(a.name, b.name))
  })
}

export async function readText(root: string, relative: string) {
  return guarded(async () => {
    const { path } = await target(root, relative, false)
    const before = await lstat(path)
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const info = await file.stat()
      if (!info.isFile() || info.nlink > 1 || info.dev !== before.dev || info.ino !== before.ino ||
          await realpath(path) !== path) deny()
      if (info.size > maxBytes) deny('文件超过 512 KiB，无法预览')
      // 即使读取时文件增长，也不读取超过上限的内容。
      const bytes = Buffer.alloc(info.size + 1)
      let size = 0
      while (size < bytes.length) {
        const chunk = await file.read(bytes, size, bytes.length - size)
        if (!chunk.bytesRead) break
        size += chunk.bytesRead
      }
      if (size !== info.size) deny('文件已更改，请重新打开')
      let content: string
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))
      } catch {
        deny('只支持预览 UTF-8 文本')
      }
      if (/[\u0000-\u0008\u000b\u000e-\u001f]/.test(content)) deny('不支持预览二进制文件')
      if (/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(content)) deny('无法预览包含私钥的文件')
      const ext = extname(path).slice(1).toLowerCase()
      return { path: relative, content, language: Object.hasOwn(languages, ext) ? languages[ext]! : 'text' }
    } finally {
      await file.close()
    }
  })
}
