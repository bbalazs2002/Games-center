/**
 * Assembles the release assets the Installer expects (see docs/installer-kompatibilitas-specifikacio.md
 * §3.4 and the Installer's docs/release-contract.md). Two phases, because `image.tar.gz` is produced
 * by `docker save` in the workflow, between them:
 *
 *   tsx scripts/build-release-assets.ts prepare <tag> <outDir>   → validates the tag, writes
 *       deploy.json, docker-compose.deploy.yml and migrations.txt, prints the image version
 *   tsx scripts/build-release-assets.ts sums <outDir>             → writes SHA256SUMS over the four files
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SUMMED_ASSETS = [
  'deploy.json',
  'docker-compose.deploy.yml',
  'image.tar.gz',
  'migrations.txt',
] as const;

const TAG_PATTERN = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
// The installer's own rule for a line of migrations.txt.
const MIGRATION_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** `v1.2.3` → `1.2.3`: the image tag is the version without the leading "v". Throws on a non-SemVer tag. */
export function versionFromTag(tag: string): string {
  const match = TAG_PATTERN.exec(tag);
  if (!match) throw new Error(`A tag nem SemVer (vMAJOR.MINOR.PATCH[-előzetes]): "${tag}"`);
  return match[1];
}

export function assertTagMatchesPackage(tag: string, packageVersion: string): string {
  const version = versionFromTag(tag);
  if (version !== packageVersion) {
    throw new Error(
      `A tag (${version}) nem egyezik a package.json verziójával (${packageVersion}) — frissítsd a package.json-t a tag előtt.`,
    );
  }
  return version;
}

/** Prisma migration directory names in order, one per line (the lock file is not a migration). */
export function listMigrations(migrationsDir: string): string[] {
  const names = readdirSync(migrationsDir)
    .filter((entry) => statSync(path.join(migrationsDir, entry)).isDirectory())
    .sort();
  for (const name of names) {
    if (!MIGRATION_NAME_PATTERN.test(name)) {
      throw new Error(`Érvénytelen migrációnév a migrations.txt-hez: "${name}"`);
    }
  }
  return names;
}

export function renderSha256Sums(
  entries: ReadonlyArray<{ name: string; content: Uint8Array }>,
): string {
  return entries
    .map(({ name, content }) => `${createHash('sha256').update(content).digest('hex')}  ${name}\n`)
    .join('');
}

function prepare(rootDir: string, tag: string, outDir: string): string {
  const packageJson = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
    version: string;
  };
  const version = assertTagMatchesPackage(tag, packageJson.version);
  mkdirSync(outDir, { recursive: true });
  copyFileSync(path.join(rootDir, 'deploy.json'), path.join(outDir, 'deploy.json'));
  copyFileSync(
    path.join(rootDir, 'docker-compose.deploy.yml'),
    path.join(outDir, 'docker-compose.deploy.yml'),
  );
  const migrations = listMigrations(path.join(rootDir, 'prisma', 'migrations'));
  writeFileSync(
    path.join(outDir, 'migrations.txt'),
    migrations.map((name) => `${name}\n`).join(''),
  );
  return version;
}

function sums(outDir: string): void {
  const entries = SUMMED_ASSETS.map((name) => {
    const file = path.join(outDir, name);
    if (!existsSync(file)) throw new Error(`Hiányzik a(z) ${name} a ${outDir} mappából.`);
    return { name, content: readFileSync(file) };
  });
  writeFileSync(path.join(outDir, 'SHA256SUMS'), renderSha256Sums(entries));
}

function main(argv: string[]): void {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [command, ...args] = argv;
  if (command === 'prepare' && args.length === 2) {
    console.log(prepare(rootDir, args[0], path.resolve(args[1])));
  } else if (command === 'sums' && args.length === 1) {
    sums(path.resolve(args[0]));
  } else {
    throw new Error('Használat: build-release-assets.ts prepare <tag> <outDir> | sums <outDir>');
  }
}

// Only when run directly, so the tests can import the helpers.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
