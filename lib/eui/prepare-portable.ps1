$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$portable = Join-Path $PSScriptRoot 'portable'
$ready = Join-Path $portable 'ready-v2'
$recipe = 'relative-source-paths-v1'
if ((Test-Path -LiteralPath $ready) -and
    ((Get-Content -LiteralPath $ready -Raw) -eq $recipe) -and
    (Test-Path -LiteralPath (Join-Path $portable 'sdk-x86/lib/cmake/EuiNeo/EuiNeoConfig.cmake')) -and
    (Test-Path -LiteralPath (Join-Path $portable 'toolchain/bin/i686-w64-mingw32-clang++.exe')) -and
    (Test-Path -LiteralPath (Join-Path $portable 'sdk/lib/cmake/EuiNeo/EuiNeoConfig.cmake')) -and
    (Test-Path -LiteralPath (Join-Path $portable 'toolchain/bin/x86_64-w64-mingw32-clang++.exe')) -and
    (Test-Path -LiteralPath (Join-Path $portable 'cmake/bin/cmake.exe')) -and
    (Test-Path -LiteralPath (Join-Path $portable 'ninja.exe'))) {
    Write-Host 'The EUI portable build bundle is ready.'
    exit 0
}
if ($env:OS -ne 'Windows_NT' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'Prepare the EUI portable build bundle on Windows x64.'
}

