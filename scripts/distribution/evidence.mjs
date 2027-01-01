import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fixtureData } from '../compiler-fixtures.mjs'
import { json, pkg, root } from './build.mjs'
import { packagePath, sha256 } from './archive.mjs'
import { architectures, backends, verifyMatrix } from './matrix.mjs'
import { examples, verifyLibraries } from './libraries.mjs'

// 证据跟随源码内容，兼容 Git 在 Windows 和 CI 间转换文本换行。包内文件仍逐字节校验。
const sourceHash = file => sha256(readFileSync(file,'utf8').replace(/\r\n/g,'\n'))

export const evidencePath = join(root,'src/shared/libraryEvidence.json')
// 人工审核样例中的直接调用。不要按同名、关键字或运行库的存在推定整个库兼容。
const calls = {
  core:['mid','SpaceBin','band','fputs'],
  flow:['ToInt'],
  canvas:['Core282_GetPixel','Core291_FillRect'],
  variant:['Core613_GetNum','Core618_set'],
  window:['WriteFile','ToBin','DestroyWin']
}

export function makeEvidence(folder, rows) {
  verifyMatrix(rows)
  const dir = join(folder,'lib/krnln')
  const path = join(dir,'krnln.commands.ycmd.json')
  const api = json(path)
  const groups = Object.entries(calls).map(([id,keys])=>{
    const {files,fixture,expected} = fixtureData(id)
    const source = readFileSync(join(fixture,'测试.eyc'),'utf8')
    const sources = files.sort().map(file=>({
      path:relative(root,join(fixture,file)).replaceAll('\\','/'),sha256:sourceHash(join(fixture,file))
    }))
    const commands = keys.map(key=>{
      const command = api.commands.find(c=>c.commandId==='krnln.'+key)
      if (!command || command.isHidden || command.interfaceOnly) throw Error('缺少可测命令 '+key)
      const { commandId, displayName:name, ownerTypeName:owner='' } = command
      const target = owner ? source.match(new RegExp('^\\.局部变量\\s+(\\S+),\\s*'+owner+'\\s*$','m'))?.[1] : ''
      if ((owner && !target) || !source.includes((target?target+'.':'')+name+' (')) throw Error(id+' 中找不到直接调用 '+commandId)
      return { commandId, name, owner }
    })
    const report = architectures.flatMap(arch=>backends.map(backend=>{
      const {status,diff,actual} = rows.find(r=>r.id===id && r.arch===arch && r.backend===backend)
      return {arch,backend,status,diff,actual}
    }))
    return {id,sources,commands,expected,report}
  })
  return { ide:pkg.version, library:api.libraryVersion, platform:'windows', manifest:sourceHash(path),
    implementation:sourceHash(join(dir,api.implementations.windows.entry)), groups }
}

// 样例只证明相应构建模式下的代表性程序能运行。与上方的逐命令语义证据分开存放。
export function sampleInputs(folder,id) {
  const dir=join(folder,'lib',id)
  const commands=id+'.commands.ycmd.json'
  const api=json(join(dir,commands))
  const paths=new Set(['plugin.json',id+'.library.json',commands,api.implementations.windows.entry])
  for (const cmd of api.commands) if (cmd.implementations?.windows) paths.add(cmd.implementations.windows.entry)
  for (const name of [id+'.constants.json',id+'.window-units.json','window-units.json']) {
    if (existsSync(join(dir,name))) paths.add(name)
  }
  return [...paths].sort().map(name=>({ path:packagePath(name),sha256:sourceHash(join(dir,name)) }))
}

export function sampleFixtures() {
  const paths=['scripts/native/library-probes.mjs','scripts/distribution/eui.mjs','scripts/distribution/libraries.mjs',
    'examples/pop3/本机邮箱.mjs',...examples.flatMap(([id,name])=>['.epp','.eyc'].map(ext=>'examples/'+id+'/'+name+ext))]
  return paths.map(path=>({path,sha256:sourceHash(join(root,path))}))
}

export function releaseEvidence(folder,report) {
  if (report.issues.length || report.error || report.registered!==report.metadata.libraries.length) {
    throw Error('发行验证存在异常，不生成实测证据')
  }
  verifyLibraries(report)
  const samples=report.metadata.libraries.map(({id,version})=>{
    const modes=Object.fromEntries(architectures.map(arch=>{
      const entries=report.libraries.filter(r=>r.id===id && r.arch===arch).map(r=>r.mode)
      if (id==='eui' && report.eui.some(r=>r.arch===arch)) entries.push('eui')
      if (report.zigLibrary.some(r=>r.id===id && r.arch===arch)) entries.push('zig')
      if (!entries.length) throw Error('缺少库样例 '+id+' '+arch)
      return [arch,entries]
    }))
    return {id,version,inputs:sampleInputs(folder,id),modes}
  })
  return {...makeEvidence(folder,report.matrix),samples,sampleFixtures:sampleFixtures()}
}

export function assertEvidence(value) {
  if (!isDeepStrictEqual(value,json(evidencePath))) throw Error('A2 证据与当前结果不符，请在通过完整测试后更新证据并重新打包验证')
}

export async function checkViewer(page,value) {
  const commands = value.groups.flatMap(group=>group.commands.map(c=>[c.commandId,group.id]))
  const errors = await page.evaluate(async calls=>{
    const failed=[]
    for (const [id,fixture] of calls) {
      const def=await window.api.library.definition('krnln',id,'windows')
      if (!def?.verified || def.fixture!==fixture) failed.push(id)
    }
    // 同名全局命令、其他对象和非 Windows 平台都不能沿用上述证据。
    for (const [id,platform] of [['krnln.FillRect','windows'],['krnln.Core320_FillRect','windows'],['krnln.mid','linux']]) {
      if ((await window.api.library.definition('krnln',id,platform))?.verified) failed.push(id+' '+platform)
    }
    return failed
  },commands)
  if (errors.length) throw Error('实测状态有误 '+errors.join('、'))
  await page.getByTitle('支持库',{exact:true}).first().click()
  await page.getByText('支持库查看器',{exact:true}).first().click()
  const view = page.locator('.library-public')
  await view.getByRole('searchbox').fill('取文本中间')
  await view.getByRole('button',{name:'取文本中间',exact:true}).first().click()
  await view.getByText('实测通过',{exact:true}).nth(5).waitFor({timeout:12000})
  await view.getByText(/发布验证.*compiler-matrix/).first().waitFor({timeout:12000})
  await view.getByLabel('本库文档覆盖率').waitFor({timeout:12000})
  await view.getByLabel('本库样例验证').filter({hasText:/x86.*x64.*自研普通.*静态/}).waitFor({timeout:12000})
  await view.getByRole('button',{name:'关闭查看器'}).click()
  return commands.length
}
