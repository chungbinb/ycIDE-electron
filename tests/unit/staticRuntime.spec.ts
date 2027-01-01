import { expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import catalog from '../../resources/native/catalog.json'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const root = join(__dirname, '../../resources/native')
const nativeDlls = Object.values(catalog).map(item => item.dll)
const expected = [...nativeDlls,'yc-iconv-v1.dll','yc-webview2-v1.dll','yc-ycplugin-v1.dll'].sort()
const manifest = (path:string) => JSON.parse(readFileSync(join(path,'static.json'),'utf8'))

for (const arch of ['x86','x64']) {
  it(arch + ' 静态库清单覆盖全部适配库，压缩包校验和入口名称正确', () => {
    const dir = arch === 'x86' ? join(root,'x86') : root
    const entries = manifest(dir)
    const common = manifest(root)
    expect(Object.keys(entries).sort()).toEqual(expected)
    for (const name of expected) {
      const item = entries[name]
      const id = name.slice(3,-7)
      expect(item.file).toBe('yc-'+id+'.lib.gz')
      expect(item.symbol).toBe('yc_static_'+id)
      expect(item.definition).toEqual(common[name].definition)
      expect(item.register).toBe(common[name].register)
      const bytes=readFileSync(join(dir,item.file))
      expect(createHash('sha256').update(bytes).digest('hex'),name).toBe(item.sha256)
      const archive=gunzipSync(bytes)
      expect(archive.subarray(0,8).toString()).toBe('!<arch>\n')
      expect(archive.includes(item.symbol),name).toBe(true)
      if(item.register) expect(archive.includes(item.register),name).toBe(true)
    }
  })

  it.skipIf(process.platform !== 'win32')(
    arch + ' 多个窗口库及命令库静态链接在同一 EXE，注册入口互不覆盖', () => {
      const dir=mkdtempSync(join(tmpdir(),'yc-mixed-static-'))
      try {
        const widgets = [['iext3','卷帘式菜单'],['iext6','多功能条'],['egrid','高级表格'],['ycui','ycUI按钮']]
        const ids = [...widgets.map(([id])=>id),'iconv','regex','commobj','krnln','ycplugin']
        writeFileSync(join(dir,'mixed.epp'),'OutputType=WindowsApp\nPlatform=windows\nUiProvider=ycide.krnln.win32\nFile=EFW|_启动窗口.efw|1\nFile=EYC|main.eyc|0')
        writeFileSync(join(dir,'_启动窗口.efw'), JSON.stringify({
          name:'_启动窗口',sourceFile:'main.eyc',width:300,height:200,
          controls:widgets.map(([libraryId,type],i)=>({libraryId,type,name:'控件'+i,x:5,y:i*42,width:150,height:40})),
        }))
        writeFileSync(join(dir,'main.eyc'),[
          '.版本 2', ...ids.map(id=>'.支持库 '+id), '.程序集 窗口程序集_启动窗口',
          '.子程序 __启动窗口_创建完毕','.局部变量 规则, 正则表达式','.局部变量 容器, 快速文本对象',
          '.局部变量 结果, 字节集', '结果 = 编码转换 ({ 214, 208 }, #编码_GBK, #编码_UTF_8)',
          '调试输出 (规则.是否为空 (), 容器.取长度 (), 取字节集长度 (结果), 到大写 (“ok”), 插件_取参数数量 ())',
          '销毁 ()',
        ].join('\n'))
        const messages:string[]=[]
        const result=buildNativeProject({projectDir:dir,mode:'compile',arch,target:{outputType:'Project',staticLink:true}},
          undefined, m=>messages.push(m.text))
        expect(result.error).toBeUndefined()
        const output = join(dir,'build','native','windows-'+arch,'static-window')
        expect(readdirSync(output)).toEqual(['mixed.exe'])
        const linked = messages.find(m=>m.startsWith('静态链接支持库：'))
        expect(result.staticLibraries?.slice().sort()).toEqual(ids.slice().sort())
        expect(linked?.split(/[：、]/).slice(1).sort()).toEqual(ids.sort())
        const run=spawnSync(result.outputFile,[],{cwd:output,windowsHide:true,encoding:'utf8',timeout:10000})
        expect(run.status,run.stderr).toBe(0)
        expect(run.stdout.trim().replace(/ +/g,' ')).toBe('* 真 0 3 OK 0')
      } finally { rmSync(dir,{recursive:true,force:true,maxRetries:5}) }
    }, 90000)
}
