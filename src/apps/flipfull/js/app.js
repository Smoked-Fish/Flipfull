'use strict';

(function () {
    const M = window.FlipfullModel;
    const $ = (id) => document.getElementById(id);
    const el = {
        body: document.body, barTitle: $('bar-title'), barCount: $('bar-count'), busy: $('busy'),
        offlineWhy: $('offline-why'), notice: $('notice'), features: $('features'),
        menuItems: $('menu-items'), removableItems: $('removable-items'),
        googleClient: $('google-client'), logText: $('log-text'),
        aboutVersion: $('about-version'), aboutHook: $('about-hook'),
        updateText: $('update-text'), updateNotes: $('update-notes'), updateLog: $('update-log'),
        toast: $('toast'), dialog: $('dialog'), dialogTitle: $('dialog-title'), dialogText: $('dialog-text'),
        left: $('sk-left'), center: $('sk-center'), right: $('sk-right'),
    };
    const TITLES = {
        menu: 'Settings', detail: 'Mod details', removable: 'Preinstalled apps',
        google: 'Google sign-in client', log: 'Boot log', about: 'About Flipfull',
        update: 'Check for updates',
    };
    const SCROLL = 40;
    const DEBOUNCE_MS = 70;
    const POLL = 2000;
    const SET_CHECK = 5000;
    const RESENDS = 2;
    const FETCH_TIMEOUT = 15000;
    const APP_KEYS = /^(Soft(Left|Right)|Enter|Arrow(Up|Down|Left|Right)|Backspace|GoBack|[0-9#])$/;
    const CACHE = 'cache';

    const loaded = new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve));

    let registry = [];
    let registryText = '';
    let state = {features: {}};
    let live = false;
    let connecting = false;
    let opened = false;
    let launchPending = true;
    let leftLaunch = false;
    let mode = 'home';
    let category = '';
    let query = '';
    let items = [];
    let pins = read('pins', []);
    if (!Array.isArray(pins)) pins = [];
    let reopen = read('reopen', false);
    const errors = new Map();
    const filters = {
        On: item => item.on,
        Waiting: item => item.pending,
        Unavailable: item => item.usable === 'no',
    };

    function read(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value === null ? fallback : JSON.parse(value);
        } catch (e) {
            return fallback;
        }
    }

    function save(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {
            toast('Could not save this preference.', true);
        }
    }
    let view = 'loading';
    let busy = null;
    let closeWarned = false;
    let keys = {};
    let dialogKeys = null;
    let toastTimer = null;
    const focus = {list: 0, menu: 0, removable: 0};
    let groups = [];
    const positions = new Map();
    let listItems = [];
    let detail = null;
    let settingsFrom = 'list';
    let apps = [];
    let release = null;
    let update = null;
    let reinstalling = false;
    let pollTimer = null;
    let changed = false;
    const saveQueue = [];
    let sending = null;

    function run(...words) {
        return loaded.then(() => {
            if (!window.FlipfullBridge) {
                const e = new Error("Flipfull's bridge service didn't load");
                e.offline = true;
                throw e;
            }
            return FlipfullBridge.run(...words);
        });
    }

    function quick(...words) {
        let timer;
        const lost = new Promise((resolve, reject) => {
            timer = setTimeout(() => {
                const e = new Error("Flipfull's service didn't answer");
                e.offline = true;
                reject(e);
                if (window.FlipfullBridge) FlipfullBridge.reset();
            }, SET_CHECK);
        });
        return Promise.race([run(...words), lost]).finally(() => clearTimeout(timer));
    }

    function cached() {
        try {
            const c = JSON.parse(localStorage.getItem(CACHE));
            return c && typeof c.ini === 'string' && typeof c.state === 'string' ? c : null;
        } catch (e) {
            return null;
        }
    }

    function remember(text) {
        if (!registryText) {
            return;
        }
        try {
            localStorage.setItem(CACHE, JSON.stringify({ini: registryText, state: text}));
        } catch (e) {
        }
    }

    function refresh() {
        return quick('state').then((text) => {
            state = M.parseState(text);
            remember(text);
        });
    }

    function failed(e) {
        if (e.offline) {
            if (dialogKeys) closeDialog();
            el.offlineWhy.textContent = e.message;
            live = false;
            if (registry.length) {
                show('list');
                toast('Offline. Press 0 to retry.', true);
            } else {
                show('offline');
            }
        } else {
            message(e.message);
        }
    }

    function settled() {
        return sending || Promise.resolve();
    }

    function work(label, fn, done) {
        if (busy) return;
        const job = {};
        busy = job;
        el.busy.textContent = label;
        el.body.classList.add('busy');
        updateKeys();
        settled().then(() => {
            if (busy !== job || dialogKeys || !live) return;
            return Promise.resolve(fn()).then(value => {
                if (busy === job && done) done(value);
            });
        }).catch(e => {
            if (busy === job) failed(e);
            else if (!done) toast(e.message, true);
        }).finally(() => {
            if (busy === job) stopWaiting();
        });
    }

    function stopWaiting() {
        busy = null;
        el.busy.textContent = '';
        el.body.classList.remove('busy');
        updateKeys();
    }

    function setText(node, value) {
        if (node.textContent !== value) {
            node.textContent = value;
        }
    }

    function softkeys(left, center, right) {
        setText(el.left, left || '');
        setText(el.center, center || '');
        setText(el.right, right || '');
    }

    function toast(text, isError) {
        el.toast.textContent = text;
        el.toast.classList.toggle('error', !!isError);
        el.toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.toast.classList.remove('show'), 4000);
    }

    function closeDialog() {
        el.dialog.classList.remove('show');
        dialogKeys = null;
        closeWarned = false;
        updateKeys();
    }

    function openDialog(title, text) {
        el.dialogTitle.textContent = title || '';
        el.dialogText.textContent = text;
        el.dialog.classList.add('show');
        el.dialog.scrollTop = 0;
    }

    function ask(text, ok, onOk, no = 'Cancel', onNo = null) {
        openDialog('', text);
        const then = (fn) => () => {
            closeDialog();
            if (fn) fn();
        };
        dialogKeys = {left: then(onNo), right: then(onOk), back: closeDialog};
        softkeys(no, '', ok);
    }

    function message(text, title) {
        openDialog(title, text);
        dialogKeys = {center: closeDialog, back: closeDialog};
        softkeys('', 'OK', '');
    }

    function node(tag, className, text) {
        const element = document.createElement(tag);
        element.className = className;
        element.textContent = text;
        return element;
    }

    function row(label, tag = '', style = '', number = '') {
        const r = node('div', 'row', '');
        if (number) r.appendChild(node('span', 'num', number));
        r.appendChild(node('span', 'label', label));
        r.appendChild(node('span', 'tag ' + style, tag));
        return r;
    }

    function saveStatus(id) {
        const index = saveQueue.findIndex(change => change.id === id || change.also.includes(id));
        return index < 0 ? '' : index === 0 ? 'Saving…' : 'Queued';
    }

    function modRow(item) {
        const star = pins.includes(item.id) ? '★' : '';
        const status = item.on ? 'On' : 'Off';
        const saving = saveStatus(item.id);
        if (saving) return row(item.title, saving, 'pending', star);
        if (errors.has(item.id)) return row(item.title, 'Failed', 'failed', star);
        if (item.usable === 'no') return row(item.title, 'Unavailable', '', star);
        if (item.pending) return row(item.title, status + ' · Waiting', 'pending', star);
        return row(item.title, status, item.on ? 'on' : '', star);
    }

    function moveFocus(name, step) {
        const box = $(name);
        const rows = box.getElementsByClassName('row');
        const count = rows.length;
        if (count) {
            const index = step ? (focus[name] + step + count) % count : Math.min(focus[name], count - 1);
            focus[name] = index;
            const current = rows[index];
            const old = box.querySelector('.chosen');
            if (old !== current) {
                if (old) old.classList.remove('chosen');
                current.classList.add('chosen');
            }
            if (name === 'list') {
                // Keep the first rows in view until the selection reaches the bottom.
                box.scrollTop = Math.max(0, current.offsetTop + current.offsetHeight - box.clientHeight);
            } else {
                const previous = current.previousElementSibling;
                if (previous && previous.tagName === 'H2') previous.scrollIntoView({block: 'nearest'});
                current.scrollIntoView({block: 'nearest'});
                if (!index) box.scrollTop = 0;
            }
        } else {
            box.scrollTop = 0;
        }
        el.barCount.textContent = count ? (focus[name] + 1) + '/' + count : '0';
        updateKeys();
    }

    function positionKey() {
        return mode === 'category' ? 'category:' + category : mode;
    }

    function rememberFocus() {
        const current = listItems[focus.list];
        if (current) positions.set(positionKey(), {id: current.id || current.name, index: focus.list});
    }

    function browse(next, group) {
        rememberFocus();
        mode = next;
        if (group) {
            category = group.name;
            save('last', category);
        }
        if (mode === 'Find') {
            query = '';
            positions.delete(mode);
        }
        listItems = [];
        show('list');
    }

    function switchSection(step) {
        if (mode !== 'category' || !groups.length) return;
        const index = groups.findIndex(group => group.name === category);
        browse('category', groups[(index + step + groups.length) % groups.length]);
    }

    function pin(item) {
        if (!item) return;
        const index = pins.indexOf(item.id);
        if (index < 0) pins.push(item.id);
        else pins.splice(index, 1);
        save('pins', pins);
        render();
    }

    function show(name) {
        view = name;
        el.body.dataset.view = name;
        $('bar-shortcut').hidden = true;
        el.barTitle.textContent = TITLES[name] || 'Flipfull';
        el.barCount.textContent = '';
        render();
    }

    function render() {
        switch (view) {
            case 'list':
                return renderList();
            case 'detail':
                return renderDetail();
            case 'menu':
                return renderMenu();
            case 'removable':
                return renderRemovable();
            case 'google':
                return renderGoogle();
            case 'about':
                return renderAbout();
            case 'update':
                return renderUpdate();
            default:
                return updateKeys();
        }
    }

    function catalogue() {
        groups = M.sections(registry, state);
        items = groups.flatMap(group => group.items);
        if (live) {
            const migrated = M.migrate(pins, registry);
            if (JSON.stringify(migrated) !== JSON.stringify(pins)) save('pins', migrated);
            pins = migrated;
        }
    }

    function renderList() {
        rememberFocus();
        catalogue();
        const group = groups.find(g => g.name === category);
        if (mode === 'category' && !group) mode = 'home';
        if (mode === 'category') positions.set('home', {id: category, index: groups.indexOf(group)});
        const home = mode === 'home';
        el.barTitle.textContent = home ? 'Categories' : mode === 'category' ? category :
          mode === 'Find' ? 'Find  ' + query : mode;
        const offline = !live && !connecting;
        $('bar-shortcut').hidden = !home;
        $('shortcut-label').textContent = offline ? 'Retry' : 'Pinned';
        el.notice.textContent = home ? '' : offline ? 'Offline · 0 Retry' :
          state.hook === false ? 'Boot hook missing. Mods will not start at boot.' : '';
        if (home) listItems = groups;
        else if (mode === 'category') listItems = group.items;
        else if (mode === 'Pinned') listItems = pins.map(id => items.find(i => i.id === id)).filter(Boolean);
        else if (mode === 'Find') listItems = M.search(items, query);
        else listItems = items.filter(filters[mode]);

        const saved = positions.get(positionKey());
        const id = saved && !home ? M.migrate([saved.id], registry)[0] : saved && saved.id;
        const index = listItems.findIndex(i => (i.id || i.name) === id);
        focus.list = index >= 0 ? index : saved ? saved.index : 0;
        el.features.textContent = '';
        listItems.forEach(item => {
            const r = home ? row(item.name, item.items.length + ' ›', '', item.number <= 9 ? item.number : '·') :
              modRow(item);
            el.features.appendChild(r);
        });
        if (!listItems.length) {
            const text = mode === 'Pinned' ? 'Use # on any mod to pin it.' :
              mode === 'Find' ? 'No match. Try a shorter name.' : 'No mods in this list.';
            el.features.appendChild(node('div', 'detail', text));
        }
        moveFocus('list', 0);
    }

    function openDetail(item) {
        detail = item;
        show('detail');
        $('detail').scrollTop = 0;
    }

    function renderDetail() {
        catalogue();
        const id = M.migrate([detail.id], registry)[0];
        detail = items.find(i => i.id === id);
        if (!detail) return show('list');
        $('detail-title').textContent = detail.title;
        $('detail-state').textContent = saveStatus(id) || (detail.on ? 'On' : 'Off');
        $('detail-warning').textContent = [
            !live && (connecting ? 'Connecting…' : 'Offline · 0 Retry'),
            errors.get(id), M.statusText(detail), M.warnings[id],
        ].filter(Boolean).join('\n');
        $('detail-about').textContent = detail.about || '';
        updateKeys();
    }

    function uiPending() {
        return !!(state.ui || state.appsWaiting);
    }

    // only the system app reloads when that's all the changes need
    function lightRestart() {
        return state.uiRestart === 'light' && !state.appsWaiting;
    }

    const RESTART_UI = 'Restart UI';
    const MENU = [
        ['Check for updates', () => checkUpdates()],
        [RESTART_UI, () => restartUi()],
        ...Object.keys(filters).map(name => [name, () => browse(name)]),
        ['Open last category', () => {
            reopen = !reopen;
            save('reopen', reopen);
            renderMenu();
        }],
        ['Preinstalled apps', () => showRemovable()],
        ['Google sign-in client', () => show('google')],
        ['Boot log', () => showLog()],
        ['About Flipfull', () => show('about')],
        ['Remove Flipfull', () => removeFlipfull()],
    ];

    function renderMenu() {
        el.menuItems.textContent = '';
        catalogue();
        MENU.forEach(([name]) => {
            const tag = filters[name] ? String(items.filter(filters[name]).length) :
              name === 'Open last category' ? (reopen ? 'Yes' : 'No') :
                name === RESTART_UI && uiPending() ? 'Waiting' : '';
            el.menuItems.appendChild(row(name, tag, name === RESTART_UI ? 'pending' : ''));
        });
        moveFocus('menu', 0);
    }

    function renderRemovable() {
        el.removableItems.textContent = '';
        M.removableGroups(apps).forEach((group) => {
            const head = document.createElement('h2');
            head.textContent = group.name;
            el.removableItems.appendChild(head);
            group.apps.forEach((app) => {
                const style = app.pending ? 'pending' : app.installed ? 'on' : '';
                el.removableItems.appendChild(row(app.title, M.appStatus(app), style));
            });
        });
        moveFocus('removable', 0);
    }

    function renderGoogle() {
        const f = state.features['google-accounts'];
        el.googleClient.textContent = (state.googleClient ? `Your client: ${state.googleClient}.` : 'No client yet.') +
                                      (f ? ` Google accounts is ${f.on ? 'on' : 'off'}${f.pending ? ' after a UI restart' : ''}.` : '');
        updateKeys();
    }

    function renderAbout() {
        el.aboutVersion.textContent = state.version || '';
        el.aboutHook.textContent = state.hook ? 'Starts with the phone: yes.' :
          "Starts with the phone: no. The boot hook (src/boot-hook in the Flipfull repo) isn't on this phone.";
        updateKeys();
    }

    function mb(bytes) {
        return `${(bytes / 1e6).toFixed(1)} MB`;
    }

    function canUpdate() {
        return update.status !== 'running' &&
               [-1, null].includes(M.compareVersions(M.installedVersion(state.version), release.tag));
    }

    function canReinstall() {
        return update.status !== 'running' &&
               M.compareVersions(M.installedVersion(state.version), release.tag) === 0;
    }

    function renderUpdate() {
        const installed = M.installedVersion(state.version) || 'unknown';
        let status;
        if (update.status === 'running') {
            status = `${update.detail}…`;
            if (update.detail === 'Downloading' && update.bytes) {
                status += ` ${mb(update.bytes)} of ${mb(release.asset.size)}`;
            }
        } else {
            status = {
                '-1': 'An update is ready.',
                0: "Flipfull is up to date. Reinstall downloads it again, as the build for this phone's " +
                   'firmware, in case the firmware or its apps were updated.',
                1: 'This phone has a newer version than the latest release.',
                null: "This is a development build. It can't be compared with the release.",
            }[M.compareVersions(installed, release.tag)];
            if (update.status === 'failed') {
                status += `\nThe last update failed: ${update.detail}`;
            }
        }
        el.updateText.textContent = `Installed: ${installed}\nLatest: ${release.tag} (${mb(release.asset.size)})\n\n${status}`;
        el.updateNotes.textContent = release.notes || '';
        el.updateLog.textContent = update.status === 'none' || update.status === 'done' ? '' : update.log.join('\n');
        updateKeys();
    }

    function updateKeys() {
        if (dialogKeys) {
            return;
        }
        if (busy) return softkeys('Cancel', '', '');
        const back = () => show('list');
        switch (view) {
            case 'list': {
                const item = listItems[focus.list];
                if (mode === 'home') {
                    keys = {left: settings, center: item && (() => browse('category', item)),
                        right: () => browse('Find'), back: leave};
                    softkeys('Settings', 'Open', 'Find');
                    break;
                }
                const searching = mode === 'Find';
                const clear = searching && query;
                keys = {
                    left: () => clear ? find('') : browse('home'),
                    center: item && (() => openDetail(item)),
                    right: () => browse(searching ? 'Pinned' : 'Find'),
                    back: () => clear ? find(query.slice(0, -1)) : browse('home'),
                };
                softkeys(clear ? 'Clear' : 'Back', item ? 'Details' : '', searching ? 'Pinned' : 'Find');
                break;
            }
            case 'detail': {
                const saving = saveStatus(detail.id);
                const canToggle = live && !saving && (detail.on || detail.usable !== 'no');
                keys = {
                    left: back, back,
                    center: canToggle && (() => toggle(detail)),
                    right: () => pin(detail),
                };
                softkeys('Back', canToggle ? (detail.on ? 'Turn off' : 'Turn on') : saving,
                  pins.includes(detail.id) ? 'Unpin' : 'Pin');
                break;
            }
            case 'menu': {
                const close = () => show(settingsFrom);
                keys = {left: close, center: () => MENU[focus.menu][1](), back: close};
                softkeys('Back', 'Select', '');
                break;
            }
            case 'removable': {
                const app = apps[focus.removable];
                const menu = () => show('menu');
                const waiting = apps.some((a) => a.pending);
                keys = {
                    left: menu,
                    center: app && (() => toggleApp(app)),
                    right: waiting && applyApps,
                    back: menu,
                };
                softkeys('Back', app ? (app.pending ? 'Cancel' : app.installed ? 'Uninstall' : 'Install') : '',
                  waiting ? 'Apply' : '');
                break;
            }
            case 'google':
                keys = {
                    left: () => show('menu'), center: importClient, right: state.googleClient && removeClient,
                    back: () => show('menu')
                };
                softkeys('Back', 'Import', state.googleClient ? 'Remove' : '');
                break;
            case 'log':
            case 'about':
                keys = {left: () => show('menu'), back: () => show('menu')};
                softkeys('Back', '', '');
                break;
            case 'update':
                keys = {
                    left: () => show('menu'),
                    right: canUpdate() ? installUpdate : canReinstall() && reinstallUpdate,
                    back: () => show('menu'),
                };
                softkeys('Back', '', canUpdate() ? 'Install' : canReinstall() ? 'Reinstall' : '');
                break;
            case 'offline':
                keys = {center: start, back: () => window.close()};
                softkeys('', 'Retry', '');
                break;
            default:
                keys = {back: () => window.close()};
                softkeys('', '', '');
        }
    }

    function toggle(item) {
        if (!live) return toast(connecting ? 'Connecting…' : 'Offline. Press 0 to retry.');
        if (saveStatus(item.id)) return;
        const on = !item.on;
        const pending = new Map();
        for (const change of saveQueue) {
            pending.set(change.id, change.on);
            for (const id of change.also) pending.set(id, change.on);
        }
        const planned = items.map(mod => pending.has(mod.id) ? {...mod, on: pending.get(mod.id)} : mod);
        const also = M.dependencies(planned, item, on);
        const blocked = [item, ...also].find(i => i.usable === 'no');
        if (on && blocked) return message(M.statusText(blocked), blocked.title);
        const action = on ? 'Turn on' : 'Turn off';
        const prompts = [!on && item['ask-off'], on && M.warnings[item.id],
                         also.length && ('This will also ' + action.toLowerCase() + ' ' +
                                         also.map(i => i.title).join(', ') + '.')].filter(Boolean);
        const go = () => setFeature(item.id, on, also.map(i => i.id));
        if (prompts.length) ask([action + ' ' + item.title + '?', ...prompts].join('\n\n'), action, go);
        else go();
    }

    function setFeature(id, on, also = []) {
        if (!live || saveStatus(id)) return;
        errors.delete(id);
        saveQueue.push({id, on, also});
        if (!sending) sending = drainSaves().finally(() => { sending = null; });
        render();
    }

    async function drainSaves() {
        while (saveQueue.length) {
            const change = saveQueue[0];
            try {
                await saveFeature(change);
            } catch (e) {
                errors.set(change.id, e.message);
                if (e.offline) {
                    for (const queued of saveQueue.slice(1)) {
                        errors.set(queued.id, 'Offline. Change not saved. Try again.');
                    }
                    saveQueue.length = 0;
                    failed(e);
                    break;
                }
                if (dialogKeys) toast('Change failed. See Details.', true);
                else message(e.message, itemTitle(change.id));
            }
            saveQueue.shift();
            render();
        }
    }

    function itemTitle(id) {
        const mod = registry.find(f => f.id === id);
        return mod ? mod.title : id;
    }

    function watchSet() {
        let timer = null;
        let stopped = false;
        const lose = () => {
            if (!stopped) {
                stopped = true;
                FlipfullBridge.reset();
            }
        };
        const check = () => {
            timer = setTimeout(() => {
                timer = setTimeout(lose, SET_CHECK);
                run('state').then((text) => {
                    clearTimeout(timer);
                    if (stopped) {
                        return;
                    }
                    if (M.parseState(text).setting) {
                        check();
                    } else {
                        timer = setTimeout(lose, SET_CHECK);
                    }
                }, () => {
                    clearTimeout(timer);
                    if (!stopped) {
                        check();
                    }
                });
            }, SET_CHECK);
        };
        check();
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }

    async function saveFeature({id, on, also}) {
        for (let attempt = 0; ; attempt++) {
            const current = M.sections(registry, state).flatMap(group => group.items);
            const target = current.find(i => i.id === id);
            if (!target || M.dependencies(current, target, on).some(i => !also.includes(i.id))) {
                throw new Error('Dependencies changed. Try again from Details.');
            }
            const stopWatch = watchSet();
            let out;
            try {
                out = await run('set', id, on ? 'on' : 'off');
            } catch (e) {
                if (!e.offline) throw e;
                // A dropped reply can still mean the phone accepted the change.
                stopWatch();
                await refresh();
                const refreshed = state.features[id];
                if (refreshed && refreshed.on === on) {
                    changed = true;
                    return;
                }
                if (!refreshed || attempt >= RESENDS) throw e;
                continue;
            } finally {
                stopWatch();
            }
            state = M.parseState(out);
            remember(out);
            const result = M.parseSet(out);
            if (!state.features[id] || state.features[id].on !== on) {
                result.errors.push('Change not saved.');
            }
            changed = true;
            if (result.errors.length) throw new Error(result.errors.join('\n'));
            if (result.also.length) {
                for (const change of result.also) errors.delete(change.id);
                toast(result.also.map(change =>
                  itemTitle(change.id) + (change.on ? ' also turned on' : ' also turned off')).join('\n'));
            }
            return;
        }
    }

    function updating() {
        return !!update && update.status === 'running';
    }

    function warnClose() {
        ask("Flipfull is updating. The update goes on if you close the app, but don't turn the phone off. Close it?",
          'Close', () => window.close(), 'Stay');
        closeWarned = true;
    }

    function leave() {
        if (updating()) return warnClose();
        const close = () => {
            if (changed && uiPending()) {
                ask("Some changes wait for the phone's UI to restart, which takes " +
                    `${lightRestart() ? 'a few seconds' : 'about 10 seconds'}. Restart it now?`,
                  'Restart', () => work('Restarting…', () => run('restart')), 'Later', () => window.close());
            } else {
                window.close();
            }
        };
        if (sending) work('Saving…', close);
        else close();
    }

    function restartUi() {
        ask((lightRestart() ? "The phone's UI reloads with every change in a few seconds, " :
              "The screen goes black for about 10 seconds while the phone's UI starts again with every change, ") +
            'and this app closes. Restart it now?', 'Restart', () => work('Restarting…', () => run('restart')));
    }

    function showLog() {
        work('Loading…', () => quick('log', '150'), text => {
            el.logText.textContent = text;
            show('log');
            $('log').scrollTop = $('log').scrollHeight;
        });
    }

    function github(path) {
        const repo = state.releaseRepo;
        return fetch(`https://api.github.com/repos/${repo}/${path}`,
          {headers: {Accept: 'application/vnd.github+json'}, cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT)})
        .catch(() => {
            throw new Error("Couldn't reach GitHub. Is the phone online?");
        })
        .then((r) => {
            if (r.status === 404 && path === 'releases/latest') {
                throw new Error(`github.com/${repo} has no releases.`);
            }
            if (!r.ok) {
                throw new Error(`GitHub answered ${r.status}. Try again later.`);
            }
            return r.json().catch(() => {
                throw new Error("GitHub's answer didn't arrive. Try again.");
            });
        });
    }

    function changes(latest) {
        return github('releases?per_page=30').then((releases) => {
            const since = M.changesSince(M.installedVersion(state.version), latest, releases);
            const range = since ? `${encodeURIComponent(since)}...${encodeURIComponent(latest)}` : null;
            return (range ? github(`compare/${range}`) : Promise.resolve(null))
            .then((compare) => M.changesText(since, latest, compare ? M.parseCommits(compare) : {titles: [], more: 0}));
        }).catch(() => "Couldn't load the list of changes from GitHub.");
    }

    function showUpdate(status, latest) {
        update = status;
        release = latest;
        show('update');
        changes(latest.tag).then(notes => {
            latest.notes = notes;
            if (view === 'update' && release === latest) renderUpdate();
        });
    }

    function checkUpdates() {
        work('Checking…', () => Promise.all([github('releases/latest'), quick('update', 'status')]), ([rel, text]) => {
            const status = M.parseUpdate(text);
            showUpdate(status, M.pickUpdate(rel, status.firmware));
            if (updating()) pollUpdate();
        });
    }

    function installUpdate() {
        ask(`Download ${mb(release.asset.size)} and install Flipfull ${release.tag}? If the update replaces this ` +
            "app, it closes; open it again when it's done. Some changes may wait for the phone's UI to restart.", 'Install',
          () => startUpdate(false));
    }

    function reinstallUpdate() {
        ask(`Download ${mb(release.asset.size)} and reinstall Flipfull ${release.tag}? Your features and settings stay. ` +
            "If this app is replaced, it closes; open it again when it's done.", 'Reinstall', () => startUpdate(true));
    }

    function startUpdate(again) {
        const old = update;
        const before = JSON.stringify(old);
        reinstalling = again;
        update = {status: 'running', detail: 'Starting', bytes: 0, log: []};
        renderUpdate();
        settled().then(() => quick('update', 'start', release.tag, release.asset.name, release.asset.sha256)).catch(e => {
            if (!e.offline) throw e;
            // it may have started anyway
            return quick('update', 'status').then(text => {
                if (JSON.stringify(M.parseUpdate(text)) === before) throw new Error("The update didn't start. Try again.");
            });
        }).then(pollUpdate, e => {
            update = old;
            render();
            failed(e);
        });
    }

    function pollUpdate() {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(() => {
            quick('update', 'status').then((text) => {
                const now = M.parseUpdate(text);
                if (now.status === 'none') {
                    pollUpdate();
                    return null;
                }
                if (now.status === 'running') {
                    update = now;
                    if (view === 'update') renderUpdate();
                    pollUpdate();
                    return null;
                }
                return refresh().then(() => {
                    update = now;
                    render();
                    if (update.status === 'done') {
                        changed = true;
                        toast(`Flipfull is ${reinstalling ? 'reinstalled' : 'updated to'} ${M.installedVersion(state.version)}.` +
                              `${state.ui ? " Restart the phone's UI to finish." : ''}`);
                    } else {
                        message(`The update failed: ${update.detail}`);
                    }
                });
            }).catch(pollUpdate);
        }, POLL);
    }

    function removeFlipfull() {
        ask('Remove Flipfull? Every feature goes, the apps it added are uninstalled, its settings are deleted, ' +
            'and the phone restarts the way it came.', 'Remove', () => work('Removing…', () =>
          run('uninstall', '--reboot').then(() => toast('Flipfull is removed. The phone restarts in a moment.'))));
    }

    function showRemovable() {
        work('Loading…', () => run('removable'), text => {
            apps = M.parseRemovable(text);
            focus.removable = 0;
            show('removable');
        });
    }

    function toggleApp(app) {
        const what = M.appOn(app) ? 'uninstall' : 'install';
        const go = () => changeApp(app, what);
        if (what === 'uninstall' && app.system && !app.pending) {
            ask(`${app.core ? `The phone needs ${app.title} for ${app.core}. Without it the phone may not work.` :
              `${app.title} is a system app.`} Uninstall it anyway?`, 'Uninstall', go);
        } else {
            go();
        }
    }

    function changeApp(app, what) {
        work(what === 'uninstall' && app.removable ? 'Uninstalling…' : 'Saving…', () =>
          run('removable', what, app.name).then((text) => {
              apps = M.parseRemovable(text);
              changed = true;
              const now = apps.find((a) => a.name === app.name);
              if (what === 'uninstall' && app.removable && now.installed && !now.pending) {
                  toast(`${app.title} didn't uninstall. The boot log says why.`, true);
              }
              render();
              return refresh();
          }));
    }

    function applyApps() {
        const n = (what) => apps.filter((a) => a.pending === what).length;
        const parts = [n('install') && `install ${n('install')}`, n('uninstall') && `uninstall ${n('uninstall')}`];
        ask(`Restart the phone's UI to ${parts.filter(Boolean).join(' and ')} ` +
            `app${n('install') + n('uninstall') > 1 ? 's' : ''}? It takes about 10 seconds, and this app closes.`,
          'Restart', () => work('Restarting…', () => run('restart')));
    }

    function importClient() {
        work('Importing…', () => run('google-client', 'import').then((text) => refresh().then(() => {
            render();
            const f = state.features['google-accounts'];
            if (f && !f.on) {
                ask(`${text.trim()}.\n\nTurn on Google accounts too?`, 'Turn on', () => setFeature('google-accounts', true));
            } else {
                toast(text.trim());
            }
        })));
    }

    function removeClient() {
        ask('Remove your Google sign-in client? Accounts added with it stop syncing.', 'Remove', () =>
          work('Removing…', () => run('google-client', 'remove').then(refresh).then(render)));
    }

    function settings() {
        if (live) {
            settingsFrom = view;
            show('menu');
        } else if (!connecting) start();
    }

    function find(value) {
        query = value;
        positions.delete('Find');
        listItems = [];
        renderList();
    }

    let starHeld = false;
    let lastKey = '';
    let lastKeyTime = 0;
    function onKey(e) {
        if (e.key === '*') starHeld = true;
        if (starHeld && e.key === '#') return;
        if (e.key === 'EndCall') {
            if (closeWarned ? e.repeat : updating()) e.preventDefault();
            if (!closeWarned && updating()) warnClose();
            return;
        }
        if (!APP_KEYS.test(e.key)) return;
        const key = e.key === 'GoBack' ? 'Backspace' : e.key;
        const duplicate = !e.repeat && key === lastKey && e.timeStamp - lastKeyTime < DEBOUNCE_MS;
        if (duplicate || (e.repeat && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key))) {
            e.preventDefault();
            return;
        }
        lastKey = key;
        lastKeyTime = e.timeStamp;
        if (busy && !dialogKeys && key !== 'ArrowUp' && key !== 'ArrowDown') {
            e.preventDefault();
            if (key === 'Backspace' || key === 'SoftLeft') stopWaiting();
            return;
        }
        if (!dialogKeys && (view === 'list' || view === 'detail') && /^[0-9#]$/.test(e.key)) {
            e.preventDefault();
            if (e.key === '0') {
                if (live || connecting) browse('Pinned');
                else start();
            } else if (view === 'detail') {
                if (e.key === '#') pin(detail);
            } else if (e.key === '#' && mode !== 'home') pin(listItems[focus.list]);
            else if (mode === 'home') {
                const group = groups.find(g => g.number === Number(e.key));
                if (group) browse('category', group);
            } else if (mode === 'Find' && /^[2-9]$/.test(e.key) && query.length < 14) {
                find(query + e.key);
            }
            return;
        }
        const k = dialogKeys || keys;
        let handled = true;
        switch (e.key) {
            case 'SoftLeft':
                if (k.left) k.left();
                break;
            case 'SoftRight':
                if (k.right) k.right();
                break;
            case 'Enter':
                if (k.center) k.center();
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                if (view === 'list' && !dialogKeys) {
                    switchSection(e.key === 'ArrowLeft' ? -1 : 1);
                } else {
                    handled = false;
                }
                break;
            case 'ArrowUp':
            case 'ArrowDown': {
                const step = e.key === 'ArrowUp' ? -1 : 1;
                if (dialogKeys) {
                    el.dialog.scrollTop += step * SCROLL;
                } else if (view in focus) {
                    moveFocus(view, step);
                } else if ($(view)) {
                    $(view).scrollTop += step * SCROLL;
                }
                break;
            }
            case 'Backspace':
            case 'GoBack':
                if (k.back) k.back();
                break;
            default:
                handled = false;
        }
        if (handled) {
            e.preventDefault();
        }
    }

    function checkOnOpen() {
        const version = state.version || '';
        const installed = M.installedVersion(version);
        if (leftLaunch || !version.endsWith(' official') || state.releaseRepo !== 'Smoked-Fish/Flipfull' ||
            M.compareVersions(installed, installed) !== 0 || read('updatesDeclined', false)) return;
        Promise.all([github('releases/latest'), quick('update', 'status')]).then(([rel, text]) => {
            const status = M.parseUpdate(text);
            if (status.status === 'running' || rel.draft || rel.prerelease ||
                M.compareVersions(installed, rel.tag_name) !== -1 || state.version !== version ||
                !live || busy || sending || dialogKeys || leftLaunch || document.hidden || view !== 'list') return;
            const latest = M.pickUpdate(rel, status.firmware);
            const decline = () => save('updatesDeclined', true);
            ask('Flipfull ' + latest.tag + ' is available. Review the update? Choose No to stop future prompts. ' +
                'You can still check in Settings.', 'Review', () => {
                showUpdate(status, latest);
            }, 'No', decline);
            dialogKeys.back = dialogKeys.left;
        }).catch(() => {
        });
    }

    function loadRegistry(ini, text) {
        registry = M.parseIni(ini);
        registry.forEach(item => { item.digits = M.searchKeys(item); });
        state = M.parseState(text);
        if (!opened) {
            opened = true;
            category = reopen && read('last', '');
            if (category) mode = 'category';
        }
        show(view === 'detail' ? 'detail' : 'list');
    }

    function start() {
        if (connecting) return;
        connecting = true;
        live = false;
        const launch = launchPending;
        launchPending = false;
        const last = registryText ? null : cached();
        if (last && !opened) loadRegistry(last.ini, last.state);
        else if (registry.length) render();
        else show('loading');
        Promise.all([quick('features'), quick('state')]).then(([ini, text]) => {
            connecting = false;
            live = true;
            registryText = ini;
            remember(text);
            loadRegistry(ini, text);
            if (launch) checkOnOpen();
        }).catch(e => {
            connecting = false;
            failed({offline: true, message: e.message});
        });
    }

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', e => {
        if (e.key === '*') starHeld = false;
        if ((e.key === 'GoBack' ? 'Backspace' : e.key) === lastKey) lastKeyTime = e.timeStamp;
    });
    document.addEventListener('visibilitychange', () => {
        starHeld = false;
        lastKey = '';
        if (document.hidden) leftLaunch = true;
        if (!document.hidden && (view === 'list' || view === 'detail') && live && !busy && !sending && !dialogKeys) {
            start();
        }
    });
    start();
}());
