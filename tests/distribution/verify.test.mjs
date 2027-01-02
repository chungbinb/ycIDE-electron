import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { documented } from '../../src/shared/libraryDocumentation.mjs'
import { compareOutput, fixtureData, suite } from '../../scripts/compiler-fixtures.mjs'
import { json, root, pkg } from '../../scripts/distribution/build.mjs'
import { baseline, checkSourceFiles, compareFiles, fileHash, inventory, packagePath, unexpectedCredential, unpack } from '../../scripts/distribution/archive.mjs'
import { inspectPE, inspectStatic } from '../../scripts/distribution/pe.mjs'
import { runtimeContract } from '../../scripts/distribution/runtime.mjs'
import { auditMetadata } from '../../scripts/distribution/metadata.mjs'
import { architectures, backends, verifyMatrix } from '../../scripts/distribution/matrix.mjs'
import { examples, verifyLibraries } from '../../scripts/distribution/libraries.mjs'
import { makeEvidence, evidencePath, sampleInputs, sampleFixtures } from '../../scripts/distribution/evidence.mjs'

test('包路径拒绝越界、别名和设备名，接受中文文件',()=>{
  assert.equal(packagePath('目录\\测试.eyc'),'目录/测试.eyc')
  for (const name of ['../file','C:\\file','/file','a\\..\\b','CON.txt','name:extra','abc.','a//b','x/ ']) {
    assert.throws(()=>packagePath(name),/路径/)
  }
})

test('清点独立识别缺失、多余、摘要或长度不符，并精确到包内路径',()=>{
  const issues=[]
  const item={size:10,sha256:'a'}
  compareFiles({ok:item,missing:item,digest:item,size:item},{
    ok:item,extra:item,digest:{...item,sha256:'b'},size:{...item,size:2}
  },(code,path)=>issues.push([code,path]))
  assert.deepEqual(issues,[['missing','missing'],['digest','digest'],['digest','size'],['unexpected','extra']])
})

test('拒绝截断的可执行文件和损坏的压缩档案',()=>{
  assert.throws(()=>inspectPE(Buffer.alloc(0)))
  assert.throws(()=>inspectPE(readFileSync(join(root,'resources/native/yc-krnln-v1.dll')).subarray(0,1024)))
  assert.throws(()=>inspectStatic(Buffer.alloc(128)))
})

const contract=runtimeContract()
for (const arch of architectures) {
  test(arch+' 正式 DLL 清单对应同位数文件、真实导出和独立摘要',()=>{
    for (const spec of contract.runtime[arch].binaries) {
      const path=join(root,spec.path)
      const pe=inspectPE(readFileSync(path))
      assert.equal(pe.arch,arch,spec.path)
      assert.ok(pe.dll,spec.path)
      assert.equal(fileHash(path),spec.hash,spec.path)
      for (const name of spec.symbols) assert.ok(pe.exports.has(name),spec.path+'!'+name)
    }
  })
  test(arch+' 每个压缩静态库包含同位数对象和可解析的链接符号',()=>{
    for (const spec of contract.runtime[arch].archives) {
      const path=join(root,spec.path)
      assert.equal(fileHash(path),spec.hash,spec.path)
      const lib=inspectStatic(readFileSync(path))
      assert.equal(lib.arch,arch,spec.path)
      assert.ok(lib.objects>0,spec.path)
      for (const name of spec.symbols) assert.ok(lib.has(name),spec.path+'!'+name)
      assert.equal(lib.has('not_a_project_export'),false)
    }
  })
}

test('核心兼容宿主是共享 x86 进程，不把它判作 x64 DLL',()=>{
  const file=join(root,contract.host.path)
  const pe=inspectPE(readFileSync(file))
  assert.equal(pe.arch,'x86')
  assert.equal(pe.dll,false)
  assert.equal(fileHash(file),contract.host.hash)
})

