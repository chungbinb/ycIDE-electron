import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { demoMailbox } from '../../examples/pop3/本机邮箱.mjs'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { makeProbe, checkProbeOutput, probeIds } from '../native/library-probes.mjs'
import { root } from './build.mjs'
import { save } from './archive.mjs'
import { compile } from './desktop.mjs'
import { inspectPE } from './pe.mjs'
import { architectures } from './matrix.mjs'

const builtins = new Set(['cncnv','xplib','spec'])
const modes = ['ordinary','static']

export async function runLibraries(page, env, contract, work, metadata) {
  const results=[]
  const ids=probeIds(contract.catalog)
  // EUI 有单独的 SDK，cnvpe 未提供自研适配器。不允许新库悄悄落在清单外。
  if ([...ids,'eui','cnvpe'].sort().join(',')!==metadata.libraries.map(l=>l.id).sort().join(',')) {
    throw Error('支持库列表有变化，请补充验证样例')
  }
  for (const id of ids) {
    const loaded=await page.evaluate(name=>window.api.library.load(name),id)
    for (const arch of architectures) for (const mode of modes) {
      const row={id,arch,mode,status:'编译失败'}
      const project=join(env.TEMP,[id,arch,mode].join('-'))
      const single=mode==='static'
      try {
        if (!loaded.success) throw Error(loaded.error || '支持库未加载 '+id)
        makeProbe(project,contract.catalog,id)
        const target=single ? {outputType:'Project',staticLink:true} : undefined
        const result=await compile(page,project,arch,target,'入口.eyc')
        if (!result.success) throw Error(result.error || '未生成程序')
        const out=dirname(result.outputFile)
        if (single && !builtins.has(id) && !result.linked.includes(id)) throw Error('未实际静态链接 '+id)
        const files=readdirSync(out)
        if (single && files.length!==1) throw Error('静态编译多出依赖 '+files.join(', '))
        const dir=join(project,'deploy')
        mkdirSync(dir)
        for (const file of files) {
          const src=join(out,file)
          if (/\.(exe|dll)$/i.test(file)) {
            const pe=inspectPE(readFileSync(src))
            const expected=file==='yc-core-host.exe' ? 'x86' : arch
            if (pe.arch!==expected || pe.dll!==/\.dll$/i.test(file)) throw Error('架构或类型错误 '+file)
          }
          copyFileSync(src,join(dir,file))
        }
        row.status='运行失败'
        const exe=join(dir,basename(result.outputFile))
        const run=spawnSync(exe,[],{cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:15000})
        if (run.error || run.status!==0) throw run.error || Error('退出码 '+run.status+' '+run.stderr)
        checkProbeOutput(id,run.stdout)
        row.status='通过'
        row.exitCode=run.status
        row.dependencies=files.filter(f=>f!==basename(exe))
        row.linked=result.linked
      } catch(e) {
        row.error=e.message
        console.log('支持库',id,arch,mode,row.status,row.error.slice(0,280))
      }
      results.push(row)
    }
    save(join(work,'libraries.json'),results)
    if (results.length%40===0 || results.length===ids.length*4) console.log('支持库验证',results.filter(r=>r.status==='通过').length+'/'+results.length)
  }
  return results
}

// cnvpe 沿用示例的八个测试字节。额外验证值传递、数组写回和模板重载，邮件仅使用本机模拟服务器。
export const examples = [
  ['cnvpe','数据转换',['0  8']],
  ['eoalib','办公文档',['“表格1”  “中文”','“中文”']],
  ['exmlparser','图书数据',['“书名”  “数据与算法”  “42”']],
  ['ogrelib','向量变换',['5  13  24  30','0  3']],
  ['pop3','本机收信',['“demo-1”  “demo-2”  “demo-2”']]
]

