# Shared by the portable and local MSVC SDK builds. Keep the checkout limited
# to build inputs, SDK assets and licenses, excluding the demo applications.
function Get-EuiBuildSource([string] $CacheRoot) {
    $revision = '3f951ff1f47e4c9b50cdef59337a62f98c5490a8'
    $source = "$CacheRoot/src-$($revision.Substring(0, 10))"
    if (!(Test-Path -LiteralPath "$source/.git")) {
        & git init -q $source
        if ($LASTEXITCODE) { throw 'Git is required to prepare EUI build sources.' }
        & git -C $source remote add origin https://github.com/sudoevolve/EUI-NEO.git
        if ($LASTEXITCODE) { throw 'Cannot configure EUI source repository.' }
    }
    if (!(Test-Path -LiteralPath "$source/CMakeLists.txt")) {
        & git -C $source config remote.origin.promisor true
        & git -C $source config remote.origin.partialclonefilter blob:none
        & git -C $source fetch --depth=1 --filter=blob:none origin $revision
        if ($LASTEXITCODE) { throw 'Cannot fetch pinned EUI sources.' }
    }
    & git -C $source sparse-checkout set --cone 3rd core components include internal scripts modules assets/shaders
    if ($LASTEXITCODE) { throw 'Cannot configure EUI source selection.' }
    & git -C $source checkout -q --detach $revision
    if ($LASTEXITCODE -or (& git -C $source rev-parse HEAD) -ne $revision) { throw 'Invalid EUI source version.' }
    return $source
}
