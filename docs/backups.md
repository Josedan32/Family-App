# Copias de seguridad

Aquí está el dinero de toda la familia, sin cifrar: guarda las copias solo en tu
PC o en un disco tuyo. Nunca en el repositorio (es público), OneDrive ni un chat.

| Copia | Alcance | Cuándo sirve |
| ----- | ------- | ------------ |
| **Archivo en tu PC** (la principal) | El día en que la hiciste | Siempre. Se hace a mano, **una vez por semana** |
| Historial de Neon | Las últimas 6 horas | Un error que acabas de notar |

Neon no programa copias: si te saltas una semana, puedes perder dos.

## Hacer la copia de la semana

Con Docker Desktop abierto, en PowerShell y desde la carpeta del repositorio:

1. En Neon: **Connect** → rama `production` → apaga **Connection pooling** →
   copia la cadena. No debe decir `-pooler`.
2. Ejecuta esto y pega la cadena cuando la pida. No se ve ni se guarda:

   ```powershell
   powershell -ExecutionPolicy Bypass -File apps\api\scripts\backup_database.ps1 -Destination C:\Respaldos\FamilyHub
   ```

3. Compruébala, con el nombre que mostró el paso anterior. Debe terminar en
   **LA COPIA SIRVE**; si dice **NO SIRVE**, haz otra en ese momento:

   ```powershell
   powershell -ExecutionPolicy Bypass -File apps\api\scripts\check_backup.ps1 C:\Respaldos\FamilyHub\family-hub-FECHA.dump
   ```

Ningún script borra copias. Conserva al menos las últimas cuatro.

## Recuperar

Siempre en una **rama nueva**: `production` queda intacta por si te equivocas. En
Neon: **Branches → New branch**, parent `production`, y **desactiva Auto-delete**;
si no, Neon borra la rama al día siguiente.

**Si pasó hace menos de 6 horas:** al crearla elige **Branch data and schema from a
past point in time** y una hora anterior al error. Sigue en «Usar lo recuperado».

**Si pasó hace más:** usa el archivo de tu PC.

1. Crea la rama con los datos actuales y, dentro de ella, una base vacía llamada
   `recuperada`.
2. En **Connect**, elige esa rama y esa base, sin pooling. Pon su servidor y su
   usuario aquí; la clave se pide aparte:

   ```powershell
   docker run --rm -it -e PGSSLMODE=require -v "C:\Respaldos\FamilyHub:/backup:ro" postgres:16 bash -o pipefail -c "pg_restore -f - --no-owner --no-privileges --no-comments /backup/family-hub-FECHA.dump | sed -E '/^ALTER TABLE ONLY [^ ]+ ALTER COLUMN [^ ]+ SET .pg_attver=[0-9]+.;/d' | psql -Xq -W -v ON_ERROR_STOP=1 -o /dev/null -h SERVIDOR -U USUARIO -d recuperada"
   ```

   Si termina sin decir nada, salió bien.

**Usar lo recuperado:**

1. En el **SQL Editor** de Neon, con la rama nueva elegida, mira que esté lo que
   faltaba: `select occurred_on, name, amount_minor from transactions order by created_at desc limit 20;`
2. Guarda aparte el valor actual de `DATABASE_URL` en Render y cámbialo por la
   cadena de la rama nueva, con o sin pooling igual que la de antes. Al reiniciar,
   la API pone al día las tablas si la copia era vieja.
3. Entra a la app y revisa. Para volver atrás, pon el valor anterior.
4. No borres `production` hasta estar seguro. Desde ese día, las copias se hacen de
   la rama nueva.
