import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join,resolve } from 'node:path'
import './native-stage.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const env = { ...process.env }
if (process.argv.includes('--offline')) env.CARGO_NET_OFFLINE = 'true'

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const args = ['node_modules/@tauri-apps/cli/tauri.js', 'build', '--config', 'src-tauri/tauri.desktop.conf.json']
if (process.platform === 'darwin') args.push('--bundles', 'app')
if (process.platform === 'win32') args.push('--bundles','nsis')
run(process.execPath, args)

if (process.platform === 'darwin') {
  const target = resolve(root, env.CARGO_TARGET_DIR || 'src-tauri/target')
  const app = join(target, 'release/bundle/macos/Waiter.app')
  const resources = join(app, 'Contents/Resources')
  // 本地自用的 ad hoc 签名不需要 Apple Developer 会员。正式签名由 Tauri 负责。
  if (!env.APPLE_SIGNING_IDENTITY) run('codesign', ['--force', '--sign', '-', app])
  run('codesign', ['--verify', '--deep', '--strict', app])
  run(join(resources,'host/node'), ['scripts/native-smoke.mjs',join(resources,'host'),join(resources,'web')])
}
