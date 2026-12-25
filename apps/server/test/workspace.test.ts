import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { browse, listFiles, openDirectory, readText, roots } from '../src/workspace.js'

async function fixture(t: TestContext) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'waiter-files-')))
  t.after(() => rm(parent, {recursive: true, force: true}))
  const root = join(parent, '示例 项目')
  await mkdir(root)
  await mkdir(join(root, 'src'))
  await writeFile(join(root, 'src', 'main.ts'), 'export const name = "你好"\n')
  await writeFile(join(parent, 'outside.txt'), 'outside')
  return { parent, root }
}

test('项目选择器返回规范路径、父目录和按名称排序的可见目录', async t => {
  const { root, parent } = await fixture(t)
  await Promise.all(['lib10', 'lib2', '.git', 'node_modules'].map(name => mkdir(join(root, name))))
  await writeFile(join(root, 'hello.txt'), 'hi')
  assert.deepEqual(await openDirectory(join(root, 'src', '..')), {name: '示例 项目', path: root})
  assert.deepEqual(await browse(root), {path: root, parent, folders: ['lib2','lib10','src'].map(name=>({name,path:join(root,name)}))})
  const {home, desktop} = await roots()
  assert.equal(await realpath(home), home)
  assert.equal(await realpath(desktop), desktop)
  for(const bad of ['.', '', 'src', join(root, 'hello.txt'), join(root, '.git')]){
    await assert.rejects(browse(bad))
    await assert.rejects(openDirectory(bad))
  }
  await assert.rejects(openDirectory(join(root, 'missing')), {message: '文件或目录不存在'})
})

test('按目录、文件顺序展示项目并预览文本', async t => {
  const {root} = await fixture(t)
  await writeFile(join(root, 'README.md'), '# Waiter')
  await writeFile(join(root, 'empty'), '')
  assert.deepEqual(await listFiles(root, ''), [
    {name:'src', path:'src', dir:true},
    {name:'empty', path:'empty', dir:false},
    {name:'README.md', path:'README.md', dir:false},
  ])
  assert.deepEqual(await listFiles(root,'src'), [{name:'main.ts',path:'src/main.ts',dir:false}])
  assert.deepEqual(await readText(root,'src/main.ts'), {path:'src/main.ts',content:'export const name = "你好"\n',language:'typescript'})
  assert.equal((await readText(root,'README.md')).language,'markdown')
  assert.equal((await readText(root,'empty')).content,'')
})

test('拒绝路径穿越、绝对路径、敏感文件和软硬链接', async t => {
  const { parent, root } = await fixture(t)
  await mkdir(join(root, '.git'))
  for(const name of ['.env.production','.git/config','id_rsa','secrets.json','server.key','test.pem','credentials.yaml']){
    await writeFile(join(root,name),'private')
    await assert.rejects(readText(root,name))
  }
  await symlink(parent, join(root, 'alias'), 'dir')
  await symlink(join(parent,'outside.txt'),join(root,'linked.txt'),'file')
  await link(join(parent,'outside.txt'),join(root,'hard.txt'))
  for(const name of ['.', '..', '../outside.txt', 'src/../outside.txt', 'src\\..\\outside.txt', 'src//main.ts', 'alias/outside.txt', 'linked.txt', 'hard.txt', join(parent,'outside.txt'), 'c:/outside.txt', 'foo\0', 'src/main.ts:alias']){
    await assert.rejects(readText(root,name))
  }
  for(const name of ['.git', '..', 'alias', 'src/main.ts']) await assert.rejects(listFiles(root,name))
  const names=(await listFiles(root,'')).map(f=>f.name)
  assert.deepEqual(names,['src','hard.txt'])
  await rename(root, join(parent,'moved'))
  await symlink(parent,root,'dir')
  await assert.rejects(listFiles(root, ''))
  await assert.rejects(readText(root,'outside.txt'))
})

test('超大、二进制、非 UTF-8 和含私钥内容的文件均拒绝预览', async t => {
  const {root} = await fixture(t)
  await writeFile(join(root,'big.log'),'x'.repeat(512*1024+1))
  await writeFile(join(root,'binary'),Buffer.from([65,0,66]))
  await writeFile(join(root,'invalid'),Buffer.from([0xff]))
  await writeFile(join(root,'example.txt'),'-----BEGIN OPENSSH PRIVATE KEY-----')
  for(const file of ['big.log','binary','invalid','example.txt']) await assert.rejects(readText(root,file))
})
