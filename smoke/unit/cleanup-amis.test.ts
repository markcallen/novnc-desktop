import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('private cleanup finds untagged legacy AMIs without selecting public AMIs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novnc-ami-cleanup-'));
  try {
    const images = [
      {
        ImageId: 'ami-private-openbox',
        Name: 'novnc-desktop-ubuntu-24.04-openbox-20260524-233848',
        Public: false,
        CreationDate: '2026-05-25T00:00:00Z',
        SnapshotIds: ['snap-private-openbox'],
        Variant: null,
        Environment: null
      },
      {
        ImageId: 'ami-private-elementary',
        Name: 'novnc-desktop-ubuntu-24.04-elementary-20260524-233848',
        Public: false,
        CreationDate: '2026-05-25T00:00:00Z',
        SnapshotIds: ['snap-private-elementary'],
        Variant: null,
        Environment: null
      },
      {
        ImageId: 'ami-public',
        Name: 'novnc-desktop-ubuntu-24.04-elementary-20261020-053901',
        Public: true,
        CreationDate: '2026-10-20T00:00:00Z',
        SnapshotIds: ['snap-public'],
        Variant: 'elementary',
        Environment: 'production'
      }
    ];
    const aws = join(dir, 'aws');
    writeFileSync(
      aws,
      `#!/bin/bash
if [[ "$*" == *Name=tag:* ]]; then
  echo 'Private cleanup must discover untagged AMIs' >&2
  exit 1
fi
printf '%s\\n' '${JSON.stringify(images)}'
`
    );
    chmodSync(aws, 0o755);

    const result = spawnSync(
      'bash',
      [
        'scripts/cleanup-amis.sh',
        '--region',
        'us-east-2',
        '--environment',
        'all',
        '--private',
        '--dry-run'
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }
      }
    );

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Found 2 AMI\(s\)/);
    assert.match(result.stdout, /ami-private-openbox.*\[untagged\/openbox\]/);
    assert.match(
      result.stdout,
      /ami-private-elementary.*\[untagged\/elementary\]/
    );
    assert.doesNotMatch(result.stdout, /ami-public/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('public cleanup keeps the two newest images across variants', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novnc-public-cleanup-'));
  try {
    const images = [
      ['ami-old-openbox', false, 'openbox', '2026-01-01T00:00:00Z'],
      ['ami-old-elementary', true, 'elementary', '2026-02-01T00:00:00Z'],
      ['ami-new-elementary', true, 'elementary', '2026-03-01T00:00:00Z'],
      ['ami-new-openbox', true, 'openbox', '2026-04-01T00:00:00Z'],
      ['ami-old-public-openbox', true, 'openbox', '2026-01-15T00:00:00Z']
    ].map(([ImageId, isPublic, variant, CreationDate]) => ({
      ImageId,
      Name: `novnc-desktop-ubuntu-24.04-${variant}-build`,
      Public: isPublic,
      CreationDate,
      SnapshotIds: [],
      Variant: null,
      Environment: null
    }));
    const aws = join(dir, 'aws');
    writeFileSync(
      aws,
      `#!/bin/bash
if [[ "$*" == *Name=tag:* ]]; then exit 1; fi
printf '%s\\n' '${JSON.stringify(images)}'
`
    );
    chmodSync(aws, 0o755);

    const result = spawnSync(
      'bash',
      [
        'scripts/cleanup-amis.sh',
        '--environment',
        'all',
        '--public',
        '--keep',
        '2',
        '--dry-run'
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }
      }
    );

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Found 4 AMI\(s\)/);
    const deletions = result.stdout.split('AMIs to delete (2):')[1];
    assert.ok(deletions);
    assert.match(deletions, /ami-old-elementary/);
    assert.match(deletions, /ami-old-public-openbox/);
    assert.doesNotMatch(deletions, /ami-new-elementary|ami-new-openbox/);
    assert.doesNotMatch(result.stdout, /ami-old-openbox/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
