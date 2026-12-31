import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from './fsCopy'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import type { CompileMessage, CompileResult } from './compiler'
import type { LibraryWindowUnit } from './libraryManager'
import { getEuiBuildTools, getMsvcEnvironment } from './euiBuildTools'
import { EUI_WINDOW_UI_PROVIDER } from '../shared/plugin/windowUiProviders'
import { euiControlEvents, euiRuntimeControlType, findWindowControlUnit } from '../shared/plugin/windowControls'

export interface EuiProjectInput {
  projectName: string
  projectDir: string
  files: Array<{ type: string; fileName: string; flag: number }>
}
interface EuiControlInput {
  name: string; type: string; typeId?: string; libraryId?: string
  left?: number; top?: number; x?: number; y?: number; width: number; height: number
  text?: string; visible?: boolean; enabled?: boolean; properties?: Record<string, unknown>
}
export interface EuiFormInput {
  name: string; title: string; width: number; height: number; sourceFile?: string
  properties?: Record<string, unknown>; controls: EuiControlInput[]; menu?: unknown[]
}
export interface EuiUserCode {
  sources: string[]
  definitions: string
  handlers: Array<{ name: string; params: number; returnType: string }>
}

const cpp = (value: string) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
const cmakePath = (value: string) => `"${value.replace(/\\/g, '/').replace(/\$/g, '\\$').replace(/;/g, '\\;').replace(/"/g, '\\"')}"`
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
function isEuiForm(value: unknown): value is EuiFormInput {
  if (!record(value) || typeof value.name !== 'string' || typeof value.title !== 'string' ||
    typeof value.width !== 'number' || typeof value.height !== 'number' || !Array.isArray(value.controls)) return false
  if (value.sourceFile !== undefined && typeof value.sourceFile !== 'string') return false
  if (value.properties !== undefined && !record(value.properties)) return false
  if (value.menu !== undefined && !Array.isArray(value.menu)) return false
  return value.controls.every(control => record(control) && typeof control.name === 'string' && typeof control.type === 'string' &&
    typeof control.width === 'number' && typeof control.height === 'number' &&
    ['left', 'top', 'x', 'y'].every(key => control[key] === undefined || typeof control[key] === 'number' && Number.isFinite(control[key])) &&
    (control.text === undefined || typeof control.text === 'string') &&
    (control.properties === undefined || record(control.properties)) &&
    ['visible', 'enabled'].every(key => control[key] === undefined || typeof control[key] === 'boolean'))
}

