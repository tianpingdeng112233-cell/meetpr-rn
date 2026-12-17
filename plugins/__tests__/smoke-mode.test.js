import { readFileSync } from 'node:fs';
import { expect, test } from '@jest/globals';
import { execFileSync } from 'node:child_process';

// Capture the actual prebuild environment and stop before Expo, Gradle or adb.
test.each([
  [[], '1||/tmp/meetpr-smoke-modecheck/'],
  [['--no-demo'], '0|http://127.0.0.1:1|/tmp/meetpr-smoke-modecheck-no-demo/'],
])('smoke %j selects an isolated CN bundle', (flags, expected) => {
  const result = execFileSync('bash', ['-c', `
    exec 3>&1
    npx() {
      [[ "$*" == "expo prebuild "* ]] || exit 1
      printf "%s|%s|%s" "$EXPO_PUBLIC_DEMO_MODE" "$EXPO_PUBLIC_API_BASE_URL" "$TMPDIR" >&3
      exit 0
    }
    source "$0" "$@"
  `, 'scripts/accept-smoke.sh', 'modecheck', '--skip-js', ...flags], {
    encoding: 'utf8', env: { ...process.env, EXPO_PUBLIC_API_BASE_URL: '', SMOKE_OUT: '/tmp/meetpr-smoke-modecheck' },
  });
  expect(result).toContain(expected);
});

test('switching mode or changing only the legal JSON always rebuilds the release bundle', () => {
  const script = readFileSync('scripts/accept-smoke.sh', 'utf8');
  expect(script).toContain('./gradlew :app:createBundleReleaseJsAndAssets --rerun assembleRelease');
});
