// Verify each built-in independently, using the project reader, native code generator and linker.
// Only static runs receive the EXE alone. Ordinary builds keep their runtime files.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const catalog = JSON.parse(readFileSync('resources/native/catalog.json','utf8'))
const object = (type,call) => '.局部变量 实例, '+type+'\n实例.'+call+' ()'
const probes = {
  regex:object('正则表达式','是否为空'), exmlparser:object('XML树','释放'),
  sqlite3:object('Sqlite数据库','是否已打开'), sqlitedb:object('Sqlite数据库','是否已打开'),
  eexcel2000:object('Excel程序','释放'), eppt2000:object('PPT程序','释放'), eword2000:object('Word程序','释放'),
  commobj:object('快速文本对象','取长度'), einterprocess:object('邮槽服务器','关闭'),
  emmedia:object('录音','是否在录制'), edb:object('数据库连接','关闭'), edatastructure:object('链表','是否为空'),
  mysql:'断开MySql (0)', ecalc:object('复数运算','取实数'), btdownload:object('BT下载','取下载速度'),
  bmpoperate:object('位图','取宽度'), deelxregex:object('搜索结果DEELX','是否为空'),
  edirectx:object('输入设备','取鼠标灵敏值'), javalib:object('Java本地接口','取版本'),
  eapi:'取驱动器数量 (0)', opengl:'矩阵复位 ()', exmlrpc:object('远程服务','取客户数'),
  sock:object('网络客户端','断开'), isapi:object('互联网扩展','获取内容类型'), pop3:object('邮件信息','取主题'),
  phonecortrol:object('电话控制','断开'), esslayer:object('保密服务器','取消息代码'), twain:object('视频设备','结束捕获'),
  console:'.局部变量 实例, 控制台对象\n.局部变量 宽, 整数型\n.局部变量 高, 整数型\n实例.取显示区大小 (宽, 高)',
  edroptarget:'.局部变量 实例, 拖放对象\n实例.撤消拖放控件 (0)',
  ecompress:object('ZIP压缩','取进度提示'), espeechengine:object('机读文本','停止发音'),
  erawsock:'.局部变量 解析, 原始套接字\n.局部变量 头, IP报头\n解析.取IP报头 ({ 69, 0, 0, 20, 0, 1, 0, 0, 64, 1, 0, 0, 192, 0, 2, 1, 192, 0, 2, 2 }, 头)',
  enetintercept:object('网址信息','取族'), downlib:'取总下载速度 ()',
  ogrelib:object('三维向量','取向量长度'), dp1:'调试输出 (取字节集长度 (解压数据 (压缩数据 ({ 1, 2, 3 }))))',
  shell:'查询快捷方式 (“missing.lnk”)', eimgconverter:'转换到PNG (“missing.bmp”, “test.png”, 24)',
  internet:'清除所有附件 ()', portio:'.局部变量 端口组, 整数型, , "0"\n端口组 ＝ 查询并口 ()',
  ethread:'删除进入许可证 (创建进入许可证 ())', shellex:'置提示延迟 (1)',
  extmenu:'.局部变量 实例, 超级菜单\n.局部变量 子项, 整数型, , "0"\n子项 ＝ 实例.取子菜单 (0)',
  wnet:object('局域网操作','取错误信息'), krnln:'调试输出 (到大写 (“ok”))', script:object('脚本组件','清除'),
  webview2:'调试输出 (取WebView2运行时版本 ())', ycplugin:'调试输出 (插件_取参数数量 ())',
  spec:'调试输出 (77)',
  cncnv:'调试输出 (内码转换 (“汉”, #GBK简体到繁体))', xplib:'XP风格 (1)',
  iconv:`.局部变量 成功, 逻辑型
.局部变量 句柄, 整数型
.局部变量 结果, 字节集
结果 ＝ 编码转换 ({ 214, 208 }, #编码_GBK, #编码_UTF_8, 成功)
调试输出 (成功, 取字节集长度 (结果), 结果 [1], 结果 [2], 结果 [3])
句柄 ＝ 编码转换_打开 (#编码_UTF_8, #编码_GBK)
结果 ＝ 编码转换_转换 (句柄, 结果, 成功)
调试输出 (成功, 结果 [1], 结果 [2], 编码转换_关闭 (句柄))`,
}
const all = [...Object.keys(catalog),'iconv','cncnv','xplib','webview2','ycplugin','spec']
// EUI uses its own SDK integration suite. cnvpe has no static adapter.
const plugins = readdirSync('lib').filter(id => existsSync(join('lib', id, 'plugin.json')))
assert.deepEqual([...all, 'eui', 'cnvpe'].sort(), plugins.sort(), '请更新静态库验证清单')
const args=process.argv.slice(2)
const singleFile = !args.includes('--ordinary')
const isolated=args.includes('--isolated')
const ids=args.filter(a=>!a.startsWith('--'))
const archs=args.includes('--x86')?['x86']:args.includes('--x64')?['x64']:['x86','x64']
const directory = mkdtempSync(join(tmpdir(),'yc-single-test-'))
let passed=0, failed=0
function probe(compile,id,arch) {
  assert(all.includes(id),'未知库 '+id)
  const unit = probes[id] ? undefined : catalog[id]?.units.find(u=>u.className)
  assert(probes[id] || unit, '缺少测试 '+id)
  const projectDir=join(directory,arch+'-'+id)
  mkdirSync(projectDir)
  const file=(name,body)=>writeFileSync(join(projectDir,name),body)
  file('静态.epp','ProjectName=静态\nPlatform=windows\nOutputType='+(unit?'WindowsApp\nUiProvider=ycide.krnln.win32\nFile=EFW|_启动窗口.efw|1':'Console')+'\nFile=EYC|入口.eyc|0\n')
  if(unit)file('_启动窗口.efw',JSON.stringify({name:'_启动窗口',width:300,height:200,sourceFile:'入口.eyc',
    controls:[{name:'部件',libraryId:'ycide.'+id,type:unit.name,x:5,y:5,width:100,height:60}]}))
  file('入口.eyc','.版本 2\n.支持库 '+id+'\n.程序集 '+(unit?'窗口程序集_启动窗口':'主程序集')+
    '\n.子程序 '+(unit?'__启动窗口_创建完毕':'_启动子程序')+'\n'+(probes[id]||'')+
    '\n调试输出 (314159)\n'+(unit?'销毁 ()':'')+'\n')
  const messages=[]
  const result=compile({projectDir,arch,mode:'compile',target:singleFile ? {outputType:'Project',staticLink:true} : undefined},undefined,m=>messages.push(m.text))
  assert(result.success,result.error)
  if(singleFile && !['cncnv','xplib','spec'].includes(id)) assert(messages.some(m=>m.startsWith('静态链接支持库：') && m.split(/[：、]/).includes(id)),messages.join(' '))
  if(singleFile) assert.deepEqual(readdirSync(dirname(result.outputFile)),[basename(result.outputFile)])
  const pe=readFileSync(result.outputFile)
  assert.equal(pe.readUInt16LE(pe.readUInt32LE(60)+4),arch==='x86'?0x14c:0x8664)
  if(isolated){
    // Start from the project inputs again. The child only sees ycc0 and
    // this sample, without a PATH, repository access or child processes.
    const original=dirname(result.outputFile)
    assert(original.startsWith(join(projectDir,'build')+sep))
    rmSync(original,{recursive:true,force:true})
    const compiler=join(directory,'ycc0.cjs')
    const child=spawnSync(process.execPath,[
      '--permission','--allow-fs-read='+compiler,'--allow-fs-read='+projectDir,'--allow-fs-write='+projectDir,
      compiler,'build','静态.epp','--arch',arch,'--json',...(singleFile?['--static']:[]),
    ],{cwd:projectDir,env:{SystemRoot:process.env.SystemRoot,TEMP:projectDir,TMP:projectDir,PATH:''},
       encoding:'utf8',windowsHide:true,timeout:30000})
    assert.ifError(child.error)
    assert.equal(child.status,0,child.stderr+child.stdout)
    const built=JSON.parse(child.stdout)
    assert(built.success,built.error)
    assert.equal(resolve(projectDir,built.outputFile),result.outputFile)
    assert(readFileSync(result.outputFile).equals(pe),'独立编译结果与直接调用后端不一致')
    if(singleFile)assert.deepEqual(readdirSync(original),[basename(result.outputFile)])
  }
  const standalone=join(directory,'run-'+arch+'-'+id)
  mkdirSync(standalone)
  const exe=join(standalone,'test.exe')
  copyFileSync(result.outputFile,exe)
  if (!singleFile) for (const name of readdirSync(dirname(result.outputFile))) {
    if (name!==basename(result.outputFile)) copyFileSync(join(dirname(result.outputFile),name),join(standalone,name))
  }
  rmSync(projectDir,{recursive:true,force:true})
  const run=spawnSync(exe,[],{cwd:standalone,encoding:'utf8',windowsHide:true,timeout:5000})
  assert.equal(run.status,0,JSON.stringify([run.status,run.error?.message,run.stderr,run.stdout]))
  assert.match(run.stdout,/\* 314159/)
  if (id==='iconv') {
    assert.match(run.stdout,/真 +3 +228 +184 +173/)
    assert.match(run.stdout,/真 +214 +208 +真/)
  }
  if (id==='dp1') assert.match(run.stdout,/\* 3\r?\n/)
  if (id==='krnln') assert.match(run.stdout,/\* OK/)
  if (id==='spec') assert.match(run.stdout,/\* 77/)
  if (id==='cncnv') assert.match(run.stdout,/漢/)
  rmSync(standalone,{recursive:true,force:true})
}
try {
  if(isolated)copyFileSync('out/ycc0/ycc0.cjs',join(directory,'ycc0.cjs'))
  const module=join(directory,'compiler.cjs')
  await build({entryPoints:['src/main/compilers/native/build.ts'],outfile:module,bundle:true,platform:'node',
    define:{__dirname:JSON.stringify(resolve('src/main/compilers/native'))}})
  const require = createRequire(import.meta.url)
  const child = require('node:child_process')
  function compile(...args) {
    const calls = ['exec','execSync','execFile','execFileSync','spawn','spawnSync','fork']
    const saved = calls.map(name=>child[name])
    try {
      for (const name of calls) child[name] = () => { throw Error('禁止调用外部编译工具') }
      return require(module).buildNativeProject(...args)
    } finally { calls.forEach((name,i)=>child[name]=saved[i]) }
  }
  for (const arch of archs) for (const id of ids.length?ids:all) {
    try {probe(compile,id,arch);passed++;console.log('PASS',arch,id)}
    catch(e){failed++;console.error('FAIL',arch,id,JSON.stringify(e.message));process.exitCode=1}
  }
  console.log({passed,failed})
} finally {rmSync(directory,{recursive:true,force:true,maxRetries:5})}
