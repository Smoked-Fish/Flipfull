'use strict';

(function() {
  if (!window.FlipfullFeatures?.['browser-cursor']) return;

  function cursorFrame() {
    const {setTimeout, clearTimeout} = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
    let enabled = false;
    let held = null;
    let timer;
    let sending = false;
    const consumed = new Set();

    function stop() {
      clearTimeout(timer);
      held = null;
    }

    function stepScale() {
      try {
        return (content.windowUtils.getResolution() || 1) * (docShell.browsingContext.fullZoom || 1);
      } catch (error) {
        return 1;
      }
    }

    function step(keyCode) {
      try {
        if (!enabled || !docShell || !content || content.document.hidden || !content.document.hasFocus()
            || content.document.fullscreenElement?.localName === 'video') {
          return false;
        }
        const root = docShell.chromeEventHandler;
        const up = new content.KeyboardEvent('keyup', {keyCode, cancelable: true});
        sending = true;
        return !root.dispatchEvent(up); // the native cursor calls preventDefault
      } catch (error) {
        return false; // unsupported build or a frame going away
      } finally {
        sending = false;
      }
    }

    function repeat(press) {
      if (held !== press) return;
      if (!step(press.code)) return stop();
      if (held !== press) return;
      const elapsed = content.performance.now() - press.start;
      const interval = Math.max(25, 66 - (elapsed - 180) * 0.04);
      timer = setTimeout(() => repeat(press), Math.max(17, Math.round(interval * press.zoom)));
    }

    function onKey(event) {
      if (sending || !event.isTrusted) return;
      const code = event.keyCode;
      if (code < 37 || code > 40) {
        if (event.type === 'keydown') stop();
        return;
      }
      if (event.type === 'keydown' && !event.repeat) {
        stop();
        consumed.delete(code);
        if (!enabled || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey
            || event.shiftKey) return;
        if (!step(code)) return;
        consumed.add(code);
        const press = {code, zoom: stepScale(), start: content.performance.now()};
        held = press;
        timer = setTimeout(() => repeat(press), 180);
      } else if (!consumed.has(code)) {
        return;
      } else if (event.type === 'keyup') {
        consumed.delete(code);
        if (held?.code === code) stop();
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    addMessageListener('Flipfull:Cursor', message => {
      stop();
      enabled = message.data;
    });
    for (const type of ['keydown', 'keypress', 'keyup']) addEventListener(type, onKey, true);
    for (const type of ['blur', 'focus', 'pagehide', 'visibilitychange', 'fullscreenchange', 'unload']) {
      addEventListener(type, stop, true);
    }
  }

  const script = 'data:application/javascript,' + encodeURIComponent('(' + cursorFrame + ')();');
  const states = new WeakMap();
  let screenReader = false;
  SettingsObserver.observe('accessibility.screenreader', false, value => {
    if (screenReader === value) return;
    screenReader = value;
    const app = Service.query('getTopMostWindow');
    if (app) sync(app);
  });

  function sync(app, navigation) {
    try {
      const view = app.browser?.element;
      if (view?.getAttribute('remote') !== 'true') return;
      const loader = view.frame?.frameLoader;
      if (!loader?.remoteTab) return;
      const active = !!(!screenReader && app.isBrowser() && app.virtualCursorEnabled && !app.isVirtualCursorPanning
                        && !app.inSelectionMode && !app.inModalState);
      let state = states.get(view);
      if (state?.loader !== loader) {
        if (!active) return;
        loader.messageManager.loadFrameScript(script, false);
        state = {loader, active: false};
        states.set(view, state);
      } else if (!navigation && state.active === active) {
        return;
      }
      loader.messageManager.sendAsyncMessage('Flipfull:Cursor', active);
      state.active = active;
    } catch (error) {
      console.warn('Flipfull browser cursor unavailable', error);
    }
  }

  const proto = AppWindow.prototype;
  for (const name of ['enableVirtualCursor',
                      'disableVirtualCursor',
                      'startVirtualCursorPanning',
                      'stopVirtualCursorPanning',
                      'enterSelectionMode',
                      'exitSelectionMode',
                      'enterModalState',
                      'leaveModalState',
                      '_handle_locationchange']) {
    const original = proto[name];
    proto[name] = function(...args) {
      const result = original.apply(this, args);
      sync(this, name === '_handle_locationchange');
      return result;
    };
  }
})();
