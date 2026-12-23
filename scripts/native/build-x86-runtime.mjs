// Rebuild PE32 adapters separately so the x64 ABI catalog is never overwritten.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../..',import.meta.url)))
const dir='resources/native/x86'
mkdirSync(dir,{recursive:true})
const tmp=mkdtempSync(join(tmpdir(),'yc-aux32-'))
const catalog=JSON.parse(readFileSync('resources/native/catalog.json','utf8'))
try {
  for (const [source,file,libs] of [
    ['com-bridge','yc-com-v1.dll',['-luser32','-lcomctl32','-lole32']],
    ['iconv','yc-iconv-v1.dll',[]]
  ]) {
    execFileSync('compiler/zig/zig.exe',['c++','-std=c++17','-target','x86-windows-gnu','-shared','-O1','-s','scripts/native/'+source+'.cpp',...libs,'-o',join(tmp,file)],{stdio:'inherit'})
    copyFileSync(join(tmp,file),join(dir,file))
  }
  const hashes={}
  const files=Object.values(catalog).map(lib=>lib.dll).concat('yc-com-v1.dll','yc-iconv-v1.dll')
  for(const name of files.sort()){
    const data=readFileSync(join(dir,name))
    if(data.readUInt16LE(data.readUInt32LE(60)+4)!==0x14c)throw Error('不是 x86 DLL '+name)
    hashes[name]=createHash('sha256').update(data).digest('hex')
  }
  writeFileSync(join(dir,'hashes.json'),JSON.stringify(hashes,null,2)+'\n')
} finally {rmSync(tmp,{recursive:true,force:true})}
