import type { NativeProgram, RuntimeCall, RuntimeOperation, TypedValue, NativeSlot } from './ir'
import { adapters, tag, type Library } from './bridge'
import { linkBuiltin, linkBuiltinLibrary } from './builtinSources'
import catalog from '../../../../resources/native/static.json'

// These libraries ship declarations in the static catalog only. Never import
// the legacy C generator from the assembler pipeline.
export function builtinAdapters() {
  const result: Record<string,Library>={}
  for(const [dll,spec] of Object.entries(catalog)){
    if('definition' in spec)result[dll.slice(3,-7)]={...spec.definition,dll,sha256:spec.sha256} as Library
  }
  return result
}

const int = (value:number):TypedValue=>({type:'int',value:{kind:'literal',value}})
function text(operation:RuntimeOperation,...args:TypedValue[]):TypedValue {
  return {type:'text',value:{kind:'runtime',operation,resultType:'text',args}}
}
function asText(v:TypedValue) {
  switch(v.type){
    case 'text':return v
    case 'bool':return text('booleanText',v)
    case 'long':case 'real':return text('wideText',v,int(Number(v.type==='real')))
    case 'int':return text('integerText',v)
    default:throw Error('标准输出不支持对象或字节集')
  }
}

// Lower after overload selection and before assigning either target's ABI.
// Only known built-ins can be lowered. Do not match by the user's command name.
export function lowerNativeIntrinsics(program:NativeProgram, missing?:Set<number>,staticLink=true,x86=false) {
  const used=new Set<string>(),seen=new WeakSet<object>()
  let caller:NativeProgram['functions'][number]
  let utf8:NativeSlot|undefined
  const zipEncoding=():NativeSlot=>utf8??={storage:'static',slot:program.staticCount++,type:'bool'}
  // All uses of a ZIP instance must share the same representation. A
  // folder operation, callback, or global instance requires the full library.
  const scanned=new WeakSet<object>()
  function needsZipRuntime(node:unknown):boolean {
    if(!node||typeof node!=='object'||Buffer.isBuffer(node)||scanned.has(node))return false
    scanned.add(node)
    const call=node as RuntimeCall
    if(call.kind==='runtime'&&call.bridge?.dll===adapters.ecompress.dll){
      if(![1,3,5,6].includes(call.bridge.op))return true
      if([3,5].includes(call.bridge.op)&&call.args[0]?.value.kind!=='load')return true
      if(call.bridge.op===3&&call.args.slice(4).some(a=>a.value.kind!=='literal'||a.value.value!==0))return true
    }
    return (node instanceof Map?[...node.values()]:Object.values(node)).some(needsZipRuntime)
  }
  const inlineZip=staticLink&&!program.managedStatics.some(s=>s.objectDll===adapters.ecompress.dll)&&!needsZipRuntime(program.functions)
  function visit(node:unknown):void {
    if(!node||typeof node!=='object'||seen.has(node)||Buffer.isBuffer(node))return
    seen.add(node)
    if(node instanceof Map){for(const item of node.values())visit(item);return}
    if(Array.isArray(node)){node.forEach(visit);return}
    const c=node as RuntimeCall
    if(c.kind==='runtime'&&(c.operation==='readByte'||c.operation==='readShort'||c.operation==='readInt')){
      // 取字节集数据：尾部不足定宽时按零填充补齐，统一交给核心库处理，游标语义与原有实现一致。
      const width=c.operation==='readByte'?1:c.operation==='readShort'?2:4
      const [data,first,second]=c.args
      const address=second?.value.kind==='address'?second:first?.value.kind==='address'?first:undefined
      const index=address===first?second:first
      c.args=[data,address??index,int(width),int(c.operation==='readShort'?1:0)]
      c.operation='bridge'
      c.bridge={dll:adapters.krnln.dll,op:10359,tags:[tag.bytes,address?8:1,1,1]}
      caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
    }
    if(caller.legacyByteText&&c.kind==='runtime'){
      // The three-argument intrinsic and the optional-argument form must
      // agree on byte offsets. Keep the ABI tags (omitted is not zero).
      if(c.operation==='find'){
        c.args.push({type:'bool',value:{kind:'literal',value:0}})
        c.operation='bridge'
        c.bridge={dll:adapters.krnln.dll,op:10054,tags:[tag.text,tag.text,tag.int,tag.bool]}
        caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
      }
      if(c.bridge?.dll===adapters.krnln.dll&&[186,10054,10055,10063].includes(c.bridge.op)){
        // Private per-call flag shared with scripts/native/krnln.mjs. A
        // module and its caller can use different text conventions.
        c.bridge.op |= 0x10000
      }
      const method=c.args[0]?.type==='text'&&({length:'字长',codePoint:'字码',right:'右侧',mid:'截取'} as Record<string,string>)[c.operation]
      if(method){
        caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
        linkBuiltinLibrary(program,c,'legacyText',method)
      }
      // 导入工程里 到字节集(文本) 按代码页 936 取字节，与文本索引的字节语义保持一致。
      if(c.operation==='textBytes'){
        caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
        linkBuiltinLibrary(program,c,'legacyText','编码')
      }
      // 文本替换 在导入工程里按 GBK 字节位置替换。
      if(c.operation==='bridge'&&c.bridge?.dll===adapters.krnln.dll&&c.bridge.op===232&&c.args[0]?.type==='text'){
        if(c.args.length===3)c.args.push({type:'text',value:{kind:'string',value:''}})
        caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
        linkBuiltinLibrary(program,c,'legacyText','替换')
      }
    }
    if(c.kind==='runtime'&&c.operation==='textBytes'){
      // 普通工程保持原样：直接复用文本自身的 UTF-8 缓冲区，不额外复制。
      Object.assign(c,c.args[0].value)
    }
    if(!caller.name.startsWith('$builtin.')&&c.kind==='runtime'&&c.operation==='bridge'&&c.bridge){
      const library=c.bridge.dll===adapters.sqlite3.dll?'sqlite3':c.bridge.dll===adapters.sqlitedb.dll?'sqlitedb':undefined
      const {op,tags}=c.bridge
      let cursor=({42:'表尾',45:'删除记录',46:'提交修改',78:'记录集尾'} as Record<number,string>)[op]
      if(library){
        // Both Sqlite表 and Sqlite记录集 share the same Rows ABI. Seek on
        // that instance once, without re-executing the SQL or the receiver.
        if(op===80&&tags[2]===tag.object){
          const reset:RuntimeCall={kind:'runtime',operation:'bridge',args:[c.args[2]],resultType:'object'}
          linkBuiltinLibrary(program,reset,library,'复位')
          c.args[2]={type:'object',value:reset}
        }
        if((op===51||op===71)&&(tags[2]===tag.real||tags[2]===tag.long)){
          c.args[2]=asText(c.args[2])
          tags[2]=tag.text
        }
        if((op===50||op===75)&&c.args[2]?.value.kind==='address'&&(tags[1]===tag.text||tags[1]===tag.int)){
          const type=tags[2]===tag.real?'双精度小数':tags[2]===tag.long?'长整数':tags[2]===tag.bytes?'字节集':''
          if(type)cursor='读'+(op===50?'表':'记录集')+(tags[1]===tag.text?'文本型':'整数型')+type
        }
      }
      if(library&&cursor){
        caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
        linkBuiltinLibrary(program,c,library,cursor)
      }
    }
    if(staticLink&&c.kind==='runtime'&&c.operation==='bridge'&&c.bridge){
      const {dll,op}=c.bridge
      if((dll===adapters.krnln.dll&&adapters.krnln.methods.some(m=>m.op===op&&(m.coreHost||m.name==='打开加密文件')))||
         (dll===adapters.dp1.dll&&adapters.dp1.methods.some(m=>m.op===op&&['数字签名','签名验证'].includes(m.name))))
        throw Error('该命令依赖核心库兼容进程，请使用普通编译')
    }
    if(c.kind==='runtime'&&c.operation==='bridge'&&c.bridge?.dll==='yc-ycplugin-v1.dll'){
      const method=adapters.ycplugin.methods.find(m=>m.op===c.bridge!.op)
      if(!method)throw Error('无效的插件命令')
      caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
      linkBuiltinLibrary(program,c,'plugin',method.name)
      used.add('ycplugin')
    }
    if((staticLink||caller.name.startsWith('$builtin.'))&&c.kind==='runtime'&&c.operation.startsWith('iconv')){
      if(c.operation==='iconvRun'||c.operation==='iconvConvert'){
        const expected=c.operation==='iconvRun'?3:4
        if(c.args[expected-1]?.value.kind!=='address'){
          c.args[expected-1]={type:'bool',value:{kind:'address',target:{storage:'local',type:'bool',slot:caller.localCount++}}}
        }
      }
      caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
      linkBuiltinLibrary(program,c,'iconv',c.operation)
      used.add('iconv')
    }
    if(c.kind==='runtime'&&c.operation==='bridge'&&c.bridge?.dll==='yc-webview2-v1.dll'&&c.bridge.op===1){
      c.operation='webViewVersion'
      delete c.bridge
      used.add('webview2')
    }
    if(inlineZip&&c.kind==='runtime'&&c.operation==='bridge'&&c.bridge?.dll===adapters.ecompress.dll){
      // For the synchronous byte-array writer the only per-instance state is
      // its status string. An event callback requires the full event provider.
      const self=c.args[0]?.value
      switch(c.bridge.op){
        case 1:Object.assign(c,{kind:'string',value:''});break
        case 3:{
          if(self?.kind!=='load'||c.args.slice(4).some(a=>a.value.kind!=='literal'||a.value.value!==0))
            throw Error('ZIP 字节集静态编译暂不支持进度回调和临时对象')
          c.args=[{type:'text',value:{kind:'address',target:self.source}},...c.args.slice(1,4),
            {type:'bool',value:{kind:'load',source:zipEncoding()}}]
          caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
          linkBuiltin(program,c,'zipBytes')
          break
        }
        case 5:
          if(self?.kind!=='load')throw Error('ZIP 进度提示需要命名对象')
          Object.assign(c,self);break
        case 6:
          Object.assign(c,{kind:'store',target:zipEncoding(),value:self})
          break
        default:throw Error('ZIP 文件夹压缩或解压仍需要支持库运行库')
      }
      delete c.bridge
      used.add('ecompress')
    }
    if(staticLink&&c.kind==='runtime'&&c.operation==='bridge'&&c.bridge?.dll===adapters.dp1.dll&&[1,2].includes(c.bridge.op)){
      linkBuiltin(program,c,c.bridge.op===1?'pack':'unpack')
      used.add('dp1')
    }
    if(c.kind==='runtime'&&c.operation==='bridge'&&c.bridge?.dll===adapters.krnln.dll&&
       (staticLink||caller.name.startsWith('$builtin.')||c.bridge.op===10062||c.bridge.op===234||
        c.bridge.op===10237 || (c.bridge.op===208 && c.args.length===3 && c.args.every(a=>a.type==='int')))) {
      switch(c.bridge.op){
        case 306:case 311:case 10059:case 153:{
          const op=c.bridge.op
          if(op===306){
            const [message,style,title,owner]=c.args
            c.args=[asText(message),style??int(0),title?.type==='text'?title:{type:'text',value:{kind:'string',value:''}},owner??int(0)]
          }
          caller.maxCallArgs=Math.max(caller.maxCallArgs,c.args.length)
          linkBuiltinLibrary(program,c,x86?'win32':'win64',op===306?'弹出提示':op===311?'休眠':op===153?'幂':'派发')
          break
        }
        case 10062:{
          // The ABI's first argument is the variadic count. Join converted
          // operands in a balanced tree to keep scratch and recursion bounded.
          const parts=c.args.slice(2).map(asText)
          function join(start:number,n:number):TypedValue {
            if(!n)return {type:'text',value:{kind:'string',value:''}}
            if(n===1)return parts[start]
            const k=n>>>1
            return text('concat',join(start,k),join(start+k,n-k))
          }
          c.operation='writeStandard'
          c.args=[c.args[1]??int(0),join(0,parts.length)]
          break
        }
        case 10237:c.operation='setByte';break
        case 207:
          c.operation='bitXor';c.args.push(int(-1));break
        case 208:case 209:case 210:{
          const operation=c.bridge.op===208?'bitAnd':c.bridge.op===209?'bitOr':'bitXor'
          const values=c.args.slice(1)
          if(values.length<2)throw Error('位运算至少需要两个实参')
          function fold(start:number,end:number):TypedValue{
            if(end-start===1)return values[start]
            const mid=(start+end)>>>1
            return {type:'int',value:{kind:'runtime',operation,resultType:'int',args:[fold(start,mid),fold(mid,end)]}}
          }
          c.operation=operation
          c.args=[fold(0,values.length>>>1),fold(values.length>>>1,values.length)]
          break
        }
        case 228:case 229:case 230:
          c.operation='trimText';c.args.push(int(c.bridge.op-227));break
        case 234:c.operation='spaces';break
        case 211:c.operation='shiftLeft';break
        case 212:c.operation='shiftRight';break
        case 213:c.operation='joinWord';break
        case 214:c.operation='joinByte';break
        case 260:
          if(c.args[0]?.type!=='text'||c.resultType!=='real'){missing?.add(260);c.args.forEach(visit);return}
          c.operation='textReal'
          break
        case 224:case 225:
          c.operation=c.bridge.op===224?'uppercase':'lowercase'
          break
        default:missing?.add(c.bridge.op);c.args.forEach(visit);return
      }
      delete c.bridge
      used.add('krnln')
    }
    for(const part of Object.values(node))visit(part)
  }
  // The library may append dependencies while lowering a call.
  for(const fn of program.functions){caller=fn;visit(fn)}
  return used
}