export function readEuiForms(project: EuiProjectInput, units: LibraryWindowUnit[], editorFiles?: Map<string, string>): EuiFormInput[] {
  const names = new Set<string>()
  return project.files.filter(file => file.type === 'EFW').map(file => {
    const raw: unknown = JSON.parse(editorFiles?.get(file.fileName) ?? readFileSync(join(project.projectDir, file.fileName), 'utf8'))
    if (!isEuiForm(raw)) throw new Error(`${file.fileName} 不是有效的 EUI 窗口文件（名称、标题、尺寸或控件字段无效）`)
    const form = raw
    const validSize = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 32768
    if (!form.name || names.has(form.name) || !validSize(form.width) || !validSize(form.height)) throw new Error(`${file.fileName} 的窗口名称或尺寸无效/重复`)
    names.add(form.name)
    if (form.menu?.length) throw new Error('EUI 实验后端暂不支持窗口菜单，不能忽略菜单继续构建')
    for (const control of form.controls) {
      if (!control.name || names.has(control.name)) throw new Error(`EUI 当前要求项目级唯一控件名称：${control.name}`)
      names.add(control.name)
      const unit = control.libraryId && control.typeId ? findWindowControlUnit(units, control) : undefined
      const runtimeType = unit && euiRuntimeControlType(unit)
      if (!unit || !runtimeType) throw new Error(`控件 ${control.name} 不兼容 EUI 或缺少稳定类型标识/运行适配：${control.type}`)
      if (!validSize(control.width) || !validSize(control.height)) throw new Error(`控件 ${control.name} 的尺寸无效`)
      for (const [name, value] of Object.entries(control.properties ?? {})) {
        const property = unit.properties.find(property => property.name === name)
        if (!property) throw new Error(`EUI 控件 ${control.name} 尚不支持属性「${name}」`)
        const supported: Record<string, string[]> = {
          EuiButton: ['标题'], EuiInput: ['内容', '是否允许多行'], EuiLabel: ['标题'], EuiImage: ['图片'],
          EuiCheckbox: ['标题', '选中'], EuiRadio: ['标题', '选中'],
          EuiSlider: ['最小位置', '最大位置', '位置'], EuiProgress: ['最小位置', '最大位置', '位置'],
          EuiGroup: ['标题'], EuiWebView: ['地址'], EuiWebButton: ['标题'], EuiWebEdit: ['内容'],
          EuiScript: ['语言', '超时'],
          Win32Button: ['标题'], Win32Label: ['标题'], Win32Edit: ['内容', '是否允许多行'],
          Win32Checkbox: ['标题', '选中'], Win32Radio: ['标题', '选中'],
          Win32Slider: ['最小位置', '最大位置', '位置'], Win32Progress: ['最小位置', '最大位置', '位置'],
          Win32Group: ['标题'], Win32Image: ['图片'],
        }
        const commonProperties = runtimeType === 'EuiScript' ? [] : ['左边', '顶边', '宽度', '高度', '可视', '禁止']
        if (![...commonProperties, ...(supported[runtimeType] ?? [])].includes(name)) throw new Error(`控件 ${control.name} 的设计期属性「${name}」尚无 ${runtimeType} 初始化适配，不能忽略后继续编译`)
        if ((property.typeName === '文本型' && typeof value !== 'string') ||
          (property.typeName === '逻辑型' && typeof value !== 'boolean') ||
          (property.typeName === '整数型' && (typeof value !== 'number' || !Number.isInteger(value)))) throw new Error(`控件 ${control.name} 属性「${name}」的类型无效`)
        if (['宽度', '高度'].includes(name) && !validSize(value)) throw new Error(`控件 ${control.name} 的尺寸属性无效`)
        if (runtimeType === 'EuiScript' && name === '语言' && !['JScript', 'VBScript'].includes(String(value))) throw new Error(`脚本组件 ${control.name} 的语言必须为 JScript 或 VBScript`)
        if (runtimeType === 'EuiScript' && name === '超时' && (Number(value) < -2147483648 || Number(value) > 2147483647)) throw new Error(`脚本组件 ${control.name} 的超时超出 32 位整数范围`)
        if (['EuiCheckbox', 'EuiRadio', 'Win32Checkbox', 'Win32Radio'].includes(runtimeType) && name === '选中' && typeof value !== 'boolean') throw new Error(`控件 ${control.name} 的选中属性必须为逻辑值`)
        if (['EuiSlider', 'EuiProgress', 'Win32Slider', 'Win32Progress'].includes(runtimeType) && ['最小位置', '最大位置', '位置'].includes(name) &&
          (typeof value !== 'number' || !Number.isInteger(value) || value < -2147483648 || value > 2147483647)) throw new Error(`控件 ${control.name} 的范围属性必须为 32 位整数`)
        if (runtimeType === 'EuiWebView' && name === '地址' && String(value) && !/^(https?:\/\/|about:blank$)/i.test(String(value))) throw new Error(`浏览框 ${control.name} 仅支持 http(s):// 地址或 about:blank`)
      }
      if (['EuiSlider', 'EuiProgress', 'Win32Slider', 'Win32Progress'].includes(runtimeType)) {
        const minimum = Number(control.properties?.['最小位置'] ?? 0)
        const maximum = Number(control.properties?.['最大位置'] ?? 100)
        const value = Number(control.properties?.['位置'] ?? minimum)
        if (minimum >= maximum || value < minimum || value > maximum) throw new Error(`控件 ${control.name} 的最小位置、最大位置或当前位置无效`)
      }
    }
    const windowUnit = units.find(unit => unit.topLevel && unit.uiProviders?.includes(EUI_WINDOW_UI_PROVIDER))
    for (const [name, value] of Object.entries(form.properties ?? {})) {
      const property = windowUnit?.properties.find(property => property.name === name)
      if (!property) throw new Error(`EUI 窗口尚不支持属性「${name}」`)
      if ((['文本型', '图片'].includes(property.typeName) && typeof value !== 'string') ||
        (property.typeName === '逻辑型' && typeof value !== 'boolean') ||
        (['整数型', '选择整数', '颜色'].includes(property.typeName) &&
          (typeof value !== 'number' || !Number.isInteger(value) || value < -2147483648 || value > 2147483647)) ||
        (property.pickOptions.length && (Number(value) < 0 || Number(value) >= property.pickOptions.length)) ||
        (name === '圆角半径' && (Number(value) < 0 || Number(value) > 32768)) ||
        (name === '帮助标志值' && Number(value) < 0) ||
        (['宽度', '高度'].includes(name) && !validSize(value))) throw new Error(`EUI 窗口属性「${name}」的类型或尺寸无效`)
    }
    return form
  })
}

