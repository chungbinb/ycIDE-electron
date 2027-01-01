import { join, resolve } from 'node:path'
import { existsSync, readdirSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const base = join(repo,'tests/fixtures/compiler-matrix')
export const suite=['core','flow','canvas','dll','variant','object','sdk','window','sdk-object']

export async function clang(dir,arch,{tools=join(repo,'compiler'),app=repo,env=process.env}={}) {
  if(!existsSync(join(dir,'temp/main.cpp')))throw Error('公共生成阶段未产生 main.cpp，未启动 LLVM')
  const sdk = resolve(tools,'MSVCSDK'), m = sdk+'/MSVC/14.44.35207', k = sdk+'/WindowsKits/10'
  const inc = k+'/Include/10.0.26100.0', lib = k+'/Lib/10.0.26100.0'
  const outputFile = join(dir,'llvm.exe')
  const libs = 'kernel32 user32 gdi32 comctl32 oleaut32 winmm advapi32 ole32 gdiplus comdlg32 winspool msimg32 ws2_32 shlwapi shell32'.split(' ')
  const args = ['--driver-mode=cl','--target='+(arch==='x86'?'i686':'x86_64')+'-pc-windows-msvc',
    '/DNOMINMAX','/FIemmintrin.h','/FIarray','/std:c++17','/utf-8','/EHsc','/O2','/MT','/Gy','/w','-fuse-ld=lld',
    ...[m+'/include',inc+'/ucrt',inc+'/um',inc+'/shared',resolve(app,'lib/krnln/include')].map(x=>'/imsvc'+x),
    ...readdirSync(join(dir,'temp')).filter(f=>f.endsWith('.cpp')).map(f=>'temp/'+f),resolve(app,'lib/krnln/impl/windows.cpp'),'/Fe:llvm.exe','/link','/OPT:REF',
    ...[m+'/lib',lib+'/um',lib+'/ucrt'].map(x=>'/libpath:'+x+'/'+arch),...libs.map(x=>x+'.lib')]
  try {
    await promisify(execFile)(resolve(tools,'llvm/bin/clang.exe'),args,{cwd:dir,env,timeout:180000,windowsHide:true})
    return {success:true,outputFile}
  } catch(e) {return {success:false,error:e.killed?'compile timeout':e.stderr||e.stdout||e.message}}
}

export function fixtureData(id) {
  if (!suite.includes(id)) throw Error('未知样例 '+id)
  const fixture=id==='core'?base:join(base,id)
  const files=readdirSync(fixture).filter(f=>/\.(eyc|ecc|ell|efw)$/i.test(f))

  const expected = readFileSync(join(fixture,'expected.txt'),'utf8').trim().split(/\r?\n/)
  return { fixture, files, expected }
}

export function createProject(projectDir, id, compiler) {
  const {fixture,files} = fixtureData(id)
  mkdirSync(projectDir)
  const projectFile='语义.epp'
  writeFileSync(join(projectDir,projectFile),'Version=1\nProjectName=Matrix\nOutputType='+(id==='window'?'WindowsApp\nUiProvider=ycide.krnln.win32':'WindowsConsole')+'\nPlatform=windows\n'+(compiler?'Compiler='+compiler+'\n':'')+files.map(f=>'File='+(f.endsWith('.ecc')?'EYC':f.slice(-3).toUpperCase())+'|'+f+'|1').join('\n')+'\n')
  for(const f of files)writeFileSync(join(projectDir,f),readFileSync(join(fixture,f)))
  return projectFile
}

export async function buildSdkPackage(root, sdk=join(repo,'sdk/native'), tools=join(repo,'compiler')) {
  const exe=promisify(execFile)
  const files=[]
  for(const arch of ['x86_64','x86']){
    const out=join(root,arch+'.dll')
    await exe(resolve(tools,'zig/zig.exe'),['c++','-std=c++17','-target',arch+'-windows-gnu','-shared','-O1','-s',join(sdk,'example/demo.cpp'),'-luser32','-o',out],{timeout:180000,windowsHide:true})
    files.push(out)
  }
  await exe(process.execPath,[join(sdk,'pack.mjs'),join(sdk,'example/manifest.json'),files[0],root,files[1]])
  return join(root,'democalc.yclib')
}

export function compareOutput(output,expected) {
  const frames=[...output.matchAll(/BEGIN\|([^\r\n]*?)\|END/g)]
  if(frames.length!==1 || frames[0][1].includes('BEGIN|'))throw Error('需要唯一且完整的测试输出')
  const actual=frames[0][1].split('|')
  const diff=[]
  for(let i=0;i<Math.max(actual.length,expected.length);i++){
    if(actual[i]!==expected[i])diff.push({line:i+1,expected:expected[i],actual:actual[i]})
  }
  return {actual,diff,status:diff.length?'结果错误':'通过'}
}
