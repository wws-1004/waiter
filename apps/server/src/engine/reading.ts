import { isAbsolute, relative, resolve, sep } from 'node:path'
import { listFiles, readText } from '../workspace.js'

// /read is an explicit, one-turn command. It never changes future permissions.
export function readOnly(text: string) {
  return /^\/read\s+\S/.test(text)
}

// Only the worker can label an approval as eligible for project reading.
// In particular, shell commands never inherit permission from their displayed text.
export async function projectReading(
  directory: string,
  action: string,
  resources: readonly string[],
  tool: { name: string; args?: Record<string, unknown> },
): Promise<boolean> {
  const args = tool.args
  if (!args || action !== tool.name || resources.length !== 1) return false
  if (!['read', 'glob', 'grep'].includes(action)) return false
  const value = args.path ?? (action === 'glob' ? '.' : undefined)
  if (typeof value !== 'string' || !value || value.split(/[\\/]/).includes('..')) return false
  const path = relative(directory, resolve(directory, value))
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep)) return false
  const file = path.split(sep).join('/')
  if (action === 'read') {
    if (resolve(directory, resources[0]) !== resolve(directory, value)) return false
  } else if (args.hidden || !args.pattern || args.pattern !== resources[0]) return false
  try {
    if (action === 'glob') {
      if (typeof args.pattern !== 'string' || /(^|[/\\])\.|^[/!~-]/.test(args.pattern)) return false
      await listFiles(directory, file)
    } else {
      // Never grant a recursive content search over unverified files.
      try {
        await readText(directory, file)
      } catch {
        if (action !== 'read') return false
        await listFiles(directory, file)
      }
    }
    return true
  } catch {
    return false
  }
}
