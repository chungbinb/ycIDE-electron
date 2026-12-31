import { blockAbi } from './compilers/memoryAbi'
import { parseSimpleCall } from './transpiler/callSyntax'
import { parseExpr, type Expr } from './transpiler/parser'
import { createHash } from 'node:crypto'

// Portable syntax IR. Postfix group/call instructions consume a bounded stack
// of operands. Rebind the generated statements with the consumer's type system;
// never deserialize unchecked native backend objects from a module.
const magic = Buffer.from([89,69,67,0,1])
const enum Op { Symbol = 1, String, Integer, Call, Group, Index, Array, Statement, Quoted, Load, Constant, Invoke, Unary, Binary, Store, Return, Evaluate, Omitted,
  Numeric, Member, Subscript, MakeArray, Assign, Control, ReturnVoid }
const controls = ['如果','如果真','否则','如果结束','如果真结束','判断开始','判断','默认','判断结束',
  '计次循环首','计次循环尾','变量循环首','变量循环尾','判断循环首','判断循环尾','循环判断首','循环判断尾','当循环首','当循环尾']
const numeric = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/
// Opcode numbers and operator order are part of the portable file format.
const binaryOps = ['+', '-', '*', '/', '÷', '%', '==', '!=', '<', '>', '<=', '>=', '&&', '||']
const unaryOps = ['+', '-', '!']
const syntax = ['(', '[', '{']
const closing = [')', ']', '}']
const token = /'[^]*|“[^”]*”|"[^"]*"|[\p{L}_][\p{L}\p{N}_]*|\d+|[^\s]/gu
const ident = /^[\p{L}_][\p{L}\p{N}_]*$/u
const punctuation = new Map([['（','('],['）',')'],['，',',']])
const digest = (bytes:Buffer) => createHash('sha256').update(bytes).digest()

