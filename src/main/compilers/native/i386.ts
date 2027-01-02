import { emitLinearLoop } from './linearLoop'
import { checkedSwap } from './checkedSwap'
import { lowerCountedLoop } from './countedLoop'
import { emitDebugProbe } from './debugProbe'
import { compareBranch, emitBaseCase } from './callOptimization'
import { borrowText, matchRefill } from './textOptimization'
import { emitRegisterLoop } from './registerLoop'
import { emitImmediate, emitReduction } from './x86Reduction'
import { initializeSqlite, legacyDatabase } from './sqliteAbi'
import { linkProjectCoff, type CoffCall } from './coffLink'
import { adapters } from './bridge'
import { i386Assembler, type Arg, type Label } from './i386Assembler'
import { runtimeI386 } from './i386Runtime'
import { win32ControlFont } from './win32Window'
import { storedValue, isManaged, type NativeArray, type NativeElement, type NativeProgram, type NativeSlot, type NativeStatement, type NativeValue, type RuntimeCall, type TypedValue } from './ir'
import type { RealExpression, NativeMenuItem } from './ir'
import type { MachineImage } from './pe'
import { matchWideElementUpdate, matchWideUpdate, pureIndex, type WideElementUpdate, type WideUpdate } from './wideUpdate'

export function encodeI386(program:NativeProgram, dll=false, projectDir=''):MachineImage {
  const coff:CoffCall[]=[]
  const a=i386Assembler()
  const {emit,word,branch,label,cmp,test,begin,end,load,call,save,temp,field,plus,local,arg,addr,reserve,store,crt,kernel,user,literal,pointer,global,api}=a
  const rt=runtimeI386(a, !!program.legacyTextPositions)
  const {expr,invoke,bad,add,mul,keep}=rt
  const forms=program.window?[program.window,...program.window.secondary??[]]:[]
  const handles=program.staticCount,live=global(handles+forms.length)
  const handle=(name:string)=>{
    const i=forms.findIndex(f=>f.name===name)
    if(i<0)throw Error('未知窗口 '+name)
    return field(global(handles+i))
  }
  const wide=(s:string)=>literal(s,'utf16le')
  const exports:MachineImage['exports']=dll?[]:undefined
  const callbacks:(()=>void)[]=[]
  let locals=0
  const slot=(s:NativeSlot)=>s.storage==='local'?addr(locals+4*s.slot):global(s.slot)
  const address=(s:NativeSlot)=>s.indirect?field(slot(s)):slot(s)
  const variable=(s:NativeSlot):()=>void=>{
    if(s.length===undefined && (s.integerBytes===1||s.integerBytes===2))
      return ()=>{load(address(s));emit(0x0f,s.integerBytes===1?0xb6:0xbf,0x00)}
    return field(address(s))
  }
  const width=(s:NativeSlot)=>isManaged(s.type)?8:4
  const array=(s:NativeArray)=>{
    if(!s.length)return address(s)
    const d=addr(reserve(6))
    store(d,address(s));store(d,s.length,4);store(d,-1,8);store(d,0,12)
    store(d,s.columns??0,16);store(d,s.depth??0,20)
    return d
  }
  const element=(s:NativeElement)=>{
    const descriptor=array(s.array)
    let i:Arg
    const index=s.index
    if(index.kind==='runtime'&&index.operation==='tableIndex'&&!index.scan&&index.args.length>=3&&pureIndex(index)){
      const row=temp(value(index.args[0].value)),col=temp(value(index.args[1].value)),wid=temp(value(index.args[2].value))
      const prod=reserve(),bad=rt.trap('二维数组下标越界')
      const inline:Arg=()=>{
        cmp(row,0);branch(bad,0x8e)
        cmp(col,0);branch(bad,0x8e)
        cmp(col,wid);branch(bad,0x8f)
        mul(plus(row,-1),wid)();branch(bad,0x80)
        save(prod)
        add(local(prod),col)();branch(bad,0x80)
      }
      i=temp(inline)
    } else i=temp(value(index))
    const j=temp(plus(i,-1))
    cmp(j,field(descriptor,4));branch(rt.trap(s.location+'：数组下标越界'),0x83)
    return add(field(descriptor),mul(j,4))
  }
  // Direct fixed-array access has no resizeable descriptor. Check the
  // one-based index once and use the scaled address before any further call.
  function fixedElement(s: NativeElement) {
    evaluate(s.index)
    emit(0x48, 0x3d); a.word(s.array.length)
    branch(rt.trap(s.location + '：数组下标越界'), 0x83)
    emit(0x89, 0xc1)
    address(s.array)()
    emit(0x8d, 0x04, 0x88)
  }
  function borrow(target:NativeElement,acquire:boolean){
    if(target.array.length)return
    address(target.array)()
    emit(0xff,acquire?0x40:0x48,12)
  }
  function releaseBorrowed(args:TypedValue[]){
    if(args.some(v=>v.value.kind==='address'&&'array' in v.value.target))
      keep(()=>{for(const {value} of args)if(value.kind==='address'&&'array' in value.target)borrow(value.target,false)})
  }
  const read=(s:NativeSlot,v:Arg)=>isManaged(s.type)?invoke('retain',v):load(v)
  function put(s:NativeSlot,p:Arg,v:Arg){
    const dest=temp(p)
    load(v)
    if(s.length===undefined && (s.integerBytes===1||s.integerBytes===2)){
      emit(0x50);dest();emit(0x59)
      if(s.integerBytes===2)emit(0x66)
      emit(s.integerBytes===1?0x88:0x89,0x08)
      return
    }
    if(isManaged(s.type))keep(()=>invoke('release',field(dest)))
    else if(s.integerBytes===1)emit(0x0f,0xb6,0xc0)
    else if(s.integerBytes===2)emit(0x0f,0xbf,0xc0)
    const result=temp()
    store(dest,result)
    if(s.addressedBuffer)invoke('bufferPointer',dest)
  }
  const widget=(id:number,form?:string):Arg=>{
    const h=form?handle(form):arg(0)
    return id<0?h:()=>user('GetDlgItem',h,id)
  }
  const owned=(v:TypedValue)=>isManaged(v.type)&&!['address','arrayPointer','widget','callback'].includes(v.value.kind)
  function bridge(dll:string,op:number,inputs:Arg[],tags:number[]){
    const args=reserve(Math.max(1,inputs.length)*3),hooks=reserve(3)
    inputs.forEach((input,i)=>{save(args+i*12,input);save(args+i*12+4,tags[i]??0)})
    save(args+8,inputs.length)
    ;['alloc','release','resize'].forEach((key,i)=>save(hooks+i*4,pointer(rt.name(key))))
    api(dll,'yc_invoke',[op,addr(args),addr(hooks)],true)
  }
  function foreign(c:RuntimeCall,inputs:Arg[]){
    const dll=c.dll!,unicode=dll.entry.endsWith('W')
    const gbk = !!dll.staticFiles || [...(c.dllRecords?.values() ?? [])].some(r => r.instance)
    if (c.dllPrepare) statements(c.dllPrepare)
    const args:Arg[]=[],cleanup:(()=>void)[]=[]
    const text=(v:Arg)=>{
      if(unicode)return expr('fromWide',v)
      const w=temp(expr(gbk?'gbkWide':'ansiWide',v))
      const s=temp(expr('fromWide',w));crt('free',w);return s
    }
    c.args.forEach(({type,value},i)=>{
      const v=inputs[i],ref=value.kind==='address',p=ref?field(v):v
      const record=c.dllRecords?.get(i)
      if(record){
        const buf=addr(reserve(Math.max(record.fields.length,Math.ceil(record.size/4))))
        record.fields.forEach((f,j)=>{
          const dest=plus(buf,record.instance?j*4:f.offset)
          const size=record.instance?4:f.width
          if (!record.instance && f.slot.type === 'text') {
            const w = reserve(), bufText = unicode ? w : reserve(), empty = Symbol()
            save(w, 0)
            if (!unicode) save(bufText, 0)
            test(expr('byteLength', variable(f.slot)), empty)
            save(w, expr('wide', variable(f.slot)))
            if (!unicode) save(bufText, expr(gbk ? 'gbk' : 'ansi', local(w)))
            label(empty)
            store(dest, local(bufText))
            if (!unicode) cleanup.push(() => invoke('release', local(bufText)))
            cleanup.push(() => crt('free', local(w)))
            return
          }
          if(!record.instance && (f.slot.type==='real'||size===8)){
            const cell=f.slot.type==='real'?plus(address(record.fields[0].slot),f.offset/f.width*4):address(f.slot)
            const p=temp(expr('wideNumber',field(cell)))
            if(size===4) {p();emit(0xdd,0);dest();emit(0xd9,0x18)}
            else {store(dest,field(p));store(dest,field(p,4),4)}
            cleanup.push(()=>{
              const buffer=reserve(2)
              if(size===4){dest();emit(0xd9,0,0xdd,0x9d);a.word(buffer)}
              put(f.slot,cell,expr('bytes',size===4?addr(buffer):dest,8))
            })
            return
          }
          if(!record.instance && isManaged(f.slot.type))throw Error('x86 DLL 记录字段需要类型转换 '+dll.entry)
          a.push(variable(f.slot));dest();emit(0x59)
          if(size===2)emit(0x66)
          emit(size===1?0x88:0x89,8)
          cleanup.push(()=>{
            dest()
            if(size===4)emit(0x8b,0)
            else emit(0x0f,size===2?0xbf:0xb6,0)
            store(address(f.slot),temp())
          })
        })
        args.push(record.indexed ? add(buf,v) : buf)
      }else if(value.kind==='arrayPointer')args.push(field(v))
      else if(type==='text'){
        const w=temp(expr('wide',p))
        const buf=unicode?w:temp(expr(gbk?'gbk':'ansi',w))
        args.push(buf)
        cleanup.push(()=>{
          if(ref)put({storage:'local',slot:0,type},v,text(buf))
          if(!unicode)invoke('release',buf)
          crt('free',w)
        })
      }else if(type==='long'||type==='real'){
        const data=temp(expr('wideNumber',p))
        const single=dll.params[i]?.type==='小数型'
        const raw=reserve(2)
        if(single){data();emit(0xdd,0,0xd9,0x9d);a.word(raw)}
        else{save(raw,field(data));save(raw+4,field(data,4))}
        if(ref){
          args.push(addr(raw))
          cleanup.push(()=>{
            if(single){emit(0xd9,0x85);a.word(raw);emit(0xdd,0x9d);a.word(raw)}
            put({storage:'local',slot:0,type},v,expr('bytes',addr(raw),8))
          })
        }else {args.push(local(raw));if(!single)args.push(local(raw+4))}
      }else if(type==='bytes'&&ref){
        const buf=temp(expr('bytes',p,expr('byteLength',p)))
        args.push(buf);cleanup.push(()=>put({storage:'local',slot:0,type},v,buf))
      }else args.push(v)
    })
    if(c.byteBuffer){cmp(inputs[2],expr('byteLength',args[1]));branch(rt.trap('DLL 缓冲区长度超出字节集范围'),0x87)}
    if(dll.staticFiles){
      if(dll.dll.toLowerCase()==='user32.lib'){
        const target=c.args[0].value
        if(target.kind!=='load'||dll.entry!=='@_wsprintfA')throw Error('无效的 wsprintf 缓冲区或入口')
        const buf=addr(reserve(256))
        crt('_snprintf',buf,1024,...args.slice(1))
        const n=temp()
        cmp(n,1024);branch(bad,0x83)
        put(target.source,address(target.source),text(buf));n()
      }else{
        const cdecl=dll.entry.startsWith('@')
        for(let i=args.length-1;i>=0;i--)a.push(args[i])
        emit(0xe8)
        coff.push({files:dll.staticFiles,symbol:cdecl?dll.entry.slice(1):dll.entry,offset:a.position()})
        a.word(0)
        if(cdecl){emit(0x81,0xc4);a.word(args.length*4)}
      }
    }else api(dll.dll,dll.entry,args,/^msvcrt(?:\.dll)?$/i.test(dll.dll))
    if(c.resultType==='text')load(text(temp()))
    else if(c.resultType==='long'||c.resultType==='real'){
      const buf=reserve(2)
      if(c.resultType==='real'){emit(0xdd,0x9d);a.word(buf)}
      else {save(buf);emit(0x89,0x95);a.word(buf+4)}
      invoke('bytes',addr(buf),8)
    }else if(c.resultType==='bool')truth()
    else if(dll.result==='字节型')emit(0x0f,0xb6,0xc0)
    else if(dll.result==='短整数型')emit(0x0f,0xbf,0xc0)
    keep(()=>{
      cleanup.forEach(f=>f())
      if (c.dllWriteBack) statements(c.dllWriteBack)
    })
  }
  function runtime(c:RuntimeCall){
    if(c.scan){
      const start=Symbol(),next=Symbol(),end=Symbol(),check=Symbol()
      runtime(c.scan.begin);branch(check)
      label(start);test(value(c.scan.condition),next)
      runtime(c.scan.accept);label(next);runtime(c.scan.next)
      label(check);emit(0x85,0xc0);branch(start,0x85);label(end)
    }
    const borrow = borrowText(c)
    const inputs = c.args.map(({ value: v }) => temp(borrow && v.kind === 'load' ? variable(v.source) : value(v)))
    if(c.operation==='bridge')bridge(c.bridge!.dll,c.bridge!.op,inputs,c.bridge!.tags)
    else if(c.operation==='dll')foreign(c,inputs)
    else invoke(c.operation,...inputs,...Array(Math.max(0,4-inputs.length)).fill(0))
    releaseBorrowed(c.args)
    if(!borrow && c.args.some(owned))keep(()=>c.args.forEach((v,i)=>{if(owned(v))invoke('release',inputs[i])}))
  }
  const truth=(not=false)=>emit(0x85,0xc0,0x0f,not?0x94:0x95,0xc0,0x0f,0xb6,0xc0)
  const value=(v:NativeValue):()=>void=>()=>evaluate(v)
  function evaluate(v:NativeValue):void {
    switch(v.kind){
      case 'literal':load(v.value);break
      case 'string':literal(v.value,v.binary?'latin1':'managed')();break
      case 'load':
        if (v.source.type === 'int' && (v.source.integerBytes??4)===4 && !v.source.indirect && v.source.storage === 'local') local(locals + v.source.slot * 4)()
        else if(v.source.addressedBuffer)invoke('copyText',variable(v.source))
        else if(v.source.addressedWide)invoke(v.source.single?'loadSingle':'copyWide',variable(v.source))
        else read(v.source,variable(v.source))
        break
      case 'element':
        if (v.target.array.length && v.target.array.type === 'int') {
          fixedElement(v.target)
          emit(0x8b, 0)
        } else read(v.target.array,field(element(v.target)))
        break
      case 'address':{
        const p='array' in v.target?element(v.target):address(v.target)
        if('array' in v.target)borrow(v.target,true)
        if(v.initialValue)store(p,value(v.initialValue))
        load(p);break
      }
      case 'arrayCount':case 'arrayDepth':case 'arrayWidth':
        field(array(v.array),v.kind==='arrayCount'?4:v.kind==='arrayWidth'?16:20)();break
      case 'arrayPointer':{
        const p=array(v.array)
        if(v.literal){
          invoke('resize',p,v.literal.items.length,0,width(v.array))
          v.literal.items.forEach((item,i)=>store(field(p),value(item.value),i*4))
        }else if(v.populate)evaluate(v.populate)
        p();break
      }
      case 'unary':evaluate(v.operand);if(v.operator==='!')truth(true);else emit(0xf7,0xd8);break
      case 'binary':case 'divide':{
        evaluate(v.left)
        if (emitImmediate(v, emit, a.word)) break
        const op=v.operator
        if(op==='&&'||op==='||'){
          const end=Symbol()
          truth();emit(0x85,0xc0);branch(end,op==='&&'?0x84:0x85)
          evaluate(v.right);truth();label(end);break
        }
        if ((op === '+' || op === '-' || op === '*') && v.right.kind === 'load' &&
            v.right.source.storage === 'local' && !v.right.source.indirect && v.right.source.type === 'int') {
          if (op === '*') emit(0x0f, 0xaf, 0x85)
          else emit(op === '+' ? 0x03 : 0x2b, 0x85)
          a.word(locals + 4 * v.right.source.slot)
          break
        }
        emit(0x50);evaluate(v.right);emit(0x89,0xc1,0x58)
        if(op==='+')emit(1,0xc8)
        else if(op==='-')emit(0x29,0xc8)
        else if(op==='*')emit(0x0f,0xaf,0xc1)
        else if(op==='/'||op==='%'){
          const normal=Symbol(),end=Symbol()
          emit(0x85,0xc9);branch(rt.trap((v.kind==='divide'?v.location:'')+'：除数不能为 0'),0x84)
          emit(0x83,0xf9,0xff);branch(normal,0x85)
          if(op==='%')emit(0x31,0xc0);else emit(0xf7,0xd8)
          branch(end);label(normal);emit(0x99,0xf7,0xf9)
          if(op==='%')emit(0x89,0xd0)
          label(end)
        }else emit(0x39,0xc8,0x0f,{'==':0x94,'!=':0x95,'<':0x9c,'<=':0x9e,'>':0x9f,'>=':0x9d}[op],0xc0,0x0f,0xb6,0xc0)
        break
      }
      case 'select':{
        const i=temp(value(v.index)),done=Symbol()
        v.options.forEach((option,k)=>{
          const next=Symbol()
          cmp(i,k+1);branch(next,0x85);evaluate(option);branch(done);label(next)
        })
        branch(bad);label(done);break
      }
      case 'choose':{
        const no=Symbol(),done=Symbol()
        test(value(v.condition),no);evaluate(v.yes);branch(done)
        label(no);evaluate(v.no);label(done);break
      }
      case 'runtime':runtime(v);break
      case 'sequence':statements(v.statements);evaluate(v.result);break
      case 'widget':load(widget(v.control,v.form));break
      case 'control':invoke('getText',widget(v.control));break
      case 'procedureAddress': {
        const raw = reserve(2)
        save(raw, pointer(v.symbol))
        save(raw + 4, 0)
        invoke('bytes', addr(raw), 8)
        break
      }
      case 'callback':{
        if(v.foreign){
          const key=Symbol(),sig=v.foreign
          callbacks.push(()=>{
            begin(key)
            call(v.symbol,sig.form?handle(sig.form):0,...Array.from({length:sig.args},(_,i)=>arg(i)))
            end(sig.stackArgs)
          })
          pointer(key)()
        }else if(v.slot!==undefined)local(locals+v.slot*4)()
        else pointer(v.symbol)()
        break
      }
      case 'call':{
        statements(v.prepareRow??[])
        const args = v.args.length === 1 && v.args[0].type === 'int' && !v.ownerHandle &&
          v.callbackSlot === undefined && v.args[0].value.kind !== 'address'
          ? [value(v.args[0].value)] : v.args.map(a=>temp(value(a.value)))
        const owner=v.ownerHandle?value(v.ownerHandle):v.form?handle(v.form):arg(0)
        if(v.callbackSlot!==undefined){
          const target=local(locals+v.callbackSlot*4),skip=Symbol()
          test(target,skip);call(target,owner,...args);label(skip)
        }else call(v.name,owner,...args)
        releaseBorrowed(v.args)
        if(v.writeRow)keep(()=>statements(v.writeRow!))
        break
      }
    }
  }
  // Spill floating-point intermediates before calls. This also bounds x87
  // depth independently of the nesting depth of the source expression.
  function realValue(e:RealExpression):number {
    const buf=reserve(2)
    switch(e.kind){
      case 'constant':{
        const bytes=Buffer.alloc(8);bytes.writeDoubleLE(e.value)
        save(buf,bytes.readInt32LE());save(buf+4,bytes.readInt32LE(4))
        return buf
      }
      case 'integer':save(buf,value(e.value));emit(0xdb,0x85);a.word(buf);break
      case 'parse':{
        const s=temp(expr('getText',widget(e.control)))
        crt('atof',s);emit(0xdd,0x9d);a.word(buf);invoke('release',s);return buf
      }
      case 'math':{
        const p=realValue(e.arg);crt(e.operation,local(p),local(p+4));break
      }
      case 'operation':{
        const left=realValue(e.left),right=realValue(e.right)
        if(e.operator==='pow')crt('pow',local(left),local(left+4),local(right),local(right+4))
        else{
          emit(0xdd,0x85);a.word(left)
          emit(0xdc,{'+':0x85,'-':0xa5,'*':0x8d,'/':0xb5}[e.operator]);a.word(right)
        }
        break
      }
    }
    emit(0xdd,0x9d);a.word(buf);return buf
  }
  function formatted(e:RealExpression){
    const p=realValue(e),text=addr(reserve(24))
    crt('sprintf',text,literal('%.15g'),local(p),local(p+4))
    return expr('bytes',text,temp())
  }
  function conditional(v: NativeValue, target: Label, onTrue = false) {
    const cc = compareBranch(v, onTrue, evaluate,
      n => { emit(0x3d); a.word(n) },
      s => { emit(0x3b, 0x85); a.word(locals + 4 * s.slot) })
    if (cc !== undefined) branch(target, cc)
    else if (v.kind === 'literal') { if (!!v.value === onTrue) branch(target) }
    else test(value(v), target, onTrue)
  }
  function emitRawWide(v: NativeValue, type: 'long' | 'real', out: number) {
    const extract = () => {
      const zero = Symbol(), done = Symbol()
      emit(0x85, 0xc0); branch(zero, 0x84)
      emit(0x83, 0x78, 0xfc, 0x08); branch(zero, 0x85) // cmp dword [eax-4], 8
      emit(0x89, 0xc1)
      save(out, () => emit(0x8b, 0x01))
      save(out + 4, () => emit(0x8b, 0x41, 0x04))
      branch(done)
      label(zero)
      save(out, 0); save(out + 4, 0)
      label(done)
    }
    const loadInt = (x: NativeValue) => {
      if (x.kind === 'literal') load(x.value)
      else if (x.kind === 'load') evaluate(x)
      else throw new Error('宽数值更新包含不支持的整数操作数')
    }
    if (v.kind === 'string') {
      literal(v.value, 'latin1')()
      emit(0x89, 0xc1)
      save(out, () => emit(0x8b, 0x01))
      save(out + 4, () => emit(0x8b, 0x41, 0x04))
      return
    }
    if (v.kind === 'load') {
      variable(v.source)()
      extract()
      return
    }
    if (v.kind === 'element') {
      field(element(v.target))()
      extract()
      return
    }
    if (v.kind === 'runtime') {
      if (v.operation === 'toLong') {
        loadInt(v.args[0].value)
        emit(0x99) // cdq
        save(out)
        save(out + 4, () => emit(0x89, 0xd0)) // mov eax, edx
        return
      }
      if (v.operation === 'toReal') {
        loadInt(v.args[0].value)
        save(out)
        emit(0xdb, 0x85); word(out) // fild dword [ebp+out]
        emit(0xdd, 0x9d); word(out) // fstp qword [ebp+out]
        return
      }
      if (v.operation === 'longToReal') {
        const temp = reserve(2)
        emitRawWide(v.args[0].value, 'long', temp)
        emit(0xdf, 0xad); word(temp) // fild qword [ebp+temp]
        emit(0xdd, 0x9d); word(out) // fstp qword [ebp+out]
        return
      }
      if (v.operation === 'wideMath' && v.args.length >= 4) {
        const opArg = v.args[2].value, realArg = v.args[3].value
        if (opArg.kind !== 'literal' || realArg.kind !== 'literal') throw new Error('宽数值更新包含不支持的操作数')
        const op = opArg.value, isReal = realArg.value === 1
        const left = reserve(2), right = reserve(2)
        emitRawWide(v.args[0].value, type, left)
        emitRawWide(v.args[1].value, type, right)
        if (isReal) {
          emit(0xdd, 0x85); word(left) // fld qword [ebp+left]
          emit(0xdc, [0x85, 0xa5, 0x8d, 0xb5][op]); word(right) // fadd/fsub/fmul/fdiv qword [ebp+right]
          emit(0xdd, 0x9d); word(out) // fstp qword [ebp+out]
        } else if (op === 0 || op === 1) {
          emit(0x8b, 0x8d); word(left)
          emit(0x8b, 0x95); word(left + 4)
          if (op === 0) {
            emit(0x03, 0x8d); word(right)
            emit(0x13, 0x95); word(right + 4)
          } else {
            emit(0x2b, 0x8d); word(right)
            emit(0x1b, 0x95); word(right + 4)
          }
          emit(0x89, 0x8d); word(out)
          emit(0x89, 0x95); word(out + 4)
        } else {
          emit(0xdf, 0xad); word(left)
          emit(0xdf, 0xad); word(right)
          emit(0xde, 0xc9)
          emit(0xdd, 0x9d); word(out)
        }
        return
      }
    }
    throw new Error('宽数值更新包含不支持的操作数')
  }
  function emitApplyWideOp(op: number, isReal: boolean, rhs: number) {
    if (isReal) {
      emit(0xdd, 0x00) // fld qword [eax]
      emit(0xdc, [0x85, 0xa5, 0x8d, 0xb5][op]); word(rhs) // fadd/fsub/fmul/fdiv qword [ebp+rhs]
      emit(0xdd, 0x18) // fstp qword [eax]
    } else if (op === 0 || op === 1) {
      emit(0x8b, 0x08) // mov ecx, [eax]
      emit(0x8b, 0x50, 0x04) // mov edx, [eax+4]
      if (op === 0) {
        emit(0x03, 0x8d); word(rhs)
        emit(0x13, 0x95); word(rhs + 4)
      } else {
        emit(0x2b, 0x8d); word(rhs)
        emit(0x1b, 0x95); word(rhs + 4)
      }
      emit(0x89, 0x08)
      emit(0x89, 0x50, 0x04)
    } else {
      emit(0xdf, 0x28)
      emit(0xdf, 0xad); word(rhs)
      emit(0xde, 0xc9)
      emit(0xdd, 0x08)
    }
  }
  function emitStoreElementGeneric(s: Extract<NativeStatement, { kind: 'storeElement' }>) {
    const dest = temp(element(s.target))
    borrow(s.target, true)
    put(s.target.array, dest, value(storedValue(s.target.array, s.value)))
    borrow(s.target, false)
  }
  function emitWideUpdate(update: WideUpdate) {
    const { target, op, isReal, right, statement } = update
    const rhs = reserve(2)
    emitRawWide(right.value, target.type as 'long' | 'real', rhs)
    const slow = Symbol(), done = Symbol()
    variable(target)()
    emit(0x85, 0xc0); branch(slow, 0x84)
    emit(0x83, 0x78, 0xf8, 0x01); branch(slow, 0x85) // cmp dword [eax-8], 1
    emitApplyWideOp(op, isReal, rhs)
    branch(done)
    label(slow)
    put(target, address(target), value(statement.value))
    label(done)
  }
  function emitWideElementUpdate(update: WideElementUpdate) {
    const { target, op, isReal, right, statement } = update
    const addr = reserve(), rhs = reserve(2)
    element(target)(); save(addr)
    emitRawWide(right.value, target.array.type as 'long' | 'real', rhs)
    const slow = Symbol(), done = Symbol()
    local(addr)(); emit(0x8b, 0x00) // eax = [element] box pointer
    emit(0x85, 0xc0); branch(slow, 0x84)
    emit(0x83, 0x78, 0xf8, 0x01); branch(slow, 0x85)
    emitApplyWideOp(op, isReal, rhs)
    branch(done)
    label(slow)
    emitStoreElementGeneric(statement)
    label(done)
  }
  function forWideUpdate(s: Extract<NativeStatement, { kind: 'for' }>): WideUpdate | undefined {
    if (s.record) return
    if (s.step.kind !== 'literal' || (s.step.value !== 1 && s.step.value !== -1)) return
    if (s.body.length !== 1 || s.body[0].kind !== 'store') return
    const update = matchWideUpdate(s.body[0])
    if (!update) return
    const target = update.target
    if (target.storage === s.counter.storage && target.slot === s.counter.slot) return
    if (target.type === 'long' && update.op === 2) return
    const value = update.right.value
    if (value.kind === 'string') return value.binary && Buffer.byteLength(value.value, 'latin1') === 8 ? update : undefined
    if (value.kind === 'runtime' && !value.scan && value.args.length === 1) {
      if (value.operation !== (target.type === 'long' ? 'toLong' : 'toReal')) return
      const arg = value.args[0].value
      if (arg.kind === 'literal') return update
      if (arg.kind === 'load' && arg.source.storage === s.counter.storage && arg.source.slot === s.counter.slot) return update
    }
    return undefined
  }
  function emitForWideUpdate(s: Extract<NativeStatement, { kind: 'for' }>, update: WideUpdate, fallback: Label, done: Label, limit: Arg) {
    const { target, op, isReal, right } = update
    const positive = s.step.kind === 'literal' && s.step.value > 0
    const value = right.value
    const rhsCounter = value.kind === 'runtime' && value.args.length === 1 && value.args[0].value.kind === 'load'
    const cslot = reserve(2), ctmp = reserve(), rtmp = reserve()
    if (!rhsCounter) emitRawWide(value, target.type as 'long' | 'real', cslot)
    variable(target)()
    emit(0x85, 0xc0); branch(fallback, 0x84)
    emit(0x83, 0x78, 0xf8, 0x01); branch(fallback, 0x85)
    emit(0x53, 0x56, 0x57) // push ebx; push esi; push edi
    emit(0x89, 0xc3) // mov ebx, eax
    variable(s.counter)(); emit(0x89, 0xc6) // mov esi, eax
    load(limit); emit(0x89, 0xc7) // mov edi, eax
    if (isReal) emit(0xf2, 0x0f, 0x10, 0x03) // movsd xmm0,[ebx]
    else { emit(0x8b, 0x0b); emit(0x8b, 0x53, 0x04) } // mov ecx,[ebx]; mov edx,[ebx+4]
    const loop = Symbol(), end = Symbol(), overflow = Symbol()
    emit(0x39, 0xfe); branch(end, positive ? 0x8f : 0x8c) // cmp esi, edi; jg/jl
    label(loop)
    if (isReal) {
      // Match the x64 backend: round to binary64 after each iteration.
      if (rhsCounter) emit(0xf2, 0x0f, 0x2a, 0xce) // cvtsi2sd xmm1,esi
      else { emit(0xf2, 0x0f, 0x10, 0x8d); word(cslot) }
      emit(0xf2, 0x0f, [0x58, 0x5c, 0x59, 0x5e][op], 0xc1)
    } else if (rhsCounter) {
      emit(0x89, 0xf0, 0xc1, 0xf8, 0x1f); save(rtmp) // mov eax,esi; sar eax,31; store sign
      if (op === 0) {
        emit(0x01, 0xf1) // add ecx, esi
        emit(0x13, 0x95); word(rtmp) // adc edx, [ebp+rtmp]
      } else {
        emit(0x29, 0xf1) // sub ecx, esi
        emit(0x1b, 0x95); word(rtmp) // sbb edx, [ebp+rtmp]
      }
    } else if (op === 0) {
      emit(0x03, 0x8d); word(cslot)
      emit(0x13, 0x95); word(cslot + 4)
    } else {
      emit(0x2b, 0x8d); word(cslot)
      emit(0x1b, 0x95); word(cslot + 4)
    }
    if (positive) emit(0x83, 0xc6, 0x01) // add esi, 1
    else emit(0x83, 0xee, 0x01) // sub esi, 1
    branch(overflow, 0x80) // jo
    emit(0x39, 0xfe) // cmp esi, edi
    branch(loop, positive ? 0x8e : 0x8d) // jle/jge
    branch(end)
    label(overflow)
    if (positive) emit(0x83, 0xee, 0x01)
    else emit(0x83, 0xc6, 0x01)
    label(end)
    if (isReal) emit(0xf2, 0x0f, 0x11, 0x03) // movsd [ebx],xmm0
    else { emit(0x89, 0x0b); emit(0x89, 0x53, 0x04) } // mov [ebx],ecx; mov [ebx+4],edx
    emit(0x89, 0xf0); save(ctmp) // save counter value
    emit(0x5f, 0x5e, 0x5b) // pop edi; pop esi; pop ebx
    store(address(s.counter), local(ctmp))
    branch(done)
  }
  let epilogue:Label,result:number
  let debugging = false
  function statements(body:NativeStatement[],loop?:{exit:Label;next:Label}){
    for(const s of body){
      const checkpoint=a.checkpoint()
      switch(s.kind){
        case 'call':case 'runtime':evaluate(s);if(isManaged(s.resultType))invoke('release',temp());break
        case 'invalidSwap':crt('puts',literal(s.location+'：整数不包含本地暂存的文本引用'));branch(bad);break
        case 'runtimeError':crt('puts',literal(s.message));branch(bad);break
        case 'store':{
          const fill = matchRefill(s)
          if (fill) {
            const count = temp(value(fill.size))
            invoke('refill', variable(s.target), count, fill.byte)
            save(locals + 4 * s.target.slot)
            break
          }
          const update=matchWideUpdate(s)
          if(update)emitWideUpdate(update)
          else if(s.target.addressedWide&&s.value.kind!=='literal')invoke(s.target.single?'storeSingle':'storeWide',address(s.target),value(s.value))
          else if (s.target.type === 'int' && !s.target.indirect && s.target.storage === 'local' && (s.target.integerBytes ?? 4) === 4) {
            save(locals + 4 * s.target.slot, value(s.value))
          } else put(s.target,address(s.target),value(storedValue(s.target,s.value)))
          break
        }
        case 'storeElement':{
          if (s.target.array.length && s.target.array.type === 'int') {
            fixedElement(s.target)
            put(s.target.array, temp(), value(s.value))
            break
          }
          const update=matchWideElementUpdate(s)
          if(update)emitWideElementUpdate(update)
          else emitStoreElementGeneric(s)
          break
        }
        case 'defaultReference':{
          const skip=Symbol()
          test(variable(s.omitted),skip)
          save(locals+s.slot*4,addr(locals+s.fallback*4));label(skip);break
        }
        case 'clear':crt('memset',addr(locals+s.slot*4),0,s.bytes);break
        case 'moveInts':{
          const done=Symbol(), n=temp(value(s.count))
          test(n,done)
          const span=(arr:NativeArray,offset:NativeValue)=>{
            const base=arr.length?address(arr):field(address(arr))
            return temp(add(base,mul(value(offset),4)))
          }
          const dst=span(s.dest,s.to),src=span(s.source,s.from)
          if(s.direction==='left'){
            // Deletion moves toward lower addresses. Read a complete cache line
            // before writing, then copy the remaining 0..15 cells individually.
            const blocks=Symbol(),tail=Symbol(),cell=Symbol()
            load(n);emit(0x89,0xc1)
            load(src);emit(0x89,0xc2)
            load(dst)
            label(blocks)
            emit(0x83,0xf9,16);branch(tail,0x82)
            for(let i=0;i<4;i++)emit(0xf3,0x0f,0x6f,0x42+i*8,i*16)
            for(let i=0;i<4;i++)emit(0xf3,0x0f,0x7f,0x40+i*8,i*16)
            emit(0x83,0xc2,64,0x83,0xc0,64,0x83,0xe9,16)
            branch(blocks)
            label(tail)
            emit(0x85,0xc9);branch(done,0x84)
            label(cell)
            emit(0x66,0x0f,0x6e,0x02,0x66,0x0f,0x7e,0x00)
            emit(0x83,0xc2,4,0x83,0xc0,4,0x49);branch(cell,0x85)
          }else api('ucrtbase.dll','memmove',[dst,src,mul(n,4)],true)
          label(done);break
        }
        case 'resize':{
          const p=array(s.array)
          invoke('resize',p,temp(value(s.count)),temp(value(s.preserve)),width(s.array))
          store(p,s.width?variable(s.width):0,16)
          store(p,s.depth?variable(s.depth):0,20)
          break
        }
        case 'append':{
          // Evaluate before changing the descriptor, including self references.
          const values = s.values.map(v => temp(value(storedValue(s.array, v.value))))
          const p = array(s.array), n = temp(field(p, 4))
          const grow = Symbol(), ready = Symbol()
          p()
          emit(0x83, 0x78, 12, 0); branch(grow, 0x85) // borrowed
          emit(0x8b, 0x48, 4, 0x81, 0xc1); a.word(values.length)
          emit(0x3b, 0x48, 8); branch(grow, 0x8f) // signed: includes fixed capacity -1
          emit(0x89, 0x48, 4)
          branch(ready)
          label(grow)
          invoke('resize', p, plus(n, values.length), 1, width(s.array))
          label(ready)
          const tail = temp(add(field(p), mul(n, 4)))
          values.forEach((v, i) => store(tail, v, i * 4))
          break
        }
        case 'trace':{
          if (s.probe) {
            const limit = global(s.probe.limit.slot)
            const point = s.probe
            const { node, tick } = point.layout
            const pos = locals + node.slot * 4, current = reserve()
            emitDebugProbe(point, {
              position: text => save(pos + 8, literal(text)),
              frames: () => {
                const loop = Symbol(), done = Symbol()
                save(current, addr(pos))
                label(loop)
                test(local(current), done)
                crt('printf', literal('%s'), field(local(current), 8))
                save(current, field(local(current)))
                branch(loop)
                label(done)
              },
              pause: target => {
                const skip = Symbol()
                kernel('GetTickCount')
                const now = temp()
                cmp(now, field(global(tick.slot))); branch(skip, 0x84)
                store(global(tick.slot), now)
                crt('_wgetenv', literal('YCIDE_PAUSE_FILE', 'utf16le'))
                const path = temp()
                test(path, skip)
                crt('_waccess', path, 0)
                emit(0x85, 0xc0); branch(target, 0x84)
                label(skip)
              },
              wide: false, emit, jump: branch, mark: label,
              loadLimit: () => load(field(limit)),
              saveLimit: () => store(limit, () => {}),
              print: format => crt('printf', literal(format)),
              readCommand: () => { crt('fflush', 0); api('yc-debug-v1.dll', 'yc_inspect', [addr(pos)], true) },
            })
            break
          }
          const values=s.values.map(v=>temp(value(v.value)))
          crt('printf',literal(s.prefix ?? '* '))
          s.values.forEach(({type},i)=>{
            if(i)crt('printf',literal('  '))
            const v=values[i]
            if(type==='bool')crt('printf',literal('%s'),expr('booleanText',v))
            else if(type==='text'){
              const skip=Symbol()
              test(v,skip)
              if (s.prefix) {
                crt('strcspn', v, literal('\r\n'))
                crt('printf', literal('%.*s'), temp(), v)
              } else crt('printf',literal('%s'),v)
              label(skip)
            }else if(type==='long'||type==='real'){
              const p=temp(expr('wideNumber',v))
              crt('printf',literal(type==='long'?'%I64d':'%.15g'),field(p),field(p,4))
            }else crt('printf',literal('%d'),v)
            if(isManaged(type))invoke('release',v)
          })
          crt('putchar',10);crt('fflush',0);break
        }
        case 'inlineBytes': {
          const base = s.x86RecordBase
          if (base) {
            // 探针之后才装载基址，保留 EAX、ESP 和标志位。
            if (base.storage === 'local') {
              emit(0x8d,0x9d); word(locals + 4 * base.slot)
            } else global(base.slot,'ebx')()
          }
          for (const byte of s.bytes) emit(byte)
          break
        }
        case 'return':save(result,value(s.value));branch(epilogue);break
        case 'if':{
          const no=Symbol(),done=Symbol()
          const swap = !debugging && checkedSwap(s)
          if (swap) {
            fixedElement(swap.left)
            const left = temp()
            fixedElement(swap.right)
            emit(0x89,0xc1) // ECX = right address
            load(left)
            emit(0x8b,0x10,0x3b,0x11) // EDX = left value, compare right
            branch(no,swap.skip)
            emit(0x89,0x95); word(locals + 4 * swap.tmp.slot)
            emit(0x8b,0x11,0x89,0x10,0x8b,0x95); word(locals + 4 * swap.tmp.slot)
            emit(0x89,0x11)
            statements(s.yes.slice(3),loop)
          } else {
            conditional(s.condition,no)
            statements(s.yes,loop)
          }
          if (s.no.length) branch(done)
          label(no);statements(s.no,loop);label(done);break
        }
        case 'break':case 'continue':
          if(!loop)throw Error('循环外的跳转')
          branch(s.kind==='break'?loop.exit:loop.next);break
        case 'while':case 'do':{
          const exit=Symbol(),next=Symbol(),start=Symbol()
          if (emitReduction(s, {
            x86: true, emit, int32: a.word, mark: label, afterSlow: exit,
            relative: (target, opcode, condition) => branch(target, opcode === 0xe9 ? undefined : condition),
            variableOperand(slot, opcode, ecx) {
              emit(opcode, ecx ? 0x8d : 0x85)
              a.word(locals + slot.slot * 4)
            },
            constant(bits, reg) {
              literal(bits, 'latin1')()
              emit(0xf2, 0x0f, 0x10, reg * 8)
            },
            spill(target, reg) {
              const offset = reserve(2)
              emit(0xf2, 0x0f, 0x11, 0x85 + reg * 8)
              a.word(offset)
              return () => put(target, address(target), expr('bytes', addr(offset), 8))
            },
          })) break
          if(s.kind==='while')branch(next)
          label(start);statements(s.body,{exit,next});label(next)
          conditional(s.condition, start, true); label(exit); break
        }
        case 'for':{
          const lowered = !debugging && lowerCountedLoop(s)
          if (lowered) {
            const fallback = () => statements(lowered)
            if (!emitLinearLoop(s, {
              x86:true,emit,int32:word,mark:label,
              relative:(target,op,cc)=>branch(target,op===0xe9?undefined:cc),
              variableOperand(slot,op){emit(op,0x85);word(locals+4*slot.slot)},
            },fallback)) fallback()
            break
          }
          const exit=Symbol(),next=Symbol(),start=Symbol(),descending=Symbol(),enter=Symbol()
          const first=temp(value(s.start)),limit=temp(value(s.limit)),step=temp(value(s.step))
          const counter=variable(s.counter)
          test(step,rt.trap(s.location+'：递增值不能为 0'));store(address(s.counter),first)
          const update=forWideUpdate(s)
          let fastDone:Label|undefined
          if(update){
            const fallback=Symbol()
            fastDone=Symbol()
            emitForWideUpdate(s,update,fallback,fastDone,limit)
            label(fallback)
          }
          label(start);cmp(step,0);branch(descending,0x8c)
          cmp(counter,limit);branch(exit,0x8f);branch(enter)
          label(descending);cmp(counter,limit);branch(exit,0x8c);label(enter)
          if(s.record)store(address(s.record),counter)
          statements(s.body,{exit,next});label(next)
          add(counter,step)();branch(exit,0x80);store(address(s.counter),temp())
          branch(start);label(exit)
          if(fastDone)label(fastDone)
          break
        }
        case 'setText':{
          const v=temp(s.text.kind==='managed'?value(s.text.value):formatted(s.text.expression)),w=temp(expr('wide',v))
          user('SetWindowTextW',widget(s.control),w)
          crt('free',w);invoke('release',v);break
        }
        case 'setProgress':user('SendMessageW',widget(s.control),0x402,value(s.value),0);break
      }
      a.reset(checkpoint)
    }
  }
  function drop(s:NativeSlot) {
    if(s.indirect)return
    if(s.length===0)invoke('resize',address(s),0,0,width(s))
    else if(isManaged(s.type)){
      const pos=reserve(),again=Symbol()
      save(pos,s.length??1);label(again)
      save(pos,plus(local(pos),-1))
      invoke('release',field(add(address(s),mul(local(pos),4))))
      test(local(pos),again,true)
    }
  }
  function init(){
    for(const s of program.managedStatics){
      if(s.length===0){
        if(s.initialLength)invoke('resize',address(s),s.initialLength,0,width(s))
        store(address(s),s.initialWidth??0,16)
        store(address(s),s.initialDepth??0,20)
      }else if(s.objectName){
        const type=s.objectName
        const lib=Object.values(adapters).find(l=>l.dll===s.objectDll && Object.prototype.hasOwnProperty.call(l.constructors,type))
        if(!lib)throw Error('缺少对象构造器 '+type)
        const pos=reserve(),again=Symbol()
        save(pos,s.length??1);label(again);save(pos,plus(local(pos),-1))
        bridge(lib.dll,lib.constructors[type],[],[])
        store(add(address(s),mul(local(pos),4)),temp());test(local(pos),again,true)
      }
    }
  }
  const pump=Symbol()
  begin(Symbol('entry'))
  const once=handles+forms.length+1,initializer=Symbol()
  let staticCount=once+Number(dll)
  // 同一字体只创建一次。超级列表框据此决定图标间距、行高和换行位置。
  const listFonts = new Map<string,{slot:Arg, spec:ReturnType<typeof win32ControlFont>}>()
  const controlFonts = new Map<typeof forms[number]['controls'][number],Arg>()
  for (const form of forms) for (const control of form.controls) {
    if (control.adapter?.id !== 'iext' || control.adapter.type !== '超级列表框') continue
    const spec = win32ControlFont(control.font)
    const key = JSON.stringify(spec)
    let font = listFonts.get(key)
    if (!font) {
      font = {slot:global(staticCount++), spec}
      listFonts.set(key,font)
    }
    controlFonts.set(control,field(font.slot))
  }
  function initializeLibraries(){
    for(const name of program.runtimeInitializers??[]){
      api(name,'$initialize',[()=>kernel('GetModuleHandleW',0),1,0])
      if(legacyDatabase(name))initializeSqlite(a,name,callbacks)
    }
    for (const {slot,spec} of listFonts.values()) {
      store(slot,()=>api('GDI32.dll','CreateFontW',[
        spec.height,0,0,0,spec.weight,spec.italic,spec.underline,spec.strikeout,1,0,0,0,0,wide(spec.name)
      ]))
    }
  }
  if(dll){
    // User code and constructors must never execute under the Windows loader lock.
    load(1);end(3)
    begin(initializer);initializeLibraries();api('COMCTL32.dll','InitCommonControls',[]);init()
    if(program.functions.some(f=>f.name===program.entry))call(program.entry,0)
    load(1);end(3)
  }else {
    initializeLibraries()
    api('COMCTL32.dll','InitCommonControls',[])
    api('ole32.dll','OleInitialize',[0])
    for(const dll of new Set(forms.flatMap(f=>f.controls.flatMap(c=>c.adapter&&c.className&&c.adapter.id!=='krnln'?[c.adapter.dll]:[]))))
      api(dll,'yc_register',[()=>kernel('GetModuleHandleW',0)],true)
    init()
    if(program.window&&!program.window.loadsFromEntry)call('$load:'+program.window.name,0,0,0)
    else call(program.entry,0)
    const status=temp()
    if(forms.length)call(pump,0)
    program.managedStatics.forEach(drop)
    for (const {slot} of listFonts.values()) api('GDI32.dll','DeleteObject',[field(slot)])
    api('ole32.dll','OleUninitialize',[])
    kernel('ExitProcess',forms.length?0:status)
    end()
  }
  if(forms.length){
    begin(pump)
    const msg=addr(reserve(8)),again=Symbol(),next=Symbol(),exit=Symbol()
    label(again);test(live,exit);test(arg(0),next)
    user('IsWindow',arg(0));emit(0x85,0xc0);branch(exit,0x84)
    label(next);user('GetMessageW',msg,0,0,0);emit(0x85,0xc0);branch(exit,0x8e)
    user('TranslateMessage',msg);user('DispatchMessageW',msg);branch(again)
    label(exit);end()
  }
  forms.forEach((form,index)=>{
    const wndProc=Symbol(),saved=global(handles+index),cls=wide('ycIDE.NativeWindow.'+form.name)
    const prefix='_'+form.name+'_'
    function event(name:string,h:Arg){
      const id=form.handlers?form.handlers.get(name):name
      const fn=program.functions.find(f=>f.name===id)
      if(fn)call(fn.name,h,...Array(fn.parameters.length+fn.parameters.filter(p=>p.optional).length).fill(0))
    }
    begin('$load:'+form.name)
    const created=Symbol(),ready=Symbol()
    test(field(saved),created);user('ShowWindow',field(saved),5);branch(ready)
    label(created)
    const inst=temp(()=>kernel('GetModuleHandleW',0)),wc=addr(reserve(10))
    store(wc,pointer(wndProc),4);store(wc,inst,16);store(wc,()=>user('LoadCursorW',0,32512),24)
    store(wc,16,28);store(wc,cls,36);user('RegisterClassW',wc)
    const style=form.borderless?0x80000000:0xcf0000
    const rect=addr(reserve(4))
    store(rect,form.width,8);store(rect,form.height,12)
    const menus=new Map<number,string>()
    function appendMenu(parent:Arg,item:NativeMenuItem){
      if(item.hidden)return
      const id=40000+menus.size
      menus.set(id,'_'+item.name+'_被选择')
      const popup=item.children.length?temp(()=>user('CreatePopupMenu')):undefined
      if(popup)for(const child of item.children)appendMenu(popup,child)
      user('AppendMenuW',parent,item.flags|(popup?16:0),popup??id,wide(item.caption))
    }
    const menu=form.menu?.some(item=>!item.hidden)?temp(()=>user('CreateMenu')):0
    for(const item of form.menu??[])appendMenu(menu,item)
    user('AdjustWindowRect',rect,style,Number(!!menu))
    const width = rt.sub(field(rect,8),field(rect))
    const height = rt.sub(field(rect,12),field(rect,4))
    const center = (axis:number, size:Arg) => temp(() => {
      load(rt.sub(() => user('GetSystemMetrics',axis),size))
      emit(0xd1,0xf8) // sar eax, 1
    })
    const x = form.placement === 'center' ? center(0,width) : form.placement?.x ?? 0x80000000
    const y = form.placement === 'center' ? center(1,height) : form.placement?.y ?? 0x80000000
    user('CreateWindowExW',0,cls,wide(form.title),style,x,y,width,height,arg(0),menu,inst,0)
    const h=temp();test(h,bad);store(live,plus(field(live),1))
    form.controls.forEach((c,i)=>{
      if(!c.className)return
      const style=0x40000000|(c.adapter?.style??0)|(c.visible?0x10000000:0)|(c.disabled?0x08000000:0)|
        (c.className==='EDIT'?(c.multiline?0xa11044:0x810080):c.className==='BUTTON'?(c.buttonStyle??0)|0x10000:c.align===2?2:c.align===1?1:0)
      user('CreateWindowExW',c.progress?.exStyle??0,wide(c.className),wide(c.text),style|(c.progress?.style??0),c.x,c.y,c.width,c.height+(c.className==='COMBOBOX'?160:0),h,i+1,inst,0)
      const child=temp();test(child,bad)
      user('SendMessageW',child,48,controlFonts.get(c) ?? (()=>api('GDI32.dll','GetStockObject',[17])),0)
      if(c.checked)user('SendMessageW',child,241,1,0)
      for(const [key,v] of c.initialProps??[])user('SendMessageW',child,0x8001,key,v)
    })
    store(saved,h)
    if(!index&&!form.loadsFromEntry&&program.functions.some(f=>f.name===program.entry))call(program.entry,h)
    event(prefix+'创建完毕',h)
    user('ShowWindow',h,5)
    test(arg(1),ready);user('EnableWindow',arg(0),0);call(pump,h);user('EnableWindow',arg(0),1);user('SetActiveWindow',arg(0))
    label(ready);load(1);end()
    begin(wndProc)
    const def=Symbol(),finish=Symbol()
    cmp(arg(0),field(saved));branch(def,0x85)
    const closing=prefix+'可否被关闭'
    if(form.handlers?.has(closing)??program.functions.some(f=>f.name===closing)){
      const next=Symbol()
      cmp(arg(1),16);branch(next,0x85)
      event(closing,arg(0))
      emit(0x85,0xc0);branch(finish,0x84)
      label(next)
    }
    for(const [msg,name] of [[5,'尺寸被改变'],[16,'将被销毁']] as const){
      const skip=Symbol()
      cmp(arg(1),msg);branch(skip,0x85);event(prefix+name,arg(0));branch(def);label(skip)
    }
    const command=Symbol()
    cmp(arg(1),2);branch(command,0x85)
    store(saved,0);store(live,plus(field(live),-1));test(field(live),def,true)
    if(!dll)user('PostQuitMessage',0)
    branch(def)
    label(command);cmp(arg(1),273);branch(def,0x85)
    for(const [id,name] of menus){
      const skip=Symbol()
      cmp(arg(2),id);branch(skip,0x85);event(name,arg(0));branch(finish);label(skip)
    }
    form.controls.forEach((c,i)=>{
      for(const [id,name] of [[0,'被单击'],[0x300,'内容被改变'],[1,'列表项被选择']] as const){
        const skip=Symbol()
        cmp(arg(2),id*65536+i+1);branch(skip,0x85);event('_'+c.name+'_'+name,arg(0));branch(finish);label(skip)
      }
    })
    label(finish);load(0)
    const ret=Symbol()
    branch(ret);label(def);user('DefWindowProcW',arg(0),arg(1),arg(2),arg(3))
    label(ret);end(4)
  })
  for(const fn of program.functions){
    label(fn.name)
    emitBaseCase(fn, true, emit, a.word)
    begin(Symbol())
    locals=reserve(fn.localCount)
    result=reserve();epilogue=Symbol()
    // 仅在使用记录基址的子程序保存一次，连续置入的指令可沿用寄存器。
    const savedEbx = fn.preserveX86Ebx ? reserve() : undefined
    if (savedEbx !== undefined) { emit(0x89,0x9d); word(savedEbx) }
    let pos=locals
    fn.parameters.forEach((p,i)=>{
      save(pos,arg(i+1))
      pos+=p.procedure||p.byRef||p.array||isManaged(p.type)?8:4
    })
    fn.parameters.filter(p=>p.optional).forEach((_,i)=>save(pos+i*4,arg(1+fn.parameters.length+i)))
    const debug = fn.debugLayout
    debugging = !!debug
    if (debug) {
      const pos = locals + debug.node.slot * 4
      save(pos, field(global(debug.top.slot)))
      save(pos + 8, literal(''))
      // Keep property bridges in the import table even when only the debugger uses them.
      for (const dll of new Set(debug.slots.map(s => s.bridge))) if (dll) a.symbol(dll, 'yc_invoke')
      debug.slots.forEach(({ tag, source }, i) => {
        save(pos + 16 + i * 16, literal(tag))
        save(pos + 24 + i * 16, source ? address(source) : addr(8))
      })
      save(pos + 16 + debug.slots.length * 16, 0)
      store(global(debug.top.slot), addr(pos))
    }
    if (!fn.finalizers?.length && emitRegisterLoop(fn.body, {
      x86: true, emit, int32: a.word, mark: label,
      relative: (target, opcode, condition) => branch(target, opcode === 0xe9 ? undefined : condition),
      variableOperand(slot, opcode, ecx) {
        emit(opcode, ecx ? 0x8d : 0x85)
        a.word(locals + slot.slot * 4)
      }
    }, emitImmediate)) save(result)
    else statements(fn.body)
    label(epilogue);statements(fn.finalizers??[]);fn.managedLocals.forEach(drop)
    if (debug) store(global(debug.top.slot), local(locals + debug.node.slot * 4))
    if (savedEbx !== undefined) { emit(0x8b,0x9d); word(savedEbx) }
    local(result)();end(0, fn.initializedScalarFrame)
    // Win32 回调使用 stdcall，内部子程序另有首个隐藏 HWND，且长整数按装箱值传递。
    if ((exports && fn.exported) || fn.callbackEntry) {
      if (exports && fn.exported) exports.push({name:fn.exportName??fn.name,offset:a.position()})
      begin(fn.callbackEntry?.symbol ?? Symbol())
      if (exports) {
        kernel('InitOnceExecuteOnce',global(once),pointer(initializer),0,0)
        emit(0x85,0xc0);branch(bad,0x84)
      }
      let actual=0,self=0
      const values=fn.parameters.map(p=>{
        if(p.name.startsWith('$self.')){
          if(!self)actual++
          return plus(arg(0),self++*4)
        }
        if(p.array||p.optional||p.recordName||p.generic||p.type==='object'||p.type==='bytes'||(p.byRef&&isManaged(p.type)))
          throw Error(fn.location+' DLL 导出不支持此参数 '+p.name)
        const index=actual++
        if(p.type==='text'){
          const w=temp(expr(self?'gbkWide':'ansiWide',arg(index)))
          const s=temp(expr('fromWide',w));crt('free',w);return s
        }
        if(p.type==='long'||p.type==='real'){
          actual++
          return temp(expr('bytes',addr(8+index*4),8))
        }
        return arg(index)
      })
      call(fn.name,fn.callbackEntry?.form ? handle(fn.callbackEntry.form) : 0,...values)
      if(fn.resultType==='text'){
        const v=temp(),w=temp(expr('wide',v)),s=temp(expr(self?'gbk':'ansi',w))
        const last=global(staticCount++)
        crt('free',w);invoke('release',v);invoke('release',field(last));store(last,s);s()
      }else if(fn.resultType==='real'||fn.resultType==='long'){
        const v=temp(),p=temp(expr('wideNumber',v)),buf=reserve(2)
        save(buf,field(p));save(buf+4,field(p,4));invoke('release',v)
        if(fn.resultType==='real'){emit(0xdd,0x85);a.word(buf)}
        else{emit(0x8b,0x95);a.word(buf+4);local(buf)()}
      }else if(isManaged(fn.resultType))throw Error(fn.location+' DLL 不能直接返回托管对象')
      end(exports && fn.exported && !actual && fn.name==='TerminateExtension' ? 1 : actual)
    }
  }
  callbacks.forEach(f=>f());rt.finish()
  const image={...a.finish(),exports,staticBytes:4*staticCount,subsystem:forms.length?2:3}
  linkProjectCoff(image,projectDir,coff)
  return image
}
