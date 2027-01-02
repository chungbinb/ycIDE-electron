import { addressAssignmentError } from '../../../shared/addressDiagnostics'
import { inlineBytes, legacyTimerBytes, prepareSources } from '../../../shared/languageV3'
import { debugCodes, debugProperties } from './debugProperties'
import { accessibleCalls, ecIntrinsics } from './ecIntrinsics'
import { audioIntrinsic } from './ecAudio'
import { dialogIntrinsics } from './ecDialogs'
import { wizardProjectFiles } from '../../eproject/ycProjectWriter'
import { referencedCommands } from '../../sourceModule'
import { parseNativeProjectSnapshot } from '../../eproject/sections'
import { type Library, adapters, bridgeType, findOwner, invoke, tag } from './bridge'
import { dllOrdinal, readDllCommands, type DllCommand } from './dll'
import { bindLibraries, type NativeLibraries } from './libraryBinding'
import { controlIndex, lowerControlAssignment } from './controlAssignment'
import { parseDateLiteral, parseExpr, type Expr } from '../../transpiler/parser'
import { parseSimpleCall } from '../../transpiler/callSyntax'
import { parseLocalVarDecl } from '../../transpiler/varDeclAst'
import { fail, NativeDiagnosticError } from './diagnostic'
import {
  arrayLength, collectDeclarations, hasIndirectLayout, ENTRY_NAME, identifier, nativeType,
  type SourceFunction, type SourceLine, type RecordType, VariableMap,
} from './declarations'
import type {
  ArithmeticOperator, ComparisonOperator, NativeArray, NativeCall, NativeElement, NativeFunction, NativeProgram, NativeSlot,
  NativeStatement, NativeValue, NativeWindow, NativeType, RuntimeCall, TypedValue,
} from './ir'
import { optimizeSSA } from './ssa'
import { optimizeScalarIR } from './scalarOptimization'
import { optimizeCalls } from './callOptimization'
import { optimizeTextLoops } from './textOptimization'
import { storedValue, isManaged, storageSlots, typeName } from './ir'
import { bindRuntime, hasRuntimeCommand, runtimeValue } from './runtimeBinding'

export { ENTRY_NAME }
const arithmetic = new Set<string>(['+', '-', '*', '/', '%'])
const comparisons = new Set<string>(['==', '=', '!=', '<', '<=', '>', '>='])
const ifEnd: Readonly<Record<string, string>> = { 如果: '如果结束', 如果真: '如果真结束', 判断开始: '判断结束' }
const closingCommands = new Set([...Object.values(ifEnd), '否则', '默认', '判断', '判断循环尾', '循环判断尾', '计次循环尾', '变量循环尾'])
const zero: NativeValue = { kind: 'literal', value: 0 }
// 前 15 项对应核心桥 10960 至 10974。取子程序地址由后端直接生成可调用入口。
const specCommands = ['取文本','取文本_属性设置','取文本_属性读取','开始测试','结束测试','测试','输出文本行','验证','取变量地址','取变量数据地址','申请内存','释放内存','写到内存','指针到字节集','调用易系统功能','取子程序地址']
type WidgetReference = Extract<NativeValue,{kind:'widget'}>

function alwaysReturns(body: NativeStatement[]): boolean {
  return body.some(stmt => stmt.kind === 'return' || (stmt.kind === 'if' && alwaysReturns(stmt.yes) && alwaysReturns(stmt.no)))
}

function lowerFunction(
  fn: SourceFunction, functions: Map<string, SourceFunction[]>, callableNames: Set<string>,
  globals: VariableMap, records: Map<string, RecordType>, libraries: NativeLibraries, constants: Map<string, TypedValue>, dlls: Map<string, DllCommand>, instantiate: (fn: SourceFunction, types: NativeType[]) => string, allocateStatic:(slots:number)=>number, managedStatics:NativeSlot[], window?: NativeWindow, forms: NativeWindow[] = [], legacyReferenceTemps=false,
  unitMetadata: Map<NativeWindow,WidgetReference[]> = new Map(),
  debug?: { top: NativeSlot; tick: NativeSlot; limit: NativeSlot; points: Record<string, number[]> },
  callbackEntries = new Map<string, NonNullable<NativeFunction['callbackEntry']>>(),
  pointerSize: 4 | 8 = 8,
): NativeFunction {
  const locals = new VariableMap()
  const textTokens = new Map<NativeSlot, { payload: NativeSlot, token: NativeSlot }>()
  const objects = new Map<string, { name: string; library: typeof adapters[string]; control?: number }>()
  for (const scope of [globals, fn.assemblyVars]) {
    for (const [key, variable] of scope) {
      if (!variable.objectName) continue
      const library = findOwner(variable.objectName, libraries.enabled, variable.location)
      if (library) objects.set(key, { name: variable.objectName, library: variable.objectDll===adapters.krnln.dll ? adapters.krnln : library })
    }
  }
  window?.controls.forEach(({ name, adapter, className }, index) => {
    if (adapter && className && adapter.id !== 'krnln') objects.set(name, { name: adapter.type, library: adapters[adapter.id], control: index + 1 })
  })
  if (window && !scopeOf(window.name)) objects.set(window.name,{name:'窗口',library:adapters.krnln})
  const menuProperties=['配色方案','菜单项图片组','菜单项字体','渐变条颜色1','渐变条颜色2','底色','文本颜色','点燃颜色','分割条颜色','禁止文本颜色','点燃区边框颜色','菜单条点燃颜色1','菜单条点燃颜色2']
  const formHandle:TypedValue={type:'int',value:{kind:'widget',control:-1}}
  const menus=new Map<string,number>()
  let menuCount=0
  function registerMenus(items:NonNullable<NonNullable<typeof window>['menu']>,parent=0) {
    let index=0
    for(const item of items){
      const id=++menuCount
      if(item.name)menus.set(item.name,id)
      if(fn.name==='_'+window!.name+'_创建完毕'){
        initializers.push(invoke(adapters.krnln,10220,[formHandle,numberArg(id),numberArg(parent),numberArg(index),numberArg(Number(item.hidden))],'int',[8,1,1,1,1]))
      }
      registerMenus(item.children,id)
      if(!item.hidden)index++
    }
  }
  function isJediText(name:string,property:string) {
    return property === '内容' && window?.controls.some(c=>c.name===name && ['YcJediDir','YcJediFile','YcJediEdit','RICHEDIT50W','EDIT'].includes(c.className))
  }
  const foreignControls=new Map<string,{form:NativeWindow,index:number}>()
  function asUnit(name:string,location:string):TypedValue|undefined{
    const obj=objects.get(name)
    if(obj && !obj.control && ((obj.library===adapters.codestyleedit && obj.name==='代码编辑框')||(obj.library===adapters.iext && ['树型框','工具条','状态条','超级列表框'].includes(obj.name))||(obj.library===adapters.egrid && obj.name==='高级表格')||(obj.library===adapters.evectoraframe && obj.name==='矢量动画框'))){
      const handle:TypedValue={type:'int',value:invoke(obj.library,20100,[receiver(name,location)],'int',[5])}
      return {type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
    }
    if(!obj||obj.library!==adapters.krnln||obj.control||scopeOf(name)?.get(name)?.location===name)return
    if(obj.library.constructors[obj.name]===10028)return receiver(name,location)
    if(['画板','图片框','目录框','文件框','驱动器框'].includes(obj.name)){
      const handle:TypedValue={type:'int',value:invoke(adapters.krnln,obj.library.constructors[obj.name]===10200?10830:10022,[receiver(name,location)],'int',[tag.object])}
      return {type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
    }
    if(['组合框','列表框'].includes(obj.name))return {type:'object',value:invoke(adapters.krnln,10304,[receiver(name,location)],'object',[5])}
  }
  function unitField(name:string,property:string) {
    if(property==='底色'&&forms.some(f=>f.name===name)){
      property='背景颜色'
      if(name===window?.name)return {field:adapters.krnln.properties!.find(p=>p.owner==='窗口'&&p.name===property)!,unit:receiver(name,fn.location)}
    }
    if(scopeOf(name)?.get(name)?.length===undefined && !objects.get(name)?.library.properties?.some(f=>f.owner===objects.get(name)?.name&&f.name===property)){
      const field=adapters.krnln.properties?.find(p=>p.owner===(property==='字体'?'编辑框':'窗口') && p.name===property)
      const unit=field&&asUnit(name,fn.location)
      if(unit&&field)return {field,unit}
    }
    const obj=objects.get(name)
    // iext 的类型编号与 Win32 的 LVS_TYPEMASK 不同，统一走控件专用的读写适配器。
    if (obj?.library === adapters.iext && obj.name === '超级列表框' &&
        obj.library.properties?.some(field => field.owner === obj.name && field.name === property)) return
    if(obj?.library===adapters.krnln && obj.name==='画板' && !obj.control && property.startsWith('字体.')){
      const field=adapters.krnln.properties?.find(p=>p.owner==='窗口' && p.name===property)
      if(field){
        const handle:TypedValue={type:'int',value:invoke(adapters.krnln,10022,[receiver(name,fn.location)],'int',[tag.object])}
        return {field,unit:{type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])} as TypedValue}
      }
    }
    if (!window || (scopeOf(name) && scopeOf(name)?.get(name)?.location !== name)) return
    const foreign=foreignControls.get(name)
    const otherForm=forms.find(f=>f.name===name && f!==window)
    if(foreign&&objects.get(name)?.library.properties?.some(f=>f.owner===objects.get(name)?.name&&f.name===property))return
    if(otherForm || (foreign && ['标题','内容'].includes(property))){
      if(foreign)controlIndex(foreign.form,fn.location,foreign.form.controls[foreign.index].name,property)
      const field=adapters.krnln.properties?.find(p=>p.owner==='窗口' && p.name===(property==='内容'?'标题':property))
      if(!field)return
      const handle:TypedValue={type:'int',value:{kind:'widget',control:foreign?foreign.index+1:-1,form:foreign?.form.name??otherForm!.name}}
      return {field,unit:{type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])} as TypedValue}
    }
    if(['标题','内容'].includes(property))return
    const index=foreign?.index??window.controls.findIndex(c=>c.name===name && !!c.className)
    if (index<0) return
    const control=(foreign?.form??window).controls[index]
    if(property==='默认类型' && control.className==='BUTTON')property='类型'
    if(control.originalType==='超级按钮' && property==='通常图片')property='正常图片'
    const owner=control.adapter?.type==='树型框'&&property==='结束编辑文本'?'树型框':control.adapter?.type==='工具条'?'工具条':['按下图片','透明颜色','选中'].includes(property) && (control.originalType==='图形按钮'||control.originalType==='超级按钮') ? '图形按钮' : (property==='图片'||property==='类型'&&['按钮','图形按钮','超级按钮'].includes(control.originalType??'')) && control.className==='BUTTON' ? '按钮' : ['正常图片','点燃图片','禁止图片'].includes(property) && control.className==='BUTTON' ? '图形按钮' : control.standard?.type ?? (control.buttonStyle===3||control.buttonStyle===9 ? '选择框'
      :control.className==='EDIT' ? '编辑框' :control.className==='msctls_progress32' ? '进度条'
      :control.className==='SysListView32' ? '超级列表框' : '')
    if((property.startsWith('字体.')||['文本颜色','背景颜色','标记','底图'].includes(property))&&control.adapter&&adapters[control.adapter.id].properties?.some(p=>p.owner===control.adapter?.type&&p.name===property))return
    const fields=adapters.krnln.properties
    const field=fields?.find(p=>p.owner===(property==='字体'?'编辑框':owner) && p.name===property)
      ?? (property==='位置' ? undefined : fields?.find(p=>p.owner==='窗口' && p.name===property))
    if (!field) return
    const value=invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:index+1,form:foreign?.form.name}}],'object',[8])
    return {field,unit:{type:'object',value} as TypedValue}
  }
  function menuOwner(key:string,location:string):TypedValue {
    const foreign=foreignControls.get(key)
    if(foreign)return {type:'int',value:{kind:'widget',control:-1,form:foreign.form.name}}
    if(window?.controls.some(c=>c.name===key&&c.originalType==='超级菜单'))return formHandle
    return {type:'int',value:invoke(adapters.krnln,10283,[receiver(key,location)],'int',[5])}
  }
  function receiver(key: string, location: string): TypedValue {
    if (window && key===window.name && !scopeOf(key)) {
      return {type:'object',objectName:'窗口',value:invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:-1}}],'object',[8])}
    }
    const control = objects.get(key)?.control
    return control ? { type: 'int', value: { kind: 'widget', control, form:foreignControls.get(key)?.form.name } } : scalar(key, location)
  }
  const dimensions = new Map<string, NativeSlot>()
  const matrixWidths = new Map<string, number>()
  const initializers: NativeStatement[] = []
  const managedLocals: NativeSlot[] = []
  // Shared only across completed DLL calls in this function. Each call stages
  // its columns after evaluating arguments, so nested calls cannot alias them.
  const dllScratch = new Map<string,NativeArray>()
  let localCount = 0
  let position = 0
  let maxCallArgs = 0
  function comEvents(api:Library,owner:string,source:TypedValue,unit:string,location:string):NativeStatement[]{
    const calls:NativeStatement[]=[]
    for(const event of api.notifications?.[owner]??[]){
      const cb=[event.name,event.alias].flatMap(key=>key?functions.get('_'+unit+'_'+key)??[]:[]).find(f=>f.form===window||(!f.form&&forms.length===1))
      if(!cb)continue
      const signature=[[],['bool'],['int','int','int','int'],['object'],['text'],['object','int','int'],['int']][event.mode]
      if(!signature||cb.parameters.length!==signature.length||cb.parameters.some((p,i)=>p.type!==signature[i]||!!p.byRef!==(event.mode===1)||p.array||p.type==='object'&&p.objectName!==event.type)||cb.resultType)
        fail(location,unit+' 的'+event.name+'事件签名不匹配')
      const rt=source.type==='object'?5:8
      calls.push(invoke(api,-1,[source,formHandle,{type:'int',value:{kind:'callback',symbol:cb.symbol}},numberArg(event.id),numberArg(event.mode)],'int',[rt,8,8,1,1]))
      calls.push(invoke(api,event.op,[source],'int',[rt]))
    }
    return calls
  }
  function addLocal(name: string, type: NativeType, location: string, length?: number, indirect = false) {
    const target = { type, storage: 'local' as const, slot: localCount, length, indirect, location }
    if ((isManaged(type) || length === 0) && !indirect) managedLocals.push(target)
    locals.set(name, target)
    localCount += indirect ? 2 : storageSlots(type, length)
    return target
  }
  // Preserve source-level arity for diagnostics. The internal ABI passes a record
  // as one scalar (or one address for reference parameters) per leaf.
  const parameters = fn.parameters.flatMap(param => {
    if (param.objectName) objects.set(param.name,{name:param.objectName,library:param.objectName==='滑块条'?adapters.krnln:findOwner(param.objectName,libraries.enabled,param.location)!})
    if (!param.recordName) return [param]
    const record = records.get(param.recordName)!
    locals.records.set(param.name,param.array?{...record,arrayLength:0}:record)
    return [...record.fields].map(([key,type])=>({...param,single:type==='real' && record.singles?.has(key),byRef:param.byRef||(!param.array&&record.refs.has(key)),name:param.name+'.'+key,type:param.array&&record.lengths.has(key)?'bytes' as const:type,array:param.array||record.lengths.has(key)}))
  })
  // Return records through caller-owned destinations, before optional flags.
  if (fn.resultRecord) {
    locals.records.set('$return',fn.resultRecord)
    for (const [key,type] of fn.resultRecord.fields) parameters.push({
      name:'$return.'+key,type,single:fn.resultRecord.singles?.has(key),byRef:true,array:fn.resultRecord.lengths.has(key),optional:false,location:fn.location,
    })
  }
  // Procedure values are opaque, full-width references to project functions.
  const localCallbacks = new Map<string,string[]>()
  const procedures = new Map<string,number>()
  for (const param of parameters) {
    if (param.procedure) {
      procedures.set(param.name,localCount)
      localCount+=2
    } else addLocal(param.name, param.type, param.location, param.array ? 0 : undefined, param.byRef || param.array)
    if(param.integerBytes)locals.get(param.name)!.integerBytes=param.integerBytes
    if(param.byRef && !param.array && (param.type==='text'||param.type==='bytes'))locals.get(param.name)!.addressedBuffer=true
    if(param.byRef && !param.array && (param.type==='long'||param.type==='real'))locals.get(param.name)!.addressedWide=true
    if (param.single) locals.get(param.name)!.single = true
    if(param.menu)locals.get(param.name)!.menu=true
  }
  if(fn.instance){
    for(const key of fn.instance.fields.keys()){
      fn.assemblyVars.set(key,locals.get('$self.'+key)!)
      const type=fn.instance.objectTypes?.get(key)
      if(type)objects.set(key,{name:type,library:findOwner(type,libraries.enabled,fn.location)!})
    }
    for(const [name,nested] of fn.instance.nested??[])fn.assemblyVars.records.set(name,nested)
  }
  const omitted = new Map<string, NativeSlot>()
  for (const param of parameters) {
    if (param.optional) {
      const flag = {storage:'local' as const,slot:localCount++,type:'bool' as const}
      omitted.set(param.name,flag)
      if (param.recordName) omitted.set(param.name.split('.')[0],flag)
    }
  }
  // 省略的参考参数借用本次调用独有的零初值，退出时由本帧清理。
  for (const param of parameters) {
    if (!param.optional || (!param.byRef && !param.array)) continue
    const slot = locals.get(param.name)!.slot
    const length = param.array ? 0 : undefined
    const fallback = addLocal('#' + param.name, param.type, param.location, length)
    initializers.push({ kind: 'clear', slot: fallback.slot, bytes: storageSlots(param.type, length) * 4 })
    initializers.push({ kind: 'defaultReference', slot, fallback: fallback.slot, omitted: omitted.get(param.name)! })
  }

  // A by-value record owns a copy of each member array. Keep the incoming
  // descriptor alive in its argument slot, including when the argument was omitted.
  for (const param of parameters) {
    if (!param.recordName || !param.array || param.byRef || !param.name.includes('.') || fn.parameters.some(p=>p.array&&p.name===param.name.split('.')[0])) continue
    const [,...parts]=param.name.split('.')
    if (!records.get(param.recordName)!.lengths.has(parts.join('.'))) continue
    const source=locals.get(param.name)!
    locals.delete(param.name)
    const dest=addLocal(param.name,param.type,param.location,0)
    initializers.push({kind:'clear',slot:dest.slot,bytes:storageSlots(param.type,0)*4})
    initializers.push(invoke(adapters.krnln,10104,[
      {type:'int',value:{kind:'arrayPointer',array:{...dest,length:0}}},
      {type:'int',value:{kind:'arrayPointer',array:{...source,length:0}}},
      numberArg(tag[param.type])],'int',[1,1,1]))
  }

  function visibleFunction(name: string, location: string): SourceFunction {
    const [formName,methodName]=name.split('.')
    if(methodName && !scopeOf(formName)){
      const qualified=functions.get(methodName)?.find(candidate=>candidate.form?.name===formName && (candidate.module===fn.module || candidate.exported || candidate.projectInternal || (legacyReferenceTemps && candidate.form.controls.some(c=>methodName.startsWith('_'+c.name+'_'))) || candidate.form.menuEvents?.includes(methodName)))
      if(qualified)return qualified
    }
    const group = functions.get(name)
    if (!group) fail(location, '未知子程序「' + name + '」', 'call.unknown')
    const target = group.find(candidate => candidate.module === fn.module) ?? group.find(candidate => candidate.exported || candidate.projectInternal)
    if (!target) fail(location, '子程序「' + name + '」未公开，声明在 ' + group[0].location, 'call.private')
    return target
  }

  function missing(name: string, index: number, location: string): never {
    const target = visibleFunction(name, location)
    const param = target.parameters[index]
    const expected = param ? typeName[param.type] + (param.array ? '数组' : '') : '无此形参'
    return fail(location, '子程序「' + name + '」第 ' + (index + 1) + ' 个参数需要' + expected + '，实际缺少实参，声明在 ' + (param?.location ?? target.location), 'call.missing')
  }

  function foreignCallback(callback:SourceFunction,location:string,stackArgs=callback.parameters.length):TypedValue {
    const args=callback.parameters.length
    if(args>3 || args>stackArgs || callback.parameters.some(p=>p.optional||p.byRef||p.array||p.type!=='int') ||
       (callback.resultType && !['int','bool'].includes(callback.resultType)))fail(location,'DLL 回调仅支持至多三个整数参数及整数或逻辑返回值')
    return {type:'int',value:{kind:'callback',symbol:callback.symbol,foreign:{form:callback.form?.name,args,stackArgs}}}
  }

  // Class callback fields store a project-local selector, never a raw code address.
  function textHandlers(){
    return [...functions.values()].flat().filter(h=>!h.instance&&!h.resultType&&h.parameters.length===1&&
      h.parameters.every(p=>p.type==='text'&&!p.byRef&&!p.optional&&!p.array)&&h.form&&legacyReferenceTemps)
  }
  // Only pass a typed project callback directly to the matching linked wrapper.
  // The wrapper receives a machine-sized slot, never an integer code address.
  const ecCallbacks = [
    {wrapper:'校验_取md5_进度',call:'__ycVisitPercent',params:['int'],result:undefined},
    {wrapper:'程序_执行整数子程序1',call:'__ycCallInt',params:['int','int','int'],result:'int'},
    {wrapper:'程序_Call',call:'__ycCallFive',params:Array<string>(5).fill('int'),result:'int'},
    {wrapper:'调用子程序_',call:'__ycCallMany',params:Array<string>(15).fill('int'),result:'int'},
    {wrapper:'调用子程序_数组',call:'__ycCallMany',params:Array<string>(15).fill('int'),result:'int'},
    {wrapper:'程序_执行整数子程序',call:'__ycCallInt',params:['int','int','int'],result:'int'},
    {wrapper:'程序_执行文本子程序',call:'__ycCallText',params:['text','text','int'],result:'text'},
    {wrapper:'时钟_创建',call:'__ycStartTimer',params:['int','int','int','int'],result:undefined,op:12280,inputs:3},
    {wrapper:'窗口_屏蔽编辑框右键',call:'__ycEditMenu',params:[],result:undefined,op:12288,inputs:1},
    {wrapper:'窗口_屏蔽浏览器右键',call:'__ycBrowserMenu',params:[],result:undefined,op:12289,inputs:1},
    {wrapper:'窗口_热键注册',call:'__ycHotKey',params:['int','int','int','int'],result:undefined,op:12297,inputs:4},
    {wrapper:'窗口_注册窗口热键',call:'__ycBindShortcut',params:['int','int','int'],result:undefined,op:12406,inputs:5},
    {wrapper:'窗口_监视锁屏_注册',call:'__ycLockEvent',params:['int'],result:undefined,op:12298,inputs:1},
    {wrapper:'鼠标_添加鼠标移入移出事件',call:'__ycMouseBind',params:[],result:undefined,op:12350,inputs:2},
    {owner:'类_任务栏自身',wrapper:'事件_任务栏按钮被创建',call:'__ycThumbCreated',tail:'参数_窗口句柄',params:['int'],result:undefined,op:12402,inputs:1},
    {owner:'类_任务栏自身',wrapper:'事件_任务栏按钮被单击',call:'__ycThumbClick',tail:'参数_窗口句柄',params:['int','int'],result:undefined,op:12403,inputs:1},
    {owner:'文件拖放',wrapper:'拖放对象_注册',call:'__ycDropListen',tail:'窗口句柄, 选择 (使用Unicode字符集, 1, 0)',params:['text'],result:undefined,op:12408,inputs:2},
    {owner:'类_屏蔽菜单',wrapper:'初始化',call:'__ycBlockMenu',tail:'窗口句柄',params:[],result:undefined,op:12411,inputs:1},
    {owner:'类_托盘',wrapper:'挂接事件',call:'__ycTrayEvent',tail:'集_窗口句柄',params:['int'],result:undefined,op:12412,inputs:1},
    {owner:'类_任务栏',wrapper:'监视全屏',call:'__ycFullScreen',tail:'窗口句柄',params:['int'],result:undefined,op:12414,inputs:1},
    {owner:'类_任务栏',wrapper:'注册热键',call:'__ycApplicationKey',tail:'功能键, 主热键',params:[],result:undefined,op:12500,inputs:2,assign:'_ycTaskShortcut'},
    {wrapper:'窗口_监视热键_注册',call:'__ycShortcutEvents',params:['int','int','int'],result:undefined,op:12502,inputs:1},
    {owner:'外部树型框',wrapper:'查找项目_外部',call:'__ycTreeReport',tail:'搜索进度文本, 0',params:['text','int'],result:undefined},
    {owner:'类_XMLHTTP',wrapper:'置onreadystatechange',call:'__ycXmlReady',tail:'对象',params:[],result:undefined,op:12442,inputs:1},
    {owner:'类_FTP',wrapper:'进度下载',call:'__ycFtpProgress',tail:'已下载, 速度, 百分比',params:['long','int','int'],result:undefined},
    {wrapper:'进程通信_接收端_开始监听',call:'__ycListenPacket',params:[],result:undefined,op:12470,inputs:1},
    {owner:'类_时钟',wrapper:'创建',call:'__ycPeriodic',tail:'集_时钟周期, 时钟参数',params:['int','bool'],result:undefined,op:12477,inputs:2,assign:'hTimer'},
    {owner:'类_线程池',wrapper:'启动',call:'__ycWorkers',tail:'线程数, 超时返回',params:['int'],result:undefined,op:12478,inputs:2,assign:'成员_线程池IOCP'},
    {wrapper:'系统_取DOS执行结果',call:'__ycConsoleText',params:['text'],result:'bool',op:12604,inputs:2,output:'text'},
    {wrapper:'系统_取DOS执行结果T',call:'__ycConsoleBytes',params:['text'],result:'bool',op:12605,inputs:2,output:'bytes'},
    {wrapper:'剪贴板_监听',call:'__ycWatchClipboard',params:['int','int','int','int'],result:'int',op:12475,inputs:1},
    {wrapper:'窗口_按类名枚举',call:'__ycVisitWindow',params:['int','int'],result:undefined},
    {wrapper:'EnumParenthwnd',call:'__ycVisitParent',params:['int'],result:'int'},
  ] as const
  function ecCallback(target:SourceFunction,param:string){
    const owner=target.instance&&/^_ycModule\d+_(.+)\.eyc:\d+$/.exec(target.location)?.[1]
    if(owner)
      return ecCallbacks.find(c=>'owner' in c&&owner===c.owner&&target.instance?.name===c.owner&&
        target.instance.methods?.get(c.wrapper)?.name===target.name&&
        target.lines.some(line=>{
          const marker=c.call+' ('+param+', '+c.tail+')'
          if('assign' in c)return line.text===c.assign+' = '+marker
          return line.text===marker||line.text==='.如果真 ('+marker+')'
        }))
    if(!/^_ycModule\d+_/.test(target.name))return
    return ecCallbacks.find(c=>!('owner' in c)&&target.name.endsWith('_'+c.wrapper)&&
      target.lines.some(line=>line.text.includes(c.call+' ('+param+',')))
  }
  function worker(target:SourceFunction){
    return /^_ycModule\d+_线程_启动/.test(target.name)&&target.parameters[1]?.name==='_yc回调参数数'&&
      target.lines.some(line=>line.text.includes('__ycLaunch ('))
  }
  function fileCallbackArity(target:SourceFunction,param:string){
    if(!/^_ycModule\d+_文件_(枚举1|枚举_队列|枚举EX|搜索_深度)$/.test(target.name)||
       !target.lines.some(line=>line.text.startsWith('__ycVisitFile ('+param+',')))return 0
    return target.name.endsWith('搜索_深度')?1:2
  }
  function bindCall(name: string, args: Expr[], location: string, destination?: string, target=visibleFunction(name, location)): NativeCall {
    if(legacyReferenceTemps && args.length>target.parameters.length &&
       args.slice(target.parameters.length).every(arg=>arg.kind==='omitted')) args=args.slice(0,target.parameters.length)
    let job:SourceFunction|undefined
    const ecAddress=target.instance?.name==='类_屏蔽菜单'&&ecCallback(target,'回调子程序')?.call==='__ycBlockMenu'?'回调子程序':
      /^_ycModule\d+_EnumParenthwnd$/.test(target.name)&&ecCallback(target,'EnumParentProc')?.call==='__ycVisitParent'?'EnumParentProc':
      target.instance?.name==='外部树型框'&&ecCallback(target,'搜索状态回调Call')?.call==='__ycTreeReport'?'搜索状态回调Call':undefined
    if(ecAddress){
      // Recognize the EC spelling 到整数 (&fn) before lowering. No numeric
      // address is materialized. The normal typed callback checks still apply.
      const index=target.parameters.findIndex(p=>p.procedure&&p.name===ecAddress)
      const value=args[index]
      if(value?.kind==='call'&&value.name==='到整数'&&value.args.length===1||
         value?.kind==='number'&&!value.isFloat&&value.value===0n){
        args=args.slice()
        args[index]=value.kind==='call'?value.args[0]:{kind:'omitted'}
      }
    }
    const linked=target.name.replace(/^_ycModule\d+_/,'')
    const remembers=(linked==='程序_取子程序地址'||linked==='取指针地址_子程序指针')&&
      target.parameters[0]?.name==='_yc目标'&&target.lines.some(line=>line.text==='返回 (__ycRemember (_yc目标, _yc个数))')
    if(linked!==target.name&&(worker(target)||remembers||
       (linked==='程序_取参数个数'&&target.parameters[0]?.name==='_yc静态参数个数')||
       (/^(程序_执行整数子程序1|程序_Call|调用子程序_|调用子程序_数组)$/.test(linked)&&ecCallback(target,target.parameters[0]?.name)))){
      const first=args[0]
      const ref=first?.kind==='call'&&['到整数','到数值'].includes(first.name)&&first.args.length===1?first.args[0]:first
      if(ref?.kind!=='var'||!ref.name.startsWith('&'))return fail(location,linked+' 只接受可验证的工程内子程序引用')
      const cb=visibleFunction(ref.name.slice(1),location)
      const n=cb.parameters.length
      const count:Expr={kind:'number',value:BigInt(n),isFloat:false,rawText:String(n)}
      if(remembers){
        if(args.length!==1||cb.form||cb.instance||cb.resultRecord||cb.resultType!=='int'||n>5||
           cb.parameters.some(p=>p.byRef||p.generic||p.optional||p.procedure||p.recordName||p.array||p.type!=='int'))
          return fail(location,'回调编号仅支持最多五个整数型值参数并返回整数的独立工程子程序')
        job=cb
        args=[ref,count]
      }else if(linked==='程序_取参数个数'){
        if(cb.instance||cb.resultRecord||cb.parameters.some(p=>p.recordName||p.optional||p.generic))return fail(location,'不能确定该子程序的固定参数个数')
        const words=cb.parameters.reduce((s,p)=>s+(!p.byRef&&!p.array&&(p.type==='long'||p.type==='real')?2:1),0)
        args=[{...count,value:BigInt(words),rawText:String(words)},...args.slice(1)]
      }else if(worker(target)){
        job=cb
        const capacity=linked.startsWith('线程_启动_')?10:linked.includes('多参')?5:1
        const family=linked.endsWith('_4字节')?['int','bool']:linked.endsWith('_8字节')?['long','real']:
          linked==='线程_启动_文本型'?['text','bytes']:null
        if(cb.instance||cb.resultRecord||cb.form&&cb.form!==fn.form||n>capacity||cb.resultType&&cb.resultType!=='int'||
            cb.parameters.some((p,i)=>p.optional||p.array||p.byRef||p.generic||p.recordName||p.procedure||
              (family?!family.includes(p.type):p.type!==(linked.endsWith('多参_文本型')&&i>0?'text':'int'))))
          return fail(location,linked+' 需要匹配的工程内线程子程序，参数应为值类型，返回整数或无返回值')
        const offset=capacity===10?3:1
        if(args.slice(offset+n,offset+capacity).some(a=>a.kind!=='omitted'))return fail(location,'传入的线程参数超过回调声明的个数')
        args=[ref,count,...args.slice(1)]
      }else{
        if((linked==='程序_Call'||linked==='调用子程序_')&&args.slice(n+1).some(arg=>arg.kind!=='omitted'))
          return fail(location,'传入的参数超过回调声明的个数')
        args=[ref,...args.slice(1)]
      }
    }
    if(/^_ycModule\d+_网页_断点续传W?$/.test(target.name)&&target.lines.some(l=>l.text.startsWith('__ycResume ('))){
      const callback=args[2]
      if(callback&&callback.kind!=='omitted'&&!(callback.kind==='number'&&!callback.isFloat&&callback.value===0n))
        return fail(location,'断点续传不支持整数形式的回调地址，请省略交互回调函数')
    }
    const prepareRow:NativeStatement[]=[],writeRow:NativeStatement[]=[]
    const types = target.parameters.map(param=>param.type)
    const flags: TypedValue[] = []
    const inputs = Array.from({ length: Math.max(args.length, target.parameters.length) }, (_, index): TypedValue | TypedValue[] => {
      const arg = args[index]
      const param = target.parameters[index]
      const label = '子程序「' + name + '」第 ' + (index + 1) + ' 个参数'
      const absent = !arg || arg.kind === 'omitted'
      if (param?.recordName) {
        if (absent && !param.optional) missing(name,index,location)
        const row = arg?.kind === 'arrayIdx' && !param.array ? arg : undefined
        const fromCall=arg?.kind==='call' && !param.array && (!param.byRef||legacyReferenceTemps)
          ? saveRow(records.get(param.recordName)!,arg,location,prepareRow):undefined
        const key = fromCall ?? row?.arrayName ?? (arg?.kind === 'var' ? arg.name : arg?.kind==='ctrlProp' ? arg.objectName+'.'+arg.propertyName : '')
        const actual = rowRecord(key)
        const wanted=records.get(param.recordName)!
        let ancestor=actual
        if(legacyReferenceTemps && actual && actual.arrayLength===undefined && wanted.baseClass===actual.name && wanted.classTag && wanted.fields.size===actual.fields.size){
          const source=variable(key+'._ycClassTag',location)
          prepareRow.push({kind:'if',condition:{kind:'binary',operator:'!=',left:{kind:'load',source},right:numberArg(wanted.classTag).value},
            yes:[{kind:'runtimeError',message:location+'：实际对象不是「'+wanted.name+'」'}],no:[]})
          ancestor=wanted
        }
        while(ancestor?.baseClass && ancestor.name!==param.recordName)ancestor=records.get(ancestor.baseClass)
        if (!absent && ((ancestor?.name !== param.recordName) || (param.array || !!row) !== (actual?.arrayLength !== undefined)))
          fail(location,label + '需要' + param.recordName,'call.type')
        if(row && actual && (actual.lengths.size || row.indexExprs.length!==1 || !['var','number'].includes(row.indexExprs[0].kind))){
          const index=recordIndex(row,actual,location,prepareRow)
          const temp=saveRow(actual,row,location,prepareRow,index)
          return [...records.get(param.recordName)!.fields].map(([field,type]):TypedValue=>{
            if(param.optional)flags.push(numberArg(0))
            if(param.byRef||wanted.refs.has(field)){
              const array=arrayVariable({kind:'var',name:key+'.'+field},location,'结构传参')
              writeRow.push({kind:'storeElement',target:{array,index,location},value:rowValue(temp,field,actual,location).value})
            }
            if(actual.lengths.has(field)){
              const array=arrayVariable({kind:'var',name:temp+'.'+field},location,'结构传参')
              return {type,value:{kind:'arrayPointer',array}}
            }
            const slot=variable(temp+'.'+field,location)
            return {type,value:param.byRef||wanted.refs.has(field)?{kind:'address',target:slot}:{kind:'load',source:slot}}
          })
        }
        return [...records.get(param.recordName)!.fields].map(([field,type]): TypedValue => {
          if (param.optional) flags.push(numberArg(Number(absent)))
          if (absent) return {type,value:zero}
          if (row) {
            if(actual!.lengths.size)return fail(location,'带数组成员的结构行需先取到结构变量中')
            if (row.indexExprs.length !== 1 || !['var','number'].includes(row.indexExprs[0].kind))
              return fail(location,label+'需要简单的结构数组下标')
            const target=element({...row,arrayName:key+'.'+field},location)
            return {type,value:param.byRef||wanted.refs.has(field)?{kind:'address',target}:{kind:'element',target}}
          }
          const array = param.array || actual!.lengths.has(field)
          const slot = variable(key+'.'+field,location,array)
          if (array) return {type:slot.type,value:{kind:'arrayPointer',array:{...slot,length:slot.length!}}}
          return {type,value:param.byRef||wanted.refs.has(field)?{kind:'address',target:slot}:{kind:'load',source:slot}}
        })
      }
      if (param?.optional) flags.push({ type: 'bool', value: { kind: 'literal', value: Number(absent) } })
      if (absent) {
        if (!param?.optional) missing(name, index, location)
        // Procedure slots are pointer-sized. A 32-bit store into a Win64
        // stack argument would leave stale high bits from the previous call.
        return { type: param.procedure?'long':param.type, value: zero }
      }
      if(param?.textHandler){
        if(arg.kind!=='var'||!arg.name.startsWith('&'))return fail(location,label+'需要工程内子程序地址')
        const index=textHandlers().indexOf(visibleFunction(arg.name.slice(1),location))
        if(index<0)return fail(location,label+'需要单文本参数窗口回调')
        return numberArg(index+1)
      }
      if (param?.procedure) {
        if (arg.kind !== 'var') return fail(location,label + '需要子程序指针')
        if(job&&index===0)return {type:'int',value:{kind:'callback',symbol:job.symbol}}
        const slot = procedures.get(arg.name)
        const count=fileCallbackArity(target,param.name)
        if(slot!==undefined && (worker(fn)||count||fileCallbackArity(fn,arg.name)||ecCallback(target,param.name)||ecCallback(fn,arg.name)))return fail(location,label+'需要直接指定工程内回调')
        if (slot !== undefined) return {type:'int',value:{kind:'callback',symbol:'',slot}}
        if (!arg.name.startsWith('&')) return fail(location,label + '需要工程内子程序地址')
        const callback = visibleFunction(arg.name.slice(1),location)
        const signature=ecCallback(target,param.name)
        if(signature){
          if(callback.instance||callback.resultType!==signature.result||callback.resultRecord||
             (callback.parameters.length!==signature.params.length&&!(signature.call==='__ycStartTimer'&&!callback.parameters.length)&&
               !(['__ycCallFive','__ycCallMany'].includes(signature.call)&&callback.parameters.length<signature.params.length))||
             callback.parameters.some((p,i)=>p.type!==signature.params[i]||!!p.byRef!==(signature.call==='__ycFtpProgress'&&i===0)||p.array||p.optional||p.generic||p.procedure||p.recordName)||
             (callback.form&&callback.form!==fn.form))
            return fail(location,label+(signature.call==='__ycVisitPercent'?'需要 1 个整数型值参数、无返回值的工程内进度回调':
              signature.call==='__ycFtpProgress'?'需要长整数型参考参数、两个整数型值参数、无返回值的工程内下载回调':
              '工程内回调签名不匹配，应为 ('+signature.params.join(', ')+') → '+(signature.result??'无返回值')))
          return {type:'int',value:{kind:'callback',symbol:callback.symbol}}
        }
        if(count){
          if(callback.instance || callback.resultType || callback.resultRecord || callback.parameters.length!==count ||
             callback.parameters.some(p=>p.type!=='text'||p.optional||p.byRef||p.array||p.generic) ||
             (callback.form && callback.form!==fn.form))
            return fail(location,label+'需要 '+count+' 个文本型值参数、无返回值的工程内回调')
          return {type:'int',value:{kind:'callback',symbol:callback.symbol}}
        }
        if(target.lines.some(l=>{
          const call=/^[^()]*?([\p{L}_][\p{L}0-9_]*)\s*\((.*)\)/u.exec(l.text)
          return call && dlls.get(call[1])?.entry==='CreateThread' && call[2].split(',')[2]?.trim()===param.name
        }))return foreignCallback(callback,location,1)
        if (callback.parameters.length || callback.resultType) return fail(location,label + '需要无参、无返回值的子程序')
        return {type:'int',value:{kind:'callback',symbol:callback.symbol}}
      }
      if (param?.array) {
        if (arg.kind==='arrayLit' && !param.generic && !param.byRef) return {type:types[index],value:literalArray(arg,types[index],location)}
        if(arg.kind==='call'&&!param.generic&&!param.byRef&&param.type!=='object'){
          const tmp='$resultArray'+localCount
          const slot=addLocal(tmp,param.type,location,0)
          initializers.push({kind:'clear',slot:slot.slot,bytes:storageSlots(param.type,0)*4})
          const result=bridgeCall(arg,location,tmp)
          if(!result || result.value.kind!=='runtime')return fail(location,label+'需要返回数组的方法')
          return {type:param.type,value:{kind:'arrayPointer',array:{...slot,length:0},populate:result.value}}
        }
        const array = arrayVariable(arg, location, label)
        if (param.generic && array.type !== 'object') types[index]=array.type
        if (array.type !== types[index] || (param.objectName && (arg.kind !== 'var' || objects.get(arg.name)?.name !== param.objectName))) {
          fail(location, label + '需要' + typeName[param.type] + '数组，实际为' + typeName[array.type] + '数组，声明在 ' + param.location, 'call.type')
        }
        return { type: types[index], value: { kind: 'arrayPointer', array } }
      }
      if (window && param?.objectName && (!param.byRef||legacyReferenceTemps) && arg.kind==='var' && !scopeOf(arg.name)) {
        const unitArgument=(value:NativeValue):TypedValue=>{
          if(!param.byRef)return {type:'object',objectName:param.objectName,value}
          const temporary=addLocal('$widgetRef'+localCount,'object',location)
          initializers.push({kind:'store',target:temporary,value:zero})
          return {type:'object',value:{kind:'address',target:temporary,initialValue:value}}
        }
        if(param.objectName==='分隔条'){
          const slot=window.controls.findIndex(c=>c.name===arg.name&&c.originalType==='分隔条')
          if(slot>=0)return unitArgument(invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:slot+1}}],'object',[8]))
        }
        const widget=objects.get(arg.name)
        if(widget?.control && widget.name===param.objectName && [adapters.cncalendar,adapters.iext,adapters.egrid,adapters.iext2,adapters.codestyleedit].includes(widget.library)){
          return unitArgument(invoke(widget.library,20001,[receiver(arg.name,location)],'object',[8]))
        }
        const index = window.controls.findIndex(c=>c.name===arg.name && !c.adapter)
        const cls = window.controls[index]?.className
        const type = arg.name===window.name?'窗口':cls==='BUTTON'?window.controls[index].originalType:cls==='msctls_trackbar32'?'滑块条':cls==='STATIC'?'标签':cls==='EDIT'?'编辑框':undefined
        if (type===param.objectName) {
          const handle:TypedValue={type:'int',value:{kind:'widget',control:index<0?-1:index+1}}
          if(type==='窗口')return unitArgument(invoke(adapters.krnln,10289,[handle,numberArg(forms.findIndex(f=>f.name===arg.name)+1)],'object',[8,1]))
          return unitArgument(invoke(adapters.krnln,10029,[handle],'object',[8]))
        }
      }
      const unsupportedType = arg.kind === 'number' && arg.isFloat && !param?.generic && param?.type !== 'real' && (param?.type!=='int'||param.byRef) ? '小数型' : undefined
      const raw = unsupportedType ? undefined : lowerValue(arg, location)
      const temporaryRef = legacyReferenceTemps && param?.byRef && raw && raw.value.kind!=='load' && raw.value.kind!=='element'
      const input = raw && coerce(raw, (param?.byRef && !temporaryRef) || param?.generic ? undefined : param?.type)
      const actual = input ? typeName[input.type] : unsupportedType
      if (!param) fail(location, label + '多余，期望 ' + target.parameters.length + ' 个参数，实际传入' + actual + '，声明在 ' + target.location, 'call.extra')
      if (param.objectName && input?.objectName !== param.objectName) fail(location,label + '需要' + param.objectName,'call.type')
      if (param.generic && input && input.type !== 'object') types[index]=input.type
      if (!input || input.type !== types[index]) {
        fail(location, label + '「' + param.name + '」需要' + typeName[param.type] + '，实际为' + actual + '，声明在 ' + param.location, 'call.type')
      }
      if (param.byRef) {
        const { value } = input
        if ((arg.kind !== 'var' && arg.kind !== 'arrayIdx' && arg.kind !== 'ctrlProp') || (value.kind !== 'load' && value.kind !== 'element')) {
          // Original .e calls can pass a computed scalar by reference. Populate
          // the temporary at the call site (including loops), never on entry.
          if(legacyReferenceTemps && (input.type!=='object'||!!param.objectName) && !param.array && !param.procedure){
            const temporary=addLocal('$ref'+localCount,input.type,location)
            if(isManaged(input.type))initializers.push({kind:'store',target:temporary,value:zero})
            return {type:input.type,value:{kind:'address',target:temporary,initialValue:value}}
          }
          fail(location, label + '「' + param.name + '」需要可写的参考变量或数组元素', 'call.reference')
        }
        if(value.kind==='load'&&!param.generic){
          const slot=value.source
          if((slot.integerBytes??4)!==(param.integerBytes??4)||!!slot.single!==!!param.single)
            fail(location,label+'「'+param.name+'」参考参数与实参的存储宽度不一致','call.reference')
          if(slot.type==='real'||slot.type==='long')slot.addressedWide=true
          if(slot.type==='text'||slot.type==='bytes')slot.addressedBuffer=true
        }
        return { type: input.type, value: { kind: 'address', target: value.kind === 'load' ? value.source : value.target } }
      }
      return param.single ? { ...input, value: storedValue(param, input.value) } : input
    }).flat()
    if(job&&linked.startsWith('线程_启动_')){
      for(const [i,p] of job.parameters.entries()){
        const k=i+4
        if(!args[k]||args[k].kind==='omitted'){
          types[k]=p.type
          inputs[k]={type:p.type,value:zero}
        }else if(inputs[k].type!==p.type)return fail(location,'线程实参类型与第 '+(i+1)+' 个回调参数不一致')
      }
    }
    if (target.resultRecord) {
      if (!destination || scopeOf(destination)?.records.get(destination)?.name !== target.resultRecord.name)
        fail(location,'需要将返回值赋给「'+target.resultRecord.name+'」变量','record.assignment')
      for (const [key,type] of target.resultRecord.fields) {
        if (target.resultRecord.lengths.has(key)) {
          const array = arrayVariable({kind:'var', name:destination+'.'+key},location,'结构返回值')
          inputs.push({type,value:{kind:'arrayPointer',array}})
        } else inputs.push({type,value:{kind:'address',target:variable(destination+'.'+key,location)}})
      }
    }
    inputs.push(...flags)
    maxCallArgs = Math.max(maxCallArgs, inputs.length)
    return { kind: 'call', ...(prepareRow.length?{prepareRow,writeRow}:{}), form:target.form && target.form!==window?target.form.name:undefined, name: instantiate(target, types), single: target.single, args: inputs, resultType: target.resultRecord ? undefined : target.resultType, location }
  }

  function scopeOf(name: string): VariableMap | undefined {
    return [locals, fn.assemblyVars, globals].find(scope => scope.has(name) || scope.records.has(name))
  }

  function variable(name: string, location: string, allowArray = false): NativeSlot & { type: NativeType } {
    if (procedures.has(name)) fail(location,'子程序指针不可当作整数或普通变量使用')
    const root = name.split('.')[0]
    const scope = scopeOf(root)
    const variable = scope?.get(name)
    if (!variable && scope?.records.has(root)) fail(location, '需要有效的自定义类型成员「' + name + '」', 'record.member')
    if (!variable) fail(location, '未知变量「' + name + '」')
    if (variable.length !== undefined && !allowArray) fail(location, '数组「' + name + '」需要下标', 'array.index')
    return variable
  }

  function recordColumns(expr: Expr | undefined,location:string):NativeArray[]|undefined {
    const name=expr?.kind==='ctrlProp'?expr.objectName+'.'+expr.propertyName:expr?.kind==='var'?expr.name:''
    if(!name)return
    const record = rowRecord(name)
    if (record?.arrayLength === undefined) return
    return [...record.fields.keys()].map(key=>{
      const slot=variable(name+'.'+key,location,true)
      return {...slot,length:slot.length!}
    })
  }

  function literalItems(expr: Extract<Expr,{kind:'arrayLit'}>, type: NativeType, location: string) {
    return expr.elementExprs.map(item=>{
      const result=widen(lowerValue(item,location),type)
      if (result.type!==type || type==='object') fail(location,'数组成员需要'+typeName[type],'call.type')
      return result
    })
  }
  function literalArray(expr: Extract<Expr,{kind:'arrayLit'}>, type: NativeType, location: string): NativeValue {
    const items=literalItems(expr,type,location)
    const slot=addLocal('$literal'+localCount,type,location,0)
    initializers.push({kind:'clear',slot:slot.slot,bytes:storageSlots(type,0)*4})
    return {kind:'arrayPointer',array:{...slot,length:0},literal:{items,location}}
  }

  function arrayVariable(expr: Expr | undefined, location: string, command: string): NativeArray {
    if(expr?.kind==='ctrlProp'&&scopeOf(expr.objectName)?.records.has(expr.objectName))
      expr={kind:'var',name:expr.objectName+'.'+expr.propertyName}
    const columns = recordColumns(expr,location)
    const array = columns && (command==='取数组成员数'||command==='取数组下标') ? columns[0] : expr?.kind === 'var' ? variable(expr.name, location, true) : undefined
    if (array?.length === undefined) fail(location, command + '需要一个数组变量', 'array.expected')
    return { ...array, columns:array.columns ?? (expr?.kind==='var'?matrixWidths.get(expr.name):undefined), length: array.length }
  }

  function element(expr: Extract<Expr, { kind: 'arrayIdx' }>, location: string): NativeElement {
    const array = variable(expr.arrayName, location, true)
    const length = array.length
    if (length === undefined) fail(location, '「' + expr.arrayName + '」不是数组变量', 'array.expected')
    const columns = dimensions.get(expr.arrayName)
    if ((array.depth || !length) && expr.indexExprs.length===3){
      const [row,col,plane]=expr.indexExprs.map(e=>coerce(lowerValue(e,location),'int'))
      if([row,col,plane].some(v=>v.type!=='int'))return fail(location,'三维数组需要整数型下标')
      const view={...array,length}
      const width:TypedValue=array.columns?numberArg(array.columns):{type:'int',value:{kind:'arrayWidth',array:view}}
      const depth:TypedValue=array.depth?numberArg(array.depth):{type:'int',value:{kind:'arrayDepth',array:view}}
      const offset=runtimeValue('tableIndex','int',row,col,width)
      return {array:view,index:runtimeValue('tableIndex','int',offset,plane,depth).value,location}
    }
    if ((columns || array.columns || !length) && expr.indexExprs.length === 2) {
      const [row, col] = expr.indexExprs.map(e => coerce(lowerValue(e, location),'int'))
      if (row.type !== 'int' || col.type !== 'int') fail(location, '数组下标需要整数型', 'array.index')
      const index = runtimeValue('tableIndex', 'int', row, col, { type: 'int', value: array.columns ? numberArg(array.columns).value : columns ? {kind:'load',source:columns} : {kind:'arrayWidth',array:{...array,length}} })
      return { array: { ...array, length }, index: index.value, location }
    }
    if (expr.indexExprs.length !== 1) fail(location, '当前仅支持一维下标', 'array.index')
    const index = coerce(lowerValue(expr.indexExprs[0], location),'int')
    if (index.type !== 'int') fail(location, '数组下标需要整数型', 'array.index')
    if (index.value.kind === 'literal' && (index.value.value < 1 || (length > 0 && index.value.value > length))) {
      fail(location, '数组「' + expr.arrayName + '」下标越界，' + (length ? '应在 1 至 ' + length + ' 之间' : '下标从 1 开始'), 'array.range')
    }
    return { array: { ...array, length }, index: index.value, location }
  }

  function unpackMember(source:Extract<Expr,{kind:'arrayIdx'}>,record:RecordType,field:string,location:string){
    const type=record.fields.get(field)!
    const name='$memberArray'+localCount
    const temp=addLocal(name,type,location,0)
    initializers.push({kind:'clear',slot:temp.slot,bytes:storageSlots(type,0)*4})
    const target=element(source,location)
    const unpack=invoke(adapters.krnln,12203,[{type:'int',value:{kind:'arrayPointer',array:{...temp,length:0}}},
      numberArg(tag[type]),{type:'bytes',value:{kind:'element',target}},numberArg(record.lengths.get(field)!)],'int',[8,1,4,1])
    return {unpack,name}
  }

  // A fixed array nested in a record array is stored as one managed payload
  // per row. Decode with the normal record codec and stage only plain integers.
  function dllColumn(column: NativeArray, first: number, rows: number, count: number, ordinal: number,
    location: string, before: NativeStatement[], after: NativeStatement[]): NativeSlot {
    const fixed = (role:string,n:number):NativeArray => {
      const key = role+ordinal+'_'+n
      const existing = dllScratch.get(key)
      if (existing) return existing
      const array = {...addLocal('$dllArray'+localCount,'int',location,n),length:n}
      dllScratch.set(key,array)
      return array
    }
    const flat = fixed('column',rows * count), row = fixed('row',count)
    const cursor = addLocal('$dllRow'+localCount,'int',location)
    const index:NativeValue = {kind:'load',source:cursor}
    const literal = (value:number):NativeValue => ({kind:'literal',value})
    const increment = (value:NativeValue,n:number):NativeValue => ({kind:'binary',operator:'+',left:value,right:literal(n)})
    const pointer:TypedValue = {type:'int',value:{kind:'arrayPointer',array:row}}
    const target = {array:column,index:increment(index,first),location}
    const read = invoke(adapters.krnln,10324,[pointer,numberArg(tag.int),
      {type:'bytes',value:{kind:'element',target}},numberArg(count)],'int',[8,1,4,1])
    const write = invoke(adapters.krnln,10323,[pointer,numberArg(tag.int)],'bytes',[8,1])
    const load:NativeStatement[] = [read], save:NativeStatement[] = []
    const start:NativeValue = {kind:'binary',operator:'*',left:index,right:literal(count)}
    for (let k=1;k<=count;k++) {
      const from = {array:row,index:literal(k),location}
      const to = {array:flat,index:increment(start,k),location}
      load.push({kind:'storeElement',target:to,value:{kind:'element',target:from}})
      save.push({kind:'storeElement',target:from,value:{kind:'element',target:to}})
    }
    save.push({kind:'storeElement',target,value:write})
    for (const [dest, body] of [[before,load],[after,save]]) {
      body.push({kind:'store',target:cursor,value:increment(index,1)})
      dest.push({kind:'store',target:cursor,value:literal(0)},
        {kind:'while',condition:{kind:'binary',operator:'<',left:index,right:literal(rows)},body})
    }
    maxCallArgs=Math.max(maxCallArgs,4)
    return flat
  }

  function numberArg(value: number): TypedValue {
    return { type: 'int', value: { kind: 'literal', value } }
  }
  function widen(input: TypedValue, type?: NativeType): TypedValue {
    if (input.type==='long' && type==='real') return runtimeValue('longToReal',type,input)
    if (input.type !== 'int') return input
    if (type === 'long') return runtimeValue('toLong', type, input)
    if (type === 'real') return runtimeValue('toReal', type, input)
    return input
  }
  function addressResult(v:NativeValue) {
    return v.kind==='runtime' && (['automationPointer','arrayDataPointer','slotPointer','bufferSlot','bufferPointer','numberPointer','singlePointer'].includes(v.operation) ||
      (v.bridge?.dll===adapters.krnln.dll && v.bridge.op===10970))
  }
  function coerce(input: TypedValue, type?: NativeType): TypedValue {
    const jet=adapters['ycjet.npk']
    if(jet && (type==='int'||type==='real'||type==='bool'||type==='bytes') && input.type==='text' && input.value.kind==='runtime' && input.value.bridge?.dll===jet.dll){
      const bridge=input.value.bridge
      const read=jet.methods.find(m=>m.name===(type==='real'?'读小数':type==='bytes'?'读字节集':'读整数'))
      if(read && jet.methods.some(m=>m.name==='读'&&m.op===bridge.op))
        return {type,value:{...input.value,resultType:type,bridge:{...bridge,op:read.op}}}
    }
    if((type==='bool'||type==='bytes')&&input.type==='text'&&input.value.kind==='runtime'&&input.value.bridge?.dll===adapters.egrid.dll){
      const bridge=input.value.bridge
      if(adapters.egrid.methods.some(m=>m.op===bridge.op&&m.name==='取数据')){
        return {type,value:{...input.value,resultType:type,bridge:{...bridge,op:type==='bool'?11001:11002}}}
      }
    }
    if(type && input.type==='text' && input.value.kind==='runtime' && input.value.bridge?.dll===adapters.krnln.dll){
      const bridge=input.value.bridge
      const method=adapters.krnln.methods.find(m=>m.op===bridge.op && (m.name==='读'||m.name==='读字段'))
      if(method?.coreHost && type==='long')return coerce(coerce(input,'real'),'long')
      const offset=['bool','int','real','bytes'].indexOf(type)
      if(method && offset>=0 && (method.coreHost || method.owner==='外部数据库')){
        const op=(method.name==='读字段'?10388:method.coreHost?10380:10384)+offset
        return {type,value:{...input.value,resultType:type,bridge:{...bridge,op}}}
      }
    }
    if (type==='long' && input.type==='real') return runtimeValue('realToLong','long',input)
    if (type === 'int' && (input.type === 'long' || input.type === 'real')) {
      if (pointerSize === 8 && (input.value.kind === 'procedureAddress'||addressResult(input.value))) return input
      return runtimeValue('narrowInt', type, input, numberArg(Number(input.type === 'real')))
    }
    return widen(input, type)
  }
  function channelHooks(owner: string, location: string): TypedValue[] {
    const values: TypedValue[] = [window ? { type: 'int', value: { kind: 'widget', control: -1 } } : numberArg(0)]
    for (const event of ['数据到达', '客户进入', objects.get(owner)?.name === '客户' ? '连接断开' : '客户离开']) {
      const name = '_' + owner + '_' + event
      if (!callableNames.has(name)) { values.push(numberArg(0)); continue }
      const handler = visibleFunction(name, location)
      if (handler.parameters.length || handler.resultType) fail(location, name + ' 需要无参数、无返回值子程序')
      values.push({ type: 'int', value: { kind: 'callback', symbol: handler.symbol } })
    }
    return values
  }
  const versionSlices=new Set<string>()
  const virtualCalls=new WeakMap<NativeCall,NativeStatement>()
  function bridgeCall(expr: Extract<Expr, { kind: 'call' }>, location: string, output?: string, statement = false): TypedValue | undefined {
    const parts = /^([\p{L}_][\p{L}0-9_]*)(\s*\[.+\])?\s*\.\s*([\p{L}_][\p{L}0-9_]*(?:\.[\p{L}_][\p{L}0-9_]*)*)$/u.exec(expr.name)
    if(parts && !parts[2] && functions.get(parts[3])?.some(f=>f.form?.name===parts[1]) && !scopeOf(parts[1]))return
    let obj = parts ? objects.get(parts[1]) : undefined
    if(!parts&&/^_ycModule\d+_(程序_Call|程序_取参数个数)$/.test(expr.name)){
      const input=expr.args[0]
      const arity=expr.name.endsWith('_程序_取参数个数')
      if((input?.kind==='var'&&!input.name.startsWith('&'))||
         (input?.kind==='call'&&/^_ycModule\d+_(取指针地址_子程序指针|程序_取子程序地址)$/.test(input.name))){
        const target=visibleFunction(expr.name,location)
        if(arity?target.parameters[0]?.name==='_yc静态参数个数':ecCallback(target,target.parameters[0]?.name)?.call==='__ycCallFive'){
          if(expr.args.length>(arity?1:6))return fail(location,'回调参数过多')
          const key=lowerValue(input,location)
          if(key.type!=='int')return fail(location,'需要整数型工程回调编号')
          if(arity)return {type:'int',value:invoke(adapters.krnln,12607,[key],'int',[1])}
          const params=expr.args.slice(1)
          while(params[params.length-1]?.kind==='omitted')params.pop()
          const values=params.map(p=>p.kind==='omitted'?numberArg(0):lowerValue(p,location))
          if(values.some(v=>v.type!=='int'))return fail(location,'回调编号调用需要整数型参数')
          const actual=[key,numberArg(values.length),...values]
          return {type:'int',value:invoke(adapters.krnln,12608,actual,'int',actual.map(()=>1))}
        }
      }
    }
    if(legacyReferenceTemps&&!parts&&!callableNames.has(expr.name)&&!dlls.has(expr.name)){
      if(expr.name==='__ycRemember'&&/^_ycModule\d+_(取指针地址_子程序指针|程序_取子程序地址)$/.test(fn.name)&&
         procedures.has('_yc目标')&&expr.args.length===2){
        const value:TypedValue={type:'int',value:{kind:'callback',symbol:'',slot:procedures.get('_yc目标')}}
        return {type:'int',value:invoke(adapters.krnln,12606,[value,lowerValue(expr.args[1],location)],'int',[8,1])}
      }
      if(expr.name==='__ycDialogText'&&expr.args.length===1){
        const input=lowerValue(expr.args[0],location)
        if(input.type!=='bytes')return fail(location,'对话框路径需要字节集')
        return {type:'text',value:invoke(adapters.krnln,10065,[input,numberArg(1),numberArg(0)],'text',[4,1,1])}
      }
      const dialog=dialogIntrinsics.get(expr.name)
      if(dialog){
        const {params:expected,result:type,op}=dialog
        if(expr.args.length!==expected.length)return fail(location,'对话框参数数量不匹配')
        const args=expr.args.map((arg,i):TypedValue=>{
          if(expected[i]==='array'||expected[i]==='paths'){
            const array=arrayVariable(arg,location,expr.name)
            if(array.type!=='bytes'||(expected[i]==='array'&&array.length!==0))return fail(location,'选择的路径需要字节集数组，输出必须为动态数组')
            return {type:'int',value:{kind:'arrayPointer',array}}
          }
          if(expected[i]==='out'){
            if(arg.kind!=='var')return fail(location,'对话框输出参数需要整数型变量')
            const target=variable(arg.name,location)
            if(target.type!=='int')return fail(location,'对话框输出参数需要整数型变量')
            return {type:'int',value:{kind:'address',target}}
          }
          const value=lowerValue(arg,location)
          if(value.type!==expected[i])return fail(location,'对话框第 '+(i+1)+' 个参数类型错误')
          return value
        })
        const tags=args.map(arg=>arg.value.kind==='arrayPointer'||arg.value.kind==='address'?8:tag[arg.type])
        return {type,objectName:type==='object'?'字体':undefined,value:invoke(adapters.krnln,op,args,type,tags)}
      }
      if(/^__ycFormat(Array)?[AW]$/.test(expr.name)){
        const array=expr.name.startsWith('__ycFormatArray')
        const wide=expr.name.endsWith('W')
        const type=wide?'bytes':'text'
        if(expr.args.length!==(array?2:22))return fail(location,'格式化文本参数数量不匹配')
        const format=lowerValue(expr.args[0],location)
        if(format.type!==type)return fail(location,'格式串类型不匹配')
        if(array){
          const values=arrayVariable(expr.args[1],location,expr.name)
          if(values.type!=='int')return fail(location,'格式化文本数组需要整数型数组')
          const args:TypedValue[]=[format,{type:'int',value:{kind:'arrayPointer',array:values}}]
          return {type,value:invoke(adapters.krnln,wide?12243:12242,args,type,[tag[type],8])}
        }
        // The optional-argument mask is followed by 20 individually tagged
        // scalar values. Never reinterpret an integer as a string address.
        const args=[format,...expr.args.slice(1).map(arg=>lowerValue(arg,location))]
        if(args[1].type!=='int'||args.some(arg=>arg.type==='object'||arg.value.kind==='address'||arg.value.kind==='arrayPointer'||arg.value.kind==='callback'))
          return fail(location,'格式化文本只接受数值、逻辑、文本和字节集')
        return {type,value:invoke(adapters.krnln,wide?12241:12240,args,type,args.map(arg=>tag[arg.type]))}
      }
      if(expr.name==='__ycHtmlDoc'||expr.name==='__ycHtmlPoint'){
        const point=expr.name==='__ycHtmlPoint',args=expr.args.map(arg=>lowerValue(arg,location))
        if(args.length!==(point?3:1)||args.some(a=>a.type!=='int'))return fail(location,'本地网页需要整数型窗口句柄和坐标')
        return {type:'object',objectName:'对象',value:invoke(adapters.krnln,point?12581:12580,args,'object',args.map(()=>tag.int))}
      }
      if(expr.name==='__ycHtmlContent'||expr.name==='__ycHtmlLocal'){
        const local=expr.name==='__ycHtmlLocal',args=expr.args.map(arg=>lowerValue(arg,location))
        if(args.length!==(local?1:2)||args[0].type!=='object'||args[0].objectName!=='对象'||(!local&&args[1].type!=='bool'))
          return fail(location,'本地网页需要文档对象和逻辑型标志')
        const type=local?'bool':'text'
        return {type,value:invoke(adapters.krnln,local?12583:12582,args,type,args.map(a=>tag[a.type]))}
      }
      const accessible=accessibleCalls.get(expr.name)
      if(accessible){
        const args=expr.args.map(a=>lowerValue(a,location))
        const [op,count,kind]=accessible
        if(args.length!==count||args.some((a,i)=>i||kind==='对象'?a.type!=='int':a.type!=='object'||a.objectName!=='对象'))
          return fail(location,'本地辅助功能需要对象和整数型参数')
        const result=kind==='对象'||kind==='变体型'?'object':kind
        return {type:result,objectName:kind==='对象'||kind==='变体型'?kind:undefined,
          value:invoke(adapters.krnln,op,args,result,args.map(a=>tag[a.type]))}
      }
      if(expr.name==='__ycAtomicAdd64'){
        if(expr.args.length!==2)return fail(location,'64 位原子加法需要两个长整数型参数')
        const [dest,delta]=expr.args.map(a=>lowerValue(a,location))
        if(dest.type!=='long'||delta.type!=='long'||(dest.value.kind!=='load'&&dest.value.kind!=='element'))
          return fail(location,'64 位原子加法需要长整数型变量和长整数型增量')
        const target=dest.value.kind==='load'?dest.value.source:dest.value.target
        return {type:'long',value:invoke(adapters.krnln,12427,[{type:'int',value:{kind:'address',target}},delta],'long',[8,6])}
      }
      if((expr.name==='__ycCapture'||expr.name==='__ycVariantBuffer')&&expr.args.length===1){
        const obj=lowerValue(expr.args[0],location)
        const variant=expr.name==='__ycVariantBuffer'
        if(obj.type!=='object'||obj.objectName!==(variant?'变体型':'对象'))return fail(location,'需要对应的 COM 对象或变体型')
        return {type:'int',value:invoke(adapters.krnln,variant?12525:12521,[obj],'int',[tag.object])}
      }
      if(expr.name==='__ycQuery'&&expr.args.length===3){
        const obj=lowerValue(expr.args[0],location),iid=lowerValue(expr.args[1],location)
        const output=expr.args[2]
        if(obj.type!=='int'||iid.type!=='int'||output.kind!=='var')return fail(location,'查询接口需要对象编号、接口标识和输出变量')
        const target=variable(output.name,location)
        if(target.type!=='int'||target.length!==undefined)return fail(location,'查询接口需要整数型输出变量')
        return {type:'int',value:invoke(adapters.krnln,12523,[obj,iid,{type:'int',value:{kind:'address',target}}],'int',[1,1,8])}
      }
      if(expr.name==='__ycSnapshotArray'&&expr.args.length===2){
        const array=arrayVariable(expr.args[0],location,expr.name)
        const flag=lowerValue(expr.args[1],location)
        if(flag.type!=='bool'||array.columns||!['int','bool','real','long'].includes(array.type))
          return fail(location,'通用型数组快照需要一维数值或逻辑数组')
        return {type:'int',value:invoke(adapters.krnln,12498,[
          {type:'int',value:{kind:'arrayPointer',array}},numberArg(tag[array.type]),flag],'int',[1,1,2])}
      }
      if(expr.name==='__ycSnapshot'&&expr.args.length===2){
        const input=lowerValue(expr.args[0],location),flag=lowerValue(expr.args[1],location)
        if(flag.type!=='bool'||!['int','bool','text','bytes','real','long'].includes(input.type))
          return fail(location,'通用型快照不支持对象或过程地址')
        return {type:'int',value:invoke(adapters.krnln,12497,[input,flag],'int',[tag[input.type],2])}
      }
      if(expr.name==='__ycReadLike'&&expr.args.length===2){
        const address=lowerValue(expr.args[0],location)
        const {type}=lowerValue(expr.args[1],location)
        if(address.type!=='int'||!['int','bool','real','long'].includes(type))
          return fail(location,'指针到变量仅支持本地缓冲区与数值、逻辑变量')
        if(type==='long')return {type,value:invoke(adapters.krnln,12487,[address],type,[1])}
        if(type==='real')return {type,value:invoke(adapters.krnln,12488,[address,numberArg(0)],type,[1,2])}
        return {type,value:invoke(adapters.krnln,12485,[address,numberArg(0),numberArg(4)],type,[1,1,1])}
      }
      const intrinsic=ecIntrinsics.get(expr.name)??audioIntrinsic(expr.name)
      if(intrinsic){
        const args=expr.args.map(a=>lowerValue(a,location))
        if(intrinsic.params.length!==args.length||args.some((arg,i)=>arg.type!==intrinsic.params[i]))
          return fail(location,expr.name+' 的参数不符合模块接口')
        return {type:intrinsic.result,value:invoke(adapters.krnln,intrinsic.op,args,intrinsic.result,args.map(arg=>tag[arg.type]))}
      }
      if((expr.name==='__ycCpuText'||expr.name==='__ycCpuInt')&&expr.args.length===2){
        const args=expr.args.map(a=>lowerValue(a,location))
        if(args[0].type!=='text'||args[1].type!=='int')return fail(location,'CPU 属性需要文本和整数索引')
        const text=expr.name==='__ycCpuText'
        return {type:text?'text':'int',value:invoke(adapters.krnln,text?12003:12002,args,text?'text':'int',[3,1])}
      }
      if(expr.name==='__ycLocalProperty'&&expr.args.length===2){
        const args=expr.args.map(a=>lowerValue(a,location))
        if(args.some(a=>a.type!=='text'))return fail(location,'系统属性需要文本类型')
        return {type:'object',objectName:'变体型',value:invoke(adapters.krnln,12000,args,'object',[3,3])}
      }
      if(expr.name==='__ycScalarTruth'&&expr.args.length===1&&expr.args[0].kind==='var'){
        // Specialize the EC helper for the caller's actual scalar. Never
        // reinterpret a number as an address or inspect an object layout.
        const name=expr.args[0].name
        const input=lowerValue(expr.args[0],location)
        if(input.type==='bool')return input
        if(input.type==='text')return scalar(name+' != “” 且 删全部空 ('+name+') != “假”',location)
        if(input.type==='bytes'){
          const data='子字节集替换 ('+name+', {32}, {}, , )'
          return scalar(data+' != {} 且 '+data+' != 到字节集 (“假”) 且 '+data+' != __ycAnsi (“假”)',location)
        }
        if(input.type==='object')return {type:'bool',value:zero}
        return scalar(name+' != 0',location)
      }
      if(expr.name==='__ycAnsi'&&expr.args.length===1){
        const input=lowerValue(expr.args[0],location)
        if(input.type!=='text')return fail(location,'ANSI 编码需要文本')
        return {type:'bytes',value:invoke(adapters.krnln,11999,[input],'bytes',[3])}
      }
      const op=['__ycLenA','__ycLenW','__ycMultiByteToWideChar','__ycWideCharToMultiByte'].indexOf(expr.name)
      if(op>=0){
        const convert=op>=2
        if(expr.args.length!==[1,1,4,6][op])return fail(location,'无效的编码转换参数')
        const bytes=lowerValue(expr.args[convert?1:0],location)
        if(bytes.type!=='bytes')return fail(location,'编码转换需要字节集')
        const args=[bytes],tags=[4]
        if(convert){
          const cp=lowerValue(expr.args[0],location)
          if(cp.type!=='int')return fail(location,'需要整数代码页')
          args.push(cp);tags.push(1)
          const dest=expr.args[2]
          if(dest.kind==='var'){
            const target=variable(dest.name,location)
            const size=lowerValue(expr.args[3],location)
            if(target.type!=='bytes'||size.type!=='int')return fail(location,'需要字节集缓冲区和整数容量')
            args.push({type:'bytes',value:{kind:'address',target}},size);tags.push(8,1)
          }else if(dest.kind!=='number'||dest.value!==0n)return fail(location,'无效的编码输出')
          if(expr.args.slice(4).some(arg=>arg.kind!=='number'||arg.value!==0n))return fail(location,'暂不支持自定义替换字符')
        }
        return {type:'int',value:invoke(adapters.krnln,11995+op,args,'int',tags)}
      }
    }
    if(expr.name==='到长整数'&&expr.args.length===1&&!callableNames.has(expr.name)&&!dlls.has(expr.name)){
      const input=lowerValue(expr.args[0],location)
      if(input.type==='text')return runtimeValue('textLong','long',input)
      const value=coerce(input,'long')
      if(value.type==='long')return value
    }
    let unitIndex=-1
    let unitVariable:TypedValue|undefined
    const shellPointer=expr.name==='取指针地址'&&libraries.available.has('shellex')
    if(!parts&&!callableNames.has(expr.name)&&!dlls.has(expr.name)&&
        (shellPointer||libraries.useSpec(expr.name)||(expr.name==='写到内存'&&!libraries.available.has('commobj')))){
      if(expr.name==='调用子程序'){
        const [address,owner,out,...args]=expr.args
        if(address?.kind!=='var'||!address.name.startsWith('&')||owner?.kind!=='omitted')return fail(location,'调用子程序需要静态子程序地址')
        const target=address.name.slice(1)
        const call=bindCall(target,args.length===1&&args[0].kind==='omitted'?[]:args,location)
        let action:NativeStatement=call
        if(out&&out.kind!=='omitted'){
          if(out.kind!=='var')return fail(location,'需要接收返回值的变量')
          const dest=variable(out.name,location)
          if(dest.type!==call.resultType)return fail(location,'子程序的返回值类型不匹配')
          action={kind:'store',target:dest,value:call}
        }
        return {type:'bool',value:{kind:'sequence',statements:[action],result:numberArg(1).value}}
      }
      const ix=shellPointer?9:specCommands.indexOf(expr.name)
      if(ix>=0){
        const count=expr.args.length
        if(count<[1,4,4,1,0,2,1,1,1,1,1,1,2,2,3,1][ix]||count>[30,4,4,1,0,2,1,1,1,1,2,1,3,2,3,1][ix])
          return fail(location,expr.name+' 参数数量错误')
        if (expr.name === '取子程序地址') {
          const target = expr.args[0]
          if (target.kind !== 'var' || !target.name.startsWith('&')) return fail(location, '取子程序地址需要 &子程序名')
          const cb = visibleFunction(target.name.slice(1), location)
          if (cb.instance || cb.resultRecord || cb.single || cb.resultType === 'object' || cb.resultType === 'bytes' ||
              cb.parameters.some(p => p.recordName || p.array || p.generic || p.optional || p.single || p.procedure ||
                p.type === 'bytes' || p.type === 'object' || (p.byRef && isManaged(p.type)))) {
            return fail(location, '子程序「' + cb.name + '」的参数或返回类型不支持 Windows 回调')
          }
          // 同一子程序在不同文件、不同调用点取到的入口必须相同，且独立于当前调用帧。
          const symbol = '@callback:' + cb.symbol
          callbackEntries.set(cb.symbol, { symbol, form: cb.form?.name })
          return { type: 'long', value: { kind: 'procedureAddress', symbol } }
        }
        const addressCommand = ix === 8 || ix === 9
        if (addressCommand && expr.args[0].kind !== 'var' && expr.args[0].kind !== 'ctrlProp' && expr.args[0].kind !== 'arrayIdx')
          return fail(location, expr.name + ' 需要变量')
        if (addressCommand) {
          const arg = expr.args[0]
          const pointerType = pointerSize === 8 ? 'long' : 'int'
          if (arg.kind === 'arrayIdx') {
            const target = element(arg, location)
            if (target.array.type !== 'int' || (target.array.integerBytes ?? 4) !== 4) return fail(location, '仅支持整数型数组元素取址')
            return runtimeValue('slotPointer', pointerType, {type:'int',value:{kind:'address',target}})
          }
          const path = arg.kind === 'var' ? arg.name : arg.kind === 'ctrlProp' ? arg.objectName+'.'+arg.propertyName : ''
          const scope = scopeOf(path.split('.')[0])
          const record = scope?.records.get(path)
          if (record && scope) {
            // Only expose a base address when every leaf occupies its ABI offset.
            let first: NativeSlot | undefined
            let offset = 0
            if (record.refs.size) return fail(location, '含引用的结构请对具体成员取址')
            for (const [field, type] of record.fields) {
              const slot = scope.get(path+'.'+field)
              const width = record.widths.get(field) ?? 4
              offset = Math.ceil(offset / width) * width
              if (!slot || slot.indirect || slot.length !== undefined || type !== 'int' ||
                  (first && (slot.storage !== first.storage || (slot.slot - first.slot) * 4 !== offset)))
                return fail(location, '结构整体取址需要连续的整数型成员，请对具体成员取址')
              first ??= slot
              offset += width
            }
            if (!first) return fail(location, '空结构无法取址')
            return runtimeValue('slotPointer', pointerType, {type:'int',value:{kind:'address',target:first}})
          }
          const slot = scope?.get(path)
          if (slot?.length !== undefined) {
            if (slot.type !== 'int' || (slot.integerBytes ?? 4) !== 4) return fail(location, '仅支持整数型数组整体取址')
            return runtimeValue(slot.length ? 'slotPointer' : 'arrayDataPointer', pointerType,
              {type:'int',value:{kind:'address',target:slot}})
          }
        }
        function scalarPointer(slot:NativeSlot, data:boolean):TypedValue {
          if(slot.type==='long'||slot.type==='real')slot.addressedWide=true
          const buffer=slot.type==='text'||slot.type==='bytes'
          if(buffer)slot.addressedBuffer=true
          const op=slot.single?'singlePointer':buffer?(data?'bufferPointer':'bufferSlot'):slot.addressedWide?'numberPointer':'slotPointer'
          return runtimeValue(op,pointerSize===8?'long':'int',{type:'int',value:{kind:'address',target:slot}})
        }
        const tags:number[]=[]
        const args=expr.args.map((e,i):TypedValue=>{
          if(ix===14&&i===2&&e.kind==='call'&&e.name==='取变量地址'&&e.args.length===1){
            const variable=lowerValue(e.args[0],location)
            if(variable.value.kind==='load'&&variable.type==='text'){
              tags.push(23)
              return {type:'int',value:{kind:'address',target:variable.value.source}}
            }
          }
          if(e.kind==='omitted'){tags.push(0);return numberArg(0)}
          if(e.kind==='var'&&ix===0&&scopeOf(e.name)?.get(e.name)?.length!==undefined){
            const array=arrayVariable(e,location,expr.name)
            if(array.type==='object')return fail(location,'无法格式化对象数组')
            tags.push(10+tag[array.type])
            return {type:'int',value:{kind:'arrayPointer',array}}
          }
          const v=lowerValue(e,location)
          if(ix===12 && i===0 && v.value.kind==='load'){
            const slot=v.value.source
            // Pass the declared representation, not the widened arithmetic value.
            const width = slot.single ? 4 : (slot.integerBytes ?? 0)
            if(slot.single||width===1||width===2){
              const ptr=scalarPointer(slot,false)
              tags.push(tag.bytes)
              return {type:'bytes',value:invoke(adapters.krnln,10973,[ptr,numberArg(width)],'bytes',[tag[ptr.type],tag.int])}
            }
          }
          if (addressCommand && v.type==='object' && v.value.kind==='load' &&
              (v.objectName==='对象' || v.objectName==='变体型') && v.value.source.length===undefined) {
            return runtimeValue('automationPointer',pointerSize===8?'long':'int',v)
          }
          if (ix === 2 || addressCommand) {
            if (v.value.kind !== 'load' || (ix === 2 ? v.type !== 'text' : v.type === 'object'))
              return fail(location, expr.name + ' 需要匹配类型的变量')
            const slot = v.value.source
            if (addressCommand && (slot.windowProc || slot.menu || slot.length !== undefined))
              return fail(location, expr.name + '需要可寻址的标量、文本或字节集变量，不能直接取菜单、子程序指针或数组整体的地址')
            tags.push(20+tag[v.type])
            return {type:'int',value:{kind:'address',target:v.value.source}}
          }
          if(ix===15||v.type==='object')return fail(location,'不支持的扩展命令参数')
          tags.push(tag[v.type]);return v
        })
        const input = args[0]?.value
        if(addressCommand && input?.kind==='runtime' && input.operation==='automationPointer') return args[0]
        if(addressCommand&&input?.kind==='address'&&'storage' in input.target){
          return scalarPointer(input.target,ix===9)
        }
        if(ix===10 && (args[0].type!=='int'||(args[1]&&!['bool','int'].includes(args[1].type))))
          return fail(location,'申请内存需要整数型大小和可选的逻辑型清零标志或填充字节')
        if(ix===12 && args[2] && args[2].type!=='int')return fail(location,'内存区域尺寸需要整数型')
        if(ix===13 && args[1].type!=='int')return fail(location,'读取长度需要整数型')
        if(ix>=11&&ix<=13&&!['long','int'].includes(args[ix===12?1:0].type))
          return fail(location,'内存地址需要整数型、长整数型或指针型')
        const type=ix===10&&pointerSize===8?'long':ix===0?'text':ix===13?'bytes':[1,2,5,7].includes(ix)?'bool':'int'
        return {type,value:invoke(adapters.krnln,10960+ix,args,type,tags)}
      }
    }
    if(!parts && libraries.available.has('ewizard') && !callableNames.has(expr.name) && !dlls.has(expr.name)){
      const commands=['置组件属性','复制程序','删除程序','修改程序','写出程序','定义模板变量','删除模板变量','清除修改记录','删除标记程序','删除程序段']
      const index=commands.indexOf(expr.name)
      if(index>=0){
        const signatures=['text value','int text text','int text','int text int value','bytes bool','text value','text','','text','text text']
        const types=signatures[index].split(' ').filter(Boolean)
        if(expr.args.length!==types.length)return fail(location,expr.name+' 参数数量不匹配')
        const args=expr.args.map((arg,i):TypedValue=>{
          if(arg.kind==='omitted'&&i===1&&(index===4||index===5))return {type:'bool',value:{kind:'literal',value:index===5?1:0}}
          if(index===4&&i===0&&arg.kind==='call'&&arg.name==='读入文件'){
            const path=arg.args[0]
            if(path?.kind==='binop'&&path.right.kind==='text'&&path.left.kind==='call'&&path.left.name==='取运行目录'){
              const embedded=constants.get(path.right.value.replace(/^[\\/]/,''))
              if(embedded)return embedded
            }
          }
          return lowerValue(arg,location)
        })
        if(args.some((v,i)=>types[i]==='value'?v.type==='object':types[i]!==v.type))
          return fail(location,expr.name+' 参数与工程模板命令不匹配')
        if(index===4){
          const template=args[0].value
          if(template.kind!=='string'||!template.binary)return fail(location,'需要嵌入的工程模板资源')
          const snapshot=parseNativeProjectSnapshot(Buffer.from(template.value,'latin1'))
          const files=wizardProjectFiles(snapshot)
          args[0]={type:'text',value:{kind:'string',value:JSON.stringify(files)}}
        }
        const type=index===4?'text':'bool'
        return {type,value:invoke(adapters.krnln,10910+index,args,type,args.map(a=>tag[a.type]))}
      }
    }
    let memberName=parts?.[3] ?? expr.name
    if(statement && parts && !parts[2] && obj?.library===adapters.egrid && memberName==='打印预览' && !expr.args.length){
      const grid=receiver(parts[1],location)
      return {type:'int',value:invoke(adapters.egrid,20002,[grid],'int',[grid.type==='object'?5:8])}
    }
    if(parts?.[2] && obj && (obj.name==='矢量动画框'||obj.name==='图片框'||obj.name==='画板') &&
        adapters.krnln.methods.some(m=>m.owner==='窗口' && m.name===memberName)){
      const item=lowerValue(expression(parts[1]+parts[2],location),location)
      const handle:TypedValue={type:'int',value:invoke(obj.library,obj.name==='矢量动画框'?20100:10022,[item],'int',[5])}
      unitVariable={type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
      obj={name:'窗口',library:adapters.krnln}
    }
    if(!unitVariable && parts?.[2] && obj?.library===adapters.krnln && ['按钮','图形按钮','超级按钮','编辑框','标签','透明标签','外形框','选择框','单选框'].includes(obj.name)
        && adapters.krnln.methods.some(m=>m.owner==='窗口' && m.name===memberName)){
      unitVariable=lowerValue(expression(parts[1]+parts[2],location),location)
      obj={name:'窗口',library:adapters.krnln}
    }
    if(parts&&memberName.includes('.')){
      const [field,method]=memberName.split('.')
      const name=parts[1]+'.'+field
      if(objects.has(name)&&rowRecord(parts[1])?.objectTypes?.has(field)){
        obj=objects.get(name)
        unitVariable=parts[2]?lowerValue(expression(parts[1]+parts[2]+'.'+field,location),location):scalar(name,location)
        memberName=method
      }
    }
    const instance=parts?scopeOf(parts[1])?.records.get(parts[1]):fn.instance
    const methodInfo=instance?.methods?.get(memberName)
    const arity=methodInfo?functions.get(methodInfo.name)?.[0]?.parameters.length:undefined
    const externalOverload=!parts&&arity!==undefined&&(
      (dlls.get(memberName)?.params.length===expr.args.length&&arity!==expr.args.length+1)||
      (expr.args.length+1>arity&&hasRuntimeCommand(memberName,libraries)))
    if(methodInfo&&!externalOverload){
      if(!methodInfo.exported && fn.instance?.name!==instance!.name)fail(location,'类方法「'+memberName+'」未公开','call.private')
      const self:Expr=parts?.[2]?expression(parts[1]+parts[2],location):{kind:'var',name:parts?.[1]??'$self'}
      const result=visibleFunction(methodInfo.name,location).resultRecord
      const call=bindCall(methodInfo.name,[self,...expr.args],location,output??(statement&&result?temporaryRow(result,location):undefined))
      if((self.kind==='var'||self.kind==='arrayIdx') && instance?.fields.has('_ycClassTag') && !['_初始化','_销毁'].includes(memberName)){
        const base=visibleFunction(methodInfo.name,location)
        const variants=[...records.values()].filter(r=>r.baseClass===instance.name && (self.kind==='arrayIdx'||r.fields.size===instance.fields.size) && r.classTag &&
          r.methods?.has(memberName)&&r.methods.get(memberName)!.name!==methodInfo.name)
        if(variants.length){
          if(self.kind==='arrayIdx'&&(self.indexExprs.length!==1||!['var','number'].includes(self.indexExprs[0].kind)))
            fail(location,'多态调用需要简单数组下标')
          const discriminator:NativeValue=self.kind==='var'?{kind:'load',source:variable(self.name+'._ycClassTag',location)}:
            {kind:'element',target:element({...self,arrayName:self.arrayName+'._ycClassTag'},location)}
          const resultSlot=!statement && call.resultType?addLocal('$dispatch'+localCount,call.resultType,location):undefined
          if(resultSlot && isManaged(resultSlot.type))initializers.push({kind:'store',target:resultSlot,value:zero})
          const action=(value:NativeCall):NativeStatement=>resultSlot?{kind:'store',target:resultSlot,value}:value
          let branch=action(call)
          for(const child of variants){
            if(child.fields.size!==instance.fields.size)fail(location,'派生类与基类字段布局不兼容')
            const method=visibleFunction(child.methods!.get(memberName)!.name,location)
            const signature=(f:SourceFunction)=>JSON.stringify(f.parameters.slice(1).map(({name,location,...p})=>p))
            if(base.resultType!==method.resultType || base.resultRecord?.name!==method.resultRecord?.name || signature(base)!==signature(method) || base.parameters.some(p=>p.generic))
              fail(location,'派生类方法签名与基类不匹配「'+memberName+'」')
            branch={kind:'if',condition:{kind:'binary',operator:'==',left:discriminator,right:numberArg(child.classTag!).value},
              yes:[action({...call,name:method.symbol})],no:[branch]}
          }
          if(resultSlot)return {type:resultSlot.type,objectName:base.resultObject,value:{kind:'sequence',statements:[branch],result:{kind:'load',source:resultSlot}}}
          virtualCalls.set(call,branch)
        }
      }
      if(!statement&&!call.resultType)return fail(location,'类方法「'+memberName+'」没有返回值')
      return {type:call.resultType??'int',value:call,objectName:functions.get(methodInfo.name)?.[0]?.resultObject}
    }
    if(window && parts && obj?.library===adapters.extmenu && obj.name==='超级菜单' && ['置菜单项图片','置侧条图片'].includes(memberName)){
      const band=memberName==='置侧条图片'
      if(expr.args.length<2||expr.args.length>(band?3:2))return fail(location,'菜单设置参数数量不匹配')
      const id=lowerValue(expr.args[0],location),pic=lowerValue(expr.args[1],location)
      const fit=expr.args[2]&&expr.args[2].kind!=='omitted'?lowerValue(expr.args[2],location):undefined
      if(id.type!=='int'||pic.type!==(band?'bytes':'int')||(fit&&fit.type!=='bool'))return fail(location,'菜单图片参数类型错误')
      return {type:'int',value:invoke(adapters.krnln,band?10314:10313,[formHandle,id,pic,fit??numberArg(0)],'int',[8,1,band?4:1,2])}
    }
    if(window && parts && memberName==='置父窗口' && expr.args.length===1 && !scopeOf(parts[1])){
      const index=window.controls.findIndex(c=>c.name===parts[1] && !!c.className)
      const parent=expr.args[0]
      const dst=parent.kind==='var'?window.controls.findIndex(c=>c.name===parent.name && !!c.className):-1
      if(index>=0 && dst>=0 && dst!==index)
        return {type:'bool',value:invoke(adapters.krnln,10317,[{type:'int',value:{kind:'widget',control:index+1}},
          {type:'int',value:{kind:'widget',control:dst+1}}],'bool',[8,8])}
    }
    if(window&&!parts&&memberName==='设置树型框拖放'&&!callableNames.has(memberName)){
      const control=(e:Expr)=>e?.kind==='call'&&!e.args.length?/^([\p{L}\d_]+)\.取窗口句柄$/u.exec(e.name)?.[1]:undefined
      const [parent,tree,label,...options]=expr.args
      const idx=window.controls.findIndex(c=>c.name===control(tree)&&c.adapter?.type==='树型框')
      const sink=window.controls.find(c=>c.name===control(label)&&c.originalType==='标签')
      if(idx<0||!sink||parent?.kind!=='call'||parent.name!=='取窗口句柄'||options.length>7)
        return fail(location,'设置树型框拖放需要当前窗口、树型框和反馈标签')
      const cb=functions.get('_'+sink.name+'_反馈事件')?.find(f=>f.form===window)
      if(!cb||cb.parameters.length!==2||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional)||cb.resultType!=='int')
        return fail(location,'拖放反馈事件需要两个整数型参数并返回整数型')
      const values=[0,0,0,1,5,1,500].map((v,i)=>options[i]&&options[i].kind!=='omitted'?lowerValue(options[i],location):numberArg(v))
      if(values.some(v=>v.type!=='int'&&v.type!=='bool'))return fail(location,'拖放选项需要整数型或逻辑型')
      return {type:'int',value:invoke(adapters.iext,20014,[{type:'int',value:{kind:'widget',control:idx+1}},formHandle,
        {type:'int',value:{kind:'callback',symbol:cb.symbol}},...values],'int',[8,8,8,...values.map(v=>tag[v.type])])}
    }
    if(window && !parts && memberName==='同步播放MP3' && !callableNames.has(memberName) && expr.args[2]?.kind==='var'){
      const label=expr.args[2].name
      const index=window.controls.findIndex(c=>c.name===label&&c.originalType==='标签')
      if(index<0||expr.args.length>4)return fail(location,'同步播放MP3需要当前窗口的反馈标签')
      const file=lowerValue(expr.args[0],location)
      const start=expr.args[1].kind==='omitted'?numberArg(0):coerce(lowerValue(expr.args[1],location),'int')
      const info=expr.args[3]&&expr.args[3].kind!=='omitted'?lowerValue(expr.args[3],location):undefined
      if(file.type!=='text'||start.type!=='int'||(info&&info.type!=='text'))return fail(location,'同步播放MP3的参数类型不匹配')
      const cb=functions.get('_'+label+'_反馈事件')?.find(f=>f.form===window)
      if(cb&&(cb.parameters.length!==2||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional)||cb.resultType!=='int'))
        return fail(location,'反馈事件需要两个整数型参数并返回整数型')
      return {type:'int',value:invoke(adapters.krnln,10316,[file,start,formHandle,
        cb?{type:'int',value:{kind:'callback',symbol:cb.symbol}}:numberArg(0),info??numberArg(0)],'int',[3,1,8,8,info?3:0])}
    }
    if(!parts && !callableNames.has(expr.name) && expr.name==='取图片组图片数' && expr.args.length===1){
      const data=lowerValue(expr.args[0],location)
      if(data.type!=='bytes')return fail(location,'图片组需要字节集')
      return {type:'int',value:invoke(adapters.krnln,10315,[data],'int',[4])}
    }
    // 旧版按应用名、分组和条目访问当前用户的设置。
    if(!parts && !callableNames.has(expr.name) && ['取文本注册表项','取数值注册表项','写注册表项'].includes(expr.name)){
      const [app,section,key,option]=expr.args
      if(!key || expr.args.length>4)fail(location,'注册表项需要应用名、分组和条目名')
      const sep:Expr={kind:'text',value:'\\'}
      let path:Expr={kind:'text',value:'Software\\'}
      for(const part of [app,sep,section,sep,key])path={kind:'binop',operator:'+',left:path,right:part}
      const args=[expression('3',location),path]
      if(option)args.push(option)
      return bridgeCall({...expr,name:expr.name.replace('注册表项','注册项'),args},location,output,statement)
    }
    if(parts && memberName==='取标记组件' && expr.args.length===1 && objects.get(parts[1])?.name==='窗口'){
      const key=coerce(lowerValue(expr.args[0],location),'int')
      if(key.type!=='int')fail(location,'标记必须是整数型')
      const parent:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[receiver(parts[1],location)],'int',[5])}
      return {type:'object',objectName:'窗口',value:invoke(adapters.krnln,10254,[parent,key,numberArg(0)],'object',[8,1,1])}
    }
    if(window && !parts && !callableNames.has(expr.name)){
      const args=expr.args
      if(expr.name==='事件转移' && args.length===2 && args[1].kind==='var' && menus.has(args[1].name)){
        const from=lowerValue(args[0],location)
        if(from.type!=='int')fail(location,'事件转移需要菜单项')
        return {type:'bool',value:invoke(adapters.krnln,10267,[formHandle,from,numberArg(menus.get(args[1].name)!)],'bool',[8,1,1])}
      }
      if(expr.name==='取标记组件' && args.length===1){
        const key=coerce(lowerValue(args[0],location),'int')
        if(key.type!=='int')return fail(location,'标记必须是整数型')
        return {type:'object',objectName:'窗口',value:invoke(adapters.krnln,10254,[formHandle,key,numberArg(window.controls.length)],'object',[8,1,1])}
      }
      if(expr.name==='事件转移' && args.length===2 && args[1].kind==='var'){
        const dest=args[1].name
        const index=window.controls.findIndex(c=>c.name===dest)
        if(index>=0 && args[0].kind==='var'){
          const source=args[0].name
          const from=window.controls.findIndex(c=>c.name===source&&c.className)
          if(from>=0 && (!scopeOf(source)||scopeOf(source)?.get(source)?.location===source))return {type:'bool',value:invoke(adapters.krnln,10296,[
            {type:'object',value:invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:from+1}}],'object',[8])},
            {type:'int',value:{kind:'widget',control:index+1}}],'bool',[5,8])}
        }
        const src=lowerValue(args[0],location)
        if(index<0||src.type!=='object'||!['窗口','编辑框','选择框','单选框','超级按钮','外形框','标签','图形按钮'].includes(src.objectName??''))return fail(location,'事件转移需要组件')
        return {type:'bool',value:invoke(adapters.krnln,10296,[src,{type:'int',value:{kind:'widget',control:index+1}}],'bool',[5,8])}
      }
      if(expr.name==='取事件组件' && !args.length){
        const sender=window.controls.findIndex(c=>fn.name.startsWith('_'+c.name+'_') && !fn.name.slice(c.name.length+2).includes('_'))
        if(sender>=0){
          const control=window.controls[sender]
          const handle:TypedValue={type:'int',value:{kind:'widget',control:sender+1}}
          const type=control.adapter?.type??control.originalType
          if(type==='客户'||type==='数据报')return {type:'object',objectName:type,value:invoke(adapters.krnln,11992,[],'object',[])}
          if(type==='组合框'||type==='列表框'){
            const unit:TypedValue={type:'object',value:invoke(adapters.krnln,10299,[handle],'object',[8])}
            return {type:'object',objectName:type,value:invoke(adapters.krnln,10305,[unit,numberArg(Number(type==='组合框'))],'object',[5,1])}
          }
          if(type==='矢量动画框'){
            const source:TypedValue={type:'object',value:invoke(adapters.krnln,10299,[handle],'object',[8])}
            const hwnd:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[source],'int',[5])}
            return {type:'object',objectName:type,value:invoke(adapters.evectoraframe,20001,[hwnd],'object',[8])}
          }
          if(type==='画板'||type==='图片框'){
            const candidates=window.controls.filter(c=>c.adapter?.type===type).map(c=>receiver(c.name,location))
            return {type:'object',objectName:type,value:invoke(adapters.krnln,10297,[handle,...candidates],'object',[8,...candidates.map(()=>5)])}
          }
          if(control.originalType&&['编辑框','选择框','单选框','超级按钮','标签','透明标签','图形按钮','按钮'].includes(control.originalType))
            return {type:'object',objectName:control.originalType,value:invoke(adapters.krnln,10299,[handle],'object',[8])}
        }
        const menu=fn.name.match(/^_(.+)_被选择$/)?.[1]
        if(menu && menus.has(menu))return {type:'int',value:invoke(adapters.krnln,10268,[numberArg(menus.get(menu)!)],'int',[1])}
        const edit=window.controls.findIndex(c=>c.className==='EDIT' && ['调节钮被按下','失去焦点','获得焦点','内容被改变'].some(event=>fn.name==='_'+c.name+'_'+event))
        if(edit>=0)return {type:'object',objectName:'编辑框',value:invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:edit+1}}],'object',[8])}
        const item=window.controls.find(c=>fn.name.startsWith('_'+c.name+'_') && ['鼠标左键被按下','鼠标左键被放开','鼠标右键被按下','鼠标右键被放开','被双击','按下某键','放开某键','字符输入'].includes(fn.name.slice(c.name.length+2)))
        if(item?.originalType && ['标签','编辑框','图形按钮','透明标签','外形框'].includes(item.originalType))
          return {type:'object',objectName:item.originalType,value:invoke(adapters.krnln,10265,[],'object',[])}
      }
    }
    if(!parts&&!callableNames.has(expr.name)){
      const args=expr.args
      if(expr.name==='是否已创建' && args.length===1 && args[0].kind==='var' && objects.get(args[0].name)?.name==='窗口'){
        const handle:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[receiver(args[0].name,location)],'int',[5])}
        return {type:'bool',value:invoke(adapters.krnln,10233,[handle],'bool',[8])}
      }
      if(expr.name==='寻找组件' && args[0]?.kind==='var' && args.length<=5){
        const parent=args[0].name
        const dynamic=objects.get(parent)?.name==='窗口'&&parent!==window?.name
        const root=dynamic||!window||parent===window.name?0:window.controls.findIndex(c=>c.name===parent)+1
        if(!dynamic&&!root&&parent!==window?.name)fail(location,'找不到父组件「'+parent+'」')
        const manifest=(window:NativeWindow)=>window.controls.map((c,i)=>{
          if(!c.className || root===i+1)return ''
          let p=c.parentIndex
          for(let depth=0;p && p!==root && depth<window.controls.length;depth++)p=window.controls[p-1]?.parentIndex
          return root && p!==root?'':[i+1,c.name,c.originalType].join('\t')+'\n'
        }).join('')
        const str=(s:string):TypedValue=>({type:'text',value:{kind:'string',value:s}})
        const filters=[str(''),str(''),numberArg(-2147483648),numberArg(2147483647)].map((fallback,i)=>{
          const arg=args[i+1]
          if(!arg || arg.kind==='omitted')return fallback
          const v=lowerValue(arg,location)
          if(v.type!==fallback.type)fail(location,'寻找组件的筛选参数类型不符')
          return v
        })
        if(dynamic){
          // Module code may receive any project form through a 窗口 parameter.
          // Pass the form object itself so the runtime can select its controls.
          return {type:'int',value:invoke(adapters.krnln,12153,[receiver(parent,location),str(forms.map(manifest).join('\f')),...filters],'int',[5,3,3,3,1,1])}
        }
        return {type:'int',value:invoke(adapters.krnln,10259,[formHandle,str(manifest(window!)),...filters],'int',[8,3,3,3,1,1])}
      }
      if(['取找到组件数目','取所找到组件','清除组件寻找句柄'].includes(expr.name)){
        const op=expr.name==='取所找到组件'?10261:expr.name==='取找到组件数目'?10260:10262
        const values=args.map(a=>lowerValue(a,location))
        if(values.length!==(op===10261?2:1)||values.some(v=>v.type!=='int'))fail(location,'组件查找参数无效')
        const type=op===10261?'object':'int'
        return {type,objectName:op===10261?'窗口':undefined,value:invoke(adapters.krnln,op,values,type,values.map(()=>1))}
      }
      if(['取组件名称','取对象类型'].includes(expr.name)&&args.length===1){
        const arg=args[0]
        const query=(item:TypedValue,direct?:{owner:NativeWindow;widget:WidgetReference}):TypedValue=>{
          // A parameter or an event sender can refer to a different form.
          if(direct){
            const refs=unitMetadata.get(direct.owner)??[]
            refs.push(direct.widget)
            unitMetadata.set(direct.owner,refs)
          }else for(const form of forms)if(!unitMetadata.has(form))unitMetadata.set(form,[])
          return {type:'text',value:invoke(adapters.krnln,expr.name==='取组件名称'?10263:10264,[item],'text',[5])}
        }
        if(window&&(arg.kind==='var'||arg.kind==='ctrlProp')){
          const name=arg.kind==='var'?arg.name:arg.objectName
          const scope=scopeOf(name)
          if(!scope || scope.get(name)?.location===name){
            const form=forms.find(f=>f.name===name)
            const owner=arg.kind==='var'?form??window:form
            if(owner){
              const control=arg.kind==='var'?arg.name:arg.propertyName
              const index=form&&arg.kind==='var'?-1:owner.controls.findIndex(c=>c.name===control&&!!c.className)+1
              if(index){
                const widget:WidgetReference={kind:'widget',control:index,form:owner===window?undefined:owner.name}
                const unit=invoke(adapters.krnln,10029,[{type:'int',value:widget}],'object',[8])
                return query({type:'object',value:unit},{owner,widget})
              }
            }
          }else if(arg.kind==='var'&&scope.get(name)?.type==='object'){
            const unit=asUnit(name,location)
            if(unit)return query(unit)
          }
        }
        let item=lowerValue(arg,location)
        if(item.type==='object'&&['组合框','列表框'].includes(item.objectName??''))
          item={type:'object',objectName:'窗口',value:invoke(adapters.krnln,10304,[item],'object',[5])}
        if(item.type==='object'&&adapters.krnln.constructors[item.objectName??'']===10028)return query(item)
      }
    }
    if(parts&&window&&memberName==='投递信息'&&expr.args.length===3){
      const index=window.controls.findIndex(c=>c.name===parts[1])
      if(index>=0){
        const handle:TypedValue={type:'int',value:{kind:'widget',control:index+1}}
        return {type:'bool',value:invoke(adapters.krnln,10351,[handle,...expr.args.map(a=>coerce(lowerValue(a,location),'int'))],'bool',[8,1,1,1])}
      }
    }
    if(parts&&window&&memberName==='发送信息'&&expr.args.length===3&&expr.args[0].kind==='number'){
      const index=window.controls.findIndex(c=>c.name===parts[1]&&c.adapter?.type==='树型框')
      const [message,mode,ptr]=expr.args
      const tree:TypedValue={type:'int',value:{kind:'widget',control:index+1}}
      if(index>=0&&Number(message.value)===4369&&ptr.kind==='call'&&mode.kind==='number'&&!Number(mode.value)){
        const dll=dlls.get(ptr.name)
        const [a,b,n]=ptr.args
        if(dll&&(!dll.dll||/^kernel32\.dll$/i.test(dll.dll))&&/^lstrcpyn[AW]?$/.test(dll.entry)&&ptr.args.length===3&&
          a.kind==='var'&&b.kind==='var'&&a.name===b.name&&n.kind==='number'&&!Number(n.value)){
          const rec=scopeOf(a.name)?.records.get(a.name)
          if(rec&&rec.fields.size===4&&[...rec.widths.values()].every(w=>w===4)&&[...rec.fields.values()].every(t=>t==='int')&&!rec.lengths.size&&!rec.refs.size){
            const fields=[...rec.fields.keys()].map((key):TypedValue=>({type:'int',value:{kind:'address',target:variable(a.name+'.'+key,location)}}))
            return {type:'int',value:invoke(adapters.iext,20011,[tree,...fields],'int',[8,8,8,8,8])}
          }
        }
      }
      if(index>=0&&Number(message.value)===4363){
        const flags=lowerValue(mode,location),item=lowerValue(ptr,location)
        if(flags.type!=='int'||item.type!=='int')return fail(location,'树型框选择消息需要整数型标记和项目句柄')
        return {type:'int',value:invoke(adapters.iext,20012,[tree,flags,item],'int',[8,1,1])}
      }
    }
    if(parts && window && memberName==='跳转' && !expr.args.length && !scopeOf(parts[1])){
      const alias=foreignControls.get(parts[1])
      if(alias?.form.controls[alias.index]?.standard?.type==='超级链接框')
        return {type:'int',value:invoke(adapters.krnln,10253,[{type:'int',value:{kind:'widget',control:alias.index+1,form:alias.form.name}}],'int',[8])}
      const idx=window.controls.findIndex(c=>c.name===parts[1] && c.standard?.type==='超级链接框')
      if(idx>=0)return {type:'int',value:invoke(adapters.krnln,10253,[{type:'int',value:{kind:'widget',control:idx+1}}],'int',[8])}
    }
    const otherWindow=parts && !scopeOf(parts[1]) && forms.find(f=>f.name===parts[1] && f!==window)
    if(window && parts && !parts[2] && (otherWindow || parts[1]===window.name) && memberName==='激活' && !expr.args.length && statement){
      const handle:TypedValue=otherWindow?{type:'int',value:{kind:'widget',control:-1,form:otherWindow.name}}:formHandle
      return {type:'int',value:invoke(adapters.krnln,10280,[handle],'int',[8])}
    }
    if(otherWindow && adapters.krnln.methods.some(m=>m.owner==='窗口'&&m.name===memberName))
      obj={name:'窗口',library:adapters.krnln}
    if(window && memberName==='取窗口句柄' && !expr.args.length && !callableNames.has(expr.name)){
      if(!parts || (parts[1]===window.name && !parts[2] && !scopeOf(parts[1])))return formHandle
      if(!parts[2] && !scopeOf(parts[1])){
        const index=window.controls.findIndex(c=>c.name===parts[1]&&!!c.className)
        if(index>=0)return {type:'int',value:{kind:'widget',control:index+1}}
      }
    }
    if(window && (!parts || parts[1]===window.name || memberName==='弹出菜单'&&window.controls.some(c=>c.name===parts[1])) && !callableNames.has(expr.name)){
      if(memberName==='是否已创建'&&expr.args.length===1){
        const argument=expr.args[0]
        const key=argument.kind==='var'?argument.name:argument.kind==='arrayIdx'?argument.arrayName:''
        if(['画板','图片框'].includes(objects.get(key)?.name??'')){
          const canvas=lowerValue(argument,location)
          const handle:TypedValue={type:'int',value:invoke(adapters.krnln,10022,[canvas],'int',[5])}
          return {type:'bool',value:{kind:'binary',operator:'!=',left:handle.value,right:zero}}
        }
      }
      if(memberName==='是否已创建' && expr.args.length===1 && expr.args[0].kind==='var'){
        const name=expr.args[0].name
        const unit=scopeOf(name)&&asUnit(name,location)
        if(unit)return {type:'bool',value:invoke(adapters.krnln,10266,[unit],'bool',[5])}
        if(scopeOf(name) && ['标签','编辑框','图形按钮','透明标签','外形框'].includes(objects.get(name)?.name??''))
          return {type:'bool',value:invoke(adapters.krnln,10266,[receiver(name,location)],'bool',[5])}
        const form=forms.find(f=>f.name===name)
        if(form)return {type:'bool',value:invoke(adapters.krnln,10233,[form===window?formHandle:{type:'int',value:{kind:'widget',control:-1,form:name}}],'bool',[8])}
      }
      if(memberName==='删除菜单条目' && expr.args.length===3){
        const args=expr.args.map(arg=>lowerValue(arg,location))
        if(args.some(a=>a.type!=='int'))return fail(location,'删除菜单条目需要整数型参数')
        return {type:'bool',value:invoke(adapters.krnln,10234,args,'bool',[1,1,1])}
      }
      if(memberName==='弹出菜单'||memberName==='弹出托盘菜单'){
        const [menu,...coords]=expr.args
        const key=menu?.kind==='var'?menu.name:menu?.kind==='ctrlProp'&&menu.objectName===window.name?menu.propertyName:''
        const scope=menu?.kind==='var'?scopeOf(key):undefined
        const slot=scope?.get(key)
        const id=menus.get(key)
        const menuValue=scope
          ? slot?.menu && slot.length===undefined ? scalar(key,location) : undefined
          : id ? numberArg(id) : undefined
        if(!menuValue||coords.length>2)return fail(location,'弹出菜单需要当前窗口的菜单和可选坐标')
        const values=[formHandle,menuValue]
        const tags=[8,1]
        for(let i=0;i<2;i++){
          const arg=coords[i]
          if(!arg||arg.kind==='omitted'){values.push(numberArg(0));tags.push(0);continue}
          const pos=coerce(lowerValue(arg,location),'int')
          if(pos.type!=='int')return fail(location,'菜单坐标需要整数型')
          values.push(pos);tags.push(1)
        }
        return {type:'int',value:invoke(adapters.krnln,10221,values,'int',tags)}
      }
      if(memberName==='置托盘图标'){
        const [icon,tip]=expr.args
        const data:TypedValue=!icon||icon.kind==='omitted'?{type:'bytes',value:zero}:lowerValue(icon,location)
        const text:TypedValue=!tip||tip.kind==='omitted'?{type:'text',value:zero}:lowerValue(tip,location)
        if(data.type!=='bytes'||text.type!=='text'||expr.args.length>2)return fail(location,'托盘图标需要字节集和提示文本')
        const event='_'+window.name+'_托盘事件'
        const cb=callableNames.has(event)?visibleFunction(event,location):undefined
        if(cb&&(cb.parameters.length!==1||cb.parameters[0].type!=='int'||cb.parameters[0].byRef||cb.parameters[0].array))return fail(location,'托盘事件需要整数型操作类型')
        return {type:'bool',value:invoke(adapters.krnln,10226,[formHandle,data,text,cb?{type:'int',value:{kind:'callback',symbol:cb.symbol}}:numberArg(0)],'bool',[8,4,3,8])}
      }
    }
    if (!parts && expr.name==='延迟' && !callableNames.has(expr.name)) return bridgeCall({...expr,name:'延时'},location,output,statement)
    if (window && !callableNames.has(expr.name) && !parts?.[2] &&
        adapters.krnln.methods.some(m=>m.owner==='窗口' && m.name===memberName)) {
      if (!parts) return bridgeCall({...expr,name:window.name+'.'+expr.name}, location, output, statement)
      const key=parts[1]
      const scope=scopeOf(key)
      const controlSlot=scope?.get(key)?.location===key
      if(scope&&!controlSlot&&!obj?.library.methods.some(m=>m.owner===obj?.name&&m.name===memberName)){
        unitVariable=asUnit(key,location)
        if(unitVariable)obj={name:'窗口',library:adapters.krnln}
      }
      if ((!scope || controlSlot) && (!obj || ((obj.control||controlSlot) && !obj.library.methods.some(m=>m.owner===obj?.name && m.name===memberName)))) {
        const foreign=foreignControls.get(key)
        if(foreign&&foreign.form.controls[foreign.index].className){
          const handle:TypedValue={type:'int',value:{kind:'widget',control:foreign.index+1,form:foreign.form.name}}
          unitVariable={type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
          obj={name:'窗口',library:adapters.krnln}
        }
        unitIndex=window.controls.findIndex(c=>c.name===parts[1] && !!c.className)
        if (unitIndex>=0) obj={name:'窗口',library:adapters.krnln}
      }
    }
    if (parts && !obj) return
    if (callableNames.has(expr.name)) {
      // A zero-argument wrapper can coexist with a library overload taking arguments.
      const candidates=functions.get(expr.name)
      if(!expr.args.length || !candidates?.length || candidates.some(c=>c.parameters.length))return
    }
    const name = memberName
    if(!parts && name==='写到内存' && libraries.available.has('commobj') && !callableNames.has(name) && !dlls.has(name) &&
      expr.args.length>=2 && expr.args.length<=3 && (!expr.args[2]||expr.args[2].kind==='omitted')){
      const data=lowerValue(expr.args[0],location),token=lowerValue(expr.args[1],location)
      if((data.type!=='text'&&data.type!=='bytes')||token.type!=='int')return fail(location,'需要文本或字节集和快速对象缓冲区编号')
      return {type:'bool',value:invoke(adapters.commobj,20004,[data,token],'bool',[tag[data.type],1])}
    }
    if(!parts && name==='多文件对话框' && !dlls.has(name)){
      if(!output||expr.args.length>6)return fail(location,'多文件对话框返回文本型动态数组，最多接受六个参数')
      const dest=variable(output,location,true)
      if(dest.type!=='text'||dest.length!==0)return fail(location,'多文件对话框需要文本型动态数组')
      const args:TypedValue[]=[{type:'int',value:{kind:'arrayPointer',array:{...dest,length:0}}}]
      const tags=[1]
      for(const [i,type] of ['text','text','int','text','bool','int'].entries()){
        const arg=expr.args[i]
        if(!arg||arg.kind==='omitted'){args.push(numberArg(0));tags.push(0);continue}
        if(i===5&&window&&arg.kind==='var'&&arg.name===window.name){
          args.push(formHandle);tags.push(8);continue
        }
        const input=lowerValue(arg,location)
        if(input.type!==type)return fail(location,'多文件对话框第 '+(i+1)+' 个参数类型错误')
        args.push(input);tags.push(tag[input.type])
      }
      return {type:'int',value:invoke(adapters.krnln,10318,args,'int',tags)}
    }
    const declaredDll = !parts && dlls.get(name)
    const dll = declaredDll && !(legacyReferenceTemps && expr.args.length>declaredDll.params.length &&
      adapters.krnln.methods.some(m=>!m.owner&&m.name===name)) && declaredDll
    if (dll) {
      if(legacyReferenceTemps&&/^kernel32\.dll$/i.test(dll.dll)&&dll.entry==='lstrcpynA'&&dll.result==='文本型'&&
        dll.params[0]?.array&&dll.params[0].type==='字节型'&&expr.args.length===3&&
        expr.args.slice(1).every(a=>a.kind==='number'&&a.value===0n)){
        // Legacy zero-length copies read a NUL-terminated byte array. Do not
        // pass the address of an unpacked column or scan beyond its length.
        const array=arrayVariable(expr.args[0],location,name)
        if(array.type!=='int')return fail(location,'需要字节数组')
        const data=invoke(adapters.krnln,10064,[{type:'int',value:{kind:'arrayPointer',array}},numberArg(1)],'bytes',[8,1])
        return {type:'text',value:invoke(adapters.krnln,10065,[{type:'bytes',value:data},numberArg(1),numberArg(0)],'text',[4,1,1])}
      }
      if(legacyReferenceTemps&&statement&&/^kernel32\.dll$/i.test(dll.dll)&&dll.entry==='lstrcpyA'&&
        expr.args.length===2&&dll.params.length===2&&dll.params.every(p=>p.type==='字节集'&&!p.array)){
        const [dest,src]=expr.args
        const key=dest.kind==='var'?dest.name:dest.kind==='ctrlProp'?dest.objectName+'.'+dest.propertyName:''
        const target=key?scopeOf(key)?.get(key):undefined
        if(target?.type==='bytes'&&target.length===undefined){
          const source=lowerValue(src,location)
          if(source.type!=='bytes')return fail(location,'文件名缓冲区需要字节集')
          return {type:'int',value:invoke(adapters.krnln,12032,[{type:'int',value:{kind:'address',target}},source],'int',[8,4])}
        }
      }
      if(/^gdi32(?:\.dll)?$/i.test(dll.dll) && dll.entry==='SetEnhMetaFileBits' && expr.args.length===2 &&
        dll.params[1]?.type==='字节集' && expr.args[0].kind==='call' && expr.args[0].name==='取字节集长度' &&
        expr.args[1].kind==='var' && expr.args[0].args[0]?.kind==='var' && expr.args[0].args[0].name===expr.args[1].name){
        const bytes=lowerValue(expr.args[1],location)
        if(bytes.type!=='bytes')fail(location,'图元文件需要字节集')
        return {type:'int',value:{kind:'runtime',operation:'dll',dll:{...dll,params:[dll.params[0],{...dll.params[1],ref:false}]},
          args:[lowerValue(expr.args[0],location),bytes],resultType:'int'}}
      }
      if(/^gdi32(?:\.dll)?$/i.test(dll.dll) && ['Polygon','PolyBezier'].includes(dll.entry) && expr.args.length===3){
        const [dc,ptr,count]=expr.args
        if(ptr.kind==='call' && ptr.name==='取变量地址' && ptr.args.length===1){
          const coords=recordColumns(ptr.args[0],location)
          if(coords?.length!==2||coords.some(c=>c.type!=='int'))fail(location,'需要包含两个整数成员的点数组')
          const handle=lowerValue(dc,location),size=lowerValue(count,location)
          if(handle.type!=='int'||size.type!=='int')fail(location,'画布句柄与点数需要整数型')
          return {type:'bool',value:invoke(adapters.krnln,10395,[handle,
            ...coords.map((array):TypedValue=>({type:'int',value:{kind:'arrayPointer',array}})),
            size,numberArg(Number(dll.entry==='PolyBezier'))],'bool',[1,8,8,1,1])}
        }
      }
      if(window&&/^user32(?:\.dll)?$/i.test(dll.dll)&&dll.entry==='EnumChildWindows'&&expr.args.length===3){
        const [parent,handler,data]=expr.args
        if(handler.kind!=='var'||!handler.name.startsWith('&'))return fail(location,'枚举子窗口需要子程序地址')
        const cb=visibleFunction(handler.name.slice(1),location)
        if(legacyReferenceTemps && !cb.resultType && cb.parameters.length===1 && cb.parameters[0].type==='int' &&
          !cb.parameters[0].byRef && !cb.parameters[0].array && !cb.parameters[0].optional && data.kind==='text' && !data.value){
          const handle=lowerValue(parent,location)
          if(handle.type!=='int')fail(location,'枚举子窗口需要整数句柄')
          return {type:'bool',value:invoke(adapters.krnln,10392,[handle,formHandle,{type:'int',value:{kind:'callback',symbol:cb.symbol}}],'bool',[1,8,8])}
        }
        if(!['bool','int'].includes(cb.resultType??'')||cb.parameters.length!==2||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional))
          return fail(location,'枚举子窗口回调需要两个整数型参数及逻辑或整数型返回值')
        const handle=lowerValue(parent,location),context=lowerValue(data,location)
        if(handle.type!=='int'||context.type!=='int')return fail(location,'枚举子窗口参数需要整数型')
        return {type:'bool',value:invoke(adapters.krnln,10333,[handle,formHandle,{type:'int',value:{kind:'callback',symbol:cb.symbol}},context],'bool',[1,8,8,1])}
      }
      if(window&&/^user32(?:\.dll)?$/i.test(dll.dll)&&dll.entry==='SetTimer'&&expr.args.length===4){
        const raw=expr.args[3]
        const arg=raw.kind==='call'&&raw.name==='到整数'?raw.args[0]:raw
        if(arg?.kind==='var'&&arg.name.startsWith('&')){
          const cb=visibleFunction(arg.name.slice(1),location)
          if((cb.parameters.length!==0&&cb.parameters.length!==4)||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional))
            return fail(location,'定时器回调应为无参或四个整数型参数')
          const args=expr.args.slice(0,3).map(e=>lowerValue(e,location))
          if(args.some(v=>v.type!=='int'))return fail(location,'定时器需要整数型参数')
          return {type:'int',value:invoke(adapters.krnln,10331,[...args,formHandle,{type:'int',value:{kind:'callback',symbol:cb.symbol}}],'int',[1,1,1,8,8])}
        }
      }
      if(window&&/^user32(?:\.dll)?$/i.test(dll.dll)&&/^(SetWindowLong|GetWindowLong|CallWindowProc)[AW]$/.test(dll.entry)){
        const [handle,slot,raw]=expr.args
        const integer=(arg:Expr)=>{
          const v=lowerValue(arg,location)
          if(v.type!=='int'&&v.type!=='long')return fail(location,'窗口消息参数需要整数')
          return coerce(v,'int')
        }
        if(dll.entry.startsWith('CallWindowProc')&&expr.args.length===5 && dll.params[0]?.type === '整数型' && pointerSize === 8){
          return {type:'int',value:invoke(adapters.krnln,10330,expr.args.map(integer),'int',[8,1,1,1,1])}
        }
        const proc=slot&&(slot.kind==='number'?Number(slot.value)===-4:slot.kind==='unop'?slot.operator==='-'&&slot.operand.kind==='number'&&Number(slot.operand.value)===4:
          slot.kind==='const'&&(()=>{const n=lowerValue(slot,location).value;return n.kind==='literal'&&n.value===-4})())
        if(proc&&handle){
          if(!raw&&dll.entry.startsWith('GetWindowLong'))return {type:'int',value:invoke(adapters.krnln,10327,[integer(handle)],'int',[1])}
          if(raw&&dll.entry.startsWith('SetWindowLong')){
            const arg=raw.kind==='call'&&raw.name==='到整数'&&raw.args.length===1?raw.args[0]:raw
            if(arg.kind==='var'&&arg.name.startsWith('&')){
              const cb=visibleFunction(arg.name.slice(1),location)
              if(cb.resultType!=='int'||cb.parameters.length!==4||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional))
                return fail(location,'窗口回调需要四个整数型参数并返回整数型')
              return {type:'int',value:invoke(adapters.krnln,10328,[integer(handle),formHandle,{type:'int',value:{kind:'callback',symbol:cb.symbol}}],'int',[1,8,8])}
            }
            const slot=arg.kind==='var'?scopeOf(arg.name)?.get(arg.name):undefined
            if(slot?.windowProc?.symbol){
              const symbol=slot.windowProc.symbol
              return {type:'int',value:invoke(adapters.krnln,10328,[integer(handle),formHandle,{type:'int',value:{kind:'select',index:{kind:'load',source:slot},options:[{kind:'callback',symbol}],location}}],'int',[1,8,8])}
            }
            return {type:'int',value:invoke(adapters.krnln,10329,[integer(handle),integer(arg)],'int',[1,8])}
          }
        }
      }
      if(dll.entry==='EnumFontsA'&&/^gdi32\.dll$/i.test(dll.dll)&&expr.args.length===4){
        const [dc,family,callback,data]=expr.args
        if(callback.kind!=='var'||!callback.name.startsWith('&')||family.kind!=='number'||Number(family.value)!==0)
          return fail(location,'EnumFontsA 需要空字体族及子程序地址')
        const cb=visibleFunction(callback.name.slice(1),location)
        if(cb.resultType!=='int'||cb.parameters.length!==4||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional))
          return fail(location,'字体枚举回调需要四个整数型参数并返回整数型')
        const context=lowerValue(data,location)
        const acquire=dc.kind==='call'&&dlls.get(dc.name)?.entry==='GetDC'&&dc.args.length===1
        const device=lowerValue(acquire?dc.args[0]:dc,location)
        if(context.type!=='int'||device.type!=='int')return fail(location,'无效的设备场景或字体枚举参数')
        return {type:'int',value:invoke(adapters.krnln,10307,[device,numberArg(Number(acquire)),{type:'int',value:{kind:'callback',symbol:cb.symbol}},context,
          window?formHandle:numberArg(0),numberArg(Number(!!window))],'int',[8,1,8,1,8,1])}
      }
      if(!dll.dll&&dll.entry==='RtlMoveMemory'&&expr.args.length===3&&expr.args[1].kind==='var'&&versionSlices.has(expr.args[1].name)){
        const [dest,token,size]=expr.args.map(arg=>lowerValue(arg,location))
        if(dest.type!=='bytes'||dest.value.kind!=='load'||token.type!=='int'||size.type!=='int')return fail(location,'需要版本信息目标字节集和长度')
        return {type:'int',value:invoke(adapters.krnln,10936,[{type:'int',value:{kind:'address',target:dest.value.source}},token,size],'int',[8,1,1])}
      }
      if(dll.entry==='RtlMoveMemory'&&/^kernel32(?:\.dll)?$/i.test(dll.dll)&&expr.args.length===3&&
         expr.args[2].kind==='number'&&Number(expr.args[2].value)===40&&window){
        const pos=dll.params[0]?.type==='MINMAXINFO'?0:1
        const arg=expr.args[pos]
        const record=arg.kind==='var'?rowRecord(arg.name):undefined
        if(arg.kind==='var'&&record?.name==='MINMAXINFO'&&record.arrayLength===undefined&&record.fields.size===10&&
           !record.lengths.size&&!record.refs.size&&[...record.fields.values()].every(t=>t==='int')&&
           [...record.widths.values()].every(n=>n===4)&&dll.params[pos]?.type===record.name){
          const token=lowerValue(expr.args[1-pos],location)
          if(token.type!=='int')return fail(location,'窗口坐标需要消息参数')
          const members=[...record.fields.keys()].map((key):TypedValue=>({type:'int',value:{kind:'address',target:variable(arg.name+'.'+key,location)}}))
          return {type:'int',value:invoke(adapters.krnln,10332,[token,numberArg(pos),...members],'int',[1,1,...members.map(()=>8)])}
        }
      }
      if(dll.entry==='RtlMoveMemory'&&!dll.dll&&expr.args.length===3&&expr.args[0].kind==='var'&&expr.args[2].kind==='number'&&Number(expr.args[2].value)===60&&
        [...dlls.values()].some(d=>d.entry==='EnumFontsA')){
        const key=expr.args[0].name
        const record=scopeOf(key)?.records.get(key)
        if(record&&record.name===dll.params[0]?.type&&record.arrayLength===undefined&&!record.refs.size&&record.fields.size===14&&
          [...record.widths.values()].join(',')==='4,4,4,4,4,1,1,1,1,1,1,1,1,1'&&record.lengths.size===1){
          const fields=[...record.fields.keys()]
          const last=fields.pop()!
          const token=lowerValue(expr.args[1],location)
          if(record.lengths.get(last)!==32||token.type!=='int')return fail(location,'无效的 LOGFONTA 数据')
          const array=arrayVariable({kind:'var',name:key+'.'+last},location,name)
          const out=fields.map((field):TypedValue=>({type:'int',value:{kind:'address',target:variable(key+'.'+field,location)}}))
          return {type:'int',value:invoke(adapters.krnln,10308,[token,...out,{type:'int',value:{kind:'arrayPointer',array}}],'int',[1,...out.map(()=>8),8])}
        }
      }
      if(dll.staticFiles){
        if(!/^@?[\w?$@]+$/.test(dll.entry))return fail(location,'无效的静态链接符号')
        if(dll.dll.toLowerCase()==='user32.lib'){
          maxCallArgs=Math.max(maxCallArgs,5) // bounded formatting also takes a capacity
          const [out,format]=expr.args
          if(expr.args.length!==4||dll.params.some(p=>p.optional)||dll.entry!=='@_wsprintfA'||out?.kind!=='var'||format?.kind!=='text'||!/^([^%]|%%)*%s([^%]|%%)*%[Xxdu]([^%]|%%)*$/.test(format.value)
            ||dll.params.map(p=>p.type).join()!=='文本型,文本型,文本型,整数型'||dll.params.some(p=>p.ref||p.array))
            return fail(location,'静态 wsprintfA 需要文本缓冲区和匹配的文本、整数格式')
        }
      }else if (!/^[\w-][\w.-]*\.(?:dll|ime|ocx|drv|cpl|exe|ax|acm)$/i.test(dll.dll) ||
        (!/^[\w\p{Script=Han}?$@][\w\p{Script=Han}?$@.]*$/u.test(dll.entry) && dllOrdinal(dll.entry) === undefined))
        fail(location, name + ' 需要 DLL 文件名和导出名称或序号（#1 到 #65535）')
      const drawing=['GetWindowRect','GetClientRect','DrawFocusRect','ClipCursor','FillRect','ClientToScreen','ScreenToClient'].indexOf(dll.entry)
      if(/^user32\.dll$/i.test(dll.dll)&&drawing>=0&&expr.args.length===(drawing===3?1:drawing===4?3:2)){
        const pos=drawing===3?0:1
        const dest=expr.args[pos]
        const key=dest.kind==='arrayIdx'?dest.arrayName:dest.kind==='var'?dest.name:dest.kind==='ctrlProp'?dest.objectName+'.'+dest.propertyName:''
        const rect=rowRecord(key)
        if(rect&&rect.name===dll.params[pos]?.type&&rect.fields.size===(drawing>=5?2:4)&&!rect.lengths.size&&!rect.refs.size&&
          [...rect.fields.values()].every(t=>t==='int')&&[...rect.widths.values()].every(w=>w===4)){
          const h=drawing===3?numberArg(0):lowerValue(expr.args[0],location)
          if(h.type!=='int')return fail(location,'需要窗口句柄')
          if(dest.kind==='arrayIdx'&&dest.indexExprs.some(e=>e.kind!=='var'&&e.kind!=='number'))return fail(location,'矩形数组需要简单下标')
          const out=[...rect.fields.keys()].map((k):TypedValue=>({type:'int',value:{kind:'address',target:dest.kind==='arrayIdx'?element({...dest,arrayName:key+'.'+k},location):variable(key+'.'+k,location)}}))
          const result=drawing===3?'bool':'int'
          const brush=drawing===4?[lowerValue(expr.args[2],location)]:[]
          if(brush.some(v=>v.type!=='int'))return fail(location,'需要画刷句柄')
          return {type:result,value:invoke(adapters.krnln,10319,[h,numberArg(drawing),...out,...brush],result,[1,1,...out.map(()=>8),...brush.map(()=>1)])}
        }
      }
      if(/^shell32\.dll$/i.test(dll.dll)&&dll.entry==='SHBrowseForFolderA'&&expr.args.length===1&&expr.args[0].kind==='var'){
        const key=expr.args[0].name,record=rowRecord(key)
        if(record?.name===dll.params[0]?.type&&record&&record.arrayLength===undefined&&!record.lengths.size&&!record.refs.size&&
          ['int,int,text,text,int,int,int,int','int,int,text,text,int,long,int,int'].includes([...record.fields.values()].join(','))){
          const fields=[...record.fields.keys()].map((name):TypedValue=>({type:'int',value:{kind:'address',target:variable(key+'.'+name,location)}}))
          if([...record.fields.values()][5]==='long')fields.push(numberArg(1))
          return {type:'int',value:invoke(adapters.krnln,10320,fields,'int',fields.map(()=>8))}
        }
      }
      if(/^shell32\.dll$/i.test(dll.dll)&&dll.entry==='SHGetPathFromIDListA'&&expr.args.length===2){
        const id=lowerValue(expr.args[0],location),path=lowerValue(expr.args[1],location)
        if(id.type!=='int'||path.type!=='text'||path.value.kind!=='load')return fail(location,'需要目录标识与可写路径')
        return {type:'int',value:invoke(adapters.krnln,10321,[id,{type:'int',value:{kind:'address',target:path.value.source}}],'int',[1,8])}
      }
      // Legacy LVBKIMAGE contains pointer-sized fields; construct the native layout in iext.
      if(/^user32\.dll$/i.test(dll.dll)&&dll.entry==='SendMessageA'&&expr.args.length===4){
        const [handle,message,wp,info]=expr.args
        const list=handle.kind==='call'&&!handle.args.length&&/^([\p{L}\d_]+)\.取窗口句柄$/u.exec(handle.name)?.[1]
        const record=info.kind==='var'&&scopeOf(info.name)?.records.get(info.name)
        if(info.kind==='var'&&record&&record.name===dll.params[3]?.type&&record.name.toUpperCase()==='TOOLINFO'&&
          record.arrayLength===undefined&&!record.refs.size&&!record.lengths.size&&
          [...record.fields.values()].join(',')==='int,int,int,int,int,int,int,int,int,text,int'){
          const args=[handle,message,wp].map(x=>lowerValue(x,location))
          if(args.some(x=>x.type!=='int'))return fail(location,'工具提示消息需要整数型参数')
          const fields=[...record.fields.keys()].map((name):TypedValue=>({type:'int',value:{kind:'address',target:variable(info.name+'.'+name,location)}}))
          return {type:'int',value:invoke(adapters.krnln,10322,[...args,...fields],'int',[1,1,1,...fields.map(()=>8)])}
        }
        if(list&&objects.get(list)?.name==='超级列表框'&&message.kind==='number'&&Number(message.value)===4164&&
          record&&info.kind==='var'&&record.name===dll.params[3]?.type&&record.arrayLength===undefined&&!record.lengths.size&&
          [...record.fields.values()].join(',')==='int,int,text,int,int,int'){
          const w=lowerValue(wp,location)
          if(w.type!=='int')return fail(location,'发送消息需要整数型参数')
          const fields=[...record.fields].map(([key,type]):TypedValue=>({type,value:{kind:'load',source:variable(info.name+'.'+key,location)}}))
          return {type:'int',value:invoke(adapters.iext,20005,[receiver(list,location),w,...fields],'int',[objects.get(list)?.control?8:5,1,1,1,3,1,1,1])}
        }
      }
      if(dll.dll.toLowerCase()==='kernel32.dll'&&dll.entry==='GetShortPathNameA'&&expr.args.length===3&&dll.params[1]?.ref){
        const source=lowerValue(expr.args[0],location),out=lowerValue(expr.args[1],location),size=lowerValue(expr.args[2],location)
        if(source.type!=='text'||out.type!=='text'||out.value.kind!=='load'||size.type!=='int')return fail(location,'短路径转换需要源文件名、目标文本变量和缓冲区大小')
        return {type:'int',value:invoke(adapters.krnln,10244,[source,{type:'int',value:{kind:'address',target:out.value.source}},size],'int',[3,1,1])}
      }
      const resultType = dll.result ? nativeType(dll.result) : 'int'
      if (!resultType || !['int','bool','long','real','text'].includes(resultType)) fail(location, name + ' 暂不支持此 DLL 返回类型 ' + dll.result)
      if (!dll.result && !statement) fail(location, name + ' 没有返回值')
      if (expr.args.length > dll.params.length || dll.params.length > 64) fail(location, name + ' DLL 参数数量错误')
      if(/^version\.dll$/i.test(dll.dll)&&['GetFileVersionInfoSizeA','GetFileVersionInfoA','VerQueryValueA'].includes(dll.entry)){
        const which=['GetFileVersionInfoSizeA','GetFileVersionInfoA','VerQueryValueA'].indexOf(dll.entry)
        const sig=[['text','int'],['text','int','int','&bytes'],['bytes','text','&int','&int']][which]
        if(expr.args.length!==sig.length||!['bool','int'].includes(resultType))return fail(location,'版本信息参数或返回类型无效')
        const args=expr.args.map((arg,i):TypedValue=>{
          const v=lowerValue(arg,location)
          if(sig[i]===v.type)return v
          if(sig[i]!=='&'+v.type||v.value.kind!=='load')return fail(location,'版本信息需要匹配的输出变量')
          if(which===2&&i===2&&arg.kind==='var')versionSlices.add(arg.name)
          return {type:'int',value:{kind:'address',target:v.value.source}}
        })
        return {type:resultType,value:invoke(adapters.krnln,10933+which,args,resultType,args.map((v,i)=>sig[i].startsWith('&')?8:tag[v.type]))}
      }
      if(/^shell32\.dll$/i.test(dll.dll)&&/^ShellExecuteEx[AW]$/.test(dll.entry)){
        if(dll.params.length!==1 || dll.params[0].array || expr.args[0]?.kind!=='var' || (resultType!=='int'&&resultType!=='bool'))
          return fail(location,'ShellExecuteEx 需要单个执行信息结构变量')
        const key=expr.args[0].name
        const record=scopeOf(key)?.records.get(key)
        if(record && record.name===dll.params[0].type && record.arrayLength===undefined&&!record.refs.size&&!record.lengths.size){
          const keys=[...record.fields.keys()]
          const full='cbSize fMask hwnd lpVerb lpFile lpParameters lpDirectory nShow hInstApp lpIDList lpClass hkeyClass dwHotKey hIcon hProcess'.split(' ')
          // 仅精易混淆字段按布局读取。具名结构始终按字段名查找，兼容原有的 12 项声明。
          const hidden=keys.length===full.length && (
            keys.every(k=>/^_StructMem_0x[\da-f]+$/i.test(k)) || keys.every((k,i)=>k==='_StructMem_'+i))
          const fields=full.map((name,i)=>hidden?keys[i]:keys.find(k=>k.toLowerCase()===name.toLowerCase()))
          for(const i of [0,8,14]){
            const field=fields[i]
            if(field && (record.fields.get(field)!=='int'||record.widths.get(field)!==4))
              return fail(location,'ShellExecuteEx 结构成员不匹配「'+full[i]+'」')
          }
          const values=[1,2,3,4,5,6,7,9,10,11,12,13].map((i):TypedValue=>{
            const field=fields[i]
            const type=field && record.fields.get(field)
            const text=[3,4,5,6,10].includes(i)
            if(!field || !type || (text
              ? type!=='text' && !(type==='bytes'&&dll.entry==='ShellExecuteExW')
              : type!=='int' || record.widths.get(field)!==4))
              return fail(location,'ShellExecuteEx 结构成员不匹配「'+full[i]+'」')
            return {type,value:{kind:'load',source:variable(key+'.'+field,location)}}
          })
          return {type:resultType,value:invoke(adapters.krnln,10306,values,resultType,values.map(v=>tag[v.type]))}
        }
        return fail(location,'ShellExecuteEx 需要匹配的执行信息结构')
      }
      // 旧工程的通用对话框把指针声明为 32 位整数。按字段传址，由运行库构造本机结构。
      const preview=/^msvfw32\.dll$/i.test(dll.dll)&&/^Get(?:Open|Save)FileNamePreviewA?$/.test(dll.entry)
      if((preview||(/^comdlg32\.dll$/i.test(dll.dll)&&['GetOpenFileNameA','GetSaveFileNameA','ChooseColorA'].includes(dll.entry)))&&
        dll.params.length===1&&!dll.params[0].array&&expr.args[0]?.kind==='var'){
        const key=expr.args[0].name
        const record=scopeOf(key)?.records.get(key)
        const color=dll.entry==='ChooseColorA'
        const layout=color?'lStructSize hwndOwner hInstance rgbResult lpCustColors flags lCustData lpfnHook lpTemplateName':
          'lStructSize hwndOwner hInstance lpstrFilter lpstrCustomFilter nMaxCustFilter nFilterIndex lpstrFile nMaxFile lpstrFileTitle nMaxFileTitle lpstrInitialDir lpstrTitle Flags nFileOffset nFileExtension lpstrDefExt lCustData lpfnHook lpTemplateName pvReserved dwReserved FlagsEx'
        if(record && record.name===dll.params[0].type && record.arrayLength===undefined && !record.refs.size && !record.lengths.size){
          const keys=[...record.fields.keys()]
          const legacy=!color && keys.length===20
          // Some older CHOOSECOLOR declarations omit Flags. Keep the
          // runtime ABI intact with a zero-initialized field, never shift pointers.
          const shortColor=color&&keys.join(',')==='长度,窗口句柄,hInstance,rgbResult,颜色数长度,lCustData,lpfnHook,lpTemplateName'
          const localized=!color && keys.length===23 && keys[0]==='结构尺寸' && keys[7]==='全路径名' && keys[13]==='标志'
          const args=layout.split(' ').slice(0,legacy?20:undefined).map((field,i):TypedValue=>{
            if(shortColor&&i===5){
              const flags=addLocal('$colorFlags'+localCount,'int',location)
              initializers.push({kind:'store',target:flags,value:zero})
              return {type:'int',value:{kind:'address',target:flags}}
            }
            const actual=shortColor?keys[i>5?i-1:i]:legacy||localized?keys[i]:keys.find(k=>k.toLowerCase()===field.toLowerCase())
            // lpTemplateName may be an unused numeric resource ID. The bridge
            // refuses hook/template flags and never dereferences that field.
            const templateId=legacy&&i===19&&actual&&record.fields.get(actual)==='int'
            const expected=templateId?'int':color?([4,8].includes(i)?'text':'int'):[3,7].includes(i)?'bytes':([4,9,11,12].includes(i)||legacy&&[16,19].includes(i))?'text':'int'
            if(!actual || record.fields.get(actual)!==expected)fail(location,name+' 对话框结构成员不匹配「'+field+'」')
            return {type:'int',value:{kind:'address',target:variable(key+'.'+actual,location)}}
          })
          const type=resultType==='bool'?'bool':'int'
          const open=dll.entry.startsWith('GetOpenFileName')
          const op=color?10277:preview?(open?12030:12031):(open?10278:10279)
          return {type,value:invoke(adapters.krnln,op,args,type,args.map(()=>8))}
        }
      }
      // Legacy PROCESSENTRY32 has a 32-bit heap field and often a 256-byte name.
      // Marshal via a native structure so the OS never overwrites a smaller record.
      if(/^kernel32\.dll$/i.test(dll.dll) && ['Process32First','Process32Next','Module32First','Module32Next'].includes(dll.entry) &&
          dll.params.length===2 && expr.args[1]?.kind==='var' && (resultType==='bool'||resultType==='int')){
        const key=expr.args[1].name, layout=rowRecord(key)
        const fields=[...layout?.fields.keys()??[]]
        const moduleEntry=dll.entry.startsWith('Module32')
        const fixed=moduleEntry?8:9
        if(!layout || layout.name!==dll.params[1].type || layout.arrayLength!==undefined ||
            fields.length!==10 || fields.some(s=>layout.fields.get(s)!=='int') || layout.refs.size ||
            !fields.every((s,i)=>layout.widths.get(s)===(i>=fixed?1:4)&&layout.lengths.has(s)===(i>=fixed)))
          return fail(location,'需要兼容的 '+(moduleEntry?'MODULEENTRY32':'PROCESSENTRY32')+' 结构')
        const handle=lowerValue(expr.args[0],location)
        if(handle.type!=='int')return fail(location,'快照句柄需要整数型')
        const args=[handle,...fields.map((s,i):TypedValue=>i>=fixed?
          {type:'int',value:{kind:'arrayPointer',array:arrayVariable({kind:'var',name:key+'.'+s},location,name)}}:
          {type:'int',value:{kind:'address',target:variable(key+'.'+s,location)}})]
        return {type:resultType,value:invoke(adapters.krnln,moduleEntry?(dll.entry==='Module32First'?10931:10932):(dll.entry==='Process32First'?10816:10817),args,resultType,args.map((_,i)=>i?8:1))}
      }
      // Win64 passes POINT by value in one register, unlike two separate integer arguments.
      if(/^user32(?:\.dll)?$/i.test(dll.dll) && dll.entry==='PtInRect' && expr.args.length===3 &&
          dll.params.length===3 && (resultType==='bool'||resultType==='int')){
        const row=expr.args[0]
        const key=row.kind==='arrayIdx'?row.arrayName:row.kind==='var'?row.name:''
        const rec=rowRecord(key)
        if(rec && rec.name===dll.params[0].type && rec.fields.size===4 && rec.widths.size===4 &&
            !rec.lengths.size && !rec.refs.size && [...rec.widths.values()].every(w=>w===4) &&
            (row.kind==='arrayIdx'?row.indexExprs.length===1&&['var','number'].includes(row.indexExprs[0].kind):rec.arrayLength===undefined)){
          const values=[...rec.fields.keys()].map((field):TypedValue=>row.kind==='arrayIdx'?
            {type:'int',value:{kind:'element',target:element({...row,arrayName:key+'.'+field},location)}}:
            scalar(key+'.'+field,location))
          values.push(...expr.args.slice(1).map(a=>lowerValue(a,location)))
          if(values.some(v=>v.type!=='int'))return fail(location,'PtInRect 需要整数型坐标')
          return {type:resultType,value:invoke(adapters.krnln,10815,values,resultType,values.map(()=>1))}
        }
      }
      if(/^gdi32\.dll$/i.test(dll.dll)&&/^GetObject[AW]$/.test(dll.entry)&&expr.args.length===3&&expr.args[2].kind==='var'){
        const key=expr.args[2].name
        const layout=rowRecord(key)
        const fields=layout?[...layout.fields.keys()]:[]
        const stripped=legacyReferenceTemps&&layout&&/^_+$/.test(layout.name)&&fields.length===7&&
          fields.every((k,i)=>/^_StructMem_0x[\da-f]+$/i.test(k)&&layout.widths.get(k)===[4,4,4,4,2,2,4][i]&&layout.refs.has(k)===(i===6))
        const names=stripped?fields:['bmType','bmWidth','bmHeight','bmWidthBytes','bmPlanes','bmBitsPixel','bmBits']
        if(layout&&(layout.name==='BITMAP'||stripped)&&layout.arrayLength===undefined&&layout.fields.size===names.length&&
            names.every(field=>layout.fields.get(field)==='int'&&!layout.lengths.has(field))&&
            !fn.lines.some(l=>new RegExp('\\.'+names[6]+'(?![\\p{L}\\d_])','u').test(l.text))){
          const args=expr.args.slice(0,2).map(v=>lowerValue(v,location))
          if(args.some(v=>v.type!=='int'))return fail(location,'位图句柄和长度需要整数型')
          for(const name of names)args.push({type:'int',value:{kind:'address',target:variable(key+'.'+name,location)}})
          return {type:'int',value:invoke(adapters.krnln,12001,args,'int',[1,1,8,8,8,8,8,8,8])}
        }
      }
      const dllRecords: NonNullable<RuntimeCall['dllRecords']> = new Map()
      const dllPrepare: NativeStatement[] = [], dllWriteBack: NativeStatement[] = []
      let columnIndex = 0
      let byteBuffer:'input'|'output'|undefined
      const args = dll.params.map((param, i): TypedValue => {
        const input = expr.args[i], expected = nativeType(param.type)
        const label = name + ' 第 ' + (i + 1) + ' 个参数'
        if (!input || input.kind === 'omitted') {
          if (!param.optional) fail(location, label + ' 不可省略')
          return numberArg(0)
        }
        if(input.kind==='call' && input.name==='类自身' && !input.args.length && !callableNames.has(input.name)){
          if(!fn.instance || i!==0 || expected!=='int' || param.ref || param.array || !/^_.+_.+/.test(dll.entry))
            return fail(location,'类自身需要作为 DLL 类方法的首个对象指针参数')
          if(fn.instance.refs.size||fn.instance.lengths.size||fn.instance.fields.size>512)
            return fail(location,'DLL 类对象暂不支持数组、指针或超过 512 个成员')
          // The internal record uses separate references. Materialize the
          // exported class ABI (one native word per member) for this call.
          const fields=[...fn.instance.fields].map(([key,type],j)=>{
            if(type==='object'||type==='bytes')fail(location,'DLL 类不支持成员「'+key+'」')
            return {offset:j*8,width:isManaged(type)?8:4,slot:variable('$self.'+key,location)}
          })
          dllRecords.set(i,{instance:true,size:fields.length*8,fields})
          return numberArg(0)
        }
        if(param.type==='子程序指针' && input.kind==='var' && input.name.startsWith('&'))
          return foreignCallback(visibleFunction(input.name.slice(1),location),location,
            /^SendMessageCallback[AW]$/.test(dll.entry)?4:dll.entry==='CreateThread'?1:undefined)
        if(param.type==='子程序指针' && input.kind==='var' && procedures.has(input.name))
          return {type:'int',value:{kind:'callback',symbol:input.name,slot:procedures.get(input.name)}}
        // GlobalSize 查询 HGLOBAL 对象大小，不能将结构体地址当作句柄传入。
        if(/^kernel32\.dll$/i.test(dll.dll) && dll.entry==='GlobalSize' && i===0 && records.has(param.type))
          return fail(location,'GlobalSize 需要全局内存句柄，不能传入结构体')
        if (records.has(param.type) && (input.kind === 'var' || input.kind === 'arrayIdx')) {
          const key = input.kind === 'var' ? input.name : input.arrayName
          const record = scopeOf(key)?.records.get(key)
          const userRecord = i === 0 && /^user32\.dll$/i.test(dll.dll)
          const windowClass = userRecord && /^RegisterClassEx[AW]$/.test(dll.entry)
          // WNDCLASSEX 的菜单名和类名是只读指针，注册期间按入口临时转换为 ANSI 或 UTF-16。
          // 其他 DLL 结构仍须有明确的定长布局，不能把运行库的文本对象作为原生指针传出。
          const classText = windowClass && record?.fields.size === 12 && !record.lengths.size && record.arrayLength === undefined
          if (!record || record.name !== param.type || record.refs.size || [...record.fields].some(([k,t],j) =>
              !record.widths.has(k) && !(classText && (j === 9 || j === 10) && t === 'text') &&
              (t !== 'long' || record.lengths.has(k) || record.arrayLength !== undefined)) || !record.fields.size)
            return fail(location,label + ' 需要定长整数成员结构 ' + param.type)
          let first = 1
          let dynamicIndex: NativeValue | undefined
          const length = record.arrayLength ?? 1
          if (input.kind === 'arrayIdx') {
            const index = input.indexExprs[0]
            if (!param.ref || param.array || !record.arrayLength || input.memberIndex || input.indexExprs.length !== 1)
              return fail(location,label + ' 结构数组传址需要一维数组元素')
            if (index.kind === 'number') {
              if (index.value < 1n || index.value > BigInt(length))
                return fail(location,label + ' 结构数组传址需要有效的常量下标')
              first = Number(index.value)
            } else {
              dynamicIndex = coerce(lowerValue(index, location),'int').value
            }
          } else if (param.array !== (record.arrayLength !== undefined)) {
            return fail(location,label+' 需要匹配的定长结构或结构数组')
          }
          // A reference to row n may also denote the start of a contiguous
          // range. Marshal the suffix so subsequent records remain addressable.
          const rows = length - first + 1
          const cells = [...record.fields.keys()].reduce((n,k)=>n+(record.lengths.get(k)??1),0)
          if (!length || rows*record.fields.size>4096 || rows*cells>16384)
            return fail(location,label+' 需要匹配的定长结构或结构数组')
          let size = 0, alignment = 1
          const layout = [...record.fields].map(([field,type]) => {
            const width=type==='text'?pointerSize:type==='long'?8:record.widths.get(field)!
            alignment = Math.max(alignment,width)
            const offset = Math.ceil(size/width)*width
            const count=record.lengths.get(field)??1
            let slot:NativeSlot=variable(key+'.'+field,location,true)
            if (!count || count>1024 || (slot.length!==undefined && slot.indirect))
              return fail(location,label+' 需要不超过 1024 个成员的内嵌定长数组')
            if (record.arrayLength !== undefined && record.lengths.has(field)) {
              if (slot.type!=='bytes' || type!=='int' || slot.length!==length)
                return fail(location,label+' 结构数组内仅支持定长整数数组成员')
              slot = dllColumn({...slot,type:'bytes',length},first,rows,count,columnIndex++,location,dllPrepare,dllWriteBack)
            } else {
              if (slot.length !== undefined && slot.length !== length*count)
                return fail(location,label+' 结构数组成员数量不匹配')
              slot={...slot,slot:slot.slot+first-1}
            }
            size = offset+width*count
            return {offset,width,slot,count}
          })
          const stride=Math.ceil(size/alignment)*alignment
          if (windowClass) {
            const bytes = pointerSize === 8 ? 80 : 48
            const expected = [4, 4, pointerSize, 4, 4, ...Array(7).fill(pointerSize)]
            if (stride !== bytes || (layout.length === 12 && layout.some((f, j) => f.width !== expected[j]))) {
              return fail(location, label + ' 的 WNDCLASSEX' + dll.entry.slice(-1) + ' 布局不匹配，需要 ' + bytes + ' 字节，句柄和回调地址应为 ' + pointerSize + ' 字节')
            }
          }
          if (userRecord && /^(?:GetMessage[AW]|PeekMessage[AW]|TranslateMessage|DispatchMessage[AW])$/.test(dll.entry)) {
            const bytes = pointerSize === 8 ? 48 : 28
            if (stride < bytes) return fail(location, label + ' 的 MSG 结构至少需要 ' + bytes + ' 字节，当前为 ' + stride + ' 字节，请检查句柄、消息参数及坐标成员')
          }
          const fields = []
          for(let row=0;row<rows;row++) for(const {offset,width,slot,count} of layout) {
            for(let n=0;n<count;n++) fields.push({offset:row*stride+offset+n*width,width,
              slot:{...slot,length:undefined,slot:slot.slot+row*count+n}})
          }
          dllRecords.set(i,{indexed:!!dynamicIndex,copyBack:legacyReferenceTemps,size:stride*rows,fields})
          if (!dynamicIndex) return numberArg(0)
          // Evaluate a computed subscript once, in argument order. Both backends
          // add the checked byte offset to the contiguous array after staging it.
          const row = addLocal('$dllSubscript'+localCount,'int',location)
          const current: NativeValue = {kind:'load',source:row}
          const outside: NativeValue = {kind:'binary',operator:'||',
            left:{kind:'binary',operator:'<',left:current,right:numberArg(1).value},
            right:{kind:'binary',operator:'>',left:current,right:numberArg(length).value}}
          return {type:'int',value:{kind:'sequence',statements:[
            {kind:'store',target:row,value:dynamicIndex},
            {kind:'if',condition:outside,yes:[{kind:'runtimeError',message:location+'：结构数组下标越界'}],no:[]},
          ],result:{kind:'binary',operator:'*',right:numberArg(stride).value,
            left:{kind:'binary',operator:'-',left:current,right:numberArg(1).value}}}}
        }
        if (param.array && (param.type==='小数型'||param.type==='双精度小数型')) {
          const array=arrayVariable(input,location,name)
          if(array.type!=='real'||array.indirect||!array.length||array.length>1024)
            return fail(location,label+' 需要不超过 1024 个成员的定长浮点数组')
          const width=param.type==='小数型'?4:8
          dllRecords.set(i,{size:array.length*width,fields:Array.from({length:array.length},(_,k)=>({
            offset:k*width,width,slot:{...array,length:undefined,slot:array.slot+k*storageSlots('real')}
          }))})
          return numberArg(0)
        }
        if (param.array && (param.type==='字节型'||param.type==='短整数型')) {
          const array=arrayVariable(input,location,name)
          const width=param.type==='字节型'?1:2
          if (array.type!=='int') return fail(location,label+' 需要整数数组')
          if (!array.length || array.indirect || array.length>1024) {
            // Native integer cells are 32 bits. Keep a separate, owned packed
            // payload alive through the call instead of exposing those cells.
            const data = addLocal('$dllPayload'+localCount,'bytes',location)
            const cursor = addLocal('$dllIndex'+localCount,'int',location)
            initializers.push({kind:'store',target:data,value:zero})
            const pack = invoke(adapters.krnln,10064,[{type:'int',value:{kind:'arrayPointer',array}},numberArg(width)],'bytes',[8,1])
            const index:NativeValue = {kind:'load',source:cursor}
            const pos:NativeValue = width===1 ? index : {kind:'binary',operator:'-',
              left:{kind:'binary',operator:'*',left:index,right:numberArg(width).value},right:numberArg(1).value}
            const read = runtimeValue(width===1?'readByte':'readShort','int',
              {type:'bytes',value:{kind:'load',source:data}},{type:'int',value:pos},numberArg(0))
            const length:NativeValue = {kind:'arrayCount',array}
            // A later argument or synchronous callback may resize the array.
            // Never hand off or copy back a payload with a stale extent.
            const extent = addLocal('$dllExtent'+localCount,'int',location)
            const guard: NativeStatement = {kind:'if',
              condition:{kind:'binary',operator:'!=',left:length,right:{kind:'load',source:extent}},
              yes:[{kind:'runtimeError',message:location+'：DLL 调用期间数组成员数发生变化'}],no:[]}
            dllPrepare.push(guard)
            dllWriteBack.push(guard,
              {kind:'store',target:cursor,value:numberArg(1).value},
              {kind:'while',condition:{kind:'binary',operator:'<=',left:index,right:length},body:[
                {kind:'storeElement',target:{array,index,location},value:read.value},
                {kind:'store',target:cursor,value:{kind:'binary',operator:'+',left:index,right:numberArg(1).value}},
              ]})
            maxCallArgs = Math.max(maxCallArgs,3)
            return {type:'bytes',value:{kind:'sequence',statements:[
              {kind:'store',target:extent,value:length},
              {kind:'store',target:data,value:pack},
            ],result:{kind:'load',source:data}}}
          }
          dllRecords.set(i,{size:array.length*width,fields:Array.from({length:array.length},(_,k)=>({
            offset:k*width,width,slot:{...array,length:undefined,slot:array.slot+k}
          }))})
          return numberArg(0)
        }
        if (param.array && (param.type==='整数型'||param.type==='逻辑型')){
          const array=arrayVariable(input,location,name)
          if(array.type!==expected)return fail(location,label+' 需要同类型数组')
          return {type:'int',value:{kind:'arrayPointer',array}}
        }
        if (!expected || param.array || expected === 'object') fail(location, label + ' 暂不支持 ' + param.type)
        // SetWindowText consumes an input string even when imported as 传址.
        if (expected==='text' && /^user32(?:\.dll)?$/i.test(dll.dll) && /^SetWindowText[AW]$/.test(dll.entry) && i===1) {
          const arg=lowerValue(input,location)
          if(arg.type!=='text')return fail(location,label+' 需要文本型')
          return arg
        }
        if(param.ref&&expected==='bytes'&&i===1&&dll.params[2]?.type==='整数型'&&!dll.params[2].ref&&!dll.params[2].array){
          const api=dll.dll.toLowerCase()+'!'+dll.entry
          if(api==='advapi32.dll!CryptHashData'){
            const bytes=lowerValue(input,location)
            if(bytes.type!=='bytes')return fail(location,label+' 需要字节集')
            byteBuffer='input'
            return bytes
          }
          const last=expr.args[4]
          if(api==='wininet.dll!InternetReadFile'||(api==='kernel32.dll!ReadFile'&&last?.kind==='number'&&last.value===0n)){
            if(input.kind!=='var')return fail(location,label+' 需要可写字节集变量')
            const target=variable(input.name,location)
            if(target.type!=='bytes')return fail(location,label+' 需要字节集变量')
            byteBuffer='output'
            return {type:'bytes',value:{kind:'address',target}}
          }
        }
        if (param.ref) {
          if(input.kind==='arrayIdx' && (expected==='int'||expected==='bool') &&
              scopeOf(input.arrayName)?.get(input.arrayName)?.length!==undefined){
            const target=element(input,location)
            if(target.array.type!==expected)fail(location,label+' 传址类型不匹配')
            return {type:expected,value:{kind:'address',target}}
          }
          if(legacyReferenceTemps && input.kind!=='var' && ['int','bool','text','long','real'].includes(expected)){
            const item=coerce(lowerValue(input,location),expected)
            if(item.type!==expected)return fail(location,label+' 传址类型不匹配')
            const target=addLocal('$dllRef'+localCount,item.type,location)
            if(isManaged(item.type))initializers.push({kind:'store',target,value:zero})
            return {type:item.type,value:{kind:'address',target,initialValue:item.value}}
          }
          // 易语言 DLL 的「字节集, 参考」传的是字节缓冲区首地址，不是变量槽地址。
          if (expected === 'bytes') {
            if (input.kind !== 'var') fail(location, label + ' 需要字节集变量')
            const target = variable(input.name, location)
            if (target.type !== 'bytes') fail(location, label + ' 传址类型不匹配')
            return { type: 'bytes', value: { kind: 'load', source: target } }
          }
          if (input.kind !== 'var' || !['int','bool','long','real','text'].includes(expected)) fail(location, label + ' 需要可传址的数值、文本或逻辑变量')
          const target = variable(input.name, location)
          if (target.type !== expected) fail(location, label + ' 传址类型不匹配')
          return { type: expected, value: { kind: 'address', target } }
        }
        const arg = coerce(lowerValue(input, location), expected)
        if (arg.type !== expected) fail(location, label + ' 需要' + param.type)
        return arg
      })
      maxCallArgs = Math.max(maxCallArgs, args.length)
      return { type: resultType, value: { kind: 'runtime', operation: 'dll', dll, dllRecords, byteBuffer, args, resultType,
        dllPrepare: dllPrepare.length ? dllPrepare : undefined,
        dllWriteBack: dllWriteBack.length ? dllWriteBack : undefined } }
    }
    if (!parts && name==='读入数据' && expr.args.length>=2){
      const file=lowerValue(expr.args[0],location)
      if(file.type!=='int')return fail(location,'读入数据需要文件号')
      const args:TypedValue[]=[file],tags:number[]=[tag.int]
      for(const input of expr.args.slice(1)){
        if(input.kind==='var'&&scopeOf(input.name)?.get(input.name)?.length!==undefined){
          const array=arrayVariable(input,location,name)
          if(!['int','bool','text'].includes(array.type))return fail(location,'读入数据只支持整数、逻辑或文本数组')
          args.push({type:'int',value:{kind:'arrayPointer',array}});tags.push(-tag[array.type]);continue
        }
        const item=lowerValue(input,location)
        if(item.type==='object'||(item.value.kind!=='load'&&item.value.kind!=='element'))return fail(location,'读入数据需要可写变量')
        args.push({type:'int',value:{kind:'address',target:item.value.kind==='load'?item.value.source:item.value.target}})
        tags.push(tag[item.type])
      }
      return {type:'bool',value:invoke(adapters.krnln,10235,args,'bool',tags)}
    }
    if(!parts && name==='播放MID' && expr.args.length===3 && expr.args[2].kind==='var' && scopeOf(expr.args[2].name)?.get(expr.args[2].name)?.length!==undefined){
      const array=arrayVariable(expr.args[2],location,name)
      const count=expr.args[0].kind==='omitted'?numberArg(1):lowerValue(expr.args[0],location)
      const gap=expr.args[1].kind==='omitted'?numberArg(0):lowerValue(expr.args[1],location)
      if(array.type!=='text'||count.type!=='int'||gap.type!=='int'||!statement)return fail(location,'播放MID需要播放次数、间隔和文本数组')
      return {type:'int',value:invoke(adapters.krnln,10243,[count,gap,{type:'int',value:{kind:'arrayPointer',array}}],'int',[1,1,1])}
    }
    if(!parts && name==='播放MP3' && expr.args.length===2 && expr.args[1].kind==='var' && scopeOf(expr.args[1].name)?.get(expr.args[1].name)?.length!==undefined){
      const array=arrayVariable(expr.args[1],location,name)
      const count=expr.args[0].kind==='omitted'?numberArg(1):lowerValue(expr.args[0],location)
      if(array.type!=='text'||count.type!=='int'||!statement)return fail(location,'播放MP3需要播放次数和文本数组')
      return {type:'int',value:invoke(adapters.krnln,10236,[count,{type:'int',value:{kind:'arrayPointer',array}}],'int',[1,1])}
    }
    if(!parts && name==='插入菜单条目' && expr.args.length===6){
      const args=expr.args.map(arg=>lowerValue(arg,location))
      if(args.some((a,i)=>a.type!==(i===5?'text':'int')))return fail(location,'插入菜单条目需要五个整数和标题文本')
      return {type:'bool',value:invoke(adapters.krnln,10238,args,'bool',[1,1,1,1,1,3])}
    }
    if (!parts && name === '数组排序') {
      const [input,order] = expr.args
      const array = arrayVariable(input,location,name)
      if (!statement || expr.args.length>2 || !['int','real','long'].includes(array.type)) return fail(location,'数组排序需要数值数组和可选的逻辑型排序方向')
      const asc = !order || order.kind==='omitted' ? {type:'bool' as const,value:numberArg(1).value} : lowerValue(order,location)
      if (asc.type!=='bool') return fail(location,'排序方向需要逻辑型')
      return {type:'int',value:invoke(adapters.krnln,10208,[
        {type:'int',value:{kind:'arrayPointer',array}},numberArg(tag[array.type]),asc],'int',[1,1,2])}
    }
    if (!parts && name === '复制易包常量') {
      if (expr.args.length !== 1) return fail(location,name + '需要一个参数')
      if (output) {
        const a = arrayVariable(expr.args[0],location,name)
        const dest = variable(output, location, true)
        if (a.type === 'object' || dest.type !== a.type || dest.length !== 0) return fail(location,name + '需要同类型的动态目标数组')
        return {type:'int',value:invoke(adapters.krnln,10104,[
          {type:'int',value:{kind:'arrayPointer',array:{...dest,length:0}}},
          {type:'int',value:{kind:'arrayPointer',array:a}},numberArg(tag[a.type])],'int',[1,1,1])}
      }
      const input = lowerValue(expr.args[0],location)
      if(input.type === 'object') return fail(location,name + '不支持对象')
      if(input.type !== 'text' && input.type !== 'bytes') return input
      return runtimeValue('concat',input.type,input,{type:input.type,value:{kind:'string',value:'',binary:input.type==='bytes'}})
    }
    if(!parts&&legacyReferenceTemps&&name==='__ycLaunch'&&worker(fn)){
      const [ref,count,pause,...values]=expr.args
      if(ref?.kind!=='var'||!procedures.has(ref.name)||ref.name!==fn.parameters[0].name||
         count?.kind!=='var'||count.name!=='_yc回调参数数'||![1,5,10].includes(values.length))return fail(location,'线程回调参数不匹配')
      const cb:TypedValue={type:'int',value:{kind:'callback',symbol:'',slot:procedures.get(ref.name)}}
      const data=values.map(arg=>lowerValue(arg,location))
      const op=data.length===1?12460:data.length===5?12461:12462
      return {type:'int',value:invoke(adapters.krnln,op,[cb,window?formHandle:numberArg(0),lowerValue(count,location),lowerValue(pause,location),...data],
        'int',[8,8,1,2,...data.map(v=>tag[v.type])])}
    }
    if (!parts && expr.args[0]?.kind==='var' && procedures.has(expr.args[0].name) &&
        (name==='执行子程序'||(legacyReferenceTemps&&(name==='__ycVisitFile'||ecCallbacks.some(c=>c.call===name))))) {
      const signature=ecCallback(fn,expr.args[0].name)
      if(signature||ecCallbacks.some(c=>c.call===name)){
        if(signature&&'op' in signature){
          if(name!==signature.call||expr.args.length!==signature.inputs+1)return fail(location,'窗口事件参数不匹配')
          const args=expr.args.slice(1).map(arg=>lowerValue(arg,location))
          const expected=signature.call==='__ycListenPacket'?'text':signature.call==='__ycXmlReady'?'object':'int'
          if(signature.call==='__ycXmlReady'&&args[0].objectName!=='对象')return fail(location,'需要 XMLHTTP 自动化对象')
          if('output' in signature){
            if(args[0].type!==signature.output||args[1].type!=='bool')return fail(location,'控制台输出参数类型不匹配')
          }else if(args.some(arg=>arg.type!==expected))return fail(location,'窗口事件参数类型不匹配')
          const cb:TypedValue={type:'int',value:{kind:'callback',symbol:'',slot:procedures.get(expr.args[0].name)}}
          const type='output' in signature?signature.output:signature.call==='__ycStartTimer'||'assign' in signature?'int':'bool'
          return {type,value:invoke(adapters.krnln,signature.op,[...args,window?formHandle:numberArg(0),cb],type,[...args.map(a=>tag[a.type]),8,8])}
        }
        if(!signature||name!==signature.call||(!statement&&!signature.result)||expr.args.length!==signature.params.length+1)
          return fail(location,'模块回调参数不匹配')
        const args=expr.args.slice(1).map(arg=>lowerValue(arg,location))
        if(args.some((a,i)=>a.type!==signature.params[i]))return fail(location,'模块回调参数类型不匹配')
        if(signature.call==='__ycFtpProgress'){
          const transferred=args[0].value
          if(transferred.kind!=='load')return fail(location,'下载进度需要长整数型变量')
          args[0]={type:'int',value:{kind:'address',target:transferred.source}}
        }
        maxCallArgs=Math.max(maxCallArgs,args.length)
        return {type:signature.result??'int',value:{kind:'call',name,callbackSlot:procedures.get(expr.args[0].name),args,location}}
      }
      const count=fileCallbackArity(fn,expr.args[0].name)
      if(count||name==='__ycVisitFile'){
        if(!statement||!count||name!=='__ycVisitFile'||expr.args.length!==count+1)
          return fail(location,'文件枚举回调参数不匹配')
        const args=expr.args.slice(1).map(arg=>lowerValue(arg,location))
        if(args.some(arg=>arg.type!=='text'))return fail(location,'文件枚举回调仅接受文本参数')
        maxCallArgs=Math.max(maxCallArgs,args.length)
        return {type:'int',value:{kind:'call',name,callbackSlot:procedures.get(expr.args[0].name),args,location}}
      }
      if (!statement || expr.args.length !== 1) return fail(location,'子程序指针调用仅支持无参、无返回值的子程序')
      return { type:'int',value:{kind:'call',name,callbackSlot:procedures.get(expr.args[0].name),args:[],location} }
    }
    if (!parts && name === '执行子程序' && libraries.available.has('shellex')) {
      const [address, ...args] = expr.args
      if (output || address?.kind !== 'var' || !address.name.startsWith('&') || args.length > 1) return fail(location, '执行子程序需要工程内子程序地址及至多一个参数')
      const call = bindCall(address.name.slice(1), args, location)
      if (call.resultType !== 'int' && !statement) return fail(location, '执行子程序需要整数型返回值')
      return { type: call.resultType ?? 'int', value: call }
    }
    if (!parts && ['插入成员','是否为空', '取数组成员数', '取数组下标', '删除成员', '复制数组', '加入成员', '重定义数组', '清除数组'].includes(name)) return
    const lib = obj?.library ?? Object.entries(adapters).find(([id, l]) =>
      id !== 'krnln' &&
      (libraries.enabled.has(id) || [...objects.values()].some(o => o.library === l)) && l.methods.some(m => !m.owner && (m.name === name || m.aliases?.includes(name))))?.[1]
      ?? (!parts && (!hasRuntimeCommand(name, libraries) || (name === '寻找文本' && expr.args.length === 4)) && adapters.krnln?.methods.some(m => !m.owner && m.name === name) ? adapters.krnln : undefined)
      ?? (!parts && !callableNames.has(name) && !hasRuntimeCommand(name, libraries) ? libraries.fallbackCommands.get(name) : undefined)
    if (!lib) {
      if (!parts && !callableNames.has(name) && !dlls.has(name) && !libraries.available.has('spec') &&
          (name === '调用子程序' || specCommands.includes(name))) {
        fail(location, '命令「' + name + '」需要系统特殊功能支持库，请在支持库管理中启用 spec 或在源码中声明「.支持库 spec」', 'library.disabled')
      }
      return
    }
    let operation = name
    if(lib===adapters.shell && ['删除到回收站','进度复制文件','进度移动文件'].includes(name) && expr.args.length===2 && expr.args[1].kind==='var' &&
      scopeOf(expr.args[1].name)?.get(expr.args[1].name)?.length!==undefined){
      const files=arrayVariable(expr.args[1],location,name)
      const op=name==='删除到回收站'?20005:name==='进度复制文件'?20006:20007
      const first=expr.args[0].kind==='omitted'?numberArg(0):lowerValue(expr.args[0],location)
      if(first.type!==(op===20005?'int':'text')||files.type!=='text')return fail(location,name+'的目标参数或文件名数组类型不正确')
      return {type:'bool',value:invoke(lib,op,[first,{type:'int',value:{kind:'arrayPointer',array:files}}],'bool',[op===20005?1:3,8])}
    }
    if(lib===adapters.opengl && name==='生成纹理号' && expr.args.length===2){
      const [n,out]=expr.args
      if(n.kind==='number' && n.value===1n && !n.isFloat && out.kind==='var'){
        const slot=scopeOf(out.name)?.get(out.name)
        if(slot?.type==='int' && slot.length===undefined && (slot.integerBytes??4)===4)
          return {type:'int',value:invoke(lib,20004,[{type:'int',value:{kind:'address',target:slot}}],'int',[8])}
      }
    }
    if(lib===adapters.opengl && lib.methods.some(m=>m.name==='$vector'+name)){
      const last=expr.args[expr.args.length-1]
      if(last?.kind==='arrayLit'||(last?.kind==='var'&&scopeOf(last.name)?.get(last.name)?.length!==undefined))
        operation='$vector'+name
    }
    if (lib === adapters.figures && name === '取操作接口' && expr.args.length === 1) {
      const indices = expr.args[0]
      if (indices.kind === 'arrayLit') expr = { ...expr, args: indices.elementExprs }
      if (indices.kind === 'call' && indices.name === parts?.[1] + '.取所有图形索引' && !indices.args.length) {
        operation = '$all'
        expr = { ...expr, args: [] }
      }
    }
    if(lib===adapters.pop3 && name==='注册邮件接收回调函数' && expr.args.length===1){
      const arg=expr.args[0]
      if(arg.kind==='number' && arg.value===0n)return {type:'bool',value:invoke(lib,20003,[numberArg(0)],'bool',[1])}
      if(arg.kind==='var' && arg.name.startsWith('&')){
        const handler=visibleFunction(arg.name.slice(1),location)
        if((handler.version===2 || handler.version===3) && !handler.resultType && handler.parameters.length===3 &&
          handler.parameters.every(p=>p.type==='int'&&!p.array&&!p.byRef&&!p.optional)){
          return {type:'bool',value:invoke(lib,20003,[{type:'int',value:{kind:'callback',symbol:handler.symbol}}],'bool',[1])}
        }
      }
    }
    if(lib===adapters.pop3 && name==='获取邮件大小' && expr.args[1]?.kind==='var' && scopeOf(expr.args[1].name)?.get(expr.args[1].name)?.length!==undefined){
      const [index,dest,total]=expr.args
      const a=arrayVariable(dest,location,name)
      const start=index.kind==='omitted'?numberArg(-1):lowerValue(index,location)
      const count=!total||total.kind==='omitted'?numberArg(-1):lowerValue(total,location)
      if(expr.args.length>3||start.type!=='int'||count.type!=='int'||a.type!=='int'||a.length)
        return fail(location,'获取邮件大小需要整数型索引、动态整数数组及整数型总数')
      return {type:'bool',value:invoke(lib,20002,[start,{type:'int',value:{kind:'arrayPointer',array:a}},count],'bool',[1,8,1])}
    }
    if(parts && obj && window && lib===adapters.twain && obj.name==='数码设备' && memberName==='获取图像'){
      const key='_'+parts[1]+'_图片传送完毕'
      if(callableNames.has(key)){
        const cb=visibleFunction(key,location)
        if(cb.resultType||cb.parameters.length!==3||cb.parameters.some((p,i)=>p.type!==(i?'int':'bytes')||p.array||p.byRef||p.optional))
          return fail(location,key+'需要图片字节集和两个整数型参数')
        if(expr.args.length!==1)return fail(location,'获取图像需要一个逻辑型参数')
        const ui=lowerValue(expr.args[0],location)
        if(ui.type!=='bool')return fail(location,'获取图像需要一个逻辑型参数')
        return {type:'bool',value:invoke(lib,20016,[receiver(parts[1],location),ui,formHandle,
          {type:'int',value:{kind:'callback',symbol:cb.symbol}}],'bool',[5,2,8,8])}
      }
    }
    if(parts && obj && window && lib===adapters.edroptarget && memberName==='注册拖放控件'){
      if(expr.args.length!==1) return fail(location,'注册拖放控件需要一个窗口句柄')
      const handle=lowerValue(expr.args[0],location)
      if(handle.type!=='int') return fail(location,'拖放控件句柄需要整数型')
      const callbacks=['得到文本','得到超文本','得到URL','得到文件'].map((event):TypedValue=>{
        const key='_'+parts[1]+'_'+event
        if(!callableNames.has(key))return numberArg(0)
        const fn=visibleFunction(key,location)
        const param=fn.parameters[0]
        if(fn.resultType||fn.parameters.length!==1||param.type!=='text'||param.array||param.byRef||param.optional)
          return fail(location,key+'需要一个文本型参数且无返回值')
        return {type:'int',value:{kind:'callback',symbol:fn.symbol}}
      })
      return {type:'bool',value:invoke(lib,20001,[receiver(parts[1],location),handle,formHandle,...callbacks],'bool',[5,8,8,8,8,8,8])}
    }
    if(parts && obj && lib===adapters.commobj && memberName==='添加' && expr.args.length){
      const values=[receiver(parts[1]+(parts[2]??''),location)]
      const tags=[tag.object]
      for(const input of expr.args){
        if(input.kind==='var'&&scopeOf(input.name)?.get(input.name)?.length!==undefined){
          const array=arrayVariable(input,location,name)
          if(array.type==='object')return fail(location,'快速对象不能添加对象数组')
          values.push({type:'int',value:{kind:'arrayPointer',array}})
          tags.push(-(array.type==='int'&&array.integerBytes===1?9:array.type==='int'&&array.integerBytes===2?10:tag[array.type]))
        }else{
          const item=lowerValue(input,location)
          if(item.type==='object')return fail(location,'快速对象不能添加对象')
          const kind=input.kind==='call'&&!callableNames.has(input.name)?input.name:''
          tags.push(item.type==='int'&&kind==='到字节'?9:item.type==='int'&&kind==='到短整数'?10:item.type==='real'&&kind==='到小数'?11:tag[item.type])
          values.push(item)
        }
      }
      return {type:'bool',value:invoke(lib,obj.name==='快速文本对象'?20001:20002,values,'bool',tags)}
    }
    if(parts && obj?.name==='Sqlite数据库' && memberName==='创建表' && expr.args.length===2 &&
      expr.args[1].kind==='var' && scopeOf(expr.args[1].name)?.get(expr.args[1].name)?.length!==undefined){
      const table=lowerValue(expr.args[0],location)
      const fields=objects.get(expr.args[1].name)
      if(table.type!=='text'||fields?.name!=='Sqlite字段信息'||fields.library!==lib)return fail(location,'创建表需要表名和同库字段信息数组')
      const array=arrayVariable(expr.args[1],location,name)
      return {type:'bool',value:invoke(lib,20003,[receiver(parts[1],location),table,{type:'int',value:{kind:'arrayPointer',array}}],'bool',[5,3,8])}
    }
    if(parts&&!parts[2]&&lib===adapters.krnln&&obj&&['客户','数据报'].includes(obj.name)&&memberName==='销毁'&&!expr.args.length&&statement){
      const close=lib.methods.find(m=>m.owner==='客户'&&m.name==='断开连接')!
      return {type:'int',value:invoke(lib,close.op,[receiver(parts[1],location),numberArg(0)],'int',[5,1])}
    }
    const method = lib.methods.find(m => m.owner === (obj?.name ?? '') && (m.name === operation || m.aliases?.includes(name)))
    if (!method) return fail(location, '当前原生后端未接入「' + expr.name + '」')
    const args: TypedValue[] = [], tags: number[] = []
    function push(arg: TypedValue, id = tag[arg.type]) { args.push(arg); tags.push(id) }
    const ret = bridgeType(method.ret)
    if(lib===adapters.krnln && method.coreHost && ['替换','删除','恢复删除'].includes(name) &&
      expr.args[0] && expr.args[0].kind!=='omitted'){
      const condition=lowerValue(expr.args[0],location)
      if(condition.type!=='bool')return fail(location,name+'需要逻辑型记录条件')
      // 仅在匹配的行计算其余实参，兼容进程仍只执行当前记录操作。
      const operation=bridgeCall({...expr,args:[{kind:'omitted'},...expr.args.slice(1)]},location)
      if(!operation || operation.type!=='bool')return fail(location,name+'未找到当前记录操作')
      const value=invoke(lib,10103,[],'bool',[])
      value.scan={begin:invoke(lib,10275,[],'bool',[]),condition:condition.value,
        accept:invoke(lib,10276,[operation],'int',[2]),next:invoke(lib,10102,[],'bool',[])}
      return {type:'bool',value}
    }
    if (lib === adapters.krnln && !obj && ['取平均值','求和','取最大值','取最小值','取最大时间','取最小时间','计算数目','复制记录','添加','计算排序','查找'].includes(name)) {
      const sort = name === '计算排序', find = name === '查找', count = name === '计算数目', copy = name === '复制记录' || name === '添加'
      const at = (i: number) => expr.args[i] && expr.args[i].kind !== 'omitted' ? lowerValue(expr.args[i], location) : undefined
      if (!sort && !copy && expr.args.length > (find || count ? 1 : 2)) fail(location, name + '参数过多')
      const item = find || count || copy ? numberArg(1) : at(sort ? 1 : 0)
      if (!item || !['real','int','long','text'].includes(item.type)) return fail(location, name + '需要计算表达式')
      const condition = at(find || count ? 0 : sort ? 3 : 1)
      if ((find && !condition) || (condition && condition.type !== 'bool')) {
        if (functions.has(name)) visibleFunction(name,location)
        fail(location, name + '需要逻辑型记录条件')
      }
      if (sort || copy) {
        const start = sort ? 4 : 2
        for (const i of [0,sort?2:-1,...expr.args.slice(start).map((_,j)=>j+start)]) {
          const field=expr.args[i]
          if(i>=start && field?.kind==='var'){
            const array=scopeOf(field.name)?.get(field.name)
            if(array?.length===0&&array.type==='text'){
              push({type:'int',value:{kind:'arrayPointer',array:{...array,length:0}}},8)
              continue
            }
          }
          const input = at(i)
          if (!input && i !== 0) push(numberArg(0),0)
          else if (!input || input.type !== (sort && i === 2 ? 'bool' : 'text')) fail(location,name + '参数类型错误')
          else push(input)
        }
      }
      const value = invoke(lib,10103,[],ret,[])
      value.scan = { begin: invoke(lib,method.op,args,'bool',tags), condition: condition?.value ?? numberArg(1).value,
        accept: invoke(lib,10101,[item],'int',[tag[item.type]]), next: invoke(lib,10102,[],'bool',[]) }
      return {type:ret,value}
    }
    if (method.array) {
      if (!output) return fail(location, '请将返回数组赋给动态数组变量')
      const a = variable(output, location, true)
      if ((a.length !== 0 && lib !== adapters.ecalc) || a.type !== ret || (ret === 'object' && objects.get(output)?.name !== method.ret)) {
        return fail(location, '需要' + method.ret + '动态数组')
      }
      push({ type: 'int', value: { kind: 'arrayPointer', array: { ...a, length: a.length ?? 0 } } })
      if (method.table) {
        const column = dimensions.get(output) ?? addLocal('$columns' + output, 'int', location)
        dimensions.set(output, column)
        push({ type: 'int', value: { kind: 'address', target: column } })
      } else push({ type: 'int', value: zero }, 0)
    } else if (output) return fail(location, '该方法不返回数组')
    if(unitVariable)push(unitVariable,tag.object)
    else if (unitIndex>=0 || (otherWindow && obj?.name==='窗口')) {
      const handle:TypedValue={type:'int',value:{kind:'widget',control:otherWindow?-1:unitIndex+1,form:otherWindow?otherWindow.name:undefined}}
      push({type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])},tag.object)
    } else if (parts && obj) push(receiver(parts[1] + (parts[2] || ''), location), obj.control ? 8 : tag.object)
    const params = method.params.slice()
    if (method.variadic && params.length) {
      while (params.length < expr.args.length) params.push(params[params.length - 1])
    }
    if(lib===adapters.script&&method.variadic)push(numberArg(expr.args.length))
    if (lib === adapters.krnln && (method.variadic || method.coreHost || method.owner)) push(numberArg(params.length))
    if (expr.args.length > params.length) fail(location, name + '实参过多', 'call.count')
    params.forEach(([type, optional, ref, array], i) => {
      const source = expr.args[i]
      const prefix = name + ' 第 ' + (i + 1) + ' 个参数'
      if (!source || source.kind === 'omitted') {
        if(lib===adapters.krnln && name==='信息框' && i===1 && expr.args.length===1){
          push(numberArg(0))
          return
        }
        // The original window-based calculus API has no expression argument.
        // Ask for the missing function instead of silently integrating a constant.
        if(legacyReferenceTemps && window && lib===adapters.ecalc && method.owner==='微积分' &&
           i===params.length-1 && type==='文本型' && (name==='函数数值积分'||name==='一阶微分方程')){
          const formula=addLocal('$formula'+localCount,'text',location)
          initializers.push({kind:'store',target:formula,value:zero})
          const text=(value:string):TypedValue=>({type:'text',value:{kind:'string',value}})
          const prompt=invoke(adapters.krnln,10071,[
            text(name==='函数数值积分'?'请输入被积函数 f(x)，例如 x*x':'请输入导数 f(x,y)，例如 x+y'),
            text(name),text(''),{type:'text',value:{kind:'address',target:formula}},numberArg(0),formHandle
          ],'bool',[3,3,3,3,1,8])
          push({type:'text',value:{kind:'sequence',statements:[{kind:'store',target:formula,value:zero},prompt],result:{kind:'load',source:formula}}})
          return
        }
        if (!optional) fail(location, prefix + '不可省略', 'call.count')
        push({ type: 'int', value: zero }, 0)
        return
      }
      if(lib===adapters.krnln && name==='写出数据' && i>0 && source.kind==='var' &&
          scopeOf(source.name)?.get(source.name)?.length!==undefined){
        const item=arrayVariable(source,location,name)
        if(!['int','bool','text'].includes(item.type))return fail(location,'写出数据只支持整数、逻辑或文本数组')
        push({type:'int',value:{kind:'arrayPointer',array:item}},-tag[item.type])
        return
      }
      // Legacy bitwise commands consume the low 32 bits of an integer mask.
      if(legacyReferenceTemps && lib===adapters.krnln && type==='整数型' && ['位与','位或','位异或'].includes(name)
          && source.kind==='number'&&!source.isFloat&&BigInt.asIntN(64,source.value)===source.value){
        push(numberArg(Number(BigInt.asIntN(32,source.value))))
        return
      }
      if(method.coreHost && method.variadic && i>=method.params.length-1 && type==='文本型' &&
        source.kind==='var' && scopeOf(source.name)?.get(source.name)?.length!==undefined){
        const list=arrayVariable(source,location,name)
        if(list.type!=='text')return fail(location,prefix+'需要文本型数组')
        push({type:'int',value:{kind:'arrayPointer',array:list}},8)
        return
      }
      if (lib===adapters.krnln && name==='输入框' && i===3){
        const dest=lowerValue(source,location)
        if(!['int','long','real','text'].includes(dest.type)||(dest.value.kind!=='load'&&dest.value.kind!=='element'))return fail(location,'输入框需要可写文本或数值变量')
        push({type:'int',value:{kind:'address',target:dest.value.kind==='load'?dest.value.source:dest.value.target}},tag[dest.type])
        return
      }
      if (lib===adapters.krnln && name==='信息框' && i===3 && window && source.kind==='var' && source.name===window.name) {
        push({type:'int',value:{kind:'widget',control:-1}},8)
        return
      }
      if (lib === adapters.krnln && method.coreHost && type === '条件表达式') fail(location, prefix + '暂不支持跨进程条件表达式')
      if (lib === adapters.egrid && name === '打印到打印机') {
        if (source.kind !== 'var' || objects.get(source.name)?.name !== '打印机') return fail(location, prefix + '需要打印机对象')
        const dc = adapters.echartbar.methods.find(m => m.name === '$dc')!
        push({ type: 'long', value: invoke(adapters.echartbar, dc.op, [receiver(source.name, location)], 'long', [tag.object]) })
        return
      }
      if (method.event === '反馈事件' && type === '标签') {
        if (!window || source.kind !== 'var' || !window.controls.some(c => c.name === source.name && c.className === 'STATIC')) return fail(location, prefix + '需要标签')
        push({ type: 'int', value: zero }, 0)
        return
      }
      if (type==='动画物体' && lib===adapters.iext2 && source.kind==='var' && !scopeOf(source.name)){
        const control=objects.get(source.name)
        if(control?.control && control.name===type){push(receiver(source.name,location),8);return}
      }
      if (type === '窗口句柄') {
        if(source.kind==='var' && window && !locals.get(source.name)){
          const index=window.controls.findIndex(c=>c.name===source.name && !!c.className)
          if(index>=0){push({type:'int',value:{kind:'widget',control:index+1}},8);return}
        }
        if (source.kind !== 'var' || !objects.get(source.name)?.control) return fail(location, prefix + '需要窗口组件')
        push(receiver(source.name, location), 8)
        return
      }
      if(lib===adapters.internet && name==='拨号' && type==='标签'){
        const index=source.kind==='var'?window?.controls.findIndex(c=>c.originalType==='标签' && c.name===source.name):undefined
        if(index===undefined||index<0)return fail(location,'拨号状态需要当前窗口的标签')
        push({type:'int',value:{kind:'widget',control:index+1}},8)
        return
      }
      if (type === '子程序指针') {
        if (lib.dll === 'yc-downlib-v1.dll') return fail(location, '当前 FTP 连接不支持提供回调')
        if (source.kind !== 'var' || !source.name.startsWith('&')) return fail(location, prefix + '需要工程内子程序地址')
        const fn = visibleFunction(source.name.slice(1), location)
        if(lib===adapters.btdownload&&name==='重新检查完整性'){
          if(!window||fn.resultType!=='bool'||fn.parameters.map(p=>p.type).join()!=='int,int,int,int,text,text'||fn.parameters.some(p=>p.optional||p.byRef||p.array))
            return fail(location,'完整性回调需要四个整数、两个文本参数和逻辑返回值')
          push({type:'int',value:{kind:'callback',symbol:fn.symbol}},8)
          push(formHandle,8)
          return
        }
        if (lib === adapters.pop3) {
          if (fn.parameters.length !== 3 || fn.parameters.some(p => p.type !== 'int' || p.array || p.byRef || p.optional) || fn.resultType !== 'bool') {
            return fail(location, '邮件回调需要三个整数型值参数和逻辑型返回值')
          }
          push({ type: 'int', value: { kind: 'callback', symbol: fn.symbol } })
          return
        }
        const limit = name === '创建线程消息循环' ? 3 : ((lib === adapters.esslayer && name === '启动') || lib === adapters.opengl ? 0 : 1)
        if (fn.parameters.length > limit || fn.parameters.some(p => p.type !== 'int' || p.array || p.byRef || p.optional) || (fn.resultType && !(name==='启动线程'&&fn.resultType==='int'))) {
          return fail(location, '回调需要无返回值、至多 ' + limit + ' 个整数型值参数的子程序')
        }
        push({ type: 'int', value: { kind: 'callback', symbol: fn.symbol } })
        return
      }
      if (array) {
        if (!ref && source.kind==='arrayLit' && !source.isText) {
          push({type:'int',value:literalArray(source,bridgeType(type),location)})
          return
        }
        if (!ref && source.kind === 'arrayLit' && source.isText && type === '文本型') {
          const length = source.elementExprs.length
          const slot = addLocal('$literal' + localCount, 'text', location, length)
          const array = { ...slot, length }
          initializers.push({ kind: 'clear', slot: slot.slot, bytes: storageSlots('text', length) * 4 })
          source.elementExprs.forEach((item, index) => {
            if (item.kind !== 'text') return fail(location, prefix + '需要文本常量')
            initializers.push({ kind: 'storeElement', target: { array, index: numberArg(index + 1).value, location }, value: lowerValue(item, location).value })
          })
          push({ type: 'int', value: { kind: 'arrayPointer', array } })
          return
        }
        const a = arrayVariable(source, location, name)
        if (a.type === 'object' && (source.kind !== 'var' || objects.get(source.name)?.name !== type)) fail(location, prefix + '需要' + type + '数组')
        const fixedTextures = lib === adapters.ogrelib && name === '从文件中载入模型' && type === '文本型'
        if (a.type !== bridgeType(type) || (ref && a.length && !fixedTextures)) fail(location, prefix + '需要' + type + '动态数组')
        const width = source.kind === 'var' && lib === adapters.ecalc ? matrixWidths.get(source.name) : undefined
        push({ type: 'int', value: { kind: 'arrayPointer', array: a } }, width ? -width : tag.int)
        return
      }
      // OpenGL bit masks are unsigned 32-bit values even for integer parameters.
      if(lib===adapters.opengl && type==='整数型' && !ref && source.kind==='number' && !source.isFloat && source.value>2147483647n && source.value<=4294967295n){
        push(numberArg(Number(BigInt.asIntN(32,source.value))))
        return
      }
      const arg = coerce(lowerValue(source, location), ref ? undefined : bridgeType(type))
      if (lib === adapters.krnln && obj?.name==='画板' && ['取宽度','取高度'].includes(name) && arg.type!=='text') {
        const formatted = lowerValue({kind:'call',name:'到文本',args:[source]},location)
        if(formatted.type!=='text') return fail(location,prefix+'需要可转为文本的值')
        push(formatted)
        return
      }
      if (lib === adapters.krnln && name === '标准输出' && i > 0 && (arg.type === 'object' || arg.type === 'bytes'))
        fail(location,prefix+'不支持字节集或对象','call.type')
      if(lib===adapters.deelxregex && type==='通用型' && name.startsWith('取子匹配文本') && arg.type==='int'){
        push(arg)
        return
      }
      if(lib===adapters.commobj&&obj?.name==='快速文本对象'&&type==='通用型'&&!['text','bytes','object'].includes(arg.type)){
        push(lowerValue({kind:'call',name:'到文本',args:[source]},location))
        return
      }
      if (type === '通用型' && ([adapters.esslayer, adapters.figures, adapters.commobj, adapters.deelxregex, adapters.sock, adapters.exmlparser].includes(lib!) ||
          (lib === adapters.eapi && ['取图片宽度', '取图片高度', '取图片格式', '安装字体'].includes(name))) &&
          arg.type !== 'text' && arg.type !== 'bytes') fail(location, prefix + '需要文本型或字节集', 'call.type')
      if (type === '通用型' && lib === adapters.ogrelib && name === '设置纹理') {
        if (arg.type !== 'int' && !(arg.type === 'object' && ['纹理','基础纹理','立体纹理','立方体纹理'].includes(arg.objectName ?? ''))) fail(location, prefix + '需要纹理对象或 0')
        push(arg)
        return
      }
      if (type === '通用型' && lib === adapters.eapi && ['取快捷方式目标', '删除字体'].includes(name) && !['text', 'int'].includes(arg.type)) fail(location, prefix + '需要整数型或文本型')
      if (type !== '通用型' && arg.type !== bridgeType(type)) fail(location, prefix + '需要' + type, 'call.type')
      if(lib===adapters.krnln&&type==='数据源'&&arg.type==='object'&&['数据库提供者','通用提供者','外部数据提供者'].includes(arg.objectName??'')){push(arg);return}
      if(lib.surfaces && arg.type==='object' && (type==='通用型'||arg.objectName==='COM引用') &&
        Object.values(adapters).some(a=>a.surfaces && Object.prototype.hasOwnProperty.call(a.constructors,arg.objectName??''))){
        push(arg)
        return
      }
      if (arg.type === 'object' && !(lib === adapters.krnln && (type === '对象' || type === '变体型' || type === '通用型') && ['对象','变体型'].includes(arg.objectName || '')) && arg.objectName !== type) {
        fail(location, prefix + '需要' + type + '对象', 'call.type')
      }
      if (arg.type === 'object') {
        push(arg)
      } else if (ref) {
        if (arg.value.kind !== 'load' && arg.value.kind !== 'element') return fail(location, prefix + '需要可写变量', 'call.type')
        const target = arg.value.kind === 'load' ? arg.value.source : arg.value.target
        push({ type: 'int', value: { kind: 'address', target } }, tag[arg.type])
      } else push(arg)
    })
    if (parts && lib === adapters.krnln && obj?.name === '客户' && name === '连接') {
      for (const arg of channelHooks(parts[1], location)) push(arg)
    }
    if (method.event) {
      const feedback = method.event === '反馈事件'
      const label = expr.args[3]
      const owner = feedback ? label?.kind === 'var' && label.name : parts?.[1]
      const eventName = '_' + owner + '_' + method.event
      const handler = window && owner && callableNames.has(eventName) && visibleFunction(eventName, location)
      if (handler) {
        const text = method.event === '识别到语音'
        const result = feedback ? 'int' : text ? undefined : 'bool'
        if (handler.resultType !== result || handler.parameters.length !== (feedback ? 2 : 1) ||
            handler.parameters.some(p => p.type !== (text ? 'text' : 'int') || p.byRef || p.optional || p.array)) {
          return fail(location, '支持库事件参数或返回值不匹配「' + eventName + '」')
        }
        push({ type: 'int', value: { kind: 'widget', control: -1 } }, 8)
        push({ type: 'int', value: { kind: 'callback', symbol: handler.symbol } })
      } else {
        push({ type: 'int', value: zero }, 0)
        push({ type: 'int', value: zero }, 0)
      }
    }
    if (!statement && method.ret === '无返回值') return fail(location, name + '没有返回值')
    const type = method.array ? 'int' : ret
    if(lib===adapters.eexcel2000 && method.name==='取表格对象' && type==='long'){
      const dispatch:TypedValue={type:'long',value:invoke(lib,method.op,args,type,tags)}
      return {type:'object',objectName:'对象',value:invoke(adapters.krnln,10824,[dispatch],'object',[tag.long])}
    }
    return { type, objectName: type === 'object' ? method.ret : undefined, value: invoke(lib, method.op, args, type, tags) }
  }

  function indexedProperty(expr: Extract<Expr,{kind:'arrayIdx'}>, location:string) {
    const path=expr.arrayName.split('.')
    const property=path.length>2 && path[path.length-2]==='字体'?path.splice(-2).join('.'):path.pop()!,name=path.join('.')
    const obj=property && objects.get(name)
    if(!obj || scopeOf(path[0])?.get(name)?.length===undefined)return
    const field=obj.library.properties?.find(p=>p.owner===obj.name && p.name===property) ?? (obj.library===adapters.krnln && ['标签','编辑框','图形按钮','透明标签','外形框','超级按钮','按钮','选择框','单选框'].includes(obj.name) ? obj.library.properties?.find(p=>p.owner==='窗口'&&p.name===property):undefined)
    if(!field&&['画板','图片框','矢量动画框'].includes(obj.name)){
      const field=adapters.krnln.properties?.find(p=>p.owner==='窗口'&&p.name===property)
      if(!field)return
      const target=element({...expr,arrayName:name},location)
      const handle:TypedValue={type:'int',value:invoke(obj.library,obj.name==='矢量动画框'?20100:10022,[{type:'object',value:{kind:'element',target}}],'int',[5])}
      const receiver:TypedValue={type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
      return {field,receiver,library:adapters.krnln}
    }
    if(!field)return
    const target=element({...expr,arrayName:name},location)
    const receiver:TypedValue={type:'object',objectName:obj.name,value:{kind:'element',target}}
    return {field,receiver,library:obj.library}
  }
  // The bundled e_plugin example operates only on compile-time literals.
  // Do not load an arbitrary DLL into the compiler process.
  function expandLiteralMacro(expr:Expr, location:string, array=false):Expr {
    if(expr.kind!=='call'||expr.name!=='宏'||callableNames.has('宏'))return expr
    const [plugin,input]=expr.args
    if(plugin?.kind!=='text'||plugin.value.toLowerCase()!=='e_plugin'||expr.args.length!==2)
      return fail(location,'未注册的编译宏或宏参数数量不匹配')
    function transform(v:Expr):Expr {
      if(v.kind==='text')return {...v,value:'e_plugin_'+v.value}
      if(v.kind==='bool')return {...v,value:!v.value}
      if(v.kind==='number'){
        if(v.isFloat)return {...v,rawText:String(Number(v.rawText)+(v.dateLiteral?1000:1))}
        const value=v.value+1n
        return {...v,value,rawText:String(value)}
      }
      if(v.kind==='arrayLit')return {...v,elementExprs:[{kind:'number',value:123n,isFloat:false,rawText:'123'},...v.elementExprs]}
      return fail(location,'编译宏需要字面量参数')
    }
    if(array&&input.kind==='arrayLit')return {...input,elementExprs:input.elementExprs.map(transform)}
    return transform(input)
  }

  function isSingle(v: NativeValue): boolean {
    if (v.kind === 'load') return !!v.source.single
    if (v.kind === 'element') return !!v.target.array.single
    if (v.kind === 'call') return !!v.single
    return v.kind === 'runtime' && v.operation === 'roundSingle'
  }

  function realMath(left: TypedValue, right: TypedValue, op: number): TypedValue {
    const result = runtimeValue('wideMath', 'real', left, right, numberArg(op), numberArg(1))
    // A wider destination must not recover bits lost by a float expression.
    if (isSingle(left.value) && isSingle(right.value)) result.value = storedValue({ single: true }, result.value)
    return result
  }

  function lowerValue(expr: Expr, location: string): TypedValue {
    expr=expandLiteralMacro(expr,location)
    switch (expr.kind) {
      case 'arrayLit': {
        const bytes = expr.elementExprs.map(item => {
          if (item.kind !== 'number' || item.isFloat || item.value < 0n || item.value > (legacyReferenceTemps ? 0xffffffffn : 255n)) {
            return fail(location, '字节集成员必须是 0 至 255 的整数')
          }
          return Number(BigInt.asUintN(8,item.value))
        })
        return { type: 'bytes', value: { kind: 'string', binary: true, value: Buffer.from(bytes).toString('latin1') } }
      }
      case 'arrayIdx': {
        const [root,...path]=expr.arrayName.split('.')
        if(objects.get(root)?.name==='发布文件信息' && path.length===1 && ['文件名称','文件长度'].includes(path[0]) && expr.indexExprs.length===1){
          const index=coerce(lowerValue(expr.indexExprs[0],location),'int')
          if(index.type!=='int')fail(location,'文件下标需要整数型')
          const type=path[0]==='文件名称'?'text':'long'
          return {type,value:invoke(adapters.btdownload,type==='text'?20011:20012,[receiver(root,location),index],type,[5,1])}
        }
        const record=path.length?rowRecord(root):undefined
        const field=path.join('.')
        if(record?.arrayLength!==undefined&&record.lengths.has(field)){
          const type=record.fields.get(field)!
          if(!expr.memberIndex||!['int','bool','text','bytes','object'].includes(type))return fail(location,'结构数组内的数组成员需要整数或逻辑型下标访问')
          if(expr.memberDimensions){
            const {unpack,name}=unpackMember(expr,record,field,location)
            const target=element({kind:'arrayIdx',arrayName:name,indexExprs:[expr.memberIndex,...expr.memberDimensions]},location)
            return {type,objectName:record.objectTypes?.get(field),value:{kind:'sequence',statements:[unpack],result:{kind:'element',target}}}
          }
          const index=coerce(lowerValue(expr.memberIndex,location),'int')
          if(index.type!=='int')return fail(location,'数组下标需要整数型')
          const target=element({...expr,memberIndex:undefined},location)
          const value=invoke(adapters.krnln,10326,[{type:'bytes',value:{kind:'element',target}},index,numberArg(tag[type]),numberArg(record.lengths.get(field)!)],type,[4,1,1,1])
          if(!expr.innerIndex)return {type,value,objectName:record.objectTypes?.get(field)}
          const child=rowRecord(root+'.'+expr.memberRoot)
          const key=field.slice(expr.memberRoot!.length+1)
          const scalar=child?.fields.get(key)
          const size=child?.lengths.get(key)
          const inner=coerce(lowerValue(expr.innerIndex,location),'int')
          if(type!=='bytes'||!scalar||size===undefined||inner.type!=='int'||!['int','bool','text','bytes'].includes(scalar))
            return fail(location,'无效的内层数组下标或成员类型')
          return {type:scalar,value:invoke(adapters.krnln,10326,[{type:'bytes',value},inner,numberArg(tag[scalar]),numberArg(size)],scalar,[4,1,1,1])}
        }
        if(expr.memberIndex)return fail(location,'结构数组成员无效')
        const prop=indexedProperty(expr,location)
        if(prop){
          const type=bridgeType(prop.field.type)
          return {type,objectName:type==='object'?prop.field.type:undefined,value:invoke(prop.library,prop.field.read,[prop.receiver],type,[tag.object])}
        }
        const slot = variable(expr.arrayName, location, true)
        if (slot.type === 'bytes' && slot.length === undefined) {
          if (expr.indexExprs.length !== 1) fail(location, '字节集只支持一维下标', 'array.index')
          const index = lowerValue(expr.indexExprs[0], location)
          if (index.type !== 'int') fail(location, '字节集下标需要整数型', 'array.index')
          return runtimeValue('byteAt', 'int', { type: 'bytes', value: { kind: 'load', source: slot } }, index)
        }
        const target = element(expr, location)
        return { type: target.array.type, objectName: objects.get(expr.arrayName)?.name, value: { kind: 'element', target } }
      }
      case 'ctrlProp': {
        if(objects.get(expr.objectName)?.library===adapters.extmenu && menuProperties.indexOf(expr.propertyName)>=3){
          const owner=menuOwner(expr.objectName,location)
          return {type:'int',value:invoke(adapters.krnln,10312,[owner,numberArg(menuProperties.indexOf(expr.propertyName))],'int',[8,1])}
        }
        const menuSlot=scopeOf(expr.objectName)?.get(expr.objectName)
        if(menuSlot?.menu && menuSlot.length===undefined && ['标题','选中','禁止'].includes(expr.propertyName)){
          const id:TypedValue={type:'int',value:{kind:'load',source:menuSlot}}
          const type=expr.propertyName==='标题'?'text':'bool'
          return {type,value:invoke(adapters.krnln,type==='text'?10257:expr.propertyName==='可视'?10350:expr.propertyName==='选中'?10222:10224,[formHandle,id],type,[8,1])}
        }
        const menu=menus.get(expr.objectName)
        if(menu&&!scopeOf(expr.objectName)&&expr.propertyName==='标题')
          return {type:'text',value:invoke(adapters.krnln,10257,[menuForms.get(expr.objectName)??formHandle,numberArg(menu)],'text',[8,1])}
        if(menu&&!scopeOf(expr.objectName)&&['选中','禁止','可视'].includes(expr.propertyName))
          return {type:'bool',value:invoke(adapters.krnln,expr.propertyName==='选中'?10222:10224,[menuForms.get(expr.objectName)??formHandle,numberArg(menu)],'bool',[8,1])}
        const ownerForm=forms.find(f=>f.name===expr.objectName)
        if(ownerForm && !scopeOf(expr.objectName)){
          const adapterIndex=ownerForm.controls.findIndex(c=>c.name===expr.propertyName && c.adapter)
          const adapter=ownerForm.controls[adapterIndex]?.adapter
          if(adapter && [adapters.cncalendar,adapters.iext,adapters.egrid,adapters.iext2,adapters.codestyleedit].includes(adapters[adapter.id])){
            const handle:TypedValue={type:'int',value:{kind:'widget',control:adapterIndex+1,form:ownerForm===window?undefined:ownerForm.name}}
            return {type:'object',objectName:adapter.type,value:invoke(adapters[adapter.id],20001,[handle],'object',[8])}
          }
          const index=ownerForm.controls.findIndex(c=>c.name===expr.propertyName && !c.adapter && !c.standard)
          const cls=ownerForm.controls[index]?.className
          if(cls==='STATIC'||cls==='EDIT'){
            const handle:TypedValue={type:'int',value:{kind:'widget',control:index+1,form:ownerForm===window?undefined:ownerForm.name}}
            return {type:'object',objectName:cls==='EDIT'?'编辑框':'标签',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
          }
        }
        if(window && expr.objectName===window.name && !scopeOf(window.name)){
          const slot=window.controls.find(c=>c.name===expr.propertyName)?.nativeSlot ?? fn.assemblyVars.get(expr.propertyName)
          if(slot && slot.length===undefined)return {type:slot.type,objectName:slot.objectName,value:{kind:'load',source:slot}}
        }
        const other=forms.find(f=>f!==window && f.name===expr.objectName)
        if(other && !scopeOf(expr.objectName)){
          const slot=other.controls.find(c=>c.name===expr.propertyName)?.nativeSlot ??
            [...functions.values()].flat().find(f=>f.form===other && f.assemblyVars.has(expr.propertyName))?.assemblyVars.get(expr.propertyName)
          if(slot && slot.length===undefined)return {type:slot.type,objectName:slot.objectName,value:{kind:'load',source:slot}}
        }
        const obj = objects.get(expr.objectName)
        const native=unitField(expr.objectName,expr.propertyName)
        if (native) {
          const type=bridgeType(native.field.type)
          return {type,objectName:type==='object'?native.field.type:undefined,value:invoke(adapters.krnln,native.field.read,[native.unit],type,[tag.object])}
        }
        if (obj && !isJediText(expr.objectName,expr.propertyName) && !(obj.control && expr.propertyName === '标题' && obj.name!=='超文本浏览框')) {
          const field = obj.library.properties?.find(p => p.owner === obj.name && p.name === expr.propertyName)
          if (!field) return fail(location, '不支持的对象属性「' + expr.propertyName + '」')
          const type = bridgeType(field.type)
          return { type, objectName: type === 'object' ? field.type : undefined, value: invoke(obj.library, field.read, [receiver(expr.objectName, location)], type, [obj.control ? 8 : tag.object]) }
        }
        if (scopeOf(expr.objectName)) {
          const source = variable(expr.objectName + '.' + expr.propertyName, location)
          return { type: source.type, value: { kind: 'load', source } }
        }
        if (!window) fail(location, '控制台工程不能访问窗口控件')
        const control = controlIndex(window, location, expr.objectName, expr.propertyName)
        return { type: 'text', value: { kind: 'control', control } }
      }
      case 'const': {
        const projectValue = constants.get(expr.name)
        if (projectValue) return projectValue
        if (/^[0-9a-f]{6}$/i.test(expr.name)) return numberArg(parseInt(expr.name.match(/../g)!.reverse().join(''), 16))
        const text = libraries.texts.get(expr.name)
        if (text !== undefined) return { type: 'text', value: { kind: 'string', value: text } }
        const implicit = [...objects.values()].flatMap(obj => obj.library.constants ?? []).find(([name]) => name === expr.name)
        if (implicit?.[1] === 'text') return { type: 'text', value: { kind: 'string', value: implicit[2] } }
        const real=libraries.reals.get(expr.name) ?? (implicit ? Number(implicit[2]) : undefined)
        if (real!==undefined && Number.isFinite(real) && !Number.isInteger(real)) {
          const bytes=Buffer.alloc(8)
          bytes.writeDoubleLE(real)
          return {type:'real',value:{kind:'string',binary:true,value:bytes.toString('latin1')}}
        }
        const value = libraries.integers.get(expr.name) ?? (implicit ? Number(implicit[2]) | 0 : undefined)
        if (value === undefined) return fail(location, '未知或未启用的支持库常量「#' + expr.name + '」')
        return { type: 'int', value: { kind: 'literal', value } }
      }
      case 'text':
        return { type: 'text', value: { kind: 'string', value: expr.value } }
      case 'number':
        if (expr.isFloat) {
          const data = Buffer.alloc(8)
          data.writeDoubleLE(Number(expr.rawText))
          return { type: 'real', value: { kind: 'string', binary: true, value: data.toString('latin1') } }
        }
        if(legacyReferenceTemps && (expr.value < -2147483648n || expr.value > 2147483647n) && BigInt.asIntN(64,expr.value)===expr.value){
          const bytes=Buffer.alloc(8)
          bytes.writeBigInt64LE(expr.value)
          return {type:'long',value:{kind:'string',binary:true,value:bytes.toString('latin1')}}
        }
        if (expr.value < -2147483648n || expr.value > 2147483647n) fail(location, '文字值超出整数型范围')
        return { type: 'int', value: { kind: 'literal', value: Number(expr.value) } }
      case 'bool':
        return { type: 'bool', value: { kind: 'literal', value: Number(expr.value) } }
      case 'var': {
        const formIndex=forms.findIndex(form=>form.name===expr.name)
        if(window&&formIndex>=0&&!scopeOf(expr.name)){
          const handle:TypedValue={type:'int',value:{kind:'widget',control:-1,form:expr.name}}
          return {type:'object',objectName:'窗口',value:invoke(adapters.krnln,10289,[handle,numberArg(formIndex+1)],'object',[8,1])}
        }
        if(window&&!scopeOf(expr.name)){
          const i=window.controls.findIndex(c=>c.name===expr.name&&['编辑框','标签','按钮','选择框','单选框','图形按钮','透明标签','外形框'].includes(c.originalType??''))
          if(i>=0)return {type:'object',objectName:window.controls[i].originalType,
            value:invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:i+1}}],'object',[8])}
        }
        if(localCallbacks.has(expr.name))return fail(location,'局部引用不能作为整数使用')
        if(menus.has(expr.name)&&!scopeOf(expr.name))return numberArg(menus.get(expr.name)!)
        if (!scopeOf(expr.name.split('.')[0]) &&
            (constants.has(expr.name) || libraries.texts.has(expr.name) || libraries.integers.has(expr.name))) {
          return lowerValue({ kind: 'const', name: expr.name }, location)
        }
        const source = variable(expr.name, location)
        return { type: source.type, objectName: objects.get(expr.name)?.name, value: { kind: 'load', source } }
      }
      case 'call': {
        if(fn.version===3&&!callableNames.has(expr.name)&&!dlls.has(expr.name)){
          const [arg]=expr.args
          switch(expr.name){
            case '取高精度时间戳':case '取高精度计时':case '取计时频率':
              if(expr.args.length)fail(location,expr.name+' 不接受参数')
              return runtimeValue(expr.name==='取计时频率'?'perfFrequency':expr.name==='取高精度计时'?'perfCount':'timestampCounter','long')
            case '取处理器信息':
              if(expr.args.length!==1||arg.kind!=='number'||arg.isFloat||![1n,2n,3n].includes(arg.value))
                return fail(location,'取处理器信息需要 #处理器_名称、#处理器_厂商 或 #处理器_架构')
              if(arg.value===3n)return {type:'text',value:{kind:'string',value:pointerSize===4?'x86':'x64'}}
              return runtimeValue(arg.value===1n?'cpuName':'cpuVendor','text')
            case '取处理器特性':{
              if(expr.args.length!==1)fail(location,'取处理器特性需要一个特性编号')
              const value=lowerValue(arg,location)
              if(value.type!=='int')return fail(location,'处理器特性编号必须为整数型')
              return runtimeValue('cpuFeature','bool',value)
            }
            case '字节序转换':case '__ycSwap16':{
              if(expr.args.length!==1)fail(location,'字节序转换需要一个整数参数')
              const value=lowerValue(arg,location)
              if(value.type==='long')return runtimeValue('swap64','long',value)
              if(value.type!=='int')return fail(location,'字节序转换需要短整数型、整数型或长整数型')
              return runtimeValue(expr.name==='__ycSwap16'?'swap16':'swap32','int',value)
            }
          }
        }
        if(expr.name.startsWith('$recordField.') && expr.args[0]?.kind==='call'){
          const call=expr.args[0],field=expr.name.slice(13)
          const [owner,method]=call.name.split('.')
          const target=(method?rowRecord(owner):fn.instance)?.methods?.get(method??owner)?.name??call.name
          const record=visibleFunction(target,location).resultRecord
          if(!record?.fields.has(field)||record.lengths.has(field))return fail(location,'返回值没有标量成员「'+field+'」')
          const statements:NativeStatement[]=[]
          const temp=saveRow(record,call,location,statements)
          const slot=variable(temp+'.'+field,location)
          return {type:slot.type,value:{kind:'sequence',statements,result:{kind:'load',source:slot}}}
        }
        if(window && expr.name==='载入' && !callableNames.has(expr.name) && expr.args.length<=3){
          const [target,parent,modal]=expr.args
          if(target?.kind==='var' && forms.some(form=>form.name===target.name) && (!parent||parent.kind==='omitted')){
            forms[0].usesLoad=true
            if(fn.name===ENTRY_NAME)forms[0].loadsFromEntry=true
            const wait=modal&&modal.kind!=='omitted'?lowerValue(modal,location):numberArg(0)
            if(modal&&modal.kind!=='omitted'&&wait.type!=='bool')fail(location,'载入的等待参数需要逻辑型')
            maxCallArgs=Math.max(maxCallArgs,2)
            return {type:'bool',value:{kind:'call',name:'$load:'+target.name,location,args:[wait,numberArg(0)]}}
          }
        }
        if(expr.name==='到小数' && !callableNames.has(expr.name) && expr.args.length===1){
          const arg=lowerValue(expr.args[0],location)
          if(arg.type==='bytes'||arg.type==='object')return fail(location,'到小数需要数值或文本')
          return {type:'real',value:invoke(adapters.krnln,10292,[arg],'real',[tag[arg.type]])}
        }
        if (expr.name==='到整数' && !callableNames.has(expr.name) && expr.args.length===1) {
          const input=lowerValue(expr.args[0],location)
          if(input.type==='bytes')
            return runtimeValue('readInt','int',input,{type:'int',value:{kind:'literal',value:1}},{type:'int',value:{kind:'literal',value:0}})
          const result=coerce(input.type==='text'?lowerValue({...expr,name:'到数值'},location):input,'int')
          if(result.type!=='int')fail(location,'到整数需要文本或数值')
          return result
        }
        if (expr.name === '多项选择' && !callableNames.has(expr.name)) {
          if (expr.args.length < 2) fail(location,'多项选择需要索引和候选值','call.count')
          const [selector,...items] = expr.args.map(arg=>lowerValue(arg,location))
          const index = coerce(selector,'int')
          if (index.type !== 'int') fail(location,'多项选择需要整数型索引','call.type')
          const type = items.reduce((type,item)=>widen(item,type).type,items[0].type)
          const objectName = items[0].objectName
          const options = items.map(item=>{
            const candidate = widen(item,type)
            if (candidate.type !== type || candidate.objectName !== objectName) fail(location,'多项选择的候选值类型不一致','call.type')
            return candidate.value
          })
          return {type,objectName,value:{kind:'select',index:index.value,options,location}}
        }
        if (expr.name === '选择' && !callableNames.has(expr.name)) {
          if (expr.args.length !== 3) fail(location,'选择需要三个参数','call.count')
          const [condition,yes,no] = expr.args.map((arg,i)=>coerce(lowerValue(arg,location),i===0?'bool':undefined))
          if (condition.type !== 'bool') fail(location,'选择的条件需要逻辑型','call.type')
          const a = widen(yes,no.type), b = widen(no,yes.type)
          if (a.type !== b.type || a.objectName !== b.objectName) fail(location,'选择的两个候选值类型不一致','call.type')
          return {type:a.type,objectName:a.objectName,value:{kind:'choose',condition:condition.value,yes:a.value,no:b.value}}
        }
        const linked = bridgeCall(expr, location)
        if (linked) return linked
        if (!callableNames.has(expr.name) && expr.name === '是否为空') {
          const input = expr.args[0]
          const source = input?.kind === 'var' && omitted.get(input.name)
          if (!source || expr.args.length !== 1) fail(location, '是否为空需要本子程序的可空参数变量', 'call.optional')
          return { type: 'bool', value: { kind: 'load', source } }
        }
        if (!callableNames.has(expr.name) && (expr.name === '取数组成员数' || expr.name === '取数组下标')) {
          const source=expr.args[0]
          if(source?.kind==='ctrlProp'&&objects.get(source.objectName)?.name==='发布文件信息' &&
             ['文件名称','文件长度'].includes(source.propertyName)&&expr.args.length===1)
            return {type:'int',value:invoke(adapters.btdownload,20010,[receiver(source.objectName,location)],'int',[5])}
          if(source?.kind==='arrayIdx'&&source.memberRoot&&source.memberIndex&&!source.innerIndex&&expr.args.length===1){
            const [root,...path]=source.arrayName.split('.')
            const child=rowRecord(root+'.'+source.memberRoot)
            const key=path.join('.').slice(source.memberRoot.length+1)
            const field=child&&key&&[...child.lengths.keys()].find(k=>k===key||k.startsWith(key+'.'))
            if(child&&field){
              const type=child.fields.get(field)!
              const packed=lowerValue({...source,arrayName:root+'.'+source.memberRoot+'.'+field},location)
              if(type==='object'||packed.type!=='bytes')return fail(location,'无效的内层数组')
              const temp=addLocal('$countInner'+localCount,type,location,0)
              const array={...temp,length:0}
              initializers.push({kind:'clear',slot:temp.slot,bytes:storageSlots(type,0)*4})
              const unpack=invoke(adapters.krnln,10324,[{type:'int',value:{kind:'arrayPointer',array}},numberArg(tag[type]),packed,numberArg(child.lengths.get(field)!)],'int',[8,1,4,1])
              return {type:'int',value:{kind:'sequence',statements:[unpack],result:{kind:'arrayCount',array}}}
            }
          }
          if(source?.kind==='arrayIdx'&&!source.memberIndex&&(expr.args.length===1||expr.name==='取数组下标')){
            const [root,...path]=source.arrayName.split('.')
            const record=rowRecord(root), prefix=path.join('.')
            if(record?.arrayLength!==undefined && prefix){
              const field=[...record.lengths.keys()].find(k=>k===prefix||k.startsWith(prefix+'.'))
              if(field){
                const {unpack,name}=unpackMember({...source,arrayName:root+'.'+field},record,field,location)
                const result=lowerValue({...expr,args:[{kind:'var',name},...expr.args.slice(1)]},location).value
                return {type:'int',value:{kind:'sequence',statements:[unpack],result}}
              }
            }
          }
          const array = arrayVariable(source, location, expr.name)
          const width=source.kind==='var' && dimensions.get(source.name)
          if ((width || array.columns || !array.length) && expr.name==='取数组下标' && expr.args.length===2 && expr.args[1].kind==='number') {
            const right:NativeValue=array.columns ? numberArg(array.columns).value : width ? {kind:'load',source:width} : {kind:'arrayWidth',array}
            const depth:NativeValue=array.depth?numberArg(array.depth).value:array.length?zero:{kind:'arrayDepth',array}
            if(expr.args[1].value===3n)return {type:'int',value:depth}
            if(expr.args[1].value===2n)return {type:'int',value:right}
            if(expr.args[1].value===1n){
              const count:NativeValue=array.length?numberArg(array.length).value:{kind:'arrayCount',array}
              const rows:NativeValue={kind:'choose',condition:right,yes:{kind:'divide',operator:'/',location,left:count,right},no:count}
              return {type:'int',value:{kind:'choose',condition:depth,yes:{kind:'divide',operator:'/',location,left:rows,right:depth},no:rows}}
            }
          }
          if(expr.name==='取数组下标' && expr.args.length===2 && expr.args[1].kind==='number' && expr.args[1].value>1n)return numberArg(0)
          if (expr.args.length !== 1 && !(expr.name === '取数组下标' && expr.args.length === 2 &&
              (expr.args[1].kind === 'omitted' || (expr.args[1].kind === 'number' && expr.args[1].value === 1n)))) {
            fail(location, expr.name + '当前仅支持一维数组', 'array.dimension')
          }
          return { type: 'int', value: array.length ? { kind: 'literal', value: array.length } : { kind: 'arrayCount', array } }
        }
        if (!callableNames.has(expr.name) && hasRuntimeCommand(expr.name, libraries)) {
          if(expr.name==='到文本' && expr.args.length===1){
            const arg=expr.args[0]
            if (arg.kind==='arrayIdx' && !arg.memberIndex) {
              const [root,...path]=arg.arrayName.split('.')
              const record=rowRecord(root), field=path.join('.')
              if (record?.arrayLength!==undefined && record.lengths.has(field) && record.widths.get(field)===1)
                return lowerValue({...expr,args:[{kind:'call',name:'到字节集',args:[arg]}]},location)
            }
            const name=arg.kind==='var'?arg.name:arg.kind==='ctrlProp'?arg.objectName+'.'+arg.propertyName:''
            const slot=scopeOf(name)?.get(name)
            if(slot?.length!==undefined && slot.integerBytes===1){
              return lowerValue({...expr,args:[{kind:'call',name:'到字节集',args:[{kind:'var',name}]}]},location)
            }
          }
          if (expr.name==='到字节集' && expr.args.length===1 && expr.args[0].kind==='arrayIdx'){
            const arg=expr.args[0]
            const [root,...path]=arg.arrayName.split('.')
            const record=rowRecord(root), field=path.join('.')
            if(!arg.memberIndex&&record?.arrayLength!==undefined&&record.lengths.has(field)&&record.fields.get(field)==='int'){
              const statements:NativeStatement[]=[]
              const row={...arg,arrayName:root}
              const temp=saveRow(record,row,location,statements,recordIndex(row,record,location,statements))
              const array=arrayVariable({kind:'var',name:temp+'.'+field},location,expr.name)
              const result=invoke(adapters.krnln,10064,[{type:'int',value:{kind:'arrayPointer',array}},numberArg(record.widths.get(field)??4)],'bytes',[8,1])
              return {type:'bytes',value:{kind:'sequence',statements,result}}
            }
            if(record?.singles?.has(field))
              return {type:'bytes',value:invoke(adapters.krnln,10309,[lowerValue(arg,location)],'bytes',[tag.real])}
          }
          if (expr.name==='到字节集' && expr.args.length===1){
            const arg=expr.args[0]
            const key=arg.kind==='var'?arg.name:arg.kind==='ctrlProp'?arg.objectName+'.'+arg.propertyName:''
            const slot=key?scopeOf(key)?.get(key):undefined
            if(slot?.length!==undefined && slot.type==='int'){
              const array=arrayVariable(arg,location,expr.name)
              return {type:'bytes',value:invoke(adapters.krnln,10064,[{type:'int',value:{kind:'arrayPointer',array}},numberArg(slot.integerBytes??4)],'bytes',[8,1])}
            }
            // 标量：按声明宽度取原始字节（字节型 1、短整数型 2、小数型 4）。
            if(slot && slot.length===undefined && arg.kind==='var'){
              if(slot.single)
                return {type:'bytes',value:invoke(adapters.krnln,10309,[coerce(lowerValue(arg,location),'real')],'bytes',[tag.real])}
              if(slot.type==='int' && (slot.integerBytes===1 || slot.integerBytes===2))
                return {type:'bytes',value:invoke(adapters.krnln,10358,[{type:'int',value:{kind:'address',target:slot}},numberArg(slot.integerBytes)],'bytes',[8,1])}
            }
          }
          const output = libraries.optionalOutputs.get(expr.name)
          const args = expr.args.map((arg, i): TypedValue => {
            if (i === output) {
              if (arg.kind === 'omitted') return { type: 'bool', value: zero }
              const item = lowerValue(arg, location)
              if (item.type !== 'bool' || (item.value.kind !== 'load' && item.value.kind !== 'element')) {
                return fail(location, '执行结果需要可写的逻辑型变量', 'call.type')
              }
              return { type: 'bool', value: { kind: 'address', target: item.value.kind === 'load' ? item.value.source : item.value.target } }
            }
            if (arg.kind === 'omitted' && ((expr.name === '取代码' && i === 1) ||
                (i === 2 && (expr.name === '寻找文本' || expr.name === '取字节集数据')))) {
              return { type: 'int', value: { kind: 'literal', value: 1 } }
            }
            if (expr.name === '取字节集数据' && i === 1 && arg.kind === 'const') {
              const typeId = arg.name==='文本型'?10:arg.name==='日期时间型'?8:['字节型', '短整数型', '整数型','长整数型','小数型','双精度小数型','逻辑型'].indexOf(arg.name) + 1
              return { type: 'int', value: { kind: 'literal', value: typeId } }
            }
            const input = lowerValue(arg, location)
            if(legacyReferenceTemps && expr.name==='取空白字节集' && i===0)return coerce(input,'int')
            if (expr.name === '取字节集数据' && i === 2 && input.type === 'int' &&
                (arg.kind === 'var' || arg.kind === 'ctrlProp' || arg.kind === 'arrayIdx')) {
              const value = input.value
              if (value.kind === 'load' || value.kind === 'element') {
                return { type: 'int', value: { kind: 'address', target: value.kind === 'load' ? value.source : value.target } }
              }
            }
            return input
          })
          if (args.length === output) args.push({ type: 'bool', value: zero })
          if(expr.name==='取字节集数据' && args[1]?.value.kind==='literal' && [4,5,6,8].includes(args[1].value.value)){
            const pos=args[2]??numberArg(1)
            if(args.length>3 || args[0].type!=='bytes'||pos.type!=='int')fail(location,'取字节集数据需要字节集及整数型位置','call.type')
            if(args[1].value.value===4)return pos.value.kind==='address'
              ?runtimeValue('readLong','long',args[0],numberArg(0),pos)
              :runtimeValue('readLong','long',args[0],pos,numberArg(0))
            return {type:'real',value:invoke(adapters.krnln,args[1].value.value===5?10357:10251,[args[0],pos],'real',[4,pos.value.kind==='address'?8:1])}
          }
          if(expr.name==='取字节集数据' && args[1]?.value.kind==='literal' && args[1].value.value===10){
            const index=args[2]??numberArg(1)
            if(args.length>3 || args[0].type!=='bytes'||index.type!=='int')fail(location,'取字节集数据需要字节集及整数型位置','call.type')
            const byRef=index.value.kind==='address'
            return {type:'text',value:invoke(adapters.krnln,10065,[args[0],index,numberArg(Number(byRef))],'text',[4,byRef?8:1,1])}
          }
          if(legacyReferenceTemps && expr.name==='到文本' && args.length===1 && args[0].type==='bytes' &&
             ((expr.args[0].kind==='call' && expr.args[0].name==='读入文件')||
              (args[0].value.kind==='string'&&args[0].value.binary)))
            return {type:'text',value:invoke(adapters.krnln,10065,[args[0],numberArg(1),numberArg(0)],'text',[4,1,1])}
          if(expr.name==='写到文件')return bindRuntime(expr.name,args.map((v,i)=>i?coerce(v,'bytes'):v),location,libraries)
          return bindRuntime(expr.name, args, location, libraries)
        }
        const call = bindCall(expr.name, expr.args, location)
        if (!call.resultType) fail(location, '子程序「' + expr.name + '」没有返回值')
        return { type: call.resultType, objectName:visibleFunction(expr.name,location).resultObject,value: call }
      }
      case 'unop': {
        const { type, value } = lowerValue(expr.operand, location)
        if ((type === 'long' || type === 'real') && expr.operator !== '!') {
          const operand = { type, value }
          return expr.operator === '+' ? operand : runtimeValue('wideMath', type, widen(numberArg(0), type), operand, numberArg(1), numberArg(Number(type === 'real')))
        }
        if (type !== (expr.operator === '!' ? 'bool' : 'int')) fail(location, '一元运算的操作数类型不匹配')
        if (expr.operator === '+') return { type, value }
        return { type, value: { kind: 'unary', operator: expr.operator, operand: value } }
      }
      case 'binop': {
        function operand(item:Expr,expected?:NativeType):TypedValue{
          if((expected==='long'||expected==='real')&&item.kind==='number'&&!item.isFloat&&
            (item.value>2147483647n||item.value< -2147483648n)&&BigInt.asIntN(64,item.value)===item.value){
            const bytes=Buffer.alloc(8)
            if(expected==='long')bytes.writeBigInt64LE(item.value)
            else bytes.writeDoubleLE(Number(item.value))
            return {type:expected,value:{kind:'string',binary:true,value:bytes.toString('latin1')}}
          }
          return lowerValue(item,location)
        }
        const l=operand(expr.left), r=operand(expr.right,l.type)
        const lhs=l.type==='text'?coerce(l,r.type):l, rhs=r.type==='text'?coerce(r,l.type):r
        if (expr.operator==='÷') {
          const left=widen(lhs,'real'), right=widen(rhs,'real')
          if(left.type!=='real'||right.type!=='real') fail(location,'相除需要数值型操作数')
          return realMath(left, right, 3)
        }
        const left = widen(lhs, rhs.type), right = widen(rhs, lhs.type)
        const operator = expr.operator === '=' ? '==' : expr.operator
        if(operator==='=='||operator==='!='){
          const obj=left.type==='object'?left:right
          const nil=obj===left?right:left
          if(obj.type==='object'&&obj.objectName==='对象'&&nil.type==='int'&&nil.value.kind==='literal'&&nil.value.value===0){
            const empty=invoke(adapters.krnln,430,[obj,numberArg(0)],'bool',[tag.object,tag.int])
            return {type:'bool',value:operator==='=='?empty:{kind:'unary',operator:'!',operand:empty}}
          }
        }
        if (left.type !== right.type) fail(location, '二元运算的操作数类型不匹配')
        if (left.type === 'long' || left.type === 'real') {
          const compare = ['==', '!=', '<', '<=', '>', '>='].indexOf(operator)
          const op = ['+', '-', '*', '/', '%'].indexOf(operator)
          if (compare < 0 && op < 0) return fail(location, '不支持的宽数值运算')
          if (compare < 0 && left.type === 'real') return realMath(left, right, op)
          return runtimeValue(compare < 0 ? 'wideMath' : 'wideCompare', compare < 0 ? left.type : 'bool',
            left, right, numberArg(compare < 0 ? op : compare), numberArg(Number(left.type === 'real')))
        }
        if(['画板','图片框','组合框','列表框','选择列表框'].includes(left.objectName??'')&&left.objectName===right.objectName&&(operator==='=='||operator==='!=')){
          return {type:'bool',value:invoke(adapters.krnln,10298,[left,right,numberArg(Number(operator==='!='))],'bool',[5,5,1])}
        }
        if(left.objectName==='数据库连接' && right.objectName===left.objectName && (operator==='=='||operator==='!=')){
          return {type:'bool',value:invoke(adapters.edb,20004,[left,right,numberArg(Number(operator==='!='))],'bool',[5,5,1])}
        }
        if(left.type==='object'&&left.objectName===right.objectName&&['窗口','编辑框','标签','按钮','选择框','单选框','图形按钮','透明标签','超级按钮'].includes(left.objectName??'')&&['==','!='].includes(operator))
          return {type:'bool',value:invoke(adapters.krnln,10354,[left,right,numberArg(Number(operator==='!='))],'bool',[5,5,1])}
        if(left.type==='object'&&left.objectName==='记录集'&&right.objectName===left.objectName&&['==','!='].includes(operator))
          return {type:'bool',value:invoke(adapters.edb,20005,[left,right,numberArg(Number(operator==='!='))],'bool',[5,5,1])}
        if (left.type === 'object') return fail(location, '支持库对象不支持直接运算')
        if (isManaged(left.type)) {
          if(left.type==='text' && ['<','>','<=','>='].includes(operator)){
            const comparison=invoke(adapters.krnln,10252,[left,right],'int',[3,3])
            return {type:'bool',value:{kind:'binary',left:comparison,operator:operator as '<'|'>'|'<='|'>=',right:zero}}
          }
          if (left.type==='text' && operator==='≈') return {type:'bool',value:invoke(adapters.krnln,10247,[left,right],'bool',[3,3])}
          if (operator === '+') return runtimeValue('concat', left.type, left, right)
          if (operator === '==' || operator === '!=') {
            const equal = runtimeValue('equal', 'bool', left, right)
            return operator === '==' ? equal : { type: 'bool', value: { kind: 'unary', operator: '!', operand: equal.value } }
          }
          fail(location, typeName[left.type] + '当前仅支持连接和相等性比较')
        }
        if (arithmetic.has(operator)) {
          if (left.type !== 'int') fail(location, '算术运算需要整数型操作数')
          if (operator === '/' || operator === '%') {
            if (right.value.kind === 'literal' && !right.value.value) fail(location, '整除或求余数的除数不能为 0')
            return { type: 'int', value: { kind: 'divide', operator, left: left.value, right: right.value, location } }
          }
          return { type: 'int', value: { kind: 'binary', operator: operator as ArithmeticOperator, left: left.value, right: right.value } }
        }
        if (comparisons.has(operator)) {
          if (left.type !== 'int' && operator !== '==' && operator !== '!=') fail(location, '大小比较需要整数型操作数')
          return { type: 'bool', value: { kind: 'binary', operator: operator as ComparisonOperator, left: left.value, right: right.value } }
        }
        if (operator === '&&' || operator === '||') {
          if (left.type !== 'bool') fail(location, '逻辑运算需要逻辑型操作数')
          return { type: 'bool', value: { kind: 'binary', operator, left: left.value, right: right.value } }
        }
        return fail(location, `原生编译器暂不支持运算符「${operator}」`)
      }
      default:
        return fail(location, '原生编译器暂不支持该表达式')
    }
  }

  function expression(text: string, location: string): Expr {
    const nestedCall = /^([\p{L}_][\p{L}0-9_]*)\.([\p{L}_][\p{L}0-9_]*\.[\p{L}_][\p{L}0-9_]*)\s*(\(.*\))$/u.exec(text)
    if (nestedCall) {
      const obj = objects.get(nestedCall[1])
      if (obj?.library.methods.some(m => m.owner === obj.name && m.name === nestedCall[2])) {
        const call = expression('invoke' + nestedCall[3], location)
        if (call.kind === 'call') return {...call, name: nestedCall[1]+'.'+nestedCall[2]}
      }
    }
    const expr = parseExpr(text, { strictScalarExpressions: true, keepOmittedArguments: true })
    if (typeof expr === 'string') fail(location, `原生编译器无法解析表达式「${text}」`)
    return expr
  }

  function scalar(text: string, location: string): TypedValue {
    return lowerValue(expression(text, location), location)
  }

  function value(text: string, location: string, expected?: NativeType, returning=false, integerBytes=4): NativeValue {
    const raw = scalar(text, location)
    if (expected && addressResult(raw.value)) {
      const name = expected === 'int' && integerBytes < 4
        ? (integerBytes === 1 ? '字节型' : '短整数型') : typeName[expected]
      const diagnostic = addressAssignmentError(name, pointerSize === 4)
      if (diagnostic) return fail(location, diagnostic)
    }
    const result = coerce(raw, expected)
    if (expected === 'int' && result.value.kind === 'procedureAddress') {
      return fail(location, '取子程序地址返回 64 位地址，请用长整数型接收，避免截断')
    }
    if(returning && legacyReferenceTemps && expected==='int' && result.type==='bool')
      return {kind:'binary',operator:'!=',left:result.value,right:zero}
    if (expected && result.type !== expected) fail(location, '需要' + typeName[expected] + '表达式，实际为' + typeName[result.type])
    return result.value
  }

  while (fn.lines[position]?.text.startsWith('.局部变量 ')) {
    const line = fn.lines[position++]
    const declaration = parseLocalVarDecl(line.text, line.lineNo)
    const fields = line.text.slice(6).split(',').map(part => part.trim())
    const record = declaration && records.get(declaration.type)
    const library = declaration && !record && findOwner(declaration.type, libraries.enabled, line.location)
    const type = declaration && (library ? 'object' : nativeType(declaration.type))
    if (!declaration || (!type && !record) || !identifier.test(fields[0]) ||
        (fields[2] && fields[2] !== '静态')) {
      fail(line.location, '无效的局部变量声明或暂不支持的类型「' + fields[1] + '」')
    }
    const previous = fn.parameters.find(param => param.name === declaration.name)
    if (previous) fail(line.location, '局部变量「' + declaration.name + '」与参数同名，参数声明在 ' + previous.location)
    if (locals.declaration(declaration.name)) fail(line.location, '重复声明局部变量「' + declaration.name + '」')
    if (locals.size >= 1000) fail(line.location, '局部变量超过当前原生后端支持的数量')
    const matrix = (type || record) && type !== 'object' && /^["“]([1-9]\d*),\s*([1-9]\d*)(?:,\s*([1-9]\d*))?["”](?:,|$)/.exec(fields.slice(3).join(','))
    const declaredLength = arrayLength(matrix ? String(Number(matrix[1]) * Number(matrix[2]) * Number(matrix[3]??1)) : fields[3], line.location)
    const growObjects = (type==='object'||type==='bytes'||(legacyReferenceTemps&&(!!type||!!record))) && fn.lines.some(({text})=>/^(?:加入成员|重定义数组|插入成员|删除成员)\s*[(（]\s*([^,，\s]+)/.exec(text)?.[1]===declaration.name)
    const copiedFromArray = legacyReferenceTemps && !!declaredLength && !!type && fn.lines.some(({text})=>{
      const copy=/^([\p{L}_][\p{L}\d_]*)\s*=\s*([\p{L}_][\p{L}\d_]*)$/u.exec(text)
      return copy?.[1]===declaration.name&&scopeOf(copy[2])?.get(copy[2])?.length===0
    })
    // Large legacy byte/word buffers are held as 32-bit cells. Keep their
    // declared extent but place the storage on the heap, leaving stack space
    // for nested procedures and temporary DLL call frames on both backends.
    const largeBuffer = type==='int' && !!declaredLength && declaredLength >= 16384
    const variableSize = !!declaredLength && !matrix && (largeBuffer||type==='text'||growObjects||copiedFromArray) && !declaration.isStatic && fields[2]!=='静态' &&
      (largeBuffer || copiedFromArray || growObjects || (legacyReferenceTemps && fn.lines.some(({text})=>/^([\p{L}_][\p{L}0-9_]*)\s*[=＝]\s*\{/u.exec(text)?.[1]===declaration.name)) || fn.lines.some(({text})=>/^([\p{L}_][\p{L}0-9_]*)\s*[=＝]\s*(?:分割文本|分割字节集|取所有发音|取配置节名)\s*[(（]/u.exec(text)?.[1]===declaration.name))
    let length=variableSize?0:declaredLength
    // Legacy byte buffers sometimes have no dimension in the declaration.
    // Infer a fixed extent only for contiguous, one-based literal writes.
    if(legacyReferenceTemps && fields[1]==='字节型' && length===undefined){
      const writes=new Set<number>()
      for(const {text} of fn.lines){
        const match=/^([\p{L}_][\p{L}0-9_]*)\[(\d+)\]\s*=(?!=)/u.exec(text)
        if(match?.[1]===declaration.name)writes.add(Number(match[2]))
      }
      if(writes.size>1 && [...writes].every(i=>i>=1&&i<=writes.size))length=writes.size
    }
    if(declaration.type==='子程序指针' && length===undefined && !declaration.isStatic && fields[2]!=='静态'){
      localCallbacks.set(declaration.name,[])
      const slot=addLocal(declaration.name,'int',line.location)
      initializers.push({kind:'store',target:slot,value:zero})
      continue
    }
    if (declaration.isStatic || fields[2]==='静态') {
      // Static leaves belong to the program, never the current call frame.
      // Reuse the existing static constructors and finalizers on both backends.
      const menu=declaration.type==='菜单'
      function addStatic(name:string,type:NativeType,count:number|undefined,single=false,integerBytes=4,objectName?:string,initialLength?:number) {
        const library=objectName?findOwner(objectName,libraries.enabled,line.location):undefined
        const target={storage:'static' as const,slot:allocateStatic(storageSlots(type,count)),type,length:count,
          single,integerBytes:type==='int'?integerBytes:4,location:line.location,columns:matrix?Number(matrix[2]):undefined,
          depth:matrix&&matrix[3]?Number(matrix[3]):undefined,initialLength,
          menu,objectName,objectDll:library?.dll}
        locals.set(name,target)
        if (isManaged(type) || count===0) managedStatics.push(target)
        if (library && objectName) objects.set(name,{name:objectName,library})
      }
      if (matrix) matrixWidths.set(declaration.name,Number(matrix[2]))
      if (record) {
        // User classes have procedure-scoped lifecycle calls; they need a
        // separate once-only lifecycle before static instances can be enabled.
        if(record.methods)fail(line.location,'暂不支持静态局部类实例','record.staticClass')
        if(length!==undefined && hasIndirectLayout(record))fail(line.location,'暂不支持含指针的结构数组','record.array')
        locals.records.set(declaration.name,{...record,location:line.location,arrayLength:length})
        for(const [member,fieldType] of record.fields){
          const inner=record.lengths.get(member),path=declaration.name+'.'+member
          const grow=length===undefined&&inner!==undefined&&fn.lines.some(l=>{
            if(l.text.split(/\s*=/,1)[0]===declaration.name)return true
            const changed=/^(重定义数组|加入成员|插入成员|清除数组|删除成员)\s*\(\s*([^,\s)]+)/.exec(l.text)?.[2]
            return changed!==undefined && (changed===path||path.startsWith(changed+'.'))
          })
          addStatic(path,length!==undefined&&inner!==undefined?'bytes':fieldType,length??(grow?0:inner),
            !!record.singles?.has(member),record.widths.get(member)??4,
            length!==undefined&&inner!==undefined?undefined:record.objectTypes?.get(member),grow?inner:undefined)
        }
      } else if (type) addStatic(declaration.name,type,length,declaration.type==='小数型',
        declaration.type==='字节型'?1:declaration.type==='短整数型'?2:4,library?declaration.type:undefined)
      continue
    }
    if (matrix) {
      const width = Number(matrix[2])
      const column = addLocal('$columns' + declaration.name, 'int', line.location)
      dimensions.set(declaration.name, column)
      matrixWidths.set(declaration.name, width)
      initializers.push({ kind: 'store', target: column, value: { kind: 'literal', value: width } })
    }
    if (record) {
      if (length !== undefined && hasIndirectLayout(record)) fail(line.location,'暂不支持含指针的结构数组','record.array')
      locals.records.set(declaration.name, { ...record, location: line.location,arrayLength:length })
      for (const [member, fieldType] of record.fields) {
        const inner=record.lengths.get(member)
        const nested=length!==undefined&&inner!==undefined
        const path=declaration.name+'.'+member
        const grow=length===undefined&&inner!==undefined&&fn.lines.some(l=>{
          if(l.text.split(/\s*=/,1)[0]===declaration.name)return true
          const changed=/^(重定义数组|加入成员|插入成员|清除数组|删除成员)\s*\(\s*([^,\s)]+)/.exec(l.text)?.[2]
          return changed!==undefined && (changed===path||path.startsWith(changed+'.'))
        })
        const count=length??(grow?0:inner)
        const storageType=nested?'bytes':fieldType
        const target = addLocal(path,storageType,line.location,count)
        if (record.singles?.has(member)) locals.get(path)!.single = true
        if(matrix)Object.assign(target,{columns:Number(matrix[2]),depth:matrix[3]?Number(matrix[3]):undefined})
        if(fieldType==='int' && (count!==undefined||record.widths.has(member)))locals.get(declaration.name+'.'+member)!.integerBytes=record.widths.get(member)??4
        if (count !== undefined) initializers.push({ kind: 'clear', slot: target.slot, bytes: storageSlots(storageType, count) * 4 })
        else if(record.objectTypes?.has(member)){
          const name=record.objectTypes.get(member)!
          const library=findOwner(name,libraries.enabled,line.location)!
          objects.set(path,{name,library})
          initializers.push({kind:'store',target,value:zero})
          initializers.push({kind:'store',target,value:invoke(library,library.constructors[name],[],'object',[])})
        }else initializers.push({ kind: 'store', target, value: zero })
        if(variableSize)initializers.push({kind:'resize',array:{...target,length:0},count:numberArg(declaredLength!).value,preserve:zero,location:line.location})
        if(grow&&inner)initializers.push({kind:'resize',array:{...target,length:0},count:numberArg(inner).value,preserve:zero,location:line.location})
      }
    } else if (type) {
      const target = addLocal(declaration.name, type, line.location, length)
      if (declaration.type === '小数型') locals.get(declaration.name)!.single = true
      if(matrix)Object.assign(target,{columns:Number(matrix[2]),depth:matrix[3]?Number(matrix[3]):undefined})
      if(declaration.type==='菜单') locals.get(declaration.name)!.menu=true
      if((length!==undefined || legacyReferenceTemps || declaration.type==='字节型'||declaration.type==='短整数型') && type==='int') locals.get(declaration.name)!.integerBytes=declaration.type==='字节型'?1:declaration.type==='短整数型'?2:4
      if (library) {
        objects.set(declaration.name, { name: declaration.type, library })
        if (length === undefined) {
          initializers.push({ kind: 'store', target, value: zero })
          initializers.push({ kind: 'store', target, value: invoke(library, library.constructors[declaration.type], [], 'object', []) })
          continue
        }
      }
      if (length !== undefined) initializers.push({ kind: 'clear', slot: target.slot, bytes: storageSlots(type, length) * 4 })
      else initializers.push({ kind: 'store', target, value: zero })
      if(variableSize)initializers.push({kind:'resize',array:{...target,length:0},count:numberArg(declaredLength!).value,preserve:zero,location:line.location})
      if(length!==undefined && ['字段信息','Sqlite字段信息'].includes(declaration.type))initializeFields({...target,length},zero,line.location,initializers,declaration.name)
    }
  }

  function readFor(counting: boolean, args: string[], line: SourceLine, depth: number): NativeStatement {
    const { location } = line
    const name = counting ? '计次循环首' : '变量循环首'
    const required = counting ? 1 : 3
    if (args.length < required || args.length > required + 1 || args.slice(0, required).some(arg => !arg)) {
      fail(location, name + '需要 ' + required + ' 个整数型参数和一个可省略的循环变量')
    }
    const one: NativeValue = { kind: 'literal', value: 1 }
    const start = counting ? one : value(args[0], location, 'int')
    const limit = value(args[counting ? 0 : 1], location, 'int')
    const step = counting ? one : value(args[2], location, 'int')
    if (step.kind === 'literal' && !step.value) fail(location, '变量循环的递增值不能为 0')
    const userName = args[required]
    const indexed = userName?.includes('[') ? expression(userName,location) : undefined
    const output = indexed?.kind==='arrayIdx' ? element(indexed,location) : undefined
    if (output ? output.array.type!=='int' : userName && !identifier.test(userName)) fail(location, name + '的循环变量必须是整数型变量')
    const user = userName && !output ? variable(userName, location) : undefined
    if (user && user.type !== 'int') fail(location, name + '的循环变量必须是整数型变量')
    const counter: NativeSlot = !counting && user ? user : { storage: 'local', slot: localCount++ }
    const limitSlot = localCount++
    const stepSlot = localCount++
    const body = readBlock(depth + 1)
    if(output)body.unshift({kind:'storeElement',target:output,value:{kind:'load',source:counter}})
    const end = takeClosing(counting ? '计次循环尾' : '变量循环尾', line)
    if (end.args.length) fail(end.line.location, end.name + '不接受参数')
    return { kind: 'for', location, counter, record: counting ? user : undefined, start, limit, step, limitSlot, stepSlot, body }
  }

  // All fields share the same row. Evaluate even a function-valued subscript once.
  function rowRecord(name:string){
    const [root,...path]=name.split('.')
    let type=scopeOf(root)?.records.get(root)
    for(const field of path){
      const nested:RecordType|undefined=type?.nested?.get(field)
      if(!nested||!type)return
      type={...nested,arrayLength:type.arrayLength??nested.arrayLength}
    }
    return type
  }

  function recordIndex(row:Extract<Expr,{kind:'arrayIdx'}>,record:RecordType,location:string,statements:NativeStatement[]):NativeValue{
    const first=[...record.fields.keys()][0]
    const {index}=element({...row,arrayName:row.arrayName+'.'+first},location)
    if(index.kind==='literal')return index
    const target=addLocal('$rowIndex'+localCount,'int',location)
    statements.push({kind:'store',target,value:index})
    return {kind:'load',source:target}
  }

  function temporaryRow(record:RecordType,location:string){
    const temp='$rowValue'+localCount
    locals.records.set(temp,{...record,arrayLength:undefined})
    for(const [key,type] of record.fields){
      const isArray=record.lengths.has(key)
      const target=addLocal(temp+'.'+key,type,location,isArray?0:undefined)
      initializers.push(isArray?{kind:'clear',slot:target.slot,bytes:storageSlots(type,0)*4}:{kind:'store',target,value:zero})
    }
    return temp
  }
  function saveRow(record:RecordType,source:Expr,location:string,statements:NativeStatement[],index?:NativeValue){
    const temp=temporaryRow(record,location)
    assignRecord(temp,record,source,location,statements,index)
    return temp
  }

  function rowValue(name:string,key:string,record:RecordType,location:string):TypedValue{
    const path=name+'.'+key
    if(!record.lengths.has(key)){
      const source=variable(path,location)
      return {type:source.type,value:{kind:'load',source}}
    }
    const array=arrayVariable({kind:'var',name:path},location,'结构成员')
    return {type:'bytes',value:invoke(adapters.krnln,array.length?10323:12202,[
      {type:'int',value:{kind:'arrayPointer',array}},numberArg(tag[array.type])],'bytes',[8,1])}
  }

  function assignRecord(dest: string, record: RecordType, source: Expr, location: string, statements: NativeStatement[],savedIndex?:NativeValue): void {
    if (source.kind === 'call') {
      const owner=rowRecord(source.name.split(/[.[]/)[0])
      if((owner??fn.instance)?.methods?.has(source.name.split('.').pop()!)){
        const method=bridgeCall(source,location,dest,true)
        if(method?.value.kind!=='call'||method.value.resultType)fail(location,'需要返回自定义数据类型的类方法')
        statements.push(method.value)
      }else statements.push(bindCall(source.name,source.args,location,dest))
      return
    }
    if(source.kind==='arrayIdx' && rowRecord(source.arrayName)?.name===record.name){
      if(source.memberIndex&&!source.innerIndex){
        // Select the parent exactly once and unpack its columns before the
        // inner subscript is evaluated. Both indices may be calls.
        const [root,...path]=source.arrayName.split('.')
        const parent=rowRecord(root)
        if(!parent||parent.arrayLength===undefined||!path.length)
          return fail(location,'需要嵌套结构数组')
        const row={...source,arrayName:root,memberIndex:undefined,memberRoot:undefined}
        const owner=saveRow(parent,row,location,statements)
        const item={...row,arrayName:owner+'.'+path.join('.'),indexExprs:[source.memberIndex]}
        return assignRecord(dest,record,item,location,statements)
      }
      const index=savedIndex??recordIndex(source,record,location,statements)
      for(const key of record.fields.keys()){
        const array=arrayVariable({kind:'var',name:source.arrayName+'.'+key},location,'结构赋值')
        const value:NativeValue={kind:'element',target:{array,index,location}}
        if(record.lengths.has(key)){
          const into=arrayVariable({kind:'var',name:dest+'.'+key},location,'结构成员')
          statements.push(invoke(adapters.krnln,into.length?10324:12203,[{type:'int',value:{kind:'arrayPointer',array:into}},
            numberArg(tag[into.type]),{type:'bytes',value},numberArg(record.lengths.get(key)!)],'int',[8,1,4,1]))
        }else statements.push({kind:'store',target:variable(dest+'.'+key,location),value})
      }
      return
    }
    const src=source.kind==='ctrlProp'?source.objectName+'.'+source.propertyName:source.kind==='var'?source.name:''
    const actual=source.kind==='ctrlProp'
      ? scopeOf(source.objectName)?.records.get(source.objectName)?.nested?.get(source.propertyName)
      : scopeOf(src)?.records.get(src)
    const sameLayoutChild=actual?.baseClass===record.name && actual.fields.size===record.fields.size && actual.arrayLength===undefined && record.arrayLength===undefined
    if (!sameLayoutChild && actual?.name !== record.name) {
      fail(location,'赋值右侧需要「'+record.name+'」类型的变量','record.assignment')
    }
    for (const key of record.fields.keys()) {
      if(record.lengths.has(key)){
        const array=arrayVariable({kind:'var',name:dest+'.'+key},location,'结构成员')
        statements.push(invoke(adapters.krnln,array.length?10324:12203,[{type:'int',value:{kind:'arrayPointer',array}},
          numberArg(tag[array.type]),rowValue(src,key,record,location),numberArg(record.lengths.get(key)!)],'int',[8,1,4,1]))
        continue
      }
      const target = variable(dest+'.'+key,location)
      const from = variable(src+'.'+key,location)
      statements.push({kind:'store',target,value:{kind:'load',source:from}})
    }
  }

  // Imported assembly code can qualify a control with the current form.
  // Keep literal text, shadowing variables and references to other forms intact.
  function formVariable(owner:string,key:string){
    if(scopeOf(owner))return
    const form=forms.find(f=>f.name===owner)
    if(!form)return
    const slot=[...functions.values()].flat().find(f=>f.form===form && f.assemblyVars.has(key))?.assemblyVars.get(key)
    return slot && slot.length===undefined && slot.type!=='object'?slot:undefined
  }
  function initializeFields(array:NativeArray,start:NativeValue,location:string,body:NativeStatement[],name:string){
    const field=objects.get(name)!
    const index=addLocal('$field'+localCount,'int',location)
    const current:NativeValue={kind:'load',source:index}
    body.push({kind:'store',target:index,value:start},
      {kind:'while',condition:{kind:'binary',operator:'<',left:current,right:{kind:'arrayCount',array}},body:[
        {kind:'store',target:index,value:{kind:'binary',operator:'+',left:current,right:numberArg(1).value}},
        {kind:'storeElement',target:{array,index:current,location},value:invoke(field.library,field.library.constructors[field.name],[],'object',[])}
      ]})
  }
  function menuIndex(form:NativeWindow,name:string){
    let id=0
    function visit(items:NativeWindow['menu']):number{
      for(const item of items??[]){
        id++
        if(item.name===name)return id
        const child=visit(item.children)
        if(child)return child
      }
      return 0
    }
    return visit(form.menu)
  }
  const menuForms=new Map<string,TypedValue>()
  const localControls = new Set(window?.controls.map(control=>control.name))
  const qualifiedLines = window && !scopeOf(window.name) ? fn.lines.map(line=>{
    if (!line.text.includes('.')) return line
    const text = line.text.replace(/“[^”]*”|"(?:[^"]|"")*"|(?<![.\p{L}\p{N}_])([\p{L}_][\p{L}\p{N}_]*)\s*\.\s*([\p{L}_][\p{L}\p{N}_]*)/gu,
      (original,form,control,offset)=>{
        if(!form||scopeOf(form))return original
        const owner=forms.find(f=>f.name===form)
        if(owner && !owner.controls.some(c=>c.name===control)){
          const group=[...functions.values()].flat().filter(f=>f.form===owner&&!f.instance)
          const scope=group.find(f=>f.assemblyVars.records.has(control))?.assemblyVars
          const record=scope?.records.get(control)
          if(scope && record && (record.arrayLength!==undefined || record.methods)){
            const alias='_ycForm'+forms.indexOf(owner)+'_record_'+control
            if(!locals.records.has(alias)){
              locals.records.set(alias,record)
              for(const key of record.fields.keys()){
                const field=scope.get(control+'.'+key)!
                locals.set(alias+'.'+key,field)
                if(field.objectName)objects.set(alias+'.'+key,{name:field.objectName,library:findOwner(field.objectName,libraries.enabled,field.location)!})
              }
            }
            return alias
          }
          const slot=group.find(f=>f.assemblyVars.has(control))?.assemblyVars.get(control)
          if(slot){
            const alias='_ycForm'+forms.indexOf(owner)+'_array'+slot.slot
            if(!locals.has(alias)){
              locals.set(alias,slot)
              if(slot.objectName){
                const library=findOwner(slot.objectName,libraries.enabled,slot.location)
                if(library)objects.set(alias,{name:slot.objectName,library:slot.objectDll===adapters.krnln.dll?adapters.krnln:library})
              }
            }
            return alias
          }
        }
        if(!/^\s*\./.test(line.text.slice(offset+original.length)))return original
        if(form===window.name)return (localControls.has(control)||menuIndex(window,control))&&(!scopeOf(control)||scopeOf(control)?.get(control)?.location===control)?control:original
        const target=forms.find(f=>f.name===form)
        const index=target?.controls.findIndex(c=>c.name===control)??-1
        if(!target)return original
        if(index<0){
          const id=menuIndex(target,control)
          const alias='_ycForm'+forms.indexOf(target)+'_menu'+id
          if(!id||scopeOf(alias))return original
          menus.set(alias,id)
          menuForms.set(alias,{type:'int',value:{kind:'widget',control:-1,form:target.name}})
          return alias
        }
        const alias='_ycForm'+forms.indexOf(target)+'_unit'+index
        if(foreignControls.has(alias))return alias
        if(scopeOf(alias))return original
        const item=target.controls[index]
        foreignControls.set(alias,{form:target,index})
        if(item.className && item.adapter && item.adapter.id!=='krnln'){
          objects.set(alias,{name:item.adapter.type,library:adapters[item.adapter.id],control:index+1})
        }else if(item.nativeSlot && item.adapter){
          locals.set(alias,{...item.nativeSlot,location:alias})
          objects.set(alias,{name:item.adapter.type,library:adapters[item.adapter.id]})
        }
        return alias
      })
    return text===line.text ? line : {...line,text}
  }) : fn.lines

  const lines=qualifiedLines.flatMap(line=>{
    const pair=/^([\p{L}_][\p{L}\d_]*)\.字体\s*[=＝]\s*([\p{L}_][\p{L}\d_]*)\.字体$/u.exec(line.text)
    if(!pair||![pair[1],pair[2]].some(key=>objects.get(key)?.name==='动画物体'))return [line]
    return ['字体名称','字体大小','加粗','下划线','倾斜','删除线'].map(key=>({...line,text:pair[1]+'.字体.'+key+' = '+pair[2]+'.字体.'+key}))
  })

  // E event procedures may omit a result. Keep ordinary procedures strict.
  const closeQuery=window && (fn.name==='_'+window.name+'_可否被关闭' ||
    ((fn.version===2 || fn.version===3) && !fn.parameters.length && forms.some(f=>fn.name==='_'+f.name+'_可否被关闭'))) && fn.resultType==='bool'
  const windowMouse=window && ['被双击','鼠标位置被移动','鼠标右键被按下','鼠标右键被放开','鼠标左键被按下','鼠标左键被放开'].some(event=>fn.name==='_'+window.name+'_'+event) && fn.resultType==='bool'
  // Version 2 projects can retain handlers after a control is renamed or removed.
  const retainedMouseHandler=window && (fn.version===2 || fn.version===3) && fn.resultType==='bool' &&
    /^_.+_鼠标(?:[左右]键被(?:按下|放开)|位置被移动)$/.test(fn.name) && fn.parameters.length===3 &&
    fn.parameters.every(p=>p.type==='int'&&!p.array&&!p.byRef&&!p.optional)
  const editEvent=fn.resultType==='bool'&&window?.controls.some(c=>
    ['树型框','超级列表框'].includes(c.originalType??'')&&['开始编辑','结束编辑','即将扩展','即将收缩'].some(s=>fn.name==='_'+c.name+'_'+s))
  const tooltipEvent=fn.resultType==='bool' && window?.controls.some(c=>c.adapter?.type==='气球提示框'&&fn.name==='_'+c.name+'_提示框即将弹出')
  // ZIP progress handlers continue by default. Explicit false cancels the operation.
  const zipProgress=fn.resultType==='bool' && fn.parameters.length===1 && fn.parameters[0].type==='int' &&
    window?.controls.some(c=>c.adapter?.id==='ecompress' && ['压缩进度','解压缩进度'].some(e=>fn.name==='_'+c.name+'_'+e))
  const optionalEvent=zipProgress||tooltipEvent||editEvent||(window && fn.name==='_'+window.name+'_空闲' && fn.resultType==='bool' && (fn.version===2 || fn.version===3)) || closeQuery || windowMouse || retainedMouseHandler || window?.controls.some(c=>{
    const prefix='_'+c.name+'_'
    if(!fn.name.startsWith(prefix))return false
    const event=fn.name.slice(prefix.length)
    if(legacyReferenceTemps && fn.resultType==='bool' && ['获得焦点','失去焦点'].includes(event) &&
        fn.parameters.length===2 && fn.parameters.every(p=>p.type==='int'&&!p.array&&!p.byRef))return true
    if(c.adapter?.type==='卷帘式菜单' && fn.resultType==='bool' && ['项目名称被改变','菜单名称被改变'].includes(event))return true
    if(fn.resultType==='int')return event==='字符输入' || event==='反馈事件'
    return fn.resultType==='bool' && ['结束编辑','即将跳转','越出边界','碰撞到边界','碰撞到物体','按下某键','放开某键','被双击','组件鼠标左键被按下','组件鼠标左键被放开','一帧被加载后','鼠标右键被按下','鼠标右键被放开','鼠标左键被按下','鼠标左键被放开','鼠标位置被移动','滚轮被滚动'].includes(event)
  })
  const defaultResult=zipProgress||tooltipEvent||closeQuery||editEvent?numberArg(1).value:zero

  // Use one snapshot of the source row count even for 加入成员 (表, 表).
  function appendArrays(dest:NativeArray[],src:NativeArray[],location:string,statements:NativeStatement[]){
    if(src.length!==dest.length||src.some((s,k)=>s.type!==dest[k].type||s.type==='object'))
      fail(location,'加入成员需要相同类型的数组','call.type')
    const index=addLocal('$appendIndex'+localCount,'int',location)
    const limit=addLocal('$appendCount'+localCount,'int',location)
    const i:NativeValue={kind:'load',source:index}
    const one=numberArg(1).value
    statements.push({kind:'store',target:limit,value:src[0].length?numberArg(src[0].length).value:{kind:'arrayCount',array:src[0]}},
      {kind:'store',target:index,value:one},
      {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:{kind:'load',source:limit}},body:[
        ...src.map((source,k):NativeStatement=>({kind:'append',array:dest[k],
          values:[{type:source.type,value:{kind:'element',target:{array:source,index:i,location}}}],location})),
        {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:one}}
      ]})
  }

  function plainInts(a:NativeArray) {
    return a.type==='int' && (a.integerBytes??4)===4 && !a.addressedBuffer && !a.addressedWide
  }
  function removeMembers(dest:NativeArray[],rest:Expr[],location:string,statements:NativeStatement[]){
    const array=dest[0]
    // Use element stores so text and byte buffers keep their ownership rules.
    const index = addLocal('$index'+localCount,'int',location)
    const i: NativeValue = {kind:'load',source:index}
    const one: NativeValue = {kind:'literal',value:1}
    const step: NativeStatement = {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:one}}
    if (rest.length < 1 || rest.length > 2) fail(location,'删除成员需要 2 至 3 个参数','call.count')
    const start = coerce(lowerValue(rest[0],location),'int')
    const size = !rest[1] || rest[1].kind==='omitted' ? {type:'int',value:one} : coerce(lowerValue(rest[1],location),'int')
    if (start.type!=='int'||size.type!=='int') fail(location,'删除成员的位置和数量需要整数型','call.type')
    const slot = addLocal('$remove'+localCount,'int',location)
    const n: NativeValue = {kind:'load',source:slot}
    const len: NativeValue = {kind:'arrayCount',array}
    const available: NativeValue = {kind:'binary',operator:'+',left:{kind:'binary',operator:'-',left:len,right:i},right:one}
    const limit: NativeValue = {kind:'binary',operator:'-',left:len,right:n}
    const valid: NativeValue = {kind:'binary',operator:'&&',left:{kind:'binary',operator:'>=',left:i,right:one},right:{kind:'binary',operator:'<=',left:i,right:len}}
    statements.push({kind:'store',target:index,value:start.value},{kind:'store',target:slot,value:size.value},
      {kind:'if',condition:{kind:'binary',operator:'&&',left:valid,right:{kind:'binary',operator:'>',left:n,right:zero}},no:[],yes:[
        {kind:'if',condition:{kind:'binary',operator:'>',left:n,right:available},yes:[{kind:'store',target:slot,value:available}],no:[]},
        dest.length===1 && plainInts(array) ? {
          kind:'moveInts',direction:'left',dest:array,source:array,
          to:{kind:'binary',operator:'-',left:i,right:one},
          from:{kind:'binary',operator:'+',left:{kind:'binary',operator:'-',left:i,right:one},right:n},
          count:{kind:'binary',operator:'-',left:available,right:n}
        } : {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:limit},body:[
          ...dest.map((column):NativeStatement=>({kind:'storeElement',target:{array:column,index:i,location},
            value:{kind:'element',target:{array:column,index:{kind:'binary',operator:'+',left:i,right:n},location}}})),step]},
        ...dest.slice().reverse().map((column):NativeStatement=>({kind:'resize',array:column,preserve:one,count:limit,location}))
      ]})
  }

  const layout = debug && {
    top: debug.top, tick: debug.tick,
    node: { storage: 'local' as const, type: 'text' as const, slot: localCount },
    slots: Array.from(locals).flatMap(([name, source]) => {
      if (name.includes('$')) return []
      if (source.type === 'object') {
        const object = objects.get(name)
        if (!object || object.control || source.length !== undefined) return []
        const { library, name: owner } = object
        return [{ tag: 'o-1:' + library.dll + '|' + name + '|' + owner, source },
          ...debugProperties(name, owner, library, source)]
      }
      const kind = source.single ? 'f' : debugCodes[source.type]
      const type = source.single ? '小数型' : typeName[source.type]
      // Column arrays backing a record must not be resized independently.
      const locked = source.length === 0 && (name.includes('.') || source.columns || source.indirect)
      const shape = source.columns ? ':' + source.columns + ':' + (source.depth ?? 0) : ''
      return [{ tag: kind + (source.length ?? -1) + (locked ? '!' : '') + shape + '|' + name + '|' + type, source }]
    }),

  }
  if (layout) {
    const seen = new Set(locals.keys())
    for (const scope of [fn.assemblyVars, globals]) {
      for (const [name, source] of scope) {
        if (seen.has(name) || source.type !== 'object' || source.length !== undefined) continue
        const obj = objects.get(name)
        if (!obj || obj.control) continue
        seen.add(name)
        layout.slots.push({ tag: 'o-1:' + obj.library.dll + '|' + name + '|' + obj.name, source },
          ...debugProperties(name, obj.name, obj.library, source))
      }
    }
    if (window) {
      layout.slots.push(...debugProperties(window.name, '窗口', adapters.krnln, undefined, -1))
      window.controls.forEach((c, i) => {
        const owner = c.adapter?.type ?? c.originalType
        const lib = c.adapter ? adapters[c.adapter.id] : adapters.krnln
        if (!lib || !owner || seen.has(c.name)) return
        if (c.nativeSlot) layout.slots.push(...debugProperties(c.name,owner,lib,c.nativeSlot))
        else if (c.className) layout.slots.push(...debugProperties(c.name,owner,lib,undefined,i+1))
      })
    }
  }
  // parent, source location, then null-terminated pairs of descriptor and slot address
  if (layout) localCount += 6 + 4 * layout.slots.length
  // x86 易语言兼容：成员赋值之后，紧随的汇编可从 EBX 访问整个记录。
  // 只允许可证明与原始 DWORD 布局一致的实际存储，不能把托管指针当作成员值。
  function x86RecordBase(name: string): NativeSlot | undefined {
    const scope = scopeOf(name)
    const record = scope?.records.get(name)
    if (!scope || !record || record.arrayLength !== undefined || record.classTag !== undefined ||
        record.refs.size || record.lengths.size || record.procedureFields?.size) return
    let first: NativeSlot | undefined
    let offset = 0
    for (const [field, type] of record.fields) {
      const slot = scope.get(name + '.' + field)
      if (!slot || slot.indirect || slot.length !== undefined || (type !== 'int' && type !== 'bool') ||
          record.widths.get(field) !== 4 || (slot.integerBytes ?? 4) !== 4) return
      first ??= slot
      if (slot.storage !== first.storage || slot.slot !== first.slot + offset) return
      offset++
    }
    return first
  }

  let preserveX86Ebx = false
  function readBlock(loopDepth: number): NativeStatement[] {
    const statements: NativeStatement[] = []
    let assignedRecord: string | undefined
    let line: SourceLine | undefined
    while ((line = lines[position])) {
      const previousRecord: string | undefined = assignedRecord
      assignedRecord = undefined
      const { location } = line
      let text=line.text
      if (callableNames.has(text) && !scopeOf(text)) text += ' ()'
      const copy=/^([\p{L}_][\p{L}0-9_]*)\s*[=＝]\s*([\p{L}_][\p{L}0-9_]*)$/u.exec(text)
      if(copy && scopeOf(copy[1])?.get(copy[1])?.length!==undefined && scopeOf(copy[2])?.get(copy[2])?.length!==undefined && !callableNames.has('复制数组'))
        text='复制数组 ('+copy[1]+', '+copy[2]+')'
      const command = parseSimpleCall(text.replace(/^\./, ''), true)
      const name = command?.name ?? ''
      if (closingCommands.has(name)) break
      if (debug && layout) {
        const split = location.lastIndexOf(':')
        const file = location.slice(0, split)
        const lineNumber = Number(location.slice(split + 1))
        statements.push({ kind: 'trace', values: [], probe: {
          file, line: lineNumber, name: fn.name, layout, limit: debug.limit,
          stop: !!debug.points[file]?.includes(lineNumber),
        } })
      }
      position++

      const expectedEnd = Object.prototype.hasOwnProperty.call(ifEnd, name) ? ifEnd[name] : undefined
      if (expectedEnd) {
        const first = name === '判断开始' && !command?.args.length ? peekClosing() : undefined
        if (first?.name === '判断') position++
        const test = first?.name === '判断' ? condition(first.args, first.line) : condition(command?.args, line)
        statements.push(readIf(test, name, expectedEnd, line, loopDepth))
      } else if (name === '计次循环首' || name === '变量循环首') {
        statements.push(readFor(name === '计次循环首', command?.args ?? [], line, loopDepth))
      } else if (name === '判断循环首' || name === '循环判断首') {
        const beforeBody = name === '判断循环首'
        const entryCondition = beforeBody ? condition(command?.args, line) : undefined
        if (!beforeBody && command?.args.length) fail(location, '循环判断首不接受参数')
        const body = readBlock(loopDepth + 1)
        const end = takeClosing(beforeBody ? '判断循环尾' : '循环判断尾', line)
        if (beforeBody && end.args.length) fail(end.line.location, '判断循环尾不接受参数')
        statements.push({ kind: beforeBody ? 'while' : 'do', condition: entryCondition ?? condition(end.args, end.line), body })
      } else if (name === '到循环尾' || name === '跳出循环') {
        if (!loopDepth) fail(location, `「${name}」只能在循环内使用`)
        if (command?.args.length) fail(location, `「${name}」不接受参数`)
        statements.push({ kind: name === '跳出循环' ? 'break' : 'continue' })
      } else if(command && name==='数组清零' && !callableNames.has(name)){
        const array=arrayVariable(expression(command.args[0]||'',location),location,name)
        if(command.args.length!==1 || array.type==='object')return fail(location,'数组清零需要基本类型数组')
        const one=numberArg(1).value
        const index=addLocal('$zero'+localCount,'int',location)
        const i:NativeValue={kind:'load',source:index}
        const count:NativeValue=array.length?numberArg(array.length).value:{kind:'arrayCount',array}
        statements.push({kind:'store',target:index,value:one},
          {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:count},body:[
            {kind:'storeElement',target:{array,index:i,location},value:zero},
            {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:one}}]})
      } else if(command && name.endsWith('.添加监视键') && command.args.length>2 && objects.get(name.split('.')[0])?.name==='动画框'){
        for(const key of command.args.slice(1)){
          const call=expression(name+' ('+command.args[0]+','+key+')',location)
          const linked=call.kind==='call' && bridgeCall(call,location,undefined,true)
          if(!linked||linked.value.kind!=='runtime')return fail(location,'添加监视键需要按键代码')
          statements.push(linked.value)
        }
      } else if(command && name.endsWith('.销毁物体') && command.args.length>1 && objects.get(name.split('.')[0])?.name==='动画框'){
        for(const arg of command.args){
          const call=expression(name+' ('+arg+')',location)
          const linked=call.kind==='call' && bridgeCall(call,location,undefined,true)
          if(!linked||linked.value.kind!=='runtime')return fail(location,'销毁物体需要物体标识值')
          statements.push(linked.value)
        }
      } else if (name === '连续赋值' && command && !callableNames.has(name)) {
        const [source,...targets]=command.args
        if (!source || !targets.length) fail(location,'连续赋值需要源值和赋值目标')
        const input=scalar(source,location)
        if (input.type==='object') fail(location,'连续赋值暂不支持对象')
        const temp=addLocal('$assign'+localCount,input.type,location)
        if(isManaged(input.type))initializers.push({kind:'store',target:temp,value:zero})
        statements.push({kind:'store',target:temp,value:input.value})
        for (const dest of targets) {
          const expr=expression(dest,location)
          const saved: TypedValue={type:input.type,value:{kind:'load',source:temp}}
          const slot=expr.kind==='ctrlProp' && formVariable(expr.objectName,expr.propertyName)
          if(slot){
            const converted=coerce(saved,slot.type)
            if(converted.type!==slot.type)fail(location,'连续赋值目标类型不匹配「'+dest+'」')
            statements.push({kind:'store',target:slot,value:converted.value})
          }else if(expr.kind==='arrayIdx' && expr.arrayName.endsWith('.可视') && scopeOf(expr.arrayName.slice(0,-3))?.get(expr.arrayName.slice(0,-3))?.menu){
            const id=lowerValue({...expr,arrayName:expr.arrayName.slice(0,-3)},location)
            if(input.type!=='bool')fail(location,'菜单状态需要逻辑型')
            statements.push(invoke(adapters.krnln,10269,[formHandle,id,saved],'int',[8,1,2]))
          } else if (expr.kind==='arrayIdx') {
            const prop=indexedProperty(expr,location)
            if(prop){
              const type=bridgeType(prop.field.type)
              const input=coerce(saved,type)
              if(!prop.field.write || input.type!==type)fail(location,'数组成员属性需要'+prop.field.type)
              statements.push(invoke(prop.library,prop.field.write,[prop.receiver,input],'int',[tag.object,tag[type]]))
              continue
            }
            const target=element(expr,location)
            const converted=coerce(saved,target.array.type)
            if(converted.type!==target.array.type)fail(location,'连续赋值目标类型不匹配「'+dest+'」')
            statements.push({kind:'storeElement',target,value:converted.value})
          } else if(expr.kind==='ctrlProp' && menus.has(expr.objectName) && !scopeOf(expr.objectName) && ['禁止','选中','可视'].includes(expr.propertyName)){
            if(input.type!=='bool')fail(location,'菜单状态需要逻辑型')
            statements.push(invoke(adapters.krnln,expr.propertyName==='可视'?10269:expr.propertyName==='选中'?10223:10225,[menuForms.get(expr.objectName)??formHandle,numberArg(menus.get(expr.objectName)!),saved],'int',[8,1,2]))
          } else if (expr.kind==='ctrlProp' && window && input.type==='text' && (!objects.has(expr.objectName) || isJediText(expr.objectName,expr.propertyName))) {
            const control=controlIndex(window,location,expr.objectName,expr.propertyName)
            statements.push({kind:'setText',control,text:{kind:'managed',value:saved.value}})
          } else if (expr.kind==='ctrlProp' && window && (!objects.has(expr.objectName)||unitField(expr.objectName,expr.propertyName))) {
            const native=unitField(expr.objectName,expr.propertyName)
            if(!native?.field.write)fail(location,'连续赋值目标属性无效「'+dest+'」')
            const type=bridgeType(native.field.type)
            const converted=coerce(saved,type)
            if(converted.type!==type)fail(location,'连续赋值目标属性类型不匹配「'+dest+'」')
            statements.push(invoke(adapters.krnln,native.field.write,[native.unit,converted],'int',[tag.object,tag[type]]))
          } else if (expr.kind==='ctrlProp' && objects.has(expr.objectName)) {
            const obj=objects.get(expr.objectName)!
            const field=obj.library.properties?.find(p=>p.owner===obj.name && p.name===expr.propertyName)
            if (!field?.write) fail(location,'连续赋值目标属性无效「'+dest+'」')
            const converted=coerce(saved,bridgeType(field.type))
            if(converted.type!==bridgeType(field.type)) fail(location,'连续赋值目标属性类型不匹配「'+dest+'」')
            statements.push(invoke(obj.library,field.write,[receiver(expr.objectName,location),converted],'int',[obj.control?8:tag.object,tag[converted.type]]))
          } else {
            const target=variable(dest,location)
            const converted=coerce(saved,target.type)
            if (target.type!==converted.type) fail(location,'连续赋值目标类型不匹配「'+dest+'」')
            statements.push({kind:'store',target,value:converted.value})
          }
        }
      } else if (window && name === '载入' && command && !callableNames.has(name)) {
        const [target, parent, modal] = command.args
        forms[0].usesLoad = true
        if (fn.name === ENTRY_NAME) forms[0].loadsFromEntry = true
        const dynamic=!!scopeOf(target) && objects.get(target)?.name==='窗口'
        if (!dynamic && !forms.some(form => form.name === target)) fail(location, '未知窗口「' + target + '」')
        let ownerHandle:NativeValue|undefined
        if(parent && (parent!==window.name || scopeOf(parent))){
          if(objects.get(parent)?.name==='窗口'){
            ownerHandle=invoke(adapters.krnln,10283,[receiver(parent,location)],'int',[tag.object])
          }else if(!scopeOf(parent)&&forms.some(f=>f.name===parent)){
            ownerHandle={kind:'widget',control:-1,form:parent}
          }else fail(location,'载入的父窗口需要窗口变量或窗口名')
        }
        if (command.args.length > 3) fail(location, '载入最多接受三个参数')
        const wait = modal ? scalar(modal, location) : numberArg(0)
        if (modal && wait.type !== 'bool') fail(location, '载入的等待参数需要逻辑型')
        maxCallArgs = Math.max(maxCallArgs, 2)
        const loadForm=(name:string):NativeStatement=>({kind:'call',name:'$load:'+name,location,ownerHandle,args:[wait,numberArg(Number(!!parent))]})
        if(!dynamic)statements.push(loadForm(target))
        else{
          const ref=receiver(target,location)
          const key=addLocal('$form'+localCount,'int',location)
          statements.push({kind:'store',target:key,value:invoke(adapters.krnln,10290,[ref],'int',[5])})
          for(const [i,form] of forms.entries()){
            const handle:TypedValue={type:'int',value:{kind:'widget',control:-1,form:form.name}}
            statements.push({kind:'if',condition:{kind:'binary',operator:'==',left:{kind:'load',source:key},right:numberArg(i+1).value},
              yes:[loadForm(form.name),invoke(adapters.krnln,10291,[ref,handle],'int',[5,8])],no:[]})
          }
        }
      } else if (name==='暂停' && command && !command.args.length && !callableNames.has(name)){
        statements.push(invoke(adapters.krnln,10294,[],'int',[]))
      } else if (name === '结束' && !command?.args.length && !callableNames.has(name)) {
        statements.push({kind:'runtime',operation:'exitProcess',resultType:'int',args:[]})
      } else if (window && (name === '销毁'||forms.some(f=>name===f.name+'.销毁'&&!scopeOf(f.name))) && !command?.args.length && !callableNames.has(name)) {
        statements.push({ kind: 'runtime', operation: 'closeForm', resultType: 'bool',
          args: [{ type: 'int', value: { kind: 'widget', control: -1,form:forms.find(f=>f!==window&&name===f.name+'.销毁')?.name } }] })
      } else if (name === '检查' && command && !callableNames.has(name)) {
        // Type-check assertions without evaluating expressions with side effects.
        if (command.args.length !== 1 || !command.args[0]) fail(location,'检查需要一个条件','call.count')
        if (scalar(command.args[0],location).type !== 'bool') fail(location,'检查需要逻辑型条件','call.type')
      } else if ((name === '调试输出' || name === '输出调试文本') && command && !callableNames.has(name)) {
        const args = command.args.filter(Boolean)
        const values = args.map((arg):TypedValue=>{
          const slot=scopeOf(arg)?.get(arg)
          if(slot?.length!==undefined&&slot.type!=='object'){
            const array=arrayVariable({kind:'var',name:arg},location,name)
            return {type:'text',value:invoke(adapters.krnln,10293,[{type:'int',value:{kind:'arrayPointer',array}},numberArg(tag[array.type])],'text',[8,1])}
          }
          return scalar(arg,location)
        })
        if (values.some(item => item.type === 'object')) fail(location, '请输出对象成员')
        statements.push({ kind: 'trace', values:values.map(item=>item.type==='bytes'
          ? {type:'text',value:invoke(adapters.krnln,10256,[item],'text',[4])}:item) })
      } else if (name === '置入代码' && !callableNames.has(name) && !dlls.has(name)) {
        const bytes = command?.args.length === 1 && inlineBytes(command.args[0])
        if (!bytes) return fail(location, '置入代码需要非空字节集，每个字节须为 0～255 的整数')
        // Preserve the older timer function ABI, including boxed long returns.
        const timer = legacyTimerBytes(pointerSize === 4 ? 'x86' : 'x64')
        const placeholder = lines.length === 2 && /^\.?返回\s*[(（]\s*0\s*[)）]$/.test(lines[1].text)
        if (position === 1 && (lines.length === 1 || placeholder) && !fn.parameters.length &&
            fn.resultType === 'long' && bytes.join(',') === timer) {
          statements.push({ kind: 'return', value: runtimeValue('timestampCounter', 'long').value })
          position = lines.length
        } else {
          const base = previousRecord && x86RecordBase(previousRecord)
          if (base) preserveX86Ebx = true
          statements.push(base ? { kind: 'inlineBytes', bytes, x86RecordBase: base } : { kind: 'inlineBytes', bytes })
        }
      } else if (name === '返回') {
        const args = command?.args ?? []
        if (!fn.resultType && args.length) fail(location, '无返回值子程序只能使用空返回')
        if ((optionalEvent || ((fn.version===2 || fn.version===3) && fn.resultType && ['int','bool'].includes(fn.resultType))) && !args.length) {
          statements.push({kind:'return',value:defaultResult})
          continue
        }
        if (fn.resultType && (args.length !== 1 || !args[0])) fail(location, '返回需要一个与子程序类型匹配的值')
        if (fn.resultRecord) {
          assignRecord('$return',fn.resultRecord,expression(args[0],location),location,statements)
          statements.push({kind:'return',value:zero})
        } else if (fn.resultObject) {
          const input = lowerValue(expression(args[0],location),location)
          if (input.objectName !== fn.resultObject) fail(location,'返回值需要「'+fn.resultObject+'」')
          statements.push({kind:'return',value:input.value})
        } else statements.push({ kind: 'return', value: fn.resultType ? storedValue(fn, value(args[0], location, fn.resultType, true)) : zero })
      } else {
        const member = /^([\p{L}_][\p{L}0-9_]*)\s*\.\s*([\p{L}_][\p{L}0-9_.]*)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if(member&&member[2]==='事件'&&member[3].trim()!=='0'){
          const menu=rowRecord(member[1])
          const owner=/^(_ycModule\d+_)自定义数据类型\.edt:/.exec(records.get('菜单消息')?.location??'')?.[1]
          const method=records.get('类_编辑框菜单')?.methods?.get('添加子菜单')
          if(menu?.name==='菜单消息'&&menu.procedureFields?.has('事件')&&owner&&method&&
             functions.get(method.name)?.some(f=>f.location.startsWith(owner+'类_编辑框菜单.eyc:')&&
               f.lines.some(line=>line.text.startsWith('__ycEditMenuAdd (New_call, ')))){
            const ref=expression(member[3],location)
            if(ref.kind!=='var'||!ref.name.startsWith('&'))return fail(location,'菜单事件需要工程内子程序地址')
            const callback=visibleFunction(ref.name.slice(1),location)
            const [p]=callback.parameters
            if(callback.instance||callback.form&&callback.form!==fn.form||callback.resultRecord||
               callback.resultType&&callback.resultType!=='int'||callback.parameters.length!==1||
               p.type!=='int'||p.byRef||p.array||p.procedure||p.optional||p.generic||p.recordName)
              return fail(location,'菜单事件需要一个整数型窗口句柄参数')
            const target=variable(member[1]+'.事件',location)
            const action:TypedValue={type:'int',value:{kind:'callback',symbol:callback.symbol}}
            statements.push({kind:'store',target,value:invoke(adapters.krnln,12415,[window?formHandle:numberArg(0),action],'long',[8,8])})
            continue
          }
        }
          if(member && /^lpfn$/i.test(member[2]) && /^&[\p{L}_][\p{L}\d_]*$/u.test(member[3])){
            const structure=rowRecord(member[1])
            if(structure && [...structure.fields.values()].join(',')==='int,int,text,text,int,long,int,int'){
              const target=variable(member[1]+'.'+member[2],location)
              const callback=visibleFunction(member[3].slice(1),location)
              if(callback.parameters.length!==4 || callback.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional) || callback.resultType!=='int')
                fail(location,'目录回调需要四个整数型参数和整数型返回值')
              const owner:TypedValue=callback.form?{type:'int',value:{kind:'widget',control:-1,form:callback.form.name}}:numberArg(0)
              const pointer:TypedValue={type:'int',value:{kind:'callback',symbol:callback.symbol}}
              statements.push({kind:'store',target,value:invoke(adapters.krnln,10818,[owner,pointer],'long',[8,8])})
              continue
            }
          }
        if(member){
          const nested=scopeOf(member[1])?.records.get(member[1])?.nested?.get(member[2])
          if(nested){
            assignRecord(member[1]+'.'+member[2],nested,expression(member[3],location),location,statements)
            continue
          }
        }
        if(member && window && member[2]==='背景音乐' && !scopeOf(member[1]) && forms.some(f=>f.name===member[1])){
          const h:TypedValue={type:'int',value:{kind:'widget',control:-1,form:member[1]===window.name?undefined:member[1]}}
          const data=coerce(scalar(member[3],location),'bytes')
          if(data.type!=='bytes')fail(location,'窗口背景音乐需要字节集')
          statements.push(invoke(adapters.krnln,10284,[h,data],'int',[8,4]))
          continue
        }
        if(member && objects.get(member[1])?.library===adapters.extmenu){
          const key=menuProperties.indexOf(member[2])
          if(key>=0){
            const val=coerce(scalar(member[3],location),key===1?'bytes':key===2?'object':'int')
            if(val.type!==(key===1?'bytes':key===2?'object':'int')||(key===2&&val.objectName!=='字体'))return fail(location,'菜单属性类型错误')
            const owner=menuOwner(member[1],location)
            statements.push(invoke(adapters.krnln,10311,[owner,numberArg(key),val],'int',[8,1,tag[val.type]]))
            continue
          }
        }
        if (member && window && member[2] === '位置') {
          const index = window.controls.findIndex(c => c.name === member[1] && c.className === 'msctls_progress32')
          if (index >= 0) {
            statements.push({ kind: 'setProgress', control: index + 1, value: value(member[3], location, 'int') })
            continue
          }
        }
        if(member && menus.has(member[1]) && !scopeOf(member[1]) && member[2]==='标题'){
          const title=scalar(member[3],location)
          if(title.type!=='text')fail(location,'菜单标题需要文本型')
          statements.push(invoke(adapters.krnln,10258,[menuForms.get(member[1])??formHandle,numberArg(menus.get(member[1])!),title],'int',[8,1,3]))
          continue
        }
        if(member && menus.has(member[1]) && !scopeOf(member[1]) && ['选中','禁止','可视'].includes(member[2])){
          const state=coerce(scalar(member[3],location),'bool')
          if(state.type!=='bool')return fail(location,'菜单状态需要逻辑型')
          statements.push(invoke(adapters.krnln,member[2]==='可视'?10269:member[2]==='选中'?10223:10225,[menuForms.get(member[1])??formHandle,numberArg(menus.get(member[1])!),state],'int',[8,1,2]))
          continue
        }
        if(member && !scopeOf(member[1])){
          const slot=formVariable(member[1],member[2])
          if(slot){
            statements.push({kind:'store',target:slot,value:value(member[3],location,slot.type)})
            continue
          }
        }
        const native = member && unitField(member[1],member[2])
        if (member && native) {
          const type=bridgeType(native.field.type)
          const input=coerce(scalar(member[3],location),type)
          if (!native.field.write || input.type!==type) fail(location,'属性需要'+native.field.type)
          statements.push(invoke(adapters.krnln,native.field.write,[native.unit,input],'int',[tag.object,tag[type]]))
          continue
        }
        if (member && !isJediText(member[1],member[2]) && objects.has(member[1]) && !(objects.get(member[1])?.control && member[2] === '标题')) {
          const obj = objects.get(member[1])!
          if(obj.library===adapters.iext && obj.name==='超级列表框' && member[2]==='表项' && /^\{\s*\}$/.test(member[3].trim())){
            const clear=bridgeCall({kind:'call',name:member[1]+'.全部删除',args:[]},location,undefined,true)
            if(clear?.value.kind!=='runtime')return fail(location,'无法清空超级列表框表项')
            statements.push(clear.value)
            continue
          }
          if (obj.library === adapters.krnln && ['组合框','列表框','选择列表框'].includes(obj.name)
              && member[2] === '列表项目' && /^\{\s*\}$/.test(member[3].trim())) {
            statements.push(invoke(obj.library,10036,[receiver(member[1],location)],'int',[tag.object]))
            continue
          }
          if (obj.library === adapters.evectoraframe && obj.name==='矢量动画框' && member[2]==='动画文件名'){
            const call=expression(member[1]+'.置动画数据 (读入文件 ('+member[3]+'))',location)
            const linked=call.kind==='call'&&bridgeCall(call,location,undefined,true)
            if(!linked||linked.value.kind!=='runtime')return fail(location,'无法载入矢量动画文件')
            statements.push(linked.value)
            continue
          }
          if (obj.library === adapters.htmlview && obj.name === '超文本浏览框' && member[2] === '地址') {
            const call = expression(member[1] + '.跳转 (' + member[3] + ')', location)
            const linked = call.kind === 'call' && bridgeCall(call, location, undefined, true)
            if (!linked || linked.value.kind !== 'runtime') return fail(location, '无法设置浏览地址')
            statements.push(linked.value)
            continue
          }
          if(obj.library===adapters.btdownload&&obj.name==='任务信息'&&['服务器日志','上传下载日志','其它日志'].includes(member[2])){
            const ix=['服务器日志','上传下载日志','其它日志'].indexOf(member[2])
            const target=member[3].trim()
            let handler=numberArg(0)
            if(target!=='0'){
              if(!window||!target.startsWith('&'))return fail(location,'BT 日志需要窗口工程中的子程序地址')
              const cb=visibleFunction(target.slice(1).trim(),location)
              const types=['int int text int int real','int int int int text','int int int int text text'][ix].split(' ')
              if(cb.parameters.length!==types.length||cb.parameters.some((p,i)=>p.type!==types[i]||p.byRef||p.optional||p.array)||cb.resultType!=='bool')
                return fail(location,member[2]+'签名不匹配')
              handler={type:'int',value:{kind:'callback',symbol:cb.symbol}}
            }
            statements.push(invoke(obj.library,20141+ix,[receiver(member[1],location),formHandle,handler],'int',[5,8,8]))
            continue
          }
          if(obj.library.dll==='yc-downlib-v1.dll' && obj.name==='任务参数' && ['日志回调函数','交互回调函数'].includes(member[2])){
            const log=member[2]==='日志回调函数'
            const target=member[3].trim()
            let handler=numberArg(0)
            if(target!=='0'){
              if(!target.startsWith('&'))return fail(location,'下载回调需要子程序地址')
              const cb=visibleFunction(target.slice(1).trim(),location)
              const types=log?['int','text','text','int','int']:['int','int','int','int','int']
              if(cb.parameters.length!==5||cb.parameters.some((p,i)=>p.type!==types[i]||p.byRef||p.optional||p.array)||
                 (log?!!cb.resultType:cb.resultType!=='int'))return fail(location,member[2]+'签名不匹配，需要五个按值参数')
              handler={type:'int',value:{kind:'callback',symbol:cb.symbol}}
            }
            statements.push(invoke(obj.library,log?20041:20042,[receiver(member[1],location),window?formHandle:numberArg(0),handler,numberArg(window?1:0)],'int',[5,8,8,1]))
            continue
          }
          const field = obj.library.properties?.find(p => p.owner === obj.name && p.name === member[2])
          if (!field) return fail(location, '不支持的对象属性「' + member[2] + '」')
          const type = bridgeType(field.type)
          const input = coerce(scalar(member[3], location), type)
          if(window && obj.name==='表格' && field.name==='数据源' && input.type==='text' && input.value.kind==='string'){
            const source=input.value.value
            if(source&&!window.controls.some(c=>c.name===source&&c.adapter?.type==='数据源'))
              return fail(location,'当前窗口没有数据源「'+source+'」')
            const grid:TypedValue=source?receiver(source,location):
              {type:'object',value:invoke(adapters.krnln,10004,[],'object',[])}
            statements.push(invoke(adapters.krnln,10010,[receiver(member[1],location),grid],'int',[5,5]))
            continue
          }
          if(window&&obj.name==='数据源'&&field.name==='数据提供者'&&input.type==='text'){
            const providers=window.controls.filter(c=>['通用提供者','数据库提供者','外部数据提供者'].includes(c.adapter?.type??''))
            if(!providers.length)return fail(location,'当前窗口没有通用提供者')
            const args=providers.flatMap(c=>[{type:'text',value:{kind:'string',value:c.name}} as TypedValue,receiver(c.name,location)])
            statements.push(invoke(adapters.krnln,10342,[receiver(member[1],location),input,numberArg(providers.length),...args],'int',[5,3,1,...providers.flatMap(()=>[3,5])]))
            continue
          }
          if (!field.write) return fail(location, '该属性只读')
          if (input.type !== type || (type === 'object' && input.objectName !== field.type)) return fail(location, '属性需要' + field.type)
          const extra = obj.library === adapters.krnln && field.name === '端口' ? channelHooks(member[1], location) : []
          statements.push(invoke(obj.library, field.write, [receiver(member[1], location), input, ...extra], 'int', [obj.control ? 8 : tag.object, tag[type], ...extra.map(() => tag.int)]))
          continue
        }
        if (member && scopeOf(member[1])) {
          const target = variable(member[1] + '.' + member[2], location)
          statements.push({ kind: 'store', target, value: value(member[3], location, target.type, false, target.integerBytes) })
          if (pointerSize === 4) assignedRecord = member[1]
          continue
        }
        const control = window && lowerControlAssignment(text, location, window, callableNames, arg => lowerValue(arg, location))
        if (control) {
          statements.push(control)
          continue
        }
        const indexed = /^([\p{L}_][\p{L}0-9_.]*\s*\[.+?\](?:\s*\.\s*[\p{L}_][\p{L}0-9_.]*)?)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if (indexed) {
          const left = expression(indexed[1], location)
          if (left.kind !== 'arrayIdx') fail(location, '赋值左侧需要数组元素')
          const byteSlot=scopeOf(left.arrayName)?.get(left.arrayName)
          if(byteSlot?.type==='bytes' && byteSlot.length===undefined && left.indexExprs.length===1){
            const pos=lowerValue(left.indexExprs[0],location)
            const input=coerce(scalar(indexed[2],location),'int')
            if(pos.type!=='int'||input.type!=='int')return fail(location,'字节集赋值需要整数下标和数值')
            statements.push({kind:'store',target:byteSlot,value:invoke(adapters.krnln,10237,[
              {type:'bytes',value:{kind:'load',source:byteSlot}},pos,input],'bytes',[4,1,1])})
            continue
          }
          if(left.innerIndex)fail(location,'暂不支持直接写入三层结构数组，请先取出内层记录')
          const [menuSlot,menuField]=left.arrayName.split('.')
          const owner=rowRecord(menuSlot)
          const field=left.arrayName.slice(menuSlot.length+1)
          const childRow=left.memberIndex&&rowRecord(left.arrayName)
          if(owner?.arrayLength!==undefined&&childRow&&left.memberIndex&&left.memberRoot===field){
            const row={...left,arrayName:menuSlot,memberIndex:undefined,memberRoot:undefined}
            const index=recordIndex(row,owner,location,statements)
            const temp=saveRow(owner,row,location,statements,index)
            const pos=recordIndex({...row,arrayName:temp+'.'+field,indexExprs:[left.memberIndex]},childRow,location,statements)
            const input=saveRow(childRow,expression(indexed[2],location),location,statements)
            for(const key of childRow.fields.keys()){
              const full=field+'.'+key
              const mid=arrayVariable({kind:'var',name:temp+'.'+full},location,'结构成员')
              const out=arrayVariable({kind:'var',name:menuSlot+'.'+full},location,'结构成员')
              statements.push({kind:'storeElement',target:{array:mid,index:pos,location},value:rowValue(input,key,childRow,location).value})
              statements.push({kind:'storeElement',target:{array:out,index,location},value:rowValue(temp,full,owner,location).value})
            }
            continue
          }
          if(owner?.arrayLength!==undefined && owner.lengths.has(field) && left.memberIndex){
            const row={...left,arrayName:menuSlot,memberIndex:undefined}
            const index=recordIndex(row,owner,location,statements)
            const temp=saveRow(owner,row,location,statements,index)
            const target=element({...row,arrayName:temp+'.'+field,indexExprs:[left.memberIndex,...(left.memberDimensions??[])]},location)
            statements.push({kind:'storeElement',target,value:value(indexed[2],location,target.array.type)})
            const array=arrayVariable({kind:'var',name:left.arrayName},location,'结构成员')
            statements.push({kind:'storeElement',target:{array,index,location},value:rowValue(temp,field,owner,location).value})
            continue
          }
          if(owner?.arrayLength!==undefined && owner.lengths.has(field) && !left.memberIndex){
            const literal=expression(indexed[2],location)
            const type=owner.fields.get(field)!
            if(literal.kind==='arrayLit'){
              const count=owner.lengths.get(field)!
              if(count && literal.elementExprs.length!==count)fail(location,'数组成员数与声明不符')
              const target=element(left,location)
              statements.push({kind:'storeElement',target,value:invoke(adapters.krnln,10323,[
                {type:'int',value:literalArray(literal,type,location)},numberArg(tag[type])],'bytes',[8,1])})
              continue
            }
          }
          if(scopeOf(menuSlot)?.get(menuSlot)?.menu && menuField==='标题'){
            const id=lowerValue({...left,arrayName:menuSlot},location)
            const title=scalar(indexed[2],location)
            if(title.type!=='text')fail(location,'菜单标题需要文本型')
            statements.push(invoke(adapters.krnln,10258,[formHandle,id,title],'int',[8,1,3]))
            continue
          }
          if(scopeOf(menuSlot)?.get(menuSlot)?.menu && ['选中','禁止','可视'].includes(menuField)){
            const id=lowerValue({...left,arrayName:menuSlot},location)
            const state=scalar(indexed[2],location)
            if(state.type!=='bool')return fail(location,'菜单状态需要逻辑型')
            statements.push(invoke(adapters.krnln,menuField==='可视'?10269:menuField==='选中'?10223:10225,[formHandle,id,state],'int',[8,1,2]))
            continue
          }
          const rowType=rowRecord(left.arrayName)
          if(rowType?.arrayLength!==undefined){
            const index=recordIndex(left,rowType,location,statements)
            const temp=saveRow(rowType,expression(indexed[2],location),location,statements)
            for(const key of rowType.fields.keys()){
              const array=arrayVariable({kind:'var',name:left.arrayName+'.'+key},location,'结构赋值')
              statements.push({kind:'storeElement',target:{array,index,location},value:rowValue(temp,key,rowType,location).value})
            }
            continue
          }
          const prop=indexedProperty(left,location)
          if(prop){
            const type=bridgeType(prop.field.type)
            const input=coerce(scalar(indexed[2],location),type)
            if(!prop.field.write||input.type!==type||(type==='object'&&input.objectName!==prop.field.type))return fail(location,'数组成员属性需要'+prop.field.type)
            statements.push(invoke(prop.library,prop.field.write,[prop.receiver,input],'int',[tag.object,tag[type]]))
            continue
          }
          const target = element(left, location)
          if(target.array.type==='object' && /(?:^|\.)取标记组件\s*\(/.test(indexed[2])){
            const unit=scalar(indexed[2],location)
            const expected=objects.get(left.arrayName)?.name
            if(unit.objectName!=='窗口'||!expected||!['编辑框','超级按钮','日期框','组合框','列表框','标签','按钮','选择框'].includes(expected))
              fail(location,'取标记组件的目标类型不匹配')
            const result=expected==='组合框'||expected==='列表框'?invoke(adapters.krnln,10305,[unit,numberArg(Number(expected==='组合框'))],'object',[5,1]):unit.value
            statements.push({kind:'storeElement',target,value:result})
          }else statements.push({ kind: 'storeElement', target, value: value(indexed[2], location, target.array.type) })
          continue
        }
        const assignment = /^([\p{L}_][\p{L}0-9_]*)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if (assignment) {
          const record = scopeOf(assignment[1])?.records.get(assignment[1])
          if (record) {
            const source=expression(assignment[2],location)
            let arraySource=source
            if(record.arrayLength!==undefined&&source.kind==='arrayIdx'&&!source.memberIndex){
              const [root,...path]=source.arrayName.split('.')
              const parent=rowRecord(root)
              const child=parent?.nested?.get(path.join('.'))
              if(parent?.arrayLength!==undefined&&child?.arrayLength!==undefined&&child.name===record.name){
                const temp=saveRow(parent,{...source,arrayName:root},location,statements)
                arraySource={kind:'var',name:temp+'.'+path.join('.')}
              }
            }
            if(record.arrayLength!==undefined && arraySource.kind==='var' && rowRecord(arraySource.name)?.name===record.name){
              const from=recordColumns(arraySource,location)
              const to=recordColumns({kind:'var',name:assignment[1]},location)
              if(!from||!to||to.some(c=>c.type==='object'))fail(location,'结构数组赋值需要相同类型的可复制数组')
              to.forEach((column,i)=>statements.push(invoke(adapters.krnln,10104,[
                {type:'int',value:{kind:'arrayPointer',array:column}},
                {type:'int',value:{kind:'arrayPointer',array:from[i]}},numberArg(tag[column.type])],'int',[8,8,1])))
            }else assignRecord(assignment[1],record,source,location,statements)
            continue
          }
          const target = variable(assignment[1], location, true)
          if(target.windowProc && assignment[2].trim().startsWith('&')){
            const rhs=expression(assignment[2],location)
            if(rhs.kind!=='var'||!rhs.name.startsWith('&'))return fail(location,'需要窗口回调地址')
            const cb=visibleFunction(rhs.name.slice(1),location)
            if(cb.resultType!=='int'||cb.parameters.length!==4||cb.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional))
              return fail(location,'窗口回调需要四个整数型参数并返回整数型')
            if(target.windowProc.symbol&&target.windowProc.symbol!==cb.symbol)return fail(location,'窗口回调变量不能绑定多个目标')
            target.windowProc.symbol=cb.symbol
            statements.push({kind:'store',target,value:numberArg(1).value})
            continue
          }
          const callbacks=localCallbacks.get(assignment[1])
          if(callbacks){
            const rhs=expression(assignment[2],location)
            const select=rhs.kind==='call'&&rhs.name==='多项选择'?rhs:undefined
            const options=(select?select.args.slice(1):[rhs]).map(item=>{
              if(item.kind!=='var'||!item.name.startsWith('&'))return fail(location,'子程序指针需要工程内子程序地址')
              const name=item.name.slice(1)
              visibleFunction(name,location)
              if(!callbacks.includes(name))callbacks.push(name)
              return numberArg(callbacks.indexOf(name)+1).value
            })
            if(!options.length||select&&!select.args.length)fail(location,'多项选择需要候选子程序')
            const index=select&&coerce(lowerValue(select.args[0],location),'int')
            if(index&&index.type!=='int')fail(location,'多项选择需要整数型索引')
            statements.push({kind:'store',target,value:index?{kind:'select',index:index.value,options,location}:options[0]})
            continue
          }
          if(target.type==='int'&&target.length===undefined && assignment[2].includes('取缓冲区')){
            const rhs=expression(assignment[2],location)
            const owner=rhs.kind==='call'&&/^([\p{L}_][\p{L}\d_]*)\.取缓冲区$/u.exec(rhs.name)?.[1]
            if(owner && rhs.kind==='call' && objects.get(owner)?.library===adapters.commobj && rhs.args.length<=1){
              const size=rhs.args[0]&&rhs.args[0].kind!=='omitted'?lowerValue(rhs.args[0],location):numberArg(-1)
              if(size.type!=='int')return fail(location,'缓冲区大小需要整数型')
              statements.push({kind:'store',target,value:invoke(adapters.commobj,20003,[receiver(owner,location),size],'int',[5,1])})
              continue
            }
          }
          if (target.length !== undefined) {
            const rhs = expandLiteralMacro(expression(assignment[2], location),location,true)
            if (rhs.kind==='arrayLit') {
              const array={...target,length:target.length}
              const items=literalItems(rhs,target.type,location)
              if (array.length && array.length<items.length) fail(location,'定长数组与常量成员数不同','array.dimension')
              if (!array.length) statements.push({kind:'resize',array,count:numberArg(items.length).value,preserve:zero,location})
              if(array.length && array.length>items.length){
                const cursor=addLocal('$fill'+localCount,'int',location)
                const i:NativeValue={kind:'load',source:cursor}
                statements.push({kind:'store',target:cursor,value:numberArg(items.length+1).value},
                  {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:numberArg(array.length).value},body:[
                    {kind:'storeElement',target:{array,index:i,location},value:zero},
                    {kind:'store',target:cursor,value:{kind:'binary',operator:'+',left:i,right:numberArg(1).value}}]})
              }
              items.forEach((item,i)=>statements.push({kind:'storeElement',target:{array,index:numberArg(i+1).value,location},value:item.value}))
              continue
            }
            const linked = rhs.kind === 'call' && bridgeCall(rhs, location, assignment[1])
            if (!linked || linked.value.kind !== 'runtime') return fail(location, '数组变量需要下标或返回数组的支持库方法')
            statements.push(linked.value)
            continue
          }
          if (target.type === 'object') {
            const expected = objects.get(assignment[1])?.name
            const rhs=expression(assignment[2],location)
            if(window&&expected&&rhs.kind==='var'&&!scopeOf(rhs.name)){
              const widget=objects.get(rhs.name)
              if(widget?.control&&widget.name===expected&&[adapters.cncalendar,adapters.iext,adapters.egrid,adapters.iext2,adapters.codestyleedit].includes(widget.library)){
                statements.push({kind:'store',target,value:invoke(widget.library,20001,[receiver(rhs.name,location)],'object',[8])})
                continue
              }
            }
            // Shared mouse handlers can be bound at runtime without a matching designer name.
            if(window && expected && ['按钮','图形按钮','标签','透明标签','编辑框','选择框','单选框'].includes(expected)
              && rhs.kind==='call' && rhs.name==='取事件组件' && !rhs.args.length && !callableNames.has(rhs.name)
              && /_鼠标[左右]键被(按下|放开)$/.test(fn.name)){
              statements.push({kind:'store',target,value:invoke(adapters.krnln,10265,[],'object',[])})
              continue
            }
            const lookupOwner=rhs.kind==='call' && rhs.name.endsWith('.取标记组件') ? rhs.name.slice(0,-'.取标记组件'.length) : ''
            if(expected && ['超级菜单','画板','图片框','矢量动画框'].includes(expected) && rhs.kind==='call' &&
                (lookupOwner ? objects.get(lookupOwner)?.name==='窗口' : window && rhs.name==='取标记组件' && !callableNames.has(rhs.name)) &&
                rhs.args.length===1){
              const key=coerce(lowerValue(rhs.args[0],location),'int')
              if(key.type!=='int')fail(location,'标记必须是整数型')
              const parent:TypedValue=lookupOwner ? {type:'int',value:invoke(adapters.krnln,10283,[receiver(lookupOwner,location)],'int',[5])} : formHandle
              const mode=expected==='超级菜单'?-1:expected==='矢量动画框'?0:-2
              const unit=invoke(adapters.krnln,10254,[parent,key,numberArg(mode)],'object',[8,1,1])
              if(expected==='矢量动画框'){
                const hwnd:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[{type:'object',value:unit}],'int',[5])}
                statements.push({kind:'store',target,value:invoke(adapters.evectoraframe,20001,[hwnd],'object',[8])})
              }else statements.push({kind:'store',target,value:unit})
              continue
            }
            const input = lowerValue(rhs,location)
            if (rhs.kind === 'call' && input.objectName === '窗口' && expected &&
                ['编辑框','标签','窗口','图形按钮','透明标签','选择框','单选框','超级按钮','组合框','列表框'].includes(expected) &&
                ((window && rhs.name === '取标记组件' && !callableNames.has(rhs.name)) ||
                 (rhs.name.endsWith('.取标记组件') && objects.get(rhs.name.split('.')[0])?.name === '窗口'))) {
              // 核心库返回通用窗口包装，列表类还需要绑定列表操作接口。
              const value = expected === '组合框' || expected === '列表框'
                ? invoke(adapters.krnln,10305,[input,numberArg(Number(expected==='组合框'))],'object',[5,1])
                : input.value
              statements.push({kind:'store',target,value})
              continue
            }
            if(rhs.kind==='call' && rhs.name==='取所找到组件' && input.objectName==='窗口'){
              if(['组合框','列表框'].includes(expected??'')){
                statements.push({kind:'store',target,value:invoke(adapters.krnln,10305,[input,numberArg(Number(expected==='组合框'))],'object',[5,1])})
                continue
              }
              if(['编辑框','标签','图形按钮','透明标签','单选框','选择框','日期框','选择夹'].includes(expected??''))input.objectName=expected
            }
            if (input.type !== 'object' || !expected || input.objectName !== expected) fail(location, '赋值右侧需要「' + expected + '」对象')
            statements.push({ kind: 'store', target, value: input.value })
          } else statements.push({ kind: 'store', target, value: value(assignment[2], location, target.type, false, target.integerBytes) })
        } else if ((identifier.test(name) || name.includes('.')) && text.endsWith(')')) {
          const call = expression(text.replace(/^\./, ''), location)
          if (call.kind !== 'call') fail(location, '此处需要子程序调用')
          if(window && call.name.endsWith('.挂接事件') && call.args.length===1 && call.args[0].kind==='var'){
            const target=call.name.split('.')[0],obj=objects.get(target),unit=call.args[0].name
            if(obj?.library.notifications && objects.get(unit)?.name===obj.name+'事件'){
              statements.push(...comEvents(obj.library,obj.name,receiver(target,location),unit,location))
              continue
            }
          }
          if(call.name==='执行子程序'&&call.args[0]?.kind==='var'&&fn.instance?.procedureFields?.has(call.args[0].name)){
            const source=variable(call.args[0].name,location)
            const handlers=textHandlers()
            if(!handlers.length||call.args.length!==2)fail(location,'需要单文本参数窗口回调')
            const selector=coerce({type:source.type!,value:{kind:'load',source}},'int')
            handlers.forEach((handler,i)=>{
              const run=bindCall(handler.name,call.args.slice(1),location,undefined,handler)
              statements.push({kind:'if',condition:{kind:'binary',operator:'==',left:selector.value,right:numberArg(i+1).value},yes:[run],no:[]})
            })
            continue
          }
          if(call.name==='执行子程序' && libraries.available.has('shellex') && !callableNames.has(call.name) && !dlls.has(call.name) && call.args[0]?.kind==='var' && localCallbacks.has(call.args[0].name)){
            const key=call.args[0].name
            const callbacks=localCallbacks.get(key)!
            if(!callbacks.length)fail(location,'子程序指针尚未绑定')
            const source=variable(key,location)
            callbacks.forEach((name,i)=>{
              const run=bindCall(name,call.args.slice(1),location)
              statements.push({kind:'if',condition:{kind:'binary',operator:'==',left:{kind:'load',source},right:numberArg(i+1).value},yes:[run],no:[]})
            })
            continue
          }
          if ((call.name === '交换变量' || call.name === '强制交换变量') && !callableNames.has(call.name)) {
            const force = call.name === '强制交换变量'
            const [a,b] = call.args
            if (call.args.length !== 2 || a?.kind !== 'var' || b?.kind !== 'var') fail(location,'交换需要两个变量')
            const left = scopeOf(a.name)?.records.get(a.name)
            const right = scopeOf(b.name)?.records.get(b.name)
            function swap(x: NativeSlot, y: NativeSlot) {
              if (x.type !== y.type || x.type === 'object') fail(location,'交换变量类型不兼容')
              const tmp = addLocal('$swap'+localCount,x.type!,location)
              for (const [target,source] of [[tmp,x],[x,y],[y,tmp]]) {
                statements.push({kind:'store',target,value:{kind:'load',source}})
              }
              if (isManaged(x.type)) statements.push({kind:'store',target:tmp,value:zero})
            }
            if (left || right) {
              if (!left || !right || (!force && left.name !== right.name) || left.fields.size !== right.fields.size ||
                [left,right].some(r=>r.arrayLength !== undefined || r.methods || r.refs.size || r.lengths.size))
                fail(location,'交换需要布局相同的标量结构')
              const keys = [...right.fields.keys()]
              ;[...left.fields.keys()].forEach((key,i)=>{
                if (left.widths.get(key) !== right.widths.get(keys[i])) fail(location,'成员宽度不同')
                swap(variable(a.name+'.'+key,location),variable(b.name+'.'+keys[i],location))
              })
            } else {
              const x = variable(a.name,location), y = variable(b.name,location)
              if (force && [x.type,y.type].includes('text') && [x.type,y.type].includes('int')) {
                // Keep ownership in a managed slot. Never truncate or dereference a user-supplied address.
                const [num,str] = x.type === 'int' ? [x,y] : [y,x]
                if (num.storage !== 'local' || num.indirect) fail(location,'暂存文本需要局部整数变量')
                let pair = textTokens.get(num)
                if (!pair) {
                  pair = {payload:addLocal('$payload'+localCount,'text',location),token:addLocal('$token'+localCount,'int',location)}
                  textTokens.set(num,pair)
                  initializers.push({kind:'store',target:pair.token,value:zero})
                }
                statements.push({kind:'if',condition:{kind:'binary',operator:'==',left:{kind:'load',source:num},right:{kind:'load',source:pair.token}},yes:[],no:[{kind:'invalidSwap',location}]})
                swap(str,pair.payload)
                statements.push({kind:'if',condition:{kind:'runtime',operation:'length',resultType:'int',args:[{type:'text',value:{kind:'load',source:pair.payload}}]},
                  yes:[{kind:'store',target:pair.token,value:numberArg(pair.token.slot+1).value}],
                  no:[{kind:'store',target:pair.token,value:zero}]})
                statements.push({kind:'store',target:num,value:{kind:'load',source:pair.token}})
              } else swap(x,y)
            }
            continue
          }
          if(window && call.name==='复制窗口组件' && !callableNames.has(call.name)){
            const [src,dest]=call.args
            if(call.args.length===2&&src?.kind==='ctrlProp'&&dest?.kind==='var'){
              const form=forms.find(f=>f.name===src.objectName)
              const control=form?.controls.find(c=>c.name===src.propertyName)
              const type=control?.adapter?.type??control?.originalType
              if(form&&type&&['客户','数据报'].includes(type)&&objects.get(dest.name)?.name===type){
                const hooks:TypedValue[]=[{type:'int',value:{kind:'widget',control:-1,form:form.name}}]
                for(const event of ['数据到达','客户进入','连接断开']){
                  const handler=functions.get('_'+src.propertyName+'_'+event)?.find(h=>h.form===form)
                  if(handler&&(handler.parameters.length||handler.resultType))fail(location,'网络组件事件需要无参数、无返回值子程序')
                  hooks.push(handler?{type:'int',value:{kind:'callback',symbol:handler.symbol}}:numberArg(0))
                }
                statements.push({kind:'store',target:variable(dest.name,location),value:invoke(adapters.krnln,11991,hooks,'object',[8,8,8,8])})
                continue
              }
            }
            if(call.args.length!==2 || src?.kind!=='var' || (dest?.kind!=='var' && dest?.kind!=='arrayIdx'))fail(location,'复制窗口组件需要源组件和目标变量')
            const index=window.controls.findIndex(c=>c.name===src.name && !!c.className)
            const obj=objects.get(dest.kind==='var'?dest.name:dest.arrayName)
            const control=window.controls[index]
            if(index<0 && obj && ['标签','透明标签','外形框','图形按钮','编辑框','选择框','单选框','超级按钮'].includes(obj.name) && objects.get(src.name)?.name===obj.name && obj.library===adapters.krnln){
              const handle:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[receiver(src.name,location)],'int',[5])}
              const copy=invoke(adapters.krnln,10255,[handle],'object',[8])
              if(dest.kind==='arrayIdx')statements.push({kind:'storeElement',target:element(dest,location),value:copy})
              else statements.push({kind:'store',target:variable(dest.name,location),value:copy})
              continue
            }
            if(index<0&&obj&&['画板','图片框'].includes(obj.name)&&objects.get(src.name)?.name===obj.name){
              const handle:TypedValue={type:'int',value:invoke(adapters.krnln,10022,[receiver(src.name,location)],'int',[5])}
              const copy=invoke(adapters.krnln,10285,[handle],'object',[8])
              if(dest.kind==='arrayIdx')statements.push({kind:'storeElement',target:element(dest,location),value:copy})
              else statements.push({kind:'store',target:variable(dest.name,location),value:copy})
              continue
            }
            if(control?.adapter?.type==='矢量动画框' && obj?.name==='矢量动画框' && !obj.control){
              const unit:TypedValue={type:'object',value:invoke(adapters.krnln,10255,[{type:'int',value:{kind:'widget',control:index+1}}],'object',[8])}
              const handle:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[unit],'int',[5])}
              const copy=invoke(obj.library,20001,[handle],'object',[8])
              if(dest.kind==='arrayIdx')statements.push({kind:'storeElement',target:element(dest,location),value:copy})
              else statements.push({kind:'store',target:variable(dest.name,location),value:copy})
              continue
            }
            const canvas=control?.adapter?.type===obj?.name && ['画板','图片框'].includes(obj?.name??'')
            if(!control || !obj || obj.control || (!canvas && (!['标签','透明标签','外形框','图形按钮','编辑框','选择框','超级按钮','按钮'].includes(obj.name)
              || control.className!==({'编辑框':'EDIT','图形按钮':'BUTTON','选择框':'BUTTON','超级按钮':'BUTTON','按钮':'BUTTON'}[obj.name]??'STATIC'))))fail(location,'复制窗口组件需要同类型的组件变量')
            const copy=invoke(adapters.krnln,canvas?10285:10255,[{type:'int',value:{kind:'widget',control:index+1}}],'object',[8])
            if(dest.kind==='arrayIdx')statements.push({kind:'storeElement',target:element(dest,location),value:copy})
            else statements.push({kind:'store',target:variable(dest.name,location),value:copy})
            continue
          }
          if (window && call.name.endsWith('.获取焦点') && !callableNames.has(call.name)) {
            const focusForm=forms.find(f=>f.name===call.name.slice(0,-5))
            if(focusForm && !call.args.length){
              const h:TypedValue=focusForm===window?formHandle:{type:'int',value:{kind:'widget',control:-1,form:focusForm.name}}
              statements.push(invoke(adapters.krnln,10043,[h],'int',[8]))
              continue
            }
            const unit=asUnit(call.name.slice(0,-5),location)
            if(unit && !call.args.length){
              const h:TypedValue={type:'int',value:invoke(adapters.krnln,10283,[unit],'int',[5])}
              statements.push(invoke(adapters.krnln,10043,[h],'int',[8]))
              continue
            }
            const foreign=foreignControls.get(call.name.slice(0,-5))
            const index = foreign?.index ?? window.controls.findIndex(c => c.name === call.name.slice(0,-5) && c.className)
            if (index >= 0) {
              if (call.args.length) fail(location, '获取焦点不接受参数', 'call.count')
              statements.push(invoke(adapters.krnln,10043,[{type:'int',value:{kind:'widget',control:index+1,form:foreign?.form.name}}],'int',[8]))
              continue
            }
          }
          if (window && call.name.endsWith('.加入文本') && !callableNames.has(call.name)) {
            const owner = call.name.slice(0, -5)
            const foreign=foreignControls.get(owner)
            const edit=foreign?.form.controls[foreign.index].className==='EDIT'?unitField(owner,'内容'):undefined
            if (edit||window.controls.some(c => c.name === owner && c.className === 'EDIT')) {
              const control = edit?0:controlIndex(window, location, owner, '内容')
              if (!call.args.length) fail(location, '加入文本需要文本参数', 'call.count')
              let result: TypedValue = { type: 'text', value: edit?invoke(adapters.krnln,edit.field.read,[edit.unit],'text',[tag.object]):{ kind: 'control', control } }
              for (const arg of call.args) {
                const part = lowerValue(arg, location)
                if (part.type !== 'text') fail(location, '加入文本需要文本参数', 'call.type')
                result = runtimeValue('concat', 'text', result, part)
              }
              if(edit)statements.push(invoke(adapters.krnln,edit.field.write!,[edit.unit,result],'int',[tag.object,tag.text]))
              else statements.push({ kind: 'setText', control, text: { kind: 'managed', value: result.value } })
              continue
            }
          }
          const writeBack: NativeStatement[]=[]
          if(window && call.name==='读入数据' && !callableNames.has(call.name)){
            call.args=call.args.map((arg,index):Expr=>{
              if(!index || arg.kind!=='ctrlProp' || scopeOf(arg.objectName) && !objects.has(arg.objectName))return arg
              const item=lowerValue(arg,location)
              const name='$read'+localCount
              const target=addLocal(name,item.type,location)
              statements.push({kind:'store',target,value:item.value})
              const saved:TypedValue={type:item.type,value:{kind:'load',source:target}}
              const obj=objects.get(arg.objectName)
              const field=obj?.library.properties?.find(p=>p.owner===obj.name && p.name===arg.propertyName)
              if(obj && field?.write){
                writeBack.push(invoke(obj.library,field.write,[receiver(arg.objectName,location),saved],'int',[obj.control?8:tag.object,tag[item.type]]))
              }else if(item.type==='text' && !obj){
                writeBack.push({kind:'setText',control:controlIndex(window,location,arg.objectName,arg.propertyName),text:{kind:'managed',value:saved.value}})
              }else return fail(location,'读入数据需要可写属性')
              return {kind:'var',name}
            })
          }
          const linked = bridgeCall(call, location, undefined, true)
          if (linked && (linked.value.kind === 'runtime' || linked.value.kind === 'call')) {
            statements.push(linked.value.kind==='call'?virtualCalls.get(linked.value)??linked.value:linked.value,...writeBack)
          } else if (!callableNames.has(call.name) && ['插入成员','删除成员', '复制数组', '加入成员', '重定义数组', '清除数组'].includes(call.name)) {
            const [input, ...rest] = call.args
            const first:Expr=input?.kind==='ctrlProp'&&call.name==='重定义数组'&&scopeOf(input.objectName)?.records.has(input.objectName)
              ?{kind:'var',name:input.objectName+'.'+input.propertyName}:input
            if(first?.kind==='arrayIdx'&&!first.innerIndex&&(call.name==='加入成员'||call.name==='删除成员'||(call.name==='清除数组'&&first.memberIndex))){
              const [root,...path]=first.arrayName.split('.')
              const parent=rowRecord(root)
              const prefix=first.memberRoot
              const child=prefix?rowRecord(root+'.'+prefix):parent
              const key=path.join('.').slice(prefix?prefix.length+1:0)
              const clear=call.name==='清除数组'
              const item=rowRecord(first.arrayName)
              if(!parent||!child||!item||!key||(clear?rest.length!==0:!rest.length)||parent.arrayLength===undefined)
                return fail(location,'加入成员需要内层结构数组')
              const row={...first,arrayName:root,memberIndex:undefined,memberRoot:undefined}
              const index=recordIndex(row,parent,location,statements)
              const temp=saveRow(parent,row,location,statements,index)
              const nested={...row,arrayName:temp+'.'+prefix,indexExprs:[first.memberIndex!]}
              const pos=prefix?recordIndex(nested,child,location,statements):index
              const inner=prefix?saveRow(child,nested,location,statements,pos):temp
              const removing=call.name==='删除成员'
              const rows=removing?[]:rest.map(arg=>arg.kind==='arrayIdx'||arg.kind==='call'
                ? {kind:'var' as const,name:saveRow(item,arg,location,statements)}:arg)
              const fields=[...item.fields.keys()]
              const columns=fields.map(field=>arrayVariable({kind:'var',name:inner+'.'+key+'.'+field},location,call.name))
              if(removing)removeMembers(columns,rest,location,statements)
              for(const [fieldIndex,field] of fields.entries()){
                const column=key+'.'+field
                const full=prefix?prefix+'.'+column:column
                const array=columns[fieldIndex]
                const values=rows.map(arg=>{
                  if(arg.kind!=='var'||rowRecord(arg.name)?.name!==item.name||rowRecord(arg.name)?.arrayLength!==undefined)
                    return fail(location,'加入成员需要'+item.name+'变量','call.type')
                  return rowValue(arg.name,field,item,location)
                })
                if(clear)statements.push({kind:'resize',array,preserve:zero,count:zero,location})
                else if(!removing)statements.push({kind:'append',array,values,location})
                const out=arrayVariable({kind:'var',name:root+'.'+full},location,call.name)
                if(prefix){
                  const mid=arrayVariable({kind:'var',name:temp+'.'+full},location,call.name)
                  statements.push({kind:'storeElement',target:{array:mid,index:pos,location},value:rowValue(inner,column,child,location).value})
                }
                statements.push({kind:'storeElement',target:{array:out,index,location},value:rowValue(temp,full,parent,location).value})
              }
              continue
            }
            if(first?.kind==='arrayIdx'&&!first.memberIndex&&['重定义数组','清除数组'].includes(call.name)){
              const [root,...path]=first.arrayName.split('.')
              const record=rowRecord(root), prefix=path.join('.')
              if(record?.arrayLength!==undefined&&prefix){
                const fields=[...record.lengths.keys()].filter(k=>k===prefix||k.startsWith(prefix+'.'))
                if(fields.length){
                  const clear=call.name==='清除数组'
                  if(rest.length!==(clear?0:2))fail(location,call.name+' 参数数量不匹配')
                  const row={...first,arrayName:root}
                  const index=recordIndex(row,record,location,statements)
                  const preserve=addLocal('$preserve'+localCount,'bool',location)
                  const count=addLocal('$count'+localCount,'int',location)
                  const keep=clear||rest[0].kind==='omitted'?{type:'bool',value:zero}:lowerValue(rest[0],location)
                  const size=clear?numberArg(0):lowerValue(rest[1],location)
                  if(keep.type!=='bool'||size.type!=='int')fail(location,'重定义数组需要逻辑型保留标志和整数型成员数')
                  statements.push({kind:'store',target:preserve,value:keep.value},{kind:'store',target:count,value:size.value})
                  const temp=saveRow(record,row,location,statements,index)
                  for(const field of fields){
                    const array=arrayVariable({kind:'var',name:temp+'.'+field},location,call.name)
                    statements.push({kind:'resize',array,preserve:{kind:'load',source:preserve},count:{kind:'load',source:count},location})
                    const dest=arrayVariable({kind:'var',name:root+'.'+field},location,call.name)
                    statements.push({kind:'storeElement',target:{array:dest,index,location},value:rowValue(temp,field,record,location).value})
                  }
                  continue
                }
              }
            }
            const columns = recordColumns(first,location)
            const array = columns?.[0] ?? arrayVariable(first, location, call.name)
            if (array.length && call.name!=='复制数组') fail(location, call.name + '需要动态数组，声明时将成员数设为 0', 'array.fixed')
            if(call.name==='插入成员'){
              if(rest.length!==2)fail(location,'插入成员需要一维数组、位置和单个数据')
              const pos=coerce(lowerValue(rest[0],location),'int')
              const at=addLocal('$pos'+localCount,'int',location)
              statements.push({kind:'store',target:at,value:pos.value})
              const dest=columns&&first.kind==='var'?scopeOf(first.name)?.records.get(first.name):undefined
              const source=columns&&rest[1].kind==='var'?scopeOf(rest[1].name)?.records.get(rest[1].name):undefined
              if(columns&&(!dest||source?.name!==dest.name||source.arrayLength!==undefined))
                fail(location,'插入成员需要与目标结构数组同类型的记录')
              const fields=dest?[...dest.fields.keys()]:[]
              const destinations=columns??[array]
              for(const [fieldIndex,array] of destinations.entries()){
                const item:TypedValue=source&&rest[1].kind==='var'
                  ? {type:array.type,value:{kind:'load' as const,source:variable(rest[1].name+'.'+fields[fieldIndex],location)}}
                  : coerce(lowerValue(rest[1],location),array.type)
                if(pos.type!=='int'||item.type!==array.type||(array.type==='object'&&
                  (first.kind!=='var'||!item.objectName||item.objectName!==objects.get(first.name)?.name)))
                  fail(location,'插入成员的索引或数据类型无效')
                const saved=addLocal('$item'+localCount,array.type,location)
                const idx=addLocal('$move'+localCount,'int',location)
                const i:NativeValue={kind:'load',source:idx},start:NativeValue={kind:'load',source:at}
                const one=numberArg(1).value, prev:NativeValue={kind:'binary',operator:'-',left:i,right:one}
                const size:NativeValue={kind:'binary',operator:'+',left:{kind:'arrayCount',array},right:one}
                if(isManaged(array.type))initializers.push({kind:'store',target:saved,value:zero})
                statements.push({kind:'store',target:saved,value:item.value},
                  {kind:'store',target:idx,value:size},
                  {kind:'if',condition:{kind:'binary',operator:'&&',left:{kind:'binary',operator:'>=',left:start,right:one},right:{kind:'binary',operator:'<=',left:start,right:i}},no:[],yes:[
                    {kind:'resize',array,count:i,preserve:one,location},
                    plainInts(array) ? {kind:'moveInts',direction:'right',dest:array,source:array,to:start,
                      from:{kind:'binary',operator:'-',left:start,right:one},
                      count:{kind:'binary',operator:'-',left:i,right:start}
                    } : {kind:'while',condition:{kind:'binary',operator:'>',left:i,right:start},body:[
                      {kind:'storeElement',target:{array,index:i,location},value:{kind:'element',target:{array,index:prev,location}}},
                      {kind:'store',target:idx,value:prev}]},
                    {kind:'storeElement',target:{array,index:start,location},value:{kind:'load',source:saved}}
                  ]})
              }
              continue
            }
            if(call.name==='复制数组' && first.kind==='var' && !columns && rest.length===1 && rest[0].kind==='call'){
              const source=bridgeCall(rest[0],location,first.name)
              if(source?.value.kind!=='runtime')return fail(location,'复制数组需要返回数组的方法')
              statements.push(source.value)
              continue
            }
            if (call.name === '删除成员') {
              removeMembers(columns??[array],rest,location,statements)
            } else if(call.name==='复制数组'){
              const index = addLocal('$index'+localCount,'int',location)
              const i: NativeValue = {kind:'load',source:index}
              const one: NativeValue = {kind:'literal',value:1}
              const step: NativeStatement = {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:one}}
              const dest = columns ?? [array]
              if (rest.length !== 1) fail(location,'复制数组需要 2 个参数','call.count')
              const src = recordColumns(rest[0],location) ?? [arrayVariable(rest[0],location,call.name)]
              if (src.length !== dest.length || src.some((s,k)=>s.type!==dest[k].type) ||
                  (first.kind==='var' && rest[0].kind==='var' &&
                  scopeOf(first.name)?.records.get(first.name)?.name !== scopeOf(rest[0].name)?.records.get(rest[0].name)?.name))
                fail(location,'复制数组需要相同类型的数组','call.type')
              for (const [k,source] of src.entries()) {
                const count: NativeValue = source.length ? {kind:'literal',value:source.length} : {kind:'arrayCount',array:source}
                if(dest[k].length && dest[k].length!==source.length)fail(location,'复制数组需要等长定长数组','array.dimension')
                if(!dest[k].length)statements.push({kind:'resize',array:dest[k],preserve:one,count,location})
                if(plainInts(source)&&plainInts(dest[k])){
                  statements.push({kind:'moveInts',direction:'copy',dest:dest[k],source,to:zero,from:zero,count})
                  continue
                }
                statements.push(
                  {kind:'store',target:index,value:one},
                  {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:count},body:[
                    {kind:'storeElement',target:{array:dest[k],index:i,location},value:{kind:'element',target:{array:source,index:i,location}}},step]})
              }
            } else if (call.name === '加入成员') {
              if (!rest.length) fail(location, '加入成员至少需要一个要加入的值', 'call.count')
              if (columns && first.kind==='var') {
                const record=scopeOf(first.name)!.records.get(first.name)!
                if(rest.length===1&&rest[0].kind==='var'&&rowRecord(rest[0].name)?.name===record.name){
                  const source=recordColumns(rest[0],location)
                  if(source){
                    appendArrays(columns,source,location,statements)
                    continue
                  }
                }
                const keys=[...record.fields.keys()]
                const rows=rest.map((arg):Expr=>arg.kind==='arrayIdx'||arg.kind==='call'
                  ? {kind:'var',name:saveRow(record,arg,location,statements)} : arg)
                columns.forEach((column,i)=>{
                  const values=rows.map((arg):TypedValue=>{
                    const item=arg.kind==='var'?scopeOf(arg.name)?.records.get(arg.name):undefined
                    if (arg.kind!=='var'||!item||(item.name!==record.name&&item.baseClass!==record.name)||item.arrayLength!==undefined)
                      return fail(location,'加入成员需要'+record.name+'变量','call.type')
                    return rowValue(arg.name,keys[i],record,location)
                  })
                  statements.push({kind:'append',array:column,values,location})
                })
                continue
              }
              let item=rest[0]
              if(item?.kind==='ctrlProp'){
                const field=item.objectName+'.'+item.propertyName
                if(scopeOf(field)?.get(field)?.length!==undefined)item={kind:'var',name:field}
              }
              if(rest.length===1 && item.kind==='call' && !item.args.length && item.name.endsWith('.取所有被选择项目')){
                const key=item.name.split('.')[0]
                if(array.type!=='int'||!['选择列表框','列表框'].includes(objects.get(key)?.name??''))fail(location,'列表框选择项需要整数数组')
                const box=receiver(key,location)
                const index=addLocal('$selectionIndex'+localCount,'int',location)
                const i:NativeValue={kind:'load',source:index}
                const count=invoke(adapters.krnln,10026,[box,numberArg(0)],'int',[tag.object,1])
                const selected=invoke(adapters.krnln,10081,[box,numberArg(0),{type:'int',value:i}],'bool',[tag.object,1,1])
                statements.push({kind:'store',target:index,value:numberArg(0).value},
                  {kind:'while',condition:{kind:'binary',operator:'<',left:i,right:count},body:[
                    {kind:'if',condition:selected,yes:[{kind:'append',array,values:[{type:'int',value:i}],location}],no:[]},
                    {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:numberArg(1).value}}
                  ]})
                continue
              }
              if(rest.length===1 && item.kind==='var' && scopeOf(item.name)?.get(item.name)?.length!==undefined){
                const source=arrayVariable(item,location,call.name)
                appendArrays([array],[source],location,statements)
                continue
              }
              const copyField=first.kind==='var'&&objects.get(first.name)?.name==='字段信息'
              const values = rest.map(arg => {
                const input=coerce(lowerValue(arg,location),array.type)
                if(!copyField)return input
                if(input.type!=='object')return fail(location,'字段信息数组需要字段信息')
                return {type:'object' as const,value:invoke(adapters.krnln,10491,[input],'object',[5])}
              })
              for (const [index, item] of values.entries()) {
                if (item.type !== array.type) fail(location, '加入成员第 ' + (index + 2) + ' 个参数需要' + typeName[array.type], 'call.type')
              }
              statements.push({ kind: 'append', array, values, location })
            } else {
              if (call.name==='重定义数组' && (rest.length===3||rest.length===4) && first.kind==='var') {
                const keep=rest[0].kind==='omitted' ? {type:'bool',value:zero} : lowerValue(rest[0],location)
                const rows=coerce(lowerValue(rest[1],location),'int')
                const cols=coerce(lowerValue(rest[2],location),'int')
                if(keep.type!=='bool'||rows.type!=='int'||cols.type!=='int') fail(location,'重定义数组需要逻辑型保留标志和整数型维度','call.type')
                const width=addLocal('$columns'+localCount,'int',location)
                const keepSlot=addLocal('$keep'+localCount,'bool',location)
                const rowSlot=addLocal('$rows'+localCount,'int',location)
                const depth=rest[3]&&addLocal('$depth'+localCount,'int',location)
                statements.push({kind:'store',target:keepSlot,value:keep.value},
                  {kind:'store',target:rowSlot,value:rows.value},
                  {kind:'store',target:width,value:cols.value})
                let count=runtimeValue('matrixSize','int',{type:'int',value:{kind:'load',source:rowSlot}},{type:'int',value:{kind:'load',source:width}})
                if(depth){
                  const size=coerce(lowerValue(rest[3],location),'int')
                  if(size.type!=='int')return fail(location,'第三维需要整数型')
                  statements.push({kind:'store',target:depth,value:size.value})
                  count=runtimeValue('matrixSize','int',count,{type:'int',value:{kind:'load',source:depth}})
                }
                const size=addLocal('$size'+localCount,'int',location)
                statements.push({kind:'store',target:size,value:count.value})
                const ctor=columns && rowRecord(first.name)?.methods?.get('_初始化')
                const old=ctor?addLocal('$oldCount'+localCount,'int',location):undefined
                if(old)statements.push({kind:'store',target:old,value:zero},
                  {kind:'if',condition:{kind:'load',source:keepSlot},yes:[
                    {kind:'store',target:old,value:{kind:'arrayCount',array:columns![0]}}
                  ],no:[]})
                if(columns)statements.push(...retireRows(first.name,columns[0],location,keepSlot,size))
                for(const column of columns??[array])statements.push({kind:'resize',array:column,width,depth,preserve:{kind:'load',source:keepSlot},location,count:{kind:'load',source:size}})
                if(old&&ctor)statements.push(...constructRows(first.name,ctor.name,{kind:'load',source:size},location,{kind:'load',source:old}))
                continue
              }
              const clear = call.name === '清除数组'
              if (rest.length !== (clear ? 0 : 2)) fail(location, call.name + '需要 ' + (clear ? 1 : 3) + ' 个参数', 'call.count')
              const preserve = clear || rest[0].kind === 'omitted' ? { type: 'bool', value: zero } : lowerValue(rest[0], location)
              const count = clear ? { type: 'int', value: zero } : coerce(lowerValue(rest[1], location),'int')
              if (preserve.type !== 'bool' || count.type !== 'int') fail(location, '重定义数组需要逻辑型保留标志和整数型成员数', 'call.type')
              if (count.value.kind === 'literal' && (count.value.value < 0 || count.value.value > 0xfffffff)) fail(location, '数组成员数超出范围', 'array.dimension')
              if (columns) {
                const keepSlot=addLocal('$keep'+localCount,'bool',location)
                const sizeSlot=addLocal('$size'+localCount,'int',location)
                statements.push({kind:'store',target:keepSlot,value:preserve.value},{kind:'store',target:sizeSlot,value:count.value})
                const ctor=first.kind==='var'?rowRecord(first.name)?.methods?.get('_初始化'):undefined
                const old=ctor&&!clear?addLocal('$oldCount'+localCount,'int',location):undefined
                if(old)statements.push({kind:'store',target:old,value:zero},
                  {kind:'if',condition:{kind:'load',source:keepSlot},yes:[
                    {kind:'store',target:old,value:{kind:'arrayCount',array:columns[0]}}
                  ],no:[]})
                if(first.kind==='var')statements.push(...retireRows(first.name,columns[0],location,keepSlot,sizeSlot))
                for (const column of columns) statements.push({kind:'resize',array:column,preserve:{kind:'load',source:keepSlot},count:{kind:'load',source:sizeSlot},location})
                if(old&&ctor&&first.kind==='var')statements.push(...constructRows(first.name,ctor.name,{kind:'load',source:sizeSlot},location,{kind:'load',source:old}))
              } else if(!clear && first.kind==='var' && ['字段信息','Sqlite字段信息'].includes(objects.get(first.name)?.name??'')){
                const keep=addLocal('$preserve'+localCount,'bool',location)
                const previous=addLocal('$previous'+localCount,'int',location)
                const saved:NativeValue={kind:'load',source:keep}
                statements.push({kind:'store',target:keep,value:preserve.value},
                  {kind:'store',target:previous,value:{kind:'arrayCount',array}},
                  {kind:'resize',array,preserve:saved,count:count.value,location},
                  {kind:'if',condition:saved,yes:[],no:[{kind:'store',target:previous,value:zero}]})
                initializeFields(array,{kind:'load',source:previous},location,statements,first.name)
              } else statements.push({ kind: 'resize', array, preserve: preserve.value, count: count.value, location })
            }
          } else if (!callableNames.has(call.name) && hasRuntimeCommand(call.name, libraries)) {
            const result = lowerValue(call, location)
            if (result.value.kind !== 'runtime') fail(location, '此处需要有副作用的命令')
            statements.push(result.value)
          } else statements.push(bindCall(call.name, call.args, location))
        } else {
          fail(location, '原生编译器暂不支持这条语句')
        }
      }
    }
    return statements
  }

  function condition(args: string[] | undefined, line: SourceLine): NativeValue {
    if (args?.length !== 1 || !args[0]) fail(line.location, '此处需要一个条件表达式')
    const test = coerce(scalar(args[0], line.location),'bool')
    if (isManaged(test.type)) fail(line.location, '条件表达式需要逻辑型或整数型')
    return test.value
  }

  function peekClosing() {
    const line = lines[position]
    const command = line && parseSimpleCall(line.text.replace(/^\./, ''), true)
    return line && command ? { ...command, line } : undefined
  }

  function takeClosing(name: string, opening: SourceLine) {
    const closing = peekClosing()
    if (!closing || closing.name !== name) fail(opening.location, `缺少匹配的「${name}」`)
    position++
    return closing
  }

  function readIf(test: NativeValue, mode: string, end: string, opening: SourceLine, loopDepth: number): NativeStatement {
    const yes = readBlock(loopDepth)
    const branch = peekClosing()
    let no: NativeStatement[] = []
    if (branch?.name === '判断' && mode === '判断开始') {
      position++
      no = [readIf(condition(branch.args, branch.line), mode, end, opening, loopDepth)]
      return { kind: 'if', condition: test, yes, no }
    }
    if (branch?.name === (mode === '判断开始' ? '默认' : '否则')) {
      if (branch.args.length) fail(branch.line.location, `「${branch.name}」不接受参数`)
      position++
      no = readBlock(loopDepth)
    }
    const closing = takeClosing(end, opening)
    if (closing.args.length) fail(closing.line.location, `「${end}」不接受参数`)
    return { kind: 'if', condition: test, yes, no }
  }

  const finalizers:NativeStatement[]=[]
  function destroyRows(key:string,method:string,array:NativeArray,location:string,keep?:NativeSlot,size?:NativeSlot):NativeStatement[]{
    const name='$destroyIndex'+localCount
    const index=addLocal(name,'int',location)
    const limit=addLocal('$retain'+localCount,'int',location)
    const i:NativeValue={kind:'load',source:index}
    const call=bindCall(method,[{kind:'arrayIdx',arrayName:key,indexExprs:[{kind:'var',name}]}],location)
    const result:NativeStatement[]=[
      {kind:'store',target:index,value:{kind:'arrayCount',array}},
      {kind:'store',target:limit,value:zero}
    ]
    if(keep&&size)result.push({kind:'if',condition:{kind:'load',source:keep},
      yes:[{kind:'store',target:limit,value:{kind:'load',source:size}}],no:[]})
    result.push({kind:'while',condition:{kind:'binary',operator:'>',left:i,right:{kind:'load',source:limit}},
      body:[call,{kind:'store',target:index,value:{kind:'binary',operator:'-',left:i,right:numberArg(1).value}}]})
    return result
  }
  function retireRows(key:string,column:NativeArray,location:string,keep:NativeSlot,size:NativeSlot){
    const method=rowRecord(key)?.methods?.get('_销毁')
    if(!method||!functions.get(method.name)?.[0]?.lines.length)return []
    return destroyRows(key,method.name,column,location,keep,size)
  }
  function constructRows(key:string,ctor:string,end:NativeValue,location:string,offset:NativeValue=zero):NativeStatement[]{
    const name='$ctorIndex'+localCount
    const index=addLocal(name,'int',location)
    const i:NativeValue={kind:'load',source:index},one=numberArg(1).value
    const invokeRow=bindCall(ctor,[{kind:'arrayIdx',arrayName:key,indexExprs:[{kind:'var',name}]}],location)
    return [{kind:'store',target:index,value:offset},
      {kind:'while',condition:{kind:'binary',operator:'<',left:i,right:end},body:[
        {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:one}},invokeRow
      ]}]
  }
  let instanceCount=0
  function lifecycle(scope:VariableMap,create:boolean,destroy:boolean){
    for(const [name,record] of scope.records){
      if(!record.methods||name.startsWith('$')||scope===locals&&fn.parameters.some(p=>p.name===name))continue
      const alias='$instance'+instanceCount++
      locals.records.set(alias,record)
      for(const field of record.fields.keys())locals.set(alias+'.'+field,scope.get(name+'.'+field)!)
      if(create&&record.classTag&&record.arrayLength===undefined){
        initializers.push({kind:'store',target:variable(alias+'._ycClassTag',record.location),value:numberArg(record.classTag).value})
      }
      for(const stage of ['_初始化','_销毁']){
        if(stage==='_初始化'?!create:!destroy)continue
        const method=record.methods.get(stage)
        const target=method&&functions.get(method.name)?.[0]
        if(!target?.lines.length)continue
        if(target.resultType||target.parameters.length!==1)fail(target.location,stage+'不能声明参数或返回值')
        if(record.arrayLength!==undefined){
          if(stage==='_销毁'){
            const array=arrayVariable({kind:'var',name:alias+'.'+[...record.fields.keys()][0]},record.location,'类数组')
            finalizers.unshift(...destroyRows(alias,target.name,array,record.location))
            continue
          }
          const size=record.arrayLength||scope.get(name+'.'+[...record.fields.keys()][0])?.initialLength
          if(size)initializers.push(...constructRows(alias,target.name,numberArg(size).value,record.location))
          continue
        }
        const call=bindCall(target.name,[{kind:'var',name:alias}],record.location)
        if(stage==='_初始化')initializers.push(call)
        else finalizers.unshift(call)
      }
    }
  }
  const creating=window?fn.name==='_'+window.name+'_创建完毕':fn.name===ENTRY_NAME
  const destroying=window?fn.name==='_'+window.name+'_被销毁':fn.name===ENTRY_NAME
  if(creating||destroying){
    if(!window||window===forms[0])lifecycle(globals,creating,destroying)
    const scopes=new Set<VariableMap>()
    for(const group of functions.values())for(const owner of group)
      if(!owner.instance&&owner.form===fn.form)scopes.add(owner.assemblyVars)
    for(const scope of scopes)lifecycle(scope,creating,destroying)
  }
  lifecycle(locals,true,true)
  if(window?.menu)registerMenus(window.menu)
  if (window && fn.name === '_' + window.name + '_创建完毕') {
    if(window.backgroundMusic){
      const data:TypedValue={type:'bytes',value:{kind:'string',binary:true,value:window.backgroundMusic.toString('latin1')}}
      initializers.push(invoke(adapters.krnln,10284,[formHandle,data],'int',[8,4]))
    }
    for (const [idx,control] of window.controls.entries()) {
      const surface=control.adapter && adapters[control.adapter.id].surfaces?.[control.adapter.type]
      if(surface && control.adapter){
        const api=adapters[control.adapter.id]
        const widget:TypedValue={type:'int',value:{kind:'widget',control:idx+1}}
        initializers.push(invoke(api,surface,[widget],'int',[8]))
        initializers.push(...comEvents(api,control.adapter.type,widget,control.name,fn.location))
      }
      if(control.className && control.markText){
        const setMark=adapters.krnln.properties!.find(p=>p.owner==='窗口' && p.name==='标记')!
        const unit=invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:idx+1}}],'object',[8])
        initializers.push(invoke(adapters.krnln,setMark.write!,[{type:'object',value:unit},{type:'text',value:{kind:'string',value:control.markText}}],'int',[5,3]))
      }
      if(control.adapter?.type==='树型框'||control.adapter?.type==='超级列表框'){
        const list=control.adapter.type==='超级列表框'
        const events=(list?['开始编辑','结束编辑']:['开始编辑','结束编辑','即将扩展','即将收缩','项目被选择']).map((event):TypedValue=>{
          const cb=functions.get('_'+control.name+'_'+event)?.find(f=>f.form===window||(!f.form&&forms.length===1))
          if(!cb)return numberArg(0)
          const param=cb.parameters[0]
          if(cb.resultType!==(event==='项目被选择'?undefined:'bool')||cb.parameters.length!==1||param.type!=='int'||param.array||param.byRef)
            fail(cb.location,control.name+' 的'+event+(event==='项目被选择'?'事件需要一个整数型选择方式参数':'事件需要一个整数型索引并返回逻辑型'))
          return {type:'int',value:{kind:'callback',symbol:cb.symbol}}
        })
        // 允许用户直接编辑表项时，即使没有声明编辑事件，也要接收并保存 LVN_ENDLABELEDIT。
        if(list||events.some(e=>e.value.kind==='callback'))initializers.push(invoke(adapters.iext,list?20013:20201,[
          {type:'int',value:{kind:'widget',control:idx+1}},formHandle,...events],'int',[8,8,...events.map(()=>8)]))
      }
      if(control.className==='msctls_updown32'){
        const handler=functions.get('_'+control.name+'_调节钮被按下')?.find(f=>f.form===window||(!f.form&&forms.length===1))
        if(handler){
          if(handler.parameters.length!==1||handler.parameters[0].type!=='int'||handler.parameters[0].byRef||handler.parameters[0].array)
            fail(handler.location,'调节钮被按下需要一个整数型参数')
          initializers.push(invoke(adapters.krnln,10334,[formHandle,{type:'int',value:{kind:'widget',control:idx+1}},
            {type:'int',value:{kind:'callback',symbol:handler.symbol}}],'int',[8,8,8]))
        }
      }
      if(control.className) for(const [suffix,msg,count] of [['滚轮被滚动',0x20a,2],['字符输入',0x102,1],['按下某键',0x100,2],['放开某键',0x101,2],['被双击',0x203,3],['鼠标位置被移动',0x200,3],['鼠标左键被按下',0x201,3],['鼠标左键被放开',0x202,3],['鼠标右键被按下',0x204,3],['鼠标右键被放开',0x205,3]] as const){
        if((msg===0x200||msg===0x201||msg===0x202)&&['画板','图片框'].includes(control.adapter?.type??''))continue
        const callback=functions.get('_'+control.name+'_'+suffix)?.find(f=>f.form===window||(!f.form&&forms.length===1))
        if(!callback)continue
        if(callback.parameters.length!==count||callback.parameters.some(p=>p.type!=='int'||p.array||p.byRef)|| (callback.resultType && callback.resultType!==(msg===0x102?'int':'bool')))
          fail(callback.location,'控件输入事件参数类型或数量不匹配')
        initializers.push(invoke(adapters.krnln,10069,[{type:'int',value:{kind:'widget',control:idx+1}},numberArg(msg),
          {type:'int',value:{kind:'callback',symbol:callback.symbol}}],'int',[8,1,8]))
      }
      if(control.progress){
        const {min,max,position}=control.progress
        for(const [key,value] of [['最小位置',min],['最大位置',max],['位置',position]] as const){
          const field=adapters.krnln.properties?.find(p=>p.owner==='进度条'&&p.name===key)
          if(!field?.write)fail(fn.location,'缺少进度条属性 '+key)
          const handle:TypedValue={type:'int',value:{kind:'widget',control:idx+1}}
          const unit:TypedValue={type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
          initializers.push(invoke(adapters.krnln,field!.write!,[unit,numberArg(value)],'int',[tag.object,tag.int]))
        }
      }
      if (control.standard) {
        const {type,settings:s}=control.standard
        const h:TypedValue={type:'int',value:{kind:'widget',control:window.controls.indexOf(control)+1}}
        const slider=type==='滑块条'
        const values=slider ? [s.最小位置??0,s.最大位置??100,s.页改变值??5,s.行改变值??1,s.单位刻度值??1,s.位置??0]
          : [type==='外形框'?1:type==='超级链接框'?2:3,s.背景颜色??-16777216,s.外形??0,s.线型??1,s.线宽??1,
             s.线条颜色??s.文本颜色??(type==='超级链接框'?0xff0000:0),s.填充颜色??s.颜色??-16777216,s.访问后的颜色??0x800080,s.热点颜色??255]
        const args:TypedValue[]=[h,...values.map(v=>numberArg(Number(v)|0))]
        const tags=[8,...values.map(()=>tag.int)]
        if (!slider) {
          const address=s.类型===0 && s.电子信箱地址 ? 'mailto:'+s.电子信箱地址 : String(s.Internet地址??'')
          args.push({type:'text',value:{kind:'string',value:address}})
          tags.push(tag.text)
        }
        initializers.push(invoke(adapters.krnln,slider?10058:10057,args,'int',tags))
      }
      if(control.originalType==='超级菜单'){
        const events=['被点燃','被关闭'].map((event,i):TypedValue=>{
          const cb=functions.get('_'+control.name+'_'+event)?.find(f=>f.form===window||(!f.form&&forms.length===1))
          if(!cb)return numberArg(0)
          if(cb.parameters.length!==1-i||cb.parameters.some(p=>p.type!=='int'||p.array||p.byRef)||cb.resultType)
            fail(cb.location,control.name+' 的'+event+'事件签名不匹配')
          return {type:'int',value:{kind:'callback',symbol:cb.symbol}}
        })
        initializers.push(invoke(adapters.krnln,10310,[formHandle,...events,numberArg(Number(control.markText)||0)],'int',[8,8,8,1]))
      }
      if(control.adapter?.type==='气球提示框' && control.adapter.id==='iext5'){
        const events=['提示框即将弹出','提示框即将隐藏'].map((event,i):TypedValue=>{
          const cb=functions.get('_'+control.name+'_'+event)?.find(f=>f.form===window||(!f.form&&forms.length===1))
          if(!cb)return numberArg(0)
          if(i===1 ? cb.parameters.length||cb.resultType : cb.resultType!=='bool'||cb.parameters.length!==4||
            cb.parameters.some((p,k)=>p.type!==(k===3?'text':'int')||p.array||!!p.byRef!==(k!==0)||p.optional))
            fail(cb.location,control.name+' 的'+event+'事件签名不匹配')
          return {type:'int',value:{kind:'callback',symbol:cb.symbol}}
        })
        initializers.push(invoke(adapters.iext5,20015,[
          {type:'int',value:{kind:'widget',control:idx+1}},formHandle,...events],'int',[8,8,8,8]))
      }
      if(control.adapter?.type==='卷帘式菜单' && control.adapter.id==='iext3'){
        const events=['菜单被改变','项目被选择'].map((event,i):TypedValue=>{
          const cb=functions.get('_'+control.name+'_'+event)?.find(f=>f.form===window||(!f.form&&forms.length===1))
          if(!cb)return numberArg(0)
          if(cb.parameters.length!==i+1||cb.parameters.some(p=>p.type!=='int'||p.array||p.byRef)||cb.resultType)
            fail(cb.location,control.name+' 的'+event+'事件签名不匹配')
          return {type:'int',value:{kind:'callback',symbol:cb.symbol}}
        })
        initializers.push(invoke(adapters.iext3,20012,[
          {type:'int',value:{kind:'widget',control:idx+1}},formHandle,...events,numberArg(0),numberArg(0),numberArg(0)],'int',[8,8,8,8,8,8,8]))
      }
      if(control.adapter?.type==='高级选择夹' && control.adapter.id==='iext3'){
        const events=['将改变子夹','子夹被改变','子夹头被单击','子夹头被点燃','子夹头被右击'].map((event,i):TypedValue=>{
          const cb=functions.get('_'+control.name+'_'+event)?.find(f=>f.form===window||(!f.form&&forms.length===1))
          if(!cb)return numberArg(0)
          if(cb.parameters.length!==(i===1?0:1)||cb.parameters.some(p=>p.type!=='int'||p.array||p.byRef)||(i===0?cb.resultType!=='bool':!!cb.resultType))
            fail(cb.location,control.name+' 的'+event+'事件签名不匹配')
          return {type:'int',value:{kind:'callback',symbol:cb.symbol}}
        })
        initializers.push(invoke(adapters.iext3,20012,[
          {type:'int',value:{kind:'widget',control:idx+1}},formHandle,...events],'int',[8,8,8,8,8,8,8]))
      }
      const initNativeLists = (): void => {
        if (!control.adapter || !control.nativeLists) return
        const library=adapters[control.adapter.id]
        for(const [name,data] of control.nativeLists){
          const field=library.properties?.find(p=>p.name===name&&p.owner===control.adapter?.type)
          if(field?.write)initializers.push(invoke(library,field.write,[
            {type:'int',value:{kind:'widget',control:idx+1}},
            {type:'bytes',value:{kind:'string',binary:true,value:data.toString('latin1')}}
          ],'int',[8,4]))
        }
      }
      const listView = control.adapter?.id === 'iext' && control.adapter.type === '超级列表框'
      if (!listView) initNativeLists()
      if(control.adapter?.id==='iext2'&&control.spriteRotation){
        for(const [name,value] of [['角度',control.spriteRotation.angle],['旋转跟随',Number(control.spriteRotation.follow)]] as const){
          const field=adapters.iext2.properties?.find(p=>p.name===name&&p.owner==='动画物体')
          if(field?.write)initializers.push(invoke(adapters.iext2,field.write,[
            {type:'int',value:{kind:'widget',control:idx+1}},numberArg(value)
          ],'int',[8,name==='角度'?1:2]))
        }
      }
      if (control.buttonImages?.length) {
        initializers.push(invoke(adapters.krnln,10047,[
          {type:'int',value:{kind:'widget',control:window.controls.indexOf(control)+1}},
          {type:'bytes',value:{kind:'string',binary:true,value:control.buttonImages.toString('latin1')}}
        ],'int',[8,tag.bytes]))
      }
      if (control.adapter?.type==='通用对话框' && control.adapter.id==='krnln') {
        initializers.push(invoke(adapters.krnln,10049,[receiver(control.name,fn.location),
          {type:'int',value:{kind:'widget',control:-1}}],'int',[tag.object,8]))
      } else if (control.adapter?.type === '时钟' && control.adapter.id === 'krnln') {
        initializers.push(invoke(adapters.krnln, 10032, [
          receiver(control.name, fn.location), {type:'int',value:{kind:'widget',control:-1}},
          numberArg(window.controls.indexOf(control) + 1)
        ], 'int', [tag.object,8,tag.int]))
      } else if (control.adapter?.id === 'krnln' && ['驱动器框','目录框','文件框'].includes(control.adapter.type)) {
        initializers.push(invoke(adapters.krnln,10201,[receiver(control.name,fn.location),
          {type:'int',value:{kind:'widget',control:idx+1}},numberArg(['驱动器框','目录框','文件框'].indexOf(control.adapter.type))],'int',[tag.object,8,tag.int]))
      } else if (control.adapter?.id === 'krnln' && control.className && !['表格','数据源'].includes(control.adapter.type)) {
        initializers.push(invoke(adapters.krnln,['选择夹','月历','日期框'].includes(control.adapter.type) ? 10087 : ['画板','图片框'].includes(control.adapter.type) ? 10021 : control.adapter.type === '组合框' ? 10041 : 10024,[receiver(control.name,fn.location),{type:'int',value:{kind:'widget',control:window.controls.indexOf(control)+1}}],'int',[tag.object,8]))
      }
      if (!control.librarySettings) continue
      if (control.adapter?.type === '选择夹' && Array.isArray(control.librarySettings.子夹名称)) {
        for (const title of control.librarySettings.子夹名称) {
          initializers.push(invoke(adapters.krnln,10094,[receiver(control.name,fn.location),
            {type:'text',value:{kind:'string',value:String(title)}}],'int',[tag.object,tag.text]))
        }
      }
      const items = control.librarySettings.列表项目
      if (control.adapter?.id === 'krnln' && ['列表框','组合框','选择列表框'].includes(control.adapter.type) && Array.isArray(items)) {
        for (const item of items) {
          initializers.push(invoke(adapters.krnln,10042,[receiver(control.name,fn.location),
            {type:'text',value:{kind:'string',value:String(item)}}],'int',[tag.object,tag.text]))
        }
      }
      for (const field of (adapters[control.adapter!.id].properties ?? []).filter(p => p.owner === control.adapter?.type)) {
        if(field.type==='数据源'||field.name==='数据提供者'||(listView&&field.name==='现行选中项'))continue
        const v = control.librarySettings[field.name]
        if (field.write && field.type === '字节集' && Buffer.isBuffer(v)) {
          initializers.push(invoke(adapters[control.adapter!.id], field.write, [receiver(control.name,fn.location),
            {type:'bytes',value:{kind:'string',binary:true,value:v.toString('latin1')}}],'int',[tag.object,tag.bytes]))
          continue
        }
        if (!field.write || v === undefined || field.type === '双精度小数型' || field.type === '字节集') continue
        const type = bridgeType(field.type)
        if(type==='object' && adapters[control.adapter!.id].surfaces)continue
        const input: TypedValue = type === 'text' ? { type, value: { kind: 'string', value: String(v) } }
          : { type, value: { kind: 'literal', value: Number(v) | 0 } }
        const core = control.adapter!.id === 'krnln'
        const hooks = core && field.name === '端口' ? channelHooks(control.name,fn.location) : []
        initializers.push(invoke(adapters[control.adapter!.id], field.write, [receiver(control.name, fn.location), input,...hooks], 'int', [core ? tag.object : 8, tag[type],...hooks.map(()=>tag.int)]))
      }
      if (listView) {
        const columns = control.librarySettings.列
        const method = adapters.iext.methods.find(m => m.owner === '超级列表框' && m.name === '插入列')
        if (!method) fail(fn.location, '超级列表框缺少插入列方法')
        for (const col of (Array.isArray(columns) ? columns : [])) {
          if (!col || typeof col.title !== 'string') fail(fn.location, '超级列表框列定义无效')
          initializers.push(invoke(adapters.iext, method.op, [
            receiver(control.name,fn.location),numberArg(-1),{type:'text',value:{kind:'string',value:col.title}},
            numberArg(col.width|0),numberArg(col.align|0),numberArg(col.image|0),numberArg(Number(!!col.right))
          ],'int',[8,tag.int,tag.text,tag.int,tag.int,tag.int,tag.bool]))
        }
        // 先建列、图片和表项，选中项索引才有效。最后绑定事件，避免向用户代码报告初始化过程。
        initNativeLists()
        const selected = Number(control.librarySettings.现行选中项)
        if (selected >= 0) {
          const select = control.librarySettings.单一选择
            ? adapters.iext.properties?.find(p=>p.name==='现行选中项'&&p.owner==='超级列表框')?.write
            : adapters.iext.methods.find(m=>m.name==='选择表项'&&m.owner==='超级列表框')?.op
          if (select) initializers.push(invoke(adapters.iext,select,[
            receiver(control.name,fn.location),numberArg(selected|0)
          ],'int',[8,tag.int]))
        }
        const notifications = ['当前表项被改变','表项被激活','表头被单击','表项跟踪','左键单击表项','右键单击表项','检查框状态被改变']
        const handlers = notifications.map((event,i):TypedValue => {
          const callback = functions.get('_'+control.name+'_'+event)?.find(f=>f.form===window||(!f.form&&forms.length===1))
          if (!callback) return numberArg(0)
          const count = [0,0,1,1,0,0,2][i]
          if (callback.resultType || callback.parameters.length !== count || callback.parameters.some(p=>p.type!=='int'||p.byRef||p.array)) {
            fail(callback.location,control.name+' 的'+event+'事件需要'+count+'个整数型参数且无返回值')
          }
          return {type:'int',value:{kind:'callback',symbol:callback.symbol}}
        })
        if (handlers.some(e=>e.value.kind==='callback')) initializers.push(invoke(adapters.iext,20202,[
          {type:'int',value:{kind:'widget',control:idx+1}},formHandle,...handlers
        ],'int',[8,8,...handlers.map(()=>8)]))
      }
    }
    // Bind providers before views regardless of designer order.
    for(const kind of ['数据源','表格','端口']){
      for(const [idx,c] of window.controls.entries()){
        if(c.adapter?.type!==kind||c.adapter.id!=='krnln')continue
        const expected=kind==='数据源'?'通用提供者':'数据源'
        const name=kind==='端口'?undefined:c.librarySettings?.[kind==='数据源'?'数据提供者':'数据源']
        const obj=receiver(c.name,fn.location)
        if(typeof name==='string'&&name){
          if(!window.controls.some(o=>o.name===name&&(o.adapter?.type===expected||kind==='数据源'&&['数据库提供者','外部数据提供者'].includes(o.adapter?.type??''))))fail(fn.location,'找不到绑定的'+expected+'「'+name+'」')
          if(kind==='数据源'){
            const key:TypedValue={type:'text',value:{kind:'string',value:name}}
            initializers.push(invoke(adapters.krnln,10342,[obj,key,numberArg(1),key,receiver(name,fn.location)],'int',[5,3,1,3,5]))
          }else initializers.push(invoke(adapters.krnln,10010,[obj,receiver(name,fn.location)],'int',[tag.object,tag.object]))
        }
        const events = kind === '表格' ? ['内容被改变','光标位置改变','选择行列数改变','行高被改变','列宽被改变','尺寸被扩展']
          : kind === '数据源' ? ['当前记录改变','添加记录','删除记录'] : ['收到信号','数据到达']
        const callbacks = events.map((event,i):TypedValue => {
          const cb=functions.get('_'+c.name+'_'+event)?.find(f=>f.form===window)
          if(!cb)return numberArg(0)
          const count=kind==='表格'?[4,0,0,1,1,0][i]:kind==='端口'?1:0
          if(cb.resultType||cb.parameters.length!==count||cb.parameters.some(p=>p.byRef||p.array||p.type!=='int'))
            return fail(cb.location,kind+'事件「'+event+'」需要'+count+'个整数型参数且无返回值')
          return {type:'int',value:{kind:'callback',symbol:cb.symbol}}
        })
        const setting=(key:string,fallback=0) => {
          const v=c.librarySettings?.[key] ?? fallback
          return numberArg(v==='真'?1:Number(v)|0)
        }
        const widget:TypedValue={type:'int',value:{kind:'widget',control:idx+1}}
        if(kind==='表格'){
          initializers.push(invoke(adapters.krnln,10341,[obj,widget,formHandle,...callbacks],'int',[5,8,8,8,8,8,8,8,8]))
        }else if(kind==='数据源'){
          initializers.push(invoke(adapters.krnln,10481,[obj,widget,formHandle,...callbacks,
            setting('只读'),setting('允许添加',1),setting('允许删除',1)],'int',[5,8,8,8,8,8,1,1,1]))
        }else{
          initializers.push(invoke(adapters.krnln,10482,[obj,formHandle,...callbacks,
            setting('流控制方案'),setting('Rts流控制'),setting('Dtr流控制'),setting('自动启动')],'int',[5,8,8,8,1,1,1,1]))
        }
      }
    }
    for(const [idx,c] of window.controls.entries()){
      if(!c.binding)continue
      const kind=['图片框','编辑框','选择框','日期框'].indexOf(c.originalType??'')
      const control:TypedValue=kind===0?receiver(c.name,fn.location):{type:'int',value:{kind:'widget',control:idx+1}}
      initializers.push(invoke(adapters.krnln,10347,[receiver(c.binding.source,fn.location),
        {type:'text',value:{kind:'string',value:c.binding.column}},numberArg(kind),control],'int',[5,3,1,kind===0?5:8]))
    }
  }
  const body = readBlock(0)
  const unexpected = fn.lines[position]
  if (unexpected) fail(unexpected.location, '没有匹配的流程块开始语句')
  if (!alwaysReturns(body)) {
    const mouseEvent=fn.resultType==='bool' && window?.controls.some(c=>['画板','图片框'].includes(c.adapter?.type??'') && ['鼠标左键被按下','鼠标左键被放开','鼠标位置被移动'].some(e=>fn.name==='_'+c.name+'_'+e))
    const keyEvent=window && fn.resultType==='bool' && ['按下某键','放开某键'].some(e=>fn.name==='_'+window.name+'_'+e || (legacyReferenceTemps && fn.name.startsWith('_') && fn.name.endsWith('_'+e) && fn.parameters.length===2))
    const legacyFallthrough = legacyReferenceTemps && (fn.lines.some(l=>/^返回\s*[(（]/.test(l.text)) ||
      (window && fn.resultType==='int' && fn.name.endsWith('_反馈事件') && fn.parameters.length===2))
    if (fn.resultType && !legacyFallthrough && !optionalEvent && !mouseEvent && !keyEvent) fail(fn.location, '存在没有返回值的执行路径')
    body.push({ kind: 'return', value: defaultResult })
  }
  return {
    debugLayout: layout, name: fn.symbol, location: fn.location, parameters, resultType: fn.resultRecord ? undefined : fn.resultType,
    module: fn.module, version: fn.version, exported: fn.exported, exportName:fn.exportName,
    ...(preserveX86Ebx ? {preserveX86Ebx: true} : {}),
    maxCallArgs, localCount, managedLocals, finalizers, body: [...initializers, ...body],
  }
}

function readConstants(file: string, source: string, constants: Map<string, TypedValue>) {
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line || line.startsWith("'") || /^\.版本\s+[23]$/.test(line)) continue
    const location = file + ':' + (index + 1)
    const match = /^\.(长文本常量|常量)\s+([^,，]+)[,，]\s*("(?:[^"\\]|\\.)*"|“[^”]*”|[^"“，,]*)(?:\s*[,，].*)?$/.exec(line)
      ?? /^\.(常量)\s+([\p{L}_][\p{L}0-9_]*)()$/u.exec(line)
    if (!match) fail(location, '常量声明格式错误')
    const name = match[2].trim(), value = match[3].trim() || (match[1] === '长文本常量' ? '""' : '0')
    if (!identifier.test(name) || constants.has(name)) fail(location, '无效或重复的常量名「' + name + '」')
    const date = parseDateLiteral(value)
    if (date !== undefined) {
      const data = Buffer.alloc(8)
      data.writeDoubleLE(date)
      constants.set(name, { type: 'real', value: { kind: 'string', binary: true, value: data.toString('latin1') } })
    } else if (value.startsWith('"') || value.startsWith('“')) {
      let text = value.slice(1, -1)
      if (match[1] === '长文本常量' && value.startsWith('"')) {
        try { text = JSON.parse(value) } catch { fail(location, '长文本常量转义格式错误') }
      }
      constants.set(name, { type: 'text', value: { kind: 'string', value: text } })
    } else if (value === '真' || value === '假') {
      constants.set(name, { type: 'bool', value: { kind: 'literal', value: Number(value === '真') } })
    } else if (/^[+-]?\d+$/.test(value) && Number(value) >= -2147483648 && Number(value) <= 2147483647) {
      constants.set(name, { type: 'int', value: { kind: 'literal', value: Number(value) } })
    } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))) {
      if (/^[+-]?\d+$/.test(value) && !Number.isSafeInteger(Number(value))) fail(location, '常量超出精确数值范围')
      const data = Buffer.alloc(8)
      data.writeDoubleLE(Number(value))
      constants.set(name, { type: 'real', value: { kind: 'string', binary: true, value: data.toString('latin1') } })
    } else fail(location, '不支持的常量值「' + name + '」')
  }
}

export function lowerSources(sources: Iterable<[string, string]>, requireEntry = true, window?: NativeWindow, resources: ReadonlyMap<string, Buffer> = new Map(), legacyReferenceTemps=false,dllOutput=false,legacyFiles:ReadonlySet<string>=new Set(),legacyByteText=false,points?: Record<string, number[]>,
  { loadedLibraries, pointerSize = 8,staticLink,debug:debugMode }: { staticLink?:boolean;debug?:boolean;loadedLibraries?: readonly string[]; pointerSize?: 4 | 8 } = {}): NativeProgram {
  const dlls = new Map<string, DllCommand>()
  const constants = new Map<string, TypedValue>()
  for (const [name, data] of resources) constants.set(name, { type: 'bytes', value: { kind: 'string', binary: true, value: data.toString('latin1') } })
  const code: [string, string][] = []
  const prepared=prepareSources(sources,{arch:pointerSize===4?'x86':'x64',staticLink,debug:debugMode},problem=>{throw new NativeDiagnosticError(problem)})
  for (const entry of prepared) {
    if (/\.ecs$/i.test(entry[0])) readConstants(entry[0], entry[1], constants)
    else if (/\.ell$/i.test(entry[0])) readDllCommands(entry[0], entry[1], dlls)
    else code.push(entry)
  }
  const { functions, ordered, globals, scopes, staticCount, managedStatics, records, libraries: enabled } = collectDeclarations(code, window,dllOutput)
  // 导入工程（代码页 936）沿用易语言 取文本中间 的边界语义；普通工程保持原有钳制行为。
  const legacyTextPositions = legacyByteText && !dllOutput
  const libraries = bindLibraries(enabled, loadedLibraries, () => {
    const names = referencedCommands(new Map(code))
    for (const name of dlls.keys()) names.delete(name)
    return names
  })
  if(libraries.available.has('ewizard')){
    const categories={
      程序项类型:['程序集','子程序','全局变量','程序集变量','局部变量','子程序参数','数据类型','数据类型成员','DLL命令','DLL命令参数','窗口','窗口组件','常量或资源'],
      程序项属性:['名称','备注','常量或资源值','数据类型','数组类型','静态','参考','可空','公开','收缩','DLL库文件名','DLL库命令名']
    }
    for(const [group,names] of Object.entries(categories))names.forEach((name,i)=>
      constants.set(group+'.'+name,{type:'int',value:{kind:'literal',value:i+1}}))
  }
  const forms = window ? [window, ...window.secondary ?? []] : []
  function ensureWindowInitializer(window:NativeWindow):SourceFunction {
    const name = '_' + window.name + '_创建完毕'
    const existing = functions.get(name)?.find(fn => fn.form === window)
    if (existing) return existing
    const init: SourceFunction = { form:window, name, symbol: name, module: window.name, version: 2, location: window.name,
      assemblyVars: scopes.get(window)!, lines: [], parameters: [], exported: false }
    functions.set(name, [...functions.get(name) ?? [],init])
    ordered.push(init)
    return init
  }
  for (const window of forms) if (window.backgroundMusic || window.menu?.length || window.controls.some(control => ['调节钮被按下','滚轮被滚动','鼠标左键被按下','鼠标左键被放开','鼠标右键被放开','鼠标右键被按下','字符输入','按下某键','放开某键','被双击'].some(suffix=>functions.has('_'+control.name+'_'+suffix)) || (control.adapter && adapters[control.adapter.id]?.surfaces) || control.adapter?.id==='iext3' || control.adapter?.id==='iext5' || control.markText || control.standard || control.progress || control.spriteRotation || control.nativeLists || control.buttonImages?.length || control.adapter?.id === 'krnln' || control.adapter?.type === '超级列表框' || (control.librarySettings && control.adapter && adapters[control.adapter.id]?.external))) {
    ensureWindowInitializer(window)
  }
  for(const form of forms){
    const scopes=[...ordered.filter(f=>f.form===form&&!f.instance).map(f=>f.assemblyVars),...(form===window?[globals]:[])]
    if(!scopes.some(scope=>[...scope.records.values()].some(t=>t.methods)))continue
    for(const event of ['创建完毕','被销毁']){
      const name='_'+form.name+'_'+event
      if(functions.get(name)?.some(f=>f.form===form))continue
      const handler:SourceFunction={form,name,symbol:name,module:form.name,version:2,location:form.name,
        assemblyVars:new VariableMap(),lines:[],parameters:[],exported:false}
      functions.set(name,[...functions.get(name)??[],handler])
      ordered.push(handler)
    }
  }
  if (forms.length > 1) {
    for (const form of forms) form.handlers = new Map()
    for (const fn of ordered) fn.form?.handlers?.set(fn.name,fn.symbol)
  }
  if (requireEntry && !functions.has(ENTRY_NAME)) throw new NativeDiagnosticError({ code: 'entry.missing', message: '工程缺少 ' + ENTRY_NAME })
  if(dllOutput)for(const fn of ordered)if(fn.name==='_临时子程序'&&!fn.exported)fn.lines=[]
  const publicNames = ordered.filter(fn => fn.exported || fn.projectInternal).map(fn => fn.name)
  const visible = new Map<string, Set<string>>()
  for (const fn of ordered) {
    if (!visible.has(fn.module)) visible.set(fn.module, new Set(publicNames))
    visible.get(fn.module)!.add(fn.name)
  }
  // Compile each distinct scalar layout once, so reference parameters keep the
  // actual width and lifetime of the caller's variable.
  // Some imported samples keep private routines as commented-out documentation.
  // Exclude only unused declarations. A live call must still be diagnosed.
  const disabled=(fn:SourceFunction)=>legacyReferenceTemps && (fn.commentedReturn || (!fn.lines.length && !fn.projectInternal)) && !fn.exported &&
    !fn.instance && !fn.name.startsWith('_') && fn.lines.every(l=>l.text.startsWith('.局部变量 ')) &&
    !ordered.some(other=>other.lines.some(l=>l.text.includes(fn.name)))
  // Uninstantiated leaf subclasses cannot be reached in a closed EXE.
  // Keep their metadata for type checking and never strip DLL exports.
  const unusedClasses=new Set<string>()
  if(legacyReferenceTemps && !dllOutput){
    const used=new Set<string>()
    for(const [,source] of code)for(const line of source.split(/\r?\n/)){
      if(/^\.(全局变量|程序集变量|局部变量|参数|成员|子程序|程序集|DLL命令)\s/.test(line))
        used.add(line.split(',')[1]?.trim()??'')
    }
    for(const r of records.values())if(r.baseClass&&!used.has(r.name)){
      unusedClasses.add(r.name)
      // No tag can be instantiated for this class. Do not emit a dispatch
      // branch pointing at a method removed from the output.
      r.classTag=undefined
    }
  }
  const queue = ordered.filter(fn=>!fn.parameters.some(p=>p.generic)&&!disabled(fn)&&!unusedClasses.has(fn.instance?.name??''))
  const variants = new Set<string>()
  const bound = new Set<SourceFunction>()
  function instantiate(target: SourceFunction, types: NativeType[]): string {
    if (!target.parameters.some(p=>p.generic)) return target.symbol
    const symbol = target.symbol+'$'+types.join('_')
    if (!variants.has(symbol)) {
      if (variants.size >= 4096) fail(target.location,'通用型参数组合过多')
      variants.add(symbol)
      bound.add(target)
      queue.push({...target,symbol,parameters:target.parameters.map((p,i)=>({...p,type:types[i]}))})
    }
    return symbol
  }
  let nextStatic=staticCount
  function allocateStatic(slots:number) {
    const first=nextStatic
    nextStatic+=slots
    if (nextStatic>0x1fffffff) fail('静态局部变量','静态存储区超过当前原生后端的寻址范围')
    return first
  }
  const lowered: NativeFunction[]=[]
  const callbackEntries = new Map<string, NonNullable<NativeFunction['callbackEntry']>>()
  const unitMetadata=new Map<NativeWindow,WidgetReference[]>()
  const debug = points
    ? { points, top: { storage: 'static' as const, type: 'text' as const, slot: allocateStatic(2) },
      tick: { storage: 'static' as const, type: 'int' as const, slot: allocateStatic(1) }, limit: { storage: 'static' as const, type: 'text' as const, slot: allocateStatic(2) } } : undefined
  function drain() {
    while (lowered.length<queue.length) {
      const fn = queue[lowered.length]
      lowered.push(lowerFunction(fn,functions,visible.get(fn.module)!,globals,records,libraries,constants,dlls,instantiate,allocateStatic,managedStatics,fn.form ?? window,forms,
        legacyReferenceTemps||legacyFiles.has(fn.location.split(':')[0]),unitMetadata,debug,callbackEntries,pointerSize))
      if(legacyByteText&&!legacyFiles.has(fn.location.split(':')[0]))lowered[lowered.length-1].legacyByteText=true
    }
  }
  drain()
  for (const fn of ordered) {
    if (fn.parameters.some(p=>p.generic) && !bound.has(fn)) {
      instantiate(fn,fn.parameters.map(p=>p.type))
      drain()
    }
  }
  function creationHandler(form:NativeWindow):NativeFunction{
    const init=ensureWindowInitializer(form)
    const index=queue.indexOf(init)
    if(index>=0)return lowered[index]
    form.handlers?.set(init.name,init.symbol)
    if(!visible.has(init.module))visible.set(init.module,new Set(publicNames))
    visible.get(init.module)!.add(init.name)
    queue.push(init)
    const position=queue.length-1
    drain()
    return lowered[position]
  }
  // Only real component queries need the metadata bridge. Register all HWNDs
  // before user code or control initializers can dispatch an event.
  for(const [form,refs] of unitMetadata){
    // Only after lowering all procedures do we know if the entry calls 载入.
    // That entry and its callees have no implicit HWND, even after loading.
    if(form===window&&form.loadsFromEntry)for(const ref of refs)ref.form=form.name
    const register=(control:number,name:string,type:string)=>invoke(adapters.krnln,10340,[
      {type:'int',value:{kind:'widget',control}},
      {type:'text',value:{kind:'string',value:name}},
      {type:'text',value:{kind:'string',value:type}},
    ],'int',[8,3,3])
    const registrations=[register(-1,form.name,'窗口')]
    form.controls.forEach((c,i)=>{
      if(c.className)registrations.push(register(i+1,c.name,c.originalType??c.adapter?.type??''))
    })
    // The implicit main window is already live when the host calls the entry.
    const entry=form===window&&!dllOutput&&!form.loadsFromEntry&&lowered.find(fn=>fn.name===ENTRY_NAME)
    if(entry){
      entry.body.unshift(...registrations)
      if(!form.usesLoad)continue
      // Reloading the main form with an owner may skip the entry. Only repeat
      // registration when the new HWND has not yet received its name.
      const handle:TypedValue={type:'int',value:{kind:'widget',control:-1}}
      const unit:TypedValue={type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])}
      const name:TypedValue={type:'text',value:invoke(adapters.krnln,10263,[unit],'text',[5])}
      const unnamed=runtimeValue('equal','bool',name,{type:'text',value:{kind:'string',value:''}})
      creationHandler(form).body.unshift({kind:'if',condition:unnamed.value,yes:registrations,no:[]})
    }else creationHandler(form).body.unshift(...registrations)
  }
  for (const fn of lowered) {
    const entry = callbackEntries.get(fn.name)
    if (entry) fn.callbackEntry = entry
  }
  if (debug) return {entry:ENTRY_NAME,staticCount:nextStatic,managedStatics,window,functions:lowered,
    ...(legacyTextPositions?{legacyTextPositions:true}:{})}
  optimizeCalls(lowered)
  for (const fn of lowered) optimizeScalarIR(fn)
  for (const fn of lowered) optimizeSSA(fn)
  for (const fn of lowered) optimizeTextLoops(fn)
  return {entry:ENTRY_NAME,staticCount:nextStatic,managedStatics,window,functions:lowered,
    ...(legacyTextPositions?{legacyTextPositions:true}:{})}
}
