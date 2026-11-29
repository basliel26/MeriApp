$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$RepoRoot = Split-Path -Parent $PSScriptRoot
$AssetsDir = Join-Path $RepoRoot 'assets'
if (!(Test-Path $AssetsDir)) {
  New-Item -ItemType Directory -Force -Path $AssetsDir | Out-Null
}

function New-RoundedRectPath {
  param([float]$X, [float]$Y, [float]$W, [float]$H, [float]$R)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $R * 2
  $path.AddArc($X, $Y, $d, $d, 180, 90)
  $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
  $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
  $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Render-MeriIconBitmap {
  param([int]$Size)

  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $s = [float]$Size / 512.0

  # Background rounded squircle
  $bgRect = New-Object System.Drawing.RectangleF((24 * $s), (24 * $s), (464 * $s), (464 * $s))
  $bgPath = New-RoundedRectPath $bgRect.X $bgRect.Y $bgRect.Width $bgRect.Height (108 * $s)
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    [System.Drawing.PointF]::new(0, 0),
    [System.Drawing.PointF]::new($Size, $Size),
    [System.Drawing.Color]::FromArgb(255, 15, 23, 42),
    [System.Drawing.Color]::FromArgb(255, 49, 46, 129)
  )
  $g.FillPath($bgBrush, $bgPath)

  $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(110, 129, 140, 248), [Math]::Max(1.0, 6 * $s))
  $g.DrawPath($borderPen, $bgPath)

  # Step guide card silhouette
  $cardPath = New-RoundedRectPath (96 * $s) (114 * $s) (268 * $s) (202 * $s) (26 * $s)
  $cardBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(28, 255, 255, 255))
  $cardPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(55, 255, 255, 255), [Math]::Max(1.0, 4 * $s))
  $g.FillPath($cardBrush, $cardPath)
  $g.DrawPath($cardPen, $cardPath)

  # Guide lines inside card
  $line1 = New-RoundedRectPath (122 * $s) (148 * $s) (124 * $s) (18 * $s) (9 * $s)
  $line1Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 255, 255, 255))
  $g.FillPath($line1Brush, $line1)

  $line2 = New-RoundedRectPath (122 * $s) (182 * $s) (188 * $s) (14 * $s) (7 * $s)
  $line2Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(100, 255, 255, 255))
  $g.FillPath($line2Brush, $line2)

  $line3 = New-RoundedRectPath (122 * $s) (212 * $s) (144 * $s) (14 * $s) (7 * $s)
  $line3Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(70, 255, 255, 255))
  $g.FillPath($line3Brush, $line3)

  # Interactive hotspot ring
  $cx = 298 * $s
  $cy = 298 * $s
  $rOuter = 72 * $s
  $outerBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46, 56, 189, 248))
  $g.FillEllipse($outerBrush, $cx - $rOuter, $cy - $rOuter, $rOuter * 2, $rOuter * 2)

  $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 56, 189, 248), [Math]::Max(1.5, 10 * $s))
  $g.DrawEllipse($ringPen, $cx - $rOuter, $cy - $rOuter, $rOuter * 2, $rOuter * 2)

  $rInner = 34 * $s
  $innerBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(100, 56, 189, 248))
  $g.FillEllipse($innerBrush, $cx - $rInner, $cy - $rInner, $rInner * 2, $rInner * 2)

  # Crisp cursor polygon clicking hotspot
  $pts = @(
    [System.Drawing.PointF]::new(294 * $s, 294 * $s),
    [System.Drawing.PointF]::new(424 * $s, 344 * $s),
    [System.Drawing.PointF]::new(366 * $s, 368 * $s),
    [System.Drawing.PointF]::new(398 * $s, 424 * $s),
    [System.Drawing.PointF]::new(366 * $s, 442 * $s),
    [System.Drawing.PointF]::new(334 * $s, 386 * $s),
    [System.Drawing.PointF]::new(296 * $s, 426 * $s)
  )
  $cursorBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $cursorPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 15, 23, 42), [Math]::Max(1.0, 9 * $s))
  $cursorPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.FillPolygon($cursorBrush, $pts)
  $g.DrawPolygon($cursorPen, $pts)

  $g.Dispose()
  return $bmp
}

# Save 256px PNG
$png256 = Render-MeriIconBitmap 256
$pngPath = Join-Path $AssetsDir 'meriapp.png'
$png256.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$png256.Dispose()

# Save multi-size PNG-backed ICO (16, 24, 32, 48, 64, 128, 256)
$sizes = @(16, 24, 32, 48, 64, 128, 256)
$entries = New-Object System.Collections.Generic.List[object]

foreach ($sz in $sizes) {
  $bmp = Render-MeriIconBitmap $sz
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $entries.Add(@{ Size = $sz; Bytes = $ms.ToArray() })
  $ms.Dispose()
}

$icoPath = Join-Path $AssetsDir 'meriapp.ico'
$fs = New-Object System.IO.FileStream($icoPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)

# ICONDIR header
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$entries.Count)

$offset = 6 + (16 * $entries.Count)
foreach ($entry in $entries) {
  $dim = if ($entry.Size -ge 256) { [byte]0 } else { [byte]$entry.Size }
  $bw.Write($dim)
  $bw.Write($dim)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([uint16]1)
  $bw.Write([uint16]32)
  $bw.Write([uint32]$entry.Bytes.Length)
  $bw.Write([uint32]$offset)
  $offset += $entry.Bytes.Length
}

foreach ($entry in $entries) {
  $bw.Write($entry.Bytes)
}

$bw.Flush()
$bw.Close()
$fs.Close()

Write-Host "Generated $pngPath and $icoPath"
