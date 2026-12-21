(function() {
  'use strict';

  var KEY = 'flipfull-sms';
  var DARK_FROM = 20;    // "Automatic" is dark from 8 PM todo shared
  var DARK_UNTIL = 7;    // until 7 AM
  var CLUSTER_MS = 3 * 60 * 1000;

  var SETTINGS = [
    ['theme', 'Theme', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Automatic (dark 8 PM to 7 AM)']]],
    ['accent', 'Accent color', [['green', 'Green'], ['blue', 'Blue'], ['purple', 'Purple'], ['orange', 'Orange'], ['pink', 'Pink']]],
    ['size', 'Text size', [['m', 'Medium'], ['s', 'Small'], ['l', 'Large'], ['xl', 'Extra large']]],
    ['density', 'Spacing', [['normal', 'Normal'], ['compact', 'Tight'], ['roomy', 'Roomy']]],
    ['font', 'Font', [['standard', 'Standard'], ['narrow', 'Narrow (fits more)']]],
    ['preview', 'Conversation preview', [['1', '1 line'], ['2', '2 lines'], ['0', 'Name only']]],
    ['style', 'Message style', [['bubbles', 'Bubbles'], ['plain', 'Plain lines']]],
    ['ts', 'Message times', [['group', 'After each group'], ['all', 'Every message'], ['focus', 'Selected message'], ['off', 'Hidden']]],
    ['days', 'Day headings', [['on', 'Show'], ['off', 'Hide']]]];

  var values = {};
  SETTINGS.forEach(function(s) { values[s[0]] = s[2][0][0]; });

  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    SETTINGS.forEach(function(s) {
      var ok = s[2].some(function(o) { return o[0] === saved[s[0]]; });
      if (ok) { values[s[0]] = saved[s[0]]; }
    });
  } catch (e) { }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { }
  }

  function isNight() {
    var h = new Date().getHours();
    return h >= DARK_FROM || h < DARK_UNTIL;
  }

  var root = document.documentElement;
  var statusbarColor = null;

  function setStatusbar(color) {
    if (color === statusbarColor) { return; }
    statusbarColor = color;
    var old = document.querySelector('meta[name="theme-color"]');
    var meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    if (old && old.parentNode) {
      old.parentNode.replaceChild(meta, old);
    } else if (document.head) {
      document.head.appendChild(meta);
    }
  }

  function apply() {
    var theme = values.theme === 'auto' ? (isNight() ? 'dark' : 'light') : values.theme;
    root.classList.add('ff');
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-accent', values.accent);
    root.setAttribute('data-size', values.size);
    root.setAttribute('data-density', values.density);
    root.setAttribute('data-font', values.font);
    root.setAttribute('data-preview', values.preview);
    root.setAttribute('data-style', values.style);
    root.setAttribute('data-ts', values.ts);
    root.setAttribute('data-days', values.days);
    setStatusbar(theme === 'dark' ? '#101214' : '#ffffff');
    syncThemeTimer();
    if (window.FlipfullReader) { FlipfullReader.restore(); }
  }

  var themeTimer = null;

  function syncThemeTimer() {
    if (document.hidden || values.theme !== 'auto') {
      clearInterval(themeTimer);
      themeTimer = null;
    } else if (!themeTimer) {
      themeTimer = setInterval(apply, 60000);
    }
  }

  apply();

  var clockPending = false;
  var clockVersion = 0;
  var languageChanged = false;

  function refreshTimes() {
    if (clockPending || document.hidden) { return; }
    clockPending = true;
    requestAnimationFrame(function() {
      clockPending = false;
      if (document.hidden || !window.TimeHeaders || typeof TimeUtils === 'undefined' || !window.api
          || typeof window.api.hour12 !== 'boolean') { return; }

      var followEnd = window.FlipfullReader && window.ThreadUI && ThreadUI.container && document.activeElement.id
                      === 'messages-input' && !FlipfullReader.awayFromEnd();
      if (languageChanged) {
        languageChanged = false;
        TimeHeaders.updateAll('header[data-time-update]');
      }
      TimeHeaders.updateAll('time[data-time-update]');
      root.classList.add('ff-clock-ready');
      var report = document.getElementById('information-report');
      if (report && !report.classList.contains('hide')) {
        if (window.ReportView) { ReportView.refresh(); } else if (typeof Information
                                                                  !== 'undefined') { Information.renderReport(); }
      }
      if (followEnd) { ThreadUI.scrollViewToBottom(); } else if (window.FlipfullReader) { FlipfullReader.restore(); }
    });
  }

  function checkClock() {
    refreshTimes();
    if (!window.SettingsObserver || !window.api || !('hour12' in window.api)) { return; }
    var version = ++clockVersion;
    SettingsObserver.getValue('locale.hour12').then(function(value) {
      if (version !== clockVersion || typeof value !== 'boolean' || value === window.api.hour12) { return; }
      window.api.hour12 = value;
      window.dispatchEvent(new CustomEvent('timeformatchange'));
    });
  }

  window.addEventListener('timeformatchange', function() {
    clockVersion++;
    refreshTimes();
  });
  window.addEventListener('services-load-complete', checkClock);
  window.addEventListener('js-all-loaded', refreshTimes);

  function refreshLanguage() {
    languageChanged = true;
    refreshTimes();
  }

  window.addEventListener('localized', refreshLanguage);
  window.addEventListener('languagechange', refreshLanguage);
  document.addEventListener('visibilitychange', function() {
    if (!document.hidden) {
      if (values.theme === 'auto') { apply(); }
      checkClock();
    }
    syncThemeTimer();
  });

  function senderOf(li) {
    var s = li.querySelector('.message-sender');
    return s ? s.textContent : '';
  }

  function isMessage(node) {
    return node && node.classList && node.classList.contains('message');
  }

  function continues(prev, li) {
    return !!(isMessage(prev) && isMessage(li) && !prev.classList.contains('hidden') && !li.classList.contains('hidden')
              && prev.classList.contains('incoming') === li.classList.contains('incoming')
              && Math.abs(li.dataset.timestamp - prev.dataset.timestamp) <= CLUSTER_MS && senderOf(prev)
              === senderOf(li));
  }

  function groupRow(li) {
    if (!isMessage(li) || li.classList.contains('hidden')) { return; }
    li.classList.toggle('ff-cont', continues(li.previousElementSibling, li));
    li.classList.toggle('ff-end', !continues(li, li.nextElementSibling));
  }

  function groupRows(rows) {
    rows.forEach(function(li) {
      if (!isMessage(li)) { return; }
      groupRow(li.previousElementSibling);
      groupRow(li);
      groupRow(li.nextElementSibling);
    });
  }

  function group() {
    var box = document.getElementById('messages-container');
    if (box) { box.querySelectorAll('li.message:not(.hidden)').forEach(groupRow); }
  }

  function regroup(records) {
    var changed = new Set();
    var addedHidden = false;
    records.forEach(function(record) {
      var target = record.target;
      if (target.classList.contains('message-list')) {
        changed.add(record.previousSibling);
        changed.add(record.nextSibling);
        record.addedNodes.forEach(function(node) {
          if (isMessage(node) && node.classList.contains('hidden')) { addedHidden = true; }
          changed.add(node);
        });
      } else if (target.classList.contains('message-sender')) {
        groupRows([target.closest('li.message')]);
      } else if (target.id === 'messages-container') {
        record.addedNodes.forEach(function(node) {
          if (node.querySelectorAll) {
            node.querySelectorAll('li.message:not(.hidden)').forEach(groupRow);
          }
        });
      }
    });
    changed.forEach(groupRow);
    if (addedHidden && window.FlipfullReader && window.ThreadUI && ThreadUI.container && ThreadUI.container.clientHeight
        && ThreadUI.container.scrollHeight <= ThreadUI.container.clientHeight && !FlipfullReader.reading()
        && ThreadUI.container.querySelector('li.message:not(.hidden)')) {
      ThreadUI.showChunkOfMessages(ValueDefault.CHUNK_SIZE);
      ThreadUI.scrollViewToBottom();
    }
    if (window.FlipfullReader) { FlipfullReader.restore(); }
  }

  // settings
  function heading(text) {
    var h = document.createElement('header');
    h.className = 'container-header p-sec ff-heading';
    var span = document.createElement('span');
    span.textContent = text;
    h.appendChild(span);
    return h;
  }

  function syncSelects() {
    var selects = document.querySelectorAll('select[data-ff]');
    for (var i = 0; i < selects.length; i++) {
      selects[i].value = values[selects[i].getAttribute('data-ff')];
    }
  }

  function build(container) {
    if (container.querySelector('.ff-heading')) { return; }
    var ul = document.createElement('ul');
    ul.className = 'ff-settings';
    SETTINGS.forEach(function(s) {
      var li = document.createElement('li');
      li.className = 'navigable';
      var a = document.createElement('a');
      a.className = 'menu-item';
      var label = document.createElement('span');
      label.textContent = s[1];
      var select = document.createElement('select');
      select.className = 'settings-select';
      select.name = 'flipfull.' + s[0];
      select.setAttribute('data-ff', s[0]);
      s[2].forEach(function(o) {
        var opt = document.createElement('option');
        opt.value = o[0];
        opt.textContent = o[1];
        select.appendChild(opt);
      });
      select.value = values[s[0]];
      a.appendChild(label);
      a.appendChild(select);
      li.appendChild(a);
      ul.appendChild(li);
    });
    container.insertBefore(ul, container.firstChild);
    container.insertBefore(heading('Look'), ul);
  }

  document.addEventListener('change', function(e) {
    var t = e.target;
    var name = t && t.getAttribute && t.getAttribute('data-ff');
    if (!name) { return; }
    values[name] = t.value;
    save();
    apply();
  }, true);

  window.addEventListener('DOMContentLoaded', function() {
    var box = document.getElementById('messages-container');
    if (box) {
      new MutationObserver(regroup).observe(box, {childList: true, subtree: true});
      group();
    }

    var panel = document.getElementById('messaging-settings');
    if (panel) {
      var add = function() {
        var container = document.getElementById('messaging-settings-container');
        if (container) {
          build(container);
          syncSelects();
        }
      };
      new MutationObserver(add).observe(panel, {childList: true});
      add();
    }
  });

  window.FlipfullMessages = {
    values: values, apply: apply, group: group, groupRows: groupRows, refreshTimes: refreshTimes, settings: SETTINGS
  };
}());
