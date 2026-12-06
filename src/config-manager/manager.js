// Configuration ownership is separate from the native battle settings and editor drafts.
let jpxConfigLibrary = null;
let jpxConfigManagerView = null;
let jpxEmbeddedStore = null;
const jpxConfigLibraryKey = 'jpx_configLibrary_v1';
const jpxConfigApplyKey = 'jpx_configApplySignal_v1';
const jpxConfigClone = value => JSON.parse(JSON.stringify(value));
const jpxConfigWorld = () => isekaiSuffix ? 'Isekai' : 'Persistent';
const jpxConfigHasRules = value => value && (Object.hasOwn(value, 'rules') ? Array.isArray(value.rules) : Array.isArray(value.supports) && Array.isArray(value.attacks));
const jpxConfigHasContent = value => jpxConfigHasRules(value) && Object.entries(value).some(([key, rules]) =>
    (key === 'rules' || !Array.isArray(value.rules) && (key === 'supports' || key === 'attacks') || key.startsWith('kb_')) && Array.isArray(rules) && rules.length);
let jpxSelectedConfig;
let jpxSceneRuntime = { scenes: {} };
const jpxConfigSceneLabel = scene => scene === 'Battle1000' ? t('cM.grindfest') : t('cB.' + scene);
const jpxConfigModeLabel = mode => {
    const split = mode.lastIndexOf('_');
    return t('cB.' + mode.slice(0, split)) + ' · ' + jpxConfigSceneLabel(mode.slice(split + 1));
};

function getJpxConfigLibrary() {
    return jpxConfigLibrary ||= createJpxConfigLibrary({ storage: localStorage, key: jpxConfigLibraryKey,
        modes: BATTLE_MODES, battleVersion: defaultCfgBattle.battleVersion, statsVersion: defaultCfgStats.statsVersion });
}

async function migrateJpxLegacyConfigs(entries) {
    if (!Array.isArray(entries) || entries.length > 1000) throw new Error('Invalid configuration archive');
    // The legacy plugin owns its GM store. Only configuration records cross this boundary.
    const copied = jpxConfigClone(entries).map(entry => ({ id: entry.id, savedAt: entry.savedAt,
        envelope: entry.envelope, ...(entry.source ? { source: entry.source } : {}) }));
    const library = getJpxConfigLibrary();
    // A source revision is imported once, even if its local copy was subsequently
    // edited. A changed legacy source gets a new copy rather than replacing edits.
    for (const entry of copied) {
        const source = JSON.stringify({ id: entry.id, envelope: entry.envelope, ...(entry.source ? { source: entry.source } : {}) });
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
        const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        library.migrate([entry], 'legacy-backpack:' + fingerprint);
    }
    window.dispatchEvent(new Event('jpx:config-library'));
    return library.readState();
}

function seedJpxConfigLibrary() {
    const library = getJpxConfigLibrary();
    for (const world of ['Persistent', 'Isekai']) {
        const marker = 'native-configs-v1:' + world;
        if (library.readState().migrations.includes(marker)) continue;
        const raw = localStorage.getItem(prefix + 'cfgBattle' + (world === 'Isekai' ? '_isekai' : ''));
        let config;
        try { config = raw ? JSON.parse(raw) : null; } catch { /* Keep the original malformed storage untouched. */ }
        const valid = config && typeof config === 'object' && !Array.isArray(config) &&
            Number(config.battleVersion || config.version || 0) >= defaultCfgBattle.battleVersion;
        if (!valid) continue;
        // Never split away a user's original multi-mode file during file import. These
        // entries are snapshots of the already-applied native mode slots, not an import.
        const normal = {}, entries = [];
        mergeCfg(jpxConfigClone(config), { battleVersion: defaultCfgBattle.battleVersion }, normal, 'battle');
        for (const mode of BATTLE_MODES) if (jpxConfigHasContent(normal[mode])) entries.push({
            id: 'native-' + world + '-' + mode,
            source: { type: 'native' },
            envelope: { schemaVersion: 1, kind: 'battle-mode', title: jpxConfigModeLabel(mode), description: '', world,
                mode, scriptVersion: window.JPXPlus.version, config: { battleVersion: normal.battleVersion, [mode]: normal[mode] } }
        });
        // Entries, initial applied snapshots and the completion marker are committed
        // together. A failed write can be retried without losing an applied label.
        library.migrate(entries, marker, { applied: entries.map(entry => ({ world, id: entry.id, scopes: [entry.envelope.mode] })) });
    }
    return library;
}

// Cache the explicit selection once, outside the battle action loop. The active
// snapshot belongs to the library; native exports still contain only JPX rules.
function refreshJpxSelectedConfig() {
    jpxSelectedConfig = null;
    jpxSceneRuntime = { scenes: {} };
    try {
        const runtime = getJpxConfigLibrary().readRuntime(jpxConfigWorld()), record = runtime.selection;
        jpxSceneRuntime = runtime;
        if (record?.mode) normalizeJpxBattleMode(cfgBattle[record.mode]);
        if (record?.mode && BATTLE_MODES.includes(record.mode) && jpxConfigHasRules(cfgBattle[record.mode]) &&
            JSON.stringify(cfgBattle[record.mode]) === JSON.stringify(record.config[record.mode])) {
            jpxSelectedConfig = { mode: record.mode, rules: cfgBattle[record.mode] };
        }
    } catch (error) { jpxSceneRuntime.failed = true; console.warn('JPX-PLUS selected configuration could not be loaded.', error); }
}

function getJpxSelectedBattleMode() {
    if (jpxSelectedConfig === undefined || jpxSelectedConfig && cfgBattle[jpxSelectedConfig.mode] !== jpxSelectedConfig.rules) refreshJpxSelectedConfig();
    return jpxSelectedConfig?.mode || '';
}

function resolveJpxScene(style, scene, routes = jpxSceneRuntime.scenes, config = cfgBattle) {
    if (!style) return { mode: '', rules: null, id: '', inherited: false, assigned: false };
    const direct = style + '_' + scene, general = style + '_General';
    for (const mode of direct === general ? [general] : [direct, general]) {
        const assigned = Object.hasOwn(routes, mode), route = routes[mode];
        const rules = assigned ? route?.rules : config[mode];
        if (jpxConfigHasContent(rules)) return { mode, rules, id: route?.id || '', inherited: mode !== direct, assigned };
    }
    return { mode: general, rules: null, id: '', inherited: scene !== 'General', assigned: false };
}

function getJpxBattleRules(defaultStyle = '') {
    const selected = getJpxSelectedBattleMode();
    if (selected) return cfgBattle[selected];
    if (jpxSceneRuntime.failed) return null;
    const mode = resolveJpxScene(battleStyle || defaultStyle, battleType).rules;
    if (mode && !Array.isArray(mode.rules)) normalizeJpxBattleMode(mode);
    return mode;
}

function syncJpxSceneRuntime() {
    // Compare only the effective selection, outside the action loop. Other
    // scenes, saved copies and assignment metadata cannot interrupt this battle.
    const snapshot = () => JSON.stringify([getJpxSelectedBattleMode(), getBattleMode(), getJpxBattleRules(), !!jpxSceneRuntime.failed]);
    const before = log ? snapshot() : '';
    refreshJpxSelectedConfig();
    if (log && before !== snapshot()) return pauseForJpxConfigApplication();
    return false;
}

function restoreJpxAutomaticSelection(world = jpxConfigWorld()) {
    getJpxConfigLibrary().clearSelection(world);
    if (world === jpxConfigWorld()) syncJpxSceneRuntime();
    localStorage.setItem(jpxConfigApplyKey, JSON.stringify({ world, scopes: [], nonce: Date.now() + ':' + Math.random() }));
    window.dispatchEvent(new Event('jpx:config-library'));
}

// Explicit PLUS choices live with their rules, never in the detected magic-damage cache.
function getManagedBattleStyle(detected) {
    const selected = getJpxSelectedBattleMode();
    if (selected) return selected.slice(0, selected.lastIndexOf('_'));
    // Automatic routing belongs to the detected style. Metadata on another
    // style's saved rules must not turn a physical build into a mage or vice versa.
    return detected;
}

function getManagedSpellType() {
    const mode = getBattleMode(), rules = getJpxBattleRules();
    // Empty native groups can still provide an explicit element for manual spells.
    const metadata = rules || (!jpxSceneRuntime.failed && !Object.hasOwn(jpxSceneRuntime.scenes, mode) ? cfgBattle[mode] : null);
    const element = metadata?.jpxPlusExecution?.element;
    return ['fire', 'cold', 'wind', 'elec', 'holy', 'dark'].includes(element) ? element :
        spellDamageBonus.maxType;
}

function pauseForJpxConfigApplication() {
    if (!log) return false;
    cancelBattleDecision();
    jpxPanelManager.roundHoverResume = null;
    if (cfgBattle.ctrlWidgetMouseEnter) jpxPanelManager.ready = false;
    isActiveBattle = false; readyNext = 0;
    jpxPanelManager.updateContent('battle'); jpxPanelManager.setBackground('#fef'); jpxPanelManager.dispatchState();
    return true;
}

// A changed effective strategy must stop battle before its next action.
window.addEventListener('storage', event => {
    if (event.key === jpxConfigLibraryKey) {
        syncJpxSceneRuntime();
        return;
    }
    if (event.key !== jpxConfigApplyKey || !event.newValue) return;
    try {
        const signal = JSON.parse(event.newValue), stats = signal.world === 'Any';
        if (!stats && signal.world !== jpxConfigWorld() || !Array.isArray(signal.scopes)) return;
        if (!stats && !signal.scopes.length) {
            syncJpxSceneRuntime();
            window.dispatchEvent(new Event('jpx:config-library'));
            return;
        }
        const key = stats ? prefix + 'cfgStats' : prefix + 'cfgBattle' + isekaiSuffix;
        const data = JSON.parse(localStorage.getItem(key) || 'null');
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        if (stats) {
            validateStatsConfig(data); cfgStats = jpxConfigClone(data);
            document.getElementById('settings-container')?.jpxConfigApplied?.(data, 'stats');
        } else {
            if ((data.battleVersion || 0) < defaultCfgBattle.battleVersion) return;
            pauseForJpxConfigApplication();
            const patch = {};
            for (const key of signal.scopes) if (BATTLE_MODES.includes(key) || Object.hasOwn(defaultCfgBattle,key)) {
                if (Object.hasOwn(data,key)) patch[key] = jpxConfigClone(data[key]);
            }
            Object.assign(cfgBattle,patch);
            refreshJpxSelectedConfig();
            document.getElementById('settings-container')?.jpxConfigApplied?.(patch,'battle');
            jpxPanelManager.refreshAppearance?.();
        }
        window.dispatchEvent(new Event('jpx:config-library'));
    } catch (error) { console.warn('JPX-PLUS configuration update could not be loaded.', error); }
});

