// The local library is deliberately independent of the editor and battle runtime.
// Keep PLUS metadata outside native JPX configuration objects.
function normalizeJpxBattleMode(mode) {
    if (!mode || typeof mode !== 'object' || Array.isArray(mode)) return false;
    if (Object.hasOwn(mode, 'rules')) {
        if (!Array.isArray(mode.rules)) return false;
    } else {
        if (!Array.isArray(mode.supports) || !Array.isArray(mode.attacks)) return false;
        mode.rules = [...mode.supports, ...mode.attacks];
    }
    delete mode.supports;
    delete mode.attacks;
    for (const [key, rules] of Object.entries(mode)) {
        if (key !== 'rules' && !key.startsWith('kb_') || !Array.isArray(rules)) continue;
        for (const rule of rules) {
            if (!rule || typeof rule !== 'object') continue;
            if (['spellInstant', 'spellDuration'].includes(rule.type)) rule.type = 'spellSupport';
            else if (['itemInstant', 'itemDuration'].includes(rule.type)) rule.type = 'item';
            if (rule.type === 'target' && 'bottomUp' in rule) {
                rule.priorityRule = rule.bottomUp ? 'Bottom Up' : 'Top Down';
                delete rule.bottomUp;
            }
            if (rule.type === 'smartDebuff' && typeof rule.targetCount === 'string' && rule.targetCount.trim() && !isNaN(rule.targetCount))
                rule.targetCount = Number(rule.targetCount);
        }
    }
    return true;
}

function jpxRulesContainCode(mode) {
    return Object.entries(mode || {}).some(([key, rules]) =>
        (key === 'rules' || key === 'supports' || key === 'attacks' || key.startsWith('kb_')) &&
        Array.isArray(rules) && rules.some(rule => rule.type === 'kamisamaniNattaHi'));
}

function jpxCanAssignGeneral(envelope) {
    if (envelope.kind !== 'battle-mode' || !envelope.mode.endsWith('_General')) return false;
    // Library envelopes have already been normalized to the ordered rules format.
    return Object.entries(envelope.config[envelope.mode]).some(([key, rules]) =>
        (key === 'rules' || key.startsWith('kb_')) && Array.isArray(rules) && rules.length);
}

