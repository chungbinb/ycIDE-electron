import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
const declarations=`.版本 2
.DLL命令 创建测试窗口, 整数型, user32.dll, CreateWindowExA
.参数 扩展, 整数型
.参数 类名, 文本型
.参数 标题, 文本型
.参数 样式, 整数型
.参数 左, 整数型
.参数 顶, 整数型
.参数 宽, 整数型
.参数 高, 整数型
.参数 父, 整数型
.参数 菜单, 整数型
.参数 实例, 整数型
.参数 参数, 整数型
.DLL命令 关闭测试窗口, 逻辑型, user32.dll, DestroyWindow
.参数 目标, 整数型
.DLL命令 初始控件, 逻辑型, atl.dll, AtlAxWinInit
.DLL命令 初始OLE, 整数型, ole32.dll, OleInitialize
.参数 预留, 整数型
.DLL命令 释放OLE, , ole32.dll, OleUninitialize
.DLL命令 查询会话, 逻辑型, wininet.dll, InternetQueryOptionA
.参数 句柄, 整数型
.参数 选项, 整数型
.参数 数据, 字节集
.参数 大小, 整数型, 传址
`

// A hidden ActiveX host on this thread. The link is a fragment of this blank
// document. No navigation, external resources or input fields are involved.
const program=`.局部变量 浏览, 整数型
.局部变量 甲, 普通填表
.局部变量 文档, 对象
.局部变量 主体, 对象
.局部变量 元素, 对象
.局部变量 地址, 文本型
.局部变量 标签, 文本型
.局部变量 标题, 文本型
.局部变量 编号, 文本型
.局部变量 源码, 文本型
.局部变量 名称, 文本型
.局部变量 链接, 文本型
初始OLE (0)
初始控件 ()
浏览 = 创建测试窗口 (0, “AtlAxWin”, “about:blank”, -2147483648, 15, 16, 340, 180, 0, 0, 0, 0)

.计次循环首 (15, )
处理事件 ()
延时 (10)
.计次循环尾 ()
标准输出 (, 甲.初始化 (浏览), “/”, 甲.网页_取网页文档对象 (浏览, 文档), “/”, 文档.读文本属性 (“URL”, ), “|”)
主体 = 文档.读对象型属性 (“body”, )
主体.写属性 (“innerHTML”, “<a name='sample' href='#local' id='local' style='position:absolute;left:0;top:0;width:200px;height:100px'>LocalOnly</a>”)
处理事件 ()
标准输出 (, 甲.网页_取文本 (), “|”)
标准输出 (, 甲.就绪判断_文本关键字 (浏览, “LocalOnly”, 80, ), “/”, 甲.就绪判断_源码关键字 (0, “sample”, , 80, 文档), “/”, 甲.就绪判断_文本关键字 (0, “missing”, 0, 文档), “|”)
元素 = 甲.网页_取坐标元素 (50, 50, 地址, 标签, 标题, 名称, 编号, 链接, 源码)
标准输出 (, 元素.读文本属性 (“tagName”, ), “/”, 地址, “/”, 标签, “/”, 标题, “/”, 编号, “/”, 名称, “/”, 链接, “/”, 寻找文本 (源码, “sample”, , 假) > 0, “|”)
元素 = 甲.网页_取坐标元素 (60, 60, , , , , , , )
标准输出 (, 元素.读文本属性 (“id”, ), “/”)
元素 = 甲.网页_取坐标元素 (800, 800, , , , , , , )
标准输出 (, 元素.是否为空 (), “/”, 甲.网页_取网页文档对象 (0, 文档), “/”, 文档.是否为空 ())
关闭测试窗口 (浏览)
释放OLE ()`
const standalone=`.局部变量 甲, 普通填表
.局部变量 文档, 对象
.局部变量 主体, 对象
标准输出 (, 文档.创建 (“htmlfile”, ), “/”, 文档.读文本属性 (“URL”, ), “/”)
文档.方法 (“open”, )
文档.方法 (“write”, “<html><body>Example</body></html>”)
文档.方法 (“close”, )
主体 = 文档.读对象型属性 (“body”, )
标准输出 (, 主体.是否为空 (), “/”)
主体.写属性 (“innerHTML”, “<div id='self'>OnlyHere</div>”)
标准输出 (, 主体.读文本属性 (“innerText”, ), “/”)
标准输出 (, 甲.就绪判断_文本关键字 (0, “OnlyHere”, 80, 文档), “/”, 甲.就绪判断_源码关键字 (0, “self”, , 80, 文档), “/”)
标准输出 (, 甲.就绪判断_文本关键字 (0, “Missing”, 0, 文档), “/”, 甲.就绪判断_源码关键字 (0, “Missing”, , 0, 文档))`
function run(arch:'x86'|'x64',body:string){
  const projectDir=mkdtempSync(join(tmpdir(),'ec-local-html-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(original,join(projectDir,'modules',file))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|接口.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
    writeFileSync(join(projectDir,'接口.ell'),declarations)
    writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n'+body+'\n')
    const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
    expect(result.error).toBeUndefined()
    const pe=readFileSync(result.outputFile!)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    const child=spawnSync(result.outputFile!,[],{cwd:projectDir,timeout:12000,windowsHide:true,encoding:'utf8'})
    expect(child.status,child.stderr).toBe(0)
    return child.stdout
  }finally{
    rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
  }
}

for(const arch of ['x86','x64'] as const){
  test(arch+' .ec URLMON 会话代理仅在进程内查询、替换和恢复，不发送请求',()=>{
    // The wrapper checks __ycSessionProxyInfo on every change. Independently
    // verify the effective WinINet view without returning settings or pointer
    // fields to the test runner. The only output is six booleans.
    const body=`.局部变量 先前, 字节集
先前 = 进程会话 ()
标准输出 (, 取字节集长度 (先前) > 0, “|”)
网页_置浏览器代理 (“127.0.0.1:28465”)
网页_置浏览器代理 (“127.0.0.1:28465”)
标准输出 (, 寻找字节集 (进程会话 (), 到字节集 (“http=127.0.0.1:28465”), ) > 0, “|”)
网页_置浏览器代理 (“127.0.0.1:65536”)
标准输出 (, 寻找字节集 (进程会话 (), 到字节集 (“http=127.0.0.1:28465”), ) > 0, “|”)
网页_置浏览器代理 (“127.0.0.1:28466”)
标准输出 (, 寻找字节集 (进程会话 (), 到字节集 (“ftp=127.0.0.1:28466”), ) > 0, “|”)
网页_置浏览器代理 ()
标准输出 (, 进程会话 () = 先前, “|”)
网页_置浏览器代理 (“127.0.0.1:28465”)
网页_置浏览器代理 (“”)
标准输出 (, 进程会话 () = 先前)
.子程序 进程会话, 字节集
.局部变量 数据, 字节集
.局部变量 大小, 整数型
大小 = 65536
数据 = 取空白字节集 (大小)
.如果真 (查询会话 (0, 38, 数据, 大小) = 假)
    返回 ({})
.如果真结束
返回 (取字节集左边 (数据, 4) + 取字节集中间 (数据, 结构长度 + 1, 大小 - 结构长度))`
    expect(run(arch,body.replaceAll('结构长度',arch==='x86'?'12':'24'))).toBe('真|真|真|真|真|真')
  },30000)
  test(arch+' .ec 普通填表仅通过自有 MSHTML 控件读文档、查坐标、写回元素信息并拒绝越界和空句柄',()=>{
    expect(run(arch,program)).toBe('真/真/about:blank|LocalOnly|真/真/假|A/about:blank/A/LocalOnly/local/sample/about:blank#local/真|local/真/假/真')
  },30000)
  test(arch+' .ec 直接传入本地 HTMLFile 对象时不需要窗口句柄',()=>{
    expect(run(arch,standalone)).toBe('真/about:blank/假/OnlyHere/真/真/假/假')
  },30000)
}
