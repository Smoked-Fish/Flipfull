'use strict';

// A remote XUL browser without maychangeremoteness only allows subframes
// to switch processes. COOP + COEP needs the top-level switch too.
if (window.FlipfullFeatures && FlipfullFeatures['opener-policy']) {
  for (const type of [AppWindow, PopupWindow]) {
    type.REGISTERED_EVENTS.push('beforelocationchange', 'DidChangeBrowserRemoteness');
  }

  AppWindow.prototype._handle_beforelocationchange = function (event) {
    const view = this.browser?.element;
    if (view && event.target === view && this.isBrowser() && view.getAttribute('remote') === 'true') {
      view.frame.setAttribute('maychangeremoteness', 'true');
    }
  };

  AppWindow.prototype._handle_DidChangeBrowserRemoteness = function (event) {
    const view = this.browser?.element;
    const frame = view?.frame;
    if (!frame || event.target !== frame || !frame.hasAttribute('maychangeremoteness')) return;

    const pid = frame.frameLoader?.remoteTab?.osPid;
    if (pid > 0 && pid !== view.processid) {
      view.updateDCSState(false);
      frame.setAttribute('processid', pid);
      frame.dispatchEvent(new Event('processready'));
      if (!view.active) view.updateDCSState(false);
    }

    // The new frame has no cursor. The next locationchange will enable it
    this.virtualCursorEnabled = false;
  };
}
