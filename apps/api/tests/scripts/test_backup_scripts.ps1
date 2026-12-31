<#
Runs both backup scripts against a local database with sample data. Not part of
CI: it needs Windows, Docker and a seeded database (make db, migrate, seed).

    powershell -ExecutionPolicy Bypass -File tests\scripts\test_backup_scripts.ps1 -Port 5432
#>
param([int]$Port = 5432)

$scripts = Join-Path $PSScriptRoot '..\..\scripts' | Resolve-Path
$work = Join-Path ([IO.Path]::GetTempPath()) "family-backup-test-$([guid]::NewGuid().ToString('N'))"
$destination = Join-Path $work 'copias de prueba'
$password = 'family'
$local = "postgresql://family:$password@host.docker.internal:$Port/family?sslmode=disable"
$script:failures = 0

function Assert-That([string]$Name, [bool]$Condition, [string]$Detail = '') {
    if ($Condition) { Write-Host "ok    $Name"; return }
    $script:failures++
    Write-Host "FAIL  $Name" -ForegroundColor Red
    if ($Detail) { Write-Host $Detail }
}

# The backup script asks for the address; here the question is answered for it.
function Invoke-Backup([string]$Connection, [string]$Folder) {
    $env:FAMILY_TEST_CONNECTION = $Connection
    $env:FAMILY_TEST_FOLDER = $Folder
    $command = "function Read-Host { ConvertTo-SecureString `$env:FAMILY_TEST_CONNECTION -AsPlainText -Force }; " +
        "& '$scripts\backup_database.ps1' -Destination `$env:FAMILY_TEST_FOLDER; exit `$LASTEXITCODE"
    $output = cmd /c "powershell -NoProfile -ExecutionPolicy Bypass -Command `"$command`" 2>&1" | Out-String
    @{ Code = $LASTEXITCODE; Output = $output }
}

function Invoke-Check([string]$File) {
    $output = cmd /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$scripts\check_backup.ps1`" `"$File`" 2>&1" | Out-String
    @{ Code = $LASTEXITCODE; Output = $output }
}

function Get-Leftover { @(docker ps -aq --filter 'name=family-backup-' --filter 'name=family-check-').Count }

try {
    New-Item -ItemType Directory $work | Out-Null

    $made = Invoke-Backup $local $destination
    $files = @(Get-ChildItem $destination -File -ErrorAction SilentlyContinue)
    Assert-That 'a backup is made' ($made.Code -eq 0 -and $files.Count -eq 1) $made.Output
    if ($files.Count -ne 1) { throw 'Without a backup there is nothing else to test.' }
    $dump = $files[0].FullName
    Assert-That 'its name carries the date' ($files[0].Name -match "$(Get-Date -Format 'yyyy-MM-dd').*\.dump$")
    Assert-That 'the address is not shown' ($made.Output -notmatch 'postgres(ql)?://|host\.docker\.internal')

    $again = Invoke-Backup $local $destination
    Assert-That 'a second backup leaves the first alone' (
        $again.Code -eq 0 -and @(Get-ChildItem $destination -File).Count -eq 2 -and
        (Get-Item $dump).Length -eq $files[0].Length)

    $good = Invoke-Check $dump
    Assert-That 'a good backup passes' ($good.Code -eq 0) $good.Output
    Assert-That 'it tells the alembic version and the tables' (
        $good.Output -match '\d{4}_\w+' -and $good.Output -match 'public\.transactions')

    $bytes = [IO.File]::ReadAllBytes($dump)
    foreach ($share in 0.5, 0.95, 0.001) {
        $cut = Join-Path $work "cut-$share.dump"
        [IO.File]::WriteAllBytes($cut, $bytes[0..([int]($bytes.Length * $share))])
        $result = Invoke-Check $cut
        Assert-That "a backup cut at $share fails" ($result.Code -ne 0 -and $result.Output -match 'NO SIRVE') $result.Output
    }

    # Every table is there and none has its rows.
    docker run --rm -e "PGPASSWORD=$password" -v "${work}:/backup" postgres:16 `
        pg_dump --schema-only --format=custom --file=/backup/empty.dump `
        --host=host.docker.internal --port=$Port --username=family family
    $empty = Invoke-Check (Join-Path $work 'empty.dump')
    Assert-That 'a backup without its rows fails' ($empty.Code -ne 0 -and $empty.Output -match 'NO SIRVE') $empty.Output

    # Neon marks columns with an option only its own Postgres knows. The stand-in
    # has the same length, so the mark can be written over it in the file.
    $prepare = 'createdb marked && pg_restore --dbname=marked --no-owner /backup/source.dump && ' +
        'psql -q -d marked -c ''alter table users alter column id set (n_distinct=-0.5)'' && ' +
        'pg_dump --format=custom --file=/backup/marked.dump marked; code=$?; dropdb --if-exists marked; exit $code'
    Copy-Item $dump (Join-Path $work 'source.dump')
    docker run --rm -e "PGPASSWORD=$password" -e PGHOST=host.docker.internal -e "PGPORT=$Port" -e PGUSER=family `
        -v "${work}:/backup" postgres:16 sh -c $prepare
    $latin = [Text.Encoding]::GetEncoding(28591)
    $marked = Join-Path $work 'marked.dump'
    $text = $latin.GetString([IO.File]::ReadAllBytes($marked))
    $found = $text.Contains('(n_distinct=-0.5)')
    [IO.File]::WriteAllBytes($marked, $latin.GetBytes($text.Replace('(n_distinct=-0.5)', '(pg_attver=12345)')))
    $neon = Invoke-Check $marked
    Assert-That 'a backup with the marks of Neon passes' ($found -and $neon.Code -eq 0) $neon.Output

    $address = Invoke-Check $local
    Assert-That 'the check takes no address, nor repeats it' (
        $address.Code -ne 0 -and $address.Output -notmatch [regex]::Escape($local)) $address.Output

    $pooled = Invoke-Backup 'postgresql://u:s3cret@ep-x-pooler.example.neon.tech/db?sslmode=require' $destination
    Assert-That 'a pooled address is refused' (
        $pooled.Code -ne 0 -and $pooled.Output -match '-pooler' -and $pooled.Output -notmatch 's3cret|ep-x') $pooled.Output
    $nonsense = Invoke-Backup 'my s3cret' $destination
    Assert-That 'something else is refused, unrepeated' (
        $nonsense.Code -ne 0 -and $nonsense.Output -notmatch 's3cret') $nonsense.Output
    $wrong = Invoke-Backup ($local -replace ':family@', ':n0t-it@') $destination
    Assert-That 'a wrong password fails and leaves no file' (
        $wrong.Code -ne 0 -and $wrong.Output -notmatch 'n0t-it' -and
        @(Get-ChildItem $destination -File).Count -eq 2) $wrong.Output

    $repository = Join-Path $work 'repo'
    New-Item -ItemType Directory "$repository\.git" | Out-Null
    $worktree = Join-Path $work 'worktree'
    New-Item -ItemType Directory $worktree | Out-Null
    Set-Content "$worktree\.git" 'gitdir: elsewhere'
    $junction = Join-Path $work 'link'
    New-Item -ItemType Junction -Path $junction -Target $repository | Out-Null
    $oneDrive = Join-Path $work 'OneDrive - Casa'
    foreach ($folder in $repository, "$repository\a\b", "$worktree\a", "$junction\a", "$oneDrive\a") {
        $refused = Invoke-Backup $local $folder
        $name = $folder.Substring($work.Length + 1)
        Assert-That "it refuses to save in $name" (
            $refused.Code -ne 0 -and $refused.Output -match 'OneDrive|git' -and
            @(Get-ChildItem $folder -Recurse -Filter '*.dump*' -ErrorAction SilentlyContinue).Count -eq 0) $refused.Output
    }
    Assert-That 'no container is left' ((Get-Leftover) -eq 0)
}
finally {
    Remove-Item Env:FAMILY_TEST_CONNECTION, Env:FAMILY_TEST_FOLDER -ErrorAction SilentlyContinue
    if (Test-Path "$work\link") { [IO.Directory]::Delete("$work\link") }
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
if ($script:failures) { Write-Host "$script:failures failed" -ForegroundColor Red; exit 1 }
Write-Host 'All passed'
