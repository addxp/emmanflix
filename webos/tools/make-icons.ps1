# Gera os icones e imagens de fundo/splash do app webOS (ASCII only).
Add-Type -AssemblyName System.Drawing

$out = Join-Path $PSScriptRoot '..\app'
$out = (Resolve-Path $out).Path

function New-RoundRect([System.Drawing.Drawing2D.GraphicsPath]$path, [single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
}

function New-Icon([int]$size, [string]$file) {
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

  # Letra E branca (marca) desenhada em blocos para ficar nitida em qualquer tamanho
  $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
  $ew = [single]($size * 0.07)                    # espessura das hastes
  $x0 = [single]($size * 0.34)
  $y0 = [single]($size * 0.30)
  $eh = [single]($size * 0.40)                    # altura total
  $ewid = [single]($size * 0.32)                  # largura total
  $g.FillRectangle($white, $x0, $y0, $ew, $eh)                       # haste vertical
  $g.FillRectangle($white, $x0, $y0, $ewid, $ew)                     # topo
  $g.FillRectangle($white, $x0, ($y0 + ($eh - $ew) / 2), ($ewid * 0.86), $ew)  # meio
  $g.FillRectangle($white, $x0, ($y0 + $eh - $ew), $ewid, $ew)       # base

  $g.Dispose()
  $bmp.Save((Join-Path $out $file), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

function Add-Glow([System.Drawing.Graphics]$g, [single]$cx, [single]$cy, [single]$radius, [System.Drawing.Color]$color) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddEllipse($cx - $radius, $cy - $radius, 2 * $radius, 2 * $radius)
  $pBrush = New-Object System.Drawing.Drawing2D.PathGradientBrush($path)
  $pBrush.CenterColor = $color
  $pBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(0, $color.R, $color.G, $color.B))
  # Fallback: usar varios circulos concentricos com alpha decrescente (mais confiavel)
  $g.FillPath($pBrush, $path)
}

function New-Background([string]$file, [bool]$withTagline) {
  $w = 1920; $h = 1080
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

  # Fundo base
  $base = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Rectangle(0, 0, $w, $h)), [System.Drawing.Color]::FromArgb(255, 8, 9, 13), [System.Drawing.Color]::FromArgb(255, 16, 15, 21), [single]120)
  $g.FillRectangle($base, 0, 0, $w, $h)

  # Brilho vermelho difuso (circulos concentricos)
  for ($i = 60; $i -ge 1; $i--) {
    $r = [single](140 + $i * 13)
    $a = [int](2.2 * (61 - $i) / 60)
    if ($a -lt 1) { $a = 1 }
    $col = [System.Drawing.Color]::FromArgb($a, 239, 59, 67)
    $b = New-Object System.Drawing.SolidBrush($col)
    $g.FillEllipse($b, 1560 - $r, 250 - $r, 2 * $r, 2 * $r)
    $b.Dispose()
  }
  for ($i = 50; $i -ge 1; $i--) {
    $r = [single](120 + $i * 11)
    $a = [int](1.8 * (51 - $i) / 50)
    if ($a -lt 1) { $a = 1 }
    $col = [System.Drawing.Color]::FromArgb($a, 239, 59, 67)
    $b = New-Object System.Drawing.SolidBrush($col)
    $g.FillEllipse($b, 180 - $r, 1040 - $r, 2 * $r, 2 * $r)
    $b.Dispose()
  }

  # Faixas diagonais sutis
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(16, 255, 255, 255), 2)
  for ($k = -2; $k -lt 14; $k++) {
    $x = $k * 170
    $g.DrawLine($pen, $x, 1080, $x + 520, 0)
  }
  $pen.Dispose()

  # Escurecer base para leitura
  $shade = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Rectangle(0, 0, $w, $h)), [System.Drawing.Color]::FromArgb(20, 0, 0, 0), [System.Drawing.Color]::FromArgb(150, 5, 5, 8), [single]90)
  $g.FillRectangle($shade, 0, 0, $w, $h)

  # Marca centralizada
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

  $fontBig = New-Object System.Drawing.Font('Bahnschrift', [single]150, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $fontSmall = New-Object System.Drawing.Font('Bahnschrift', [single]34, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $fontTag = New-Object System.Drawing.Font('Bahnschrift', [single]30, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

  # Medir "Emman" e "Flix" para colorir separadamente
  $fmt = [System.Drawing.StringFormat]::GenericTypographic
  $s1 = 'Emman'; $s2 = 'Flix'
  $sz1 = $g.MeasureString($s1, $fontBig, 2000, $fmt)
  $sz2 = $g.MeasureString($s2, $fontBig, 2000, $fmt)
  $total = $sz1.Width + $sz2.Width
  $left = ($w - $total) / 2
  $top = 420
  $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $red = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 239, 59, 67))
  $g.DrawString($s1, $fontBig, $white, $left, $top, $fmt)
  $g.DrawString($s2, $fontBig, $red, ($left + $sz1.Width), $top, $fmt)

  # Linha vermelha
  $lineBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 239, 59, 67))
  $g.FillRectangle($lineBrush, [single](($w - 130) / 2), [single]625, [single]130, [single]6)

  if ($withTagline) {
    $txt = 'STREAMING PESSOAL'
    $sz = $g.MeasureString($txt, $fontSmall, 4000, $fmt)
    $g.DrawString($txt, $fontSmall, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 215, 217, 223))), [single](($w - $sz.Width) / 2), [single]668, $fmt)
  }

  $g.Dispose()
  $bmp.Save((Join-Path $out $file), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

New-Icon 80 'icon.png'
New-Icon 130 'largeIcon.png'
New-Background 'bgImage.png' $false
New-Background 'splash.png' $true

Get-ChildItem $out -Filter *.png | ForEach-Object {
  $img = [System.Drawing.Image]::FromFile($_.FullName)
  "{0}  {1}x{2}  {3} bytes" -f $_.Name, $img.Width, $img.Height, $_.Length
  $img.Dispose()
}
