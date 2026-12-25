import assert from 'node:assert/strict'
import { mkdtemp, realpath, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { projectReading } from '../src/engine/reading.js'

test('自动阅读限定于当前项目内可预览文件，命令和写入不会继承授权', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'waiter-policy-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'app.ts'), 'export const answer = 42')
  await writeFile(join(root, '.env'), 'test')
  await symlink(join(root, '.env'), join(root, 'link.ts'))
  const read = (path: string, resource = path) =>
    projectReading(root, 'read', [resource], { name: 'read', args: { path } })
  assert.equal(await read('app.ts'), true)
  assert.equal(await read(join(root, 'app.ts'), 'app.ts'), true)
  assert.equal(await read('.'), true)
  for (const file of ['.env', '../app.ts', 'link.ts', '/etc/hosts', 'missing.ts'])
    assert.equal(await read(file), false)
  assert.equal(await read('app.ts', '.env'), false)
  for (const name of ['edit', 'write', 'shell']) {
    assert.equal(await projectReading(root, name, ['app.ts'], {name, args:{path:'app.ts', command:'ls'}}),false)
  }
  assert.equal(await projectReading(root,'glob',['**/*.ts'],{name:'glob',args:{pattern:'**/*.ts'}}),true)
  assert.equal(await projectReading(root,'glob',['*'],{name:'glob',args:{pattern:'*',hidden:true}}),false)
  assert.equal(await projectReading(root,'grep',['answer'],{name:'grep',args:{pattern:'answer',path:'app.ts'}}),true)
  assert.equal(await projectReading(root,'grep',['answer'],{name:'grep',args:{pattern:'answer',path:'.'}}),false)
})
