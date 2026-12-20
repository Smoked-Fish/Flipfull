'use strict';

(function (exports) {
  function parseIni(text) {
    const list = [];
    let current = null;
    text.split('\n').forEach((raw) => {
      const line = raw.trim();
      if (!line || line[0] === '#' || line[0] === ';') {
        return;
      }
      const head = /^\[([^\]]+)\]/.exec(line);
      if (head) {
        current = { id: head[1] };
        list.push(current);
        return;
      }
      const eq = line.indexOf('=');
      if (current && eq > 0) {
        current[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      }
    });
    let section = '';
    list.forEach((f) => {
      section = f.section || section;
      f.section = section;
    });
    return list;
  }

  function parseState(text) {
    const state = { features: {} };
    text.split('\n').forEach((line) => {
      const f = line.replace(/\r$/, '').split('\t');
      switch (f[0]) {
        case 'version': state.version = f[1]; break;
        case 'hook': state.hook = f[1] === 'yes'; break;
        case 'google-client': state.googleClient = f[1] === '-' ? '' : f[1]; break;
        case 'release-repo': state.releaseRepo = f[1]; break;
        case 'ui': state.ui = f[1] === 'yes'; break;
        case 'ui-restart': state.uiRestart = f[1]; break;
        case 'setting': state.setting = f[1] === 'yes'; break;
        case 'apps-waiting': state.appsWaiting = f[1] === 'yes'; break;
        case 'feature':
          state.features[f[1]] = {
            on: f[2] === 'on',
            boot: f[3],
            pending: f[4] === 'yes',
            usable: f[5],
            reason: f.slice(6).join('\t'),
          };
          break;
      }
    });
    return state;
  }

  function parseRemovable(text) {
    return text.split('\n').filter((line) => line.startsWith('app\t')).map((line) => {
      const f = line.replace(/\r$/, '').split('\t');
      return {
        name: f[1],
        installed: f[2] === '1',
        // uninstalls at once; the rest waits for the phone's UI to restart
        removable: f[3] === '1',
        // install or uninstall, at that restart
        pending: f[4] === '-' ? '' : f[4],
        title: f[5] || f[1],
        system: f[6] === '1',
        core: f[7],
      };
    }).sort((a, b) => a.system - b.system || a.title.localeCompare(b.title));
  }

  function removableGroups(apps) {
    const out = [];
    apps.forEach((app) => {
      let group = out[out.length - 1];
      if (!group || group.system !== app.system) {
        group = { system: app.system, name: app.system ? 'System' : 'Apps', apps: [] };
        out.push(group);
      }
      group.apps.push(app);
    });
    return out;
  }

  function appOn(app) {
    return app.pending ? app.pending === 'install' : app.installed;
  }

  function appStatus(app) {
    return { install: 'Install', uninstall: 'Uninstall' }[app.pending] || (app.installed ? 'On' : 'Off');
  }

  function parseSet(text) {
    const out = { also: [], errors: [] };
    text.split('\n').forEach((line) => {
      const also = /^also (\S+) (on|off)$/.exec(line.trim());
      if (also) {
        out.also.push({ id: also[1], on: also[2] === 'on' });
      } else if (/^error: /.test(line)) {
        out.errors.push(line.slice('error: '.length).trim());
      }
    });
    return out;
  }

  const shortcuts = ['Privacy and Updates', 'Home Screen', 'Phone Closed', 'Calls and Voice',
    'Apps', 'Start-up and Power-off', 'Web and Performance', 'System'];
  const aliases = {
    'messages-redesign': 'sms chat texts', 'memory-tuning': 'gc javascript',
    'opener-policy': 'coop coep browser crashes', 'desktop-mode': 'browser viewport',
    'kaiva': 'assistant speech', 'app-switcher': 'multitask task',
  };
  const warnings = {
    'shared-memory': 'Experimental. Removes a security protection for every page.',
    'webgl2': 'Experimental. Overrides the GPU blocklist.',
    'wasm-unsafe-eval': 'Experimental. Allows WebAssembly in apps that normally block it.',
  };

  function searchKeys(f) {
    const words = [f.title, f.id, aliases[f.id] || ''].join(' ').toLowerCase().split(/[^a-z0-9]+/);
    words.push(f.id.replace(/-/g, ''));
    return words.filter(Boolean).map(word => word.replace(/[a-z]/g,
      c => '22233344455566677778889999'[c.charCodeAt(0) - 97]));
  }

  function search(items, query) {
    const exact = [], prefix = [];
    items.forEach(item => {
      if (item.digits.includes(query)) exact.push(item);
      else if (item.digits.some(key => key.startsWith(query))) prefix.push(item);
    });
    return exact.concat(prefix);
  }

  function migrate(ids, items) {
    const names = new Map();
    items.forEach(item => {
      names.set(item.id, item.id);
      if (item.was) item.was.split(/\s+/).forEach(old => names.set(old, item.id));
    });
    return Array.from(new Set(ids.map(id => names.get(id)).filter(Boolean)));
  }

  function dependencies(items, target, on) {
    const seen = new Set([target.id]);
    const changes = [];
    function visit(mod) {
      items.forEach(other => {
        const needs = on ? mod : other;
        const required = on ? other : mod;
        if (!seen.has(other.id) && other.on !== on &&
            (needs.requires || '').split(/\s+/).includes(required.id)) {
          seen.add(other.id);
          changes.push(other);
          visit(other);
        }
      });
    }
    visit(target);
    return changes;
  }

  function sections(features, state) {
    const out = [];
    features.forEach((f) => {
      const s = state.features[f.id];
      if (!s) {
        return;
      }
      let group = out[out.length - 1];
      if (!group || group.name !== f.section) {
        group = { name: f.section, items: [] };
        out.push(group);
      }
      group.items.push(Object.assign({}, f, s));
    });
    let next = shortcuts.length;
    out.forEach(group => {
      const index = shortcuts.indexOf(group.name);
      group.number = index < 0 ? ++next : index + 1;
    });
    return out.sort((a, b) => a.number - b.number);
  }

  function statusText(item) {
    if (item.usable === 'no') {
      return `Can't work on this phone: ${item.reason}`;
    }
    if (item.pending) {
      return item.on ? 'On after a UI restart' : 'Off after a UI restart';
    }
    if (item.usable === 'partly') {
      return `Partly works here: ${item.reason}`;
    }
    return '';
  }

  function installedVersion(version) {
    const m = /^Flipfull (\S+) built /.exec(version || '');
    return m ? m[1] : '';
  }

  function compareVersions(a, b) {
    const parse = (v) => (/^v?\d+(\.\d+)*$/.test(v || '') ? v.replace(/^v/, '').split('.').map(Number) : null);
    const x = parse(a);
    const y = parse(b);
    if (!x || !y) {
      return null;
    }
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) {
        return d < 0 ? -1 : 1;
      }
    }
    return 0;
  }

  function pickUpdate(release, firmware) {
    const assets = release.assets || [];
    const asset = (firmware && assets.find((a) => a.name.endsWith(`-update-${firmware}.zip`))) ||
      assets.find((a) => /^flipfull-.+-update\.zip$/.test(a.name));
    if (!asset) {
      throw new Error(`Release ${release.tag_name} has no flipfull-…-update.zip. Update from a computer instead.`);
    }
    const sha = /^sha256:([0-9a-f]{64})$/.exec(asset.digest || '');
    if (!sha) {
      throw new Error(`GitHub lists no checksum for ${asset.name}. Update from a computer instead.`);
    }
    if (!/^[A-Za-z0-9._-]+$/.test(release.tag_name) || !/^[A-Za-z0-9._-]+$/.test(asset.name)) {
      throw new Error(`Release ${release.tag_name} has a name the phone can't take.`);
    }
    return {
      tag: release.tag_name,
      asset: { name: asset.name, size: asset.size || 0, sha256: sha[1] },
    };
  }

  function changesSince(installed, latest, releases) {
    const tag = /^(v?\d+(?:\.\d+)*)/.exec(installed || '');
    if (tag && compareVersions(tag[1], latest) === -1) {
      return tag[1];
    }
    const older = (releases || [])
      .filter((r) => !r.draft && !r.prerelease && compareVersions(r.tag_name, latest) === -1)
      .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
    return older.length ? older[0].tag_name : '';
  }

  function parseCommits(compare) {
    const commits = (compare && compare.commits) || [];
    const titles = commits.map((c) => ((c.commit && c.commit.message) || '').split('\n')[0].trim())
      .filter(Boolean).reverse();
    const total = Math.max(Number(compare && compare.total_commits) || 0, commits.length);
    return { titles, more: total - commits.length };
  }

  function changesText(since, latest, changes) {
    if (!changes) {
      return '';
    }
    const head = since ? `Changes from ${since} to ${latest}:` : `Changes in ${latest}:`;
    const lines = changes.titles.map((t) => `• ${t}`);
    if (changes.more > 0) {
      lines.push(`…and ${changes.more} more`);
    }
    return [head, ...(lines.length ? lines : ['(none)'])].join('\n');
  }


  function parseUpdate(text) {
    const out = { status: 'none', detail: '', bytes: 0, firmware: '', log: [] };
    text.split('\n').forEach((line) => {
      const f = line.replace(/\r$/, '').split('\t');
      switch (f[0]) {
        case 'update': out.status = f[1]; out.detail = f.slice(2).join('\t'); break;
        case 'bytes': out.bytes = Number(f[1]) || 0; break;
        case 'firmware': out.firmware = f[1] || ''; break;
        case 'log': out.log.push(f.slice(1).join('\t')); break;
      }
    });
    return out;
  }

  exports.FlipfullModel = {
    parseIni, parseState, parseRemovable, removableGroups, appOn, appStatus, parseSet, sections,
    statusText, searchKeys, search, migrate, dependencies, warnings,
    installedVersion, compareVersions, pickUpdate, parseUpdate, changesSince, parseCommits, changesText,
  };
}(globalThis));
