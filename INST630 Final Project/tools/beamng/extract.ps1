param([string]$Zip, [string]$Target)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$keep = '\.(dae|jbeam|pc|json)$'
$archive = [System.IO.Compression.ZipFile]::OpenRead($Zip)
$count = 0
try {
    foreach ($entry in $archive.Entries) {
        $name = $entry.FullName
        if ($name -notmatch $keep -or $name -match '^vehicles/common/' -or $name -match '^art/' -or $name -match '\.\.') { continue }
        if ($name -match '\.json$' -and $name -notmatch '(materials\.json|info[^/]*\.json)$') { continue }
        $path = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Target, $name))
        if (-not $path.StartsWith([System.IO.Path]::GetFullPath($Target))) { continue }
        [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($path)) | Out-Null
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $path, $true)
        $count++
    }
} finally { $archive.Dispose() }
"$count files"
