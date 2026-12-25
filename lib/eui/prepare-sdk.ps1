param([ValidateSet('Win32','x64')][string[]] $Architecture = @('Win32','x64'))
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'prepare-source.ps1')
$cache = if ($env:YCIDE_EUI_CACHE) { $env:YCIDE_EUI_CACHE } else { Join-Path $env:TEMP 'ycide-eui' }
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$source = Get-EuiBuildSource $cache
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Install Visual Studio with C++ tools for Windows x86 and x64.' }
$cmake = Join-Path $vs 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe'
foreach ($arch in $Architecture) {
    $sdk = if ($arch -eq 'Win32') { "$PSScriptRoot/sdk/msvc-x86" } else { "$PSScriptRoot/sdk/msvc-x64" }
    $out = "$cache/msvc-static-$arch"
    & $cmake -S $source -B $out -A $arch "-DCMAKE_INSTALL_PREFIX=$sdk" -DCMAKE_POLICY_DEFAULT_CMP0091=NEW -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded -DUSE_MSVC_RUNTIME_LIBRARY_DLL=OFF -DGLFW_USE_HYBRID_HPG=OFF -DEUI_BUILD_APPS=OFF -DEUI_BUILD_USER_APPS=OFF -DEUI_ENABLE_MODULES=OFF -DEUI_ENABLE_INSTALL=ON
    if ($LASTEXITCODE) { throw "EUI $arch configuration failed." }
    & $cmake --build $out --config Release --parallel 6
    if ($LASTEXITCODE) { throw "EUI $arch build failed." }
    & $cmake --install $out --config Release
    if ($LASTEXITCODE) { throw "EUI $arch install failed." }
    New-Item -ItemType File -Path "$sdk/static-crt" -Force | Out-Null
}
