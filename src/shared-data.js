// One userscript-owned data store for sharing settings and today's stamina quota
// between the primary and alt hosts. Battle records stay in per-origin IndexedDB;
// transient battle logs stay in per-origin localStorage.
function createJpxSharedData({ native, gm, origin, emit = () => {}, now = Date.now, uuid = () => crypto.randomUUID() }) {
    const root = 'jpx_shared_v1:', settingPrefix = root + 'setting:';
    const enabled = !!gm && ['get', 'set', 'list', 'listen'].every(key => typeof gm[key] === 'function');
    const setting = key => /^jpx_(cfgBattle(?:_isekai)?|cfgStats|userKeybinds(?:_isekai)?|configLibrary_v1|configApplySignal_v1|battleEquipment_v1(?:_isekai)?|theme|stamina(?:_isekai)?|cleanupRequest)(?::.*)?$/.test(key);
    const config = key => /^jpx_(cfgBattle|cfgStats|userKeybinds|configLibrary_v1)/.test(key);
    const clone = value => JSON.parse(JSON.stringify(value));
    const day = value => new Date(value).toISOString().slice(0, 10);
    const worldOf = record => record.world === 'Isekai' ? 'Isekai' : 'Persistent';
    const idOf = record => JSON.stringify([worldOf(record), record.timestamp]);
    const encode = value => encodeURIComponent(value);
    const legacyArchiveKey = key => key.startsWith(root + 'legacyRecords:') || key.startsWith(root + 'bundle:') || key.startsWith(root + 'result:') || key.startsWith(root + 'batch:');
    const staminaDayPrefix = root + 'staminaDay:';
    let lastStamp = 0;
    const stamp = () => {
        const observed = enabled ? Number(String(get(root + 'change')?.nonce || '').split(':')[0]) || 0 : 0;
        lastStamp = Math.max(now(), lastStamp + 1, observed + 1);
        return String(lastStamp).padStart(16, '0') + ':' + uuid();
    };
    const get = (key, fallback = null) => { const value = gm.get(key, fallback); if (value?.then) throw new Error('JPX shared data requires synchronous GM storage'); return value; };
    const set = (key, value) => { const result = gm.set(key, value); if (result?.then) throw new Error('JPX shared data requires synchronous GM storage'); };
    const keys = () => { const value = gm.list(); if (!Array.isArray(value)) throw new Error('JPX shared data cannot enumerate storage'); return value; };
    const notify = key => { try { const nonce = stamp(); set(root + 'change', { key, nonce }); } catch (error) { console.warn('JPX shared data was saved; notification failed.', error); } };
    const legacyKey = root + 'legacy:' + encode(origin);
    const markerKey = root + 'settingsMigrated:' + encode(origin);
    const settingsPackedMarker = root + 'settingsPacked_v1';
    const cache = new Map();
    const payloads = new WeakMap();
    const textEncoder = new TextEncoder(), textDecoder = new TextDecoder();
    function bytesToBase64(bytes) {
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 32768)
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
        return btoa(binary);
    }
    function base64ToBytes(text) {
        return Uint8Array.from(atob(text), char => char.charCodeAt(0));
    }
    // Compress large settings/config libraries synchronously so Tampermonkey
    // preloads smaller payloads on every matched page while reads stay sync.
    function packSync(value) {
        if (typeof value !== 'string' || value.length < 2048 || value.startsWith('lz1:')) return value;
        const src = textEncoder.encode(value), n = src.length;
        if (n < 2048) return value;
        const head = new Int32Array(16384).fill(-1);
        const prev = new Int32Array(n).fill(-1);
        const hash3 = pos => ((src[pos] << 10) ^ (src[pos + 1] << 5) ^ src[pos + 2]) & 16383;
        const out = [];
        let litStart = 0, i = 0;
        const flushLiterals = end => {
            while (litStart < end) {
                const chunk = Math.min(64, end - litStart);
                out.push(chunk - 1);
                for (let k = 0; k < chunk; k++) out.push(src[litStart + k]);
                litStart += chunk;
            }
        };
        while (i < n) {
            let bestLen = 0, bestDist = 0, bestSavings = 0;
            if (i + 3 <= n) {
                const h = hash3(i);
                let p = head[h];
                for (let steps = 0; p >= 0 && steps < 12; steps++) {
                    const dist = i - p;
                    if (dist > 65536) break;
                    if (src[p] === src[i] && src[p + 1] === src[i + 1] && src[p + 2] === src[i + 2] &&
                        (bestLen < 3 || (i + bestLen < n && src[p + bestLen] === src[i + bestLen]))) {
                        let len = 3;
                        while (len < 131 && i + len < n && src[p + len] === src[i + len]) len++;
                        const tokenBytes = len <= 6 && dist <= 4096 ? 2 : len >= 4 ? 3 : 0;
                        if (tokenBytes) {
                            const savings = len - tokenBytes;
                            if (savings > bestSavings) {
                                bestSavings = savings; bestLen = len; bestDist = dist;
                                if (len === 131) break;
                            }
                        }
                    }
                    p = prev[p];
                }
                prev[i] = head[h];
                head[h] = i;
            }
            if (bestSavings > 0) {
                flushLiterals(i);
                const d = bestDist - 1;
                if (bestLen <= 6 && bestDist <= 4096) {
                    out.push(0x40 | ((bestLen - 3) << 4) | (d >> 8), d & 0xFF);
                } else {
                    out.push(0x80 | (bestLen - 4), d >> 8, d & 0xFF);
                }
                for (let k = 1; k < bestLen; k++) {
                    const pos = i + k;
                    if (pos + 3 <= n) {
                        const h = hash3(pos);
                        prev[pos] = head[h];
                        head[h] = pos;
                    }
                }
                i += bestLen;
                litStart = i;
            } else {
                i++;
            }
        }
        flushLiterals(n);
        const packed = 'lz1:' + bytesToBase64(Uint8Array.from(out));
        return packed.length < value.length ? packed : value;
    }
    function unpackSync(value) {
        if (typeof value !== 'string' || !value.startsWith('lz1:')) return value;
        const src = base64ToBytes(value.slice(4));
        let cap = Math.max(src.length * 2, 256), out = new Uint8Array(cap), len = 0;
        const ensure = need => {
            if (len + need <= cap) return;
            while (len + need > cap) cap *= 2;
            const next = new Uint8Array(cap); next.set(out.subarray(0, len)); out = next;
        };
        for (let i = 0; i < src.length;) {
            const tag = src[i++];
            if (tag < 0x40) {
                const count = tag + 1;
                ensure(count);
                out.set(src.subarray(i, i + count), len);
                i += count; len += count;
            } else if (tag < 0x80) {
                const count = ((tag >> 4) & 3) + 3;
                const dist = (((tag & 0x0F) << 8) | src[i++]) + 1;
                ensure(count);
                for (let k = 0; k < count; k++) { out[len] = out[len - dist]; len++; }
            } else {
                const count = (tag & 0x7F) + 4;
                const dist = ((src[i++] << 8) | src[i++]) + 1;
                ensure(count);
                for (let k = 0; k < count; k++) { out[len] = out[len - dist]; len++; }
            }
        }
        return textDecoder.decode(out.subarray(0, len));
    }
    // Userscript managers preload GM storage before injection. Keep the large
    // record payload compressed; stamina/ordering metadata stays directly readable.
    async function pack(value) {
        const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'));
        return 'gzip:' + bytesToBase64(new Uint8Array(await new Response(stream).arrayBuffer()));
    }
    async function unpack(value) {
        if (typeof value !== 'string') return value; // Existing uncompressed archives.
        if (!value.startsWith('gzip:')) throw new Error('Unknown JPX archive encoding');
        const stream = new Blob([base64ToBytes(value.slice(5))]).stream().pipeThrough(new DecompressionStream('gzip'));
        return JSON.parse(await new Response(stream).text());
    }
    function payload(event) {
        if (!payloads.has(event)) payloads.set(event, unpack(event.record ?? event.records));
        return payloads.get(event);
    }
    function checkReset(before) {
        if (get(root + 'reset') !== before) throw new Error('JPX data was reset while updating shared storage');
    }
    const packPending = root + 'packPending', packedMarker = root + 'recoveryPacked_v1';
    const packDue = () => !!get(packPending) || !get(packedMarker);
    const staleStaminaKeys = all => {
        const today = day(now());
        return all.filter(key => {
            if (!key.startsWith(staminaDayPrefix)) return false;
            const parts = key.slice(staminaDayPrefix.length).split(':');
            return !!parts[1] && parts[1] < today;
        });
    };
    let compaction = null;
    async function compactStorage() {
        if (!enabled) return;
        if (compaction) return compaction;
        compaction = (async () => {
            const all = keys();
            if (!packDue() && get(settingsPackedMarker) && !staleStaminaKeys(all).length) return;
            const lock = get(root + 'compacting');
            if (lock && lock.until > now()) return;
            set(root + 'compacting', { until: now() + 60000 });
            try { await compact(); } finally { gm.remove(root + 'compacting'); }
        })();
        try { await compaction; } finally { compaction = null; }
    }
    async function compact() {
        const reset = get(root + 'reset'), all = keys();
        // Write only if the value is unchanged since it was read.
        const replace = (key, before, after) => {
            checkReset(reset);
            if (JSON.stringify(get(key)) !== JSON.stringify(before)) return;
            set(key, after);
        };
        if (packDue()) {
            // Clear first: a copy written during this pass raises the flag again.
            gm.remove(packPending);
            try {
                for (const key of all.filter(key => key.startsWith(root + 'revision:'))) {
                    const revision = get(key);
                    if (typeof revision?.value !== 'string' || revision.value.length < 1024) continue;
                    const { value, ...rest } = revision;
                    replace(key, revision, { ...rest, packed: await pack(value) });
                }
                for (const key of all.filter(key => key.startsWith(root + 'legacy:'))) {
                    const snapshot = get(key);
                    // The snapshot is read again only until its own host has migrated.
                    if (!snapshot?.values || !get(root + 'settingsMigrated:' + encode(snapshot.origin))) continue;
                    const { values, ...rest } = snapshot;
                    replace(key, snapshot, { ...rest, packed: await pack(values) });
                }
                set(packedMarker, true);
            } catch (error) { set(packPending, true); throw error; }
        }
        if (!get(settingsPackedMarker)) {
            for (const key of all.filter(key => key.startsWith(settingPrefix))) {
                const entry = get(key);
                if (typeof entry?.value !== 'string' || entry.value.length < 2048 || entry.value.startsWith('lz1:')) continue;
                const packed = packSync(entry.value);
                if (packed !== entry.value) replace(key, entry, { ...entry, value: packed });
            }
            set(settingsPackedMarker, true);
        }
        for (const key of staleStaminaKeys(all)) gm.remove(key);
    }
    function baseline(world, date) {
        const override = get(root + 'staminaBase:' + world + ':' + date);
        if (override !== null) return override;
        let value = 0;
        for (const key of keys()) if (key.startsWith(root + 'legacyStamina:' + world + ':' + date + ':')) value = Math.max(value, get(key, 0));
        return value;
    }
    function migrateSettings() {
        if (get(markerKey)) return;
        let snapshot = get(legacyKey);
        if (!snapshot) {
            snapshot = { origin, capturedAt: now(), values: {} };
            for (let i = 0; i < native.length; i++) { const key = native.key(i); if (setting(key) || /^jpx_staminaRecords(?:_isekai)?$/.test(key)) snapshot.values[key] = native.getItem(key); }
            set(legacyKey, snapshot);
        }
        for (const [key, raw] of Object.entries(get(root + 'reset') ? {} : snapshot.values)) {
            if (key.startsWith('jpx_staminaRecords')) {
                let value;
                try {
                    value = JSON.parse(raw);
                } catch { /* Keep the original snapshot, including malformed legacy data. */ }
                if (Number.isFinite(value?.lastUpdate) && Number.isFinite(value.staminaCost) && value.staminaCost >= 0)
                    set(root + 'legacyStamina:' + (key.endsWith('_isekai') ? 'Isekai' : 'Persistent') + ':' + day(value.lastUpdate) + ':' + encode(origin), value.staminaCost);
            } else if (key !== 'jpx_cleanupRequest' && get(settingPrefix + key) === null) set(settingPrefix + key, { value: packSync(raw), source: origin });
        }
        set(markerKey, true); set(packPending, true);
        notify('migration');
    }
    function readSetting(key) {
        if (!cache.has(key)) {
            const raw = get(settingPrefix + key)?.value ?? null;
            cache.set(key, raw === null ? null : unpackSync(raw));
        }
        return cache.get(key);
    }
    function writeSetting(key, value) {
        const oldValue = readSetting(key);
        if (oldValue === value) return;
        // Retain concurrent/previous configuration revisions independently of the
        // authoritative value. Never overwrite the other host's legacy snapshot.
        if (config(key)) {
            // Save the proposed value too: simultaneous edits from different
            // domains cannot erase either user's version even without GM CAS.
            const rawCurrent = get(settingPrefix + key)?.value ?? null;
            const current = rawCurrent === null ? null : unpackSync(rawCurrent);
            const revisionKey = root + 'revision:' + encode(key) + ':' + encode(origin);
            if (current !== null) set(revisionKey + ':previous', { key, value: current, at: now(), source: origin });
            set(revisionKey + ':proposed', { key, value, at: now(), source: origin });
            set(packPending, true);
        }
        set(settingPrefix + key, { value: value === null ? null : packSync(value), source: origin });
        cache.set(key, value);
        notify(key);
    }
    const facade = {
        getItem(key) { key = String(key); return enabled && setting(key) ? readSetting(key) : native.getItem(key); },
        setItem(key, value) { key = String(key); value = String(value); if (enabled && setting(key)) writeSetting(key, value); else native.setItem(key, value); },
        removeItem(key) { key = String(key); if (enabled && setting(key)) writeSetting(key, null); else native.removeItem(key); },
        key(index) { return storageKeys()[index] ?? null; },
        get length() { return storageKeys().length; }
    };
    function storageKeys() {
        const all = new Set(Array.from({ length: native.length }, (_, i) => native.key(i)));
        if (enabled) for (const key of keys()) if (key.startsWith(settingPrefix)) all.add(key.slice(settingPrefix.length));
        return [...all].filter(key => facade.getItem(key) !== null);
    }
    const storage = enabled ? new Proxy(facade, {
        get(target, key) { return key in target || typeof key !== 'string' ? Reflect.get(target, key) : target.getItem(key); },
        ownKeys: storageKeys,
        getOwnPropertyDescriptor(target, key) { return typeof key === 'string' && facade.getItem(key) !== null ? { configurable: true, enumerable: true, value: facade.getItem(key) } : undefined; }
    }) : native;
    let lastChange = null;
    function refresh(change) {
            if (!enabled || !change || lastChange === change.nonce) return;
            lastChange = change.nonce;
            lastStamp = Math.max(lastStamp, Number(String(change.nonce || '').split(':')[0]) || 0);
            // A notification is an invalidation, never the source of truth.
            // Refresh every cached setting so concurrent notifications coalesce.
            for (const [key, oldValue] of cache) {
                const rawNew = get(settingPrefix + key)?.value ?? null;
                const newValue = rawNew === null ? null : unpackSync(rawNew);
                cache.set(key, newValue);
                if (newValue !== oldValue) emit({ key, oldValue, newValue });
            }
            if (setting(change.key) && !cache.has(change.key)) {
                const rawNew = get(settingPrefix + change.key)?.value ?? null;
                const newValue = rawNew === null ? null : unpackSync(rawNew);
                cache.set(change.key, newValue); emit({ key: change.key, oldValue: null, newValue });
            }
    }
    if (enabled) {
        migrateSettings();
        gm.listen(root + 'change', (_key, _old, change, remote) => { if (remote) refresh(change); });
    }
    function legacyOperations() {
        const result = { legacy: [], results: [], bundles: [], batches: [], baselines: new Map(), overrides: new Map() };
        for (const key of keys()) {
            if (key.startsWith(root + 'legacyRecords:')) result.legacy.push(get(key));
            else if (key.startsWith(root + 'result:')) result.results.push(get(key));
            else if (key.startsWith(root + 'bundle:')) result.bundles.push(get(key));
            else if (key.startsWith(root + 'batch:')) result.batches.push(get(key));
            else if (key.startsWith(root + 'legacyStamina:')) {
                const id = key.slice((root + 'legacyStamina:').length).split(':').slice(0, 2).join(':');
                result.baselines.set(id, Math.max(result.baselines.get(id) || 0, get(key, 0)));
            } else if (key.startsWith(root + 'staminaBase:')) result.overrides.set(key.slice((root + 'staminaBase:').length), get(key, 0));
        }
        result.legacy.sort((a, b) => a.origin.localeCompare(b.origin));
        return result;
    }
    function hasLegacyRecords() {
        return enabled && keys().some(legacyArchiveKey);
    }
    // Extract any pre-2026.12.07.5 GM archive once so it can be stored in per-origin IndexedDB.
    async function extractLegacyRecords() {
        const ops = legacyOperations(), map = new Map(), receipts = new Map();
        for (const batch of ops.legacy) for (const record of await payload(batch)) { const id = idOf(record); if (!map.has(id)) map.set(id, clone(record)); }
        for (const bundle of ops.bundles) {
            if (!payloads.has(bundle)) payloads.set(bundle, unpack(bundle.events));
            for (const event of await payloads.get(bundle)) receipts.set(event.order, event);
        }
        for (const event of ops.results) receipts.set(event.order, event);
        const results = [...receipts.values()];
        const events = [...results, ...ops.batches].sort((a, b) => a.order.localeCompare(b.order));
        for (const event of events) {
            if (event.record) map.set(event.id, clone(await payload(event)));
            else if (event.type === 'import') {
                if (!event.merge) map.clear();
                for (const record of await payload(event)) { const id = idOf(record); if (!event.merge || !map.has(id)) map.set(id, clone(record)); }
            } else if (event.type === 'delete') for (const id of await unpack(event.ids)) map.delete(id);
        }
        const today = day(now()), totals = new Map(), staminaEntries = [];
        for (const event of results.sort((a, b) => a.order.localeCompare(b.order))) {
            const cost = event.stamina; if (!cost) continue;
            const key = cost.world + ':' + cost.date;
            const before = totals.has(key) ? totals.get(key) : ops.overrides.get(key) ?? ops.baselines.get(key) ?? 0;
            const charged = Math.round(Math.max(0, cost.used - Math.max(0, cost.quota - before)) * 10) / 10;
            totals.set(key, before + cost.used);
            const record = map.get(event.id);
            if (record && record.sharedResult === event.order) {
                record.revenueRecords.staminaCost = charged;
                record.revenueRecords.finalProfit = Math.round((record.revenueRecords.totalProfit - charged * cost.unitPrice) * 10) / 10;
            }
            if (cost.date === today) staminaEntries.push({ record: record || { world: cost.world, timestamp: JSON.parse(event.id)[1] }, stamina: cost });
        }
        const records = [...map.values()].map(record => {
            delete record.sharedResult; delete record.sharedStamina; return record;
        });
        return { records, staminaEntries };
    }
    function markLegacyRecordsUnpacked(forcePurge = false) {
        if (!enabled) return false;
        const all = keys();
        if (!all.some(legacyArchiveKey)) return true;
        set(root + 'recordsUnpacked:' + encode(origin), now());
        const migrated = keys().filter(key => key.startsWith(root + 'recordsMigrated:')).map(key => key.slice((root + 'recordsMigrated:').length));
        const unpackedTimes = keys().filter(key => key.startsWith(root + 'recordsUnpacked:')).map(key => Number(get(key, 0)) || 0);
        const allUnpacked = migrated.every(suffix => !!get(root + 'recordsUnpacked:' + suffix));
        const expired = unpackedTimes.length > 0 && now() - Math.min(...unpackedTimes) >= 7 * 86400000;
        if (!forcePurge && !allUnpacked && !expired) return false;
        const transient = new Set([root + 'recordsCompressed_v1', root + 'bundlesMerged_v1', root + 'archivePruned_v1', root + 'prunePending', root + 'recordsRevision', root + 'compacting']);
        for (const key of keys()) {
            if (legacyArchiveKey(key) || key.startsWith(root + 'day:') || key.startsWith(root + 'recordsMigrated:') || key.startsWith(root + 'recordsUnpacked:') || transient.has(key)) {
                gm.remove(key);
            }
        }
        return true;
    }
    function stamina(world, date, exclude) {
        let used = baseline(world, date);
        const seen = new Set();
        const bucket = get(staminaDayPrefix + world + ':' + date);
        if (bucket?.items) {
            for (const [id, amount] of Object.entries(bucket.items)) {
                seen.add(id);
                if (id !== exclude && Number.isFinite(amount)) used += amount;
            }
        }
        for (const key of keys()) if (key.startsWith(root + 'day:' + world + ':' + date + ':')) {
            const item = get(get(key));
            if (item?.stamina?.date === date && item.id !== exclude && !seen.has(item.id)) used += item.stamina.used;
        }
        return Math.round(used * 100) / 100;
    }
    function recordStamina(record, cost) {
        if (!enabled || !cost) return;
        const world = cost.world || worldOf(record), date = cost.date || day(now()), id = idOf(record);
        const key = staminaDayPrefix + world + ':' + date;
        const bucket = get(key) || { items: {} };
        const items = { ...(bucket.items || {}) };
        if (Object.hasOwn(items, id)) return;
        items[id] = cost.used;
        set(key, { items });
        for (const stale of staleStaminaKeys(keys())) gm.remove(stale);
        notify('stamina');
    }
    function reset() {
        // Retain settings migration markers so another host's old native settings cannot
        // resurrect data after the user explicitly resets the shared store.
        for (const key of keys()) if (key.startsWith(root) && !key.startsWith(root + 'settingsMigrated:') && key !== settingPrefix + 'jpx_cleanupRequest') gm.remove(key);
        set(root + 'reset', stamp());
        cache.clear(); notify('reset');
    }
    return { enabled, storage, idOf, stamina, recordStamina, hasLegacyRecords, extractLegacyRecords, markLegacyRecordsUnpacked,
        refresh() { if (enabled) refresh(get(root + 'change')); },
        reset,
        usage: world => ({ lastUpdate: now(), staminaCost: stamina(world, day(now())) }),
        // Recovery copies may be packed; callers receive them restored.
        backups: () => enabled ? Promise.all(keys().filter(key => key.startsWith(root + 'legacy:')).map(async key => {
            const { packed, ...snapshot } = get(key); return packed ? { ...snapshot, values: await unpack(packed) } : snapshot;
        })) : Promise.resolve([]),
        revisions: () => enabled ? Promise.all(keys().filter(key => key.startsWith(root + 'revision:')).map(async key => {
            const { packed, ...revision } = get(key); return packed ? { ...revision, value: await unpack(packed) } : revision;
        })) : Promise.resolve([]),
        compact: compactStorage,
        baseline, setBaseline(world, date, value) {
            if (!Number.isFinite(value) || value < 0) throw new Error('Invalid stamina baseline');
            set(root + 'staminaBase:' + world + ':' + date, value); notify('stamina');
        },
        restore(snapshot) { for (const [key, value] of Object.entries(snapshot.values)) if (config(key)) { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } }
    };
}
