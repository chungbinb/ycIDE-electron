import { resolve,join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { libraryManager } from '../../src/main/libraryManager'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'
import { version } from '../../package.json'

setRuntimeEnv({appPath:resolve(__dirname,'../..'),isPackaged:false,userDataPath:join(__dirname,'profile'),appVersion:version})
libraryManager.getList()
const units=libraryManager.getAllWindowUnits('windows')
if(!units.some(u=>u.name==='进度条'))throw Error('核心库组件元数据不可用。')
const commands=libraryManager.getAllCommands('windows').map(({manifestPath,...command})=>command)
writeFileSync(join(__dirname,'catalog.json'),JSON.stringify({units,commands,types:libraryManager.getAllDataTypes('windows')}))
