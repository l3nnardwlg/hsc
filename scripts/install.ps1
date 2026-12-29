# Install the HSC CLI (hsc.exe) on Windows from GitHub Releases.
# Usage: irm https://raw.githubusercontent.com/l3nnardwlg/hsc/main/scripts/install.ps1 | iex
$ErrorActionPreference = "Stop"

$Repo = if ($env:HSC_REPO) { $env:HSC_REPO } else { "l3nnardwlg/hsc" }
$InstallDir = if ($env:HSC_INSTALL_DIR) { $env:HSC_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\hsc\bin" }
$Version = if ($env:HSC_VERSION) { $env:HSC_VERSION } else { "latest" }

$Arch = switch ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLower()) {
  "x64"   { "amd64" }
  "arm64" { "arm64" }
  default { throw "Unsupported architecture: $_" }
}

if ($Version -eq "latest") {
  $Release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest"
  $Tag = $Release.tag_name
} else {
  $Tag = $Version
}

$Ver = $Tag.TrimStart("v")
$Archive = "hsc_${Ver}_windows_${Arch}.zip"
$Url = "https://github.com/$Repo/releases/download/$Tag/$Archive"

$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("hsc-install-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir -Force | Out-Null

try {
  $ZipPath = Join-Path $TmpDir $Archive
  Write-Host "Downloading $Url..."
  Invoke-WebRequest -Uri $Url -OutFile $ZipPath
  Expand-Archive -Path $ZipPath -DestinationPath $TmpDir -Force

  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  Copy-Item -Path (Join-Path $TmpDir "hsc.exe") -Destination (Join-Path $InstallDir "hsc.exe") -Force

  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not ($UserPath -split ";" | Where-Object { $_ -eq $InstallDir })) {
    [Environment]::SetEnvironmentVariable("Path", "$UserPath;$InstallDir", "User")
    Write-Host "Added $InstallDir to user PATH (restart your terminal to pick it up)."
  }

  Write-Host "Installed hsc.exe to $InstallDir"
  & (Join-Path $InstallDir "hsc.exe") version
} finally {
  Remove-Item -Path $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
}
