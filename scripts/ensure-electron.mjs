import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import AdmZip from 'adm-zip'

if (!process.env.ELECTRON_EXEC_PATH) {
  const require = createRequire(import.meta.url)
  const electronPackage = require.resolve('electron/package.json')
  const electronRequire = createRequire(electronPackage)
  const directory = dirname(electronPackage)
  const pathFile = join(directory, 'path.txt')
  const dist = join(directory, 'dist')
  const executable = existsSync(pathFile) ? readFileSync(pathFile, 'utf8') : ''

  if (!executable || !existsSync(join(dist, executable))) {
    const { bin, version } = electronRequire('./package.json')
    console.log(`Preparing Electron ${version}…`)

    if (process.platform === 'win32') {
      // Windows can fail to load Electron's native ZIP extractor even when it is present.
      const { downloadArtifact } = electronRequire('@electron/get')
      const archive = await downloadArtifact({
        version,
        artifactName: 'electron',
        platform: 'win32',
        arch: process.env.ELECTRON_INSTALL_ARCH || process.env.npm_config_arch || process.arch,
        cacheRoot: process.env.electron_config_cache,
        checksums: electronRequire('./checksums.json')
      })
      new AdmZip(archive).extractAllTo(dist, true)
      writeFileSync(pathFile, 'electron.exe')
    } else {
      execFileSync(process.execPath, [join(directory, bin['install-electron'])], { stdio: 'inherit' })
    }
  }
}
