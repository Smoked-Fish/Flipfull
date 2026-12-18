'use strict';

// A UI restart that only has system app features and Gecko prefs to apply asks the system app to set the prefs and reload itself.
(function () {
  const SOCKET = '/data/local/userinit/state/system.sock';
  const PREFS = '/data/local/userinit/state/live-prefs.js';
  const PREF_LINE = /^(user_pref|clear_pref)\(\s*("(?:[^"\\]|\\.)*")\s*(?:,\s*(.+?))?\s*\)\s*;?$/;
  const LOADED = Date.now();
  const Cc = Components.classes;
  const Ci = Components.interfaces;

  function log(msg) {
    try {
      dump(`[Flipfull] live: ${msg}\n`);
    } catch (e) { }
  }

  function setPref(name, value) {
    switch (typeof value) {
      case 'boolean': Services.prefs.setBoolPref(name, value); break;
      case 'number': Services.prefs.setIntPref(name, value); break;
      case 'string': Services.prefs.setStringPref(name, value); break;
      default: throw new Error(`${name}: not true, false, a number or a string`);
    }
  }

  function applyPrefs() {
    return IOUtils.readUTF8(PREFS).then(text => {
      let set = 0;
      let cleared = 0;
      const bad = [];
      text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('//')).forEach(line => {
        const m = PREF_LINE.exec(line);
        try {
          if (!m) {
            throw new Error(`can't read ${line}`);
          }
          const name = JSON.parse(m[2]);
          if (m[1] === 'clear_pref') {
            Services.prefs.clearUserPref(name);
            cleared++;
          } else {
            setPref(name, JSON.parse(m[3]));
            set++;
          }
        } catch (e) {
          bad.push(e.message || String(e));
        }
      });
      log(`prefs: set ${set}, cleared ${cleared}${bad.length ? `, failed: ${bad.join('; ')}` : ''}`);
      return bad.length ? `error: ${bad.join('; ')}` : `ok set ${set} cleared ${cleared}`;
    });
  }

  function onCall() {
    try {
      const tel = navigator.b2g && navigator.b2g.telephony;
      return !!(tel && (tel.calls.length || (tel.conferenceGroup && tel.conferenceGroup.calls.length)));
    } catch (e) {
      return false;
    }
  }

  // the outer screen has its own copy of the system app, in another window
  function reload() {
    log('reloading the system app');
    try {
      const outer = Services.wm.getMostRecentWindow('navigator:remote-browser');
      const frame = outer && outer.document.getElementById('systemapp');
      if (frame) {
        frame.webNavigation.reload(Ci.nsIWebNavigation.LOAD_FLAGS_BYPASS_CACHE);
      }
    } catch (e) {
      log(`the outer screen didn't reload: ${e}`);
    }
    location.reload(true);
  }

  function handle(command) {
    switch (command) {
      case 'ping':
        return Promise.resolve(`ok ${LOADED}`);
      case 'prefs':
        return applyPrefs();
      case 'reload':
        if (onCall()) {
          return Promise.resolve('busy a call is on');
        }
        // once the answer is out
        setTimeout(reload, 200);
        return Promise.resolve('ok');
      default:
        return Promise.resolve(`error: no command ${command}`);
    }
  }

  // a buffered stream sends the answer from another thread, and closing the socket can beat it there
  function talk(transport) {
    const input = transport.openInputStream(Ci.nsITransport.OPEN_UNBUFFERED, 0, 0);
    const output = transport.openOutputStream(Ci.nsITransport.OPEN_UNBUFFERED, 0, 0);
    const reader = Cc['@mozilla.org/scriptableinputstream;1'].createInstance(Ci.nsIScriptableInputStream);
    reader.init(input);
    let text = '';
    const answer = reply => {
      try {
        let out = `${reply}\n`;
        let n = 1;
        while (out && n > 0) {
          n = output.write(out, out.length);
          out = out.slice(n);
        }
      } catch (e) {
        log(`couldn't answer: ${e}`);
      }
      try {
        output.close();
        input.close();
      } catch (e) { }
    };
    const wait = () => input.QueryInterface(Ci.nsIAsyncInputStream).asyncWait({
      onInputStreamReady() {
        let n = 0;
        try {
          n = reader.available();
        } catch (e) { }
        if (n > 0) {
          text += reader.read(n);
        }
        const end = text.indexOf('\n');
        if (end >= 0 || n <= 0) {
          handle((end >= 0 ? text.slice(0, end) : text).trim()).then(answer, e => answer(`error: ${e}`));
        } else if (text.length > 200) {
          answer('error: too long');
        } else {
          wait();
        }
      }
    }, 0, 0, Services.tm.mainThread);
    wait();
  }

  try {
    const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
    file.initWithPath(SOCKET);
    if (file.exists()) {
      file.remove(false);
    }
    const server = Cc['@mozilla.org/network/server-socket;1'].createInstance(Ci.nsIServerSocket);
    server.initWithFilename(file, 0o600, -1);
    server.asyncListen({
      onSocketAccepted(srv, transport) {
        talk(transport);
      },
      onStopListening() { }
    });
    window.addEventListener('unload', () => {
      server.close();
      try {
        file.remove(false);
      } catch (e) { }
    });
    log(`listening on ${SOCKET}`);
  } catch (e) {
    log(`no socket, UI restarts restart b2g: ${e}`);
  }
}());
