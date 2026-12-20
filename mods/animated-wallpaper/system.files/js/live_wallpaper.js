'use strict';

(function(exports) {
  const LIVE_KEY = 'wallpaper.live';
  const IMAGE_KEY = 'wallpaper.image';
  const LEGACY_VIDEO_KEY = 'wallpaper.video';
  const DM_KEY = 'dm.wallpaper.image';
  const POSTER_RE = /^\/sdcard\/\.wallpaper\/custom_wallpaper[^/]*\.jpg$/;
  const LEGACY_ANIMATED_RE = /^\/sdcard\/\.wallpaper\/[^/]+\.(gif|webp)$/i;

  function log(msg) {
    try {
      window.DumpOn ? window.DumpOn(`[LiveWallpaper] ${msg}`) : dump(`[LiveWallpaper] ${msg}\n`);
    } catch (e) {}
  }

  class Player {
    constructor(getHost) {
      this.getHost = getHost;
      this.url = null;
      this.kind = null;
      this.el = null;
      this.visible = false;
      this.failedUrl = null;
    }

    set(url, kind) {
      if (url === this.url && kind === this.kind) {
        return;
      }
      this.destroy();
      this.url = url || null;
      this.kind = url ? kind : null;
      this.apply();
    }

    setVisible(visible) {
      visible = !!visible;
      if (visible !== this.visible) {
        this.visible = visible;
        log(visible ? 'play' : 'pause');
        this.apply();
      }
    }

    create() {
      const el = document.createElement(this.kind === 'video' ? 'video' : 'img');
      el.className = 'live-wallpaper';
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;' +
          'object-fit:cover;pointer-events:none;';
      if (this.kind === 'video') {
        el.muted = true;
        el.defaultMuted = true;
        el.loop = true;
        el.preload = 'auto';
      }
      el.onerror = () => {
        if (this.el !== el) {
          return;
        }
        log(`can't play ${this.url}; keeping the still wallpaper`);
        this.failedUrl = this.url;
        this.destroy();
      };
      return el;
    }

    apply() {
      const host = this.visible && this.url && this.failedUrl !== this.url && this.getHost();
      if (!host) {
        this.destroy();
        return;
      }
      const el = this.create();
      this.el = el;
      host.insertBefore(el, host.firstChild);
      el.src = this.url;
      if (this.kind === 'video') {
        const playing = el.play();
        playing && playing.catch(e => {
          if (this.el === el) {
            log(`play() failed: ${e}`);
            this.destroy();
          }
        });
      }
    }

    destroy() {
      if (!this.el) {
        return;
      }
      this.el.onerror = null;
      if (this.kind === 'video') {
        this.el.pause();
      }
      this.el.removeAttribute('src');
      if (this.kind === 'video') {
        this.el.load();
      }
      this.el.remove();
      this.el = null;
    }
  }

  function powerManager() {
    return typeof PowerManager === 'undefined' ? null : PowerManager;
  }

  function readSdcardFile(path, attempt = 0) {
    return new Promise((resolve, reject) => {
      const storages = navigator.b2g.getDeviceStorages('sdcard');
      if (!storages.length) {
        if (attempt < 50) {
          setTimeout(() => readSdcardFile(path, attempt + 1).then(resolve, reject), 200);
        } else {
          reject(new Error('no sdcard storage'));
        }
        return;
      }
      const storage = storages.find(s => s.storageName === 'sdcard') || storages[0];
      const req = storage.get(path);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function startMain() {
    const player = new Player(() => document.getElementById('screen'));
    const values = { [LIVE_KEY]: '', [IMAGE_KEY]: '', [LEGACY_VIDEO_KEY]: '', [DM_KEY]: '' };
    let path = null;
    let url = null;
    let generation = 0;

    function visible() {
      const screen = window.ScreenManager;
      if (document.hidden || !screen || !screen.screenEnabled || !screen.lidOpened) {
        return false;
      }
      try {
        return !window.Service.query('locked') && window.homescreenHandler.isInHomescreenMainView();
      } catch (e) {
        return false;
      }
    }

    function update() {
      player.setVisible(visible());
    }

    function resolvePath() {
      const image = values[IMAGE_KEY];
      if (values[DM_KEY]) {
        return '';
      }
      if (POSTER_RE.test(image)) {
        return values[LIVE_KEY] || values[LEGACY_VIDEO_KEY] || '';
      }
      return LEGACY_ANIMATED_RE.test(image) ? image : '';
    }

    function publish(newUrl, kind) {
      const old = url;
      url = newUrl;
      player.set(newUrl, kind);
      update();
      if (window.ExternalScreenManager) {
        window.ExternalScreenManager.send(new CustomEvent('livewallpaperchange',
            { detail: { url: newUrl, kind } }));
      }
      if (old) {
        setTimeout(() => URL.revokeObjectURL(old), 5000);
      }
    }

    function reload() {
      const next = resolvePath();
      if (next === path) {
        return;
      }
      path = next;
      const mine = ++generation;
      if (!next) {
        log('no live wallpaper');
        publish(null, null);
        return;
      }
      readSdcardFile(next).then(file => {
        if (mine !== generation) {
          return;
        }
        const kind = /\.mp4$/i.test(next) || /^video\//.test(file.type) ? 'video' : 'image';
        log(`live wallpaper ${next} (${kind})`);
        publish(URL.createObjectURL(file), kind);
      }, err => {
        if (mine === generation) {
          log(`can't read ${next}: ${err}`);
          publish(null, null);
        }
      });
    }

    Object.keys(values).forEach(key => {
      SettingsObserver.observe(key, '', value => {
        values[key] = key === DM_KEY ? (value ? 'on' : '') : (typeof value === 'string' ? value : '');
        reload();
      });
    });

    document.addEventListener('visibilitychange', update);
    ['screenchange', 'screen-off', 'hierarchychanged', 'hierarchytopmostwindowchanged',
      'homescreenlocationchange', 'homescreen-ready',
      'homescreenopened', 'appopened', 'appclosed', 'appterminated',
      'attentionopened', 'attentionclosed', 'lockscreen-appopened',
      'lockscreen-appclosing', 'lockscreen-appclosed'
    ].forEach(type => window.addEventListener(type, update));

    update();
  }

  function startRemote() {
    const player = new Player(() => document.getElementById('default-screen'));
    const pm = powerManager();
    let enabled = pm && pm.getExtScreenState && pm.getExtScreenState();
    let lit = false;
    const classWatcher = new MutationObserver(update);

    function update() {
      if (!enabled || !lit || document.hidden || !player.url) {
        classWatcher.disconnect();
        player.setVisible(false);
        return;
      }
      classWatcher.observe(document.body, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class']
      });
      const host = document.getElementById('default-screen');
      const cover = document.getElementById('flipfull-cover');
      if (player.el && player.el.parentNode !== host) {
        player.setVisible(false);
      }
      player.setVisible(host && host.classList.contains('show') && !host.closest('.screenoff') &&
          (!cover || cover.classList.contains('hidden')));
    }

    function watchPower(method, changed) {
      if (!pm || typeof pm[method] !== 'function') {
        return;
      }
      const original = pm[method];
      pm[method] = function(value, ...rest) {
        const result = original.call(this, value, ...rest);
        changed(value);
        update();
        return result;
      };
    }

    watchPower('setExtScreenEnabled', value => {
      enabled = !!value;
      if (!enabled) {
        lit = false;
      }
    });
    watchPower('setExtScreenBrightness', value => { lit = value > 0; });
    document.addEventListener('visibilitychange', update);
    window.addEventListener('livewallpaperchange', evt => {
      const detail = evt.detail || {};
      player.set(detail.url || null, detail.kind || null);
      update();
    });
    update();
  }

  function start() {
    if (!(window.FlipfullFeatures && window.FlipfullFeatures['animated-wallpaper'])) {
      return;
    }
    try {
      if (/index_remote\.html$/.test(location.pathname)) {
        startRemote();
      } else {
        startMain();
      }
    } catch (e) {
      log(`disabled: ${e}`);
    }
  }

  exports.LiveWallpaper = { start, Player };
  start();
}(window));