function createJpxConfigLibrary({ storage, key, modes, battleVersion, statsVersion }) {
    const MAX_JSON = 8 * 1024 * 1024;
    const MAX_ENVELOPE = 2 * 1024 * 1024;
    const MAX_ENTRIES = 500;
    const blockedKeys = new Set(['__proto__', 'prototype', 'constructor']);
    const modeSet = new Set(modes || []);
    const worlds = new Set(['Persistent', 'Isekai', 'Any']);
    const backupKey = `${key}:backup`;
    const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    const fail = (code, message = code) => { const error = new Error(message); error.code = code; throw error; };
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function' ||
        typeof key !== 'string' || !key || !modeSet.size) fail('invalidConfig');

    function encode(value, limit = MAX_JSON) {
        let nodes = 0;
        const seen = new Set();
        function visit(item, depth) {
            if (++nodes > 250000 || depth > 80) fail('tooLarge');
            if (item === null || typeof item === 'string' || typeof item === 'boolean') return;
            if (typeof item === 'number') { if (!Number.isFinite(item)) fail('invalidConfig'); return; }
            if (typeof item !== 'object' || seen.has(item)) fail('invalidConfig');
            const proto = Object.getPrototypeOf(item);
            if (!Array.isArray(item) && proto !== null && Object.getPrototypeOf(proto) !== null) fail('invalidConfig');
            seen.add(item);
            if (Array.isArray(item)) {
                if (item.length > 100000) fail('tooLarge');
                for (let i = 0; i < item.length; i++) if (!Object.hasOwn(item, i)) fail('invalidConfig');
            }
            for (const name of Reflect.ownKeys(item)) {
                if (typeof name !== 'string' || blockedKeys.has(name)) fail('invalidConfig');
                if (Array.isArray(item) && name === 'length') continue;
                const descriptor = Object.getOwnPropertyDescriptor(item, name);
                if (!descriptor.enumerable || descriptor.get || descriptor.set) fail('invalidConfig');
                if (Array.isArray(item) && !/^(0|[1-9]\d*)$/.test(name)) fail('invalidConfig');
                visit(descriptor.value, depth + 1);
            }
            seen.delete(item);
        }
        visit(value, 0);
        const result = JSON.stringify(value);
        if (result.length > limit) fail('tooLarge');
        return result;
    }
    const clone = (value, limit) => JSON.parse(encode(value, limit));
    function getRaw(name) {
        try { return storage.getItem(name); }
        catch { return fail('storageError'); }
    }
    function putRaw(name, raw) {
        try { storage.setItem(name, raw); }
        catch { fail('storageError'); }
    }
    function parse(raw) {
        if (typeof raw !== 'string' || raw.length > MAX_JSON) fail('storageCorrupt');
        try {
            // JSON.parse already creates an owned tree with no accessors, cycles,
            // sparse arrays or custom prototypes. Keep the data limits and unsafe
            // key checks without the generic-object descriptor walk or a clone.
            const value = JSON.parse(raw);
            let nodes = 0;
            function visit(item, depth) {
                if (++nodes > 250000 || depth > 80) fail('tooLarge');
                if (typeof item === 'number' && !Number.isFinite(item)) fail('invalidConfig');
                if (item === null || typeof item !== 'object') return;
                if (Array.isArray(item)) {
                    if (item.length > 100000) fail('tooLarge');
                    for (const child of item) visit(child, depth + 1);
                } else {
                    for (const name of Object.keys(item)) {
                        if (blockedKeys.has(name)) fail('invalidConfig');
                        visit(item[name], depth + 1);
                    }
                }
            }
            visit(value, 0);
            // Numeric JSON spellings can expand when serialized (e.g. 1e10).
            if (JSON.stringify(value).length > MAX_JSON) fail('tooLarge');
            return value;
        }
        catch { return fail('storageCorrupt'); }
    }
    function validId(id) {
        return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id) && !blockedKeys.has(id);
    }
    function validateRules(mode) {
        if (!object(mode)) fail('invalidConfig');
        // Native JPX permits an explicitly empty scene and falls back to General.
        if (!Object.keys(mode).length) return;
        if (!normalizeJpxBattleMode(mode)) fail('invalidConfig');
        for (const [group, rules] of Object.entries(mode)) {
            if (group !== 'rules' && !group.startsWith('kb_')) continue;
            if (!Array.isArray(rules)) fail('invalidConfig');
            for (const rule of rules) {
                if (!object(rule) || typeof rule.type !== 'string' || !rule.type) fail('invalidConfig');
                if ('conditions' in rule && (!Array.isArray(rule.conditions) || rule.conditions.some(condition =>
                    !object(condition) || typeof condition.key !== 'string' || !condition.key))) fail('invalidConfig');
            }
        }
    }
    function envelopeCopy(input) {
        return normalizeEnvelope(clone(input, MAX_ENVELOPE));
    }
    // Only call with a detached, structurally validated JSON tree. The save and
    // migration boundaries still use envelopeCopy for arbitrary caller objects.
    function normalizeEnvelope(envelope) {
        if (!object(envelope) || envelope.schemaVersion !== 1 ||
            !['battle', 'battle-mode', 'stats'].includes(envelope.kind) || !object(envelope.config) ||
            typeof envelope.title !== 'string' || (envelope.description !== undefined && typeof envelope.description !== 'string') ||
            !worlds.has(envelope.world)) fail('invalidConfig');
        const config = envelope.config;
        const versionKey = envelope.kind === 'stats' ? 'statsVersion' : 'battleVersion';
        const minimum = envelope.kind === 'stats' ? statsVersion : battleVersion;
        if (envelope.kind !== 'stats' && config.version && !config.battleVersion) {
            config.battleVersion = config.version;
            delete config.version;
        }
        if (!['number', 'string'].includes(typeof config[versionKey]) || String(config[versionKey]).trim() === '' ||
            !Number.isFinite(Number(config[versionKey])) || config[versionKey] < minimum) fail('unsupportedVersion');
        if (envelope.kind === 'stats') {
            if ('columnGroups' in config && (!object(config.columnGroups) || Object.values(config.columnGroups).some(value => typeof value !== 'boolean'))) fail('invalidConfig');
            for (const field of ['combatRows', 'revenueRows', 'statsColumns']) {
                if (field in config && (!Array.isArray(config[field]) || config[field].some(row => !object(row) || typeof row.id !== 'string'))) fail('invalidConfig');
            }
            return envelope;
        }
        if (config.Battlecaster_General && !config['1H_Mage_General']) {
            config['1H_Mage_General'] = config.Battlecaster_General;
            delete config.Battlecaster_General;
        }
        if (envelope.mode === 'Battlecaster_General') envelope.mode = '1H_Mage_General';
        if (envelope.kind === 'battle-mode' && (!modeSet.has(envelope.mode) || !Object.hasOwn(config, envelope.mode))) fail('invalidConfig');
        for (const mode of [...modeSet, 'Battlecaster_General']) {
            if (!Object.hasOwn(config, mode)) continue;
            const data = config[mode];
            validateRules(data);
        }
        return envelope;
    }
    const emptyState = () => ({ schemaVersion: 1, entries: [], applied: {}, migrations: [] });
    const validSlot = value => typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value);
    const validBinding = value => object(value) && ['Persistent', 'Isekai'].includes(value.world) &&
        validSlot(value.personaId) && validSlot(value.setId);
    const sameBinding = (a, b) => a.world === b.world && a.personaId === b.personaId && a.setId === b.setId;
    const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
    const validRecordMode = (record, world) => (!Object.hasOwn(record, 'mode') ||
        typeof record.mode === 'string' && modeSet.has(record.mode) && record.scopes.includes(record.mode) && Object.hasOwn(record.config, record.mode)) &&
        (!Object.hasOwn(record, 'loadout') || !!record.mode && validBinding(record.loadout) && record.loadout.world === world);
    let validatedRaw, validatedState, validatedJSON;
    function readValidatedState() {
        const raw = getRaw(key);
        if (raw === null || raw === undefined) return emptyState();
        // This tree stays private. Public reads copy only the requested portion;
        // every changed raw value still receives complete validation.
        if (raw === validatedRaw) return validatedState;
        const state = parse(raw);
        try {
            if (!object(state) || state.schemaVersion !== 1 || !Array.isArray(state.entries) || state.entries.length > MAX_ENTRIES ||
                !object(state.applied) || !Array.isArray(state.migrations) || state.migrations.some(marker => typeof marker !== 'string' || !marker)) fail('storageCorrupt');
            const entries = new Map();
            for (const entry of state.entries) {
                if (!object(entry) || !validId(entry.id) || entries.has(entry.id) || !Number.isSafeInteger(entry.revision) || entry.revision < 1 ||
                    !validTime(entry.createdAt) || !validTime(entry.updatedAt) || ('execution' in entry && !object(entry.execution))) fail('storageCorrupt');
                entries.set(entry.id, entry);
                if (JSON.stringify(entry.envelope)?.length > MAX_ENVELOPE) fail('storageCorrupt');
                entry.envelope = normalizeEnvelope(entry.envelope);
            }
            for (const [world, records] of Object.entries(state.applied)) {
                if (!worlds.has(world) || !object(records)) fail('storageCorrupt');
                for (const [id, record] of Object.entries(records)) {
                    const entry = entries.get(id);
                    if (!entry || !object(record) || record.id !== id || !Number.isSafeInteger(record.revision) || record.revision < 1 ||
                        record.revision > entry.revision || !Array.isArray(record.scopes) || !record.scopes.length ||
                        record.scopes.some(scope => typeof scope !== 'string' || !scope) || !object(record.config) ||
                        ('execution' in record && !object(record.execution)) || !validRecordMode(record, world)) fail('storageCorrupt');
                    if (entry.envelope.kind !== 'stats') for (const mode of modeSet)
                        if (Object.hasOwn(record.config, mode)) validateRules(record.config[mode]);
                }
            }
            if (Object.hasOwn(state, 'active')) {
                if (!object(state.active)) fail('storageCorrupt');
                for (const [world, id] of Object.entries(state.active)) {
                    if (!worlds.has(world) || !validId(id) || !Object.hasOwn(state.applied[world] || {}, id)) fail('storageCorrupt');
                }
            }
            if (Object.hasOwn(state, 'bindings')) {
                if (!Array.isArray(state.bindings) || state.bindings.length > 2000) fail('storageCorrupt');
                const slots = new Set();
                for (const binding of state.bindings) {
                    const entry = entries.get(binding?.id);
                    const slot = JSON.stringify([binding?.world, binding?.personaId, binding?.setId]);
                    if (!validBinding(binding) || !entry || entry.envelope.kind === 'stats' || slots.has(slot) ||
                        !Number.isSafeInteger(binding.trustedRevision) || binding.trustedRevision < 1 || binding.trustedRevision > entry.revision) fail('storageCorrupt');
                    slots.add(slot);
                }
            }
            if (state.scenes !== undefined) {
                if (!object(state.scenes)) fail('storageCorrupt');
                for (const [world, routes] of Object.entries(state.scenes)) {
                    if (!['Persistent', 'Isekai'].includes(world) || !object(routes)) fail('storageCorrupt');
                    for (const [target, route] of Object.entries(routes)) {
                        if (!validScene(world, target)) fail('storageCorrupt');
                        if (route === null) continue;
                        const entry = entries.get(route?.id);
                        if (!object(route) || !entry || !modeSet.has(route.mode) ||
                            !Number.isSafeInteger(route.revision) || route.revision < 1 || route.revision > entry.revision) fail('storageCorrupt');
                        if (route.mode.slice(0, route.mode.lastIndexOf('_')) !== target.slice(0, target.lastIndexOf('_'))) fail('storageCorrupt');
                        validateRules(route.rules);
                    }
                }
            }
        } catch { return fail('storageCorrupt'); }
        validatedRaw = raw;
        validatedState = state;
        validatedJSON = undefined;
        return state;
    }
    const copyValidated = value => JSON.parse(JSON.stringify(value));
    function readState() {
        const state = readValidatedState();
        if (state !== validatedState) return copyValidated(state);
        return JSON.parse(validatedJSON ??= JSON.stringify(state));
    }
    function peekLoadoutState() {
        const raw = getRaw(key);
        if (raw === null || raw === undefined) return {};
        if (typeof raw !== 'string' || raw.length > MAX_JSON) fail('storageCorrupt');
        // Existence only. Applying a match still requires readState's full validation.
        let state;
        try { state = raw === validatedRaw ? validatedState : JSON.parse(raw); }
        catch { return fail('storageCorrupt'); }
        if (!object(state) || state.schemaVersion !== 1 || Object.hasOwn(state, 'bindings') &&
            (!Array.isArray(state.bindings) || state.bindings.length > 2000)) fail('storageCorrupt');
        return state;
    }
    function hasBinding(world, personaId, setId) {
        return !!peekLoadoutState().bindings?.some(binding => binding?.world === world &&
            (personaId === undefined || binding.personaId === personaId && binding.setId === setId));
    }
    function needsLoadoutSync(world, current, checkSelectionOnly = false) {
        const state = peekLoadoutState(), selected = state.applied?.[world]?.[state.active?.[world]];
        if (selected?.loadout && (!current || !sameBinding(selected.loadout, current))) return true;
        return !checkSelectionOnly && !!state.bindings?.some(binding => binding?.world === world && (!current || sameBinding(binding, current)));
    }
    function readSelection(world) {
        if (!worlds.has(world)) fail('invalidConfig');
        const state = readValidatedState(), id = state.active?.[world];
        return id ? copyValidated(state.applied[world][id]) : null;
    }
    function readRuntime(world) {
        if (!['Persistent', 'Isekai'].includes(world)) fail('invalidConfig');
        const state = readValidatedState(), id = state.active?.[world];
        return copyValidated({ selection: id ? state.applied[world][id] : null, scenes: state.scenes?.[world] || {} });
    }
    function validScene(world, mode) {
        const scene = mode.slice(mode.lastIndexOf('_') + 1);
        return ['Persistent', 'Isekai'].includes(world) && modeSet.has(mode) &&
            ['General', 'Arena', 'Item', 'Battle1000', world === 'Isekai' ? 'Tower' : 'Encounter'].includes(scene);
    }
    function assignScene(world, target, id, mode, expectedRevision, previous = null) {
        if (typeof target !== 'string' || !validScene(world, target)) fail('invalidConfig');
        const state = readState(), routes = (state.scenes ||= {})[world] ||= {};
        if (JSON.stringify(routes[target] || null) !== JSON.stringify(previous)) fail('libraryChanged');
        if (id === null) routes[target] = null;
        else {
            const entry = state.entries.find(item => item.id === id);
            if (!entry) fail('notFound');
            if (entry.revision !== expectedRevision) fail('libraryChanged');
            if (!['Any', world].includes(entry.envelope.world) || entry.envelope.kind === 'stats' || !modeSet.has(mode) ||
                mode.slice(0, mode.lastIndexOf('_')) !== target.slice(0, target.lastIndexOf('_')) ||
                !object(entry.envelope.config[mode])) fail('invalidConfig');
            validateRules(entry.envelope.config[mode]);
            routes[target] = { id, revision: entry.revision, mode, rules: clone(entry.envelope.config[mode]) };
        }
        write(state); return clone(routes[target]);
    }
    function generalAssignmentPlan(state, world, id) {
        if (!['Persistent', 'Isekai'].includes(world)) fail('invalidConfig');
        const selected = state.entries.find(entry => entry.id === id);
        if (!selected) fail('notFound');
        const eligible = ({envelope}) => [world, 'Any'].includes(envelope.world) && jpxCanAssignGeneral(envelope);
        if (!eligible(selected)) fail('invalidConfig');

        const routes = state.scenes?.[world] || {}, applied = state.applied[world] || {};
        const occupied = new Set(Object.keys(routes));
        const candidates = new Map();
        for (const entry of state.entries) {
            const {envelope} = entry;
            // A duplicate of a native entry also carries its source tag but gets a new ID.
            const native = entry.source?.type === 'native' && entry.id === 'native-' + envelope.world + '-' + envelope.mode;
            const record = applied[entry.id];
            if (record && (!native || record.mode)) for (const scope of record.scopes) occupied.add(scope);
            if (native || !eligible(entry) || envelope.mode === selected.envelope.mode) continue;
            // Ambiguous groups stay unassigned even if only one of them contains custom code.
            candidates.set(envelope.mode, candidates.has(envelope.mode) ? null : entry);
        }
        const reference = ({id, revision, envelope}) => ({id, mode:envelope.mode, revision, title:envelope.title});
        const assignments = [reference(selected)];
        for (const mode of modeSet) {
            const candidate = candidates.get(mode);
            if (candidate && !occupied.has(mode) && !occupied.has('*') && !jpxRulesContainCode(candidate.envelope.config[mode]))
                assignments.push(reference(candidate));
        }
        const route = routes[selected.envelope.mode], active = applied[state.active?.[world]];
        return {assignments,
            ...(Object.hasOwn(routes, selected.envelope.mode) ? {previousRoute:route && {id:route.id, mode:route.mode, revision:route.revision}} : {}),
            previousSelection:active ? {id:active.id, revision:active.revision, loadout:active.loadout || null} : null};
    }
    function planGeneralAssignments(world, id) {
        return copyValidated(generalAssignmentPlan(readValidatedState(), world, id));
    }
    function applyGeneralAssignments(world, id, expectedPlan) {
        const state = readState(), plan = generalAssignmentPlan(state, world, id);
        if (JSON.stringify(plan) !== JSON.stringify(expectedPlan)) fail('libraryChanged');
        const routes = (state.scenes ||= {})[world] ||= {};
        for (const {id, mode, revision} of plan.assignments) {
            const entry = state.entries.find(entry => entry.id === id);
            routes[mode] = {id, mode, revision, rules:copyValidated(entry.envelope.config[mode])};
        }
        if (state.active) delete state.active[world];
        pruneActive(state);
        write(state);
    }
    function write(state) { putRaw(key, encode(state)); }
    function newId(state) {
        let id;
        do {
            id = typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() :
                `config-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
        } while (state.entries.some(entry => entry.id === id));
        return id;
    }
    function save(input, options = {}) {
        const envelope = envelopeCopy(input);
        const state = readState();
        const previous = options.id === undefined ? null : state.entries.find(entry => entry.id === options.id);
        if (options.id !== undefined && !previous) fail('notFound');
        if (envelope.kind === 'stats' && state.bindings?.some(binding => binding.id === previous?.id)) fail('invalidConfig');
        if (!previous && state.entries.length >= MAX_ENTRIES) fail('tooLarge');
        const now = new Date().toISOString();
        const entry = { ...(previous || {}), id: previous?.id || newId(state), envelope,
            revision: (previous?.revision || 0) + 1, createdAt: previous?.createdAt || now, updatedAt: now };
        for (const name of ['source', 'execution']) if (Object.hasOwn(options, name)) {
            if (options[name] === null || options[name] === undefined) delete entry[name];
            else entry[name] = clone(options[name]);
        }
        if ('execution' in entry && !object(entry.execution)) fail('invalidConfig');
        if (previous) state.entries[state.entries.indexOf(previous)] = entry;
        else state.entries.push(entry);
        write(state);
        return clone(entry);
    }
    function rename(id, title, expectedRevision) {
        if (typeof title !== 'string' || !title.trim() || title.trim().length > 100 || /[\x00-\x1f\x7f]/.test(title)) fail('invalidConfig');
        const state = readState(), entry = state.entries.find(item => item.id === id);
        if (!entry) fail('notFound');
        if (entry.revision !== expectedRevision) fail('libraryChanged');
        title = title.trim();
        if (entry.envelope.title === title) return clone(entry);
        const previousRevision = entry.revision;
        entry.envelope.title = title; entry.revision++; entry.updatedAt = new Date().toISOString();
        // A name change does not alter applied rules. Keep genuinely stale
        // snapshots stale, but do not ask users to reapply a metadata-only edit.
        for (const records of Object.values(state.applied)) {
            if (records[id]?.revision === previousRevision) records[id].revision = entry.revision;
        }
        for (const binding of state.bindings || []) {
            if (binding.id === id && binding.trustedRevision === previousRevision) binding.trustedRevision = entry.revision;
        }
        for (const routes of Object.values(state.scenes || {})) for (const route of Object.values(routes)) {
            if (route?.id === id && route.revision === previousRevision) route.revision = entry.revision;
        }
        write(state);
        return clone(entry);
    }
    function reorder(ids, expected) {
        const state = readState();
        if (!Array.isArray(ids) || ids.length > MAX_ENTRIES || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length) fail('invalidConfig');
        const selected = new Set(ids), entries = new Map(state.entries.map(entry => [entry.id, entry]));
        if (ids.some(id => !entries.has(id))) fail('notFound');
        const current = state.entries.filter(entry => selected.has(entry.id)).map(entry => entry.id);
        if (expected !== undefined && (!Array.isArray(expected) || JSON.stringify(current) !== JSON.stringify(expected))) fail('libraryChanged');
        if (JSON.stringify(current) === JSON.stringify(ids)) return;
        let index = 0;
        // Reorder only the visible subset. Hidden entries and rule revisions stay intact.
        state.entries = state.entries.map(entry => selected.has(entry.id) ? entries.get(ids[index++]) : entry);
        write(state);
    }
    function remove(id) {
        const state = readState();
        if (!state.entries.some(entry => entry.id === id)) fail('notFound');
        if (Object.values(state.applied).some(records => Object.hasOwn(records, id))) fail('appliedConfig');
        if (Object.values(state.scenes || {}).some(routes => Object.values(routes).some(route => route?.id === id))) fail('appliedConfig');
        state.entries = state.entries.filter(entry => entry.id !== id);
        if (state.bindings) state.bindings = state.bindings.filter(binding => binding.id !== id);
        write(state);
        return true;
    }
    function setBinding(context, id, expectedRevision, previousId = null) {
        if (!validBinding(context)) fail('invalidConfig');
        const state = readState(), entry = state.entries.find(item => item.id === id);
        if (!entry || entry.envelope.kind === 'stats') fail('invalidConfig');
        if (entry.revision !== expectedRevision) fail('libraryChanged');
        const bindings = state.bindings ||= [], index = bindings.findIndex(binding => sameBinding(binding, context));
        if ((index < 0 ? null : bindings[index].id) !== previousId) fail('libraryChanged');
        const binding = { world: context.world, personaId: context.personaId, setId: context.setId, id, trustedRevision: entry.revision };
        if (index < 0) { if (bindings.length >= 2000) fail('tooLarge'); bindings.push(binding); }
        else bindings[index] = binding;
        write(state);
        return clone(binding);
    }
    function removeBinding(context, id) {
        if (!validBinding(context)) fail('invalidConfig');
        const state = readState(), index = state.bindings?.findIndex(binding => sameBinding(binding, context)) ?? -1;
        if (index < 0) return false;
        if (state.bindings[index].id !== id) fail('libraryChanged');
        state.bindings.splice(index, 1); write(state); return true;
    }
    function backup() {
        readValidatedState(); // Never replace or hide a corrupt source with an apparently valid backup.
        const raw = getRaw(key), previous = getRaw(backupKey);
        if (previous === null || previous === undefined) {
            putRaw(backupKey, JSON.stringify({ savedAt: new Date().toISOString(), raw: raw ?? null }));
        }
        return backupKey;
    }
    function migrate(entries, marker, options = {}) {
        if (!Array.isArray(entries) || typeof marker !== 'string' || !marker || marker.length > 200) fail('invalidConfig');
        const state = readState();
        if (state.migrations.includes(marker)) return clone(state);
        const migratedIds = new Map();
        entries.forEach((input, index) => {
            if (!object(input) || !object(input.envelope)) fail('invalidConfig');
            const envelope = envelopeCopy(input.envelope);
            let id = validId(input.id) ? input.id : `migrated-${marker.replace(/[^A-Za-z0-9_.:-]/g, '-').slice(0, 100)}-${index}`;
            const same = state.entries.find(entry => entry.id === id);
            if (same && encode(same.envelope) === encode(envelope)) {
                migratedIds.set(input.id, same.id);
                return;
            }
            const base = id.slice(0, 140);
            let suffix = 0;
            while (state.entries.some(entry => entry.id === id)) id = `${base}-migrated${suffix++ ? '-' + suffix : ''}`;
            const now = new Date().toISOString();
            const entry = { id, envelope, revision: Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 1,
                createdAt: validTime(input.createdAt) ? input.createdAt : validTime(input.savedAt) ? input.savedAt : now,
                updatedAt: validTime(input.updatedAt) ? input.updatedAt : validTime(input.savedAt) ? input.savedAt : now };
            for (const name of ['source', 'execution']) if (input[name] !== undefined) entry[name] = clone(input[name]);
            if ('execution' in entry && !object(entry.execution)) fail('invalidConfig');
            state.entries.push(entry);
            migratedIds.set(input.id, entry.id);
        });
        if (state.entries.length > MAX_ENTRIES) fail('tooLarge');
        if (options.applied !== undefined) {
            if (!Array.isArray(options.applied)) fail('invalidConfig');
            for (const request of clone(options.applied)) {
                const id = migratedIds.get(request.id);
                const entry = state.entries.find(item => item.id === id);
                if (!entry || !worlds.has(request.world) || !Array.isArray(request.scopes) || !request.scopes.length ||
                    request.scopes.some(scope => typeof scope !== 'string' || !scope)) fail('invalidConfig');
                const records = state.applied[request.world] ||= {};
                // Seeding must never replace a user's explicit application.
                if (Object.values(records).some(record => overlaps(record.scopes, request.scopes))) continue;
                records[id] = { id, revision: entry.revision, scopes: [...new Set(request.scopes)], config: clone(entry.envelope.config) };
            }
        }
        state.migrations.push(marker);
        const serialized = encode(state); // Validate everything before writing either record.
        backup();
        putRaw(key, serialized);
        return clone(state);
    }
    const overlaps = (a, b) => a.includes('*') || b.includes('*') || a.some(scope => b.includes(scope));
    function pruneActive(state) {
        if (!state.active) return;
        for (const [world, id] of Object.entries(state.active)) {
            if (!Object.hasOwn(state.applied[world] || {}, id)) delete state.active[world];
        }
        if (!Object.keys(state.active).length) delete state.active;
    }
    function setApplied(world, input, { activate = false } = {}) {
        if (!worlds.has(world)) fail('invalidConfig');
        const record = clone(input);
        const state = readState();
        const entry = state.entries.find(item => item.id === record?.id);
        if (!entry) fail('notFound');
        if (!object(record) || !Number.isSafeInteger(record.revision) || record.revision < 1 || record.revision > entry.revision ||
            !Array.isArray(record.scopes) || !record.scopes.length || record.scopes.some(scope => typeof scope !== 'string' || !scope) ||
            !object(record.config) || ('execution' in record && !object(record.execution)) || !validRecordMode(record, world)) fail('invalidConfig');
        if (entry.envelope.kind !== 'stats') for (const mode of modeSet)
            if (Object.hasOwn(record.config, mode)) validateRules(record.config[mode]);
        record.scopes = [...new Set(record.scopes)];
        const records = state.applied[world] ||= {};
        for (const [id, applied] of Object.entries(records)) {
            if (overlaps(applied.scopes, record.scopes)) delete records[id];
        }
        records[record.id] = record;
        if (activate === true) (state.active ||= {})[world] = record.id;
        pruneActive(state);
        write(state);
        return clone(record);
    }
    function clearApplied(world, id) {
        if (!worlds.has(world) || !validId(id)) fail('invalidConfig');
        const state = readState();
        const records = state.applied[world];
        if (!records || !Object.hasOwn(records, id)) return false;
        delete records[id];
        if (!Object.keys(records).length) delete state.applied[world];
        pruneActive(state);
        write(state);
        return true;
    }
    function clearSelection(world) {
        if (!worlds.has(world)) fail('invalidConfig');
        const state = readState();
        if (!state.active?.[world]) return false;
        delete state.active[world];
        pruneActive(state); write(state); return true;
    }
    function references(id) {
        const state = readState();
        return { applied: Object.entries(state.applied).flatMap(([world, records]) => records[id] ?
            [{ world, scopes: records[id].scopes, selected: state.active?.[world] === id }] : []),
            bindings: (state.bindings || []).filter(binding => binding.id === id),
            scenes: Object.entries(state.scenes || {}).flatMap(([world, routes]) => Object.entries(routes)
                .filter(([, route]) => route?.id === id).map(([mode]) => ({ world, mode }))) };
    }
    function detach(id, expectedRevision, removeEntry = false, expectedReferences) {
        const state = readState(), entry = state.entries.find(item => item.id === id);
        if (!entry) fail('notFound');
        if (entry.revision !== expectedRevision) fail('libraryChanged');
        if (expectedReferences !== undefined && JSON.stringify(references(id)) !== JSON.stringify(expectedReferences)) fail('libraryChanged');
        for (const [world, records] of Object.entries(state.applied)) {
            delete records[id]; if (!Object.keys(records).length) delete state.applied[world];
        }
        if (state.bindings) state.bindings = state.bindings.filter(binding => binding.id !== id);
        for (const routes of Object.values(state.scenes || {})) for (const [mode, route] of Object.entries(routes)) {
            if (route?.id === id) routes[mode] = null;
        }
        pruneActive(state);
        if (removeEntry) state.entries = state.entries.filter(item => item.id !== id);
        write(state); return true;
    }
    return Object.freeze({
        list: () => copyValidated(readValidatedState().entries),
        get: id => copyValidated(readValidatedState().entries.find(entry => entry.id === id) || null),
        save, rename, reorder, remove, migrate, backup, readState, hasBinding, needsLoadoutSync, readSelection, setApplied, clearApplied, setBinding, removeBinding, clearSelection, references, detach, readRuntime, assignScene,
        planGeneralAssignments, applyGeneralAssignments
    });
}
