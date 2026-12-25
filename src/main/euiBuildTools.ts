import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

type EuiBuildTools =
  | { kind: 'portable'; sdk: string; cmake: string; ninja: string; bin: string }
  | { kind: 'msvc'; sdk: string; cmake: string; vcvars: string }

export function getEuiBuildTools(appDir: string, arch: 'x86' | 'x64' = 'x64', singleFile = false): EuiBuildTools {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('EUI 目前只验证了 Windows x64 本机构建')
  const eui = join(appDir, 'lib', 'eui')
  const portable = join(eui, 'portable')
  const sdkName = arch === 'x86' ? 'sdk-x86' : 'sdk'
  const driver = arch === 'x86' ? 'i686' : 'x86_64'
  const bundled = {
    kind: 'portable' as const,
    sdk: join(portable, sdkName),
    cmake: join(portable, 'cmake', 'bin', 'cmake.exe'),
    ninja: join(portable, 'ninja.exe'),
    bin: join(portable, 'toolchain', 'bin'),
  }
  if ([bundled.cmake, bundled.ninja, join(portable, 'ready-v2'),
    join(bundled.sdk, 'lib', 'cmake', 'EuiNeo', 'EuiNeoConfig.cmake'),
    join(bundled.bin, `${driver}-w64-mingw32-clang++.exe`)].every(existsSync)) return bundled

  const local = join(eui, 'sdk', 'msvc-' + arch)
  const hasStaticCrt = existsSync(join(local, 'static-crt'))
  if (singleFile && !hasStaticCrt) {
    throw new Error(`缺少 EUI ${arch} 静态运行库，请执行 npm run prepare:eui:windows 或 lib/eui/prepare-sdk.ps1`)
  }
  const sdk = arch === 'x64' && !hasStaticCrt ? join(eui, 'sdk') : local
  if (!existsSync(join(sdk, 'lib', 'cmake', 'EuiNeo', 'EuiNeoConfig.cmake'))) {
    throw new Error('缺少 EUI 便携构建包。请使用完整 Windows 发布包，或在源码仓库执行 npm run prepare:eui:windows')
  }
  const vswhere = join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (!existsSync(vswhere)) throw new Error('缺少 EUI 便携构建包。请使用完整 Windows 发布包，或在源码仓库执行 npm run prepare:eui:windows')
  const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8', windowsHide: true }).trim()
  if (!vs) throw new Error('未找到可用的 MSVC C++ 工具链')
  const cmake = join(vs, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'CMake', 'bin', 'cmake.exe')
  const vcvars = join(vs, 'VC', 'Auxiliary', 'Build', arch === 'x86' ? 'vcvarsamd64_x86.bat' : 'vcvars64.bat')
  if (![cmake, vcvars].every(path => existsSync(path))) throw new Error('MSVC 缺少 CMake 或目标架构的 vcvars，请安装 C++ CMake 工具')
  return { kind: 'msvc', sdk, cmake, vcvars }
}

export function getMsvcEnvironment(vcvars: string): NodeJS.ProcessEnv {
  const initialized = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', `call "${vcvars}" >nul && set`], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true })
  if (initialized.error) throw initialized.error
  if (initialized.status !== 0) throw new Error(`MSVC 环境初始化失败：${initialized.stderr}`)
  const output = initialized.stdout
  const env = { ...process.env }
  for (const line of output.split(/\r?\n/)) {
    const index = line.indexOf('=')
    if (index > 0) env[line.slice(0, index)] = line.slice(index + 1)
  }
  return env
}
