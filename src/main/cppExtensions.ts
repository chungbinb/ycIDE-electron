import type { Method } from './compilers/native/bridge'
import { basename } from 'node:path'
import { readSdkPackage, type SdkReference } from './nativeSdk'

// 离屏值不注册 HWND。以 COLORREF 保存像素，改变大小时仅保留重叠区域。
export const canvasCpp = String.raw`
struct yc_offscreen_canvas {
    int 宽度=100, 高度=100, 刷子颜色=0, 画笔颜色=0, 底色=0xffffff;
    int w=0,h=0;
    std::vector<int> pixels;
    void resize() {
        if(w==宽度 && h==高度) return;
        if(宽度<0 || 高度<0 || (long long)宽度*高度>67108864) ExitProcess(1);
        std::vector<int> next(size_t(宽度)*高度,底色);
        for(int y=0;y<h && y<高度;y++)
            for(int x=0;x<w && x<宽度;x++) next[y*宽度+x]=pixels[y*w+x];
        pixels.swap(next); w=宽度; h=高度;
    }
    void 填充矩形(int l,int t,int r,int b) {
        resize();
        for(int y=t<0?0:t;y<b && y<h;y++)
            for(int x=l<0?0:l;x<r && x<w;x++) pixels[y*w+x]=刷子颜色;
    }
    int 取点(int x,int y) {
        resize();
        return x>=0 && x<w && y>=0 && y<h ? pixels[y*w+x] : -1;
    }
    void 画点(int x,int y,int color=-1) {
        resize();
        if(x>=0 && x<w && y>=0 && y<h) pixels[y*w+x]=color==-1?画笔颜色:color;
    }
    void 清除() { resize(); std::fill(pixels.begin(),pixels.end(),底色); }
};
`

// yc-abi-v1 uses packed pointer-sized argument cells. DLL memory is allocated
// and released by the host callbacks, never across different CRT heaps.
const bridge = String.raw`
#include <memory>
namespace yc_sdk {
using Word=uintptr_t;
#pragma pack(push,4)
struct Arg { Word raw; int tag; int reserved; };
struct Array { void* data; int size, capacity, borrowed; };
struct Hooks { void* (*alloc)(int); void (*release)(void*); void (*resize)(Array*,int,int,int); };
#pragma pack(pop)
static void* alloc(int n) {
    void* p=ycabi::allocate(n);
    if(!p) ExitProcess(1);
    return p;
}
static void release(void* p) { if(p) ycabi::release(p); }
static void noArray(Array*,int,int,int) { ExitProcess(1); }
using Invoke=Word (__cdecl *)(int,Arg*,Hooks*);
static Invoke load(const wchar_t* name) {
    wchar_t path[32768];
    DWORD n=GetModuleFileNameW(nullptr,path,32768);
    if(!n || n>=32768) ExitProcess(1);
    std::wstring file(path,n);
    file.resize(file.find_last_of(L"\\/")+1);
    HMODULE h=LoadLibraryExW((file+name).c_str(),nullptr,LOAD_WITH_ALTERED_SEARCH_PATH);
    if(!h) ExitProcess(1);
    auto abi=(unsigned (__cdecl *)())GetProcAddress(h,"yc_abi_v1");
    auto invoke=(Invoke)GetProcAddress(h,"yc_invoke");
    if(!abi || abi()!=1 || !invoke) ExitProcess(1);
    return invoke;
}
static Word call(Invoke fn,int op,Arg* args) {
    Hooks hooks{alloc,release,noArray};
    return fn(op,args,&hooks);
}
struct Box { void (*destroy)(Box*); void* pointer; };
static std::shared_ptr<void> create(Invoke fn,int op){
    void* box=(void*)call(fn,op,nullptr);
    if(!box || ycabi::header(box)->length!=-1) ExitProcess(1);
    return std::shared_ptr<void>(box,[](void* p){
        auto b=static_cast<Box*>(p);
        b->destroy(b);
        ycabi::header(p)->length=0;
        release(p);
    });
}
template<class T,int Read,int Write> struct Field {
    Invoke invoke;
    std::shared_ptr<void> handle;
    operator T() const {
        Arg a{(Word)handle.get(),5,0};
        return (T)call(invoke,Read,&a);
    }
    Field& operator=(T v){
        static_assert(Write!=0,"read-only SDK property");
        Arg args[]={{(Word)handle.get(),5,0},{(Word)v,std::is_same_v<T,bool>?2:1,0}};
        call(invoke,Write,args);
        return *this;
    }
};
struct Buffer {
    void* p=nullptr;
    ~Buffer(){release(p);}
    void copy(const void* data,int size) {
        p=alloc(size);
        if(size) memcpy(p,data,size);
    }
    void set(const YC_TEXT& s){copy(s.bytes.data(),s.bytes.size());}
    void set(const YC_BYTES& s){copy(s.data(),int(s.size()));}
    void set(YC_DATE d){set(d.v);}
    void set(double n){copy(&n,8);}
    void set(long long n){copy(&n,8);}
    template<class T> T get() const {
        int size=p?ycabi::header(p)->length:0;
        T out{};
        if(size<=0) return out;
        if constexpr(std::is_same_v<T,YC_TEXT>){
            out.init(size); memcpy(out.bytes.writable(),p,size);
        }else if constexpr(std::is_same_v<T,YC_BYTES>){
            out.assign((const unsigned char*)p,size);
        }else {
            if(size!=8) ExitProcess(1);
            memcpy(&out,p,8);
        }
        return out;
    }
};
}
`
const types = new Map([
  ['整数型','int'],['逻辑型','bool'],['文本型','YC_TEXT'],['字节集','YC_BYTES'],
  ['长整数型','long long'],['双精度小数型','double'],['日期时间型','YC_DATE'],['无返回值','void'],
])
const tags=new Map([['整数型',1],['逻辑型',2],['文本型',3],['字节集',4],['长整数型',6],['双精度小数型',7],['日期时间型',7]])

