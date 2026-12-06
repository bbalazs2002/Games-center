import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertTagMatchesPackage,
  listMigrations,
  renderSha256Sums,
  versionFromTag,
} from './build-release-assets';

describe('versionFromTag', () => {
  it('strips the leading v', () => {
    expect(versionFromTag('v1.2.3')).toBe('1.2.3');
    expect(versionFromTag('v0.1.0-rc.1')).toBe('0.1.0-rc.1');
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3.4', 'vx', 'v1.2.3-'])('rejects %s', (tag) => {
    expect(() => versionFromTag(tag)).toThrow(/SemVer/);
  });
});

describe('assertTagMatchesPackage', () => {
  it('returns the version when tag and package.json agree', () => {
    expect(assertTagMatchesPackage('v0.1.0', '0.1.0')).toBe('0.1.0');
  });

  it('throws on a mismatch', () => {
    expect(() => assertTagMatchesPackage('v0.2.0', '0.1.0')).toThrow(/package\.json/);
  });
});

describe('listMigrations', () => {
  it('lists migration directories in order and ignores the lock file', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'migrations-'));
    mkdirSync(path.join(dir, '20260729143309_add_feedback_reports'));
    mkdirSync(path.join(dir, '20260722121807_init'));
    writeFileSync(path.join(dir, 'migration_lock.toml'), 'provider = "postgresql"\n');

    expect(listMigrations(dir)).toEqual([
      '20260722121807_init',
      '20260729143309_add_feedback_reports',
    ]);
  });

  it('rejects a name the installer would refuse', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'migrations-'));
    mkdirSync(path.join(dir, '_bad name'));
    expect(() => listMigrations(dir)).toThrow(/Érvénytelen/);
  });
});

describe('renderSha256Sums', () => {
  it('uses the sha256sum format: hex digest, two spaces, file name', () => {
    const text = renderSha256Sums([{ name: 'a.txt', content: Buffer.from('abc') }]);
    expect(text).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  a.txt\n');
  });
});