test('说明覆盖率排除占位和名称复述，空命令库和隐藏接口均保留',()=>{
  for (const s of ['。','备用命令','本命令为初级对象成员命令。','取点。','【仅接口】','系统核心常量']) assert.equal(documented(s,'取点'),false)
  assert.equal(documented('取像素颜色。本命令为初级命令。','取点'),true)
  const issues=[]
  const {libraries,coverage}=auditMetadata(root,(...issue)=>issues.push(issue))
  assert.deepEqual(issues,[])
  assert.equal(libraries.find(l=>l.id==='ycui').coverage.commands.total,0)
  assert.ok(libraries.find(l=>l.id==='ogrelib').hiddenInterfaces>0)
  assert.equal(coverage.commands.total,libraries.reduce((n,l)=>n+l.coverage.commands.total,0))
  for (const l of libraries) for (const [key,{covered,total}] of Object.entries(l.coverage)) {
    assert.equal((l.gaps[key]||[]).length,total-covered,l.id+' '+key)
  }
})

test('只比较唯一输出段，少行、多行和重复结果都不会通过',()=>{
  assert.equal(compareOutput('banner\r\nBEGIN|42|END\r\n',['42']).status,'通过')
  assert.equal(compareOutput('BEGIN|1|2|END',['1']).diff[0].line,2)
  assert.equal(compareOutput('BEGIN|1|END',['1','2']).diff[0].line,2)
  for (const text of ['','BEGIN|1','BEGIN|1|END\nBEGIN|1|END']) assert.throws(()=>compareOutput(text,['1']))
})

// 构造验证器的输入，不执行程序，也不向仓库写回证据。
function sampleRows() {
  return suite.flatMap(id=>architectures.flatMap(arch=>backends.map(backend=>{
    const {expected}=fixtureData(id)
    return {id,arch,backend,expected,actual:[...expected],diff:[],status:'通过',machine:arch,exitCode:0}
  })))
}
test('缺组合、重复、错架构、非零退出、伪通过、实际输出漂移都阻止回填',()=>{
  const rows=sampleRows()
  assert.doesNotThrow(()=>verifyMatrix(rows))
  assert.throws(()=>verifyMatrix(rows.slice(1)))
  assert.throws(()=>verifyMatrix([rows[1],...rows.slice(1)]))
  for (const delta of [{machine:'arm64'},{exitCode:1},{diff:[{}]},{status:'不支持'},{actual:[]},{expected:[]}]) {
    assert.throws(()=>makeEvidence(root,[{...rows[0],...delta},...rows.slice(1)]))
  }
})
test('查看器所用证据绑定实际命令 ID、所有者和源文件',()=>{
  const evidence=makeEvidence(root,sampleRows())
  const stored=json(evidencePath)
  assert.deepEqual(evidence.groups,stored.groups)
  assert.equal(evidence.manifest,stored.manifest)
  assert.equal(evidence.implementation,stored.implementation)
  const commands=evidence.groups.flatMap(g=>g.commands)
  assert.ok(commands.some(c=>c.name==='填充矩形' && c.owner==='画板'))
  assert.ok(!commands.some(c=>c.name==='填充矩形' && c.owner!=='画板'))
})

test('缺失支持库、未链接、部署多余文件、EUI 和 Zig 错误都阻止回填',()=>{
  const metadata={libraries:['krnln','eui','cnvpe'].map(id=>({id}))}
  const libraries=architectures.flatMap(arch=>['ordinary','static'].map(mode=>({
    arch,id:'krnln',mode,status:'通过',dependencies:[],linked:['krnln'],exitCode:0
  })))
  const eui=architectures.map(arch=>({arch,standalone:true,embedded:true,exitCode:0}))
  const zigLibrary=architectures.flatMap(arch=>examples.map(([id,,expected])=>({
    id,arch,backend:'zig',expected,actual:[...expected],exitCode:0
  })))
  const data={metadata,libraries,eui,zigLibrary}
  assert.doesNotThrow(()=>verifyLibraries(data))
  for (const delta of [{libraries:libraries.slice(1)},{eui:[...eui,eui[1]]},{zigLibrary:zigLibrary.slice(1)}]) {
    assert.throws(()=>verifyLibraries({...data,...delta}))
  }
  for (const [name,key,value] of [
    ['libraries','linked',[]],['libraries','status','运行失败'],['libraries','dependencies',['extra.dll']],
    ['eui','embedded',false],['eui','standalone',false],['zigLibrary','actual',[]],['zigLibrary','exitCode',-1]
  ]) {
    const bad=structuredClone(data)
    bad[name][1][key]=value
    assert.throws(()=>verifyLibraries(bad))
  }
})

