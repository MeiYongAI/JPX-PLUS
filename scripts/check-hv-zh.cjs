'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const target = path.join(root, 'HentaiVerse-Chinese.user.js');
const content = fs.readFileSync(target, 'utf8');
const lines = content.split(/\r?\n/);

let issues = 0;

// 1. Syntax check
try {
    execFileSync(process.execPath, ['--check', target], { stdio: 'inherit' });
} catch {
    console.error('[FAIL] Syntax check failed');
    process.exit(1);
}

// 2. Literal trailing tabs inside translation string values
const tabLines = [];
lines.forEach((line, idx) => {
    if (/\t['"],\s*$/.test(line)) tabLines.push(idx + 1);
});
if (tabLines.length) {
    console.error(`[FAIL] Trailing literal TAB in translation value at lines: ${tabLines.join(', ')}`);
    issues += tabLines.length;
} else {
    console.log('[PASS] No trailing literal tabs in translation strings');
}

// 3. Duplicate keys with conflicting values inside the same rule block
const keyMap = new Map();
let ruleIdx = 0;
const diffDups = [];
lines.forEach((line, idx) => {
    if (/^\s*priority:\s*\d+/.test(line)) {
        ruleIdx++;
        keyMap.clear();
    }
    const m = line.match(/^\s*'((?:\\'|[^'])+)'\s*:\s*('(?:\\'|[^'])*'|"(?:\\"|[^"])*")/);
    if (!m) return;
    const [, key, val] = m;
    if (keyMap.has(key)) {
        const prev = keyMap.get(key);
        if (prev.val !== val) {
            diffDups.push(`Rule #${ruleIdx} L${prev.line}->L${idx + 1}: '${key}' (${prev.val} vs ${val})`);
        }
    } else {
        keyMap.set(key, { line: idx + 1, val });
    }
});
if (diffDups.length) {
    console.warn(`[WARN] ${diffDups.length} conflicting duplicate key(s) found (review when cleaning up):`);
    for (const d of diffDups) console.warn('  ' + d);
} else {
    console.log('[PASS] No conflicting duplicate keys inside rule blocks');
}

// 4. Verify extension bundle matches userscript
execFileSync(process.execPath, [path.join(root, 'scripts/build-hv-extension.cjs'), '--check'], { stdio: 'inherit' });
console.log('[PASS] hv-zh-cn extension bundle matches userscript');

if (issues > 0) process.exit(1);
