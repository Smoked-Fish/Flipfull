//todo cleanup sometime
(function (exports) {
    'use strict';

    var KEY = 'flipfull-fm';
    var NAMES_KEY = 'flipfull-fm-stations';
    try {
        localStorage.removeItem('flipfull-fm-rds');
    } catch (e) {
    }
    var MENU_ID = 'ff-appearance';
    var DARK_FROM = 20;
    var DARK_UNTIL = 7;
    var RDS_RETRY_MS = 2000;

    var SETTINGS = [
        ['theme', 'Theme', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Automatic (dark 8 PM to 7 AM)']]],
        ['accent', 'Accent color', [['stock', 'Pink'], ['green', 'Green'], ['blue', 'Blue'], ['purple', 'Purple'], ['orange', 'Orange']]],
        ['size', 'Text size', [['m', 'Medium'], ['s', 'Small'], ['l', 'Large']]],
        ['density', 'Spacing', [['normal', 'Normal'], ['compact', 'Tight'], ['roomy', 'Roomy']]],
        ['rds', 'RDS text', [['show', 'Show'], ['hide', 'Hide']]],
        ['rtwrap', 'Long RDS text', [['wrap', 'Wrap'], ['scroll', 'Scroll']]],
        ['details', 'Genre and call letters', [['show', 'Show'], ['hide', 'Hide']]]
    ];
    var STATUSBAR = {light: 'rgb(255, 255, 255)', dark: '#101214'};

    // RBDS (North American) genre names
    var GENRES = ['', 'News', 'Information', 'Sports', 'Talk', 'Rock', 'Classic Rock', 'Adult Hits',
        'Soft Rock', 'Top 40', 'Country', 'Oldies', 'Soft', 'Nostalgia', 'Jazz', 'Classical', 'R&B',
        'Soft R&B', 'Language', 'Religious Music', 'Religious Talk', 'Personality', 'Public', 'College',
        'Spanish Talk', 'Spanish Music', 'Hip Hop', '', '', 'Weather', 'Emergency Test', 'Emergency'];

    var root = document.documentElement;
    var values = {};
    SETTINGS.forEach(function (s) {
        values[s[0]] = s[2][0][0];
    });
    try {
        var saved = JSON.parse(localStorage.getItem(KEY) || '{}');
        SETTINGS.forEach(function (s) {
            if (s[2].some(function (o) {
                return o[0] === saved[s[0]];
            })) {
                values[s[0]] = saved[s[0]];
            }
        });
    } catch (e) {
    }

    var learned = {};
    try {
        learned = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}') || {};
    } catch (e) {
        learned = {};
    }

    function store(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {
        }
    }

    function isNight() {
        var h = new Date().getHours();
        return h >= DARK_FROM || h < DARK_UNTIL;
    }

    function setStatusbar(color) {
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta && meta.content === color) {
            return;
        }
        var fresh = document.createElement('meta');
        fresh.name = 'theme-color';
        fresh.content = color;
        if (meta) {
            meta.parentNode.replaceChild(fresh, meta);
        } else {
            document.head.appendChild(fresh);
        }
    }

    function apply() {
        var theme = values.theme === 'auto' ? (isNight() ? 'dark' : 'light') : values.theme;
        root.classList.add('ff');
        root.setAttribute('data-theme', theme);
        SETTINGS.forEach(function (s) {
            if (s[0] !== 'theme') {
                root.setAttribute('data-' + s[0], values[s[0]]);
            }
        });
        setStatusbar(STATUSBAR[theme]);
    }

    apply();
    setInterval(function () {
        if (values.theme === 'auto') {
            apply();
        }
    }, 60000);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden && values.theme === 'auto') {
            apply();
        }
    });

    var page = null;
    var rows = [];
    var current = 0;

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        e.className = cls;
        if (text) {
            e.textContent = text;
        }
        return e;
    }

    function label(s) {
        return s[2].filter(function (o) {
            return o[0] === values[s[0]];
        })[0][1];
    }

    function focusRow(i) {
        current = (i + rows.length) % rows.length;
        rows.forEach(function (row, j) {
            row.classList.toggle('ff-focus', j === current);
        });
        rows[current].scrollIntoView({block: 'nearest'});
    }

    function change(step) {
        var s = SETTINGS[current];
        var at = s[2].map(function (o) {
            return o[0];
        }).indexOf(values[s[0]]);
        values[s[0]] = s[2][(at + step + s[2].length) % s[2].length][0];
        rows[current].lastChild.textContent = label(s);
        store(KEY, values);
        apply();
        refresh();
    }

    function openPage() {
        if (page) {
            return;
        }
        page = el('div', 'ff-look');
        page.appendChild(el('div', 'ff-look-title', 'Appearance'));
        var list = el('div', 'ff-look-list');
        rows = SETTINGS.map(function (s) {
            var row = el('div', 'ff-look-row');
            row.appendChild(el('span', 'ff-look-name', s[1]));
            row.appendChild(el('span', 'ff-look-value', label(s)));
            list.appendChild(row);
            return row;
        });
        page.appendChild(list);
        var keys = el('div', 'ff-look-keys');
        keys.appendChild(el('span', 'ff-look-key', ''));
        keys.appendChild(el('span', 'ff-look-key ff-look-center', 'Change'));
        keys.appendChild(el('span', 'ff-look-key', 'Done'));
        page.appendChild(keys);
        document.body.appendChild(page);
        focusRow(0);
    }

    function closePage() {
        if (!page) {
            return;
        }
        document.body.removeChild(page);
        page = null;
    }

    function onPageKey(e) {
        switch (e.key) {
            case 'ArrowUp':
                focusRow(current - 1);
                break;
            case 'ArrowDown':
                focusRow(current + 1);
                break;
            case 'ArrowLeft':
                change(-1);
                break;
            case 'ArrowRight':
            case 'Enter':
                change(1);
                break;
            case 'Backspace':
            case 'BrowserBack':
            case 'SoftLeft':
            case 'SoftRight':
                closePage();
                break;
        }
    }

    var live = {freq: null, ps: '', rt: '', pty: 0, pi: null};
    var rdsTimer = null;
    var els = {};

    function key(freq) {
        return Number(freq).toFixed(1);
    }

    function clean(text) {
        return String(text || '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    // RBDS PI codes in this range encode US call letters
    function callLetters(pi) {
        if (typeof pi !== 'number' || pi < 4096 || pi > 39247) {
            return '';
        }
        var w = pi >= 21672;
        var n = pi - (w ? 21672 : 4096);
        var a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        return (w ? 'W' : 'K') + a[Math.floor(n / 676)] + a[Math.floor(n % 676 / 26)] + a[n % 26];
    }

    function remember(field, value) {
        if (!live.freq || value === undefined || value === null || value === '') {
            return;
        }
        var l = learned[live.freq] || (learned[live.freq] = {});
        if (l[field] === value) {
            return;
        }
        l[field] = value;
        store(NAMES_KEY, learned);
    }

    function render() {
        if (!els.ps || !window.fmRadio) {
            return;
        }
        var on = fmRadio.enabled;
        var k = window.FrequencyDialer ? key(FrequencyDialer.getFrequency()) : null;
        var here = on && live.freq === k;
        var l = learned[k] || {};
        var name = here && live.ps ? live.ps : '';
        var details = [];
        if (values.details === 'show') {
            var genre = GENRES[here && live.pty ? live.pty : l.pty] || '';
            var call = callLetters(here && live.pi !== null ? live.pi : l.pi);
            if (genre) {
                details.push(genre);
            }
            if (call && call !== name) {
                details.push(call);
            }
        }
        els.ps.textContent = [name].concat(details).filter(Boolean).join(' · ');
        setRT(here ? live.rt : '');
    }

    // scroll mode slides the text back and forth when it doesn't fit
    function setRT(text) {
        var mode = values.rds + ' ' + values.rtwrap + ' ' + values.size;
        if (els.rt.firstChild && els.rt.firstChild.textContent === text && els.rt.dataset.mode === mode) {
            return;
        }
        els.rt.dataset.mode = mode;
        var span = el('span', '', text);
        els.rt.textContent = '';
        els.rt.appendChild(span);
        var over = values.rtwrap === 'scroll' ? span.offsetWidth - els.rt.clientWidth : 0;
        els.rt.classList.toggle('ff-scroll', over > 0);
        if (over > 0) {
            span.style.setProperty('--ff-rt-shift', -over + 'px');
            span.style.animationDuration = (3 + over / 25).toFixed(1) + 's';
        }
    }

    // enableRDS fails until fm-rds.sh has patched b2g, which might happen after the radio starts, so it's retried
    function tryRDS() {
        if (!fmRadio.enabled || fmRadio.rdsEnabled || !fmRadio.enableRDS || document.hidden) {
            return;
        }
        try {
            var r = fmRadio.enableRDS();
            var ok = function () {
                stopRDS();
            };
            if (r && typeof r.then === 'function') {
                r.then(ok, function () {
                });
            } else if (r) {
                r.onsuccess = ok;
            }
        } catch (e) {
        }
    }

    function stopRDS() {
        clearInterval(rdsTimer);
        rdsTimer = null;
    }

    function enableRDS() {
        if (rdsTimer || fmRadio.rdsEnabled) {
            return;
        }
        tryRDS();
        rdsTimer = setInterval(tryRDS, RDS_RETRY_MS);
    }

    function retune() {
        var k = key(fmRadio.frequency);
        if (live.freq === k) {
            return;
        }
        live = {freq: k, ps: '', rt: '', pty: 0, pi: null};
        render();
    }

    function listen() {
        var on = function (type, fn) {
            fmRadio.addEventListener(type, fn);
        };
        on('enabled', function () {
            enableRDS();
            retune();
        });
        on('disabled', function () {
            stopRDS();
            live = {freq: null, ps: '', rt: '', pty: 0, pi: null};
            render();
        });
        on('frequencychange', retune);
        on('pschange', function () {
            retune();
            var ps = clean(fmRadio.ps);
            if (!ps || ps === live.ps) {
                return;
            }
            live.ps = ps;
            render();
        });
        on('rtchange', function () {
            retune();
            live.rt = clean(fmRadio.rt);
            render();
        });
        on('ptychange', function () {
            retune();
            live.pty = typeof fmRadio.pty === 'number' ? fmRadio.pty : 0;
            remember('pty', live.pty || undefined);
            render();
        });
        on('pichange', function () {
            retune();
            live.pi = typeof fmRadio.pi === 'number' ? fmRadio.pi : null;
            remember('pi', live.pi === null ? undefined : live.pi);
            render();
        });
        on('rdsenabled', stopRDS);
        on('rdsdisabled', function () {
            if (fmRadio.enabled) {
                enableRDS();
            }
        });
    }

    function refreshList() {
        if (StatusManager.status === StatusManager.STATUS_FAVORITE_SHOWING) {
            FrequencyList.updateFavoriteListUI();
            FocusManager.update();
        } else if (StatusManager.status === StatusManager.STATUS_STATIONS_SHOWING) {
            FrequencyList.updateStationsListUI();
            FocusManager.update(true);
        }
    }

    function refresh() {
        render();
        if (window.FocusManager) {
            refreshList();
        }
    }

    function hook() {
        var dialerUpdate = FrequencyDialer.update;
        FrequencyDialer.update = function () {
            var r = dialerUpdate.apply(this, arguments);
            render();
            return r;
        };

        var right = FMSoftkeyHelper.updateSoftkeyRight;
        FMSoftkeyHelper.updateSoftkeyRight = function (status) {
            var ids = right.apply(this, arguments);
            if (status === StatusManager.STATUS_FAVORITE_SHOWING || status === StatusManager.STATUS_STATIONS_SHOWING) {
                ids = (ids || []).concat(MENU_ID);
            }
            return ids;
        };
        var showMenu = FMSoftkeyHelper.showSoftkeyMenuPanel;
        FMSoftkeyHelper.showSoftkeyMenuPanel = function () {
            var r = showMenu.apply(this, arguments);
            var item = this.fmSoftkeyMenuContainer.querySelector('[data-l10n-id="' + MENU_ID + '"]');
            if (item && !item.textContent) {
                item.textContent = 'Appearance';
            }
            return r;
        };
    }

    var PASS_KEYS = ['EndCall', 'AudioVolumeUp', 'AudioVolumeDown', 'AudioVolumeMute', 'VolumeUp', 'VolumeDown'];

    function onKey(e) {
        if (PASS_KEYS.indexOf(e.key) !== -1) {
            return;
        }
        if (page) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.type === 'keydown') {
                onPageKey(e);
            }
            return;
        }
        if (e.type !== 'keydown' || !window.FMSoftkeyHelper) {
            return;
        }
        var helper = FMSoftkeyHelper;
        var menuOpen = helper.isSoftkeyMenuPanelVisible();
        var chosen = menuOpen && e.key === 'Enter' &&
            helper.fmSoftkeyMenuContainer.querySelector('.current[data-l10n-id="' + MENU_ID + '"]');
        var only = !menuOpen && e.key === 'SoftRight' &&
            helper.softkeyRSKIds && helper.softkeyRSKIds.length === 1 && helper.softkeyRSKIds[0] === MENU_ID;
        if (chosen || only) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (menuOpen) {
                helper.hideSoftkeyMenuPanel();
            }
            openPage();
        }
    }

    function init() {
        els.ps = document.getElementById('ff-ps');
        els.rt = document.getElementById('ff-rt');
        els.bar = document.getElementById('frequency-bar');
        if (!els.ps || !window.fmRadio) {
            return;
        }
        // the cached page may still hold the last station's text
        els.ps.textContent = '';
        els.rt.textContent = '';

        var dial = document.getElementById('frequency');
        new MutationObserver(function () {
            els.bar.classList.toggle('ff-focus', dial.classList.contains('focus'));
        }).observe(dial, {attributes: true, attributeFilter: ['class']});

        window.addEventListener('keydown', onKey, true);
        window.addEventListener('keyup', onKey, true);
        hook();
        listen();
        if (fmRadio.enabled) {
            enableRDS();
            retune();
        }
    }

    exports.FlipfullRadio = {init: init};
})(window);