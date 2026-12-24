'use strict';
// One-command release helper for HentaiVerse-Chinese.user.js and hv-zh-cn extension.
// Usage:
//   node scripts/release-hv-zh.cjs <extVersion> <scriptVersion> [--keys <dir>] [--skip-tests]
// Example:
//   node scripts/release-hv-zh.cjs 1.2.13 2026.12.25.1 --keys C:\Users\mita\AppData\Local\JPX-ExtensionSigning

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const extVersion = args[0];
const scriptVersion = args[1];

if (!extVersion || !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(extVersion)) {
    throw new Error('Provide valid extension version as 1st argument (e.g. 1.2.13)');
}
if (!scriptVersion || !/^\d{4}\.\d{2}\.\d{2}\.\d+$/.test(scriptVersion)) {
    throw new Error('Provide valid script version as 2nd argument (e.g. 2026.12.25.1)');
}

let keysDir = null;
const keysIdx = args.indexOf('--keys');
if (keysIdx !== -1) {
    keysDir = args[keysIdx + 1];
    if (!keysDir) throw new Error('--keys requires a directory path outside the repository');
}
const skipTests = args.includes('--skip-tests');

function replaceOrThrow(relPath, regex, replacement) {
    const full = path.join(root, relPath);
    const before = fs.readFileSync(full, 'utf8');
    const after = before.replace(regex, replacement);
    if (before === after) throw new Error(`No match updated in ${relPath}`);
    fs.writeFileSync(full, after, 'utf8');
    console.log(`Updated ${relPath}`);
}

// 1. Bump versions across all 4 release files
replaceOrThrow(
    'HentaiVerse-Chinese.user.js',
    /^(\/\/ @version\s+)\S+/m,
    `$1${scriptVersion}`
);
replaceOrThrow(
    'scripts/build-hv-extension.cjs',
    /const version = '[^']+';/,
    `const version = '${extVersion}';`
);
replaceOrThrow(
    'docs/hv-zh-extension.md',
    /独立的 Manifest V3 扩展（[^）]+）/,
    `独立的 Manifest V3 扩展（${extVersion}）`
);
replaceOrThrow(
    'docs/extension-updates.md',
    /(- \*\*HV 简体中文\*\*：\[签名包 )[^\]]+(\]\(https:\/\/raw\.githubusercontent\.com\/MeiYongAI\/JPX-PLUS\/main\/extensions\/hv-zh-cn-)[^)]+(\.crx\))/,
    `$1${extVersion}$2${extVersion}$3`
);

// 2. Build unpacked extension
execFileSync(process.execPath, [path.join(root, 'scripts/build-hv-extension.cjs')], { stdio: 'inherit', cwd: root });

// 3. Pack ONLY hv-zh-cn (never touch hv-utils)
const packPy = `
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

base = Path(${JSON.stringify(path.join(root, 'extensions'))})
folder = base / "hv-zh-cn"
version = json.loads((folder / "manifest.json").read_text("utf-8"))["version"]
output = base / f"hv-zh-cn-{version}.zip"
with ZipFile(output, "w") as archive:
    for f in sorted(folder.iterdir()):
        if f.suffix not in (".png", ".svg", ".js", ".json", ".css", ".html") or not f.is_file():
            raise ValueError(f"Unexpected package file: {f}")
        data = f.read_bytes()
        if f.suffix != ".png":
            data = data.replace(b"\\r\\n", b"\\n")
        archive.writestr(ZipInfo(f.name), data, compress_type=ZIP_DEFLATED)
print(f"Packed {output.name} ({output.stat().st_size} bytes)")
`;
execFileSync('python', ['-c', packPy], { stdio: 'inherit', cwd: root });

// 4. Sign with external key directory if provided
if (keysDir) {
    execFileSync(process.execPath, [path.join(root, 'scripts/sign-extensions.cjs'), keysDir], { stdio: 'inherit', cwd: root });
}

// 5. Run static check and verification tests
execFileSync(process.execPath, [path.join(root, 'scripts/check-hv-zh.cjs')], { stdio: 'inherit', cwd: root });
if (!skipTests) {
    execFileSync(
        process.execPath,
        [
            '--test',
            path.join(root, 'tests/hv_translation_fixes.test.cjs'),
            path.join(root, 'tests/hv_extension.test.cjs'),
        ],
        { stdio: 'inherit', cwd: root }
    );
}
console.log(`\nRelease ${extVersion} (script ${scriptVersion}) ready. Review git diff and commit/push.`);
