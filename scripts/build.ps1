Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dist = Join-Path $repo 'dist'
$manifest = Get-Content -Raw (Join-Path $repo 'manifest.json') | ConvertFrom-Json
if ($manifest.version_name -notmatch '^\d+\.\d+\.\d+-rc\.\d+$') {
  throw 'Expected a release candidate version in manifest.json.'
}

$members = @('manifest.json', 'src/action.js', 'src/content.js', 'src/controller.js', 'src/data.js', 'src/model.js', 'src/theme.js',
  'src/native.css', 'src/page-bridge.js', 'src/queue.js', 'src/sidebar.css', 'src/sidebar.js')
$unpacked = Join-Path $dist ('unpacked-' + $manifest.version_name)
$zip = Join-Path $dist ('bilibili-watchlater-organizer-' + $manifest.version_name + '.zip')
New-Item -ItemType Directory -Path (Join-Path $unpacked 'src') -Force | Out-Null
foreach ($member in $members) {
  Copy-Item -LiteralPath (Join-Path $repo $member) -Destination (Join-Path $unpacked $member) -Force
}

$prefix = (Resolve-Path -LiteralPath $unpacked).Path + [IO.Path]::DirectorySeparatorChar
$actual = @(Get-ChildItem -LiteralPath $unpacked -Recurse -File -Force | ForEach-Object {
  $_.FullName.Substring($prefix.Length).Replace('\', '/')
})
if (Compare-Object ($members | Sort-Object) ($actual | Sort-Object)) {
  throw "Unexpected files in $unpacked. Move unexpected files out and rebuild."
}

Compress-Archive -LiteralPath (Join-Path $unpacked 'manifest.json'), (Join-Path $unpacked 'src') -DestinationPath $zip -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
  $zipped = @($archive.Entries | Where-Object Name | ForEach-Object { $_.FullName.Replace('\', '/') })
  if (Compare-Object ($members | Sort-Object) ($zipped | Sort-Object)) {
    throw 'ZIP contents differ from the extension allowlist.'
  }
} finally {
  $archive.Dispose()
}
Get-FileHash -LiteralPath $zip -Algorithm SHA256
