<#
Proves that a backup can be restored: puts it in a throwaway database with no
network, and compares every table with the rows the file carries. It only takes
a file, so it cannot touch a real database. See docs/backups.md.
#>
param([Parameter(Mandatory = $true)][string]$Path)

$ErrorActionPreference = 'Stop'
$image = 'postgres:16'

# Runs inside the container. Plain ASCII: see how it is sent below.
$inside = @'
set -uo pipefail
export LC_ALL=C PGUSER=postgres
tab=$(printf '\t')
fail() { echo "$1"; exit 1; }

createdb copia || fail 'No se pudo crear la base temporal.'
# Neon marks columns with pg_attver, which only its own Postgres knows. It holds no
# data. docs/backups.md restores the same way: change both together.
pg_restore --file=- --no-owner --no-privileges /backup.dump \
    | sed -E '/^ALTER TABLE ONLY [^ ]+ ALTER COLUMN [^ ]+ SET .pg_attver=[0-9]+.;/d' \
    | psql -Xq -v ON_ERROR_STOP=1 -o /dev/null -d copia \
    || fail 'El archivo no se pudo restaurar completo.'

pg_restore --data-only --file=- /backup.dump | awk '
    !inside && /^COPY .* FROM stdin;$/ {
        table = $0; sub(/^COPY /, "", table); sub(/ \(.*$/, "", table); rows = 0; inside = 1; next
    }
    inside && $0 == "\\." { print table "\t" rows; inside = 0; next }
    inside { rows++ }
' | sort > /tmp/file || fail 'No se pudieron leer las filas del archivo.'

psql -XAtq -v ON_ERROR_STOP=1 -F "$tab" -d copia > /tmp/unsorted <<'SQL' || fail 'No se pudieron contar las filas.'
select format('select %L, count(*) from %I.%I', format('%I.%I', nspname, relname), nspname, relname)
from pg_class join pg_namespace on pg_namespace.oid = relnamespace
where relkind = 'r' and nspname !~ '^pg_' and nspname <> 'information_schema' \gexec
SQL
sort /tmp/unsorted > /tmp/restored
[ -s /tmp/restored ] || fail 'El archivo no trae ninguna tabla.'

echo
printf '%-42s %10s %12s\n' Tabla Archivo Restaurada
join -t "$tab" -a1 -a2 -e falta -o 0,1.2,2.2 /tmp/file /tmp/restored > /tmp/both
bad=0
while IFS="$tab" read -r table expected found; do
    note=
    if [ "$expected" != "$found" ]; then note='  <- NO COINCIDE'; bad=1; fi
    printf '%-42s %10s %12s%s\n' "$table" "$expected" "$found" "$note"
done < /tmp/both
echo
[ $bad = 0 ] || fail 'Hay tablas que faltan o no coinciden.'

version=$(psql -XAtq -d copia -c 'select version_num from alembic_version') && [ -n "$version" ] \
    || fail 'La copia no dice su version de alembic.'
echo "$(wc -l < /tmp/restored) tablas. Version de alembic: $version"
'@

$name = "family-check-$([guid]::NewGuid().ToString('N').Substring(0, 12))"
$started = $false
try {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf -ErrorAction SilentlyContinue)) {
        # Not repeated: it could be an address pasted by mistake.
        throw 'No existe ese archivo. Este script solo recibe el archivo de una copia.'
    }
    $file = (Resolve-Path -LiteralPath $Path).ProviderPath

    cmd /c 'docker info >nul 2>&1'
    if ($LASTEXITCODE) { throw 'Docker no responde. Abre Docker Desktop y vuelve a intentarlo.' }

    # In memory and with no network: the family's data leaves no trace.
    $started = $true
    docker run -d --rm --name $name --network none --tmpfs /var/lib/postgresql/data `
        -e POSTGRES_HOST_AUTH_METHOD=trust -v "${file}:/backup.dump:ro" $image | Out-Null
    if ($LASTEXITCODE) { throw 'No se pudo crear el contenedor temporal.' }

    # Over TCP: while it sets itself up, Postgres only answers on its socket.
    $limit = (Get-Date).AddSeconds(90)
    do {
        if ((Get-Date) -gt $limit) { throw 'La base temporal no arrancó.' }
        Start-Sleep -Milliseconds 500
        cmd /c "docker exec $name pg_isready -q -h 127.0.0.1 -U postgres >nul 2>&1"
    } while ($LASTEXITCODE)

    # tr drops the carriage returns and byte order mark Windows adds on the way.
    $OutputEncoding = [Text.Encoding]::ASCII
    $inside | docker exec -i $name bash -c "tr -cd '\11\12\40-\176' > /tmp/check && bash /tmp/check"
    if ($LASTEXITCODE) { throw 'NO SIRVE: esta copia está dañada o incompleta. Haz otra ahora.' }

    Write-Host "LA COPIA SIRVE: $file" -ForegroundColor Green
}
catch {
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    if ($started) { cmd /c "docker rm -f -v $name >nul 2>&1" }
}
exit 0
