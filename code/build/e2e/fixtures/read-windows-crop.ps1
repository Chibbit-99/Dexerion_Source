param([Parameter(Mandatory=$true)][int]$X, [Parameter(Mandatory=$true)][int]$Y)
$ErrorActionPreference = 'Stop'
# Receive physical coordinates from screen.dipToScreenPoint. Opt into DPI
# awareness before using GDI; the CI probe restricts itself to one display.
Add-Type @'
using System.Runtime.InteropServices;
public static class TestCropDpi {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][TestCropDpi]::SetProcessDPIAware()
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
$crop = [System.Drawing.Rectangle]::new($X, $Y, 6, 6)
if (-not [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Contains($crop)) {
  throw 'Synthetic crop does not fit the primary screen'
}
$bitmap = [System.Drawing.Bitmap]::new(6, 6)
try {
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    # Copy only the requested on-screen rectangle, not a window/screen image.
    $graphics.CopyFromScreen($X, $Y, 0, 0, $crop.Size)
  } finally {
    $graphics.Dispose()
  }
  $pixels = @()
  for ($v = 0; $v -lt 6; $v++) {
    for ($u = 0; $u -lt 6; $u++) {
      $p = $bitmap.GetPixel($u, $v)
      $pixels += ,@([int]$p.R, [int]$p.G, [int]$p.B)
    }
  }
  ConvertTo-Json -InputObject $pixels -Compress
} finally {
  $bitmap.Dispose()
}
