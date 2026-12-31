Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$res = Join-Path $root 'app\src\main\res'

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

$sizes = @{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }

foreach ($key in $sizes.Keys) {
    $s = [single]$sizes[$key]
    $bmp = New-Object System.Drawing.Bitmap ([int]$s), ([int]$s)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.ColorTranslator]::FromHtml('#0A0A0D'))

    $inset = $s * 0.09
    $tile = $s - ($inset * 2)
    $radius = $tile * 0.24
    $tilePath = New-RoundedPath $inset $inset $tile $tile $radius
    $rect = New-Object System.Drawing.RectangleF 0, 0, $s, $s
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.ColorTranslator]::FromHtml('#FF8A6B')), ([System.Drawing.ColorTranslator]::FromHtml('#D92B3A')), 45
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
    $blend.Colors = @(
        [System.Drawing.ColorTranslator]::FromHtml('#FF8A6B'),
        [System.Drawing.ColorTranslator]::FromHtml('#FF5449'),
        [System.Drawing.ColorTranslator]::FromHtml('#D92B3A')
    )
    $blend.Positions = @(0.0, 0.5, 1.0)
    $brush.InterpolationColors = $blend
    $g.FillPath($brush, $tilePath)

    $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
    $pts = @(
        (New-Object System.Drawing.PointF ([single]($s * 0.40)), ([single]($s * 0.31))),
        (New-Object System.Drawing.PointF ([single]($s * 0.40)), ([single]($s * 0.69))),
        (New-Object System.Drawing.PointF ([single]($s * 0.72)), ([single]($s * 0.50)))
    )
    $g.FillPolygon($white, $pts)

    $dir = Join-Path $res ("mipmap-" + $key)
    New-Item -ItemType Directory -Force $dir | Out-Null
    $out = Join-Path $dir 'ic_launcher.png'
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose(); $brush.Dispose(); $white.Dispose(); $tilePath.Dispose()
    Write-Output ("{0} {1}x{1}" -f $out, $sizes[$key])
}
