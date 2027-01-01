#!/usr/bin/env node
/**
 * BonzStore Consistency & Security Guard
 *
 * Dual-mode script:
 * 1. Antigravity Lifecycle Hook (Stop): reads JSON from stdin, outputs JSON to stdout.
 * 2. CLI mode (`node .agents/scripts/verify-consistency.js --cli`): prints human-readable report.
 *
 * Checks enforced:
 *  - i18n key parity (100% match between vi.ts and en.ts)
 *  - RBAC constants parity (ROLES & PERMISSIONS match between apps/api and apps/dashboard)
 *  - Security: no DEMO_ACCOUNTS / quick-login / hardcoded seed passwords in apps/dashboard/src
 *  - Skill folder integrity: every item inside .agents/skills/ is a folder containing SKILL.md
 */

const fs = require('fs');
const path = require('path');

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function extractLocaleKeys(content) {
  const keys = new Set();
  const regex = /^\s*'([^']+)':/gm;
  let match;
  while ((match = regex.exec(content)) !== null) {
    keys.add(match[1]);
  }
  return keys;
}

function extractConstStringValues(content, blockName) {
  const blockRegex = new RegExp(
    `export\\s+const\\s+${blockName}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*as\\s+const`,
  );
  const blockMatch = blockRegex.exec(content);
  const values = new Set();
  if (!blockMatch) return values;
  const entryRegex = /:\s*'([^']+)'/g;
  let m;
  while ((m = entryRegex.exec(blockMatch[1])) !== null) {
    values.add(m[1]);
  }
  return values;
}

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function runChecks(rootDir) {
  const issues = [];

  // 1. i18n VI / EN Key Parity
  const viPath = path.join(
    rootDir,
    'apps/dashboard/src/features/i18n/locales/vi.ts',
  );
  const enPath = path.join(
    rootDir,
    'apps/dashboard/src/features/i18n/locales/en.ts',
  );
  const viContent = readTextSafe(viPath);
  const enContent = readTextSafe(enPath);

  if (viContent && enContent) {
    const viKeys = extractLocaleKeys(viContent);
    const enKeys = extractLocaleKeys(enContent);

    const missingInEn = [...viKeys].filter((k) => !enKeys.has(k));
    const missingInVi = [...enKeys].filter((k) => !viKeys.has(k));

    if (missingInEn.length > 0) {
      issues.push(
        `[i18n] Missing ${missingInEn.length} key(s) in en.ts: ${missingInEn.slice(0, 6).join(', ')}`,
      );
    }
    if (missingInVi.length > 0) {
      issues.push(
        `[i18n] Missing ${missingInVi.length} key(s) in vi.ts: ${missingInVi.slice(0, 6).join(', ')}`,
      );
    }
  }

  // 2. RBAC Constants Sync (API <-> Dashboard)
  const apiRbacPath = path.join(
    rootDir,
    'apps/api/src/common/constants/rbac.constants.ts',
  );
  const dashRbacPath = path.join(
    rootDir,
    'apps/dashboard/src/constants/rbac.constants.ts',
  );
  const apiRbac = readTextSafe(apiRbacPath);
  const dashRbac = readTextSafe(dashRbacPath);

  if (apiRbac && dashRbac) {
    for (const block of ['ROLES', 'PERMISSIONS']) {
      const apiSet = extractConstStringValues(apiRbac, block);
      const dashSet = extractConstStringValues(dashRbac, block);
      const onlyApi = [...apiSet].filter((v) => !dashSet.has(v));
      const onlyDash = [...dashSet].filter((v) => !apiSet.has(v));
      if (onlyApi.length > 0) {
        issues.push(
          `[RBAC] ${block} present in apps/api but missing in apps/dashboard: ${onlyApi.join(', ')}`,
        );
      }
      if (onlyDash.length > 0) {
        issues.push(
          `[RBAC] ${block} present in apps/dashboard but missing in apps/api: ${onlyDash.join(', ')}`,
        );
      }
    }
  }

  // 3. Security: Forbidden unguarded demo credentials in Dashboard (only allowed inside import.meta.env.DEV)
  const dashSrcDir = path.join(rootDir, 'apps/dashboard/src');
  const forbiddenPatterns = [
    { name: 'DEMO_ACCOUNTS', regex: /\bDEMO_ACCOUNTS\b/ },
    { name: 'login.demo*', regex: /['"]login\.demo[A-Za-z0-9_]*['"]/ },
  ];
  const devGuardedSeedPattern = /['"](Admin@123|Manager@123|Staff@123|Customer@123)['"]/;
  for (const file of walkSourceFiles(dashSrcDir)) {
    const content = readTextSafe(file);
    if (!content) continue;
    for (const pattern of forbiddenPatterns) {
      if (pattern.regex.test(content)) {
        const rel = path.relative(rootDir, file).replace(/\\/g, '/');
        issues.push(
          `[Security] Forbidden ${pattern.name} found in ${rel}. Use DEV-only guarded seed helpers if needed.`,
        );
      }
    }
    if (
      devGuardedSeedPattern.test(content) &&
      !content.includes('import.meta.env.DEV')
    ) {
      const rel = path.relative(rootDir, file).replace(/\\/g, '/');
      issues.push(
        `[Security] Hardcoded seed password in ${rel} must be strictly guarded by import.meta.env.DEV so Production builds strip it.`,
      );
    }
  }

  // 4. Skill Directory Structure Integrity (.agents/skills/<name>/SKILL.md)
  const skillsDir = path.join(rootDir, '.agents/skills');
  if (fs.existsSync(skillsDir)) {
    const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(skillsDir, entry.name);
      if (!entry.isDirectory()) {
        issues.push(
          `[Skills] Loose file ".agents/skills/${entry.name}" will not be discovered. Move it to ".agents/skills/<name>/SKILL.md".`,
        );
      } else if (!fs.existsSync(path.join(full, 'SKILL.md'))) {
        issues.push(
          `[Skills] Skill folder ".agents/skills/${entry.name}" is missing SKILL.md.`,
        );
      }
    }
  }

  return issues;
}

async function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(''));
  });
}

async function main() {
  const isCli = process.argv.includes('--cli');

  if (isCli) {
    const rootDir = path.resolve(__dirname, '../..');
    const issues = runChecks(rootDir);
    if (issues.length === 0) {
      console.log('✅ BonzStore consistency checks passed (i18n, RBAC, Security, Skills).');
      process.exit(0);
    }
    console.error(`❌ Found ${issues.length} consistency issue(s):`);
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  // Hook mode (stdin JSON -> stdout JSON)
  const raw = await readStdin();
  let payload = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }

  // Never block user cancel, errors, or second pass (prevents infinite loops)
  if (
    payload.continuationActive === true ||
    payload.terminationReason === 'USER_CANCELED' ||
    payload.terminationReason === 'ERROR'
  ) {
    process.stdout.write('{}');
    return;
  }

  const rootDir =
    payload.cwd ||
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    path.resolve(__dirname, '../..');

  const issues = runChecks(rootDir);
  if (issues.length === 0) {
    process.stdout.write('{}');
    return;
  }

  const response = {
    decision: 'continue',
    reason:
      'BonzStore consistency hook detected issue(s) that must be fixed before finishing:\n' +
      issues.map((item) => `- ${item}`).join('\n'),
  };
  process.stdout.write(JSON.stringify(response));
}

main().catch(() => {
  process.stdout.write('{}');
});