function commitJpxConfigEntry(entry, world, onApplied = (patch, scope) => document.getElementById("settings-container")?.jpxConfigApplied?.(patch, scope), loadout, { activate = true, pause = true } = {}) {
    const library = getJpxConfigLibrary(), envelope = entry.envelope, stats = envelope.kind === "stats";
    if (!["Persistent", "Isekai", "Any"].includes(world) || stats !== (world === "Any")) throw Object.assign(new Error(), { code: "invalidConfig" });
    if (library.get(entry.id)?.revision !== entry.revision) throw Object.assign(new Error(), { code: "libraryChanged" });
    const key=stats?prefix+'cfgStats':prefix+'cfgBattle'+(world==='Isekai'?'_isekai':'');
    const original=localStorage.getItem(key), originalLibrary=localStorage.getItem(jpxConfigLibraryKey);
    let current=original?JSON.parse(original):null;
    const versionKey=stats?'statsVersion':'battleVersion',defaults=stats?defaultCfgStats:defaultCfgBattle;
    if(!current||typeof current!=='object'||Array.isArray(current)||Number(current[versionKey]||(!stats&&current.version)||0)<defaults[versionKey])current=jpxConfigClone(defaults);
    const patch={};
    if(stats){ validateStatsConfig(envelope.config); mergeCfg(jpxConfigClone(envelope.config),current,patch,'stats'); }
    else {
        // Native migration rules apply on a detached copy. Single-mode application
        // cannot touch a different slot or persist unrelated settings drafts.
        const normalized={}; mergeCfg(jpxConfigClone(envelope.config),{battleVersion:defaultCfgBattle.battleVersion},normalized,'battle');
        for(const mode of BATTLE_MODES.filter(mode=>Object.hasOwn(envelope.config,mode)))
            patch[mode]=normalized[mode]||jpxConfigClone(envelope.config[mode]);
        if(envelope.kind==='battle')for(const key of Object.keys(envelope.config))if(!BATTLE_MODES.includes(key)&&Object.hasOwn(defaultCfgBattle,key))patch[key]=jpxConfigClone(envelope.config[key]);
        patch.battleVersion=defaultCfgBattle.battleVersion;
    }
    const result=stats?patch:{...current,...patch};
    const paused=pause&&world===jpxConfigWorld()&&!!log;
    if(paused)pauseForJpxConfigApplication();
    try{
        if(original!==null&&localStorage.getItem(key+':configManagerBackup')===null)localStorage.setItem(key+':configManagerBackup',original);
        localStorage.setItem(key,JSON.stringify(result));
        library.setApplied(world,{id:entry.id,revision:entry.revision,scopes:stats?['stats']:Object.keys(patch).filter(key=>key!=='battleVersion'),config:stats?result:patch,
            ...(envelope.kind==='battle-mode'?{mode:envelope.mode,...(loadout?{loadout}:{})}:{})},{activate});
        localStorage.setItem(jpxConfigApplyKey,JSON.stringify({world,scopes:stats?['stats']:Object.keys(patch),nonce:Date.now()+':'+Math.random()}));
    }catch(cause){
        if(original===null)localStorage.removeItem(key);else localStorage.setItem(key,original);
        if(originalLibrary===null)localStorage.removeItem(jpxConfigLibraryKey);else localStorage.setItem(jpxConfigLibraryKey,originalLibrary);
        throw cause;
    }
    if(stats){cfgStats=jpxConfigClone(result);onApplied?.(patch,'stats');}
    else if(world===jpxConfigWorld()){Object.assign(cfgBattle,jpxConfigClone(patch));refreshJpxSelectedConfig();onApplied?.(patch,'battle');jpxPanelManager.refreshAppearance?.();}
    return paused;
}

const jpxConfigElements = ['fire', 'cold', 'wind', 'elec', 'holy', 'dark'];
const jpxModeStyle = mode => mode.slice(0, mode.lastIndexOf('_'));
const jpxModeScene = mode => mode.slice(mode.lastIndexOf('_') + 1);
const jpxConfigText = (key, args) => t('cM.' + key, args);
const jpxConfigError = code => Object.assign(new Error(), { code });
const announceJpxConfigLibrary = () => window.dispatchEvent(new Event('jpx:config-library'));
const signalJpxConfigWorld = world => localStorage.setItem(jpxConfigApplyKey, JSON.stringify({ world, scopes: [], nonce: Date.now() + ':' + Math.random() }));

function jpxConfigEl(tag, text, className) {
    const node = document.createElement(tag); if (text !== undefined) node.textContent = text;
    if (className) node.className = className; return node;
}
const jpxConfigDiv = className => jpxConfigEl('div', undefined, className);

// Keeps Tab inside a modal; the control list is only collected when Tab is pressed.
function trapJpxDialogFocus(event, collect) {
    if (event.key !== 'Tab') return;
    const controls = collect(), first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

function ensureJpxConfigManagerStyle() {
    if (!document.getElementById('jpx-config-manager-style')) {
        const style = document.createElement('style'); style.id = 'jpx-config-manager-style';
        style.textContent = JPX_CONFIG_MANAGER_CSS; document.head.append(style);
    }
}

function chooseJpxBattleExport(parent, config) {
    if (parent.querySelector('#jpx-battle-export')) return Promise.resolve(null);
    ensureJpxConfigManagerStyle();
    const tr = jpxConfigText, el = jpxConfigEl, div = jpxConfigDiv, data = jpxConfigClone(config);
    const activeMode = getJpxSelectedBattleMode();
    const detected = activeMode ? '' : log ? battleStyle : getDetectedJpxBattleStyle();
    const mode = activeMode || (detected ? getBattleMode(detected) : '');
    const routed = !activeMode && detected && getManagedBattleStyle(detected);
    const assignedRules = routed ? resolveJpxScene(routed, battleType) : null;
    const hasSceneRoute = assignedRules && [routed + '_' + battleType, routed + '_General'].some(key => Object.hasOwn(jpxSceneRuntime.scenes, key));
    const currentRules = assignedRules?.assigned || hasSceneRoute && !assignedRules.rules ? assignedRules.rules : data[mode];
    const current = jpxConfigHasRules(currentRules) ? mode : '';
    const modes = BATTLE_MODES.filter(key => jpxConfigHasContent(data[key]) || key === current && jpxConfigHasRules(data[key]));
    let scope = current ? 'current' : 'all', update = () => {};
    const dialog = el('dialog', undefined, 'jpx-export-dialog'); dialog.id = 'jpx-battle-export';
    const title = el('h3', t('cB.exportBattleConfig')); title.id = getUniqueId('export-title'); dialog.setAttribute('aria-labelledby', title.id);
    const nav = div('jpx-rule-section-tabs'); nav.setAttribute('role', 'group'); nav.setAttribute('aria-label', title.textContent);
    const summary = el('p', undefined, 'jpx-export-summary'), fields = div('jpx-export-fields'), footer = div('jpx-export-footer');
    const button = (host, text, action) => { const node = jpxUtils.createButton(host, { text, history: false, onClick: action }); node.type = 'button'; return node; };
    const switches = ['current', 'all', 'choose'].map(value => {
        const node = button(nav, tr({ current: 'exportCurrent', all: 'exportAll', choose: 'exportChoose' }[value]), () => { scope = value; update(); });
        node.dataset.exportScope = value; node.disabled = value === 'current' && !current || value === 'choose' && !modes.length;
        if (value === 'current' && !current) node.title = tr('exportUnknown'); return node;
    });
    const style = el('select'), scene = el('select'); style.dataset.exportStyle = ''; scene.dataset.exportScene = '';
    const addOption = (select, value) => { const option = el('option', t('cB.' + value)); option.value = value; select.append(option); };
    new Set(modes.map(jpxModeStyle)).forEach(value => addOption(style, value));
    if (current && [...style.options].some(option => option.value === jpxModeStyle(current))) style.value = jpxModeStyle(current);
    function updateScenes() {
        const previous = scene.value || jpxModeScene(current);
        scene.replaceChildren();
        modes.filter(key => jpxModeStyle(key) === style.value).forEach(key => addOption(scene, jpxModeScene(key)));
        if ([...scene.options].some(option => option.value === previous)) scene.value = previous;
        update();
    }
    style.addEventListener('change', updateScenes); scene.addEventListener('change', () => update()); updateScenes();
    for (const [key, input] of [['style', style], ['scenario', scene]]) {
        const label = el('label'); label.append(el('span', tr(key)), input); fields.append(label);
    }
    dialog.append(title, nav, summary, fields, footer);
    const focused = document.activeElement;
    return new Promise(resolve => {
        let settled = false;
        const finish = result => {
            if (settled) return; settled = true; parent.removeEventListener('close', parentClosed);
            if (dialog.open) dialog.close(); dialog.remove();
            if (focused?.isConnected) focused.focus({ preventScroll: true }); resolve(result);
        };
        const parentClosed = () => finish(null);
        button(footer, tr('cancel'), () => finish(null));
        const submit = button(footer, tr('export'), () => {
            const key = scope === 'current' ? current : style.value + '_' + scene.value;
            const output = scope === 'all' ? data : { battleVersion: data.battleVersion, [key]: scope === 'current' ? currentRules : data[key] };
            const suffix = scope === 'all' ? '' : '_' + key;
            finish({ data: output, fileName: `cfgBattle_${jpxConfigWorld()}${suffix}.txt`, depth: 3 });
        });
        submit.className = 'jpx-export-submit';
        update = () => {
            switches.forEach(node => node.setAttribute('aria-pressed', String(node.dataset.exportScope === scope)));
            fields.hidden = scope !== 'choose'; summary.hidden = scope === 'choose';
            summary.textContent = scope === 'current' ? jpxConfigModeLabel(current) :
                t('cB.basicSettings') + ' · ' + tr('groupCount', { count: BATTLE_MODES.filter(key => jpxConfigHasRules(data[key])).length });
            submit.disabled = scope === 'choose' && !modes.includes(style.value + '_' + scene.value);
        };
        dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null); });
        dialog.addEventListener('keydown', event => trapJpxDialogFocus(event, () =>
            [...dialog.querySelectorAll('button,select')].filter(node => !node.disabled && node.getClientRects().length)));
        dialog.addEventListener('close', () => finish(null)); parent.addEventListener('close', parentClosed);
        parent.append(dialog); update(); dialog.showModal(); switches.find(node => node.dataset.exportScope === scope).focus();
    });
}

// Import results stay visible until dismissed or the user leaves this view.
// Keep them in the layout so long file names never cover actions or fields.
function jpxImportDisplayName(name) {
    const chars = Array.from(String(name));
    return chars.length > 64 ? chars.slice(0, 40).join('') + '…' + chars.slice(-16).join('') : String(name);
}

function createJpxImportFeedback() {
    ensureJpxConfigManagerStyle();
    const node = jpxConfigDiv('jpx-import-feedback'); node.hidden = true;
    const message = jpxConfigEl('p'); message.setAttribute('role', 'status'); message.setAttribute('aria-atomic', 'true');
    const close = jpxConfigEl('button', '×'); close.type = 'button';
    close.setAttribute('aria-label', t('cM.close')); close.title = t('cM.close');
    const clear = () => { node.hidden = true; message.textContent = ''; delete node.dataset.stage; };
    close.addEventListener('click', clear); node.append(message, close);
    return { node, clear, show(text, stage = 'success', fullName = '') {
        node.dataset.stage = stage; node.hidden = false;
        message.title = fullName;
        message.setAttribute('role', stage === 'error' ? 'alert' : 'status');
        message.textContent = text;
    } };
}

