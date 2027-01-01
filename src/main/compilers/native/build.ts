import { modulePackage } from './modulePackage'
import { buildTargetFolder, resolveBuildTarget, validateBuildTarget, windowsOutputs } from '../../../shared/buildTargets'
import { getRuntimeEnv, hasRuntimeEnv } from '../../runtimeEnv'
import { adaptLegacyControls } from './legacyControls'
import { buildModuleBundle, buildSourceModule } from './moduleOutput'
import { installedComPackage, type ComPackage } from './comPackage'
import { copyCompatibilityAssets, editorSettingsAssets, stageCompatibilityAssets } from '../../eproject/sourceCompatibility'
import { linkModules } from '../../moduleLinker'
import { referencedCommands } from '../../sourceModule'
import { adapters, withAdapters, type Library } from './bridge'
import { readSdkPackage, type SdkReference } from '../../nativeSdk'
import coreHost from '../../../../resources/native/core-host.json'
import iconv from '../../../../resources/native/iconv.json'
import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseEppFile } from '../project'
import type { CompileMessage, CompileOptions, CompileResult } from '../types'
import { lowerComChains } from './comChains'
import { lowerSources } from './frontend'
import { writePeImage } from './pe'
import { legacyDatabase } from './sqliteAbi'
import { isRuntimeObject } from './runtimeObject'
import { builtinAdapters, lowerNativeIntrinsics } from './nativeIntrinsics'
import { encodeI386 } from './i386'
import debugHashes from '../../../../resources/native/debug-view.json'
import hashes32 from '../../../../resources/native/x86/hashes.json'
import { encodeX64 } from './x64'
import { readNativeWindow } from './windowModel'
import { matchEditorFiles } from '../sourceSnapshot'
import { getDiagnostic, NativeDiagnosticError } from './diagnostic'
import { LEGACY_WINDOW_UI_PROVIDER } from '../../../shared/plugin/windowUiProviders'

// 独立 ycc0 单文件内嵌适配库，IDE 从随包资源读取同一份文件。
declare const __YCC_LIBS__: Record<string, string>
export interface NativeBuildOptions extends CompileOptions {
  projectFile?: string
  checkOnly?: boolean
  sdkLibraries?: SdkReference[]
  /** IDE 本次编译可用的 Windows 支持库。独立命令行不读取 IDE 个人设置。 */
  loadedLibraries?: readonly string[]
}

type SourceLibrary = { text: string; names: string[] }

