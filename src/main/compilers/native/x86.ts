import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import index32 from '../../../../resources/native/x86/static.json'
import index64 from '../../../../resources/native/static.json'
import type { BuildTarget } from '../../../shared/buildTargets'
import { prepareI386, readStatic } from './staticCoff'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { adapters, type Library } from './bridge'
import { storedValue, isManaged, slotCount, type NativeProgram, type NativeValue, type NativeStatement, type NativeSlot, type NativeArray, type NativeElement, type RuntimeCall, type NativeMenuItem } from './ir'
import { cEntrySource, dllExports } from './dllExports'
import { importNameBytes, manifestXml } from './pe'
import { runtime32 } from './runtime32'

// Command metadata is identical across target architectures. These two libraries
// use source implementations in the Zig backend and have no dynamic native adapter.
export function staticAdapters(): Record<string, Library> {
  const result: Record<string, Library> = {}
  for (const [dll, spec] of Object.entries(index64)) {
    if ('definition' in spec) {
      const id = dll.slice(3, -7)
      result[id] = { ...spec.definition, dll, sha256: spec.sha256 } as Library
    }
  }
  return result
}

// The assembler backend remains independent. i686 lowers the same typed IR
// through the bundled Zig C toolchain. No source identifiers enter C syntax.
function wide(s:string) {
  return '((const wchar_t[]){'+s.split('').map(c=>c.charCodeAt(0)).concat(0).join(',')+'})'
}
export function encodeX86(p:NativeProgram, roots:string[], check:boolean, dll=false, x86=true, projectDir='', target?: BuildTarget) {
  const staticIndex: Record<string,{file:string;symbol:string;register?:string;libs:string[];sha256:string}>=x86?index32:index64
  const staticParts = new Map<string,Buffer>()
  const systemLibs = new Set<string>()
  const windowSubsystem = target ? target.outputType==='WindowsApp' : !!p.window
  const linkFiles=new Set<string>()
  let linkIndex=0
  const dlls=new Map<string,number>()
  function lib(name:string){
    if(!/^[\w.-]+\.dll$/i.test(name))throw Error('无效的运行库名称')
    if(!dlls.has(name))dlls.set(name,dlls.size)
    return 'lib'+dlls.get(name)
  }
  const forms=p.window?[p.window,...p.window.secondary??[]]:[]
  const form=(name:string)=> {
    const i=forms.findIndex(f=>f.name===name)
    if(i<0)throw Error('未知窗口 '+name)
    return i
  }
  const ids=new Map(p.functions.map((f,i)=>[f.name,'fn'+i]))
  for (const fn of p.functions) if (fn.callbackEntry) ids.set(fn.callbackEntry.symbol, 'entry_' + ids.get(fn.name))
  const symbol=(name:string)=>{
    const id=ids.get(name)
    if(!id)throw Error('找不到子程序 '+name)
    return id
  }
  const address=(s:NativeSlot)=>s.indirect?'(('+(!isManaged(s.type)&&s.length===undefined?'int':'W')+'*)'+base(s)+'['+s.slot+'])':'('+base(s)+'+'+s.slot+')'
  const base=(s:NativeSlot)=>s.storage==='static'?'g':'l'
  const array=(a:NativeArray)=>a.length?'(&(Arr){'+address(a)+','+a.length+',-1,0,'+(a.columns||0)+','+(a.depth||0)+'})':'((Arr*)'+address(a)+')'
  const elem=(e:NativeElement):string=>'('+(isManaged(e.array.type)?'W':'int')+'*)element('+array(e.array)+','+value(e.index)+','+slotCount(e.array.type)+')'
  const owned=(s:NativeSlot,v:string)=>isManaged(s.type)?'retain('+v+')':v
  const put=(s:NativeSlot,to:string,v:string)=>{
    const cast=s.integerBytes===1?'(unsigned char)':s.integerBytes===2?'(short)':''
    return isManaged(s.type)?'assign('+to+','+v+');':'*'+to+'='+cast+'('+v+');'
  }
  function foreign(c:RuntimeCall,args:string[]){
    const dll=c.dll!
    const unicode=dll.entry.endsWith('W')
    const types:string[]=[],values:string[]=[],setup:string[]=[],cleanup:string[]=[]
    for(const [i,arg] of c.args.entries()){
      const v='v'+i,buf='b'+i
      const rec=c.dllRecords?.get(i)
      if(rec?.instance){
        setup.push('W '+buf+'['+rec.fields.length+'];')
        rec.fields.forEach(({slot},j)=>{
          setup.push(buf+'['+j+']=*'+address(slot)+';')
          cleanup.push('*'+address(slot)+'='+buf+'['+j+'];')
        })
        types.push('W*');values.push(buf);continue
      }
      if(rec){
        setup.push('_Alignas(8) unsigned char '+buf+'['+rec.size+']={0};')
        for(const f of rec.fields){
          const addr=address(f.slot)
          if (f.slot.type === 'text') {
            const ptr = '*(void**)('+buf+'+'+f.offset+')'
            setup.push(ptr+'=len(*'+addr+')?dllString(*'+addr+',1):NULL;')
            cleanup.push('free('+ptr+');')
            continue
          }
          if(f.slot.type==='real'){
            // Fixed arrays use contiguous W entries in runtime32, including managed reals.
            const data=address(rec.fields[0].slot)
            const cell='('+data+'+'+(f.offset/f.width)+')'
            const item='*('+(f.width===4?'float':'double')+'*)('+buf+'+'+f.offset+')'
            setup.push(item+'=real(*'+cell+');')
            cleanup.push('assign('+cell+',num('+item+'));')
            continue
          }
          const t=f.width===8?'long long':f.width===4?'int':f.width===2?'short':'unsigned char'
          const ptr='*('+t+'*)('+buf+'+'+f.offset+')'
          setup.push(ptr+'='+(f.width===8?'integer(*'+addr+')':'*'+addr)+';')
          cleanup.push(f.width===8?'assign('+addr+',lng('+ptr+'));':'*'+addr+'='+ptr+';')
        }
        types.push('void*');values.push(buf);continue
      }
      setup.push('W '+v+'='+args[i]+';')
      const ref=arg.value.kind==='address'
      const from=ref?'(*(W*)'+v+')':v
      if(arg.value.kind==='arrayPointer'){
        types.push('void*');values.push('((Arr*)'+v+')->data');continue
      }
      if(arg.type==='bytes'&&ref&&c.byteBuffer==='output'){
        setup.push('W '+buf+'=bytes((void*)'+from+',len('+from+'));')
        types.push('void*');values.push('(void*)'+buf)
        cleanup.push('assign((W*)'+v+','+buf+');')
      }else if(arg.type==='text'){
        setup.push('void*'+buf+'=dllString('+from+','+Number(unicode)+');')
        types.push('void*');values.push(buf)
        if(ref)cleanup.push('assign((W*)'+v+',readString('+buf+','+Number(unicode)+'));')
        cleanup.push('free('+buf+');')
      }else if(arg.type==='long'||arg.type==='real'){
        const t=arg.type==='long'?'long long':dll.params[i].type==='小数型'?'float':'double'
        setup.push(t+' '+buf+'='+(arg.type==='long'?'integer':'real')+'('+from+');')
        types.push(t+(ref?'*':''));values.push((ref?'&':'')+buf)
        if(ref)cleanup.push('assign((W*)'+v+','+(arg.type==='long'?'lng':'num')+'('+buf+'));')
      }else{
        types.push('W');values.push(v)
      }
      if(!ref&&isManaged(arg.type))cleanup.push('release((void*)'+v+');')
    }
    if(c.byteBuffer)setup.push('if((unsigned)v2>(unsigned)len('+(c.byteBuffer==='input'?'v1':'b1')+'))bad();')
    const type=c.resultType==='long'?'long long':c.resultType==='real'?dll.result==='小数型'?'float':'double':dll.result==='字节型'?'unsigned char':dll.result==='短整数型'?'short':'W'
    const result=c.resultType==='text'?'readString((void*)ret,'+Number(unicode)+')':c.resultType==='real'?'num(ret)':c.resultType==='long'?'lng(ret)':c.resultType==='bool'?'!!ret':'ret'
    if(dll.staticFiles){
      if(!x86)throw Error('静态库要求 x86 目标')
      if(dll.dll.toLowerCase()==='user32.lib'){
        const out=c.args[0].value
        if(out.kind!=='load')throw Error('wsprintf 需要可写缓冲区')
        return '({'+setup.join('')+'char formatted[1024];int ret=snprintf(formatted,sizeof(formatted),(char*)b1,b2?b2:"",v3);if(ret<0||ret>=1024)bad();assign('+address(out.source)+',readString(formatted,0));'+cleanup.join('')+'ret;})'
      }
      dll.staticFiles.forEach(file=>linkFiles.add(file))
      const cdecl=dll.entry.startsWith('@'),symbol=cdecl?dll.entry.slice(1):dll.entry
      if(!/^[\w?$@]+$/.test(symbol))throw Error('静态库符号无效')
      const fn='ycStatic'+linkIndex++
      const decl='extern '+(dll.result?type:'void')+' '+(cdecl?'__cdecl':'__stdcall')+' '+fn+'('+(types.join(',')||'void')+') __asm__("'+symbol+'");'
      const invoke=fn+'('+values.join(',')+')'
      return '({'+setup.join('')+decl+type+' ret='+(dll.result?invoke:'('+invoke+',0)')+';W returned='+result+';'+cleanup.join('')+'returned;})'
    }
    const entry=importNameBytes(dll.entry).join(',')
    return '({'+setup.join('')+'static FARPROC proc;if(!proc){HMODULE mod=LoadLibraryW('+wide(dll.dll)+');if(!mod)bad();proc=GetProcAddress(mod,(char[]){'+entry+',0});if(!proc)bad();}'+type+' ret=(('+type+'(WINAPI*)('+(types.join(',')||'void')+'))proc)('+values.join(',')+');W returned='+result+';'+cleanup.join('')+'returned;})'
  }
  function runtime(c:RuntimeCall):string {
    if(c.scan){
      const {begin,next,condition,accept}=c.scan
      return '({for(W more='+runtime(begin)+';more;more='+runtime(next)+'){if('+value(condition)+')'+runtime(accept)+';}'+runtime({...c,scan:undefined})+';})'
    }
    if (target?.staticLink && c.operation.startsWith('iconv')) {
      const op = ['iconvConvert','iconvOpen','iconvRun','iconvClose'].indexOf(c.operation)
      if (op < 0) throw Error('未知编码转换操作')
      return runtime({...c, operation:'bridge', bridge:{dll:'yc-iconv-v1.dll', op:op+1, tags:[]}})
    }
    const args=c.args.map(a=>value(a.value))
    const [a,b,d]=args
    const op=c.operation
    if(op==='dll')return foreign(c,args)
    if(op==='bridge'){
      const br=c.bridge!
      if (target?.staticLink && ((br.dll===adapters.krnln.dll && adapters.krnln.methods.some(m=>m.coreHost&&m.op===br.op)) ||
          (br.dll===adapters.dp1.dll && adapters.dp1.methods.some(m=>m.op===br.op && ['数字签名','签名验证'].includes(m.name)))))
        throw Error('该命令依赖核心库兼容进程，请使用普通编译')
      if(args.length>32)throw Error('x86 支持库参数过多')
      const mask=c.args.reduce((m,x,i)=>isManaged(x.type)&&!['arrayPointer','address','widget','callback'].includes(x.value.kind)?m|(1<<i):m,0)
      const fill=args.map((v,i)=>'av['+i+']=(Arg){(W)('+v+'),'+(br.tags[i]??0)+',0};').join('')
      return '({Arg av['+Math.max(1,args.length)+'];'+fill+'invoke('+lib(br.dll)+','+br.op+','+args.length+',av,'+(mask>>>0)+'u);})'
    }
    if(op==='exitProcess')return '(ExitProcess('+(a||0)+'),0)'
    if(op==='closeForm')return 'PostMessageW((HWND)'+a+',WM_CLOSE,0,0)'
    if(op==='directory')return 'directory()'
    if(op==='tick')return '((W)GetTickCount())'
    const file=['exists','removeFile','readFile','writeFile'].indexOf(op)
    const expr:Record<string,string>={
      concat:'cat(x,y)',equal:'(len(x)==len(y)&&(!len(x)||!memcmp((void*)x,(void*)y,len(x))))',
      byteLength:'len(x)',length:'({wchar_t*s=wide(x);W n=wcslen(s);free(s);n;})',
      blank:'(W)mem(x)',integerBytes:'bytes(&x,4)',decode:'decode(x)',
      integerText:'format(x,0)',booleanText:'str(x?"真":"假")',wideText:'format(y?(long double)real(x):(long double)integer(x),y)',
      roundSingle:'num((float)real(x))',narrowInt:'(y?(W)real(x):(W)integer(x))',toReal:'num(x)',toLong:'lng(x)',longToReal:'num(integer(x))',realToLong:'lng(real(x))',
      wideCompare:'mathop(x,y,z,t,1)',wideMath:'mathop(x,y,z,t,0)',
      mid:'part(x,y,z,0,0)',right:'part(x,0,y,1,0)',byteMid:'part(x,y,z,0,1)',byteRight:'part(x,0,y,1,1)',
      character:'fromWide((wchar_t[]){x,0})',codePoint:'({wchar_t*s=wide(x);W n=y>0&&y<=wcslen(s)?s[y-1]:0;free(s);n;})',
      find:'({char*s=x&&y?strstr((char*)x+min(max(z-1,0),len(x)),(char*)y):0;s?(W)(s-(char*)x+1):-1;})',
      byteAt:'(y>0&&y<=len(x)?((unsigned char*)x)[y-1]:0)',
      readByte:'readNumber(x,y,z,1)',readShort:'readNumber(x,y,z,2)',readInt:'readNumber(x,y,z,4)',readLong:'readNumber(x,y,z,8)',textLong:'lng(x?_strtoi64((char*)x,NULL,10):0)',
      xpStyle:'theme(x)',cnConvert:'cnConvert(x,y)',
      matrixSize:'(x*y)',tableIndex:'((x-1)*z+y)'
    }
    const result=file>=0?'fileOp('+file+',x,y)':expr[op]
    if(!result||args.length>4)throw Error('x86 暂不支持运行时操作 '+op)
    return '({W x='+(a||0)+',y='+(b||0)+',z='+(d||0)+',t='+(args[3]||0)+';W out='+result+';'+
      c.args.map((v,i)=>isManaged(v.type)&&v.value.kind!=='address'?'release((void*)'+'xyzt'[i]+');':'').join('')+'out;})'
  }
  function value(v:NativeValue):string{
    switch(v.kind){
      case 'literal':return '('+(v.value|0)+')'
      case 'string':{
        const buf=Buffer.from(v.value,v.binary?'latin1':'utf8')
        return 'bytes((const unsigned char[]){'+(buf.join(',')||0)+'},'+buf.length+')'
      }
      case 'runtime':return runtime(v)
      case 'sequence':return '({'+statements(v.statements)+value(v.result)+';})'
      case 'load':return owned(v.source,'*'+address(v.source))
      case 'element':return owned(v.target.array,'*'+elem(v.target))
      case 'address':{
        const ptr='array' in v.target?elem(v.target):address(v.target)
        return v.initialValue?'({W*dest='+ptr+';*dest='+value(v.initialValue)+';(W)dest;})':'(W)'+ptr
      }
      case 'arrayPointer':{
        const ptr=array(v.array)
        if(v.literal){
          const stride=slotCount(v.array.type)
          return '({Arr*ar='+ptr+';resize(ar,'+v.literal.items.length+',0,'+stride*4+');'+v.literal.items.map((a,i)=>'(('+ (stride===1?'int':'W')+'*)ar->data)['+i+']='+value(a.value)+';').join('')+'(W)ar;})'
        }
        return v.populate?'('+value(v.populate)+',(W)'+ptr+')':'(W)'+ptr
      }
      case 'arrayCount':case 'arrayDepth':case 'arrayWidth':return array(v.array)+'->'+(v.kind==='arrayCount'?'n':v.kind==='arrayDepth'?'depth':'cols')
      case 'widget':return '(W)widget('+(v.form?'forms['+form(v.form)+']':'h')+','+v.control+')'
      case 'control':return 'text(widget(h,'+v.control+'))'
      case 'procedureAddress':return 'lng((long long)(uintptr_t)&'+symbol(v.symbol)+')'
      case 'callback':
        if(v.foreign){
          const cb='foreignCallback'+callbacks.length
          const args=Array.from({length:v.foreign.stackArgs},(_,i)=>'a'+i)
          const hwnd=v.foreign.form?'forms['+form(v.foreign.form)+']':'NULL'
          callbacks.push('static W WINAPI '+cb+'('+(args.map(a=>'W '+a).join(',')||'void')+'){return '+symbol(v.symbol)+'('+[hwnd,...args.slice(0,v.foreign.args)].join(',')+');}\n')
          return '(W)&'+cb
        }
        return v.slot!==undefined?'l['+v.slot+']':'(W)&'+symbol(v.symbol)
      case 'choose':return '('+value(v.condition)+'?'+value(v.yes)+':'+value(v.no)+')'
      case 'select':return '({W sel='+value(v.index)+';'+v.options.map((o,i)=>'sel=='+(i+1)+'?'+value(o)+':').join('')+'({bad();0;});})'
      case 'unary':return '('+v.operator+value(v.operand)+')'
      case 'divide':return 'divide('+value(v.left)+','+value(v.right)+','+Number(v.operator==='%')+')'
      case 'binary':return '('+value(v.left)+' '+v.operator+' '+value(v.right)+')'
      case 'call':{
        const owner=v.ownerHandle?'(HWND)'+value(v.ownerHandle):v.form?'forms['+form(v.form)+']':'h'
        const args=v.args.map(a=>value(a.value))
        if(v.name.startsWith('$load:'))return 'open'+form(v.name.slice(6))+'('+owner+','+(args[0]||0)+','+(args[1]||0)+')'
        const fn=v.callbackSlot!==undefined?'((W(*)(HWND,...))l['+v.callbackSlot+'])':symbol(v.name)
        return '({'+statements(v.prepareRow??[])+args.map((s,i)=>'W arg'+i+'='+s+';').join('')+'W rv='+fn+'('+owner+args.map((_,i)=>',arg'+i).join('')+');'+statements(v.writeRow??[])+'rv;})'
      }
    }
  }
  function realExpr(e:import('./ir').RealExpression):string {
    switch(e.kind){
      case 'constant':return String(e.value)
      case 'integer':return '(double)('+value(e.value)+')'
      case 'parse':return '({W p=text(widget(h,'+e.control+'));double n=atof((char*)p);release((void*)p);n;})'
      case 'math':return e.operation+'('+realExpr(e.arg)+')'
      case 'operation':return e.operator==='pow'?'pow('+realExpr(e.left)+','+realExpr(e.right)+')':
        '('+realExpr(e.left)+e.operator+realExpr(e.right)+')'
    }
  }
  function statements(body:NativeStatement[]):string{
    return body.map(s=>{
      switch(s.kind){
        case 'call':case 'runtime':return isManaged(s.resultType)?'release((void*)'+value(s)+');':value(s)+';'
        case 'store':return put(s.target,address(s.target),value(storedValue(s.target,s.value)))
        case 'storeElement':return put(s.target.array,elem(s.target),value(storedValue(s.target.array,s.value)))
        case 'runtimeError':return 'bad();'
        case 'if':return 'if('+value(s.condition)+'){'+statements(s.yes)+'}else{'+statements(s.no)+'}'
        case 'while':return 'while('+value(s.condition)+'){'+statements(s.body)+'}'
        case 'do':return 'do{'+statements(s.body)+'}while('+value(s.condition)+');'
        case 'for':{
          const c='*'+address(s.counter)
          return '{W first='+value(s.start)+',last='+value(s.limit)+',step='+value(s.step)+';if(!step)bad();for('+c+'=first;step>0?'+c+'<=last:'+c+'>=last;'+c+'+=step){'+(s.record?'*'+address(s.record)+'='+c+';':'')+statements(s.body)+'}}'
        }
        case 'break':case 'continue':return s.kind+';'
        case 'inlineBytes': return '__asm__ volatile (".byte '+s.bytes.join(',')+'" ::: "memory", "cc");'
        case 'return':return 'result='+value(s.value)+';goto done;'
        case 'defaultReference':return 'if(*'+address(s.omitted)+')l['+s.slot+']=(W)&l['+s.fallback+'];'
        case 'clear':return 'memset(l+'+s.slot+',0,'+s.bytes+');'
        case 'resize':return '{Arr*ar='+array(s.array)+';resize(ar,'+value(s.count)+','+value(s.preserve)+','+slotCount(s.array.type)*4+');ar->cols='+(s.width?'*'+address(s.width):0)+';ar->depth='+(s.depth?'*'+address(s.depth):0)+';}'
        case 'append':{
          const n=slotCount(s.array.type)
          return '{Arr*ar='+array(s.array)+';int old=ar->n;resize(ar,old+'+s.values.length+',1,'+n*4+');'+s.values.map((a,i)=>'(('+ (n===1?'int':'W')+'*)ar->data)[old+'+i+']='+value(a.value)+';').join('')+'}'
        }
        case 'setText':{
          const content=s.text.kind==='managed'?value(s.text.value):'format('+realExpr(s.text.expression)+',1)'
          return 'setText(widget(h,'+s.control+'),'+content+');'
        }
        case 'setProgress':return 'SendMessageW(widget(h,'+s.control+'),PBM_SETPOS,'+value(s.value)+',0);'
        case 'trace':{
          const evaluate=s.values.map((a,i)=>'W v'+i+'='+value(a.value)+';').join('')
          const prints=s.values.map((a,i)=>{
            const v='v'+i
            const expr=a.type==='text'?'if('+v+')fwrite((void*)'+v+',1,len('+v+'),stdout);':
              a.type==='bool'?'fputs('+v+'?"真":"假",stdout);':a.type==='real'?'printf("%.15g",real('+v+'));':
              a.type==='long'?'printf("%lld",integer('+v+'));':'printf("%d",'+v+');'
            return (i?'fputs("  ",stdout);':'')+expr+(isManaged(a.type)?'release((void*)'+v+');':'')
          }).join('')
          return '{'+evaluate+'fputs("* ",stdout);'+prints+'putchar(10);fflush(stdout);}'
        }
        case 'invalidSwap':throw Error(s.location+' 交换参数错误')
      }
    }).join('\n')
  }
  function drop(s:NativeSlot){
    if(s.indirect)return ''
    if(s.length===0)return 'resize((Arr*)'+address(s)+',0,0,'+slotCount(s.type!)*4+');'
    if(!isManaged(s.type))return ''
    return 'for(int j=0;j<'+(s.length||1)+';j++)release((void*)'+address(s)+'[j]);'
  }
  const callbacks:string[]=[]
  for (const fn of p.functions) if (fn.callbackEntry) {
    const owner = fn.callbackEntry.form
    callbacks.push(cEntrySource(fn, symbol, symbol(fn.callbackEntry.symbol), owner ? 'forms['+form(owner)+']' : 'NULL'))
  }
  let prototypes='',code='',init='',loader=''
  for(const f of p.functions){
    const params=[...f.parameters,...f.parameters.filter(a=>a.optional).map(()=>({type:'bool' as const,byRef:false,array:false,procedure:false}))]
    const sig='static W '+symbol(f.name)+'(HWND h'+params.map((_,i)=>',W a'+i).join('')+')'
    prototypes+=sig+';\n'
    let offset=0
    const setup=params.map((a,i)=>{
      const slot=offset
      offset+=a.procedure||a.byRef||a.array||isManaged(a.type)?2:1
      return 'l['+slot+']=a'+i+';'
    }).join('')
    code+=sig+'{W l['+Math.max(offset,1,f.localCount)+']={0},result=0;'+setup+statements(f.body)+'\ndone:;'+statements(f.finalizers??[])+f.managedLocals.map(drop).join('')+'return result;}\n'
  }
  for(const s of p.managedStatics){
    if(s.length===0){
      if(s.initialLength)init+='resize((Arr*)'+address(s)+','+s.initialLength+',0,'+slotCount(s.type!)*4+');'
    }else if(s.objectName){
      const type=s.objectName
      const adapter=Object.values(adapters).find(a=>a.dll===s.objectDll&&Object.prototype.hasOwnProperty.call(a.constructors,type))
      if(!adapter)throw Error('缺少对象构造器 '+type)
      init+='for(int j=0;j<'+(s.length||1)+';j++)'+address(s)+'[j]='+lib(adapter.dll)+'('+adapter.constructors[type]+',NULL,&hooks);'
    }
  }
  const registered=new Set<string>()
  forms.forEach((w,i)=>{
    const event=(name:string)=>{
      const id=w.handlers?w.handlers.get(name):name
      const fn=p.functions.find(f=>f.name===id)
      if(!fn)return ''
      return symbol(fn.name)+'(h'+',0'.repeat(fn.parameters.length+fn.parameters.filter(p=>p.optional).length)+');'
    }
    let commands='',controls='',menu='',seq=0
    function item(m:NativeMenuItem,parent:string){
      if(m.hidden)return
      const id=40000+seq++,sub='menu'+id
      if(m.children.length){
        menu+='HMENU '+sub+'=CreatePopupMenu();'
        for(const child of m.children)item(child,sub)
      }
      menu+='AppendMenuW('+parent+','+(m.flags|(m.children.length?16:0))+','+(m.children.length?'(UINT_PTR)'+sub:id)+','+wide(m.caption)+');'
      const action=event('_'+m.name+'_被选择')
      if(action)commands+='case '+id+':'+action+'break;'
    }
    for(const m of w.menu??[])item(m,'menu')
    w.controls.forEach((c,k)=>{
      if(!c.className)return
      const id=k+1
      if(c.adapter&&c.adapter.id!=='krnln'){
        registered.add(c.adapter.dll);lib(c.adapter.dll)
      }
      const cls=c.className
      const style=0x40000000|(c.adapter?.style??0)|(c.visible?0x10000000:0)|(c.disabled?0x08000000:0)|
        (cls==='EDIT'?(c.multiline?0xa11044:0x810080):cls==='BUTTON'?(c.buttonStyle??0)|0x10000:c.align===2?2:c.align===1?1:0)
      controls+='{HWND child=CreateWindowExW('+(c.progress?.exStyle??0)+','+wide(cls)+','+wide(c.text)+','+(style|(c.progress?.style??0))+','+[c.x,c.y,c.width,c.height+(cls==='COMBOBOX'?160:0)].map(n=>n|0).join(',')+',h,(HMENU)'+id+',inst,NULL);if(!child){fprintf(stderr,"control '+id+' error %ld\\n",GetLastError());bad();}SendMessageW(child,WM_SETFONT,(WPARAM)GetStockObject(DEFAULT_GUI_FONT),0);'
      if(c.checked)controls+='SendMessageW(child,BM_SETCHECK,BST_CHECKED,0);'
      for(const [key,v] of c.initialProps??[])controls+='SendMessageW(child,0x8001,'+key+','+v+');'
      controls+='}\n'
      const click=event('_'+c.name+'_被单击'),change=event('_'+c.name+'_内容被改变'),select=event('_'+c.name+'_列表项被选择')
      if(click||change||select)commands+='case '+id+':switch(HIWORD(wp)){case 0:'+click+'break;case EN_CHANGE:'+change+'break;case 1:'+select+'break;}break;'
    })
    const prefix='_'+w.name+'_'
    const entry=!i&&!w.loadsFromEntry&&ids.has(p.entry)?symbol(p.entry)+'(h);':''
    const className=wide('ycIDE.NativeWindow.'+w.name)
    const origin=w.placement==='center'
      ? '(GetSystemMetrics(SM_CXSCREEN)-(r.right-r.left))/2,(GetSystemMetrics(SM_CYSCREEN)-(r.bottom-r.top))/2'
      : w.placement ? w.placement.x+','+w.placement.y : 'CW_USEDEFAULT,CW_USEDEFAULT'
    const frameStyle=w.borderless?'WS_POPUP':'WS_OVERLAPPEDWINDOW'
    prototypes+='static W open'+i+'(HWND,int,W);\n'
    code+='static LRESULT CALLBACK proc'+i+'(HWND h,UINT msg,WPARAM wp,LPARAM lp){if(forms['+i+']==h)switch(msg){'+
      'case WM_COMMAND:switch(LOWORD(wp)){'+commands+'}return 0;case WM_SIZE:'+event(prefix+'尺寸被改变')+'break;case WM_CLOSE:'+event(prefix+'将被销毁')+'break;case WM_DESTROY:forms['+i+']=NULL;if(!--live&&!currentModule)PostQuitMessage(0);break;}return DefWindowProcW(h,msg,wp,lp);}\n'+
      'static W open'+i+'(HWND owner,int modal,W parent){if(forms['+i+']){ShowWindow(forms['+i+'],SW_SHOW);return 1;}HINSTANCE inst=currentModule?currentModule:GetModuleHandleW(NULL);WNDCLASSW wc={0};wc.hInstance=inst;wc.hCursor=LoadCursorW(NULL,IDC_ARROW);wc.hbrBackground=(HBRUSH)(COLOR_BTNFACE+1);wc.lpfnWndProc=proc'+i+';wc.lpszClassName='+className+';RegisterClassW(&wc);HMENU menu='+(menu?'CreateMenu()':'NULL')+';'+menu+
      'RECT r={0,0,'+(w.width|0)+','+(w.height|0)+'};AdjustWindowRect(&r,'+frameStyle+',menu!=NULL);HWND h=CreateWindowW(wc.lpszClassName,'+wide(w.title)+','+frameStyle+','+origin+',r.right-r.left,r.bottom-r.top,parent?owner:NULL,menu,inst,NULL);if(!h)bad();live++;'+controls+'forms['+i+']=h;'+entry+event(prefix+'创建完毕')+'ShowWindow(h,SW_SHOW);if(modal){if(owner)EnableWindow(owner,FALSE);pump(h);if(owner){EnableWindow(owner,TRUE);SetActiveWindow(owner);}}return 1;}\n'
  })
  const isLibrary=dll
  let globals='static W g['+Math.max(1,p.staticCount)+'];static HWND forms['+Math.max(1,forms.length)+'];\n'
  for(const [dll,id] of dlls){
    if(target?.staticLink){
      const spec=staticIndex[dll]
      if(!spec || (registered.has(dll) && !spec.register))throw Error('支持库 '+dll+' 未提供静态实现，请使用普通编译')
      const path=roots.map(root=>join(root,x86?'x86':'',spec.file)).find(existsSync)
      if(!path)throw Error('缺少静态运行库 '+spec.file+'，请运行 npm run build:static-runtime 或重新安装 IDE')
      const bytes=readFileSync(path)
      if(createHash('sha256').update(bytes).digest('hex')!==spec.sha256)throw Error('静态运行库校验失败 '+spec.file)
      staticParts.set(spec.symbol,gunzipSync(bytes))
      if (registered.has(dll)) {
        globals += 'extern void '+spec.register+'(HINSTANCE);\n'
        loader += spec.register+'(GetModuleHandleW(NULL));\n'
      }
      for(const lib of spec.libs)systemLibs.add(lib)
      globals+='extern W '+spec.symbol+'(int,Arg*,Hooks*);static Invoke lib'+id+'='+spec.symbol+';\n'
      continue
    }
    globals+='static Invoke lib'+id+';\n'
    loader+='{HMODULE m=module('+wide(dll)+');lib'+id+'=m?(Invoke)GetProcAddress(m,"yc_invoke"):NULL;if(!lib'+id+')return '+(isLibrary?'FALSE':'1')+';'
    if(registered.has(dll))loader+='void(*reg)(HINSTANCE)=(void*)GetProcAddress(m,"yc_register");if(reg)reg(GetModuleHandleW(NULL));'
    loader+='}\n'
  }
  const exports=dll?dllExports(p.functions,symbol):undefined
  const main=dll?'':p.window?(p.window.loadsFromEntry?symbol(p.entry)+'(NULL);':'open0(NULL,0,0);')+'pump(NULL);':'rc='+symbol(p.entry)+'(NULL);'
  // DLL initialization is deferred until the first export, outside the loader lock.
  const dllMain='static INIT_ONCE once=INIT_ONCE_STATIC_INIT;'+
    'BOOL WINAPI DllMain(HINSTANCE h,DWORD why,void* reserved){if(why==DLL_PROCESS_ATTACH)currentModule=h;return TRUE;}'+
    'static BOOL CALLBACK initOnce(PINIT_ONCE o,PVOID a,PVOID *ctx){InitCommonControls();'+
    (x86?'':'HMODULE crt=GetModuleHandleW(L"msvcrt.dll");if(!crt)return FALSE;payloadAlloc=(void*)GetProcAddress(crt,"calloc");payloadFree=(void*)GetProcAddress(crt,"free");if(!payloadAlloc||!payloadFree)return FALSE;')+loader+init+
    (ids.has(p.entry)?symbol(p.entry)+'(NULL);':'')+'return TRUE;}'+
    'static BOOL ensureReady(void){return InitOnceExecuteOnce(&once,initOnce,NULL,NULL);}'
  const source=(dll?'#define YC_DLL\n':'')+runtime32+globals+prototypes+callbacks.join('')+code+(exports?dllMain+exports.source:'int main(void){int rc=0;InitCommonControls();OleInitialize(NULL);'+loader+init+main+p.managedStatics.map(drop).join('')+'OleUninitialize();return rc;}')
  const zig=[...roots.map(root=>resolve(root,'../../compiler/zig/zig.exe')),join(dirname(process.execPath),'compiler/zig/zig.exe'),join(__dirname,'compiler/zig/zig.exe')].find(existsSync)
  if(!zig)throw Error((x86?'x86':'x64')+' 后端需要 compiler/zig/zig.exe')
  const tmp=mkdtempSync(join(tmpdir(),'yc-x86-'))
  try{
    const file=join(tmp,'program.c'),exe=join(tmp,dll?'program.dll':'program.exe')
    const linkInputs=Array.from(linkFiles,(name,i)=>{
      const bytes=readStatic(projectDir,name)
      if(!bytes)throw Error('找不到工程静态库 '+name)
      const path=join(tmp,'static'+i+(name.toLowerCase().endsWith('.lib')?'.lib':'.obj'))
      writeFileSync(path,prepareI386(bytes))
      return path
    })
    for(const [symbol,bytes] of staticParts){
      const path=join(tmp,symbol+'.lib')
      writeFileSync(path,bytes)
      linkInputs.push(path)
    }
    const runtimeFlags=staticParts.size?['-lc++',...Array.from(systemLibs,name=>'-l'+name)]:[]
    writeFileSync(file,source)
    writeFileSync(join(tmp,'app.manifest'),manifestXml(x86?'x86':'amd64'))
    writeFileSync(join(tmp,'app.rc'),(dll?'2':'1')+' 24 "app.manifest"\n')
    execFileSync(zig,['cc','-target',x86?'x86-windows-gnu':'x86_64-windows-gnu','-w','-fwrapv','-O0','-g0',file,...check?['-c','-o','program.obj']:['app.rc',...linkInputs,...runtimeFlags,'-s','-luser32','-lgdi32','-lole32','-lcomctl32',...dll?['-shared']:['-Xlinker','--subsystem','-Xlinker',windowSubsystem?'windows':'console'],'-o',exe]],{cwd:tmp,windowsHide:true,stdio:'pipe'})
    return {image:check?Buffer.alloc(0):exports?exports.finish(readFileSync(exe)):readFileSync(exe),staticLibraries:target?.staticLink?[...dlls.keys()]:[],imports:target?.staticLink?[]:[...dlls.keys()].map(dll=>({dll}))}
  }catch(e){
    throw Error((x86?'x86':'x64')+' 代码生成失败 '+String((e as {stderr?:Buffer}).stderr||e).slice(0,800))
  }finally{rmSync(tmp,{recursive:true,force:true})}
}
