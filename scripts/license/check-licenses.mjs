import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

const DENIED_PATTERNS = [/AGPL/i, /\bGPL(?:-\d+\.\d+)?(?:-only|-or-later)?\b/i];

function resolvePackageJson(depName, searchRoots) {
  for (const root of searchRoots) {
    let cursor = root;
    while (true) {
      const candidate = path.join(cursor, 'node_modules', depName, 'package.json');
      if (fs.existsSync(candidate)) {
        return fs.realpathSync(candidate);
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
  }
  return null;
}

// Collect runtime dependencies (direct + transitive) from all workspace package.json files
const workspaceDirs = [
  ...fs
    .readdirSync(path.join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(repoRoot, 'packages', d.name)),
  ...fs
    .readdirSync(path.join(repoRoot, 'apps'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(repoRoot, 'apps', d.name)),
];

const checked = new Map();
const visitedPaths = new Set();
const violations = [];
const unresolved = [];

function inspectDependency(depName, fromDir) {
  if (depName.startsWith('@ucs/')) return;
  const resolvedPath = resolvePackageJson(depName, [fromDir, repoRoot]);
  if (!resolvedPath) {
    unresolved.push(`${depName} (from ${path.relative(repoRoot, fromDir)})`);
    return;
  }
  if (visitedPaths.has(resolvedPath)) return;
  visitedPaths.add(resolvedPath);

  const depPkg = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  const license =
    typeof depPkg.license === 'string'
      ? depPkg.license.trim()
      : typeof depPkg.license?.type === 'string'
        ? depPkg.license.type.trim()
        : 'UNKNOWN';

  const key = `${depPkg.name ?? depName}@${depPkg.version ?? 'unknown'}`;
  checked.set(key, license);

  if (!license || license === 'UNKNOWN') {
    violations.push({ name: key, license: 'UNKNOWN (missing license metadata)' });
  } else {
    // Allow dual permissive licenses like "(MIT OR GPL-3.0-or-later)" only if MIT/Apache/BSD/ISC is explicitly selectable
    const hasPermissiveChoice =
      /\b(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC)\b/i.test(license) &&
      /\bOR\b/.test(license);
    for (const pattern of DENIED_PATTERNS) {
      if (pattern.test(license) && !hasPermissiveChoice) {
        violations.push({ name: key, license });
        break;
      }
    }
  }

  const depDir = path.dirname(resolvedPath);
  for (const childDep of Object.keys(depPkg.dependencies ?? {})) {
    inspectDependency(childDep, depDir);
  }
}

for (const wsDir of workspaceDirs) {
  const pkgJsonPath = path.join(wsDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    inspectDependency(dep, wsDir);
  }
}

console.log(`[license:check] Verified ${checked.size} direct & transitive runtime dependencies:`);
for (const [pkgName, lic] of Array.from(checked.entries()).sort()) {
  console.log(`  - ${pkgName}: ${lic}`);
}

if (unresolved.length > 0) {
  console.error('[license:check] FAILED — Unresolved runtime dependencies:');
  for (const item of unresolved) {
    console.error(`  ! ${item}`);
  }
  process.exit(1);
}

if (violations.length > 0) {
  console.error(
    '[license:check] FAILED — Denied or unknown licenses detected in core runtime dependencies:',
  );
  for (const v of violations) {
    console.error(`  ! ${v.name}: ${v.license}`);
  }
  process.exit(1);
}

console.log('[license:check] PASSED — Zero denied or unknown licenses detected.');
