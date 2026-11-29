param(
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$NativeDir = Join-Path $RepoRoot 'src\native'
$Source = Join-Path $NativeDir 'MeriCapture.cs'
$Output = Join-Path $NativeDir 'MeriCapture.exe'

$Csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$WpfDir = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF'
$FxDir = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
$WinMetaDir = 'C:\Windows\System32\WinMetadata'

if (!(Test-Path $Csc)) {
  throw "Built-in C# compiler not found at $Csc"
}

$Refs = @(
  (Join-Path $FxDir 'System.dll'),
  (Join-Path $FxDir 'System.Core.dll'),
  (Join-Path $FxDir 'System.Drawing.dll'),
  (Join-Path $FxDir 'System.Windows.Forms.dll'),
  (Join-Path $FxDir 'System.Web.Extensions.dll'),
  (Join-Path $FxDir 'System.Runtime.dll'),
  (Join-Path $FxDir 'System.Runtime.WindowsRuntime.dll'),
  (Join-Path $FxDir 'System.Runtime.InteropServices.WindowsRuntime.dll'),
  (Join-Path $WpfDir 'WindowsBase.dll'),
  (Join-Path $WpfDir 'UIAutomationClient.dll'),
  (Join-Path $WpfDir 'UIAutomationTypes.dll'),
  (Join-Path $WinMetaDir 'Windows.Foundation.winmd'),
  (Join-Path $WinMetaDir 'Windows.Graphics.winmd'),
  (Join-Path $WinMetaDir 'Windows.Media.winmd'),
  (Join-Path $WinMetaDir 'Windows.Storage.winmd'),
  (Join-Path $WinMetaDir 'Windows.Globalization.winmd')
)

$RefArgs = $Refs | ForEach-Object { "/reference:$_" }

& $Csc /nologo /target:exe /optimize+ /platform:x64 "/out:$Output" @RefArgs $Source
if ($LASTEXITCODE -ne 0) {
  throw "MeriCapture compilation failed with exit code $LASTEXITCODE"
}

if (!$Quiet) {
  $size = (Get-Item $Output).Length
  Write-Host "Built $Output ($size bytes)"
}
