'use strict';

(function () {
    const M = window.FlipfullModel;
    const $ = (id) => document.getElementById(id);
    const el = {
        body: document.body, bar: $('bar'), barTitle: $('bar-title'), barCount: $('bar-count'), busy: $('busy'),
        offlineWhy: $('offline-why'), notice: $('notice'), features: $('features'),
        menuItems: $('menu-items'), removableItems: $('removable-items'),
        googleClient: $('google-client'), logText: $('log-text'),
        aboutVersion: $('about-version'), aboutHook: $('about-hook'),
        updateText: $('update-text'), updateNotes: $('update-notes'), updateLog: $('update-log'),
        toast: $('toast'), dialog: $('dialog'), dialogTitle: $('dialog-title'), dialogText: $('dialog-text'),
        left: $('sk-left'), center: $('sk-center'), right: $('sk-right'),
    };
    const TITLES = {
        menu: 'Options', removable: 'Preinstalled apps',
        google: 'Google sign-in client', log: 'Boot log', about: 'About Flipfull',
        update: 'Check for updates',
    };
    const SCROLL = 40;
    const POLL = 2000;
    const SET_CHECK = 5000;
    const RESENDS = 2;
    const CACHE = 'cache';

    const loaded = new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve));

    let registry = [];
    let registryText = '';
    let state = {features: {}};
    let ready = Promise.resolve();
    let view = 'loading';
    let busy = false;
    let keys = {};
    let dialogKeys = null;
    let toastTimer = null;
    const focus = {list: 0, menu: 0, removable: 0};
    let groups = [];
    let section = 0;
    const sectionFocus = {};
    let listItems = [];
    let apps = [];
    let release = null;
    let update = null;
    let pollTimer = null;
    let changed = false;
    const wanted = {};
    let sending = null;
    let resends = 0;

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
        return run('state').then((text) => {
            state = M.parseState(text);
            remember(text);
        });
    }

    function failed(e) {
        if (e.offline) {
            el.offlineWhy.textContent = e.message;
            show('offline');
        } else {
            message(e.message);
        }
    }

    function settled() {
        return sending ? sending.then(settled) : Promise.resolve();
    }

    function work(label, fn) {
        if (busy) {
            return Promise.resolve();
        }
        busy = true;
        el.busy.textContent = label;
        el.body.classList.add('busy');
        return settled().then(fn).catch(failed).finally(() => {
            busy = false;
            el.busy.textContent = '';
            el.body.classList.remove('busy');
        });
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

    function row(name, on, status, about, extraClass) {
        const div = document.createElement('div');
        div.className = `row${on ? ' on' : ''}${extraClass ? ` ${extraClass}` : ''}`;
        const head = document.createElement('div');
        head.className = 'row-head';
        const label = document.createElement('span');
        label.className = 'name';
        label.textContent = name;
        head.appendChild(label);
        if (on !== null) {
            const sw = document.createElement('span');
            sw.className = 'switch';
            head.appendChild(sw);
        }
        div.appendChild(head);
        const st = document.createElement('p');
        st.className = 'status';
        st.textContent = status || '';
        div.appendChild(st);
        if (about) {
            const ab = document.createElement('p');
            ab.className = 'about';
            ab.textContent = about;
            div.appendChild(ab);
        }
        return div;
    }

    function moveFocus(name, step) {
        const box = $(name);
        const rows = box.getElementsByClassName('row');
        if (rows.length) {
            focus[name] = step ? (focus[name] + step + rows.length) % rows.length : Math.min(focus[name], rows.length - 1);
            const r = rows[focus[name]];
            const old = box.querySelector('.row.focus');
            if (old !== r) {
                if (old) {
                    old.classList.remove('focus');
                }
                r.classList.add('focus');
            }
            if (r.previousElementSibling && r.previousElementSibling.tagName === 'H2') {
                r.previousElementSibling.scrollIntoView({block: 'nearest'});
            }
            r.scrollIntoView({block: 'nearest'});
            if (focus[name] === 0) {
                box.scrollTop = 0;
            }
        }
        updateKeys();
    }

    function switchSection(step) {
        if (groups.length < 2) {
            return;
        }
        sectionFocus[groups[section].name] = focus.list;
        section = (section + step + groups.length) % groups.length;
        focus.list = sectionFocus[groups[section].name] || 0;
        renderList();
    }

    function show(name) {
        view = name;
        el.body.dataset.view = name;
        el.bar.classList.remove('paged');
        el.barTitle.textContent = TITLES[name] || 'Flipfull';
        el.barCount.textContent = '';
        render();
    }

    function render() {
        switch (view) {
            case 'list':
                return renderList();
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

    function renderList() {
        el.notice.textContent = state.hook === false ?
            "The boot hook is missing, so nothing here starts when the phone does." : '';
        groups = M.sections(registry, state);
        section = Math.min(section, Math.max(0, groups.length - 1));
        const group = groups[section];
        el.barTitle.textContent = group ? group.name : 'Flipfull';
        el.barCount.textContent = groups.length > 1 ? `${section + 1}/${groups.length}` : '';
        el.bar.classList.toggle('paged', groups.length > 1);
        listItems = group ? group.items : [];
        el.features.textContent = '';
        listItems.forEach((item) => {
            const saving = item.id in wanted;
            if (saving) {
                item.on = wanted[item.id];
            }
            const classes = [item.usable === 'no' && 'unusable', saving && 'saving'].filter(Boolean).join(' ');
            const r = row(item.title, item.on, saving ? '' : M.statusText(item), '', classes);
            r.querySelector('.status').classList.toggle('waiting', item.pending);
            el.features.appendChild(r);
        });
        moveFocus('list', 0);
    }

    function showInfo(item) {
        message(M.infoText(item), item.title);
    }

    function uiPending() {
        return !!(state.ui || state.appsWaiting);
    }

    function lightRestart() {
        return state.uiRestart === 'light' && !state.appsWaiting;
    }

    const RESTART_UI = "Restart the phone's UI";
    const MENU = [
        ['Check for updates', () => checkUpdates()],
        ['Preinstalled apps', () => showRemovable()],
        ['Google sign-in client', () => show('google')],
        [RESTART_UI, () => restartUi()],
        ['Reboot', () => reboot()],
        ['Boot log', () => showLog()],
        ['About Flipfull', () => show('about')],
        ['Remove Flipfull', () => removeFlipfull()],
    ];

    function renderMenu() {
        el.menuItems.textContent = '';
        MENU.forEach(([name]) => {
            const r = row(name, null, name === RESTART_UI && uiPending() ? 'Some changes wait for it' : '');
            r.querySelector('.status').classList.add('waiting');
            el.menuItems.appendChild(r);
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
                el.removableItems.appendChild(row(app.title, M.appOn(app), M.appStatus(app)));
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
                0: 'Flipfull is up to date.',
                1: 'This phone has a newer version than the latest release.',
                null: "This is a development build. It can't be compared with the release.",
            }[M.compareVersions(installed, release.tag)];
            if (update.status === 'failed') {
                status += `\nThe last update failed: ${update.detail}`;
            }
        }
        el.updateText.textContent = `Installed: ${installed}\nLatest: ${release.tag} (${mb(release.asset.size)})\n\n${status}`;
        el.updateNotes.textContent = release.notes.slice(0, 800);
        el.updateLog.textContent = update.status === 'none' || update.status === 'done' ? '' : update.log.join('\n');
        updateKeys();
    }

    function updateKeys() {
        if (dialogKeys) {
            return;
        }
        const back = () => show('list');
        switch (view) {
            case 'list': {
                const item = listItems[focus.list];
                keys = {
                    left: () => show('menu'),
                    center: item && (() => toggle(item)),
                    right: item && (() => showInfo(item)),
                    back: leave,
                };
                softkeys('Options', item ? (item.on ? 'Turn off' : 'Turn on') : '', item ? 'Info' : '');
                break;
            }
            case 'menu':
                keys = {left: back, center: () => MENU[focus.menu][1](), back};
                softkeys('Back', 'Select', '');
                break;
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
                keys = {left: () => show('menu'), right: canUpdate() && installUpdate, back: () => show('menu')};
                softkeys('Back', '', canUpdate() ? 'Install' : '');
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
        const on = !item.on;
        if (on && item.usable === 'no') {
            toast(`${item.title} can't work on this phone: ${item.reason}`, true);
            return;
        }
        const go = () => setFeature(item.id, on);
        if (!on && item['ask-off']) {
            ask(item['ask-off'], 'Turn off', go);
        } else {
            go();
        }
    }

    function setFeature(id, on) {
        wanted[id] = on;
        render();
        if (!sending) {
            sendWanted();
        }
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

    function sendWanted() {
        Object.keys(wanted).forEach((id) => {
            const f = state.features[id];
            if (!f || wanted[id] === f.on) {
                delete wanted[id];
            }
        });
        const batch = Object.entries(wanted);
        if (!batch.length) {
            render();
            return;
        }
        let stopWatch = () => {
        };
        let again = false;
        sending = ready.then(() => {
            stopWatch = watchSet();
            return run('set', ...batch.flatMap(([id, on]) => [id, on ? 'on' : 'off']));
        })
            .then((out) => {
                resends = 0;
                state = M.parseState(out);
                remember(out);
                report(M.parseSet(out));
            }, (e) => refresh().then(() => {
                if (e.offline && resends++ < RESENDS) {
                    again = true;
                    return;
                }
                throw e;
            }, () => {
                throw e;
            }))
            .catch(failed)
            .finally(() => {
                stopWatch();
                if (!again) {
                    batch.forEach(([id, on]) => {
                        if (wanted[id] === on) {
                            delete wanted[id];
                        }
                    });
                }
                sending = null;
                render();
                if (Object.keys(wanted).length) {
                    sendWanted();
                }
            });
    }

    function report(result) {
        changed = true;
        if (result.errors.length) {
            message(result.errors.join('\n'));
        }
    }

    function reboot() {
        ask('Reboot the phone now?', 'Reboot', () => work('Rebooting…', () => run('reboot')));
    }

    function leave() {
        const close = () => {
            if (changed && uiPending()) {
                ask("Some changes wait for the phone's UI to restart, which takes " +
                    `${lightRestart() ? 'a few seconds' : 'about 10 seconds'}. Restart it now?`,
                    'Restart', () => work('Restarting…', () => run('restart')), 'Later', () => window.close());
            } else {
                window.close();
            }
        };
        if (sending) {
            work('Saving…', settled).then(close);
        } else {
            close();
        }
    }

    function restartUi() {
        ask((lightRestart() ? "The phone's UI reloads with every change in a few seconds, " :
                "The screen goes black for about 10 seconds while the phone's UI starts again with every change, ") +
            'and this app closes. Restart it now?', 'Restart', () => work('Restarting…', () => run('restart')));
    }

    function showLog() {
        work('Loading…', () => run('log', '150').then((text) => {
            el.logText.textContent = text;
            show('log');
            $('log').scrollTop = $('log').scrollHeight;
        }));
    }

    function latestRelease() {
        const repo = state.releaseRepo;
        return fetch(`https://api.github.com/repos/${repo}/releases/latest`,
            {headers: {Accept: 'application/vnd.github+json'}, cache: 'no-store'})
            .catch(() => {
                throw new Error("Couldn't reach GitHub. Is the phone online?");
            })
            .then((r) => {
                if (r.status === 404) {
                    throw new Error(`github.com/${repo} has no releases.`);
                }
                if (!r.ok) {
                    throw new Error(`GitHub answered ${r.status}. Try again later.`);
                }
                return r.json();
            });
    }

    function checkUpdates() {
        work('Checking…', () => Promise.all([latestRelease(), run('update', 'status')]).then(([rel, text]) => {
            update = M.parseUpdate(text);
            release = M.pickUpdate(rel, update.firmware);
            show('update');
            if (update.status === 'running') {
                pollUpdate();
            }
        }));
    }

    function installUpdate() {
        ask(`Download ${mb(release.asset.size)} and install Flipfull ${release.tag}? If the update replaces this ` +
            "app, it closes; open it again when it's done. Some changes may wait for the phone's UI to restart.", 'Install', () =>
            work('Starting…', () => run('update', 'start', release.tag, release.asset.name, release.asset.sha256).then(() => {
                update = {status: 'running', detail: 'Downloading', bytes: 0, log: []};
                renderUpdate();
                pollUpdate();
            })));
    }

    function pollUpdate() {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(() => {
            if (view !== 'update') {
                return;
            }
            run('update', 'status').then((text) => {
                const now = M.parseUpdate(text);
                if (now.status === 'none') {
                    pollUpdate();
                    return null;
                }
                update = now;
                if (update.status === 'running') {
                    renderUpdate();
                    pollUpdate();
                    return null;
                }
                return refresh().then(() => {
                    renderUpdate();
                    if (update.status === 'done') {
                        changed = true;
                        toast(`Flipfull is updated to ${M.installedVersion(state.version)}.${state.ui ? " Restart the phone's UI to finish." : ''}`);
                    } else {
                        message(`The update failed: ${update.detail}`);
                    }
                });
            }, pollUpdate);
        }, POLL);
    }

    function removeFlipfull() {
        ask('Remove Flipfull? Every feature goes, the apps it added are uninstalled, its settings are deleted, ' +
            'and the phone restarts the way it came.', 'Remove', () => work('Removing…', () =>
            run('uninstall', '--reboot').then(() => toast('Flipfull is removed. The phone restarts in a moment.'))));
    }

    function showRemovable() {
        work('Loading…', () => run('removable').then((text) => {
            apps = M.parseRemovable(text);
            focus.removable = 0;
            show('removable');
        }));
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
                renderRemovable();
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

    function onKey(e) {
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

    function start() {
        const last = registryText ? null : cached();
        if (last) {
            registry = M.parseIni(last.ini);
            state = M.parseState(last.state);
        }
        show(registry.length ? 'list' : 'loading');
        ready = Promise.all([run('features'), run('state')]).then(([ini, text]) => {
            registryText = ini;
            registry = M.parseIni(ini);
            state = M.parseState(text);
            remember(text);
            if (view === 'list') {
                render();
            } else if (view === 'loading' || view === 'offline') {
                show('list');
            }
        });
        ready.catch((e) => {
            el.offlineWhy.textContent = e.message;
            show('offline');
        });
    }

    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && view === 'list' && !busy && !sending && !dialogKeys) {
            refresh().then(renderList, () => {
            });
        }
    });
    start();
}());