export function generateEuiMain(forms: EuiFormInput[], units: LibraryWindowUnit[], code: EuiUserCode, startup: number, assets: string[] = []): string {
  const asset = (value: string) => {
    const index = assets.indexOf(value)
    return index < 0 ? cpp(value) : `yc_eui::projectAsset(${index + 1}, ${cpp(value.split('/').pop()!)})`
  }
  const declarations = new Set<string>()
  const handler = (name: string) => {
    const found = code.handlers.find(handler => handler.name === name)
    if (!found) return '{}'
    if (found.params || found.returnType) throw new Error(`EUI 事件 ${name} 必须无参数、无返回值`)
    declarations.add(`extern void ${name}();`)
    return name
  }
  const definitions = forms.map(form => {
    const controls = form.controls.map(control => {
      const unit = findWindowControlUnit(units, control)
      const runtimeType = unit && euiRuntimeControlType(unit)
      if (!unit || !runtimeType) throw new Error(`没有注册兼容 EUI 的控件运行适配：${control.libraryId}/${control.typeId}`)
      const event = euiControlEvents(unit)[0]
      const callback = event ? handler(`_${control.name}_${event.name}`) : '{}'
      const text = String(control.properties?.['标题'] ?? control.properties?.['内容'] ?? control.properties?.['地址'] ?? control.properties?.['图片'] ?? control.text ?? '')
      const properties = control.properties ?? {}
      const isRadio = runtimeType === 'EuiRadio' || runtimeType === 'Win32Radio'
      const radioGroup = isRadio ? (() => {
        const left = control.left ?? control.x ?? Number(properties['左边'] ?? 0)
        const top = control.top ?? control.y ?? Number(properties['顶边'] ?? 0)
        const groups = form.controls.filter(candidate => {
          const unit = findWindowControlUnit(units, candidate)
          if (!unit || !['EuiGroup', 'Win32Group'].includes(euiRuntimeControlType(unit) ?? '')) return false
          const x = candidate.left ?? candidate.x ?? Number(candidate.properties?.['左边'] ?? 0)
          const y = candidate.top ?? candidate.y ?? Number(candidate.properties?.['顶边'] ?? 0)
          const width = Number(candidate.properties?.['宽度'] ?? candidate.width)
          const height = Number(candidate.properties?.['高度'] ?? candidate.height)
          return left >= x && top >= y && left + control.width <= x + width && top + control.height <= y + height
        }).sort((a, b) => a.width * a.height - b.width * b.height)
        return groups[0]?.name ?? `${form.name}.radio`
      })() : ''
      const minimum = Number(properties['最小位置'] ?? 0)
      const maximum = Number(properties['最大位置'] ?? 100)
      const value = Number(properties['位置'] ?? minimum)
      let initialize = '{}'
      let dispose = '{}'
      if (runtimeType === 'EuiScript') {
        declarations.add('extern "C" void script_set_text(const wchar_t*, int, const wchar_t*);')
        declarations.add('extern "C" void script_set_int(const wchar_t*, int, long long);')
        declarations.add('extern "C" void script_dispose(const wchar_t*);')
        const name = `L${cpp(control.name)}`
        initialize = `[] { script_dispose(${name}); script_set_text(${name}, 0, L${cpp(String(properties['语言'] ?? 'JScript'))}); script_set_int(${name}, 2, ${properties['超时'] ?? 0}); }`
        dispose = `[] { script_dispose(${name}); }`
      }
      const content = ['EuiImage','Win32Image'].includes(runtimeType) ? asset(text) : cpp(text)
      return `{${cpp(control.name)},${cpp(runtimeType)},${content},${cpp(radioGroup)},${content},${properties['左边'] ?? control.left ?? control.x ?? 0},${properties['顶边'] ?? control.top ?? control.y ?? 0},${properties['宽度'] ?? control.width},${properties['高度'] ?? control.height},${value},${minimum},${maximum},${properties['可视'] ?? control.visible !== false},${properties['禁止'] ?? control.enabled === false},${properties['是否允许多行'] === true},${properties['选中'] === true},nullptr,${10000 + startup * 1000 + forms.indexOf(form) * 1000 + form.controls.indexOf(control)},${callback},${initialize},${dispose}}`
    })
    const properties = form.properties ?? {}
    const caption = ['控制按钮', '最小化按钮', '最大化按钮', '关闭按钮'].map(name => properties[name] !== false)
      .concat(['禁止最小化按钮', '禁止最大化按钮', '禁止关闭按钮'].map(name => properties[name] === true))
    const position = properties['位置'] ?? (properties['左边'] !== undefined || properties['顶边'] !== undefined ? 0 : -1)
    const options = [properties['左边'] ?? 0, properties['顶边'] ?? 0, properties['边框'] ?? 2, properties['外形'] ?? 0,
      properties['圆角半径'] ?? 20, properties['底色'] ?? 0, properties['底图方式'] ?? 0, properties['鼠标指针'] ?? 0, position,
      properties['可视'] !== false, properties['禁止'] === true, properties['可否移动'] !== false, properties['回车下移焦点'] === true,
      properties['Esc键关闭'] === true, properties['在任务条中显示'] !== false, properties['随意移动'] === true, properties['总在最前'] === true,
      properties['保持标题条激活'] === true,
      ...['标记', '底图', '图标', '帮助文件名'].map(name => (name === '标记' ? cpp : asset)(String(properties[name] ?? ''))),
      properties['帮助标志值'] ?? 0, properties['F1键打开帮助'] === true]
    return `{${cpp(form.name)},${cpp(String(properties['标题'] ?? form.title))},${properties['宽度'] ?? form.width},${properties['高度'] ?? form.height},${properties['深色主题'] === true},false,{${controls.join(',\n')}},${handler(`_${form.name}_创建完毕`)},{${caption.join(',')}},{${options.join(',')}}}`
  })
  return `#include "runtime.h"
#include <windows.h>
${assets.length ? '#include "project-assets.hpp"' : ''}
${declarations.size ? [...declarations].join('\n') : ''}
${code.definitions}
namespace {
void initializeForms() {
  if (!yc_eui::forms().empty()) return;
  yc_eui::forms() = {${definitions.join(',\n')}};
}
std::string utf8(const wchar_t* text) {
  if (!text || !*text) return {};
  int size = WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr);
  if (size <= 0) yc_eui::fail("Invalid window name");
  std::string value(size, '\\0');
  WideCharToMultiByte(CP_UTF8, 0, text, -1, value.data(), size, nullptr, nullptr);
  value.pop_back();
  return value;
}
}
extern "C" int eui_OpenWindow(const char* name, bool modal) {
  initializeForms();
  const std::string wanted(name ? name : "");
  for (std::size_t index = 0; index < yc_eui::forms().size(); ++index) {
    auto& form = yc_eui::forms()[index];
    if (form.name != wanted) continue;
    if (form.pending) return 1;
    if (yc_eui::isOpen(form)) { if (form.options.visible) glfwShowWindow(form.handle); return 1; }
    if (modal && (!form.options.visible || form.options.disabled)) yc_eui::fail("Cannot open a hidden or disabled EUI modal window.");
    form.created = false;
    form.pending = true;
    form.modal = modal;
    form.owner = &yc_eui::forms().at(${startup});
    app::openWindow(app::DslWindowConfig{}.title(form.title).pageId(form.name).windowSize(form.width, yc_eui::outerHeight(form)).modal(modal != 0),
      [index](eui::Ui& ui, const eui::Screen& screen) { yc_eui::composeForm(index, ui, screen); });
    return 1;
  }
  yc_eui::fail("Unknown EUI window: " + wanted);
  return 0;
}
int yc_win_load(const wchar_t* name, const wchar_t* parent, int modal) {
  if (modal) yc_eui::fail("Synchronous modal loading is unavailable. Use EUI OpenWindow for explicit asynchronous modality.");
  if (parent && *parent && utf8(parent) != yc_eui::forms().at(${startup}).name) yc_eui::fail("Only the main EUI window can own a child window.");
  return eui_OpenWindow(utf8(name).c_str(), false);
}
void yc_win_destroy(const wchar_t* name) {
  const auto wanted = utf8(name);
  for (auto& form : yc_eui::forms()) if (form.name == wanted && yc_eui::isOpen(form)) {
    glfwSetWindowShouldClose(form.handle, GLFW_TRUE);
    app::requestUpdate();
    return;
  }
  yc_eui::fail("EUI window is not loaded: " + wanted);
}
namespace app {
const DslAppConfig& dslAppConfig() {
  initializeForms();
  const auto& form = yc_eui::forms().at(${startup});
  static const DslAppConfig config = DslAppConfig{}.title(form.title).pageId(form.name)
    .windowSize(form.width, yc_eui::outerHeight(form)).decorated(false).highDpi().iconPath("").showDebugStatsInTitle(false).showDebugOverlay(false);
  return config;
}
void compose(eui::Ui& ui, const eui::Screen& screen) { yc_eui::composeForm(${startup}, ui, screen); }
}
`
}