export async function runZigExamples(page, env, report, issue) {
  const mailbox=demoMailbox()
  mailbox.listen(0,'127.0.0.1')
  await once(mailbox,'listening')
  try {
    for (const [id,name,expected] of examples) {
      const loaded=await page.evaluate(name=>window.api.library.load(name),id)
      if (!loaded.success) throw Error(loaded.error || '无法加载 '+id)
      for (const arch of architectures) {
        try {
          const project=join(env.TEMP,id+'-'+arch)
          mkdirSync(project)
          const input=join(root,'examples',id,name)
          copyFileSync(input+'.epp',join(project,name+'.epp'))
          let code=readFileSync(input+'.eyc','utf8')
          if (id==='ogrelib') code+='\n测试写入 ()\n.子程序 测试写入\n.局部变量 缓冲, 索引缓冲\n.局部变量 数据, 字节集\n数据 ＝ {1,2,3}\n调试输出 (缓冲.写入数据 (0, 3, 数据), 取字节集长度 (数据))\n'
          if (id==='pop3') code=[
            '.版本 2','.支持库 pop3','.程序集 验收','.子程序 _启动子程序',
            '.局部变量 序号, 文本型, , "0"','.局部变量 编号, 文本型',
            '连接收信服务器 (“127.0.0.1”, '+mailbox.address().port+', “demo”, “demo”, 3000, 0)',
            '接收邮件序号 (, 序号)','接收邮件序号 (2, 编号)','调试输出 (序号 [1], 序号 [2], 编号)'
          ].join('\n')
          writeFileSync(join(project,name+'.eyc'),code)
          const result=await compile(page,project,arch,undefined,name+'.eyc')
          if (!result.success) throw Error(result.error || '未生成程序 '+id)
          const run=join(project,'deploy')
          mkdirSync(run)
          const exe=join(run,'example.exe')
          copyFileSync(result.outputFile,exe)
          const pe=inspectPE(readFileSync(exe))
          if (pe.arch!==arch || pe.dll) throw Error('程序架构有误 '+id)
          const {stdout}=await promisify(execFile)(exe,[],{cwd:run,env,encoding:'utf8',timeout:15000,windowsHide:true})
          const actual=stdout.split(/\r?\n/).filter(line=>line.startsWith('* ')).map(line=>line.slice(2).trimEnd())
          if (JSON.stringify(actual)!==JSON.stringify(expected)) throw Error(id+' '+arch+' 输出不符 '+JSON.stringify(actual))
          report.push({id,arch,backend:'zig',exitCode:0,actual,expected})
          console.log('Zig 支持库',arch,id,'通过')
        } catch(e) { issue('execution','lib/'+id+'/'+arch,e.message) }
      }
    }
  } finally { mailbox.close() }
}

// 只在各个执行阶段都完整时生成正向报告和 A2 证据。缺一项、重复记录或退出异常都算失败。
export function verifyLibraries({ metadata, libraries, zigLibrary, eui }) {
  const ids = metadata.libraries.map(l=>l.id).filter(id=>id!=='cnvpe' && id!=='eui')
  function one(rows, key) {
    const matches = rows.filter(r=>Object.keys(key).every(k=>r[k]===key[k]))
    if (matches.length!==1 || matches[0].exitCode!==0) throw Error('支持库结果缺失、重复或退出异常 '+JSON.stringify(key))
    return matches[0]
  }
  for (const arch of architectures) {
    for (const id of ids) for (const mode of modes) {
      const result = one(libraries,{id,arch,mode})
      if (result.status!=='通过' || !Array.isArray(result.dependencies) ||
          (mode==='static' && (result.dependencies.length || (!builtins.has(id) && !result.linked?.includes(id))))) {
        throw Error('未完成运行或静态链接 '+id+' '+arch+' '+mode)
      }
    }
    const win = one(eui,{arch})
    if (!win.standalone || !win.embedded) throw Error('EUI 缺少独立部署或资源证据 '+arch)
    for (const [id,,expected] of examples) {
      const sample = one(zigLibrary,{id,arch,backend:'zig'})
      if (JSON.stringify(sample.actual)!==JSON.stringify(expected) || JSON.stringify(sample.expected)!==JSON.stringify(expected)) {
        throw Error('Zig 支持库结果不符 '+id+' '+arch)
      }
    }
  }
  if (libraries.length!==ids.length*architectures.length*modes.length || eui.length!==architectures.length ||
      zigLibrary.length!==examples.length*architectures.length) throw Error('支持库测试组合总数不符')
}