export function compileYec(header: string, routines: string[]) {
  const names = new Map<string, number>()
  const words:number[] = []
  function emit(op:Op, operand:number) {
    if (words.length >= 4_000_000) throw Error('模块指令过多')
    words.push(op,operand)
  }
  function intern(s:string) {
    if (!names.has(s)) names.set(s,names.size)
    return names.get(s)!
  }
  // Bind expression trees to postfix instructions without fixing the pointer
  // width. Target-specific types and conditional branches are bound at link.
  function reference(path:string,locals:Map<string,string>) {
    const [base,...fields]=path.split('.')
    if(!ident.test(base)||fields.some(field=>!ident.test(field)))return false
    emit(Op.Load,intern(locals.get(base)??base))
    for(const field of fields)emit(Op.Member,intern(field))
    return true
  }
  function expression(node:Expr, locals:Map<string,string>):boolean {
    switch(node.kind){
      case 'number':
        if(node.dateLiteral || !numeric.test(node.rawText))return false
        if(node.isFloat || node.value<0n || node.value>0x7fffffffn){
          emit(Op.Numeric,intern(node.rawText));return true
        }
        emit(Op.Integer,Number(node.value));return true
      case 'text':
        if(node.value.includes('”'))return false
        emit(Op.String,intern(node.value));return true
      case 'ctrlProp':return reference(node.objectName+'.'+node.propertyName,locals)
      case 'arrayIdx':
        // Dotted indices may mean a[i].b or a.b[i]. Keep their exact syntax.
        if(!ident.test(node.arrayName)||node.memberIndex||!node.indexExprs.length||
          !reference(node.arrayName,locals))return false
        for(const child of node.indexExprs){
          if(!expression(child,locals))return false
          emit(Op.Subscript,0)
        }
        return true
      case 'arrayLit':
        if(!node.elementExprs.every(child=>expression(child,locals)))return false
        emit(Op.MakeArray,node.elementExprs.length);return true
      case 'var': if(!ident.test(node.name))return false; emit(Op.Load,intern(locals.get(node.name)??node.name));return true
      case 'const': if(!ident.test(node.name))return false; emit(Op.Constant,intern(node.name));return true
      case 'bool': emit(Op.Load,intern(node.value?'真':'假'));return true
      case 'omitted': emit(Op.Omitted,0);return true
      case 'unop': {
        const op=unaryOps.indexOf(node.operator)
        if(op<0||!expression(node.operand,locals))return false
        emit(Op.Unary,op);return true
      }
      case 'binop': {
        const op=binaryOps.indexOf(node.operator)
        if(op<0||node.isApproxEqual||!expression(node.left,locals)||!expression(node.right,locals))return false
        emit(Op.Binary,op);return true
      }
      case 'call':
        if(node.name.includes('.')){
          if(!reference(node.name,locals))return false
        }else{
          if(!ident.test(node.name))return false
          emit(Op.Symbol,intern(node.name))
        }
        if(!node.args.every(child=>expression(child,locals)))return false
        emit(Op.Invoke,node.args.length);return true
      default:return false
    }
  }

  function statement(line:string,locals:Map<string,string>) {
    if(line.length>4096 || line.includes("'") || line.startsWith('置入代码'))return false
    const parse=(text:string)=>parseExpr(text,{strictScalarExpressions:true,keepOmittedArguments:true})
    const encode=(text:string)=>{
      if(!text.trim()){emit(Op.Omitted,0);return true}
      const node=parse(text)
      return typeof node!=='string'&&expression(node,locals)
    }
    if(line.startsWith('.')){
      const call=parseSimpleCall(line.slice(1),true)
      if(!call)return false
      const id=controls.indexOf(call.name)
      if(id>=0){
        if(call.args.length>4||!call.args.every(encode))return false
        emit(Op.Control,id*16+call.args.length+(/[（(]/.test(line)?8:0))
        return true
      }
      if(call.name!=='返回')return false
    }
    const ret=/^\.?返回\s*[(（](.*)[)）]$/.exec(line)
    if(ret){
      if(!ret[1].trim())emit(Op.ReturnVoid,0)
      else {
        if(!encode(ret[1]))return false
        emit(Op.Return,0)
      }
      return true
    }
    const store=/^([\p{L}_][\p{L}\d_.]*(?:\[[^\]=＝]+\])*)\s*[=＝](?!=)(.+)$/u.exec(line)
    if(store){
      if(!store[2].trim())return false
      if(ident.test(store[1])){
        if(!encode(store[2]))return false
        emit(Op.Store,intern(locals.get(store[1])??store[1]))
      }else{
        const target=parse(store[1])
        if(typeof target==='string'||!['ctrlProp','arrayIdx'].includes(target.kind)||
          !expression(target,locals)||!encode(store[2]))return false
        emit(Op.Assign,0)
      }
      return true
    }
    if(!/^[\p{L}_][\p{L}\d_.]*\s*[(（]/u.test(line))return false
    const node=parse(line)
    if(typeof node==='string'||node.kind!=='call'||!expression(node,locals))return false
    emit(Op.Evaluate,0)
    return true
  }
  for (const routine of routines) {
    const local = new Map<string,string>()
    for (const match of routine.matchAll(/^\s*\.局部变量\s+([\p{L}_][\p{L}\d_]*)/gmu))
      local.set(match[1], '_yecLocal' + local.size)
    for (const raw of routine.split('\n')) {
      // Drop local-variable remarks while preserving dimensions such as "2,3".
      const line = raw.trim().replace(/^(\.局部变量\s+[^,，]+[,，][^,，]*[,，][^,，]*[,，]\s*(?:"[^"]*"|“[^”]*”|[^,，]*))[,，].*$/, '$1')
      if (!line || line.startsWith("'")) continue
      // Roll back partial expression instructions before syntax fallback.
      const mark=words.length
      if(!header && statement(line,local))continue
      words.length=mark
      const declaration = /^\.(子程序|参数|局部变量|程序集|程序集变量|全局变量|常量|长文本常量|DLL命令|数据类型|成员|版本|支持库)\s/.test(line)
      const tokens = line.match(token) ?? []
      const frames:{start:number;kind:number;call:boolean}[]=[]
      let size=0, previous=''
      for (const part of tokens) {
        if(part.startsWith("'")) break
        const t = punctuation.get(part) ?? part
        const open = syntax.indexOf(t)
        const close = closing.indexOf(t)
        if (open >= 0 && !declaration) {
          const call = open === 0 && ident.test(previous)
          frames.push({start:size,kind:open,call})
        } else if (close >= 0 && !declaration) {
          const frame = frames.pop()
          if (!frame || frame.kind !== close) throw Error('模块表达式括号不匹配')
          emit(frame.call ? Op.Call : [Op.Group,Op.Index,Op.Array][close], size-frame.start)
          size=frame.start+(frame.call?0:1)
        } else {
          if (/^\d{1,9}$/.test(t) && String(Number(t))===t) emit(Op.Integer,Number(t))
          else if (/^["“]/.test(t)) emit(t.startsWith('"')?Op.Quoted:Op.String,intern(t.slice(1,-1)))
          else emit(Op.Symbol,intern((!declaration || line.startsWith('.局部变量')) && previous!=='.' ? local.get(t) ?? t : t))
          size++
        }
        previous=t
      }
      if(frames.length) throw Error('模块表达式缺少结束括号')
      if(size) emit(Op.Statement,size)
    }
  }
  const constants = Buffer.from(JSON.stringify([header,[...names.keys()],{block:blockAbi.version,headerSize:blockAbi.headerSize,automation:1}]))
  const payload = Buffer.alloc(4+constants.length+words.length/2*5)
  payload.writeUInt32LE(constants.length)
  constants.copy(payload,4)
  let p=4+constants.length
  for(let i=0;i<words.length;i+=2) {
    payload[p++]=words[i]
    p=payload.writeUInt32LE(words[i+1],p)
  }
  return Buffer.concat([magic,digest(payload),payload])
}

export function readYec(bytes:Buffer):string {
  const payload = bytes.subarray(magic.length+32)
  const invalid = () => Error('无效或损坏的 .yec 编译模块')
  if(payload.length<4 || !bytes.subarray(0,magic.length).equals(magic) ||
     !digest(payload).equals(bytes.subarray(magic.length,magic.length+32))) throw invalid()
  let p=4+payload.readUInt32LE()
  if(p>payload.length || (payload.length-p)%5 || payload.length-p>10_000_000) throw invalid()
  const [header,names,abi]=JSON.parse(payload.subarray(4,p).toString('utf8'))
  // Legacy portable IR had no ABI marker and is rebound by the host.
  if(abi!==undefined && (abi?.block!==blockAbi.version || abi?.headerSize!==blockAbi.headerSize || abi?.automation!==1))
    throw Error('模块内存 ABI 不兼容，请使用当前编译器重新编译 .yec 模块')
  if(typeof header!=='string'||!Array.isArray(names)||names.some(x=>typeof x!=='string'||/[\r\n]/.test(x))) throw invalid()
  const stack:string[]=[]
  const lines:string[]=[header]
  let budget=32*1024*1024
  while(p<payload.length) {
    const op=payload[p++], n=payload.readUInt32LE(p)
    p+=4
    if(op>=Op.Load){
      const take=()=>{const value=stack.pop();if(value===undefined)throw invalid();return value}
      const name=()=>{if(n>=names.length||!ident.test(names[n]))throw invalid();return names[n] as string}
      const push=(text:string)=>{if((budget-=text.length+1)<0)throw invalid();stack.push(text)}
      switch(op){
        case Op.Numeric:
          if(n>=names.length||!numeric.test(names[n]))throw invalid()
          push(names[n]);break
        case Op.Member:push(take()+'.'+name());break
        case Op.Subscript:{
          if(n!==0)throw invalid()
          const index=take()
          push(take()+'['+index+']');break
        }
        case Op.MakeArray:
          if(n>stack.length)throw invalid()
          push('{'+stack.splice(stack.length-n,n).join(', ')+'}');break
        case Op.Control:case Op.Assign:case Op.ReturnVoid:{
          let line:string
          if(op===Op.Control){
            const id=n>>>4, count=n&7
            if(id>=controls.length||count>4||stack.length!==count||(count&&!(n&8)))throw invalid()
            line='.'+controls[id]+(n&8?' ('+stack.join(', ')+')':'')
            stack.length=0
          }else if(op===Op.Assign){
            if(n!==0||stack.length!==2)throw invalid()
            const value=take()
            line=take()+' ＝ '+value
          }else{
            if(n!==0||stack.length)throw invalid()
            line='返回 ()'
          }
          if((budget-=line.length+1)<0)throw invalid()
          lines.push(line);break
        }
        case Op.Load:push(name());break
        case Op.Constant:push('#'+name());break
        case Op.Omitted:push('');break
        case Op.Invoke:{
          if(n>=stack.length)throw invalid()
          const args=stack.splice(stack.length-n,n)
          push(take()+' ('+args.join(', ')+')')
          break
        }
        case Op.Binary:{
          if(n>=binaryOps.length)throw invalid()
          const right=take()
          push('('+take()+' '+binaryOps[n]+' '+right+')')
          break
        }
        case Op.Unary:
          if(n>=unaryOps.length)throw invalid()
          push('('+unaryOps[n]+take()+')')
          break
        case Op.Store:case Op.Return:case Op.Evaluate:{
          if(stack.length!==1)throw invalid()
          const value=take()
          const line=op===Op.Store?name()+' ＝ '+value:op===Op.Return?'返回 ('+value+')':value
          if((budget-=line.length)<0)throw invalid()
          lines.push(line)
          break
        }
        default:throw invalid()
      }
      continue
    }
    if(op===Op.Symbol || op===Op.String || op===Op.Quoted || op===Op.Integer) {
      if(op!==Op.Integer && n>=names.length)throw invalid()
      const value=op===Op.Integer?String(n):names[n] as string
      if((budget-=value.length+3)<0)throw invalid()
      stack.push(op===Op.Quoted?'"'+value+'"':op===Op.String?'“'+value+'”':value)
      continue
    }
    if(n>stack.length || op<Op.Call || op>Op.Statement) throw invalid()
    const items=stack.splice(stack.length-n,n)
    let text=''
    for(const item of items) {
      if(text && /[\p{L}\d_]$/u.test(text) && /^[\p{L}\d_]/u.test(item)) text+=' '
      text+=item
    }
    if(op===Op.Statement) {
      if(stack.length || !text)throw invalid()
      lines.push(text)
    } else {
      if((budget-=text.length+2)<0)throw invalid()
      const kind=op===Op.Call?0:op-Op.Group
      if(op===Op.Call && !stack.length)throw invalid()
      stack.push((op===Op.Call?stack.pop()!:'')+syntax[kind]+text+closing[kind])
    }
  }
  if(stack.length)throw invalid()
  return lines.join('\n')
}
