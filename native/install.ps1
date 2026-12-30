param([ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,[switch]$Uninstall)
$ErrorActionPreference='Stop'
$name='org.proxyfromsubscription.xray'
$bin=Join-Path $PSScriptRoot 'bin'
$hostExe=Join-Path $bin 'ProxyHost.exe'
if(!$Uninstall){
    if(!(Test-Path -LiteralPath $hostExe)){throw 'Build native component first with native\build.ps1'}
    if((Get-FileHash -LiteralPath (Join-Path $bin 'xray.exe')).Hash -ne 'AE822A90C80378365C4656B6606B3F226D36AA7CD4C1255C37FB8F031FCAB3EB'){throw 'Invalid Xray executable'}
    if(!$ExtensionId){
        $folder=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\dist\chrome')).Path
        $digest=[Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($folder))
        $ExtensionId=-join ($digest[0..15] | ForEach-Object {[char](97+($_ -shr 4));[char](97+($_ -band 15))})
    }
    Write-Output "Chrome / Edge ID: $ExtensionId"
}
foreach($browser in 'Google\Chrome','Microsoft\Edge','Mozilla'){
    $isFF=$browser -eq 'Mozilla'
    $file=if($isFF){'firefox.json'}else{'chrome.json'}
    $path=Join-Path $bin $file
    $key="HKCU:\Software\$browser\NativeMessagingHosts\$name"
    if(Test-Path -LiteralPath $key){
        if((Get-Item -LiteralPath $key).GetValue('') -ne $path){throw "Different installation already registered: $key"}
        if($Uninstall){Remove-Item -LiteralPath $key; continue}
    }
    if($Uninstall){continue}
    $manifest=@{name=$name;description='ProxyFromSubscription Xray';path=$hostExe;type='stdio'}
    if($isFF){$manifest.allowed_extensions=@('proxy-from-subscription@local.extension')}
    else{$manifest.allowed_origins=@("chrome-extension://$ExtensionId/")}
    [IO.File]::WriteAllText($path,($manifest | ConvertTo-Json),[Text.UTF8Encoding]::new($false))
    New-Item -Path $key -Force | Out-Null
    Set-Item -LiteralPath $key -Value $path
    Write-Output "$browser -> $path"
}
