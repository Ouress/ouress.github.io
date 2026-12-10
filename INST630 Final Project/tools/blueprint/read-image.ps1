param([string]$Source, [string]$Target)

Add-Type -AssemblyName PresentationCore

$in = [System.IO.File]::OpenRead($Source)
try {
    $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($in, [System.Windows.Media.Imaging.BitmapCreateOptions]::None, [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
    $frame = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap($decoder.Frames[0], [System.Windows.Media.PixelFormats]::Rgb24, $null, 0)
    $stride = $frame.PixelWidth * 3
    $bytes = New-Object byte[] ($stride * $frame.PixelHeight)
    $frame.CopyPixels($bytes, $stride, 0)
    [System.IO.File]::WriteAllBytes($Target, $bytes)
    Write-Output "$($frame.PixelWidth) $($frame.PixelHeight)"
} finally {
    $in.Close()
}
