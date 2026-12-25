import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdtempSync, rmSync, renameSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const runtime = join(dist, 'runtime')
const target = join(dist, 'native-host')
const offline = process.argv.includes('--offline')
const temporary = mkdtempSync(join(dist, '.native-'))
const install = join(temporary, 'prod')
const staged = join(temporary, 'host')
const win = process.platform === 'win32'

try {
  if (!existsSync(join(runtime, 'server.js'))) {
    throw new Error('请先执行 npm run build:server')
  }
  cpSync(runtime, install, {
    recursive: true,
    filter: (src) => basename(src) !== 'node_modules',
  })
  const args = ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund', offline ? '--offline' : '--prefer-offline']
  const npm = process.env.npm_execpath
  const result = npm
    ? spawnSync(process.execPath, [npm, ...args], { cwd: install, stdio: 'inherit' })
    : spawnSync(win ? 'npm.cmd' : 'npm', args, { cwd: install, stdio: 'inherit', shell: win })
  if (result.error || result.status !== 0) throw result.error ?? new Error('安装本地运行依赖失败')

  // 保留完整 SDK、平台二进制和第三方许可。只移除运行时不需要的开发文件。
  cpSync(install, staged, {
    recursive: true,
    filter(src) {
      const name = basename(src)
      if (['.bin', '.git', '.github', 'tests', '__tests__', 'examples', 'docs', 'coverage', 'benchmarks', '@types'].includes(name)) return false
      if (/\.map$|\.d\.[mc]?ts$|\.tsbuildinfo$|^(?:readme|changelog|contributing|history)\.md$/i.test(name)) return false
      return !name.endsWith('.ts') || statSync(src).isDirectory()
    },
  })
  const exe = join(staged, win ? 'node.exe' : 'node')
  copyFileSync(process.execPath, exe)
  if (!win) chmodSync(exe, 0o755)
  const license = [process.env.WAITER_NODE_LICENSE, join(dirname(process.execPath), '..', 'LICENSE'), join(dirname(process.execPath), 'LICENSE')].find(p => p && existsSync(p))
  if (!license) throw new Error('找不到 Node.js LICENSE，请设置 WAITER_NODE_LICENSE 为对应版本的许可证路径')
  copyFileSync(license, join(staged, 'LICENSE.node.txt'))
  copyFileSync(join(root, 'src-tauri/LICENSE.opencode.txt'), join(staged, 'LICENSE.opencode.txt'))
  rmSync(target, { force: true, recursive: true })
  renameSync(staged, target)
} finally {
  rmSync(temporary, { force: true, recursive: true })
}
