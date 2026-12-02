"""Apply canonical migrations to a freshly provisioned testing container only."""
import argparse
from pathlib import Path
import re
import subprocess
import hashlib


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--container', choices=['masarifi-testing-db', 'masarifi-testing-bootstrap-local', 'supabase_db_masarifi-testing-baseline'], required=True)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--resume', action='store_true', help='Resume only an exact canonical migration prefix in this testing container')
    args = parser.parse_args()
    prefix = ['docker', 'exec', '-i', args.container, 'psql', '-X', '-U', 'supabase_admin',
              '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-1', '-f', '-']

    def sql(data):
        result = subprocess.run(prefix, input=data, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr.decode(errors='replace')[-1500:])

    # No customer data or production URL is accepted by this utility.
    sql(b"CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY, statements text[], name text);")
    migrations = sorted((args.source / 'supabase/migrations').glob('*.sql'))
    manifest = dict(line.split(None, 1)[::-1] for line in (args.source / 'supabase/migration-checksums.sha256').read_text().splitlines() if line.strip())
    for file in migrations:
        if hashlib.sha256(file.read_text(encoding='utf-8').encode()).hexdigest() != manifest.get('migrations/' + file.name):
            raise RuntimeError('Canonical migration checksum mismatch: ' + file.name)
    history = subprocess.check_output(prefix[:4] + ['psql', '-X', '-U', 'supabase_admin', '-d', 'postgres', '-Atqc',
        'select version from supabase_migrations.schema_migrations order by version'], text=True).splitlines()
    if history != [f.name[:14] for f in migrations[:len(history)]] or (history and not args.resume):
        raise RuntimeError('Testing database must be fresh or an explicitly resumed canonical prefix')
    for index, file in enumerate(migrations, 1):
        match = re.fullmatch(r'(\d{14})_([a-zA-Z0-9_]+)\.sql', file.name)
        if not match:
            raise RuntimeError('Unexpected migration filename')
        version, name = match.groups()
        if version in history:
            continue
        # SQL function-body replacement guards compare LF strings. Windows
        # checkout CRLF must use the same normalized bytes as the manifest.
        sql(file.read_text(encoding='utf-8').encode() + f"\nRESET ROLE; INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ('{version}','{name}');\n".encode())
        if index % 25 == 0 or index == len(migrations):
            print(f'Applied {index}/{len(migrations)} canonical migrations', flush=True)
    sql((args.source / 'supabase/seed.sql').read_text(encoding='utf-8').encode())
    print('Canonical reference seed applied; no production data copied', flush=True)


if __name__ == '__main__':
    main()
