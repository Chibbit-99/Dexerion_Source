param(
  [Parameter(Mandatory)] [string] $Preview,
  [Parameter(Mandatory)] [string] $Candidate,
  [Parameter(Mandatory)] [string] $Version
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Run only in a clean GitHub-hosted Windows runner.'
}
$Preview = (Resolve-Path -LiteralPath $Preview).Path
$Candidate = (Resolve-Path -LiteralPath $Candidate).Path
$installDir = Join-Path $env:RUNNER_TEMP ("Dexerion Lifecycle Ω " + [Guid]::NewGuid().ToString('N'))
$appData = [Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
$userProfile = [Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
if (!$appData -or !$userProfile -or !$appData.StartsWith($userProfile + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Expected a local profile owned by the disposable runner.'
}
$env:DEX_LIFECYCLE_APPDATA = $appData
$env:DEX_LIFECYCLE_PROFILE = Join-Path $appData 'Dexerion'
$env:DEX_LIFECYCLE_EXECUTABLE = Join-Path $installDir 'Dexerion.exe'
if (Test-Path -LiteralPath $env:DEX_LIFECYCLE_PROFILE) {
  throw 'A default Dexerion profile is already present. Nothing will be installed or modified.'
}

function Install-Setup([string] $Installer) {
  # NSIS: /D is intentionally unquoted and last.
  $setup = Start-Process -FilePath $Installer -ArgumentList "/S /D=$installDir" -Wait -PassThru
  if ($setup.ExitCode -ne 0) { throw "Installer exited with code $($setup.ExitCode)" }
  if (!(Test-Path -LiteralPath $env:DEX_LIFECYCLE_EXECUTABLE -PathType Leaf)) { throw 'Installed executable not found' }
}
function Invoke-Stage([string] $Stage, [string] $ExpectedVersion) {
  $env:DEX_LIFECYCLE_STAGE = $Stage
  $env:DEX_LIFECYCLE_VERSION = $ExpectedVersion
  npx --no-install playwright test e2e/installer-lifecycle.spec.js
  if ($LASTEXITCODE -ne 0) { throw "$Stage browser validation exited $LASTEXITCODE" }
}

Install-Setup $Preview
Invoke-Stage preview '1.0.0-preview.1'
Install-Setup $Candidate
Invoke-Stage upgraded $Version

$uninstaller = Join-Path $installDir 'Uninstall Dexerion.exe'
$uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru
if ($uninstall.ExitCode -ne 0) { throw "Uninstaller exited with code $($uninstall.ExitCode)" }
$elapsed = [System.Diagnostics.Stopwatch]::StartNew()
while ((Test-Path -LiteralPath $env:DEX_LIFECYCLE_EXECUTABLE) -and $elapsed.Elapsed.TotalSeconds -lt 30) {
  Start-Sleep -Milliseconds 200
}
if (Test-Path -LiteralPath $env:DEX_LIFECYCLE_EXECUTABLE) { throw 'Uninstall did not remove the binary' }
if (!(Test-Path -LiteralPath (Join-Path $env:DEX_LIFECYCLE_PROFILE 'settings.json') -PathType Leaf)) {
  throw 'Uninstall removed the active profile settings'
}
Install-Setup $Candidate
Invoke-Stage reinstalled $Version
