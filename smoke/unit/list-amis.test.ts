import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('AMI listing uses one table ordered by creation date across regions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novnc-list-amis-'));
  try {
    const east1 = [
      {
        ImageId: 'ami-older',
        Name: 'novnc-desktop-ubuntu-24.04-openbox-older',
        Public: false,
        CreationDate: '2026-05-25T01:00:00.000Z',
        State: 'available'
      }
    ];
    const east2 = [
      {
        ImageId: 'ami-newer',
        Name: 'novnc-desktop-ubuntu-24.04-elementary-newer',
        Public: true,
        CreationDate: '2026-10-20T06:00:00.000Z',
        State: 'available'
      }
    ];
    const aws = join(dir, 'aws');
    writeFileSync(
      aws,
      `#!/bin/bash
if [[ "$*" == *us-east-1* ]]; then
  printf '%s\\n' '${JSON.stringify(east1)}'
else
  printf '%s\\n' '${JSON.stringify(east2)}'
fi
`
    );
    chmodSync(aws, 0o755);

    const result = spawnSync('bash', ['scripts/list-amis.sh'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        REGIONS: 'us-east-1 us-east-2'
      }
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal((result.stdout.match(/CREATED/g) ?? []).length, 1);
    assert.ok(
      result.stdout.indexOf('ami-newer') < result.stdout.indexOf('ami-older')
    );
    assert.match(result.stdout, /us-east-1.*ami-older.*private/);
    assert.match(result.stdout, /us-east-2.*ami-newer.*public/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