export function buildNativeProject(
  options: NativeBuildOptions,
  editorFiles?: Map<string, string>,
  emit?: (message: CompileMessage) => void,
): CompileResult & { error?: string } {
  const started = Date.now()
  const extra: Record<string, Library> = builtinAdapters()
  let com:ComPackage|undefined
  const binaries = new Map<string, Buffer>()
  const sourceLibraries = new Map<string, SourceLibrary>()
  try {
    com=installedComPackage(options.projectDir,options.projectFile,options.arch)
    if(com)Object.assign(extra,com.libraries)
    for (const ref of options.sdkLibraries ?? []) {
      const pkg = readSdkPackage(ref.directory)
      if (ref.fingerprint && ref.fingerprint !== pkg.fingerprint) throw new Error(pkg.id + ' 清单已改变，请重新加载支持库')
      if (Object.prototype.hasOwnProperty.call(extra, pkg.id)) throw new Error('重复的第三方支持库 ' + pkg.id)
      if (pkg.sourceText !== undefined) {
        sourceLibraries.set(pkg.id, { text: pkg.sourceText, names: pkg.adapter.methods.map(m => m.name) })
      }
      // The frontend resolves source commands as ordinary functions. Register
      // only the library ID here to avoid creating a second native DLL binding.
      extra[pkg.id] = pkg.sourceText === undefined ? pkg.adapter : { ...pkg.adapter, methods: [] }
      for(const [arch,bytes] of Object.entries(pkg.targets))binaries.set(arch+'/'+pkg.adapter.dll,bytes!)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { success: false, outputFile: '', errorCount: 1, warningCount: 0, elapsedMs: Date.now() - started,
      error: message, diagnostics: [getDiagnostic(error, new Map())] }
  }
  return withAdapters(extra, () => buildWithAdapters(options, editorFiles, emit, binaries, sourceLibraries, started, com))
}

type OutputStep = '创建输出目录' | '读取运行库' | '写入临时文件' | '保存编译结果'

function outputError(error: unknown, step: OutputStep, target: string): never {
  const code = (error as NodeJS.ErrnoException)?.code
  const saving = step === '保存编译结果'
  let hint: string
  switch (code) {
    case 'EPERM':
    case 'EACCES':
      if (saving) {
        hint = '请先停止上次运行，或关闭占用此文件的程序，再重新编译。\n若仍失败，请检查输出目录的写入权限和安全软件的拦截记录。'
      } else {
        hint = step === '读取运行库' ? '请检查运行库的读取权限。' : '请检查输出目录的写入权限。'
      }
      break
    case 'EBUSY':
    case 'ETXTBSY':
      hint = '文件正被占用。请关闭使用该文件的程序后重新编译。'
      break
    case 'ENOENT':
      hint = saving
        ? '找不到临时文件或输出目录。请确认目录仍然存在，并查看安全软件的隔离记录。'
        : '找不到输出目录，请检查工程路径。'
      break
    case 'ENOSPC':
    case 'EDQUOT':
      hint = '可用磁盘空间或配额不足。请释放空间后重新编译。'
      break
    case 'EROFS':
      hint = '输出目录位于只读磁盘上。请将工程移至可写位置后重新编译。'
      break
    case 'ENOTDIR':
    case 'EISDIR':
    case 'EEXIST':
      hint = '文件与目录名称冲突。请检查输出路径中是否有同名文件或文件夹。'
      break
    default:
      throw error
  }
  throw new NativeDiagnosticError({
    code: 'output.failed',
    message: `${step}失败：${basename(target)}（${code}）\n${hint}\n路径：${target}`,
  })
}

function ensureOutputDirectory(directory: string) {
  try {
    mkdirSync(directory, { recursive: true })
  } catch (error) {
    outputError(error, '创建输出目录', directory)
  }
}

function writeImage(outputFile: string, image: Buffer, temporaryFile = outputFile + '.' + randomUUID() + '.tmp') {
  let step: OutputStep = '写入临时文件'
  try {
    writeFileSync(temporaryFile, image, { flag: 'wx' })
    step = '保存编译结果'
    renameSync(temporaryFile, outputFile)
  } catch (error) {
    // 清理失败不应覆盖原始错误。独占创建失败时，不能删除已有文件。
    const reason = error as NodeJS.ErrnoException
    if (step === '保存编译结果' || (reason.syscall !== 'open' && reason.code !== 'EEXIST')) {
      try { rmSync(temporaryFile, { force: true }) } catch { /* 保留首次失败原因 */ }
    }
    outputError(error, step, outputFile)
  }
}

function buildWithAdapters(
  options: NativeBuildOptions, editorFiles: Map<string, string> | undefined,
  emit: ((message: CompileMessage) => void) | undefined, binaries: Map<string, Buffer>, sourceLibraries: Map<string, SourceLibrary>, started: number, com?:ComPackage,
): CompileResult & { error?: string } {
  const sources = new Map<string, string>()
  try {
    const points = options.mode === 'run' && (options.debug || Object.values(options.breakpoints ?? {}).some(p => p.length)) ? options.breakpoints ?? {} : undefined
    if (options.previewWindow) throw new Error('自研原生编译器暂不支持窗口预览')

    const projectFile = options.projectFile ?? readdirSync(options.projectDir).find(name => name.toLowerCase().endsWith('.epp'))
    if (projectFile && (basename(projectFile) !== projectFile || !/\.epp$/i.test(projectFile))) {
      throw new Error('需要工程目录中的 .epp 文件')
    }
    const project = projectFile && parseEppFile(join(options.projectDir, projectFile))
    if (!projectFile || !project) throw new Error('项目目录中找不到可读取的 .epp 文件')
    if (options.target !== undefined) {
      const error = validateBuildTarget(options.target, project.platform, options.arch)
      if (error) throw Error(error)
      if (options.mode === 'run') throw Error('指定类型和静态编译不能用于运行')
    }
    const moduleProject = project.outputType === 'Module'
    const moduleTest = project.moduleTest || '模块测试.eyc'
    if (moduleProject && options.mode === 'run') project.outputType='Console'
    if (moduleProject && options.target?.staticLink) throw Error('yc 模块请使用普通编译，静态链接由引用工程决定')
    const choice = options.target && resolveBuildTarget(options.target, project.outputType)
    if (choice?.packageModule && !moduleProject) throw Error('分发包需要 yc 模块工程')
    if (choice) project.outputType = choice.outputType
    const moduleOutput = project.outputType === 'Module'
    if (moduleOutput && options.mode === 'run') throw Error('yc 模块不能直接运行，请编译后在其他工程中引用')
    const dllOutput = project.outputType === 'DynamicLibrary'
    if(dllOutput&&options.mode==='run')throw Error('动态链接库不能直接运行，请编译后通过宿主程序调用')
    const hasForms = project.files.some(f=>f.type==='EFW')
    const isWindow = choice && options.target?.outputType !== 'Project' ? !moduleOutput && hasForms : project.outputType === 'WindowsApp' || (dllOutput && hasForms)
    if (!choice && !moduleOutput && !dllOutput && !isWindow && !['WindowsConsole', 'Console'].includes(project.outputType)) {
      throw new Error('自研原生编译器当前仅支持 Windows x86/x64 控制台、Win32 窗口和 DLL 工程')
    }
    if (isWindow && project.uiProvider !== LEGACY_WINDOW_UI_PROVIDER) {
      throw new Error('自研原生窗口后端当前仅支持 Win32 窗口提供者')
    }

    const targetParts = project.platform.toLowerCase().split('-')
    const platform = targetParts[0]
    const legacyArch = ['x86', 'x64', 'arm64'].includes(platform) ? platform : undefined
    const target = legacyArch ? 'windows' : platform
    const arch = options.arch?.toLowerCase() || targetParts[1] || legacyArch || 'x64'
    if (!['win32', 'windows'].includes(target) || !['x86','x64'].includes(arch)) {
      throw new Error('自研原生编译器当前仅支持 Windows x86/x64 目标')
    }

    const directory = join(options.projectDir, 'build', 'native', 'windows-'+arch, choice ? buildTargetFolder(choice) : '')
    const baseName = projectFile.slice(0, -extname(projectFile).length)
    if (choice) emit?.({type:'info',text:(choice.staticLink?'静态编译':'编译')+'为 '+windowsOutputs.find(o=>o.type===choice.outputType)!.label+' · '+arch})
    else emit?.({ type: 'info', text: '正在使用 ycIDE 自研原生编译器构建 Windows '+arch+' 程序…' })
    const singleFile = !!choice?.staticLink && !moduleOutput
    if (singleFile && com?.assets.size) throw Error('静态编译无法合并 COM 外部文件：' + [...com.assets.keys()].join('、'))
    stageCompatibilityAssets(options.projectDir, undefined, options.modulesEnabled, arch, singleFile)
    const buffers = matchEditorFiles(project, editorFiles)
    function readProjectFile(fileName: string): string {
      const sourcePath = resolve(options.projectDir, fileName)
      const localPath = relative(options.projectDir, sourcePath)
      if (localPath === '..' || localPath.startsWith('..' + sep) || isAbsolute(localPath)) {
        throw new Error(`源码文件必须位于工程目录内：${fileName}`)
      }
      return buffers.get(fileName) ?? readFileSync(sourcePath, 'utf8')
    }
    const forms: string[] = []
    const resources = new Map<string, Buffer>()
    for (const { type, fileName } of project.files) {
      if (moduleProject && moduleOutput && fileName === moduleTest) continue
      if (((type === 'EYC' || type === 'ECC') && /\.(eyc|ecc)$/i.test(fileName)) || (type === 'EGV' && /\.egv$/i.test(fileName)) ||
          (type === 'ELL' && /\.ell$/i.test(fileName)) || (type === 'ECS' && /\.ecs$/i.test(fileName)) || (type === 'EDT' && /\.edt$/i.test(fileName))) {
        if (sources.has(fileName)) throw new Error('工程重复引用源码「' + fileName + '」')
        sources.set(fileName, readProjectFile(fileName))
      } else if (type === 'ERC' && /\.erc$/i.test(fileName)) {
        // Import report, not executable source.
        continue
      } else if (type === 'RES' && /^资源_[^/\\]+\.bin$/i.test(fileName)) {
        const name = fileName.slice(3, -4)
        if (resources.has(name)) throw new Error('重复资源名「' + name + '」')
        resources.set(name, readFileSync(resolve(options.projectDir, fileName)))
      } else if (isWindow && type === 'EFW') forms.push(fileName)
      else throw new Error(`自研原生编译器暂不支持工程文件「${fileName}」（${type}）`)
    }
    if (moduleProject && options.mode==='run' && !sources.has(moduleTest) && ![...sources.values()].some(text=>/^\.子程序\s+_启动子程序(?:[,，\s]|$)/m.test(text))) throw Error('请新建模块测试.eyc 并添加 _启动子程序，模块测试文件不会随模块发布')
    if (isWindow && !forms.length) throw new Error('窗口工程缺少 .efw 窗口文件')
    const windows = forms.map(file => readNativeWindow(file, readProjectFile(file)))
    const jet=adapters['ycjet.npk']
    if(jet){
      const usesAccess=windows.some(w=>w.controls.some(c=>c.adapter?.id.endsWith('.npk'))) && [...sources.values()].some(text=>/^[^'\n]*\.连接Access\s*\(/m.test(text))
      if(usesAccess)for(const [file,text] of sources){
        if(file.endsWith('.eyc'))sources.set(file,text.replace(/^(\.(?:局部变量|参数|程序集变量)\s+[^,\n]+,\s*)(记录集|数据库连接)(?=,|\s*$)/gm,'$1COM$2'))
      }
      for(const w of windows)for(const c of w.controls){
        if(c.adapter?.id==='edb' && ['记录集','数据库连接'].includes(c.adapter.type) && usesAccess){
          c.adapter={...c.adapter,id:'ycjet.npk',type:'COM'+c.adapter.type,dll:jet.dll}
        }
        if(c.adapter?.type==='外部数据库' && [...sources.values()].some(text=>text.includes(c.name+'.打开MDB数据库'))){
          c.adapter={...c.adapter,id:'ycjet.npk',type:'COM外部数据库',dll:jet.dll}
        }
      }
    }
    const window = windows.find(w => w.name === '_启动窗口') ?? windows[0]
    if (windows.length > 1) {
      if (new Set(windows.map(w => w.name)).size !== windows.length) throw new Error('工程存在重复窗口名')
      const bindings = windows.map(w => w.sourceFile?.toLowerCase()).filter(Boolean)
      if (new Set(bindings).size !== bindings.length) throw new Error('多个窗口绑定到了同一程序集文件')
      window.secondary = windows.filter(w => w !== window)
    }
    // check 也完成镜像布局和引用修正，避免检查通过后在 PE 写出阶段才遇到寻址错误。
    const legacyFiles=new Set<string>()
    const own = new Set([...sources.keys(), ...Array.from(resources.keys(),key=>'资源_'+key+'.bin')])
    if (project.modules?.length) {
      if (!options.modulesEnabled && project.modules.some(ref=>!/[.](yec|ycm)$/i.test(ref))) throw Error('工程引用了模块，请启用模块引用表插件')
      linkModules(options.projectDir, project.modules, sources,resources,legacyFiles,arch)
    }
    if (moduleOutput) {
      const settings=project.moduleOptions
      const format=choice?.moduleFormat ?? settings?.format ?? (moduleProject ? 'yec' : 'ycm')
      if(!['yec','ycm','both'].includes(format)) throw Error('无效的模块输出格式')
      const metadata={name:project.projectName || baseName, version:settings?.version || '1.0.0',
        author:settings?.author ?? '',description:settings?.description ?? ''}
      const formats: ('yec'|'ycm')[] = format==='both'?['yec','ycm']:[format]
      const outputs=formats.map(ext=>({file:join(directory,baseName+'.'+ext),
        ...(moduleProject ? buildModuleBundle(sources,resources,own,ext,metadata,arch,project.modules??[])
          : buildSourceModule(sources,ext,metadata,arch))}))
      const limits=outputs.flatMap(output=>'limits' in output && Array.isArray(output.limits)?output.limits:[])
      for(const text of limits) emit?.({type:'warning',text:'模块仅适用于已通过校验的架构。'+text})
      const artifacts=choice?.packageModule?outputs.map(item=>({
        file:item.file+'.zip',image:modulePackage(item.file,item.image),count:item.count
      })):outputs
      const outputFile=artifacts[0].file
      if (!options.checkOnly) {
        ensureOutputDirectory(directory)
        for(const item of artifacts){
          writeImage(item.file,item.image)
          emit?.({type:'success',text:'已导出 '+item.count+' 个公开子程序：'+item.file})
        }
      }
      return {success:true,outputFiles:options.checkOnly?[]:artifacts.map(a=>a.file),outputFile:options.checkOnly?'':outputFile,errorCount:0,warningCount:limits.length,elapsedMs:Date.now()-started}
    }
    if (sourceLibraries.size) {
      const requested = new Set<string>()
      for (const [file, text] of sources) if (/\.eyc$/i.test(file)) {
        for (const match of text.matchAll(/^\s*\.支持库[ \t]+([\w-]+)[ \t]*(?:'[^\n]*)?\r?$/gmi)) requested.add(match[1].toLowerCase())
      }
      const used = options.loadedLibraries?.length ? referencedCommands(sources) : undefined
      for (const [id, { text, names }] of sourceLibraries) {
        if (!requested.has(id) && !(used && options.loadedLibraries?.includes(id) && names.some(name => used.has(name)))) continue
        const file = '$yclib_' + id + '.eyc'
        if (sources.has(file)) throw Error('工程与支持库文件同名 ' + file)
        sources.set(file, text)
      }
    }
    if(window&&project.startFromEntry){window.usesLoad=true;window.loadsFromEntry=true}
    if(com?.assets.size && com.libraries['gregn45.npk']){
      // Legacy demos expect a specific installation layout. Redirect only their
      // bundled Data/Reports paths to the private copies in the output folder.
      for(const [file,text] of sources)if(file.endsWith('.eyc')){
        sources.set(file,text.replace(/(?:[A-Z]:\\Program Files\\Grid\+\+Report [\d.]+\\Samples\\|(?:\.\.\\){1,2})(?=(?:reports|data)\\)/gi,'.\\'))
      }
    }
    if(jet)
      lowerComChains(sources,Object.values(adapters).filter(lib=>lib.surfaces),windows)
    const settings = editorSettingsAssets(options.projectDir, sources.values())
    if (singleFile && settings.length) throw Error('静态编译需要外部配置文件：' + settings.join('、') + '，请使用普通编译')
    if(project.legacyReferenceTemps && isWindow && !singleFile)adaptLegacyControls(sources)
    const ir = lowerSources(sources, !dllOutput&&(!isWindow||!!project.startFromEntry), window, resources,
      project.legacyReferenceTemps, dllOutput, legacyFiles, project.legacyByteText, points,
      { staticLink:singleFile, debug:!!points, loadedLibraries: options.loadedLibraries, pointerSize: arch === 'x86' ? 4 : 8 })
    const runtimes = new Map<string, Buffer>()
    const roots = [resolve(__dirname, '../../../../resources/native'), resolve(__dirname, '../../resources/native')]
    // Electron 按块打包后 __dirname 指向 out/main/chunks，worker 也可能没有 resourcesPath。
    if (hasRuntimeEnv()) {
      const { isPackaged, appPath } = getRuntimeEnv()
      roots.unshift(isPackaged
        ? join(process.resourcesPath || resolve(process.execPath, '../resources'), 'native')
        : join(appPath, 'resources', 'native'))
    } else if (process.resourcesPath) roots.unshift(join(process.resourcesPath, 'native'))
    const linked=lowerNativeIntrinsics(ir,undefined,singleFile,arch==='x86')
    const pe32=arch==='x86'
    const encode=()=>pe32 ? encodeI386(ir,dllOutput,options.projectDir) : encodeX64(ir,dllOutput,options.projectDir)
    let program=encode()
    if (program.imports.some(item => item.dll === 'yc-debug-v1.dll')) {
      const file = roots.map(root => join(root, pe32 ? 'x86' : '', 'yc-debug-v1.dll')).find(existsSync)
      if (!file) throw Error('缺少自研调试运行库 yc-debug-v1.dll')
      const bytes = readFileSync(file)
      if (createHash('sha256').update(bytes).digest('hex') !== debugHashes[pe32 ? 'x86' : 'x64']) throw Error('调试运行库校验失败')
      runtimes.set('yc-debug-v1.dll', bytes)
    }
    const objects=new Map<string,Buffer>()
    for (const { dll, sha256 } of [{ dll: 'yc-iconv-v1.dll', ...iconv }, ...Object.values(adapters), coreHost]) {
      if(singleFile&&dll===coreHost.dll)continue
      const dependency = dll === coreHost.dll ? adapters.krnln.dll : dll
      if (!program.imports.some(entry => entry.dll === dependency || (dll===coreHost.dll&&entry.dll===adapters.dp1.dll))) continue
      if(com && dll==='yc-com-v1.dll'){
        for(const [name,data] of com.files)if(name!==dll||!pe32)runtimes.set(name,data)
        if(!pe32)continue
      }
      if(binaries.has('x86/'+dll)||binaries.has('x64/'+dll)){
        const external=binaries.get(arch+'/'+dll)
        if(!external)throw Error('第三方支持库未提供 '+arch+' 实现 '+dll)
        runtimes.set(dll,external)
        continue
      }
      if(pe32&&dll!==coreHost.dll){
        const hash=(hashes32 as Record<string,string>)[dll]
        const embedded=typeof __YCC_LIBS__!=='undefined' ? __YCC_LIBS__['x86/'+dll] : undefined
        const path=embedded ? undefined : roots.map(r=>join(r,'x86',dll)).find(existsSync)
        const data=embedded?Buffer.from(embedded,'base64'):path?readFileSync(path):undefined
        if(!data||!hash)throw Error('缺少 x86 支持库 '+dll)
        if(createHash('sha256').update(data).digest('hex')!==hash)throw Error('x86 运行库校验失败 '+dll)
        runtimes.set(dll,data)
        continue
      }
      if (typeof __YCC_LIBS__ !== 'undefined' && __YCC_LIBS__[dll]) {
        const data = Buffer.from(__YCC_LIBS__[dll], 'base64')
        if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('内嵌运行库校验失败 ' + dll)
        runtimes.set(dll, data)
        continue
      }
      for (const root of roots) {
        try {
          const data = readFileSync(join(root, dll))
          if (createHash('sha256').update(data).digest('hex') === sha256) {
            runtimes.set(dll, data)
            break
          }
        } catch { /* 开发环境和安装包的资源位置不同 */ }
      }
      if (!runtimes.has(dll)) throw new Error('缺少经过校验的运行库 ' + dll)
    }
    if(singleFile||pe32){
      for(const [name,data] of runtimes){
        if(!isRuntimeObject(name)||(!singleFile&&!legacyDatabase(name)))continue
        objects.set(name,data)
        runtimes.delete(name)
        linked.add(name.slice(3,-7))
      }
      if(objects.size){
        ir.runtimeInitializers=[...objects.keys()]
        program=encode()
      }
    }
    if(choice)program.subsystem=choice.outputType==='WindowsApp'?2:3
    const image=writePeImage(program,objects)
    if (singleFile && runtimes.size) throw Error('静态编译需要外部运行库：' + [...runtimes.keys()].join('、'))
    if (singleFile && linked.size) emit?.({type:'info',text:'静态链接支持库：'+[...linked].join('、')})
    if (options.checkOnly) {
      return { success: true, outputFile: '', errorCount: 0, warningCount: 0, elapsedMs: Date.now() - started }
    }
    ensureOutputDirectory(directory)
    if (!singleFile) copyCompatibilityAssets(options.projectDir,directory,settings)
    const runtimeWarning = singleFile ? undefined : stageCompatibilityAssets(options.projectDir,directory,options.modulesEnabled,arch)
    if(runtimeWarning)emit?.({type:'warning',text:runtimeWarning})
    if(!singleFile && com)for(const [relative,source] of com.assets){
      const to=join(directory,relative)
      ensureOutputDirectory(resolve(to,'..'))
      if(!existsSync(to))copyFileSync(source,to,constants.COPYFILE_EXCL)
    }
    const outputFile = join(directory, baseName + (dllOutput?'.dll':'.exe'))
    for (const [dll, runtime] of runtimes) {
      const target = join(directory, dll)
      // 同一目录的另一个程序可能正加载此 DLL。内容一致时不重写。
      let installed = false
      try {
        installed = runtime.equals(readFileSync(target))
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') outputError(err, '读取运行库', target)
      }
      if (!installed) {
        writeImage(target, runtime, join(directory, '.' + randomUUID() + '.tmp'))
      }
    }
    writeImage(outputFile,image)
    if (!singleFile && runtimes.size) emit?.({type:'info',text:'随程序分发的运行库（' + arch + '）' + [...runtimes.keys()].join('、')})
    emit?.({ type: 'success', text: `原生编译成功：${outputFile}` })
    return {
      success: true, outputFile, errorCount: 0, warningCount: runtimeWarning ? 1 : 0, elapsedMs: Date.now() - started,
      ...(singleFile ? { staticLibraries: [...linked] } : {}),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      success: false, outputFile: '', errorCount: 1, warningCount: 0, elapsedMs: Date.now() - started,
      error: message, diagnostics: [getDiagnostic(error, sources)],
    }
  }
}
