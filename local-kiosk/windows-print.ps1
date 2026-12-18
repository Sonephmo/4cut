param(
  [ValidateSet('List','Print')][string]$Action,
  [string]$ImagePath,
  [string]$PrinterName,
  [string]$PaperName = '',
  [string]$Landscape = 'false'
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing
if ($Action -eq 'List') {
  $defaultPrinter = New-Object System.Drawing.Printing.PrinterSettings
  $result = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object {
    @{ name = $_; isDefault = ($_ -eq $defaultPrinter.PrinterName) }
  })
  ConvertTo-Json -InputObject $result -Compress
  exit 0
}
if (-not (Test-Path -LiteralPath $ImagePath -PathType Leaf)) { throw 'PRINT_IMAGE_NOT_FOUND' }
$image = [System.Drawing.Image]::FromFile($ImagePath)
$document = New-Object System.Drawing.Printing.PrintDocument
try {
  $document.PrinterSettings.PrinterName = $PrinterName
  if (-not $document.PrinterSettings.IsValid) { throw "PRINTER_NOT_FOUND: $PrinterName" }
  $paper = $null
  foreach ($candidate in $document.PrinterSettings.PaperSizes) {
    if ($PaperName -and $candidate.PaperName -eq $PaperName) { $paper = $candidate; break }
    if (-not $PaperName) {
      $short = [Math]::Min($candidate.Width, $candidate.Height)
      $long = [Math]::Max($candidate.Width, $candidate.Height)
      if ($short -ge 360 -and $short -le 440 -and $long -ge 570 -and $long -le 650) { $paper = $candidate; break }
    }
  }
  if (-not $paper) { throw 'PHOTO_PAPER_NOT_FOUND: Windows 프린터 설정에서 4x6 또는 엽서 용지를 확인하세요.' }
  $document.DefaultPageSettings.PaperSize = $paper
  $document.DefaultPageSettings.Landscape = ($Landscape -eq 'true')
  $document.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0,0,0,0)
  $document.OriginAtMargins = $false
  $document.DocumentName = 'Haesol 4cut - ' + [IO.Path]::GetFileName((Split-Path -Parent $ImagePath))
  $document.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  $script:pageDrawn = $false
  $script:pageError = $null
  $document.add_PrintPage({
    param($sender, $event)
    try {
      $event.Graphics.TranslateTransform(-$event.PageSettings.HardMarginX, -$event.PageSettings.HardMarginY)
      $ratio = [Math]::Min($event.PageBounds.Width / $image.Width, $event.PageBounds.Height / $image.Height)
      $width = [single]($image.Width * $ratio)
      $height = [single]($image.Height * $ratio)
      $x = [single](($event.PageBounds.Width - $width) / 2)
      $y = [single](($event.PageBounds.Height - $height) / 2)
      $event.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $event.Graphics.DrawImage($image, $x, $y, $width, $height)
      $script:pageDrawn = $true
    } catch { $script:pageError = $_.Exception.Message }
    $event.HasMorePages = $false
  })
  $document.Print()
  if ($script:pageError) { throw $script:pageError }
  if (-not $script:pageDrawn) { throw 'PRINT_PAGE_NOT_DRAWN' }
  @{ ok = $true; completion = 'spooled'; printer = $PrinterName; paper = $paper.PaperName } | ConvertTo-Json -Compress
} finally {
  $document.Dispose()
  $image.Dispose()
}
