$ErrorActionPreference='Stop'
$bin=Join-Path $PSScriptRoot 'bin'
$archive=Join-Path $PSScriptRoot 'core.zip'
if(!(Test-Path -LiteralPath $archive)){
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/XTLS/Xray-core/releases/download/v26.12.22/Xray-windows-64.zip' -OutFile $archive
}
if((Get-FileHash -LiteralPath $archive).Hash -ne '911102B2E68F91E38C44A54081657C25C586A1F4119A809B68E24C2E382A369D'){
    throw 'Xray archive SHA256 mismatch'
}
New-Item -ItemType Directory -Force -Path $bin | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[System.IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($name in 'xray.exe','LICENSE','README.md'){
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($name),(Join-Path $bin $name),$true)
    }
} finally {$zip.Dispose()}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /platform:x64 /r:System.Security.dll /r:System.Web.Extensions.dll "/out:$bin\ProxyHost.exe" "$PSScriptRoot\Host.cs"
if ($LASTEXITCODE -ne 0){throw 'Native build failed'}
