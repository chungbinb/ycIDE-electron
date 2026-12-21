import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('esslayer', '证书配置检查')
compileMethods(lib, 'esslayer')
it.skipIf(!canBuild)('证书配置检查编译运行', async () => {
  expect(await lib.run()).toEqual(["0"])
}, 150000)

it.skipIf(!canBuild)('临时证书绑定、错证书拒绝和跨记录双向传输', () => {
  const keyName = 'yc-test-' + randomUUID()
  const setup = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
[Environment]::CurrentDirectory=(Get-Location).Path
$ErrorActionPreference='Stop'
foreach($name in 'local','other'){
  if($name -eq 'local'){
    $params=[Security.Cryptography.CngKeyCreationParameters]::new()
    $params.Parameters.Add([Security.Cryptography.CngProperty]::new('Length',[BitConverter]::GetBytes([int]2048),0))
    $cng=[Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::Rsa,'${keyName}',$params)
    $key=[Security.Cryptography.RSACng]::new($cng)
    [IO.File]::WriteAllText('key.txt','${keyName}')
  }else{$key=[Security.Cryptography.RSA]::Create(2048)}
  $request=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=localhost',$key,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
  $oids=[Security.Cryptography.OidCollection]::new()
  [void]$oids.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
  $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($oids,$false))
  $cert=$request.CreateSelfSigned([DateTimeOffset]::Now.AddMinutes(-5),[DateTimeOffset]::Now.AddDays(1))
  [IO.File]::WriteAllBytes("$name.cer",$cert.RawData)

  $cert.Dispose()
  $key.Dispose()
}`], {cwd:lib.temp, windowsHide:true, encoding:'utf8'})
  try {
    expect(setup.status,setup.stderr).toBe(0)
    lib.probe(['-lws2_32','-lsecur32','-lcrypt32','-lncrypt'])
  } finally {
    const cleanup = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',
      `if([Security.Cryptography.CngKey]::Exists('${keyName}')){[Security.Cryptography.CngKey]::Open('${keyName}').Delete()}`], {windowsHide:true})
    expect(cleanup.status).toBe(0)
  }
}, 150000)
