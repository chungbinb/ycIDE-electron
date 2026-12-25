import { createHash } from 'node:crypto'
import { adaptListView } from '../../ecListView'
import { adaptTree } from '../../ecTree'

// Only replace the unmodified legacy class implementations. User forms,
// event handlers and data declarations are still compiled from their sources.
// Never pass a pointer or a foreign HWND to the control adapters.
const legacy = {
  list:'f141817769d47e096734ad82d6c798d9996973269a49bf7270cb7efe14db1a2b',
  tree:'416ada00b2c5ce3c94f15e8f53ea8fa12fed82830a5c271f48109d15e376a237',
  handles:'3f27d213197a43b4acdac7b60c6bb6358ef5cf93bbcda7568538fabf456f2503',
  component:'226788eb495161813f6bb6bc0454556bec6ad3715fa564bd12900fcc36f70f53',
  external:'c3b8123f6fa9e35f54254bf7e768af7b96d6b414d2e5dea0c5dc425235cb4855',
}

function canonical(name:string){
  return name.replace(/^(数据|动作|状态|样式)_/,'').replace(/^(.+)_([取置])$/,'$2$1')
}

function localClass(source:string,tree:boolean){
  const [header,...parts]=source.replace(/\r/g,'').split(/^(?=\.子程序 )/m)
  const fields=tree?'.程序集变量 m_hWnd, 整数型':'.程序集变量 集_目标句柄, 整数型\n.程序集变量 集_外部控件, 逻辑型'
  const out=[header.split('.程序集变量')[0]+fields]
  const aliases=new Map<string,string>()
  for(const part of parts){
    const name=part.slice(5).split(/[,\n]/)[0].trim()
    aliases.set(canonical(name),name)
  }
  for(const part of parts){
    const declaration=part.match(/^\.子程序 [^\n]+(?:\n\.参数 [^\n]+)*/)?.[0]
    if(!declaration)continue
    const name=part.slice(5).split(/[,\n]/)[0].trim()
    const method=canonical(name)
    if(name==='快速排序'||name==='动作_列排序'){
      out.push(part)
      continue
    }
    let code:string
    if(name==='_初始化类'){
      const param=tree?'树型框句柄':'参数_超级列表框句柄'
      const external=tree?'是否为外部进程的树形框':'参数_是否为外部进程的超级列表框'
      const handle=tree?'m_hWnd':'集_目标句柄'
      const check=tree?'__ycTree (树型框句柄, 0, 0, 0, “”)':'__ycLvOp (参数_超级列表框句柄, 0, 0, 0, 0)'
      code=`${handle} = 0
.如果真 (${external} 或 ${check} != 1)
    返回 (假)
.如果真结束
${handle} = ${param}
返回 (真)`
    }else if(tree&&name==='数据_加入项目_API方式加入'){
      code=`.局部变量 父, 长整数型
.局部变量 项, 长整数型
.局部变量 序号, 整数型
.如果真 (是否为空 (父项目索引) = 假 且 父项目索引 >= 0)
    父 = __ycTreeHandle (m_hWnd, 父项目索引)
    .如果真 (父 = 0)
        返回 (-1)
    .如果真结束
.如果真结束
.如果真 (是否为空 (项目数据1) = 假)
    项 = __ycTreeInsertText (m_hWnd, 父, 项目数据1.项目文本, 项目数据1.图片索引, 项目数据1.选中图片索引, 项目数据1.项目数值, 假, 加入方式)
    返回 (__ycTreeIndex (m_hWnd, 项))
.如果真结束
.如果真 (是否为空 (项目数据2))
    返回 (-1)
.如果真结束
.计次循环首 (取数组成员数 (项目数据2), 序号)
    项 = __ycTreeInsertText (m_hWnd, 父, 项目数据2[序号].项目文本, 项目数据2[序号].图片索引, 项目数据2[序号].选中图片索引, 项目数据2[序号].项目数值, 假, 加入方式)
    .如果真 (项 = 0)
        返回 (-1)
    .如果真结束
.计次循环尾 ()
返回 (0)`
    }else{
      const translated=tree?adaptTree('外部树型框',method,part):adaptListView('外部超级列表框',method,part)
      if(translated===part)continue // Unsupported calls must still fail name resolution.
      code=translated.slice(declaration.length).trim()
      if(!tree){
        if(method==='取标题')code='返回 (__ycLvTitle (集_目标句柄, 假, 参数_表项索引, 参数_列索引, 260))'
        if(method==='置列标题')code=code.replace(/^返回 \((.*)\)$/,'$1')
        if(method==='读超级列表框项目数据')code=code.replace(/取标题 \(行号 - 1, (0|列号), 260\)/g,'取标题 (行号 - 1, $1)')
      }
      code=code.replace(/([\p{L}\d_]+)(?= \()/gu,word=>aliases.get(word)??word)
    }
    out.push(declaration+'\n'+code)
  }
  return out.join('\n\n')+'\n'
}

export function adaptLegacyControls(sources:Map<string,string>){
  const ids = new Map<string,string>()
  for(const [file,text] of sources){
    if(!file.endsWith('.eyc')||!/^\.程序集 (?:超级列表框操作类|树型框操作基类|树型框句柄操作类|树型框操作类|外部控件操作类)\s*(?:,|$)/m.test(text))continue
    ids.set(createHash('sha256').update(text.replace(/\r/g,'').trimEnd()).digest('hex'),file)
  }
  const list=ids.get(legacy.list), tree=ids.get(legacy.tree), handles=ids.get(legacy.handles)
  const external=ids.get(legacy.external)
  if(!external||(!list&&!(tree&&handles)))return
  if(list)sources.set(list,localClass(sources.get(list)!,false))
  if(tree&&handles){
    // The handle-only wrapper inherits the full local tree interface.
    const derived=sources.get(handles)!.replace(/\r/g,'')
    const init=derived.split(/^(?=\.子程序 )/m).find(p=>p.startsWith('.子程序 _初始化类,'))
    sources.set(tree,localClass(sources.get(tree)!+'\n'+init,true))
    sources.set(handles,derived.split('.子程序')[0])
    const component=ids.get(legacy.component)
    if(component&&![...sources].some(([file,text])=>file!==component&&/[,，]\s*树型框操作类\s*(?:[,，]|$)/m.test(text)))sources.delete(component)
  }
  if(![...sources].some(([file,text])=>file!==external&&/[,，]\s*外部控件操作类\s*(?:[,，]|$)/m.test(text)))sources.delete(external)
}
