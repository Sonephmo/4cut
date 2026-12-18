$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$bitmap = New-Object System.Drawing.Bitmap(1200,1800)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
try {
  $graphics.Clear([Drawing.Color]::White)
  $font = New-Object Drawing.Font('Arial',42)
  $pen = New-Object Drawing.Pen([Drawing.Color]::Black,4)
  $graphics.DrawRectangle($pen,20,20,1160,1760)
  $graphics.DrawString('HAESOL 4CUT',[Drawing.Font]$font,[Drawing.Brushes]::Black,80,80)
  $graphics.DrawString('CP1500 / 4 x 6 TEST',[Drawing.Font]$font,[Drawing.Brushes]::Black,80,160)
  $graphics.FillRectangle([Drawing.Brushes]::Red,80,320,340,240)
  $graphics.FillRectangle([Drawing.Brushes]::Green,430,320,340,240)
  $graphics.FillRectangle([Drawing.Brushes]::Blue,780,320,340,240)
  $graphics.DrawString('TOP',[Drawing.Font]$font,[Drawing.Brushes]::Black,80,680)
  $graphics.DrawString('BOTTOM',[Drawing.Font]$font,[Drawing.Brushes]::Black,80,1600)
  $bitmap.Save((Join-Path $PSScriptRoot 'test-print.png'),[Drawing.Imaging.ImageFormat]::Png)
  New-Item -ItemType Directory -Path (Join-Path $PSScriptRoot 'tests') -Force | Out-Null
  $bitmap.Save((Join-Path $PSScriptRoot 'tests\fixture.jpg'),[Drawing.Imaging.ImageFormat]::Jpeg)
} finally { $graphics.Dispose(); $bitmap.Dispose() }
