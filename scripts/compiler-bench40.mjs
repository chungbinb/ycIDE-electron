// Run from the repository root. Work only in a fresh temporary folder.
import { build } from 'esbuild'
import { Worker } from 'node:worker_threads'
import { mkdtempSync, mkdirSync, readdirSync, copyFileSync, openSync, closeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const base=resolve('examples/性能对比')
const dir=mkdtempSync(join(tmpdir(),'yc40-'))
console.log(dir)
const digest=s=>createHash('sha256').update(s).digest('hex')
async function generate(arch) {
  const projectDir=join(dir,arch)
  mkdirSync(projectDir)
  const editorFiles={}
  for(const f of readdirSync(base).filter(f=>/\.(epp|eyc|ell|edt)$/.test(f))){
    const input=join(base,f),output=join(projectDir,f)
    if(!f.endsWith('.eyc')){copyFileSync(input,output);continue}
    let source=readFileSync(input,'utf8')
    // The frontend rejects arrays of record/variant type before emitting C++.
    // Use placeholders only during emission. adapt() restores both types.
    if(f==='测试程序集.eyc') source=source.replace('录, 点型','录, 整数型').replace('组, 变体型','组, 整数型')
    editorFiles[f]=source
    writeFileSync(output,source)
  }
  const options={projectDir,arch,mode:'compile',debug:false,projectFile:'性能对比.epp'}
  await new Promise((done,fail)=>{
    const worker=new Worker(join(dir,'worker.cjs'),{workerData:{
      env:{appPath:process.cwd(),isPackaged:false,userDataPath:dir,appVersion:'bench'},
      compilerSettings:{zigPath:'',optimizeLevel:'O2'}
    }})
    const errors=[]
    worker.on('error',fail).on('message',m=>{
      if(m.msg?.type==='error')errors.push(m.msg.text)
      if(m.result){
        worker.terminate()
        if(!m.result.success)fail(Error(errors.join('\n')))
        else done()
      }
    })
    worker.postMessage({kind:'compile',reqId:1,options,editorFiles})
  })
  return adapt(readFileSync(join(projectDir,'temp/测试程序集.cpp'),'utf8'),projectDir)
}

// Stop after normal source generation in this in-memory worker only.
// No changes are made to the IDE or its installed compiler.
async function prepare() {
  await build({entryPoints:['src/main/compile-worker.ts'],outfile:join(dir,'worker.cjs'),platform:'node',bundle:true,
    define:{__dirname:JSON.stringify(resolve('src/main/compilers/native'))},
    plugins:[{name:'emit-benchmark-cpp',setup(builder){
      builder.onLoad({filter:/[\\/]main[\\/]compiler\.ts$/},({path})=>{
        const source=readFileSync(path,'utf8')
        const marker="const mainC = join(tempDir, 'main.cpp')"
        if(!source.includes(marker))throw Error('检查项目 C++ 生成入口')
        return {loader:'ts',contents:source.replace(marker,marker+'; return {...result, success:true}')}
      })
    }}]})
  const cpp=await generate('x86')
  if(cpp!==await generate('x64'))throw Error('两架构生成源码不同，请分别复核')
  console.log('C++ SHA256',digest(cpp))
  writeFileSync(join(dir,'bench.cpp'),cpp)
}
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const libs='kernel32 user32 gdi32 comctl32 oleaut32 winmm advapi32 ole32 gdiplus comdlg32 winspool msimg32 ws2_32 shlwapi shell32'.split(' ')
async function compile(arch,backend){
  const sdk=resolve('compiler/MSVCSDK'),m=sdk+'/MSVC/14.44.35207',k=sdk+'/WindowsKits/10'
  const inc=k+'/Include/10.0.26100.0',lib=k+'/Lib/10.0.26100.0', out=backend+arch+'.exe'
  const impl=resolve('lib/krnln/impl/windows.cpp'), include=resolve('lib/krnln/include')
  const args=backend==='zig'?['c++','-o',out,'bench.cpp',impl,...libs.map(x=>'-l'+x),'-I'+include,'-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-O2','-fno-ident','-ffunction-sections','-fdata-sections','-Wl,--gc-sections']:
  ['--driver-mode=cl','--target='+(arch==='x86'?'i686':'x86_64')+'-pc-windows-msvc',
  '/DNOMINMAX','/FIemmintrin.h','/FIarray','/std:c++17','/utf-8','/EHsc','/O2','/MT','/Gy','/w','-fuse-ld=lld',
  ...[m+'/include',inc+'/ucrt',inc+'/um',inc+'/shared',include].map(x=>'/imsvc'+x),
  'bench.cpp',impl,'/Fe:'+out,'/link','/OPT:REF',...[m+'/lib',lib+'/um',lib+'/ucrt'].map(x=>'/libpath:'+x+'/'+arch),...libs.map(x=>x+'.lib')]
  try{await promisify(execFile)(resolve(backend==='zig'?'compiler/zig/zig.exe':'compiler/llvm/bin/clang.exe'),args,{cwd:dir,timeout:180000,windowsHide:true});console.log(out,'OK')}
  catch(e){writeFileSync(join(dir,out+'.log'),e.stderr+e.stdout);throw e}
}
function adapt(src,dir) {
  let s=src.replace(/\r/g,'').replace('系统_取计时频率(频率);','LARGE_INTEGER f; QueryPerformanceFrequency(&f); 频率=f.QuadPart;')
    .replace(/\nvoid 开始\(void\) \{[\s\S]*?\nvoid 测_整数与一维数组\(void\) \{/,String.raw`
static long long nowTicks(){ LARGE_INTEGER v; QueryPerformanceCounter(&v); return v.QuadPart; }
void 开始(){起点=nowTicks();}
void 记下(YC_TEXT,YC_TEXT,int result){
    const auto elapsed=nowTicks()-起点;
    printf("%d\t%.4f\t%d\n",++序号,elapsed*1000.0/频率,result); fflush(stdout);
}
struct 物类 {
    int 数=0;
    YC_TEXT 名;
    void 放(int 值){数=值;}
    void 起名(YC_TEXT 值){名=值;}
    int 取()const{return 数;}
};
void 测_整数与一维数组(void) {`)
    .replaceAll('(void)krnln_start();','开始();')
    .replace('std::vector<long long> 录(1000, 0);','std::vector<点型> 录(1000);')
    .replace('录[j].横 = 录[j].横 + j - i();','录.at(j-1).横 = 录.at(j-1).横 + j - i;')
    .replace('yc_ary_at(录, 1000LL).横','录.at(999).横')
    .replace(/(?:void 测_对象\(void\)|int 新物\(int 值\)) \{[^]*?\n\}/g,
      body=>body.replace(/int ([甲乙物]) = 0;/g,'物类 $1;'))
    .replace('std::vector<long long> 组(1000, 0);','std::vector<yc_automation::Value> 组(1000);')
    .replace('yc_ary_at(组, i) = (long long)(新变体(i));','组.at(i-1) = 新变体(i);')
    .replace('组[i].赋值(i);','组.at(i-1).call(618,{yc_automation::Value(i)}).truth();')
    .replace('yc_ary_at(组, 1000LL).取数值 ()','组.at(999).call(613,{}).number()')
  if((s.match(/开始\(\);/g)||[]).length!==40 || (s.match(/记下\(L"/g)||[]).length!==40 ||
    !s.includes('std::vector<点型> 录') || !s.includes('std::vector<yc_automation::Value> 组') ||
    !s.includes('物类 物;') || !s.includes('物类 甲;') || !s.includes('物类 乙;'))
    throw Error('测试源发生变化，请复核类型映射和计时点')
  s+='\n'+readFileSync(join(dir,'temp/main.cpp'),'utf8').match(/int yc_text_compare\([^]*?\n\}/)[0]
  return s+'\nint main(int argc,char**){全部测试(argc>1);return 序号==40?0:1;}\n'
}
await prepare()
if(process.argv.includes('--emit-only'))process.exit(0)
await Promise.all(['x86','x64'].flatMap(arch=>['zig','llvm'].map(b=>compile(arch,b))))
if(process.argv.includes('--build-only'))process.exit(0)
for(const arch of ['x86','x64']) for(const tool of ['zig','llvm']){
 const name=tool+arch, exe=join(dir,name+'.exe')
 const b=readFileSync(exe)
 if(b.readUInt16LE(b.readUInt32LE(60)+4)!==(arch==='x86'?332:34404))throw Error('PE mismatch')
 const file=join(dir,name+'.tsv'),fd=openSync(file,'w')
 const r=spawnSync(exe,[],{cwd:dir,timeout:1200000,windowsHide:true,stdio:['ignore',fd,'pipe']})
 closeSync(fd)
 const rows=readFileSync(file,'utf8').trim().split(/\r?\n/).map(line=>line.split('\t').map(Number))
 console.log(name,r.status,r.error?.message,r.stderr?.toString().slice(-250),rows.length,rows.reduce((a,x)=>a+x[1],0),rows.reduce((a,x)=>(a*31+(x[2]&65535))%1000003,0))
 const ref=readFileSync(join(base,'实测数据','自研'+arch+'.txt'),'utf8').trim().split(/\r?\n/)
 if(r.status!==0||rows.length!==40||rows.some(([id,ms,v],i)=>
    id!==i+1||!Number.isFinite(ms)||ms<0||v!==Number(ref[i+1].split('\t')[1]))) {
   throw Error(name+' 完整模式与自研结果不一致，请检查 '+file)
 }
}
