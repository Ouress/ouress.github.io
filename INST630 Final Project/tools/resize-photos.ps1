param(
    [string]$Plan = "data/photo-plan.json",
    [int]$Large = 1600,
    [int]$Small = 480,
    [int]$Quality = 82
)

Add-Type -AssemblyName PresentationCore

$root = Split-Path $PSScriptRoot -Parent

function Resolve-ProjectPath([string]$Path) {
    if ([System.IO.Path]::IsPathRooted($Path)) {
        return $Path
    }
    return Join-Path $root $Path
}

function Get-Rotation($Frame) {
    try {
        $orientation = $Frame.Metadata.GetQuery('/app1/ifd/{ushort=274}')
    } catch {
        $orientation = $null
    }
    switch ($orientation) {
        3 { return 180 }
        6 { return 90 }
        8 { return 270 }
        default { return 0 }
    }
}

function Save-Resized($Frame, [string]$Target, [int]$MaxSide, [int]$JpegQuality) {
    $scale = [Math]::Min(1.0, $MaxSide / [Math]::Max($Frame.PixelWidth, $Frame.PixelHeight))
    $transform = New-Object System.Windows.Media.TransformGroup
    $transform.Children.Add((New-Object System.Windows.Media.ScaleTransform($scale, $scale)))
    $transform.Children.Add((New-Object System.Windows.Media.RotateTransform(Get-Rotation $Frame)))
    $resized = New-Object System.Windows.Media.Imaging.TransformedBitmap($Frame, $transform)
    $flat = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap($resized, [System.Windows.Media.PixelFormats]::Bgr24, $null, 0)

    $encoder = New-Object System.Windows.Media.Imaging.JpegBitmapEncoder
    $encoder.QualityLevel = $JpegQuality
    $encoder.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($flat))
    $out = [System.IO.File]::Create($Target)
    try { $encoder.Save($out) } finally { $out.Close() }
}

$items = Get-Content -Raw -LiteralPath (Resolve-ProjectPath $Plan) | ConvertFrom-Json
foreach ($item in $items) {
    $source = Resolve-ProjectPath $item.source
    $largeFile = Resolve-ProjectPath $item.large
    $smallFile = Resolve-ProjectPath $item.small
    New-Item -ItemType Directory -Force -Path (Split-Path $largeFile) | Out-Null
    New-Item -ItemType Directory -Force -Path (Split-Path $smallFile) | Out-Null
    $in = [System.IO.File]::OpenRead($source)
    try {
        $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($in, [System.Windows.Media.Imaging.BitmapCreateOptions]::None, [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
        $frame = $decoder.Frames[0]
        Save-Resized $frame $largeFile $Large $Quality
        Save-Resized $frame $smallFile $Small $Quality
        Write-Output ("OK   {0} -> {1} ({2:N0} KB) + small ({3:N0} KB)" -f (Split-Path $source -Leaf), $item.large, ((Get-Item -LiteralPath $largeFile).Length / 1KB), ((Get-Item -LiteralPath $smallFile).Length / 1KB))
    } catch {
        Write-Output "FAIL $($source): $($_.Exception.Message)"
    } finally {
        $in.Close()
    }
}
