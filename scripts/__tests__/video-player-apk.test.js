const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

test.each([['-0x1', 1], ['0x1000000', 0]])('APK buffer target %s', (limit, expected) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'player-check-'));
  try {
    fs.writeFileSync(path.join(dir, 'apkanalyzer'), '#!/bin/sh\ncat "$7"\n', { mode: 0o755 });
    const apk = path.join(dir, 'dex');
    fs.writeFileSync(apk, [
      'const v2, ' + limit,
      'invoke-virtual {v1, v2}, Landroidx/media3/exoplayer/DefaultLoadControl$Builder;->setTargetBufferBytes(I)Landroidx/media3/exoplayer/DefaultLoadControl$Builder;',
      'invoke-virtual {v1}, Landroidx/media3/exoplayer/DefaultLoadControl$Builder;->build()Landroidx/media3/exoplayer/DefaultLoadControl;',
    ].join('\n'));
    const result = spawnSync('bash', ['scripts/verify-video-player-apk.sh', apk], {
      env: { ...process.env, PATH: dir + ':' + process.env.PATH },
    });
    expect(result.status).toBe(expected);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