export async function buildEuiProject(
  project: EuiProjectInput, appDir: string, units: LibraryWindowUnit[],
  generateUserCode: (forms: EuiFormInput[], temp: string) => EuiUserCode,
  emit: (message: CompileMessage) => void, log: (text: string) => void,
  editorFiles?: Map<string, string>, previewWindow?: string, singleFile = false, arch: 'x86' | 'x64' = 'x64',
): Promise<CompileResult> {
  const started = Date.now()
  const tools = getEuiBuildTools(appDir, arch, singleFile)
  const forms = readEuiForms(project, units, editorFiles)
  if (!forms.length) throw new Error('EUI 窗口项目至少需要一个 .efw')
  const startupFile = project.files.find(file => file.type === 'EFW' && file.flag === 1)?.fileName
  const wanted = previewWindow || startupFile
  const startup = wanted ? project.files.filter(file => file.type === 'EFW').findIndex((file, index) =>
    file.fileName === wanted || forms[index].name === wanted) : 0
  if (startup < 0) throw new Error(`找不到 EUI 启动窗口：${wanted}`)
  if (previewWindow) forms[startup].properties = { ...forms[startup].properties, 可视: true, 禁止: false }
  const temp = join(project.projectDir, 'temp', (singleFile ? 'eui-static' : 'eui') + (arch === 'x86' ? '-x86' : ''))
  const output = join(project.projectDir, 'output', 'windows', arch, singleFile ? 'static-window' : '')
  const assets: string[] = []
  const staging = join(temp, 'staging')
  mkdirSync(temp, { recursive: true })
  mkdirSync(output, { recursive: true })
  mkdirSync(staging, { recursive: true })
  const stagedImages = join(staging, 'assets', 'project-images')
  rmSync(stagedImages, { recursive: true, force: true })
  let imageIndex = 0
  const stageImage = (source: string, name: string, isIcon = false): string => {
    const data = /^data:image\/(png|jpeg|gif|bmp|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(source)
    if (source.startsWith('data:') && !data) throw new Error(`图片 ${name} 的内嵌格式无效`)
    const mime = data?.[1].toLowerCase()
    const extension = mime ? ({ jpeg: '.jpg', 'svg+xml': '.svg', 'x-icon': '.ico', 'vnd.microsoft.icon': '.ico' }[mime] || `.${mime}`) : extname(source).toLowerCase()
    const formats = isIcon ? ['.ico', '.png', '.jpg', '.jpeg', '.gif', '.bmp'] : ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg']
    if (!formats.includes(extension)) throw new Error(`不支持的 EUI 图片格式：${name}（${extension}）`)
    const relativePath = `assets/project-images/image-${imageIndex++}${extension}`
    const destination = join(staging, relativePath)
    mkdirSync(stagedImages, { recursive: true })
    if (data) {
      const buffer = Buffer.from(data[2], 'base64')
      if (!buffer.length || buffer.length > 50 * 1024 * 1024) throw new Error('EUI 图片为空或超过 50 MiB')
      writeFileSync(destination, buffer)
    } else {
      const file = isAbsolute(source) ? source : resolve(project.projectDir, source)
      if (statSync(file).size > 50 * 1024 * 1024) throw new Error('EUI 图片超过 50 MiB')
      copyFileSync(file, destination)
    }
    if (singleFile) assets.push(relativePath)
    return relativePath
  }
  for (const form of forms) {
    for (const name of ['底图', '图标']) {
      const source = form.properties?.[name]
      if (typeof source === 'string' && source) form.properties = { ...form.properties, [name]: stageImage(source, `${form.name}的${name}`, name === '图标') }
    }
    const help = form.properties?.['帮助文件名']
    if (form.properties?.['F1键打开帮助'] === true && typeof help === 'string' && help) {
      const extension = extname(help).toLowerCase()
      if (!['.chm', '.hlp'].includes(extension)) throw new Error(`EUI 窗口「${form.name}」的帮助文件必须为 .chm 或 .hlp`)
      const relativePath = `assets/project-images/help-${imageIndex++}${extension}`
      mkdirSync(stagedImages, { recursive: true })
      copyFileSync(resolve(project.projectDir, help), join(staging, relativePath))
      if (singleFile) assets.push(relativePath)
      form.properties = { ...form.properties, 帮助文件名: relativePath }
    }
    for (const control of form.controls) {
      const unit = findWindowControlUnit(units, control)
      if (!unit || !['EuiImage', 'Win32Image'].includes(euiRuntimeControlType(unit) ?? '')) continue
      const source = String(control.properties?.['图片'] ?? control.text ?? '')
      if (source) control.properties = { ...control.properties, 图片: stageImage(source, control.name) }
    }
  }
  const code = generateUserCode(forms, temp)
  writeFileSync(join(temp, 'main.cpp'), generateEuiMain(forms, units, code, startup, assets), 'utf8')
  if (assets.length) {
    if (assets.length > 65535) throw Error('EUI 内嵌资源数量超出限制')
    // Resource names are generated from an ordinal and a validated extension.
    writeFileSync(join(temp, 'project-assets.rc'), assets.map((name, index) =>
      `${index + 1} RCDATA "staging/${name}"\n`).join(''))
  }
  const libraryDir = join(appDir, 'lib', 'eui')
  const hasWebView = forms.some(form => form.controls.some(control => {
    const unit = findWindowControlUnit(units, control)
    return !!unit && euiRuntimeControlType(unit) === 'EuiWebView'
  }))
  // 已加载的 WebView2 可能来自独立的支持库目录，避免再链接一份内置实现。
  const webViewSource = code.sources.find(path => /(?:^|[\\/])webview2[\\/]impl[\\/]windows\.cpp$/i.test(path))
  const webViewLibraryDir = webViewSource ? dirname(dirname(webViewSource)) : join(appDir, 'lib', 'webview2')
  const sources = ['main.cpp', ...(assets.length ? ['project-assets.rc'] : []), ...code.sources,
    ...(hasWebView && !webViewSource ? [join(webViewLibraryDir, 'impl', 'windows.cpp')] : []),
  ].map(cmakePath).join('\n')
  const includeDirectories = [libraryDir, ...(hasWebView ? [join(webViewLibraryDir, 'include')] : [])].map(cmakePath).join(' ')
  writeFileSync(join(temp, 'CMakeLists.txt'), `cmake_minimum_required(VERSION 3.24)
project(ycide_eui LANGUAGES C CXX${assets.length ? ' RC' : ''})
${tools.kind === 'msvc' && existsSync(join(tools.sdk, 'static-crt')) ? 'set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)' : ''}
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
find_package(EuiNeo 0.6.3 EXACT CONFIG REQUIRED)
if(NOT EUI_NEO_WINDOW_BACKEND STREQUAL "glfw" OR NOT EUI_NEO_RENDER_BACKEND STREQUAL "opengl")
  message(FATAL_ERROR "The current EUI adapter requires GLFW + OpenGL.")
endif()
add_executable(ycide_app ${sources} ${cmakePath(join(libraryDir, 'runtime.cpp'))})
target_include_directories(ycide_app PRIVATE ${includeDirectories} ${cmakePath(temp)})
target_compile_definitions(ycide_app PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN _CRT_SECURE_NO_WARNINGS${hasWebView ? ' YC_EUI_HAS_WEBVIEW2' : ''})
if(MSVC)
  target_compile_options(ycide_app PRIVATE /utf-8 /Gy /Gw)
  target_link_options(ycide_app PRIVATE /OPT:REF)
else()
  target_compile_options(ycide_app PRIVATE -ffunction-sections -fdata-sections)
  target_link_options(ycide_app PRIVATE -Wl,--gc-sections)
endif()
target_link_libraries(ycide_app PRIVATE user32 gdi32 comctl32 oleaut32 advapi32 ole32 gdiplus comdlg32 shell32 ws2_32)
set_target_properties(ycide_app PROPERTIES OUTPUT_NAME ${cmakePath(project.projectName)} RUNTIME_OUTPUT_DIRECTORY_RELEASE ${cmakePath(staging)})
${singleFile ? 'set_property(GLOBAL PROPERTY EUI_NEO_APP_ASSETS_DIR "")' : ''}
eui_neo_configure_app(ycide_app)
`, 'utf8')
  const env = tools.kind === 'msvc' ? getMsvcEnvironment(tools.vcvars) : { ...process.env }
  const warnings = new Set<string>()
  const execute = (stage: string, args: string[]) => new Promise<void>((complete, fail) => {
    log(`${stage}: ${JSON.stringify([tools.cmake, ...args])}`)
    execFile(tools.cmake, args, { env, windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (stdout.trim()) log(`[stdout]\n${stdout.trimEnd()}`)
      if (stderr.trim()) log(`[stderr]\n${stderr.trimEnd()}`)
      const lines = `${stderr}\n${stdout}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      for (const line of lines) {
        if (!/(?:^CMake Warning\b|\bwarning(?: [A-Z]\d+)?:)/i.test(line) || warnings.has(line)) continue
        warnings.add(line)
        emit({ type: 'warning', text: line })
      }
      if (error) {
        log(lines.length ? `退出状态: ${error.code ?? error.signal ?? '未知'}` : error.message)
        const index = lines.findIndex(line => /^(?:CMake Error\b|ninja: error:)|\b(?:fatal )?error(?: [A-Z]+\d+)?:|undefined (?:reference|symbol)/i.test(line))
        const detail = index >= 0 ? lines.slice(index, index + (lines[index].startsWith('CMake Error') ? 2 : 1)).join(' ').replace(/#error:\s+/g, '#error: ') : ''
        fail(new Error(`EUI ${stage}失败${detail ? `：${detail}` : `（退出状态 ${error.code ?? '未知'}）`}`))
        return
      }
      complete()
    })
  })
  const buildDir = join(temp, tools.kind === 'portable' ? 'build-portable' : 'build')
  const cache = join(buildDir, 'CMakeCache.txt')
  const buildLocation = join(buildDir, 'ycide-build-location.json')
  const location = JSON.stringify({ source: temp, tools })
  // CMake persists absolute paths. Reconfigure cleanly if the IDE or project moved.
  const fresh = existsSync(cache) && (!existsSync(buildLocation) || readFileSync(buildLocation, 'utf8') !== location)
  if (fresh) rmSync(buildLocation, { force: true })
  const cmakeFile = (file: string): string => file.replace(/\\/g, '/')
  const driver = arch === 'x86' ? 'i686' : 'x86_64'
  const configure = tools.kind === 'msvc' ? ['-A', arch === 'x86' ? 'Win32' : 'x64'] : [
    '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release',
    `-DCMAKE_MAKE_PROGRAM=${cmakeFile(tools.ninja)}`,
    `-DCMAKE_C_COMPILER=${cmakeFile(join(tools.bin, driver + '-w64-mingw32-clang.exe'))}`,
    `-DCMAKE_CXX_COMPILER=${cmakeFile(join(tools.bin, driver + '-w64-mingw32-clang++.exe'))}`,
    `-DCMAKE_RC_COMPILER=${cmakeFile(join(tools.bin, driver + '-w64-mingw32-windres.exe'))}`,
  ]
  emit({ type: 'info', text: `正在配置 EUI 构建（${tools.kind === 'portable' ? '便携 Clang / Ninja' : 'MSVC'}）…` })
  await execute('配置', [...(fresh ? ['--fresh'] : []), '-S', temp, '-B', buildDir, ...configure, `-DCMAKE_PREFIX_PATH=${cmakeFile(tools.sdk)}`])
  writeFileSync(buildLocation, location, 'utf8')
  emit({ type: 'info', text: '正在编译并链接 EUI 窗口…' })
  await execute('编译或链接', ['--build', buildDir, '--config', 'Release', '--parallel', '4'])
  const outputFile = join(output, `${project.projectName}.exe`)
  const stagedBinary = join(staging, `${project.projectName}.exe`)
  if (!existsSync(stagedBinary)) throw new Error('EUI 构建结束但没有生成可执行文件')
  copyFileSync(stagedBinary, outputFile)
  if (!singleFile) {
    rmSync(join(output, 'assets', 'project-images'), { recursive: true, force: true })
    if (existsSync(join(staging, 'assets'))) copyTreeSync(join(staging, 'assets'), join(output, 'assets'), { recursive: true })
  }
  return { success: true, outputFile, errorCount: 0, warningCount: warnings.size, elapsedMs: Date.now() - started }
}
