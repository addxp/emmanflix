# Gera pc\EmmanFlix.ico (icone do app para PC) com o mesmo visual do icone do Android:
# quadrado arredondado em degrade vermelho com triangulo de play branco sobre fundo escuro.
# Tamanhos: 16, 24, 32, 48, 64, 128 (DIB 32 bits) e 256 (PNG).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$code = @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class EmmanFlixPcIcon
{
    public static void Build(string outputPath)
    {
        int[] sizes = new int[] { 16, 24, 32, 48, 64, 128, 256 };
        byte[][] images = new byte[sizes.Length][];
        for (int i = 0; i < sizes.Length; i++)
        {
            using (Bitmap bmp = Render(sizes[i]))
            {
                images[i] = sizes[i] >= 256 ? PngBytes(bmp) : DibBytes(bmp);
            }
        }
        using (FileStream fs = new FileStream(outputPath, FileMode.Create, FileAccess.Write))
        using (BinaryWriter w = new BinaryWriter(fs))
        {
            w.Write((short)0);
            w.Write((short)1);
            w.Write((short)sizes.Length);
            int offset = 6 + 16 * sizes.Length;
            for (int i = 0; i < sizes.Length; i++)
            {
                int s = sizes[i];
                w.Write((byte)(s >= 256 ? 0 : s));
                w.Write((byte)(s >= 256 ? 0 : s));
                w.Write((byte)0);
                w.Write((byte)0);
                w.Write((short)1);
                w.Write((short)32);
                w.Write(images[i].Length);
                w.Write(offset);
                offset += images[i].Length;
            }
            for (int i = 0; i < images.Length; i++) w.Write(images[i]);
        }
    }

    private static Bitmap Render(int size)
    {
        Bitmap bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.Clear(Color.FromArgb(255, 10, 10, 13));
            float s = size;
            using (GraphicsPath tile = Rounded(new RectangleF(s * 0.09f, s * 0.09f, s * 0.82f, s * 0.82f), s * 0.82f * 0.24f))
            using (LinearGradientBrush brush = new LinearGradientBrush(new RectangleF(0, 0, s, s),
                Color.FromArgb(255, 255, 138, 107), Color.FromArgb(255, 217, 43, 58), 45f))
            {
                ColorBlend blend = new ColorBlend(3);
                blend.Colors = new Color[]
                {
                    Color.FromArgb(255, 255, 138, 107),
                    Color.FromArgb(255, 255, 84, 73),
                    Color.FromArgb(255, 217, 43, 58)
                };
                blend.Positions = new float[] { 0f, 0.5f, 1f };
                brush.InterpolationColors = blend;
                g.FillPath(brush, tile);
            }
            using (SolidBrush white = new SolidBrush(Color.White))
            {
                PointF[] pts = new PointF[]
                {
                    new PointF(s * 0.40f, s * 0.31f),
                    new PointF(s * 0.40f, s * 0.69f),
                    new PointF(s * 0.72f, s * 0.50f)
                };
                g.FillPolygon(white, pts);
            }
        }
        return bmp;
    }

    private static GraphicsPath Rounded(RectangleF r, float radius)
    {
        GraphicsPath p = new GraphicsPath();
        float d = radius * 2f;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    private static byte[] PngBytes(Bitmap bmp)
    {
        using (MemoryStream ms = new MemoryStream())
        {
            bmp.Save(ms, ImageFormat.Png);
            return ms.ToArray();
        }
    }

    private static byte[] DibBytes(Bitmap bmp)
    {
        int w = bmp.Width;
        int h = bmp.Height;
        BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        byte[] pixels = new byte[w * h * 4];
        try
        {
            for (int y = 0; y < h; y++)
            {
                Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), pixels, y * w * 4, w * 4);
            }
        }
        finally
        {
            bmp.UnlockBits(data);
        }
        int maskStride = ((w + 31) / 32) * 4;
        int maskSize = maskStride * h;
        using (MemoryStream ms = new MemoryStream())
        using (BinaryWriter bw = new BinaryWriter(ms))
        {
            bw.Write(40);
            bw.Write(w);
            bw.Write(h * 2);
            bw.Write((short)1);
            bw.Write((short)32);
            bw.Write(0);
            bw.Write(w * h * 4 + maskSize);
            bw.Write(0);
            bw.Write(0);
            bw.Write(0);
            bw.Write(0);
            for (int y = h - 1; y >= 0; y--)
            {
                bw.Write(pixels, y * w * 4, w * 4);
            }
            byte[] mask = new byte[maskSize];
            for (int y = 0; y < h; y++)
            {
                int srcY = h - 1 - y;
                for (int x = 0; x < w; x++)
                {
                    if (pixels[(srcY * w + x) * 4 + 3] < 128)
                    {
                        mask[y * maskStride + (x / 8)] |= (byte)(0x80 >> (x % 8));
                    }
                }
            }
            bw.Write(mask);
            return ms.ToArray();
        }
    }
}
'@

Add-Type -TypeDefinition $code -ReferencedAssemblies 'System.Drawing'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $root 'EmmanFlix.ico'
[EmmanFlixPcIcon]::Build($out)
Write-Output ("icone gerado: {0} ({1} bytes)" -f $out, (Get-Item $out).Length)
