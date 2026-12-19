'use strict';

(function (exports) {
  if (!(window.FlipfullFeatures && window.FlipfullFeatures['desktop-mode'])) {
    return;
  }
  const PREF = 'flipfull.desktop.sites';
  const rv = (/rv:([\d.]+)/.exec(navigator.userAgent) || [0, '123.0'])[1];
  const DESKTOP = `Mozilla/5.0 (X11; Linux x86_64; rv:${rv}) Gecko/20100101 Firefox/${rv}`;
  // registrable domains: en.m.wikipedia.org and en.wikipedia.org are both wikipedia.org
  const sites = new Set(Services.prefs.getStringPref(PREF, '').split(' ').filter(Boolean));

  function siteOf(url) {
    let host = '';
    try {
      host = new URL(url).hostname;
      return Services.eTLD.getBaseDomainFromHost(host);
    } catch (e) {
      return host;
    }
  }

  function apply(webView, on) {
    const ua = webView.getAttribute('useragent') || navigator.userAgent;
    if (on !== ua.startsWith('Mozilla/5.0 (X11;')) {
      if (on) {
        webView.flipfullMobileUA = ua;
        // kids mode marks the user agent, keep the mark, though I doubt this will ever mater to anyone
        webView.userAgent = ua.includes('KAIKID') ? DESKTOP.replace(')', '; KAIKID)') : DESKTOP;
      } else {
        webView.userAgent = webView.flipfullMobileUA || navigator.userAgent;
      }
    }
    const bc = webView.frame && webView.frame.browsingContext;
    if (bc && bc.forceDesktopViewport !== on) {
      bc.forceDesktopViewport = on;
    }
  }

  function onLocation(e) {
    if (e.target.localName === 'web-view') {
      const site = sites.size ? siteOf(e.detail.uri || e.detail.url) : '';
      apply(e.target, !!site && sites.has(site));
    }
  }
  window.addEventListener('beforelocationchange', onLocation, true);
  window.addEventListener('locationchange', onLocation, true);

  function desktopURL(url, site) {
    const u = new URL(url);
    const labels = u.hostname.slice(0, -site.length).split('.').filter(l => l && l !== 'm' && l !== 'mobile');
    u.hostname = labels.concat(site).join('.');
    return u.href;
  }

  function toggle(app, url, site, on) {
    on ? sites.add(site) : sites.delete(site);
    Services.prefs.setStringPref(PREF, [...sites].join(' '));
    const webView = app.browser.element;
    const to = on ? desktopURL(url, site) : url;
    if (to !== new URL(url).href) {
      webView.src = to;
    } else {
      webView.reload(true);
    }
  }

  exports.FlipfullDesktop = {
    addTo(options, app) {
      const url = app.config.url;
      const site = /^https?:/.test(url) && siteOf(url);
      if (site) {
        const on = sites.has(site);
        options.splice(options.findIndex(o => o.id), 0, {
          id: on ? 'ff-desktop-exit' : 'ff-desktop-enter',
          callback: () => toggle(app, url, site, !on)
        });
      }
    }
  };
})(window);
