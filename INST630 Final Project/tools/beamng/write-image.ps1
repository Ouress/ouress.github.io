param([string]$Source, [string]$Target, [int]$Width, [int]$Height, [int]$Quality = 85)

Add-Type -AssemblyName PresentationCore

$bytes = [System.IO.File]::ReadAllBytes($Source)
$stride = $Width * 3
$bitmap = [System.Windows.Media.Imaging.BitmapSource]::Create($Width, $Height, 96, 96, [System.Windows.Media.PixelFormats]::Rgb24, $null, $bytes, $stride)
$encoder = New-Object System.Windows.Media.Imaging.JpegBitmapEncoder
$encoder.QualityLevel = $Quality
$encoder.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
$out = [System.IO.File]::Create($Target)
try { $encoder.Save($out) } finally { $out.Close() }
