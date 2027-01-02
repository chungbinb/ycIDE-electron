import { blockAbi, managedDescriptor } from '../memoryAbi'
import { emitCpuInfo } from './cpuInfo'
import { emitUtfCount } from './x86Text'
import { trimRange, webViewKey } from './textIntrinsics'
import type { Arg, Assembler32, Label } from './i386Assembler'

// The bridge and generated procedures share a single allocator. A payload is
// preceded by two signed words (reference count, byte length). -1 is immortal.
export function runtimeI386(a:Assembler32, legacyTextPositions = false) {
  const legacyMid = legacyTextPositions
  const {emit,branch,label,cmp,test,begin,end,load,call,save,temp,field,plus,local,arg,addr,reserve,store,crt,kernel,user,literal}=a
  const bad=Symbol('运行时错误')
  const errors=new Map<string,symbol>()
  function trap(message:string) {
    if(!errors.has(message))errors.set(message,Symbol(message))
    return errors.get(message)!
  }
  const names=new Map<string,Label>()
  const name=(key:string)=>{
    if(!names.has(key))names.set(key,Symbol(key))
    return names.get(key)!
  }
  const invoke=(key:string,...args:Arg[])=>call(name(key),...args)
  const expr=(key:string,...args:Arg[])=>()=>invoke(key,...args)
  const [x,y,z,t]=[0,1,2,3].map(arg)
  const len=(p:Arg)=>expr('byteLength',p)
  const add=(v:Arg,w:Arg)=>()=>{a.push(w);load(v);emit(0x59,0x01,0xc8)}
  const sub=(v:Arg,w:Arg)=>()=>{a.push(w);load(v);emit(0x59,0x29,0xc8)}
  const mul=(v:Arg,w:Arg)=>()=>{a.push(w);load(v);emit(0x59,0x0f,0xaf,0xc1)}
  const keep=(f:()=>void)=>{const r=temp();f();r()}
  const alloc=(n:Arg)=>temp(expr('alloc',n))
  function emitFunction(op:string,done:Label){
    const skip=Symbol(),other=Symbol()
    switch(op){
      case 'alloc': {
        cmp(x,0x7fffffff);branch(bad,0x87)
        kernel('HeapAlloc',temp(()=>kernel('GetProcessHeap')),8,plus(x,blockAbi.headerSize+2))
        emit(0x85,0xc0);branch(bad,0x84)
        emit(0xc7,0x00);a.word(blockAbi.magic)
        emit(0xc7,0x40,4);a.word(managedDescriptor)
        emit(0x8b,0x4d,8,0x89,0x48,8,0x83,0xc0,blockAbi.headerSize)
        emit(0xc7,0x40,0xf8,1,0,0,0,0x89,0x48,0xfc)
        break
      }
      case 'byteLength':test(x,done);field(x,-4)();break
      case 'retain':
      case 'release':{
        test(x,done)
        emit(0x83,0x78,0xf8,0xff);branch(done,0x84)
        if(op==='retain'){emit(0xf0,0xff,0x40,0xf8);break}
        emit(0xf0,0xff,0x48,0xf8);branch(done,0x85)
        emit(0x83,0x78,0xfc,0xff);branch(skip,0x85)
        call(field(x),x)
        label(skip);kernel('HeapFree',temp(()=>kernel('GetProcessHeap')),0,plus(x,-blockAbi.headerSize))
        break
      }
      case 'resize': {
        test(x,bad);test(field(x,12),trap('数组成员正被参考，不能改变成员数'),true);cmp(field(x,8),0);branch(trap('定长数组不能改变成员数'),0x8c)
        cmp(y,0x1fffffff);branch(trap('数组成员数超出范围'),0x87)
        const same=reserve(),i=reserve(),n=field(x,4),data=field(x)
        const shrink=Symbol(),release=Symbol(),copy=Symbol()
        test(z,shrink)
        cmp(n,y);branch(skip,0x8f);save(same,n);branch(shrink)
        label(skip);save(same,y)
        label(shrink);cmp(t,8);branch(copy,0x85)
        save(i,local(same));label(release)
        cmp(local(i),n);branch(copy,0x8d)
        invoke('release',field(add(data,mul(local(i),4))))
        save(i,plus(local(i),1));branch(release)
        label(copy)
        // PE32 stores both integers and managed pointers in four-byte cells.
        // Retain spare capacity on shrink, but release storage when cleared.
        const capacity = field(x, 8), nonempty = Symbol(), ready = Symbol()
        test(y, nonempty, true)
        crt('free', data)
        store(x, 0); store(x, 0, 4); store(x, 0, 8)
        branch(done)
        label(nonempty)
        cmp(capacity, y); branch(ready, 0x83)
        capacity()
        emit(0x8d, 0x44, 0x00, 4, 0xb9); a.word(0x1fffffff)
        emit(0x39, 0xc8, 0x0f, 0x47, 0xc1) // min(capacity * 2 + 4, max)
        emit(0x3b, 0x45, 12, 0x0f, 0x42, 0x45, 12) // max(request, candidate)
        const next = temp()
        crt('realloc', data, mul(next, 4))
        const dest = temp()
        test(dest, bad)
        store(x, dest); store(x, next, 8)
        label(ready)
        store(x, y, 4)
        cmp(y, local(same)); branch(done, 0x84)
        crt('memset', add(data, mul(local(same), 4)), 0, mul(sub(y, local(same)), 4))
        break
      }
      case 'bytes':{
        const r=alloc(y)
        test(y,skip);crt('memcpy',r,x,y)
        label(skip);r();break
      }
      case 'concat':{
        const n=temp(len(x)),m=temp(len(y)),r=alloc(add(n,m))
        test(n,skip);crt('memcpy',r,x,n)
        label(skip);test(m,other);crt('memcpy',add(r,n),y,m)
        label(other);r();break
      }
      case 'equal':{
        const n=temp(len(x))
        cmp(n,len(y));branch(skip,0x85)
        test(n,other);crt('memcmp',x,y,n);emit(0x85,0xc0);branch(skip,0x85)
        label(other);load(1);branch(done);label(skip);load(0);break
      }
      case 'wide':case 'decode':case 'gbkWide':case 'ansiWide':{
        const count=reserve(),cp=reserve()
        if(op==='ansiWide'||op==='gbkWide'){
          save(cp,op==='gbkWide'?936:0)
          test(x,skip);crt('strlen',x);save(count);label(skip)
        }else {
          save(count,len(x));save(cp,65001)
          if(op==='decode'){
            test(local(count),skip)
            crt('memchr',x,0,local(count));emit(0x85,0xc0);branch(other,0x84)
            emit(0x2b,0x45,8);save(count)
            // 首字节是 NUL 时文本为空，不能把零长度传给 UTF-8 校验。
            test(local(count),skip)
            label(other)
            kernel('MultiByteToWideChar',65001,8,x,local(count),0,0)
            emit(0x85,0xc0);branch(trap('字节集不是有效的 UTF-8 文本'),0x84)
          }
        }
        const wide=temp(()=>crt('calloc',plus(local(count),1),2));test(wide,bad)
        kernel('MultiByteToWideChar',local(cp),0,x,local(count),wide,local(count))
        if(op==='decode'){
          invoke('fromWide',wide)
          keep(()=>crt('free',wide))
          branch(done)
          label(skip);invoke('alloc',0)
        }else wide()
        break
      }
      case 'fromWide':case 'gbk':case 'ansi':{
        const cp=op==='gbk'?936:op==='ansi'?0:65001
        const n=temp(()=>kernel('WideCharToMultiByte',cp,0,x,-1,0,0,0,0))
        test(n,done)
        const r=alloc(plus(n,-1))
        kernel('WideCharToMultiByte',cp,0,x,-1,r,n,0,0)
        r();break
      }
      case 'setByte':{
        const i=temp(plus(y,-1))
        cmp(i,len(x));branch(trap('字节集下标越界'),0x83)
        cmp(field(x,-8),2);branch(skip,0x85)
        invoke('retain',x);branch(other)
        label(skip);invoke('bytes',x,len(x))
        label(other)
        emit(0x8b,0x4d,12,0x49)
        emit(0x8b,0x55,16,0x88,0x14,0x08);break
      }
      case 'textReal':{
        const box=alloc(8)
        a.api('ucrtbase.dll','strtod',[x,0],true)
        box();emit(0xdd,0x18)
        break
      }
      case 'shiftLeft':case 'shiftRight':
        cmp(y,31);branch(skip,0x87)
        x();emit(0x8b,0x4d,12,0xd3,op==='shiftLeft'?0xe0:0xf8);branch(done)
        label(skip);load(0);break
      case 'joinWord':case 'joinByte':{
        const ext=op==='joinWord'?0xb7:0xb6
        emit(0x0f,ext,0x45,8,0x0f,ext,0x4d,12,0xc1,0xe1,op==='joinWord'?16:8,0x09,0xc8)
        break
      }
      case 'bitAnd':case 'bitOr':case 'bitXor':
        x();emit(op==='bitAnd'?0x23:op==='bitOr'?0x0b:0x33,0x45,12);break
      case 'spaces':{
        cmp(x,0);branch(skip,0x8e)
        const r=alloc(x)
        crt('memset',r,32,x);branch(done)
        label(skip);invoke('alloc',0);break
      }
      case 'refill': {
        // x is the owned old payload, y is the new length, z is 0 or 32.
        test(x,skip)
        emit(0x83,0x78,0xf8,1);branch(skip,0x85) // [eax-8] == 1
        emit(0x8b,0x4d,12,0x39,0x48,0xfc);branch(skip,0x85) // [eax-4] == y
        emit(0xc6,0x04,0x08,0) // restore trailing NUL after a shortened buffer
        // Avoid a 32-bit CRT call for short whole-vector fills. The loop
        // stores only complete blocks and leaves the result pointer in EAX.
        const slow=Symbol(),block=Symbol()
        emit(0x85,0xc9);branch(done,0x84)
        emit(0x81,0xf9,0,1,0,0);branch(slow,0x87)
        emit(0xf6,0xc1,15);branch(slow,0x85)
        emit(0x69,0x55,16,1,1,1,1) // imul edx, z, 01010101h
        emit(0x66,0x0f,0x6e,0xc2,0x66,0x0f,0x70,0xc0,0) // broadcast byte
        label(block)
        emit(0x83,0xe9,16,0xf3,0x0f,0x7f,0x04,0x08)
        branch(block,0x85);branch(done)
        label(slow)
        crt('memset',x,z,y);branch(done)
        label(skip);invoke('release',x)
        test(z,other);invoke('spaces',y);branch(done)
        label(other);invoke('blank',y);break
      }
      case 'trimText':{
        emit(0x8b,0x4d,8)
        trimRange(emit,label,branch,()=>emit(0xf6,0x45,12))
        emit(0x01,0xc8)
        const src=temp()
        emit(0x89,0xd0)
        const count=temp()
        invoke('bytes',src,count);break
      }
      case 'webViewVersion':{
        const buf=addr(reserve(260)),size=reserve()
        for(const hive of [0x80000002,0x80000001]){
          save(size,1040)
          a.api('ADVAPI32.dll','RegGetValueW',[hive,literal(webViewKey,'utf16le'),literal('EBWebView','utf16le'),0x10020006,0,buf,addr(size)])
          emit(0x85,0xc0);branch(skip,0x84)
        }
        invoke('alloc',0);branch(done)
        label(skip)
        crt('wcsrchr',buf,92)
        emit(0x85,0xc0);branch(other,0x84)
        emit(0x83,0xc0,2);invoke('fromWide',temp());branch(done)
        label(other);invoke('fromWide',buf);break
      }
      case 'writeStandard':{
        const fd=reserve()
        save(fd,1);cmp(x,2);branch(skip,0x85);save(fd,2);label(skip)
        crt('fflush',0);crt('_write',local(fd),y,len(y));load(0);break
      }
      case 'uppercase':case 'lowercase':{
        const src=temp(expr('wide',x))
        user(op==='uppercase'?'CharUpperBuffW':'CharLowerBuffW',src,()=>crt('wcslen',src))
        invoke('fromWide',src);keep(()=>crt('free',src));break
      }
      case 'cnConvert':{
        const invalid=Symbol(),map=Symbol(),finish=Symbol(),mapped=Symbol(),simple=Symbol()
        cmp(plus(y,-1),6);branch(invalid,0x87)
        const src=temp(expr('wide',x)),size=temp(plus(len(x),1))
        const dst=temp(()=>crt('calloc',size,4));test(dst,bad)
        const page=reserve(),lost=reserve(),current=reserve(),failed=Symbol()
        save(current,src)
        function select(modes:number[],code:number){
          const set=Symbol(),end=Symbol()
          for(const m of modes){cmp(y,m);branch(set,0x84)}
          branch(end);label(set);save(page,code);label(end)
        }
        function checkEncoding(){
          save(lost,0)
          kernel('WideCharToMultiByte',local(page),0x400,local(current),-1,0,0,0,addr(lost))
          emit(0x85,0xc0);branch(failed,0x84);test(local(lost),failed,true)
        }
        cmp(y,3);branch(map,0x84);cmp(y,4);branch(map,0x84)
        save(page,936);select([2,5],950);select([7],932)
        checkEncoding()
        cmp(y,1);branch(map,0x84);cmp(y,5);branch(mapped,0x85)
        label(map)
        const flags=reserve()
        save(flags,0x04000000)
        cmp(y,1);branch(simple,0x84);cmp(y,4);branch(simple,0x84)
        save(flags,0x02000000);label(simple)
        kernel('LCMapStringW',0x804,local(flags),src,-1,dst,mul(size,2))
        emit(0x85,0xc0);branch(failed,0x84)
        save(current,dst)
        cmp(y,3);branch(skip,0x84);cmp(y,4);branch(skip,0x84)
        label(mapped);save(page,936);select([1],950);select([6],932)
        checkEncoding()
        label(skip);invoke('fromWide',local(current));branch(finish)
        label(failed);invoke('alloc',0)
        label(finish);keep(()=>{crt('free',src);crt('free',dst)});branch(done)
        label(invalid);invoke('alloc',0);break
      }
      // One bounded scan serves both code-point counts and code-point to
      // byte offsets. No conversion via UTF-16 code-unit indices.
      case 'utfCount': {
        x(); emit(0x89, 0xc1, 0x8b, 0x55, 12)
        emitUtfCount(true, emit, label, branch)
        break
      }
      case 'offset':{
        const next=Symbol(),end=Symbol()
        x();emit(0x89,0xc1,0x31,0xc0,0x31,0xd2) // ECX payload, EAX bytes, EDX characters
        label(next)
        emit(0x3b,0x45,12);branch(end,0x83)
        emit(0xf6,0x04,0x01,0x80);branch(skip,0x84)
        emit(0xf6,0x04,0x01,0x40);branch(other,0x84)
        label(skip)
        if(op==='offset'){emit(0x3b,0x55,16);branch(end,0x83)}
        emit(0x42)
        label(other);emit(0x40);branch(next)
        label(end)
        break
      }
      case 'length':invoke('utfCount',x,len(x));break
      case 'codePoint':{
        cmp(y,1);branch(skip,0x8d);save(12,1);label(skip)
        const i=temp(expr('offset',x,len(x),plus(y,-1)))
        cmp(i,len(x));branch(other,0x83)
        const end=temp(expr('offset',x,len(x),y)),buf=reserve()
        kernel('MultiByteToWideChar',65001,8,add(x,i),sub(end,i),addr(buf),2)
        emit(0x83,0xf8,2)
        const single=Symbol();branch(single,0x85)
        local(buf)()
        emit(0x89,0xc1,0xc1,0xe9,16,0x0f,0xb7,0xc0,0x2d);a.word(0xd800)
        emit(0xc1,0xe0,10,0x8d,0x84,0x08);a.word(0x10000-0xdc00);branch(done)
        label(single);local(buf)();emit(0x0f,0xb7,0xc0);branch(done)
        label(other);load(0);break
      }
      case 'mid':case 'right':case 'byteMid':case 'byteRight':{
        const binary=op.startsWith('byte'),right=op==='right'||op==='byteRight'
        // A byte count is a safe upper bound on UTF-8 positions. Only a
        // right-aligned slice needs the exact code point count up front.
        const size=temp(binary||!right?len(x):expr('length',x)),n=reserve(),pos=reserve()
        if(legacyMid&&!right&&op==='mid'){
          // 导入工程保持易语言原语义：起始位置 0 或负数返回空文本。
          const positive=Symbol();cmp(y,1);branch(positive,0x8d)
          invoke('bytes',x,0);branch(done)
          label(positive)
        }
        save(n,right?y:z)
        cmp(local(n),0);branch(skip,0x8d);save(n,0);label(skip)
        if(!right){cmp(y,1);branch(other,0x8d);save(12,1);label(other)}
        save(pos,right?sub(size,local(n)):plus(y,-1))
        const low=Symbol(),bound=Symbol(),count=Symbol()
        cmp(local(pos),0);branch(low,0x8d);save(pos,0);label(low)
        cmp(local(pos),size);branch(bound,0x8e);save(pos,size);label(bound)
        cmp(local(n),sub(size,local(pos)));branch(count,0x8e)
        save(n,sub(size,local(pos)));label(count)
        if(binary)invoke('bytes',add(x,local(pos)),local(n))
        else{
          const bytes=right?temp(len(x)):size
          const from=temp(expr('offset',x,bytes,local(pos)))
          const start=temp(add(x,from))
          const countBytes=temp(expr('offset',start,sub(bytes,from),local(n)))
          invoke('bytes',start,countBytes)
        }
        break
      }
      case 'character':{
        const p=reserve(2),invalid=Symbol()
        cmp(x,0x10ffff);branch(invalid,0x87)
        cmp(x,0xd800);branch(skip,0x82)
        cmp(x,0xdfff);branch(invalid,0x86)
        cmp(x,0xffff);branch(skip,0x86)
        sub(x,65536)()
        emit(0x89,0xc1,0xc1,0xe8,10,0x05);a.word(0xd800)
        emit(0x81,0xe1);a.word(1023)
        emit(0x81,0xc1);a.word(0xdc00)
        emit(0xc1,0xe1,16,0x09,0xc8);save(p);branch(other)
        label(skip);save(p,x);label(other);invoke('fromWide',addr(p));branch(done)
        label(invalid);invoke('alloc',0);break
      }
      case 'integerBytes':invoke('bytes',addr(8),4);break
      case 'blank':cmp(x,0);branch(skip,0x8d);save(8,0);label(skip);invoke('alloc',x);break
      case 'booleanText':test(x,skip);literal('真','managed')();branch(done);label(skip);literal('假','managed')();break
      case 'integerText':case 'wideText':{
        const buf=addr(reserve(24))
        if(op==='integerText')crt('sprintf',buf,literal('%d'),x)
        else {
          const p=temp(expr('wideNumber',x))
          test(y,skip);literal('%.15g')();branch(other)
          label(skip);literal('%I64d')();label(other)
          crt('sprintf',buf,temp(),field(p),field(p,4))
        }
        invoke('bytes',buf,temp());break
      }
      case 'find':{
        const search=Symbol()
        test(len(y),search,true);load(1);branch(done);label(search)
        cmp(z,1);branch(other,0x8d);save(16,1);label(other)
        const n = temp(len(x)), m = temp(len(y))
        const cursor = reserve(), next = Symbol(), match = Symbol()
        save(cursor, expr('offset', x, n, plus(z, -1)))
        const last = temp(sub(n, m))
        y(); emit(0x0f, 0xb6, 0, 0x3c, 0xc0); branch(skip, 0x8c)
        const first = temp()
        label(next)
        cmp(local(cursor), last); branch(skip, 0x8f)
        crt('memchr', add(x, local(cursor)), first, plus(sub(last, local(cursor)), 1))
        emit(0x85, 0xc0); branch(skip, 0x84)
        const found = temp()
        save(cursor, sub(found, x))
        crt('memcmp', found, y, m)
        emit(0x85, 0xc0); branch(match, 0x84)
        save(cursor, plus(local(cursor), 1)); branch(next)
        label(match); invoke('utfCount', x, local(cursor)); emit(0x40); branch(done)
        label(skip); load(-1); break
      }
      case 'byteAt':case 'readByte':case 'readShort':case 'readInt':case 'readLong':{
        const width=op==='readLong'?8:op==='readInt'?4:op==='readShort'?2:1
        const i=reserve(),cursor=op==='byteAt'?0:z,n=temp(len(x))
        save(i,plus(y,-1));if(op==='byteAt'){cmp(local(i),n);branch(trap('字节集下标越界'),0x83)}
        test(cursor,skip);save(i,plus(field(cursor),-1));label(skip)
        cmp(local(i),0);branch(other,0x8d);save(i,0);label(other)
        const finish=Symbol(),invalid=Symbol()
        test(cursor,finish);store(cursor,-1)
        cmp(local(i),plus(n,-width));branch(finish,0x8d)
        store(cursor,plus(local(i),width+1));label(finish)
        cmp(local(i),plus(n,-width));branch(invalid,0x8f)
        const p=add(x,local(i))
        if(width===8)invoke('bytes',p,8)
        else {p();if(width===4)emit(0x8b,0);else emit(0x0f,width===2?0xbf:0xb6,0)}
        branch(done);label(invalid)
        if(width===8)invoke('alloc',8)
        else load(0)
        break
      }
      case 'wideNumber':{
        cmp(len(x),8);branch(skip,0x85);x();branch(done)
        label(skip);literal('\0'.repeat(8),'latin1')();break
      }
      case 'roundSingle': {
        const r = alloc(8)
        invoke('wideNumber', x)
        emit(0xdd, 0)
        r()
        emit(0xd9, 0x18, 0xd9, 0, 0xdd, 0x18) // store float, reload and widen
        break
      }
      case 'toReal':case 'toLong':case 'longToReal':case 'realToLong':case 'narrowInt':case 'textLong':{
        const r=op==='narrowInt'?undefined:alloc(8)
        if(op==='textLong'){
          test(x,skip);crt('_strtoi64',x,0,10)
          emit(0x8b,0x8d);a.word(-4);emit(0x89,1,0x89,0x51,4);label(skip);r!();break
        }
        if(op==='toReal'||op==='toLong')emit(0xdb,0x45,8)
        else{
          invoke('wideNumber',x)
          if(op==='narrowInt'){
            cmp(y,0);branch(skip,0x84);invoke('wideNumber',x)
            emit(0xdd,0x00,0xdd,0x4d,8,0x8b,0x45,8);branch(done)
            label(skip);invoke('wideNumber',x);emit(0x8b,0);break
          }
          if(op==='longToReal')emit(0xdf,0x28)
          else emit(0xdd,0)
        }
        r!()
        if(op==='toReal'||op==='longToReal')emit(0xdd,0x18)
        else emit(0xdd,0x08)
        break
      }
      case 'wideCompare':case 'wideMath':{
        const p=temp(expr('wideNumber',x)),q=temp(expr('wideNumber',y))
        const r=op==='wideMath'?alloc(8):undefined
        test(t,skip);q();emit(0xdd,0);p();emit(0xdd,0);branch(other)
        label(skip);q();emit(0xdf,0x28);p();emit(0xdf,0x28)
        label(other)
        if(!r){
          emit(0xdf,0xf1,0xdd,0xd8,0x0f,0x94,0xc0,0x0f,0x92,0xc1,0x0f,0x96,0xc2)
          // Store the three condition bits before inspecting the operator.
          const eq=temp(()=>emit(0x0f,0xb6,0xc0))
          const lt=temp(()=>emit(0x0f,0xb6,0xc1))
          const le=temp(()=>emit(0x0f,0xb6,0xc2))
          for(const [i,bit] of [eq,eq,lt,le,le,lt].entries()){
            const next=Symbol()
            cmp(z,i);branch(next,0x85);bit();if([1,4,5].includes(i))emit(0x83,0xf0,1)
            branch(done);label(next)
          }
          branch(bad)
        }else{
          const finish=Symbol(),integer=Symbol()
          for(const [i,opcode] of [0xc1,0xe1,0xc9,0xf1].entries()){
            const next=Symbol()
            cmp(z,i);branch(next,0x85);emit(0xde,opcode);branch(finish);label(next)
          }
          const again=Symbol();label(again)
          emit(0xd9,0xf8,0xdf,0xe0,0xf6,0xc4,4);branch(again,0x85)
          emit(0xdd,0xd9)
          label(finish);test(t,integer)
          r();emit(0xdd,0x18);branch(done)
          label(integer);r();emit(0xdd,0x08)
        }
        break
      }
      case 'matrixSize':{
        const invalid=trap('二维数组维度无效或成员数超出范围')
        cmp(x,0);branch(invalid,0x8c);cmp(y,0);branch(invalid,0x8e)
        mul(x,y)();branch(invalid,0x80);emit(0x3d);a.word(0xfffffff);branch(invalid,0x87);break
      }
      case 'tableIndex':{
        const invalid=trap('二维数组下标越界')
        cmp(x,0);branch(invalid,0x8e);cmp(y,0);branch(invalid,0x8e);cmp(y,z);branch(invalid,0x8f)
        mul(plus(x,-1),z)();branch(invalid,0x80);emit(0x03,0x45,12);branch(invalid,0x80);break
      }
      case 'arrayDataPointer':
        load(x);emit(0x89,0xc1,0x31,0xc0,0x83,0x79,4,0,0x0f,0x45,0x01);break
      case 'bufferSlot':invoke('bufferPointer',x);load(x);break
      case 'automationPointer':
        load(x);emit(0x85,0xc0,0x74,3,0x8b,0x40,4);break
      case 'slotPointer':load(x);break
      case 'copyText':invoke('bytes',x,len(x));break
      case 'copyWide':{
        const out=alloc(8)
        test(x,skip);cmp(field(x,-4),8);branch(skip,0x85)
        crt('memcpy',out,x,8)
        label(skip);out();break
      }
      case 'storeWide':{
        const out=temp(expr('numberPointer',x))
        test(y,skip);cmp(field(y,-4),8);branch(skip,0x85)
        crt('memcpy',out,y,8);branch(other)
        label(skip);crt('memset',out,0,8)
        label(other);invoke('release',y);break
      }
      case 'singlePointer':{
        const old=temp(field(x))
        test(old,skip);cmp(field(old,-4),4);branch(other,0x85)
        old();branch(done)
        label(skip);label(other)
        const cell=alloc(4)
        invoke('wideNumber',old);emit(0xdd,0)
        cell();emit(0xd9,0x18)
        store(x,cell);invoke('release',old);cell();break
      }
      case 'loadSingle':{
        test(x,skip);cmp(field(x,-4),4);branch(skip,0x85)
        const out=alloc(8)
        x();emit(0xd9,0);out();emit(0xdd,0x18);branch(done)
        label(skip);invoke('copyWide',x);break
      }
      case 'storeSingle':{
        const cell=temp(expr('singlePointer',x))
        invoke('wideNumber',y);emit(0xdd,0)
        cell();emit(0xd9,0x18)
        invoke('release',y);break
      }
      case 'numberPointer':
      case 'bufferPointer':{
        const p=temp(field(x))
        test(p,skip);test(field(p,-4),skip)
        cmp(field(p,-8),1);branch(other,0x85)
        p();branch(done)
        label(skip)
        if(op==='bufferPointer'){store(x,0);invoke('release',p);load(0);branch(done)}
        label(other)
        const out=temp(op==='numberPointer'?expr('copyWide',p):expr('bytes',p,field(p,-4)))
        store(x,out);invoke('release',p);out();break
      }
      case 'perfCount':case 'perfFrequency':{
        const box=alloc(8)
        kernel(op==='perfCount'?'QueryPerformanceCounter':'QueryPerformanceFrequency',box)
        box();break
      }
      case 'cpuName':case 'cpuVendor':{
        const box=alloc(op==='cpuName'?48:12)
        box();emitCpuInfo(emit,false,op==='cpuVendor')
        crt('strlen',box);store(box,temp(),-4);box();break
      }
      case 'cpuFeature':kernel('IsProcessorFeaturePresent',x);break
      case 'swap16':load(x);emit(0x66,0xc1,0xc0,8,0x0f,0xbf,0xc0);break
      case 'swap32':load(x);emit(0x0f,0xc8);break
      case 'swap64':{
        const box=alloc(8)
        for(const offset of [0,4]){
          field(x,offset)();emit(0x0f,0xc8);store(box,temp(),4-offset)
        }
        box();break
      }
      case 'timestampCounter': {
        invoke('alloc',8)
        emit(0x89,0xc1,0x0f,0x31) // ecx = box, edx:eax = timestamp
        emit(0x89,0x01,0x89,0x51,4,0x89,0xc8)
        break
      }
      case 'tick':kernel('GetTickCount');break
      case 'xpStyle':{
        cmp(x,3);branch(other,0x87)
        const icc=reserve(2)
        save(icc,8);save(icc+4,4)
        a.api('COMCTL32.dll','InitCommonControlsEx',[addr(icc)])
        emit(0x85,0xc0);branch(other,0x84)
        test(x,skip);save(8,2);label(skip);a.api('UXTHEME.dll','SetThemeAppProperties',[x]);load(1);branch(done)
        label(other);load(0);break
      }
      case 'directory':{
        const buf=addr(reserve(16384))
        kernel('GetModuleFileNameW',0,buf,32767)
        crt('wcsrchr',buf,92);emit(0x85,0xc0);branch(skip,0x84);emit(0x66,0xc7,0,0,0)
        label(skip);invoke('fromWide',buf);break
      }
      case 'exists':case 'removeFile':case 'readFile':case 'writeFile':{
        const path=temp(expr('wide',x))
        if(op==='exists'){
          kernel('GetFileAttributesW',path);emit(0x83,0xf8,0xff,0x0f,0x95,0xc0,0x0f,0xb6,0xc0)
        }else if(op==='removeFile')kernel('DeleteFileW',path)
        else {
          const file=temp(()=>crt('_wfopen',path,literal(op==='readFile'?'rb':'wb','utf16le')))
          test(file,skip)
          if(op==='readFile'){
            crt('fseek',file,0,2);const size=temp(()=>crt('ftell',file))
            crt('rewind',file);const buf=alloc(size)
            crt('fread',buf,1,size,file);store(buf,temp(),-4);buf()
          }else{
            const size=temp(len(y))
            crt('fwrite',y,1,size,file);cmp(temp(),size);emit(0x0f,0x94,0xc0,0x0f,0xb6,0xc0)
          }
          keep(()=>crt('fclose',file));label(skip)
        }
        keep(()=>crt('free',path));break
      }
      case 'iconvOpen':case 'iconvClose':case 'iconvConvert':case 'iconvRun':{
        const values=op==='iconvOpen'?[x,y]:op==='iconvClose'?[x]:op==='iconvRun'?[x,y,z]:[x,y,z,t]
        a.api('yc-iconv-v1.dll','yc_'+op.slice(5).toLowerCase(),values,true)
        if(values.length>2){
          const result=temp();test(result,bad)
          invoke('bytes',field(result),field(result,4))
        }
        break
      }
      case 'exitProcess':kernel('ExitProcess',x);break
      case 'closeForm':user('PostMessageW',x,16,0,0);break
      case 'getText':{
        const n=temp(()=>user('GetWindowTextLengthW',x))
        const buf=temp(()=>crt('calloc',plus(n,1),2))
        user('GetWindowTextW',x,buf,plus(n,1))
        invoke('fromWide',buf);keep(()=>crt('free',buf));break
      }
      default:throw Error('x86 原生运行时不支持 '+op)
    }
  }
  function finish(){
    label(bad);crt('fflush',0);kernel('ExitProcess',1);emit(0xcc)
    for(const [op,key] of names){
      const done=Symbol()
      begin(key);emitFunction(op,done);label(done);end()
    }
    for(const [message,target] of errors){
      label(target);crt('puts',literal(message));branch(bad)
    }
  }
  return {name,invoke,expr,finish,bad,add,sub,mul,keep,trap}
}
