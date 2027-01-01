import { useEffect, useMemo, useState } from 'react'
import type { LibraryInfo } from '../../../../main/libraryManager'
import type { ModuleSymbol } from '../../../../shared/modules'
import { documented } from '../../../../shared/libraryDocumentation.mjs'
import evidence from '../../../../shared/libraryEvidence.json'

const modeLabels:Record<string,string>={ordinary:'自研普通',static:'自研静态',eui:'EUI 静态',zig:'Zig'}
function sampleSummary(modes:NonNullable<LibraryInfo['verifiedSamples']>) {
  const title=(list:string[])=>list.map(m=>modeLabels[m] || m).join('、')
  const x86=title(modes.x86), x64=title(modes.x64)
  return x86===x64 ? 'x86 / x64 · '+x86 : 'x86 · '+x86+'　x64 · '+x64
}

type Target={library:string;name:string;kind:string}
export interface ViewerActions {
  platform:string
  manage:(id:string)=>void
  locate:(target:Target)=>void
  explain:(text:string)=>void
  insert:(text:string)=>boolean
}
type Props=ViewerActions & {info:LibraryInfo;id:string;symbol:ModuleSymbol;loaded:boolean;close:()=>void;loadedNow:()=>void}
type Definition=Awaited<ReturnType<typeof window.api.library.definition>>
export function DefinitionDetails({info,id,symbol:s,platform,loaded,close,manage,locate,insert,explain,loadedNow}:Props) {
  const command = info.commands.find(c=>c.name===s.name && (c.ownerTypeName||'')===s.ownerTypeName && ['命令','类方法'].includes(s.category))
  const [detail,setDetail]=useState<Definition>()
  const [message,setMessage]=useState('')
  const [confirm,ask]=useState(false)
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    let alive=true
    if(command) void window.api.library.definition(id,command.englishName,platform).then(v=>{if(alive)setDetail(v)}).catch(()=>{if(alive)setDetail(null)})
    return ()=>{alive=false}
  },[command,id,platform])
  const group=detail?.verified && command && platform===evidence.platform && id==='krnln' && info.version===evidence.library
    ? evidence.groups.find(g=>g.id===detail.fixture && g.commands.some(c=>c.commandId===command.englishName)) : undefined
  const coverage=useMemo(()=>{
    const visible=info.commands.filter(c=>!c.isHidden)
    const params=visible.flatMap(c=>c.params)
    const ratio=(items:{name:string;description?:string}[])=>items.length
      ? items.filter(item=>documented(item.description,item.name)).length+'/'+items.length : '无'
    return '命令摘要 '+ratio(visible)+' · 参数说明 '+ratio(params)
  },[info])
  const name=s.ownerTypeName ? s.ownerTypeName+'.'+s.name : s.name
  const signature=name+(command?' ('+s.params.map(p=>p.name).join('，')+')':'')
  const sample=id==='krnln' && command?.name==='取文本中间' ? '取文本中间 (“abcdefghijklmnop”, 3, 5)  →  “cdefg”' : signature
  const incompatible=!!command?.interfaceOnly || !!(command?.supportedPlatforms?.length && !command.supportedPlatforms.includes(platform))
  const canInsert=!!command || s.category==='常量'
  const hint=[info.name+' '+info.version+' · '+signature,s.description,'返回类型：'+(s.returnType||'无'),
    ...s.params.map(p=>p.name+'（'+p.type+'）'+p.description),
    ...(s.members||[]).map(m=>m.name+'（'+m.type+'）'+m.description)].join('\n')
  async function add() {
    if(busy) return
    setBusy(true)
    try {
      const list=await window.api.library.getList()
      const lib=list.find((l:{name:string})=>l.name===id)
      if (!lib) throw Error('该支持库已移除')
      if (!lib.loaded) {
        if (!confirm) {ask(true);return}
        const result=await window.api.library.load(id)
        if (!result.success) throw Error(result.error||'加载失败')
        loadedNow()
      }
      const code=command ? s.name+' ('+s.params.map(()=> '').join(', ')+')' : '#'+s.name.replace(/^#/,'')
      if(!insert(code)) throw Error('请先在源码的代码行中定位插入点，再打开查看器。')
      close()
    } catch(e) {setMessage((e as Error).message)}
    finally {setBusy(false)}
  }
  return <section className="definition-details" aria-label="接口使用说明">
    <div>来源　{info.name} · {id} · {info.version} · {loaded?'已加载':'未加载'}</div>
    {command && <pre>调用示例　{sample}</pre>}
    <div className="definition-actions">
      {canInsert && <button disabled={busy||incompatible||(confirm&&!loaded)} onClick={add}>插入源码</button>}
      {loaded && s.category!=='常量' && <button onClick={()=>{close();locate({library:id,name:s.name,kind:s.category})}}>定位支持库树</button>}
      <button onClick={()=>{close();manage(id)}}>管理此库</button>
      <button title="写入聊天草稿，不自动发送" onClick={()=>{close();explain('请解释以下支持库接口的用法和注意事项。\n'+hint)}}>请 AI 解释</button>
    </div>
    {confirm && !loaded && <p role="alert">支持库尚未加载，是否加载后插入？
      <button disabled={busy} onClick={add}>加载并插入</button><button onClick={()=>ask(false)}>取消</button></p>}
    {message && <p role="alert">{message}</p>}
    {detail?.source ? <details><summary>查看源码 · {detail.source.file} 第 {detail.source.line} 行</summary>
      <pre tabIndex={0} aria-label="只读实现源码">{detail.source.text}</pre></details>
      : <small>{command && detail===undefined?'正在查找源码…':'仅展示公开接口'}</small>}
    <details open><summary>编译器兼容性 · {platform}</summary>
      <div className="library-matrix" role="group" aria-label="架构与编译器">
        {['架构','自研','Zig','LLVM'].map(n=><b key={n}>{n}</b>)}
        {['x86','x64'].flatMap(arch=>[<b key={arch}>{arch}</b>,...['native','zig','llvm'].map(backend=>{
          const row=group?.report.find(r=>r.arch===arch && r.backend===backend)
          return <span key={arch+backend}>{incompatible?'不支持':row?.status==='通过' && !row.diff.length?'实测通过':'未验证'}</span>
        })])}
      </div>
      <small>声明支持的平台　{command?.interfaceOnly?'仅接口':command?.supportedPlatforms?.join('、') || '未声明'}</small>
      {platform===evidence.platform && info.verifiedSamples && <div>
        <small aria-label="本库样例验证" title={'ycIDE '+evidence.ide+' · 仅代表库样例通过，所选命令的结果见上表'}>
          本库样例通过　{sampleSummary(info.verifiedSamples)}
        </small>
      </div>}
      <div><small aria-label="本库文档覆盖率" title="只统计可见命令，排除空白、纯标点和占位说明">本库文档覆盖率　{coverage}</small></div>
      {group && <p>测试版本　ycIDE {evidence.ide} · krnln {evidence.library}<br/>
        发布验证　{group.sources.find(s=>s.path.endsWith('测试.eyc'))?.path}<br/>{group.expected.join(' | ')}</p>}
    </details>
  </section>
}
