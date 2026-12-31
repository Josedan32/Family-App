<#
Copies the production database to a folder of this computer. See docs/backups.md.

The address is asked for and never shown, stored or put in the arguments of a
process: it reaches pg_dump through the container's standard input.
#>
param([Parameter(Mandatory = $true)][string]$Destination)

$ErrorActionPreference = 'Stop'
$image = 'postgres:16'

function Resolve-Link([string]$Path) {
    $current = [IO.Path]::GetPathRoot($Path)
    foreach ($part in $Path.Substring($current.Length).Split('\', [StringSplitOptions]::RemoveEmptyEntries)) {
        $current = Join-Path $current $part
        $item = Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
        if ($item -and $item.LinkType -in 'Junction', 'SymbolicLink') {
            $target = [string]@($item.Target)[0]
            if (-not [IO.Path]::IsPathRooted($target)) {
                $target = Join-Path (Split-Path $current -Parent) $target
            }
            $current = Resolve-Link ([IO.Path]::GetFullPath($target))
        }
    }
    $current
}

function Assert-PrivateFolder([string]$Path) {
    $synced = @($env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial) +
        @(Get-ItemProperty 'HKCU:\Software\Microsoft\OneDrive\Accounts\*' -ErrorAction SilentlyContinue |
            ForEach-Object { $_.UserFolder }) | Where-Object { $_ } | ForEach-Object { $_.TrimEnd('\') }
    for ($folder = $Path; $folder; $folder = Split-Path $folder -Parent) {
        if ((Split-Path $folder -Leaf) -match '^OneDrive( - .*)?$' -or $folder.TrimEnd('\') -in $synced) {
            throw 'La carpeta de destino está en OneDrive y la copia se subiría a la nube. Elige otra.'
        }
        if (Test-Path -LiteralPath (Join-Path $folder '.git')) {
            throw 'La carpeta de destino está dentro de un repositorio git y la copia podría publicarse. Elige otra.'
        }
    }
}

# What pg_dump needs from the address, one value per line.
function Read-Connection {
    $secure = Read-Host 'Pega la cadena de conexión directa de Neon (no se verá)' -AsSecureString
    $text = (New-Object Net.NetworkCredential('', $secure)).Password.Trim(" `t'`"".ToCharArray())
    $uri = $null
    if ($text -notmatch '^postgres(ql)?(\+asyncpg)?://' -or
        -not [Uri]::TryCreate($text, [UriKind]::Absolute, [ref]$uri) -or
        -not $uri.UserInfo.Contains(':') -or $uri.AbsolutePath.Length -lt 2) {
        throw 'Eso no es una cadena de conexión completa: postgresql://usuario:clave@servidor/base'
    }
    if ($uri.Host -match '-pooler') {
        throw 'Esa dirección lleva "-pooler". En Neon, en Connect, apaga "Connection pooling" y copia la directa.'
    }
    $user, $password = $uri.UserInfo.Split(':', 2)
    $options = @{ sslmode = 'require'; channel_binding = 'prefer' }
    foreach ($pair in $uri.Query.TrimStart('?').Split('&')) {
        $name, $value = $pair.Split('=', 2)
        if ($name -eq 'ssl') { $name = 'sslmode' }
        if ($value -and $options.ContainsKey($name)) { $options[$name] = $value }
    }
    $port = if ($uri.Port -gt 0) { $uri.Port } else { 5432 }
    $values = @($uri.Host, $port, $user, $password, $uri.AbsolutePath.Substring(1),
        $options.sslmode, $options.channel_binding) | ForEach-Object { [Uri]::UnescapeDataString($_) }
    if ($values -match '[\r\n\0]') { throw 'La cadena de conexión trae un salto de línea.' }
    $values
}

$name = "family-backup-$([guid]::NewGuid().ToString('N').Substring(0, 12))"
$partial = $null
$started = $false
try {
    $folder = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
    Assert-PrivateFolder $folder
    $folder = Resolve-Link $folder
    Assert-PrivateFolder $folder

    cmd /c 'docker info >nul 2>&1'
    if ($LASTEXITCODE) { throw 'Docker no responde. Abre Docker Desktop y vuelve a intentarlo.' }

    $values = Read-Connection
    New-Item -ItemType Directory -Force -Path $folder | Out-Null

    $file = "family-hub-$(Get-Date -Format 'yyyy-MM-dd-HHmmss').dump"
    $final = Join-Path $folder $file
    $partial = "$final.partial"
    if ((Test-Path -LiteralPath $final) -or (Test-Path -LiteralPath $partial)) {
        $partial = $null
        throw "Ya existe $final. No se sobrescribe ninguna copia."
    }

    # The first line is thrown away: Windows may put a byte order mark in it.
    $inside = 'read -r skip; for name in PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGCHANNELBINDING; ' +
        'do IFS= read -r $name; export $name; done; ' +
        'pg_dump --format=custom --file=/backup/$0 || exit 1; ' +
        'pg_restore --list /backup/$0 | grep -c TABLE.DATA.public.alembic_version >/dev/null || exit 3'
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = 'docker'
    $start.Arguments = "run --rm -i --name $name -e PGCONNECT_TIMEOUT=30 " +
        "-v `"$($folder.TrimEnd('\'))\:/backup`" $image sh -c `"$inside`" $file.partial"
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = $true

    Write-Host 'Copiando la base de datos...'
    $started = $true
    $process = [Diagnostics.Process]::Start($start)
    $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes("`n" + ($values -join "`n") + "`n")
    $process.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
    $process.StandardInput.BaseStream.Flush()
    $process.StandardInput.Close()
    while (-not $process.WaitForExit(500)) { }

    if ($process.ExitCode -eq 3) { throw 'Esa base no es la de Family Hub: no tiene la tabla alembic_version.' }
    if ($process.ExitCode) { throw 'No se pudo hacer la copia. El motivo está arriba.' }
    Move-Item -LiteralPath $partial -Destination $final
    $partial = $null

    Write-Host "Copia hecha: $final ($([math]::Ceiling((Get-Item -LiteralPath $final).Length / 1KB)) KB)" -ForegroundColor Green
    Write-Host 'Falta comprobarla con check_backup.ps1.'
}
catch {
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    if ($started) { cmd /c "docker rm -f -v $name >nul 2>&1" }
    if ($partial -and (Test-Path -LiteralPath $partial)) { Remove-Item -LiteralPath $partial }
    $values = $null
    $bytes = $null
}
exit 0