function renderJpxConfigManager(parent, hooks = {}) {
    ensureJpxConfigManagerStyle();
    const el = jpxConfigEl, div = jpxConfigDiv, tr = jpxConfigText;
    const root = el('section', undefined, 'jpx-config-manager'); parent.append(root);
    const sortKey = 'jpx_configListSort_v1';
    let savedSort; try { savedSort = localStorage.getItem(sortKey); } catch {}
    const state = { query: '', world: '', style: '', scenario: '', kind: '', sort: ['type', 'updated', 'name', 'manual'].includes(savedSort) ? savedSort : 'type', filtersOpen: false,
        scroll: 0, editor: null, page: 'mine', storeDispose: null, disposed: false, dialog: null };
    const library = getJpxConfigLibrary();
    const notice = el('p', '', 'jpx-config-notice'); notice.setAttribute('role', 'status');
    const importFeedback = createJpxImportFeedback();
    let body, list, noticeTimer, listVersion, contextVersion, cachedContext, resultCount, orderedContext, orderedBy, orderedEntries, refreshFilters, cancelListDrag;
    let importGeneration = 0;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const clearNotice = () => { clearTimeout(noticeTimer); noticeTimer = null; notice.textContent = ''; };
    const notify = (message, persistent = false) => {
        clearNotice(); if (state.disposed) return;
        notice.textContent = message;
        if (!persistent) noticeTimer = setTimeout(clearNotice, 4000);
    };
    const messageKey = (cause, fallback) => cause?.code && Object.hasOwn(I18N.cM, cause.code) ? cause.code : fallback;
    const error = cause => notify(tr(messageKey(cause, 'error')), true);
    function button(label, action, cls = '') {
        const node = el('button', label, cls); node.type = 'button';
        node.addEventListener('click', async () => {
            if (node.disabled) return;
            try { await action(node); } catch (cause) { error(cause); }
        }); return node;
    }
    function backButton(action) {
        state.back = action;
        return button(tr('back'), action, 'jpx-config-back');
    }
    const addOptions = (node, values) => { for (const [value, label] of values) { const option = el('option', label); option.value = value; node.append(option); } };
    function select(values, selected) {
        const node = el('select'); addOptions(node, values);
        node.value = selected; return node;
    }
    function field(label, input, wide = false) {
        const node = el('label', undefined, wide ? 'jpx-config-wide' : ''); node.append(el('span', label), input); return node;
    }
    const worlds = [['Persistent', t('cB.Persistent')], ['Isekai', t('cB.Isekai')], ['Any', tr('anyWorld')]];
    const worldIds = worlds.map(([world]) => world), worldLabel = value => worlds.find(([world]) => world === value)?.[1];
    const nativeChoices = values => values.map(value => [value, t('cB.' + value)]);
    const modesOf = envelope => BATTLE_MODES.filter(mode => jpxConfigHasRules(envelope.config[mode]));
    function meta(envelope) {
        const detail = envelope.kind === 'stats' ? tr('stats') : envelope.mode ? jpxConfigModeLabel(envelope.mode) : tr('groupCount', { count: modesOf(envelope).length });
        const execution = envelope.mode && envelope.config[envelope.mode]?.jpxPlusExecution;
        return [envelope.title === detail ? '' : detail, execution?.element && execution.element !== 'auto' ? tr(execution.element) : '', worldLabel(envelope.world)].filter(Boolean).join(' · ');
    }
    const classifications = new WeakMap(), scenarios = ['General', ...BATTLE_TYPES];
    function classify(envelope) {
        if (classifications.has(envelope)) return classifications.get(envelope);
        const modes = envelope.kind === 'battle-mode' ? [envelope.mode] : envelope.config ? modesOf(envelope).filter(mode => jpxConfigHasContent(envelope.config[mode])) : (envelope.modes || []);
        const styles = [...new Set(modes.map(jpxModeStyle))], battles = [...new Set(modes.map(jpxModeScene))];
        const elements = [...new Set(modes.map(mode => envelope.config?.[mode]?.jpxPlusExecution?.element).filter(value => jpxConfigElements.includes(value)))];
        const result = { modes, styles, battles, elements };
        classifications.set(envelope, result); return result;
    }
    function typeOrder(a, b) {
        const rank = entry => {
            const data = classify(entry.envelope);
            return [entry.envelope.kind === 'stats' ? BATTLE_STYLES.length + 2 : data.styles.length === 1 ? BATTLE_STYLES.indexOf(data.styles[0]) : BATTLE_STYLES.length,
                data.battles.length === 1 ? scenarios.indexOf(data.battles[0]) : scenarios.length,
                worlds.findIndex(([world]) => world === entry.envelope.world)];
        };
        const left = rank(a), right = rank(b);
        return left.reduce((order, value, index) => order || value - right[index], 0);
    }
    function setFilter(key, value) {
        state[key] = value;
        if (key === 'kind' && value === 'stats') state.style = state.scenario = '';
        refreshFilters();
    }
    function tags(envelope, choose = setFilter) {
        const data = classify(envelope), group = div('jpx-config-tags');
        const add = (label, kind, key, value, title) => {
            const tag = key && choose ? button(label, () => choose(key, value, label)) : el('span', label);
            tag.className = 'jpx-config-tag'; tag.dataset.tagKind = kind;
            if (value) tag.dataset.tagValue = value;
            if (title) tag.title = title;
            group.append(tag);
        };
        if (envelope.kind === 'stats') add(tr('stats'), 'kind', 'kind', 'stats');
        else {
            for (const [values, kind, key, summary] of [[data.styles, 'style', 'style', 'multiStyle'], [data.battles, 'scenario', 'scenario', 'multiBattle']]) {
                if (values.length > 3) add(tr(summary), kind, null, 'mixed', values.map(value => t('cB.' + value)).join(' · '));
                else for (const value of values) add(t('cB.' + value), kind, key, value);
            }
            for (const value of data.elements) add(tr(value), 'element', null, value);
            if (envelope.kind === 'battle') add(data.modes.length ? tr('groupCount', { count: data.modes.length }) : tr('allBattle'), 'kind', null, 'battle');
        }
        add(worldLabel(envelope.world), 'world', envelope.world === 'Any' ? null : 'world', envelope.world);
        return group;
    }
    const matchesApplied = (saved, current) => saved && current && (saved.mode ? [saved.mode] : saved.scopes).every(scope =>
        JSON.stringify(scope === 'stats' ? current : current[scope]) === JSON.stringify(scope === 'stats' ? saved.config : saved.config[scope]));
    function appliedContext() {
        const storageKey = world => world === 'Any' ? prefix + 'cfgStats' : prefix + 'cfgBattle' + (world === 'Isekai' ? '_isekai' : '');
        const version = [jpxConfigLibraryKey, ...worldIds.map(storageKey)].map(key => localStorage.getItem(key));
        if (contextVersion?.every((raw, index) => raw === version[index])) return cachedContext;
        const state = library.readState(), native = {}, saved = {};
        for (const world of worldIds) {
            let current;
            try { current = JSON.parse(localStorage.getItem(storageKey(world)) || 'null'); } catch { continue; }
            saved[world] = current;
            current ||= world === jpxConfigWorld() ? cfgBattle : world === 'Any' ? cfgStats : {};
            if (world !== 'Any') {
                const normalized = {};
                mergeCfg(jpxConfigClone(current), defaultCfgBattle, normalized, 'battle');
                // Explicit empty modes deliberately clear a scene and must stay empty.
                for (const mode of BATTLE_MODES) if (current[mode] && !Object.keys(current[mode]).length) normalized[mode] = {};
                current = normalized;
            }
            native[world] = current;
        }
        const active = {};
        for (const world of worldIds) {
            const id = state.active?.[world];
            if (id && matchesApplied(state.applied[world]?.[id], native[world])) active[world] = id;
        }
        contextVersion = version;
        return cachedContext = { state, native, active, saved };
    }
    const applicationWorld = envelope => envelope.kind === 'stats' ? 'Any' : envelope.world === 'Any' ? jpxConfigWorld() : envelope.world;
    const activeApplication = (context, world) => context.state.applied[world]?.[context.active[world]];
    function matchingApplication(context, world, id) {
        const record = context.state.applied[world]?.[id];
        return matchesApplied(record, context.native[world]) ? record : null;
    }
    function resetPage(page) {
        importGeneration++;
        cancelListDrag?.(); cancelListDrag = null;
        state.storeDispose?.(); state.storeDispose = null;
        root.querySelectorAll('.jpx-config-menu').forEach(node => node.remove());
        state.page = page; state.back = null; clearNotice(); importFeedback.clear(); root.replaceChildren();
    }
    async function confirmAction(title, options, content, { validate, focus } = {}) {
        if (state.dialog) return null;
        const focused = document.activeElement, overlay = div('jpx-config-overlay');
        const box = el('section', undefined, 'jpx-config-confirm'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
        const heading = el('h3', title); heading.id = getUniqueId('config-confirm'); box.setAttribute('aria-labelledby', heading.id); box.append(heading);
        if (content) box.append(content);
        const actions = div('jpx-config-actions'); box.append(actions); overlay.append(box);
        const siblings = [...root.children]; siblings.forEach(node => node.inert = true); root.append(overlay);
        return new Promise(resolve => {
            const finish = value => {
                overlay.remove(); state.dialog = null; siblings.forEach(node => node.inert = false);
                if (focused?.isConnected) focused.focus({ preventScroll: true }); resolve(value);
            };
            state.dialog = finish;
            for (const [value, label, primary] of options) actions.append(button(label, () => {
                if (!validate || validate(value)) finish(value);
            }, primary ? 'jpx-config-primary' : ''));
            overlay.addEventListener('keydown', event => {
                if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); finish(null); }
                trapJpxDialogFocus(event, () => [...box.querySelectorAll('button,select,input')].filter(node => !node.disabled));
            });
            (focus || actions.querySelector('button'))?.focus();
        });
    }
    // A cancel/confirm pair; resolves true only for the primary action.
    const confirmed = async (title, label, content) => await confirmAction(title, [['cancel', tr('cancel')], ['confirm', label, true]], content) === 'confirm';
    function pageTabs(mineActive, onMine, onStore) {
        const nav = div('jpx-config-nav');
        for (const [label, action, pressed] of [['mine', onMine, mineActive], ['store', onStore, !mineActive]]) {
            const tab = button(tr(label), action); tab.setAttribute('aria-pressed', String(pressed)); nav.append(tab);
        }
        return nav;
    }
    function titleInput(value) {
        const input = el('input'); input.type = 'text'; input.required = true; input.maxLength = 100; input.value = value; return input;
    }
    function pageHeader(back, title) {
        const header = div('jpx-config-editor-header'); header.append(back, el('strong', title)); return header;
    }
    function captureList() { if (state.page === 'mine' && body) state.scroll = body.scrollTop; }
    function showMine() {
        resetPage('mine');
        listVersion = null;
        const toolbar = div('jpx-config-toolbar');
        const nav = pageTabs(true, () => {}, () => { captureList(); showStore(); }); nav.setAttribute('role', 'group'); nav.setAttribute('aria-label', tr('name'));
        root.append(renderSelection());
        const search = el('input'); search.type = 'search'; search.placeholder = tr('search'); search.setAttribute('aria-label', tr('search')); search.value = state.query;
        search.addEventListener('input', () => { state.query = search.value; refresh(); });
        const queryBar = div('jpx-store-querybar');
        const filters = div('jpx-store-filter-grid'); filters.id = getUniqueId('config-filters');
        const toggle = button(tr('filters'), () => { state.filtersOpen = !state.filtersOpen; updateFilters(); }, 'jpx-store-filter-toggle');
        toggle.setAttribute('aria-controls', filters.id); queryBar.append(search, toggle);
        const controls = {};
        for (const [key, label, choices] of [
            ['world', 'world', [['', tr('allWorlds')], ...worlds.filter(([value]) => value !== 'Any')]],
            ['style', 'style', [['', tr('allStyles')], ...nativeChoices(BATTLE_STYLES)]],
            ['scenario', 'scenario', [['', tr('allBattles')], ...nativeChoices(scenarios)]],
            ['kind', 'type', [['', tr('allTypes')], ['battle-mode', tr('singleMode')], ['battle', tr('allBattle')], ['stats', tr('stats')]]]
        ]) {
            const control = select(choices, state[key]); controls[key] = control;
            control.setAttribute('aria-label', tr(label)); control.dataset.configFilter = key;
            control.addEventListener('change', () => setFilter(key, control.value));
            filters.append(control);
        }
        const results = div('jpx-store-results');
        resultCount = el('span', '', 'jpx-store-result-count'); resultCount.setAttribute('role', 'status');
        const clear = button(tr('clearFilters'), () => {
            state.query = state.world = state.style = state.scenario = state.kind = ''; search.value = ''; refresh();
        }, 'jpx-store-clear');
        const sort = select([['type', tr('typeSort')], ['updated', tr('latest')], ['name', tr('nameSort')], ['manual', tr('manualSort')]], state.sort);
        sort.setAttribute('aria-label', tr('sort')); sort.dataset.configSort = '';
        sort.addEventListener('change', () => {
            state.sort = sort.value; refresh();
            try { localStorage.setItem(sortKey, state.sort); } catch { error({ code: 'storageError' }); }
        });
        results.append(resultCount, clear, sort);
        const header = div('jpx-config-list-header jpx-store-browse-header jpx-store-view-header'); header.append(filters, results);
        function updateFilters() {
            const active = Object.keys(controls).filter(key => state[key]).length;
            toggle.textContent = tr('filters') + (active ? ' (' + active + ')' : '');
            toggle.setAttribute('aria-expanded', String(state.filtersOpen)); filters.dataset.open = String(state.filtersOpen);
            clear.hidden = !active && !state.query;
            for (const [key, control] of Object.entries(controls)) {
                control.value = state[key];
                control.disabled = ['style', 'scenario'].includes(key) && state.kind === 'stats';
            }
        }
        function refresh() { updateFilters(); state.scroll = 0; renderList(); body.scrollTop = 0; }
        refreshFilters = refresh;
        filters.addEventListener('keydown', event => {
            if (event.key === 'Escape' && state.filtersOpen && root.closest('.jpx-settings-mobile')) {
                event.preventDefault(); event.stopPropagation(); state.filtersOpen = false; updateFilters(); toggle.focus();
            }
        });
        const actions = div('jpx-config-actions');
        actions.append(button(tr('new'), () => { captureList(); showSettings(); }, 'jpx-config-primary'), button(tr('import'), () => importFile()));
        toolbar.append(nav, queryBar, actions);
        body = div('jpx-config-body'); list = div('jpx-config-list'); body.append(list);
        root.append(toolbar, header, importFeedback.node, notice, body); updateFilters(); renderList(); body.scrollTop = state.scroll;
        cancelListDrag = bindStatsListDrag(list, moveEntry, { row: '.jpx-config-row', handle: '.jpx-config-grip', idKey: 'configId', scroller: body, previewClass: 'jpx-config-drag-preview',
            preview: row => [createSettingsIcon('grip'), el('strong', row.querySelector('.jpx-config-title strong').textContent)], afterMove: () => {} });
    }
    function renderSelection(selection = div('jpx-config-selection')) {
        selection.replaceChildren();
        const selected = getJpxSelectedBattleMode();
        const summary = div('jpx-selection-summary');
        const mode = el('span', tr(selected ? 'fixedMode' : 'automaticMode'), 'jpx-selection-mode');
        mode.dataset.fixed = String(!!selected); if (selected) mode.title = tr('fixedHint');
        summary.append(mode);
        if (selected) summary.append(el('span', jpxConfigModeLabel(selected), 'jpx-selection-name'));
        else summary.append(el('span', t('cB.' + jpxConfigWorld()), 'jpx-selection-world'));
        const actions = div('jpx-selection-actions');
        if (state.page !== 'scenes') actions.append(button(tr('sceneAssignments'), () => {
            captureList(); showScenes();
            if (!jpxLoadoutConfirmed && state.sceneWorld === jpxConfigWorld() && !getJpxLoadoutCatalog().personas.length)
                ensureJpxModeDetection(true).catch(error);
        }, 'jpx-scene-open'));
        if (selected) actions.append(button(tr('restoreAutomatic'), () => { restoreJpxAutomaticSelection(); state.page === 'scenes' ? showScenes() : showMine(); }));
        selection.append(summary, actions); return selection;
    }
    function showScenes() {
        resetPage('scenes'); state.back = showMine;
        state.sceneWorld ||= jpxConfigWorld();
        state.sceneStyle ||= getDetectedJpxBattleStyle() || BATTLE_STYLES[0];
        const top = div('jpx-config-toolbar');
        top.append(backButton(showMine), el('strong', tr('sceneAssignments')));
        const selectedMode = getJpxSelectedBattleMode();
        const controls = div('jpx-config-form jpx-scene-context');
        const world = select(worlds.slice(0, 2), state.sceneWorld), style = select(nativeChoices(BATTLE_STYLES), state.sceneStyle);
        world.dataset.sceneWorld = ''; style.dataset.sceneStyle = '';
        controls.append(field(tr('world'), world));
        world.addEventListener('change', () => {
            state.sceneWorld = world.value; state.sceneLoadout = null; state.expandedPersonas = null;
            showScenes(); root.querySelector('[data-scene-world]').focus({ preventScroll: true });
        });
        style.addEventListener('change', () => { state.sceneStyle = style.value; showScenes(); });
        const content = div('jpx-config-body jpx-scenes-body');
        root.append(top); if (selectedMode) root.append(renderSelection());
        content.append(controls); root.append(notice, content);
        const application = appliedContext(), routes = application.state.scenes?.[state.sceneWorld] || {}, native = application.native[state.sceneWorld] || {};
        renderSceneLoadouts(content, application);
        const styleControls = div('jpx-config-form jpx-scene-context');
        styleControls.append(field(tr('style'), style));
        content.append(el('h3', tr('styleSceneRules'), 'jpx-style-scene-heading'), styleControls);
        const detected = getDetectedJpxBattleStyle();
        const execution = selectedMode ? { mode: selectedMode, id: application.state.active?.[jpxConfigWorld()] } : resolveJpxScene(detected, battleType);
        const entryById = id => application.state.entries.find(entry => entry.id === id);
        const strategyName = (resolved, world, config) => entryById(resolved.id)?.envelope.title ||
            application.state.entries.find(entry => application.state.applied[world]?.[entry.id]?.scopes.includes(resolved.mode) &&
                matchesApplied(application.state.applied[world][entry.id], config))?.envelope.title || tr('current');
        const viewingCurrent = state.sceneWorld === jpxConfigWorld() && state.sceneStyle === detected;
        const scenes = ['General', 'Arena', 'Item', state.sceneWorld === 'Isekai' ? 'Tower' : 'Encounter', 'Battle1000'];
        if (selectedMode || !viewingCurrent || battleType && !scenes.includes(battleType)) {
            const executingName = execution.rules || selectedMode ? strategyName(execution, jpxConfigWorld(), application.native[jpxConfigWorld()]) : tr('unassigned');
            const current = div('jpx-scene-executing');
            if (detected) current.append(el('span', tr('currentStyle') + ' · ' + t('cB.' + detected)));
            current.append(el('span', tr('executing'), 'jpx-scene-badge'), el('span', execution.mode ? jpxConfigModeLabel(execution.mode) : '—'), el('strong', executingName));
            content.append(current);
        }
        const table = div('jpx-scenes-table'); content.append(table);
        const candidates = application.state.entries.filter(entry => entry.envelope.kind !== 'stats' && ['Any', state.sceneWorld].includes(entry.envelope.world) && visibleSavedEntry(entry, application));
        const options = candidates.flatMap(entry => BATTLE_MODES.filter(mode => jpxModeStyle(mode) === state.sceneStyle && jpxConfigHasContent(entry.envelope.config[mode])).map(mode => ({ entry, mode })));
        const general = resolveJpxScene(state.sceneStyle, 'General', routes, native);
        const inheritLabel = tr('inheritGeneral') + (general.rules ? ' · ' + strategyName(general, state.sceneWorld, native) : '');
        for (const scene of scenes) {
            const target = state.sceneStyle + '_' + scene, route = routes[target];
            const resolved = resolveJpxScene(state.sceneStyle, scene, routes, native);
            const row = el('article', undefined, 'jpx-scene-row'); row.dataset.scene = scene;
            const info = el('label', undefined, 'jpx-scene-label'), name = strategyName(resolved, state.sceneWorld, native);
            info.append(el('strong', jpxConfigSceneLabel(scene)));
            row.dataset.general = String(scene === 'General'); row.dataset.inherited = String(resolved.inherited);
            if (!selectedMode && viewingCurrent && scene === battleType && resolved.rules) {
                row.dataset.executing = 'true'; info.append(el('span', tr('inUse'), 'jpx-scene-badge'));
            }
            const choices = [['', scene === 'General' ? tr('unassigned') : inheritLabel]];
            if (!Object.hasOwn(routes, target) && jpxConfigHasContent(native[target])) choices.push(['native', name]);
            for (const {entry, mode} of options) choices.push([JSON.stringify([entry.id, mode]), entry.envelope.title +
                (entry.envelope.kind === 'battle' ? ' · ' + jpxConfigSceneLabel(jpxModeScene(mode)) : '')]);
            const selected = route ? JSON.stringify([route.id, route.mode]) : choices.some(([value]) => value === 'native') ? 'native' : '';
            if (route && !choices.some(([value]) => value === selected)) choices.push([selected, name]);
            const picker = select(choices, selected); picker.id = getUniqueId('scene-strategy'); info.htmlFor = picker.id;
            if (CSS.supports('appearance', 'base-select')) {
                const face = el('button'); face.type = 'button';
                face.append(el('selectedcontent')); picker.prepend(face);
            }
            picker.setAttribute('aria-label', jpxConfigSceneLabel(scene));
            const outdated = route && entryById(route.id)?.revision !== route.revision;
            if (outdated) info.append(el('span', tr('assignmentOlder'), 'jpx-scene-update'));
            const save = button(tr('assign'), async () => {
                if (picker.value === 'native') return;
                const pair = picker.value ? JSON.parse(picker.value) : null;
                const candidate = pair && candidates.find(entry => entry.id === pair[0]);
                if (pair && !candidate) throw jpxConfigError('worldMismatch');
                if (candidate && jpxConfigContainsCode(candidate.envelope) && !await confirmed(tr('customCode'), tr('assign'))) return;
                library.assignScene(state.sceneWorld, target, candidate?.id || null, pair?.[1], candidate?.revision, route || null);
                if (state.sceneWorld === jpxConfigWorld()) syncJpxSceneRuntime();
                signalJpxConfigWorld(state.sceneWorld);
                const scrollTop = content.scrollTop;
                announceJpxConfigLibrary(); showScenes(); notify(tr('assigned'));
                root.querySelector('.jpx-scenes-body').scrollTop = scrollTop;
                root.querySelector('[data-scene="' + scene + '"] select')?.focus({ preventScroll: true });
            }, 'jpx-config-primary');
            const cancel = button(tr('cancel'), () => { picker.value = selected; updatePending(); picker.focus({ preventScroll: true }); });
            const pending = div('jpx-scene-pending'); pending.append(cancel, save);
            function updatePending() {
                const changed = picker.value !== selected || !!outdated && picker.value !== 'native';
                pending.hidden = !changed; row.dataset.pending = String(changed);
                picker.title = picker.selectedOptions[0]?.textContent || '';
            }
            picker.addEventListener('change', updatePending); updatePending();
            const actions = div('jpx-scene-controls'); actions.append(picker, pending); row.append(info, actions); table.append(row);
        }
    }
    function renderSceneLoadouts(content, application) {
        const world = state.sceneWorld, catalog = getJpxLoadoutCatalog(world);
        const bindings = (application.state.bindings || []).filter(binding => binding.world === world);
        const entries = new Map(application.state.entries.map(entry => [entry.id, entry]));
        // Old catalogs recorded the available set numbers only at world level.
        const personas = new Map(catalog.personas.map(persona => [persona.id, {
            name:persona.name, sets:new Map((persona.sets.length ? persona.sets : catalog.sets.map(id => ({id})))
                .map(set => [set.id, set.name || '']))
        }]));
        const bySet = new Map();
        for (const binding of bindings) {
            if (!personas.has(binding.personaId)) personas.set(binding.personaId, {name:'', sets:new Map()});
            const {sets} = personas.get(binding.personaId);
            if (!sets.has(binding.setId)) sets.set(binding.setId, '');
            bySet.set(binding.personaId + '/' + binding.setId, binding);
        }
        if (![...personas.values()].some(persona => persona.sets.size)) {
            content.append(el('p', tr('noLoadouts'), 'jpx-loadout-empty')); return;
        }
        const equipped = jpxLoadoutConfirmed?.world === world ? jpxLoadoutConfirmed : null;
        const known = ctx => ctx?.world === world && personas.get(ctx.personaId)?.sets.has(ctx.setId);
        const initial = [state.sceneLoadout, equipped, catalog.current].find(known);
        const first = [...personas].find(([, persona]) => persona.sets.size);
        const selected = initial || {world, personaId:first[0], setId:first[1].sets.keys().next().value};
        state.sceneLoadout = selected;
        state.expandedPersonas ||= new Set([selected.personaId]);
        const groups = div('jpx-loadout-groups'), editor = div('jpx-loadout-editor');
        const personaLabel = id => personas.get(id).name || tr('personaNumber', {id});
        const setLabel = (p, id) => {
            const name = personas.get(p).sets.get(id), number = tr('setNumber', {id});
            return name && name !== number ? number + ' · ' + name : number;
        };
        const rows = [];
        function edit(context, moveFocus) {
            state.sceneLoadout = context;
            for (const row of rows) row.setAttribute('aria-pressed', String(row.dataset.personaId === context.personaId && row.dataset.setId === context.setId));
            const binding = bySet.get(context.personaId + '/' + context.setId);
            const title = personaLabel(context.personaId) + ' / ' + setLabel(context.personaId, context.setId);
            const choices = [['', tr('byStyleScene')]];
            for (const entry of application.state.entries) {
                if (entry.envelope.kind === 'stats') continue;
                if (entry.id !== binding?.id && (!['Any', world].includes(entry.envelope.world) || !visibleSavedEntry(entry, application))) continue;
                choices.push([entry.id, entry.envelope.title + (entry.envelope.mode ? ' · ' + jpxConfigModeLabel(entry.envelope.mode) : '')]);
            }
            const picker = select(choices, binding?.id || ''); picker.dataset.loadoutConfig = '';
            const label = el('label', tr('loadoutStrategy') + ' · ' + title);
            picker.id = getUniqueId('loadout-config'); label.htmlFor = picker.id;
            const save = button(tr('save'), async () => {
                const entry = entries.get(picker.value);
                if (entry) {
                    const warning = entry.envelope.kind === 'battle' || jpxConfigContainsCode(entry.envelope);
                    if (warning) {
                        const details = div();
                        if (entry.envelope.kind === 'battle') details.append(el('p', tr('applyAll')));
                        if (jpxConfigContainsCode(entry.envelope)) details.append(el('p', tr('customCode')));
                        if (!await confirmed(title, tr('save'), details)) return;
                    }
                    saveLoadoutBinding(context, entry, binding);
                } else if (binding) removeLoadoutBinding(context, binding.id);
                const scrollTop = content.scrollTop;
                announceJpxConfigLibrary(); notify(tr('saved'));
                const next = root.querySelector('.jpx-scenes-body');
                next.scrollTop = scrollTop; next.querySelector('[data-loadout-config]')?.focus({preventScroll:true});
            }, 'jpx-config-primary');
            save.dataset.loadoutSave = '';
            const cancel = button(tr('cancel'), () => { picker.value = binding?.id || ''; changed(); picker.focus(); });
            const actions = div('jpx-scene-pending'); actions.append(cancel, save);
            function changed() {
                const entry = entries.get(picker.value);
                const needsTrust = binding && entry?.id === binding.id && binding.trustedRevision !== entry.revision && jpxConfigContainsCode(entry.envelope);
                actions.hidden = picker.value === (binding?.id || '') && !needsTrust;
            }
            picker.addEventListener('change', changed); changed();
            editor.replaceChildren(label, picker, actions);
            if (moveFocus) picker.focus();
        }
        const sortedIds = map => [...map.keys()].sort((a,b) => Number(a) - Number(b));
        for (const personaId of sortedIds(personas)) {
            const {sets} = personas.get(personaId);
            if (!sets.size) continue;
            const group = el('details'), summary = el('summary', personaLabel(personaId));
            group.dataset.personaId = personaId; group.open = state.expandedPersonas.has(personaId);
            group.addEventListener('toggle', () => {
                if (!group.isConnected) return;
                if (group.open) state.expandedPersonas.add(personaId); else state.expandedPersonas.delete(personaId);
            });
            group.append(summary);
            for (const setId of sortedIds(sets)) {
                const context = {world, personaId, setId}, binding = bySet.get(personaId + '/' + setId);
                const row = button('', () => edit(context, true), 'jpx-loadout-row');
                row.dataset.personaId = personaId; row.dataset.setId = setId;
                const setName = el('span', setLabel(personaId, setId));
                if (jpxLoadoutSame(equipped, context)) setName.append(el('span', tr('inUse'), 'jpx-scene-badge'));
                row.append(setName, el('span', entries.get(binding?.id)?.envelope.title || tr('byStyleScene')));
                rows.push(row); group.append(row);
            }
            groups.append(group);
        }
        content.append(groups, editor); edit(selected, false);
    }
    const sceneAssigned = (entry, application) => Object.values(application.state.scenes || {}).some(routes => Object.values(routes).some(route => route?.id === entry.id));
    function visibleSavedEntry(entry, application = appliedContext()) {
        // Hide only untouched placeholders from older migrations, in every picker.
        if (entry.source?.type === 'native' && entry.revision === 1 && !Object.values(application.state.active || {}).includes(entry.id) && !sceneAssigned(entry, application)) {
            const mode = entry.envelope.mode, saved = application.saved[entry.envelope.world];
            const rules = saved?.[mode] || (mode === '1H_Mage_General' ? saved?.Battlecaster_General : null);
            return !!(jpxConfigHasContent(entry.envelope.config[mode]) && jpxConfigHasContent(rules));
        }
        return true;
    }
    function renderList() {
        cancelListDrag?.();
        const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/[_·/\-]+/g, ' ').replace(/\s+/g, ' ').trim();
        const query = normalize(state.query), words = query.split(' ').filter(Boolean);
        const application = appliedContext();
        const selection = root.querySelector('.jpx-config-selection'); if (selection) renderSelection(selection);
        const detectedStyle = getDetectedJpxBattleStyle();
        const detectedMode = detectedStyle ? getBattleMode(detectedStyle) : '';
        const version = [application, query, detectedStyle, detectedMode, getJpxSelectedBattleMode(), state.world, state.style, state.scenario, state.kind, state.sort,
            localStorage.getItem(jpxLoadoutKey('Persistent')), localStorage.getItem(jpxLoadoutKey('Isekai'))];
        if (listVersion?.every((value, index) => value === version[index])) { ensureJpxModeDetection(); return; }
        const fragment = document.createDocumentFragment();
        const loadouts = new Map(), entryBindings = new Map();
        for (const binding of application.state.bindings || []) {
            if (!loadouts.has(binding.world)) loadouts.set(binding.world, getJpxLoadoutCatalog(binding.world));
            if (!entryBindings.has(binding.id)) entryBindings.set(binding.id, []);
            entryBindings.get(binding.id).push(binding);
        }
        if (orderedContext !== application || orderedBy !== state.sort) {
            orderedEntries = [...application.state.entries];
            if (state.sort !== 'manual') orderedEntries.sort((a, b) =>
                (state.sort === 'type' ? typeOrder(a, b) : state.sort === 'updated' ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt) : 0) ||
                collator.compare(a.envelope.title, b.envelope.title) || a.id.localeCompare(b.id));
            orderedContext = application; orderedBy = state.sort;
        }
        const entries = orderedEntries.filter(entry => {
            if (!visibleSavedEntry(entry, application)) return false;
            const envelope = entry.envelope, data = classify(envelope);
            const matches = (!state.world || envelope.world === state.world || envelope.world === 'Any') &&
                (!state.kind || envelope.kind === state.kind) &&
                ((!state.style && !state.scenario) || data.modes.some(mode => (!state.style || jpxModeStyle(mode) === state.style) &&
                    (!state.scenario || jpxModeScene(mode) === state.scenario)));
            if (!matches || !words.length) return matches;
            const text = normalize([envelope.title, meta(envelope), ...data.modes, ...[...data.styles, ...data.battles].map(value => t('cB.' + value)), ...data.elements.map(value => tr(value))].join(' '));
            return words.every(word => text.includes(word));
        });
        const routedStyle = getManagedBattleStyle(battleStyle || detectedStyle), sceneSelection = resolveJpxScene(routedStyle, battleType);
        const fixedMode = getJpxSelectedBattleMode();
        const here = jpxConfigWorld();
        const hasSceneRoute = [routedStyle + '_' + battleType, routedStyle + '_General'].some(mode => Object.hasOwn(jpxSceneRuntime.scenes, mode));
        for (const entry of entries) {
            const row = el('article', undefined, 'jpx-config-row'); row.dataset.configId = entry.id;
            const {envelope} = entry, stats = envelope.kind === 'stats';
            const localWorld = stats ? 'Any' : here;
            const localRecord = matchingApplication(application, localWorld, entry.id);
            const selectedId = stats || fixedMode || !hasSceneRoute ? application.active[localWorld] : null;
            const current = !stats && !fixedMode && hasSceneRoute && (sceneSelection.id || !sceneSelection.rules)
                ? sceneSelection.id === entry.id
                : !!localRecord &&
                    (selectedId ? selectedId === entry.id : stats || localRecord.scopes.includes(detectedMode));
            // An action updates one world's snapshot. Old fixed copies and copies in
            // other worlds can legitimately be at a different revision.
            const appWorld = applicationWorld(envelope);
            const assignable = jpxCanAssignScene(envelope, appWorld);
            // Legacy fixed copies may run outside the config's declared world.
            // Automatic scene assignments belong to the config's own world.
            const world = current && (!assignable || fixedMode) ? localWorld : appWorld;
            const routes = application.state.scenes?.[world];
            const applied = world === localWorld ? localRecord : matchingApplication(application, world, entry.id);
            const isFixedWorld = !!activeApplication(application, world)?.mode;
            const autoMode = assignable && !isFixedWorld;
            const styleRoute = autoMode && routes?.[envelope.mode];
            const assigned = styleRoute?.id === entry.id;
            const sceneRoute = !stats && !fixedMode && sceneSelection.id === entry.id && routes?.[sceneSelection.mode];
            const currentScene = sceneRoute?.id === entry.id;
            const staleRoutes = !stats && !isFixedWorld
                ? Object.entries(routes || {}).filter(([, route]) => route?.id === entry.id && route.revision !== entry.revision)
                : [];
            const route = currentScene ? sceneRoute : assigned ? styleRoute : null;
            const revision = route?.revision ?? applied?.revision;
            const outdated = staleRoutes.length > 0 || revision !== undefined && revision !== entry.revision;
            row.dataset.active = String(current);
            const info = div('jpx-config-info'), title = div('jpx-config-title');
            if (state.sort === 'manual') {
                const dragLabel = t('cGen.dragRule'), grip = button(dragLabel, () => {}, 'jpx-config-grip'); grip.replaceChildren(createSettingsIcon('grip'));
                grip.title = dragLabel; grip.setAttribute('aria-label', dragLabel + ': ' + entry.envelope.title);
                grip.addEventListener('keydown', event => {
                    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault(); event.stopPropagation();
                    const rows = listRows(), from = rows.findIndex(row => row.dataset.configId === entry.id);
                    const to = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : from + (event.key === 'ArrowUp' ? -1 : 1);
                    moveEntry(entry.id, Math.max(0, Math.min(rows.length - 1, to)));
                }); title.append(grip);
            }
            title.append(el('strong', entry.envelope.title));
            if (current) title.append(el('span', tr('inUse'), 'jpx-config-status'));
            if (sceneAssigned(entry, application)) title.append(el('span', tr('assigned'), 'jpx-config-assigned'));
            if (detectedStyle && classify(entry.envelope).styles.includes(detectedStyle) &&
                ['Any', jpxConfigWorld()].includes(entry.envelope.world)) title.append(el('span', tr('currentStyle'), 'jpx-config-detected'));
            info.append(title, tags(entry.envelope));
            const bindings = entryBindings.get(entry.id) || [];
            if (bindings.length) {
                const label = bindings.map(binding => bindingLabel(binding, loadouts.get(binding.world))).join(' / ');
                const bound = button(label, () => showBindings(entry), 'jpx-config-binding');
                bound.title = tr('bind') + ': ' + label; info.append(bound);
            }
            const actions = div('jpx-config-actions');
            const showAction = autoMode ? !assigned && !currentScene : !current || envelope.kind === 'battle-mode' && currentScene;
            if (outdated || showAction) {
                const refreshScenes = outdated && !isFixedWorld && (staleRoutes.length > 0 || currentScene || assigned);
                const refreshNativeAuto = outdated && !refreshScenes && !isFixedWorld && !!applied && !assigned && !currentScene;
                const apply = button(tr(outdated ? 'updateApply' : 'apply'), () => {
                    if (refreshScenes) return updateAssignedScenes(entry, world, routes);
                    if (refreshNativeAuto) return updateNativeAuto(entry, world);
                    return applyEntry(entry, world);
                }, 'jpx-config-primary');
                if (envelope.kind === 'battle-mode' && !autoMode && !refreshScenes && !refreshNativeAuto &&
                    !(envelope.mode.endsWith('_Colosseum') && !isFixedWorld)) apply.title = tr('fixedHint');
                actions.append(apply);
            }
            actions.append(button(tr('edit'), () => { captureList(); chooseEditor(entry); }));
            const more = button(tr('more'), () => showMore(more, entry), 'jpx-config-more');
            more.replaceChildren(createSettingsIcon('more')); more.setAttribute('aria-label', tr('more') + ': ' + entry.envelope.title); more.title = tr('more');
            actions.append(more); row.append(info, actions); fragment.append(row);
        }
        resultCount.textContent = tr('resultCount', { count: entries.length });
        if (!entries.length) fragment.append(el('p', tr(query || state.world || state.style || state.scenario || state.kind ? 'noMatches' : 'empty'), 'jpx-config-empty'));
        list.replaceChildren(fragment);
        listVersion = version;
        ensureJpxModeDetection();
    }
    const listRows = () => [...list.querySelectorAll('.jpx-config-row')], rowOf = id => listRows().find(row => row.dataset.configId === id);
    function moveEntry(id, destination) {
        if (state.sort !== 'manual') return;
        const ids = listRows().map(row => row.dataset.configId), from = ids.indexOf(id);
        if (from < 0 || destination < 0 || destination >= ids.length || destination === from) return;
        const reordered = [...ids]; reordered.splice(from, 1); reordered.splice(destination, 0, id);
        try {
            captureList(); library.reorder(reordered, ids); renderList(); body.scrollTop = state.scroll;
            rowOf(id)?.querySelector('.jpx-config-grip')?.focus({ preventScroll: true });
        } catch (cause) { error(cause); }
    }
    function showMore(anchor, entry) {
        if (anchor.popoverTargetElement?.isConnected) return;
        root.querySelectorAll('.jpx-config-menu').forEach(node => node.remove());
        const menu = div('jpx-config-menu'); menu.setAttribute('popover', 'auto'); menu.setAttribute('role', 'group');
        const add = (label, action, disabled = false) => {
            const item = button(label.startsWith('cGen.') ? t(label) : tr(label), async () => { menu.hidePopover(); await action(); }); item.disabled = disabled; menu.append(item);
        };
        if (state.sort === 'manual') {
            const rows = listRows(), index = rows.findIndex(row => row.dataset.configId === entry.id);
            for (const [label, destination] of [['moveTop', 0], ['moveUp', index - 1], ['moveDown', index + 1], ['moveBottom', rows.length - 1]])
                add('cGen.' + label, () => moveEntry(entry.id, destination), destination < 0 || destination >= rows.length || destination === index);
        }
        add('rename', () => renameEntry(entry, anchor));
        if (entry.envelope.kind === 'battle-mode' && jpxConfigHasContent(entry.envelope.config[entry.envelope.mode])) add('generalApplyFixed', () => applyEntry(entry, applicationWorld(entry.envelope), true));
        if (entry.envelope.kind !== 'stats') add('bind', () => showBindings(entry));
        add('settings', () => { captureList(); showSettings(entry); });
        add('duplicate', () => { const envelope = jpxConfigClone(entry.envelope); envelope.title = (envelope.title + ' · ' + tr('copySuffix')).slice(0,100); library.save(envelope, { source: entry.source }); showMine(); });
        add('export', () => exportEntry(entry));
        if (entry.envelope.kind === 'battle-mode') add('reset', async () => {
            if (!await confirmed(tr('resetConfirm'), tr('reset'))) return;
            captureList(); openEditor(entry, entry.envelope.mode);
            state.editor.history.run(tr('reset'), () => {
                const mode = entry.envelope.mode, config = state.editor.draft.envelope.config, execution = config[mode].jpxPlusExecution;
                config[mode] = jpxConfigClone(defaultCfgBattle[mode] || { rules: [] });
                if (execution) config[mode].jpxPlusExecution = execution;
                state.editor.redraw();
            });
        });
        add('share', () => { captureList(); showStore(entry.envelope); });
        if (referenced(library.references(entry.id))) add('detach', () => detachEntry(entry, false));
        add('delete', () => detachEntry(entry, true));
        // Keep the opener linked so native light-dismiss and a second click agree.
        menu.style.visibility = 'hidden';
        root.append(menu); anchor.popoverTargetElement = menu;
        menu.addEventListener('toggle', () => {
            if (menu.matches(':popover-open')) {
                positionSettingsPopover(anchor, menu); menu.style.removeProperty('visibility');
                menu.querySelector('button')?.focus({ preventScroll: true });
            } else {
                menu.remove(); if (anchor.popoverTargetElement === menu) anchor.popoverTargetElement = null;
            }
        });
    }
    const stale = entry => library.get(entry.id)?.revision !== entry.revision;
    const referenced = refs => refs.applied.length || refs.bindings.length || refs.scenes.length;
    async function detachEntry(entry, removeEntry) {
        const refs = library.references(entry.id), content = el('div');
        content.append(el('p', tr('detachHint')));
        const locations = el('ul');
        for (const ref of refs.applied) locations.append(el('li', t('cB.' + ref.world) + ' · ' +
            (ref.selected ? tr('fixedMode') + ' · ' : '') + ref.scopes.map(scope => BATTLE_MODES.includes(scope) ? jpxConfigModeLabel(scope) : scope).join(', ')));
        for (const ref of refs.bindings) locations.append(el('li', bindingLabel(ref)));
        for (const ref of refs.scenes) locations.append(el('li', tr('sceneAssignments') + ' · ' + t('cB.' + ref.world) + ' · ' + jpxConfigModeLabel(ref.mode)));
        content.append(locations);
        const label = removeEntry ? referenced(refs) ? 'detachDelete' : 'delete' : 'detach';
        if (!await confirmed(tr(removeEntry ? 'deleteConfirm' : 'detach'), tr(label), content)) return;
        library.detach(entry.id, entry.revision, removeEntry, refs);
        syncJpxSceneRuntime();
        for (const world of new Set([...refs.applied, ...refs.scenes].map(ref => ref.world))) signalJpxConfigWorld(world);
        announceJpxConfigLibrary();
        showMine(); notify(tr(removeEntry ? 'deleted' : 'detached'));
    }
    async function renameEntry(entry, anchor) {
        captureList(); anchor.focus({ preventScroll: true });
        const input = titleInput(entry.envelope.title); input.pattern = '.*\\S.*'; input.setAttribute('aria-label', tr('title'));
        const content = div('jpx-config-rename'); content.append(input);
        input.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.isComposing) {
                event.preventDefault(); input.closest('.jpx-config-confirm').querySelector('.jpx-config-primary').click();
            }
        });
        const answer = confirmAction(tr('rename'), [['cancel', tr('cancel')], ['save', tr('save'), true]], content,
            { validate: value => value !== 'save' || input.reportValidity(), focus: input });
        input.select();
        if (await answer !== 'save' || state.disposed || state.page !== 'mine') return;
        library.rename(entry.id, input.value, entry.revision);
        renderList(); body.scrollTop = state.scroll;
        rowOf(entry.id)?.querySelector('.jpx-config-more')?.focus({ preventScroll: true });
        notify(tr('saved'));
    }
    function exportEntry(entry) {
        const blob = new Blob([JSON.stringify(entry.envelope.config, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob), anchor = el('a'); anchor.href = url;
        anchor.download = entry.envelope.title.replace(/[\\/:*?"<>|]/g, '_') + '.json'; anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function showSettings(entry, imported) {
        resetPage('settings');
        const header = pageHeader(backButton(showMine), tr(entry ? 'settings' : imported ? 'importWorld' : 'new'));
        body = div('jpx-config-body');
        const form = el('form', undefined, 'jpx-config-form');
        const envelope = entry ? jpxConfigClone(entry.envelope) : imported;
        const title = titleInput(envelope?.title || '');
        const mode = envelope?.mode || getBattleMode('OneHanded');
        const existing = envelope?.mode ? envelope.config[envelope.mode]?.jpxPlusExecution : null;
        const style = select([['auto', tr('auto')], ...nativeChoices(BATTLE_STYLES)], existing?.style || (entry ? 'auto' : jpxModeStyle(mode)));
        const element = select([['auto', tr('auto')], ...jpxConfigElements.map(value => [value, tr(value)])], existing?.element || 'auto');
        const world = select(worlds, envelope?.world || jpxConfigWorld());
        const scenario = select(nativeChoices(scenarios), jpxModeScene(mode));
        const single = !envelope || envelope.kind === 'battle-mode';
        form.append(field(tr('title'), title, true));
        if (single) form.append(field(tr('style'), style), field(tr('element'), element));
        form.append(field(tr('world'), world));
        if (single) form.append(field(tr('scenario'), scenario));
        if (envelope?.kind === 'stats') { world.value = 'Any'; world.disabled = true; }
        // An imported mode keeps its exact key. Changing a saved key is an explicit
        // config-setting action, never an automatic remapping during import.
        if (imported && single) { style.value = 'auto'; style.disabled = scenario.disabled = element.disabled = true; }
        const actions = div('jpx-config-actions jpx-config-wide');
        actions.append(button(tr('cancel'), showMine));
        const submit = el('button', tr(entry || imported ? 'save' : 'create'), 'jpx-config-primary'); submit.type = 'submit'; actions.append(submit); form.append(actions);
        form.addEventListener('submit', event => {
            event.preventDefault(); if (!form.reportValidity()) return;
            try {
                let next = envelope ? jpxConfigClone(envelope) : { schemaVersion:1, kind:'battle-mode', title:'', description:'', world:world.value, scriptVersion:window.JPXPlus.version, config:{battleVersion:defaultCfgBattle.battleVersion} };
                next.title = title.value.trim(); if (!next.title) { title.focus(); return; } next.world = world.value;
                if (single && !imported) {
                    const selectedStyle = style.value === 'auto' ? jpxModeStyle(mode) : style.value;
                    const nextMode = selectedStyle + '_' + scenario.value;
                    const rules = next.mode ? next.config[next.mode] : jpxConfigClone(defaultCfgBattle[nextMode] || defaultCfgBattle[selectedStyle + '_General'] || { rules:[] });
                    if (next.mode && next.mode !== nextMode) delete next.config[next.mode];
                    if (style.value !== 'auto' || element.value !== 'auto') rules.jpxPlusExecution = { style:style.value, element:element.value };
                    else delete rules.jpxPlusExecution;
                    next.mode = nextMode; next.config[nextMode] = rules;
                }
                const before = entry ? appliedContext() : null;
                const saved = library.save(next, entry ? { id:entry.id, source:entry.source } : {});
                const paused = entry ? syncSavedEntry(saved, before) : false;
                if (!entry && !imported) chooseEditor(saved); else {
                    showMine();
                    if (imported) {
                        importFeedback.show(tr('importAdded', { name: jpxImportDisplayName(saved.envelope.title), action:tr('apply') }), 'success', saved.envelope.title);
                    } else notify(tr(paused ? 'applyPaused' : 'saved'));
                }
            } catch (cause) {
                if (imported) importFeedback.show(tr(messageKey(cause, 'storageError')), 'error');
                else error(cause);
            }
        });
        body.append(form); root.append(header,importFeedback.node,notice,body);
        if (imported) importFeedback.show(tr('importReady'), 'draft');
        title.focus();
    }
    function importFile() {
        const generation = ++importGeneration;
        if (importFeedback.node.dataset.stage === 'reading') importFeedback.clear();
        const current = () => generation === importGeneration && !state.disposed && root.isConnected && state.page === 'mine';
        const input = el('input'); input.type = 'file'; input.accept = '.txt,.json';
        input.addEventListener('change', async () => {
            const file = input.files[0]; if (!file || !current()) return;
            clearNotice(); importFeedback.show(tr('importReading', { name: jpxImportDisplayName(file.name) }), 'reading', file.name);
            let reading = false;
            try {
                if (file.size > 2 * 1024 * 1024) throw jpxConfigError('tooLarge');
                reading = true;
                const fileText = await file.text();
                reading = false;
                // A newer selection, closed dialog or navigation owns the UI now.
                if (!current()) return;
                const value = JSON.parse(fileText, (key,value) => { if (['__proto__','prototype','constructor'].includes(key)) throw new Error('Invalid key'); return value; });
                let envelope;
                if (value?.schemaVersion === 1 && value.config) envelope = value;
                else {
                    const config = value, modes = BATTLE_MODES.filter(mode => Object.hasOwn(config,mode));
                    if (config.Battlecaster_General && !modes.includes('1H_Mage_General')) modes.push('Battlecaster_General');
                    const stats = !!config.statsVersion;
                    const mode = modes.length === 1 && Object.keys(config).every(key => ['battleVersion','version',modes[0]].includes(key)) ? modes[0] : null;
                    envelope = { schemaVersion:1, kind:stats?'stats':mode?'battle-mode':'battle', title:file.name.replace(/\.(json|txt)$/i,'').slice(0,100), description:'', world:stats?'Any':jpxConfigWorld(), scriptVersion:window.JPXPlus.version, ...(mode?{mode}:{}), config };
                }
                // Validate in a detached temporary store so the naming form never
                // writes a malformed archive to the real library.
                const temporary = new Map();
                const validator = createJpxConfigLibrary({ storage:{getItem:key=>temporary.get(key)||null,setItem:(key,value)=>temporary.set(key,value)}, key:'check', modes:BATTLE_MODES,battleVersion:defaultCfgBattle.battleVersion,statsVersion:defaultCfgStats.statsVersion });
                envelope = validator.save(envelope).envelope;
                captureList(); showSettings(null,envelope);
            } catch(cause) { if (current()) importFeedback.show(tr('importFailed', { name: jpxImportDisplayName(file.name),
                reason: tr(reading ? 'importReadError' : messageKey(cause, 'invalidConfig')) }), 'error', file.name); }
        }); input.click();
    }
    function bindingLabel(binding, catalog = getJpxLoadoutCatalog(binding.world)) {
        const persona = catalog.personas.find(item => item.id === binding.personaId);
        const set = persona?.sets.find(item => item.id === binding.setId);
        return [t('cB.' + binding.world), persona?.name || tr('personaNumber', { id: binding.personaId }),
            set?.name || tr('setNumber', { id: binding.setId })].join(' · ');
    }
    function saveLoadoutBinding(context, entry, previous) {
        library.setBinding(context, entry.id, entry.revision, previous?.id || null);
        if (jpxLoadoutSame(jpxLoadoutConfirmed, context)) applyJpxLoadoutBinding(context, true);
    }
    function removeLoadoutBinding(context, id) {
        library.removeBinding(context, id);
        if (context.world === jpxConfigWorld()) syncJpxSceneRuntime();
    }
    async function showBindings(entry) {
        if (stale(entry)) throw jpxConfigError('libraryChanged');
        initJpxLoadoutBindings();
        if (state.disposed || !root.isConnected) return;
        const content = div('jpx-config-bindings'), assignments = div('jpx-config-binding-list');
        const world = select(worlds.slice(0, 2), entry.envelope.world === 'Any' ? jpxConfigWorld() : entry.envelope.world);
        const persona = select([], ''), set = select([], ''), hint = el('p', undefined, 'jpx-config-binding-hint');
        const form = div('jpx-config-binding-fields');
        world.dataset.bindingWorld = ''; persona.dataset.bindingPersona = ''; set.dataset.bindingSet = '';
        form.append(field(tr('world'), world), field(tr('persona'), persona), field(tr('equipSet'), set));
        const fill = (select, values, value) => {
            select.replaceChildren(); addOptions(select, values);
            if (values.some(([id]) => id === value)) select.value = value;
            select.disabled = !values.length;
        };
        function updateSets() {
            const catalog = getJpxLoadoutCatalog(world.value), known = catalog.personas.find(item => item.id === persona.value);
            const ids = [...new Set(known?.sets.length ? known.sets.map(item => item.id) : catalog.sets)].sort((a, b) => Number(a) - Number(b));
            fill(set, ids.map(id => [id, known?.sets.find(item => item.id === id)?.name || tr('setNumber', { id })]),
                catalog.current?.personaId === persona.value ? catalog.current.setId : known?.lastSetId || set.value);
            hint.hidden = !!persona.value && !!set.value;
            hint.textContent = tr(log || document.querySelector('#riddlemaster') ? 'bindingUnavailable' : 'bindingUnknown');
            const submit = root.querySelector('.jpx-config-confirm .jpx-config-primary');
            if (submit) submit.disabled = !persona.value || !set.value;
        }
        function updatePersonas() {
            const catalog = getJpxLoadoutCatalog(world.value);
            fill(persona, catalog.personas.map(item => [item.id, item.name || tr('personaNumber', { id: item.id })]), catalog.current?.personaId || persona.value);
            updateSets();
        }
        function drawAssignments() {
            assignments.replaceChildren();
            for (const binding of library.readState().bindings?.filter(item => item.id === entry.id) || []) {
                const row = div('jpx-config-binding-item');
                row.append(el('span', bindingLabel(binding)), button(tr('unbind'), () => {
                    removeLoadoutBinding(binding, entry.id); drawAssignments();
                    (assignments.querySelector('button') || (persona.disabled ? world : persona)).focus({ preventScroll: true });
                    announceJpxConfigLibrary();
                })); assignments.append(row);
            }
        }
        world.addEventListener('change', updatePersonas); persona.addEventListener('change', updateSets);
        updatePersonas(); drawAssignments(); content.append(assignments, form, hint);
        if (entry.envelope.kind === 'battle') content.append(el('p', tr('applyAll')));
        if (jpxConfigContainsCode(entry.envelope)) content.append(el('p', tr('customCode')));
        const choicePromise = confirmAction(tr('bind'), [['close', tr('close')], ['bind', tr('bind'), true]], content,
            { focus: persona.disabled ? world : persona, validate: value => value !== 'bind' || !!persona.value && !!set.value });
        updateSets();
        if (!jpxLoadoutConfirmed) {
            ensureJpxModeDetection(true).then(() => { if (content.isConnected) updatePersonas(); });
        }
        const choice = await choicePromise;
        if (choice !== 'bind') return;
        const context = { world: world.value, personaId: persona.value, setId: set.value };
        const previous = library.readState().bindings?.find(item => jpxLoadoutSame(item, context));
        if (previous && previous.id !== entry.id) {
            const previousName = library.get(previous.id)?.envelope.title || '';
            if (!await confirmed(tr('replaceBinding', { name: previousName }), tr('bind'))) return;
        }
        saveLoadoutBinding(context, entry, previous);
        announceJpxConfigLibrary(); notify(tr('bound'));
    }
    function syncSavedEntry(saved, before) {
        const current = library.readState();
        const signaled = new Set();
        const validForScene = (world, mode) => saved.envelope.kind !== 'stats' &&
            ['Any', world].includes(saved.envelope.world) &&
            Object.hasOwn(saved.envelope.config, mode) &&
            jpxConfigHasRules(saved.envelope.config[mode]);
        for (const [world, routes] of Object.entries(current.scenes || {})) {
            for (const [target, route] of Object.entries(routes || {})) {
                if (route?.id !== saved.id) continue;
                if (validForScene(world, route.mode)) {
                    library.assignScene(world, target, saved.id, route.mode, saved.revision, route);
                } else {
                    library.assignScene(world, target, null, undefined, undefined, route);
                }
                signaled.add(world);
            }
        }
        let paused = false;
        if (signaled.has(jpxConfigWorld()) && syncJpxSceneRuntime()) paused = true;
        const committedWorlds = new Set();
        for (const [world, records] of Object.entries(before.state.applied || {})) {
            const record = records?.[saved.id];
            if (!record) continue;
            const isActive = before.state.active?.[world] === saved.id;
            const matchesNative = matchesApplied(record, before.native[world]);
            if (!isActive && !matchesNative) continue;
            if (!isActive && saved.envelope.kind !== 'stats' && !['Any', world].includes(saved.envelope.world)) {
                library.clearApplied(world, saved.id);
                signaled.add(world);
                continue;
            }
            const loadout = isActive && saved.envelope.kind === 'battle-mode' ? record.loadout : undefined;
            let shouldPause = isActive;
            if (!isActive && world === jpxConfigWorld() && log && !getJpxSelectedBattleMode()) {
                const effective = resolveJpxScene(battleStyle || getDetectedJpxBattleStyle(), battleType);
                const scopes = saved.envelope.kind === 'stats' ? ['stats'] :
                    saved.envelope.kind === 'battle'
                        ? BATTLE_MODES.filter(mode => Object.hasOwn(saved.envelope.config, mode))
                        : [saved.envelope.mode];
                shouldPause = !effective.assigned && scopes.includes(effective.mode);
            }
            if (commitJpxConfigEntry(saved, world, hooks.onApplied, loadout, { activate: isActive, pause: shouldPause })) paused = true;
            committedWorlds.add(world);
        }
        for (const world of signaled) {
            if (!committedWorlds.has(world)) signalJpxConfigWorld(world);
        }
        if (signaled.size || committedWorlds.size) announceJpxConfigLibrary();
        return paused;
    }
    async function applyEntry(entry, world, pin = false) {
        if (stale(entry)) { notify(tr('libraryChanged'), true); return; }
        const envelope = entry.envelope, stats = envelope.kind === 'stats';
        if (envelope.kind === 'battle-mode' && !jpxConfigHasRules(envelope.config[envelope.mode])) throw jpxConfigError('invalidConfig');
        const canAssign = !pin && jpxCanAssignScene(envelope), custom = jpxConfigContainsCode(envelope);
        let previous = !pin && envelope.kind === 'battle-mode' && appliedContext();
        if (envelope.kind === 'battle' || envelope.world === 'Any' || world !== jpxConfigWorld() || custom) {
            const content = div();
            if (envelope.kind === 'battle') content.append(el('p', tr('applyAll')));
            if (!stats && (!canAssign || envelope.world === 'Any')) {
                const target = select(worlds.slice(0,2), world);
                content.append(field(tr('applyWorld'), target));
                target.addEventListener('change', () => {
                    world = target.value;
                    if (previous) previous = appliedContext();
                });
            } else if (!stats) content.append(el('strong', worldLabel(world)));
            if (custom) content.append(el('p', tr('customCode')));
            if (!await confirmed(tr('applyScope'), tr('apply'), content)) return;
            if (previous && JSON.stringify(activeApplication(previous, world)) !== JSON.stringify(activeApplication(appliedContext(), world)))
                throw jpxConfigError('libraryChanged');
        }
        let paused = false;
        const autoWorld = !pin && envelope.kind === 'battle-mode' && !activeApplication(previous, world)?.mode;
        if (autoWorld && jpxCanAssignScene(envelope, world)) {
            const mode = envelope.mode, route = previous.state.scenes?.[world]?.[mode];
            library.assignScene(world, mode, entry.id, mode, entry.revision, route || null);
            if (world === jpxConfigWorld()) paused = syncJpxSceneRuntime();
            signalJpxConfigWorld(world);
            announceJpxConfigLibrary();
        } else {
            const activate = !(autoWorld && envelope.mode.endsWith('_Colosseum'));
            paused = commitJpxConfigEntry(entry, world, hooks.onApplied, undefined, { activate });
        }
        captureList(); showMine(); notify(tr(paused ? 'applyPaused' : 'applied'));
    }
    async function updateAssignedScenes(entry, world, routes) {
        if (jpxConfigContainsCode(entry.envelope) && !await confirmed(tr('customCode'), tr('updateApply'))) return;
        const before = appliedContext();
        for (const [target, route] of Object.entries(routes || {})) {
            if (route?.id === entry.id && route.revision !== entry.revision) {
                library.assignScene(world, target, entry.id, route.mode, entry.revision, route);
            }
        }
        const paused = world === jpxConfigWorld() && syncJpxSceneRuntime();
        const record = before.state.applied?.[world]?.[entry.id];
        if (record && matchesApplied(record, before.native[world])) {
            commitJpxConfigEntry(entry, world, hooks.onApplied, undefined, { activate: false, pause: false });
        } else {
            signalJpxConfigWorld(world);
        }
        announceJpxConfigLibrary();
        captureList(); showMine(); notify(tr(paused ? 'applyPaused' : 'assigned'));
    }
    async function updateNativeAuto(entry, world) {
        if (jpxConfigContainsCode(entry.envelope) && !await confirmed(tr('customCode'), tr('updateApply'))) return;
        let shouldPause = false;
        if (world === jpxConfigWorld() && log && !getJpxSelectedBattleMode()) {
            const effective = resolveJpxScene(battleStyle || getDetectedJpxBattleStyle(), battleType);
            shouldPause = !effective.assigned && (entry.envelope.kind === 'battle'
                ? Object.hasOwn(entry.envelope.config, effective.mode)
                : entry.envelope.mode === effective.mode);
        }
        const paused = commitJpxConfigEntry(entry, world, hooks.onApplied, undefined, { activate: false, pause: shouldPause });
        announceJpxConfigLibrary();
        captureList(); showMine(); notify(tr(paused ? 'applyPaused' : 'applied'));
    }
    function chooseEditor(entry) {
        // A detached schema editor uses the same fields without touching live cfgStats.
        if(entry.envelope.kind==='stats'){openEditor(entry,null);return;}
        const modes=modesOf(entry.envelope);
        if(modes.length===1){openEditor(entry,modes[0]);return;}
        resetPage('groups');const header=pageHeader(backButton(showMine),entry.envelope.title);
        body=div('jpx-config-body');
        for(const mode of modes)body.append(button(jpxConfigModeLabel(mode),()=>openEditor(entry,mode),'jpx-config-group'));
        root.append(header,notice,body);
    }
    function openEditor(entry,mode){
        resetPage('editor');
        const draft=jpxConfigClone(entry),editor=div('jpx-config-editor');
        const back=backButton(()=>leave(showMine)),header=pageHeader(back,entry.envelope.title);
        const content=div('jpx-config-editor-content'), footer=div('jpx-config-editor-footer');
        const undoButton=button(tr('undo'),()=>history.undo()),redoButton=button(tr('redo'),()=>history.redo());
        const saveButton=button(tr('save'),()=>saveEditor(),'jpx-config-primary');
        footer.append(undoButton,redoButton,saveButton);editor.append(header,content,footer);
        const previousHistory=settingsEditHistory;
        state.editor={draft,mode,baseline:'',previousHistory,revision:entry.revision,history:null};
        const draw=()=>{
            content.replaceChildren();
            if(mode){const section=el('div');content.append(section);renderBattleRuleSections(section,getSettingsSchemas().cfgBattleSchema.properties.find(field=>field.key==='modes').itemSchema,draft.envelope.config[mode],mode);}
            else{content.classList.add('jpx-config-stats-editor');content.style.overflow='auto';renderSchema(content,getSettingsSchemas().cfgStatsSchema,draft.envelope.config);}
        };
        state.editor.redraw=draw;
        draw();state.editor.baseline=JSON.stringify(draft.envelope);
        const capture=()=>{
            const expanded=[];
            const visit=(value,path)=>{
                if(!value||typeof value!=='object')return;
                if(fieldRenderers.expandedRuleItems.has(value))expanded.push(path);
                Object.entries(value).forEach(([key,child])=>visit(child,[...path,key]));
            };
            visit(draft.envelope.config,[]);
            for(const panel of content.querySelectorAll('.jpx-rule-section:not([hidden])'))
                battleRulesView.scroll[mode+':'+panel.dataset.fieldKey]=panel.querySelector('.jpx-rule-scroll').scrollTop;
            return {value:JSON.stringify(draft.envelope),view:jpxConfigClone(battleRulesView),expanded,
                scroll:[...content.querySelectorAll('.jpx-rule-scroll')].map(node=>node.scrollTop)};
        };
        const entries=[];let position=0,restoring=false,pending=null,typing=null,typedAt=0;
        const update=()=>{undoButton.disabled=position===0;redoButton.disabled=position===entries.length;saveButton.disabled=!dirty();};
        const finish=(before,key)=>{
            if(restoring||!before)return;const after=capture();if(before.value===after.value)return;
            if(key&&typing===key&&position===entries.length&&Date.now()-typedAt<700)entries.at(-1).after=after;
            else{entries.splice(position);entries.push({before,after});if(entries.length>60)entries.shift();position=entries.length;}
            typing=key;typedAt=Date.now();update();
        };
        const restore=snapshot=>{
            restoring=true;draft.envelope=JSON.parse(snapshot.value);battleRulesView=jpxConfigClone(snapshot.view);
            fieldRenderers.expandedRuleItems=new WeakSet();
            for(const path of snapshot.expanded){const value=path.reduce((item,key)=>item?.[key],draft.envelope.config);if(value&&typeof value==='object')fieldRenderers.expandedRuleItems.add(value);}
            try{draw();[...content.querySelectorAll('.jpx-rule-scroll')].forEach((node,index)=>node.scrollTop=snapshot.scroll[index]||0);}finally{restoring=false;typing=null;update();}
        };
        const beforeInput=event=>{if(event.target.matches('input,select,textarea'))pending=capture();};
        const afterInput=event=>{finish(pending,event.type==='input'?event.target:null);pending=null;};
        for(const type of ['input','change']){editor.addEventListener(type,beforeInput,true);editor.addEventListener(type,afterInput);}
        const history={
            run(label,action){const before=capture();try{return action();}finally{finish(before,null);}},
            undo(){if(position>0)restore(entries[--position].before);},redo(){if(position<entries.length)restore(entries[position++].after);},
            flushColorEdit(){},breakTypingGroup(){typing=null;},
            dispose(){for(const type of ['input','change']){editor.removeEventListener(type,beforeInput,true);editor.removeEventListener(type,afterInput);}}
        };
        editor.addEventListener('keydown',event=>{
            if(!(event.ctrlKey||event.metaKey)||event.altKey||event.isComposing||jpxUtils.keyCaptureController||event.target.closest('input,textarea,[contenteditable=true]'))return;
            if(!['z','y'].includes(event.key.toLowerCase()))return;event.preventDefault();event.stopPropagation();
            if(event.key.toLowerCase()==='y'||event.shiftKey)history.redo();else history.undo();
        });
        state.editor.history=history;settingsEditHistory=history;update();root.append(notice,editor);
        (root.closest('.jpx-settings-mobile') ? document.getElementById('close-button') : back).focus({preventScroll:true});
    }
    const dirty=()=>!!state.editor&&JSON.stringify(state.editor.draft.envelope)!==state.editor.baseline;
    function disposeEditor(){
        if(!state.editor)return;fieldRenderers.dragState.cancel?.();jpxUtils.keyCaptureController?.abort();
        state.editor.history.dispose();settingsEditHistory=state.editor.previousHistory;state.editor=null;
    }
    function saveEditor(){
        const edit=state.editor;if(!edit)return true;
        const current=library.get(edit.draft.id);
        if(!current||current.revision!==edit.revision){notify(tr('libraryChanged'));return false;}
        try{
            const before=appliedContext();
            const saved=library.save(edit.draft.envelope,{id:edit.draft.id,source:edit.draft.source});
            const paused=syncSavedEntry(saved,before);
            disposeEditor();showMine();notify(tr(paused?'applyPaused':'saved'));return true;
        }
        catch(cause){error(cause);return false;}
    }
    async function leave(next){
        if(state.dialog)return;
        if(dirty()){
            const choice=await confirmAction(tr('saveChanges'),[['keep',tr('keepEditing')],['discard',tr('discard')],['save',tr('save'),true]]);
            if(!choice||choice==='keep')return;
            if(choice==='save'&&!saveEditor())return;
        }
        disposeEditor();if(state.page==='editor')showMine();next();
    }
    function showStore(share){
        resetPage('store');
        root.append(renderSelection());
        const top=div('jpx-config-toolbar jpx-config-store-header');
        top.append(pageTabs(false,showMine,()=>showStore()));root.append(top,notice);
        const mount=el('div');mount.style.cssText='display:flex;flex:1;min-height:0;min-width:0;overflow:hidden';root.append(mount);
        jpxEmbeddedStore ||= createJpxIntegratedStore(window,t);
        state.storeDispose=jpxEmbeddedStore.render(mount,{
            notify,
            renderTags:(envelope,choose)=>tags(envelope,choose||null),
            compareTypes:(a,b)=>typeOrder({envelope:a},{envelope:b}),
            confirm:(title,description,action)=>confirmed(title,action,el('p',description)),
            listShareConfigs(){
                const application=appliedContext();
                return application.state.entries.filter(entry=>visibleSavedEntry(entry,application))
                    .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)||collator.compare(a.envelope.title,b.envelope.title));
            },
            getShareConfig:id=>library.get(id),
            async saveConfig(envelope,origin){
                const source=origin?.source,previous=source&&library.list().find(entry=>entry.source?.repository===source.repository&&entry.source?.id===source.id);
                let id;
                if(previous){const choice=await confirmAction(tr('sourceExists'),[['cancel',tr('cancel')],['copy',tr('keepCopy')],['update',tr('updateCopy'),true]]);if(!choice||choice==='cancel')return false;if(choice==='update'){
                    if(stale(previous)){notify(tr('libraryChanged'));return false;}
                    id=previous.id;
                }}
                library.save(envelope,{...(id?{id}:{}),...(source?{source}:{})});notify(tr('savedFromStore'));return true;
            }
        },{...(share?{share:jpxConfigClone(share)}:{}),onBack:showMine,toolbarHost:top});
    }
    const beforeUnload=event=>{if(dirty()){event.preventDefault();event.returnValue='';}};
    const changed=()=>{try{if(state.page==='mine'){const scroll=body.scrollTop;renderList();body.scrollTop=scroll;}else if(state.page==='scenes'&&!state.dialog)showScenes();}catch(cause){error(cause);}};
    const onStorage=event=>{if(event.key===jpxConfigLibraryKey)changed();};
    const migrationError=()=>notify(tr('storageError'));
    const listeners=[['beforeunload',beforeUnload],['storage',onStorage],['jpx:config-library',changed],['jpx:legacy-config-error',migrationError],['jpx:mode-detected',changed],['jpx:loadout-detected',changed]];
    for(const [type,listener] of listeners)window.addEventListener(type,listener);
    const controller={
        isEditing:()=>!!state.editor,leave,
        back(){
            if(state.dialog)return true;
            if(state.page==='store')return state.storeDispose?.back?.()||false;
            if(!state.back)return false;
            Promise.resolve().then(state.back).catch(error);return true;
        },
        onHidden(){importGeneration++;cancelListDrag?.();clearNotice();importFeedback.clear();state.dialog?.(null);state.storeDispose?.suspend?.();},
        onShown(){state.storeDispose?.resume?.();changed();},
        dispose(){if(state.disposed)return;state.disposed=true;cancelListDrag?.();clearNotice();state.dialog?.(null);disposeEditor();state.storeDispose?.();for(const [type,listener] of listeners)window.removeEventListener(type,listener);if(jpxConfigManagerView===controller)jpxConfigManagerView=null;}
    };
    jpxConfigManagerView=controller;
    try{seedJpxConfigLibrary();showMine();window.dispatchEvent(new Event('jpx:legacy-config-request'));}
    catch(cause){root.append(notice);error(cause);}
    return controller;
}
