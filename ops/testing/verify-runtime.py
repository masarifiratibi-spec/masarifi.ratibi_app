"""Read-only VPS checks. Run as root; emits metadata, never environment values."""
import datetime
import hashlib
import json
from pathlib import Path
import subprocess


def run(*args):
    return subprocess.check_output(args, text=True, stderr=subprocess.DEVNULL).strip()


def sql(query):
    return run('docker', 'exec', 'masarifi-testing-db', 'psql', '-X', '-h', '/tmp',
               '-U', 'supabase_admin', '-d', 'postgres', '-Atc', query)


containers = json.loads(run('docker', 'inspect', *run('docker', 'ps', '-q').split()))
testing = [c for c in containers if c['Config']['Labels'].get('com.docker.compose.project') == 'masarifi-testing']
assert len(testing) == 7
for c in testing:
    assert set(c['NetworkSettings']['Networks']) <= {'masarifi-testing-data', 'masarifi-testing-egress'}
    assert c['HostConfig']['CgroupParent'] == 'masarifi-testing.slice'
    for mount in c['Mounts']:
        if mount['Type'] == 'bind':
            assert any(mount['Source'].startswith(p) for p in
                       ['/srv/masarifi-testing/', '/etc/masarifi/testing/', '/opt/masarifi-testing/'])
    for ports in c['NetworkSettings']['Ports'].values():
        assert not ports or all(p['HostIp'] == '127.0.0.1' for p in ports)
baseline = json.loads(Path('/opt/masarifi-testing/nginx-existing-checksums.json').read_text())
assert all(hashlib.sha256(Path(p).read_bytes()).hexdigest() == h for p, h in baseline.items())
health = {}
for host, route, expected in [
    ('api.testing.masarifiratibi.com', '/health/ready', '200'),
    ('admin.testing.masarifiratibi.com', '/', '307'),
    ('api.masarifiratibi.com', '/health/ready', '200'),
    ('admin.masarifiratibi.com', '/', '307'),
]:
    code = run('curl', '-sS', '--max-time', '15', '--resolve', f'{host}:443:127.0.0.1',
               '-o', '/dev/null', '-w', '%{http_code}', f'https://{host}{route}')
    health[host] = code
    assert code == expected
production = [{'name': c['Name'], 'image': c['Image'], 'startedAt': c['State']['StartedAt']}
              for c in containers if c['Name'].startswith('/masarifi-production-')]
print(json.dumps({
    'observedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'health': health, 'existingNginxFilesUnchanged': True,
    'testingNetworkMountPortAndCgroupIsolation': True,
    'services': [{'name': c['Name'], 'state': c['State']['Status'],
                  'health': c['State'].get('Health', {}).get('Status', 'not-defined'),
                  'restarts': c['RestartCount']} for c in testing],
    'production': production,
    'memory': run('free', '-m'),
    'disk': run('df', '-h', '/'),
    'resourceLimits': run('systemctl', 'show', 'masarifi-testing.slice', '-p', 'MemoryCurrent',
                         '-p', 'MemoryHigh', '-p', 'MemoryMax', '-p', 'CPUQuotaPerSecUSec'),
    'testingCounts': sql("select json_build_object('migrations',(select count(*) from supabase_migrations.schema_migrations),'profiles',(select count(*) from public.profiles),'ownerBootstrap',(select count(*) from private.owner_bootstrap_state),'temporaryBootstrapRoles',(select count(*) from pg_roles where rolname='testing_owner_bootstrap_once'))"),
    'webhookCounts': sql("select json_build_object('type',event_type,'status',status,'count',count(*)) from private.clerk_webhook_events group by event_type,status"),
}, indent=2))