$cacheRoot = if ($env:YCIDE_EUI_CACHE) { $env:YCIDE_EUI_CACHE } else { Join-Path $PSScriptRoot 'sdk/portable-build' }
$cache = $cacheRoot.Replace('\', '/')
New-Item -ItemType Directory -Path $cache, $portable -Force | Out-Null

function Invoke-Checked([string] $Command, [string[]] $Arguments) {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command exited with code $LASTEXITCODE" }
}

function Get-Sha256([string] $Path) {
    $hasher = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($Path)
    try {
        return [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '')
    } finally {
        $stream.Dispose()
        $hasher.Dispose()
    }
}

function Get-PinnedFile([string] $Name, [string] $Url, [string] $Sha256) {
    $destination = Join-Path $cache $Name
    if (!(Test-Path -LiteralPath $destination) -or
        (Get-Sha256 $destination) -ne $Sha256) {
        Invoke-Checked curl.exe @('-fLsS', '--retry', '2', '-o', $destination, $Url)
    }
    if ((Get-Sha256 $destination) -ne $Sha256) {
        throw "SHA-256 mismatch for $Name"
    }
    return $destination
}

function Expand-PinnedArchive([string] $Name, [string] $Url, [string] $Sha256, [string] $ExpectedFile) {
    $archive = Get-PinnedFile $Name $Url $Sha256
    $stamp = Join-Path $cache "$Name.extracted"
    if (!(Test-Path -LiteralPath $stamp) -or !(Test-Path -LiteralPath $ExpectedFile)) {
        Invoke-Checked tar.exe @('-xf', $archive, '-C', $cache)
        New-Item -ItemType File -Path $stamp -Force | Out-Null
    }
}

$llvm = "$cache/llvm-mingw-20251104-ucrt-x86_64"
$cmakeRoot = "$cache/cmake-4.3.1-windows-x86_64"
. (Join-Path $PSScriptRoot 'prepare-source.ps1')
$source = Get-EuiBuildSource $cache
$ninja = "$cache/ninja.exe"
Expand-PinnedArchive 'llvm.zip' 'https://github.com/mstorsjo/llvm-mingw/releases/download/20251104/llvm-mingw-20251104-ucrt-x86_64.zip' '171b298f46fa4b5653dc7b01cc5e709caca645991be8e1b0724466c4a282a1ac' "$llvm/bin/clang-21.exe"
Expand-PinnedArchive 'cmake-4.3.1.zip' 'https://github.com/Kitware/CMake/releases/download/v4.3.1/cmake-4.3.1-windows-x86_64.zip' '03a610be931546474e46a442d171ef10532f4fc847de9cf76b7a8065bbef6a23' "$cmakeRoot/bin/cmake.exe"
Expand-PinnedArchive 'ninja.zip' 'https://github.com/ninja-build/ninja/releases/download/v1.13.1/ninja-win.zip' '26a40fa8595694dec2fad4911e62d29e10525d2133c9a4230b66397774ae25bf' $ninja
$ninjaLicense = Get-PinnedFile 'ninja-LICENSE' 'https://raw.githubusercontent.com/ninja-build/ninja/v1.13.1/COPYING' 'eb7e9ab9690124c5c9f42bdc81383d886a3dede26345b6ed15bbad7caf81f7ea'

$cmake = "$cmakeRoot/bin/cmake.exe"
# image_source.cpp uses __FILE__ as a narrow filesystem path at runtime.
# Avoid leaking the build directory and converting UTF-8 checkout paths through the user's ANSI codepage.
$prefixMap = "$cache/relative-source.cmake"
Set-Content -LiteralPath $prefixMap -Encoding ASCII -Value 'add_compile_options("$<$<COMPILE_LANGUAGE:CXX>:-fmacro-prefix-map=${CMAKE_SOURCE_DIR}=.>")'
foreach ($driver in @('i686', 'x86_64')) {
    $suffix = if ($driver -eq 'i686') { '-x86' } else { '' }
    $build = "$cache/gnu-build-4.3.1$suffix"
    $sdk = "$cache/gnu-sdk3$suffix"
    Invoke-Checked $cmake @(
        '-S', $source, '-B', $build, '-G', 'Ninja',
        "-DCMAKE_MAKE_PROGRAM=$ninja", "-DCMAKE_C_COMPILER=$llvm/bin/$driver-w64-mingw32-clang.exe",
        "-DCMAKE_CXX_COMPILER=$llvm/bin/$driver-w64-mingw32-clang++.exe",
        "-DCMAKE_RC_COMPILER=$llvm/bin/$driver-w64-mingw32-windres.exe",
        "-DCMAKE_PROJECT_INCLUDE=$prefixMap", "-DCMAKE_INSTALL_PREFIX=$sdk", '-DCMAKE_BUILD_TYPE=Release',
        '-DEUI_BUILD_APPS=OFF', '-DEUI_BUILD_USER_APPS=OFF', '-DEUI_ENABLE_MODULES=OFF', '-DEUI_ENABLE_INSTALL=ON'
    )
    Invoke-Checked $cmake @('--build', $build, '--parallel', '6')
    Invoke-Checked $cmake @('--install', $build)
}

function Copy-Files([string] $SourceDir, [string] $TargetDir, [string[]] $Names) {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    foreach ($name in $Names) {
        Copy-Item -LiteralPath (Join-Path $SourceDir $name) -Destination $TargetDir -Recurse -Force
    }
}

Copy-Files "$cache/gnu-sdk3-x86" "$portable/sdk-x86" @('include', 'lib', 'share')
Copy-Files "$cache/gnu-sdk3" "$portable/sdk" @('include', 'lib', 'share')
Copy-Files $cmakeRoot "$portable/cmake" @('share', 'doc')
Copy-Files "$cmakeRoot/bin" "$portable/cmake/bin" @('cmake.exe')
Copy-Files $llvm "$portable/toolchain" @('include', 'lib', 'i686-w64-mingw32', 'x86_64-w64-mingw32', 'LICENSE.TXT')
$compilerBinaries = @(
    'clang.exe', 'clang++.exe', 'clang-21.exe', 'ld.lld.exe',
    'libLLVM-21.dll', 'libclang-cpp.dll', 'libc++.dll', 'libunwind.dll', 'libwinpthread-1.dll', 'libffi-8.dll',
    'llvm-ar.exe', 'llvm-ranlib.exe', 'llvm-rc.exe', 'llvm-windres.exe',
    'i686-w64-mingw32-clang.exe', 'i686-w64-mingw32-clang++.exe', 'i686-w64-mingw32-windres.exe',
    'i686-w64-mingw32-ar.exe', 'i686-w64-mingw32-ranlib.exe',
    'x86_64-w64-mingw32-clang.exe', 'x86_64-w64-mingw32-clang++.exe', 'x86_64-w64-mingw32-windres.exe',
    'x86_64-w64-mingw32-ar.exe', 'x86_64-w64-mingw32-ranlib.exe'
)
$compilerConfigs = @(Get-ChildItem -LiteralPath "$llvm/bin" -Filter '*.cfg' -File | ForEach-Object Name)
Copy-Files "$llvm/bin" "$portable/toolchain/bin" ($compilerBinaries + $compilerConfigs)
Copy-Item -LiteralPath $ninja -Destination $portable -Force
$licenses = Join-Path $portable 'licenses'
New-Item -ItemType Directory -Path $licenses -Force | Out-Null
Copy-Item -LiteralPath "$source/LICENSE" -Destination (Join-Path $licenses 'EUI-NEO.txt') -Force
Copy-Item -LiteralPath $ninjaLicense -Destination (Join-Path $licenses 'Ninja.txt') -Force
Get-ChildItem -LiteralPath "$source/3rd" -Recurse -File | Where-Object Name -Match '^(LICENSE|COPYING|COPYRIGHT)(\.|$)' | ForEach-Object {
    $relative = $_.FullName.Substring((Get-Item -LiteralPath $source).FullName.Length + 1)
    $destination = Join-Path $licenses $relative
    New-Item -ItemType Directory -Path (Split-Path $destination -Parent) -Force | Out-Null
    Copy-Item -LiteralPath $_.FullName -Destination $destination -Force
}
Invoke-Checked "$portable/toolchain/bin/x86_64-w64-mingw32-clang++.exe" @('--version')
Set-Content -LiteralPath $ready -NoNewline -Encoding ASCII -Value $recipe
Write-Host "EUI portable build bundle prepared at $portable"
