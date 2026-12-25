// 本机测试专用的 ARM64 调试包。正式分发前需配置签名与受信任的 HTTPS 连接。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const project = 'src-tauri/gen/android'
const options = {stdio:'inherit',env:{ ...process.env, CARGO_PROFILE_DEV_DEBUG:'0' }}
function tauri(...args) {
  execFileSync('npm',['run','tauri','--','android',...args],options)
}
if(!existsSync(join(project,'gradlew'))) tauri('init','--ci','--skip-targets-install')

function insert(file,anchor,line) {
  const path=join(project,'app',file)
  const content=readFileSync(path,'utf8')
  if (content.includes(line)) return
  if (!content.includes(anchor)) throw Error('无法匹配生成的 Android 模板 '+path)
  writeFileSync(path,content.replace(anchor, anchor+'\n'+line))
}

insert('build.gradle.kts','android {','    packaging.jniLibs.useLegacyPackaging = true')
insert('src/main/java/dev/waiter/workspace/MainActivity.kt',
       'super.onCreate(savedInstanceState)',
       `    if (android.os.Build.VERSION.SDK_INT >= 37 && savedInstanceState == null) {
      val localNetwork = "android.permission.ACCESS_LOCAL_NETWORK"
      if (checkSelfPermission(localNetwork) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
        requestPermissions(arrayOf(localNetwork), 101)
      }
    }`)

tauri('build','--debug','--target','aarch64','--apk','--ci')