test('ZIP 回退保留中文和特殊字符，跳过外置编译器，不覆盖已有候选包', {skip:process.platform!=='win32'},()=>{
  const dist=mkdtempSync(join(tmpdir(),"ycIDE 验收'zip-"))
  try {
    const source=join(dist,'win-unpacked')
    mkdirSync(join(source,'compiler'),{recursive:true})
    writeFileSync(join(source,'compiler','outside.txt'),'skip')
    writeFileSync(join(source,'ycIDE.exe'),'archive fixture')
    writeFileSync(join(source,"名字'[1].txt"),'测试')
    for (const name of ['默认深色-副本.json','默认深色-渐变.json']) writeFileSync(join(source,name),name)
    mkdirSync(join(source,'lib'))
    writeFileSync(join(source,'lib','example.json'),'{}')
    const pack=()=>execFileSync(process.execPath,[join(root,'scripts/package-win-zip.mjs'),'--dist='+dist,'--zip'],{windowsHide:true,stdio:'pipe'})
    pack()
    const archive=join(dist,'ycIDE-win-unpacked-v'+pkg.version+'.zip')
    const manifest=baseline(archive,source)
    assert.throws(()=>pack(),/候选包已存在/)
    const app=join(dist,'app')
    assert.throws(()=>unpack(archive,app,{...manifest,sha256:'0'.repeat(64)}),/摘要不匹配/)
    unpack(archive,app,manifest)
    assert.deepEqual(inventory(app),manifest.files)
    assert.equal(Object.keys(manifest.files).length,5)
  } finally { rmSync(dist,{recursive:true,force:true,maxRetries:5}) }
})

test('内置库样例覆盖全部在册库，逐一绑定版本、输入和不同架构下的真实编译方式',()=>{
  const {samples,sampleFixtures:fixtures}=json(evidencePath)
  const {libraries}=auditMetadata(root,(_,path,error)=>assert.fail(path+' '+error))
  assert.deepEqual(fixtures,sampleFixtures())
  assert.deepEqual(samples.map(({id,version})=>[id,version]),libraries.map(({id,version})=>[id,version]))
  for (const {id,inputs,modes} of samples) {
    assert.deepEqual(inputs,sampleInputs(root,id),id)
    const expected=id==='eui'?['eui']:id==='cnvpe'?[]:['ordinary','static']
    if (examples.some(([lib])=>lib===id)) expected.push('zig')
    for (const arch of architectures) assert.deepEqual(modes[arch],expected,id+' '+arch)
  }
})

test('打包之前已经丢失的插件、SDK 和主题也会被报告，只放行已核对的公共模板',()=>{
  const files={}
  for (const dir of ['plugins','themes','sdk/native']) {
    const prefix=dir==='sdk/native'?'resources/':''
    for (const [path,item] of Object.entries(inventory(join(root,dir)))) {
      if (dir==='themes' && !/^默认[深浅]色(-渐变)?\.json$/.test(path)) continue
      files[prefix+dir+'/'+path]=item
    }
  }
  checkSourceFiles(files,(_,path,detail)=>assert.fail(path+' '+detail))
  const absent='plugins/ycide.compiler-native/plugin.json'
  const different='resources/sdk/native/pack.mjs'
  const theme=Object.keys(files).find(name=>name.startsWith('themes/') && name.endsWith('.json'))
  delete files[absent]
  delete files[theme]
  files[different]={sha256:'0'.repeat(64)}
  files['themes/自用.json']={}
  const issues=[]
  checkSourceFiles(files,(code,path)=>issues.push([code,path]))
  assert.deepEqual(issues,[['unexpected','themes/自用.json'],['missing',absent],['missing',theme],['digest',different]])
  const sample='lib/eui/portable/cmake/share/cmake-4.3/Templates/Windows/Windows_TemporaryKey.pfx'
  const pinned='a957fb8c8a3e3e7b1b8d2c58e97e02759b61cd7cbecca409c0763c8d6d9691f4'
  assert.ok(!unexpectedCredential(sample,pinned))
  assert.ok(unexpectedCredential(sample,''))
  for (const name of ['foo.pfx','prod.P12','resources/local.key','plugins/abc/.env.local','.env']) {
    assert.ok(unexpectedCredential(name,pinned))
  }
})