function wrapper(dll:string,m:Method) {
  if(m.array || !types.has(m.ret) || m.params.some(([t,opt,,array])=>array||opt||!tags.has(t)))return ''
  const params:string[]=[], before:string[]=[], after:string[]=[], args:string[]=[]
  if(m.owner)args.push('{(uintptr_t)handle.get(),5,0}')
  m.params.forEach(([type,,ref],i)=>{
    const a='a'+i,b='b'+i,tag=tags.get(type)!
    params.push(types.get(type)+(ref?'& ':' ')+a)
    let value=a
    if(tag>=3){
      before.push('yc_sdk::Buffer '+b+'; '+b+'.set('+a+');')
      value=b+'.p'
      if(ref)after.push(a+'='+b+'.get<'+types.get(type)+'>();')
    }else if(ref && tag===2){
      before.push('int '+b+'='+a+';')
      value=b
      after.push(a+'='+b+'!=0;')
    }
    args.push('{(uintptr_t)'+(ref?'&':'')+value+','+tag+',0}')
  })
  const ret=types.get(m.ret)
  const convert=m.ret==='无返回值'?'':tags.get(m.ret)!>=3
    ? 'yc_sdk::Buffer owned{(void*)result}; return owned.get<'+ret+'>();'
    : 'return ('+ret+')result;'
  return (m.owner?'':'static ')+ret+' '+m.name+'('+params.join(', ')+') {\n'+
    'static auto invoke=yc_sdk::load(L"'+dll+'");\n'+before.join('\n')+
    '\nyc_sdk::Arg args[]={'+(args.join(',')||'{}')+'};\nauto result=yc_sdk::call(invoke,'+m.op+',args);\n'+after.join('\n')+'\n'+convert+'\n}\n'
}

export function cppSdk(refs:SdkReference[], arch:string, requested:Set<string>) {
  const binaries=new Map<string,Buffer>()
  const names=new Set<string>(),objects=new Set<string>()
  const constants:{name:string;type:'text'|'number';value:string}[]=[]
  const functions:string[]=[]
  for(const ref of refs){
    if(!requested.has(basename(ref.directory)))continue
    const pkg=readSdkPackage(ref.directory)
    if(ref.fingerprint && ref.fingerprint!==pkg.fingerprint)throw Error(pkg.id+' 清单已改变，请重新加载支持库')
    const bytes=arch==='x86'||arch==='x64'?pkg.targets[arch]:undefined
    if(!bytes)throw Error(pkg.id+' 不支持当前目标 '+arch)
    const {dll,methods,constructors,properties}=pkg.adapter
    binaries.set(dll,bytes)
    for(const [name,type,value] of pkg.adapter.constants||[]){
      if(type==='text'||type==='number')constants.push({name,type,value})
    }
    for(const [name,op] of Object.entries(constructors)){
      if(objects.has(name))throw Error('SDK 类型重名 '+name)
      objects.add(name)
      const body=methods.filter(m=>m.owner===name).map(m=>wrapper(dll,m))
      for(const prop of properties||[]){
        if(prop.owner!==name||!['整数型','逻辑型'].includes(prop.type))continue
        body.push('yc_sdk::Field<'+types.get(prop.type)+','+prop.read+','+prop.write+'> '+prop.name+'{dispatch(),handle};')
      }
      functions.push('struct yc_sdk_'+name+' {\n'+
        'static yc_sdk::Invoke dispatch(){static auto fn=yc_sdk::load(L"'+dll+'");return fn;}\n'+
        'std::shared_ptr<void> handle=yc_sdk::create(dispatch(),'+op+');\n'+body.join('\n')+'\n};\n')
    }
    for(const m of methods){
      if(m.owner)continue
      const code=wrapper(dll,m)
      if(!code)continue
      if(names.has(m.name))throw Error('SDK 命令重名 '+m.name)
      names.add(m.name)
      functions.push(code)
    }
  }
  return {binaries,names,objects,constants,code:functions.length?bridge+functions.join('\n'):''}
}
