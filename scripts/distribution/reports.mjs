import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { suite } from '../compiler-fixtures.mjs'
import { metrics } from './metadata.mjs'
import { architectures, backends } from './matrix.mjs'

const titles = { core:'基础运算、字节集与文本', flow:'流程、浮点与数组', canvas:'画板像素', dll:'系统 DLL',
  variant:'变体型', object:'对象状态', sdk:'SDK 命令与写回', window:'窗口事件', 'sdk-object':'SDK 对象' }
const ratio = ({covered,total}) => !total ? '—' : covered+'/'+total+'（'+(100*covered/total).toFixed(1)+'%）'
function table(lines,headers,rows) {
  const format = row=>'| '+row.map(v=>String(v).replaceAll('|','\\|').replace(/\r?\n/g,' ')).join(' | ')+' |'
  lines.push(format(headers),format(headers.map(()=>'---')),...rows.map(format),'')
}
const sum = (libs,key) => libs.reduce((n,l)=>n+l[key],0)
const asJson = rows => '[\n'+rows.map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n]\n'

export function writeReports(work, report, archives=[report.archive]) {
  const {archive,runtime,metadata,loaded,viewer,matrix,libraries,tools,eui,zigLibrary,faults}=report
  const stats = metadata.libraries
  const cases = [...libraries,...eui.map(e=>({id:'eui',...e,mode:'static',backend:'EUI',status:'通过'})),
    ...zigLibrary.map(e=>({...e,mode:'ordinary',status:'通过'}))]
  const keys = Object.keys(metrics)
  const rows = stats.map(({id,name,version})=>{
    const states = architectures.flatMap(arch=>['ordinary','static','zig'].map(mode=>{
      const r=cases.find(c=>c.id===id && c.arch===arch && (mode==='zig' ? c.backend==='zig' : c.backend!=='zig' && c.mode===mode))
      return !r ? '—' : (r.backend==='EUI' ? 'EUI ' : '')+r.status
    }))
    return [id+' · '+name,version,...states]
  })
  const lines=[
    '# Windows 发行包验证 · ycIDE '+archive.version,'',
    '本地候选包 '+archive.file+'，验证日期 '+report.started.slice(0,10)+'（UTC）。',
    'Windows '+report.system+' x64 桌面宿主。x86 程序在 WOW64 下实际运行，x64 程序在同一台机器原生运行。未测试 32 位 Windows 桌面系统。','',
    '归档 SHA-256 为 '+archive.sha256+'。对照压缩前的构建目录，'+archive.files.toLocaleString('en-US')+' 个文件共 '+archive.bytes.toLocaleString('en-US')+' 字节。运行后重新清点，内容一致。本次仅验证本地内容一致性，不包含签名、上传或发布。','',
    '## 运行结果','',
    '- 自研、Zig 和 LLVM 的 '+matrix.length+' 组语义测试通过，均检查机器类型、退出码和逐项结果。[逐组输出](matrix.json)。',
    '- 自研普通与单文件静态编译各 '+libraries.length/4+' 库 × 2 个架构。另测 EUI 静态窗口与 '+zigLibrary.length/2+' 库的 Zig 示例，合计 '+cases.length+' 组。[逐库结果](libraries.json)。',
    '- 支持库注册表和管理器均识别 '+report.registered+' 个内置库。查看器逐库核对样例结果，另核对了 '+viewer+' 个有直接调用证据的核心命令，并验证同名命令、其他对象和非 Windows 平台不会误标。',
    '- '+faults.length+' 个故障用例均定位到具体文件。校验了 '+metadata.coreFiles+' 份固定摘要的核心库源码及清单文件。','',
    '## 语义对比','',
    '从解压包启动 ycIDE，经正常项目编译入口运行自研和 Zig。独立用户目录和临时目录中不继承开发工具 PATH。普通自研编译无需外置工具链，预编译 SDK 示例先在测试端构建并通过本地安装入口载入。Zig 使用外置 '+tools.zig+'，LLVM 使用 '+tools.llvm.split(' (')[0]+' 和配套 MSVCSDK，编译同一份 IDE 生成的 C++。所有输出复制到独立目录后启动。',''
  ]
  if (archives.length>1) {
    const at=lines.indexOf('## 运行结果')
    const comparison=[
      '## 归档复验','',
      '以下各包均从独立解压目录启动。文件路径、大小和 SHA-256 清单一致，逐组输出、退出码、部署依赖和故障诊断一致。下文按单个归档统计，运行用时见首个归档的明细。[所有归档完整摘要](checks.json)。',''
    ]
    table(comparison,['归档文件','SHA-256 前 16 位','语义测试','库样例','故障定位'],
      archives.map(a=>[a.file,a.sha256.slice(0,16),matrix.length,cases.length,faults.length]))
    lines.splice(at,0,...comparison)
  }
  table(lines,['样例','自研 x86','Zig x86','LLVM x86','自研 x64','Zig x64','LLVM x64'],suite.map(id=>[
    titles[id],...architectures.flatMap(arch=>backends.map(backend=>matrix.find(r=>r.id===id && r.arch===arch && r.backend===backend).status))
  ]))
  lines.push('## 运行库、导出和依赖','')
  table(lines,['目标','DLL 实际加载','必需导出','直接依赖名称','静态库','COFF 对象','静态入口','EUI 静态库','EUI 对象'],
    architectures.map(arch=>{const r=runtime[arch];return [arch,loaded[arch]+'/'+r.dlls,r.symbols,r.dependencies.length,r.static,r.objects,r.staticSymbols,r.eui,r.euiObjects]}))
  lines.push('按正式 ABI 表与各自的架构摘要逐文件检查，解压静态库后读取对象和符号索引。DLL 在同位数、使用公共控件第 6 版的独立进程中加载并解析必需导出。共享的 yc-core-host.exe 是 x86 独立进程。另核对 IDE、更新器、EUI 工具和扩展预构建件。node-pty 附带的 ARM64 文件只检查存放路径与 PE 架构。','',
    'ogrelib 依赖同位数的 d3dx9_43.dll，本机两套均存在。API Set 与并行程序集由 Windows 加载器解析。没有穷举通过运行时路径动态加载的第三方组件。[依赖及故障明细](checks.json)。','',
    '## 文档覆盖率','',
    '共 '+(metadata.coverage.commands.total+sum(stats,'hidden'))+' 条命令，排除 '+sum(stats,'hidden')+' 条隐藏项。可见命令含 '+sum(stats,'interfaces')+' 条仅接口声明。分母是对应的可见条目数，分子排除空白、纯标点、复述名称、仅命令等级和常见占位说明。此项衡量说明是否存在，不评价内容质量。[逐库覆盖率](coverage.md)与[缺少说明的条目](coverage.json)。','')
  table(lines,['说明项','有效说明 / 可见总数','缺少说明'],keys.map(k=>{
    const c=metadata.coverage[k]
    return [metrics[k],ratio(c),c.total-c.covered]
  }))
  lines.push('## 逐库兼容性','',
    '普通与静态列默认为自研后端。cncnv、xplib、spec 使用内建实现，其他静态样例核对实际链接的库名。通过表示样例构建、独立部署和运行检查成功，不能外推到该库所有命令或硬件功能。EUI 使用包内便携工具验证嵌入图片的单文件窗口，cnvpe 使用仓库提供的 8 字节示例。Zig 额外验证了办公文档快照、XML 字节集导入、未初始化三维缓冲的输入和邮件序号的标量与数组写回。邮件交互仅使用本机模拟数据。横线表示没有该项样例或分母为零。','')
  table(lines,['支持库','版本','普通 x86','静态 x86','Zig x86','普通 x64','静态 x64','Zig x64'],rows)
  const breakdown=['# 逐库文档覆盖率','',
    '按有效说明数 / 可见条目数统计。横线表示该库没有这类条目。隐藏命令不计入覆盖率，可见的仅接口命令仍需要文档。详见[统计口径与总体结果](report.md)和[具体说明缺口](coverage.json)。','']
  table(breakdown,['库名','隐藏命令','可见仅接口',...Object.values(metrics)],
    stats.map(({id,coverage,hidden,interfaces})=>[id,hidden,interfaces,...keys.map(k=>{
      const c=coverage[k]
      return c.total ? c.covered+'/'+c.total : '—'
    })]))
  writeFileSync(join(work,'coverage.md'),breakdown.join('\n').trimEnd()+'\n')
  lines.push('## 故障定位','')
  table(lines,['用例','诊断','包内路径','原因'],faults.map(f=>[f.name,f.code,f.path,f.detail]))
  writeFileSync(join(work,'report.md'),lines.join('\n').trimEnd()+'\n')
  for (const [name,values] of Object.entries({matrix,libraries:cases,coverage:stats})) writeFileSync(join(work,name+'.json'),asJson(values))
  writeFileSync(join(work,'checks.json'),JSON.stringify({
    archive,archives,system:report.system,started:report.started,tools,runtime,loaded,viewer,registered:report.registered,faults
  },null,2)+'\n')
}
