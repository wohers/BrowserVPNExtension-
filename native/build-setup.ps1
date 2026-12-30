$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$archive = Join-Path $root 'ProxyFromSubscription-Windows-x64.zip'
$setup = Join-Path $root 'ProxyFromSubscription-Setup-x64.exe'
if (!(Test-Path -LiteralPath $archive)) { throw 'Run node package-release.js first.' }
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 /r:System.IO.Compression.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll "/resource:$archive,windows.zip" "/out:$setup" "$PSScriptRoot\Setup.cs"
if ($LASTEXITCODE -ne 0) { throw 'Setup build failed' }
