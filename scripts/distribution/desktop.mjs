import { _electron as electron } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pkg } from './build.mjs'

export function isolatedEnv(work) {
  const vars = ['SystemRoot','WINDIR','COMSPEC','PATHEXT','OS','SystemDrive','PROCESSOR_ARCHITECTURE',
    'NUMBER_OF_PROCESSORS','ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','USERNAME','COMPUTERNAME']
  const env = Object.fromEntries(vars.filter(k => process.env[k]).map(k => [k,process.env[k]]))
  for (const dir of ['user','roaming','local','temp','com','profile']) mkdirSync(join(work,dir),{recursive:true})
  return { ...env, CI:'1', PATH:[join(env.SystemRoot,'System32'),env.SystemRoot].join(';'),
    USERPROFILE:join(work,'user'), HOME:join(work,'user'), APPDATA:join(work,'roaming'), LOCALAPPDATA:join(work,'local'),
    TEMP:join(work,'temp'), TMP:join(work,'temp'), YCIDE_COM_HOME:join(work,'com') }
}

export async function desktop(folder, work, run) {
  const env = isolatedEnv(work)
  const profile = resolve(work,'profile')
  const executablePath = resolve(folder,'ycIDE.exe')
  const app = await electron.launch({ executablePath, cwd:folder, env, timeout:60000,
    args:['--ycide-verify-distribution','--user-data-dir='+profile,'--disable-background-networking','--disable-gpu',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] })
  try {
    const identity = await app.evaluate(({ app }) => ({
      exe:process.execPath, data:app.getPath('userData'), version:app.getVersion(), packaged:app.isPackaged,
      arch:process.arch, path:process.env.PATH
    }))
    if (!identity.packaged || identity.version !== pkg.version || identity.arch !== 'x64' ||
        resolve(identity.data) !== profile || resolve(identity.exe) !== executablePath || identity.path !== env.PATH) {
      throw Error('运行环境不符合隔离要求 ' + JSON.stringify(identity))
    }
    const page = await app.firstWindow()
    await page.locator('.titlebar').first().waitFor({ timeout:45000 })
    return await run({ app, page, env })
  } finally {
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.destroy()
    }).catch(() => {})
    await app.close()
  }
}

export async function selectLocalPackage(app, page, file) {
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled:false, filePaths:[filePath] }
    }
  }, file)
  return page.evaluate(() => window.api.library.installLocal())
}

export async function installSdk(app, page, file) {
  const result = await selectLocalPackage(app,page,file)
  if (!result?.ok) throw Error('示例库安装失败 ' + JSON.stringify(result))
  return page.evaluate(() => window.api.library.load('democalc'))
}

export async function compile(page, projectDir, arch, target, source = '测试.eyc') {
  const code = readFileSync(join(projectDir,source),'utf8')
  return page.evaluate(async arg => {
    const errors = []
    const dispose = window.api.on('compiler:output',msg => {
      if (msg.type === 'error') errors.push(msg.text)
    })
    try {
      const result = await window.api.compiler.compile(arg.projectDir, {[arg.source]:arg.code}, arg.arch, arg.target)
      return { success:result.success, outputFile:result.outputFile, linked:result.staticLibraries || [], error:result.error || errors.join('\n') }
    } finally { dispose() }
  },{ projectDir, source, code, arch, target })
}
