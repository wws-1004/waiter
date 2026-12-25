import {readFileSync,writeFileSync} from 'node:fs'
const {name,version,dependencies,engines}=JSON.parse(readFileSync('package.json'))
const manifest={name,version,type:'module',private:true,engines,dependencies}
const lock=JSON.parse(readFileSync('package-lock.json'))
for(const [id, pkg] of Object.entries(lock.packages)){
 if(pkg.dev)delete lock.packages[id]
}
lock.packages['']=manifest
for(const [file,data] of [['package.json',manifest],['package-lock.json',lock]]){
 writeFileSync('dist/runtime/'+file,JSON.stringify(data,null,2)+'\n')
}
