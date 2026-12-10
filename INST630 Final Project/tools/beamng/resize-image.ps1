param([string]$Source, [string]$Target, [int]$MaxSide = 1024, [int]$Quality = 85, [switch]$Jpeg)

Add-Type -AssemblyName PresentationCore

$in = [System.IO.File]::OpenRead($Source)
try {
    $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($in, [System.Windows.Media.Imaging.BitmapCreateOptions]::None, [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
    $frame = $decoder.Frames[0]
    $scale = [Math]::Min(1.0, $MaxSide / [Math]::Max($frame.PixelWidth, $frame.PixelHeight))
    $resized = New-Object System.Windows.Media.Imaging.TransformedBitmap($frame, (New-Object System.Windows.Media.ScaleTransform($scale, $scale)))

    if ($Jpeg -or $decoder -is [System.Windows.Media.Imaging.JpegBitmapDecoder]) {
        $resized = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap($resized, [System.Windows.Media.PixelFormats]::Bgr24, $null, 0)
        $encoder = New-Object System.Windows.Media.Imaging.JpegBitmapEncoder
        $encoder.QualityLevel = $Quality
    } else {
        $encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    }
    $encoder.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($resized))
    $out = [System.IO.File]::Create($Target)
    try { $encoder.Save($out) } finally { $out.Close() }
    Write-Output "$($resized.PixelWidth) $($resized.PixelHeight)"
} finally {
    $in.Close()
}
