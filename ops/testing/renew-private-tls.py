"""Renew testing leaf certificates only; keep the existing testing private CA."""
import fcntl
from pathlib import Path
import subprocess

ROOT = Path('/etc/masarifi/testing')


def run(*args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


with open('/run/masarifi-testing-tls.lock', 'w') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    run('openssl', 'x509', '-checkend', str(100 * 86400), '-noout', '-in', str(ROOT / 'ca.crt'))
    changed = []
    for name in ['db', 'storage', 'mail']:
        cert = ROOT / (name + '.crt')
        if subprocess.run(['openssl', 'x509', '-checkend', str(21 * 86400), '-noout', '-in', str(cert)],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            continue
        candidate = ROOT / (name + '.renewed.crt')
        run('openssl', 'x509', '-req', '-in', str(ROOT / (name + '.csr')),
            '-CA', str(ROOT / 'ca.crt'), '-CAkey', str(ROOT / 'ca.key'), '-CAcreateserial',
            '-days', '90', '-sha256', '-extfile', str(ROOT / (name + '.ext')), '-out', str(candidate))
        run('openssl', 'verify', '-CAfile', str(ROOT / 'ca.crt'), str(candidate))
        # Preserve the bind-mounted inode and its permissions.
        cert.write_bytes(candidate.read_bytes())
        candidate.unlink()
        changed.append(name)
    if 'db' in changed:
        run('docker', 'exec', 'masarifi-testing-db', 'psql', '-X', '-h', '/tmp',
            '-U', 'supabase_admin', '-d', 'postgres', '-c', 'select pg_reload_conf()')
    for name in changed:
        if name in ['storage', 'mail']:
            run('docker', 'restart', 'masarifi-testing-' + ('mailpit' if name == 'mail' else name))
    print('Testing TLS renewed: ' + (', '.join(changed) or 'none needed'))
