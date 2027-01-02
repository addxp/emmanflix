# Gera o icone do app Samsung/Tizen (117x117 px, PNG 32 bits com alpha), ASCII only.
Add-Type -AssemblyName System.Drawing

$out = Join-Path $PSScriptRoot '..\app'
$out = (Resolve-Path $out).Path
$size = 117

function New-RoundRect([System.Drawing.Drawing2D.GraphicsPath]$path, [single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
}

$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

# Fundo escuro
$bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 10, 10, 13))
$g.FillRectangle($bg, 0, 0, $size, $size)

# Bloco vermelho com gradiente
$pad = [single]($size * 0.11)
$rect = New-Object System.Drawing.RectangleF($pad, $pad, ($size - 2 * $pad), ($size - 2 * $pad))
$gp = New-Object System.Drawing.Drawing2D.GraphicsPath
$rad = [single]($size * 0.2)
New-RoundRect $gp $rect.X $rect.Y $rect.Width $rect.Height $rad
$c1 = [System.Drawing.Color]::FromArgb(255, 255, 96, 80)
$c2 = [System.Drawing.Color]::FromArgb(255, 211, 31, 44)
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $c1, $c2, [single]45)
$g.FillPath($brush, $gp)

# Letra E branca (marca) desenhada em blocos
$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
$ew = [single]($size * 0.07)
$x0 = [single]($size * 0.34)
$y0 = [single]($size * 0.30)
$eh = [single]($size * 0.40)
$ewid = [single]($size * 0.32)
$g.FillRectangle($white, $x0, $y0, $ew, $eh)
$g.FillRectangle($white, $x0, $y0, $ewid, $ew)
$g.FillRectangle($white, $x0, ($y0 + ($eh - $ew) / 2), ($ewid * 0.86), $ew)
$g.FillRectangle($white, $x0, ($y0 + $eh - $ew), $ewid, $ew)

$g.Dispose()
$bmp.Save((Join-Path $out 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

$img = [System.Drawing.Image]::FromFile((Join-Path $out 'icon.png'))
"icon.png  {0}x{1}" -f $img.Width, $img.Height
$img.Dispose()
