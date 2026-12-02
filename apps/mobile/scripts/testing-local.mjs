import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import testingPolicy from './testing-build-policy.cjs';
import { validateClientBuildEnvironment } from './check-client-runtime.mjs';

const require = createRequire(import.meta.url);
const command = process.argv[2] ?? 'start';
const commands = {
  start: ['start', '--dev-client', '--localhost', '--port', '8098'],
  prebuild: ['prebuild', '--platform', 'android', '--no-install'],
  config: ['config', '--type', 'public', '--json'],
  'export-android': [
    'export',
    '--platform',
    'android',
    '--output-dir',
    '.testing-export/android'
  ],
  'export-ios': [
    'export',
    '--platform',
    'ios',
    '--output-dir',
    '.testing-export/ios'
  ]
};
if (!commands[command] || process.argv.length > 3)
  throw new Error('Unsupported testing command');
const env = {
  ...process.env,
  ...testingPolicy.testingEnvironment,
  EAS_BUILD_PROFILE: 'testing-local',
  EXPO_NO_DOTENV: '1',
  RCT_METRO_PORT: '8098'
};
validateClientBuildEnvironment(env);
const child = spawn(
  process.execPath,
  [
    ...(command === 'start' ? ['--dns-result-order=ipv4first'] : []),
    require.resolve('expo/bin/cli'),
    ...commands[command]
  ],
  {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env,
    stdio: 'inherit'
  }
);
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
