# Mods

Every Flipfull feature is a mod: one folder here with everything it needs, unless it is a remote service. The build
(`python flip4.py build`) reads them all compiles all the changes for the phone, where they can be toggled on or off by
Flipfull app.

    python flip4.py show                every mod, and what it changes
    python flip4.py show clock-seconds  each change clock-seconds makes, as a diff against the stock app
    python flip4.py build               the overlays, apps and userinit/ files from the mods
    python flip4.py docs                README.md's feature list, from each mod's title and about
    python flip4.py install --restart   self explanatory, install also builds

## WHAT IS IN A MOD FOLDER???

A mod doesn't say where its files go, the build process will infer each file by its name. There's a fixed
set of names, and the build fails on any other file in a mod's folder, so a misspelt name can't be
silently left out. Only `mod.ini` is required, a mod has whichever of the rest it needs.

| File in `mods/<mod>/` | The build puts it in                                                                                                | What the phone does with it while the mod is on                                      |
|-----------------------|---------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------|
| `mod.ini`             | `userinit/features.ini` (one section per mod)                                                                       | the Flipfull app lists the mod with its title and switch                             |
| `<app>.patch`         | applied to `src/stock-apps/<firmware>/<app>/application.zip` → `userinit/overlays/<app>/<firmware>/application.zip` | mounts that patched copy over the stock `<app>` app at boot                          |
| `<app>.files/`        | added to that same patched copy, at the same paths                                                                  | (part of the patched app)                                                            |
| `<app>.py`            | used by `<app>.patch`'s `rewrite:` edits, while building                                                            | (nothing: it's not copied)                                                           |
| `post-fs-data.sh`     | `userinit/steps/post-fs-data/<mod>.sh`                                                                              | runs it early in each boot, before the UI starts, and when the mod is switched on    |
| `boot-completed.sh`   | `userinit/steps/boot-completed/<mod>.sh`                                                                            | runs it at each boot once the phone has started                                      |
| `prefs.js`            | `userinit/etc/prefs.d/<mod>.js`                                                                                     | puts its `user_pref(...)` lines in Flipfull's block of the Gecko profile's `user.js` |
| `autoconfig.js`       | `userinit/etc/autoconfig.d/<mod>.js`                                                                                | joins it into the autoconfig file Gecko runs at startup                              |
| `blocked.hosts`       | `userinit/etc/hosts.d/<mod>.hosts`                                                                                  | joins the on mods' lists into one hosts file, mounted over `/system/etc/hosts`       |
| `etc/`                | `userinit/etc/<mod>/`                                                                                               | nothing by itself: its scripts read the files as `$USERINIT/etc/<mod>/...`           |

`<app>` is a stock app's folder name in `src/stock-apps/<firmware>/`: `system`, `launcher`,
`settings`, `sms`, `music`, `fm`, etc. So `system.patch` changes the system app because it's called
`system.patch`.

`flip4.py install` copies `userinit/` to `/data/local/userinit/` on the phone. The build also writes
the mod's needs into `features.ini` from the same names (`overlays = system`, `prefs = <mod>`,
`hosts = <mod>`, etc.), and Flipfull's scripts in `userinit/needs/` act on those needs.

For example, `mods/block-telemetry/` has:

    mod.ini            -> "Block Usage Reports" in the app, off on a new install
    system.patch       -> a change in the system app's dist/app.bundle.js, that adds an {{on}} check and doesn't start
                          KaiOS's event logger
    post-fs-data.sh    -> userinit/steps/post-fs-data/block-telemetry.sh: turns off api-daemon's
                          telemetry in its config.toml
    prefs.js           -> userinit/etc/prefs.d/block-telemetry.js: Mozilla telemetry prefs off
    blocked.hosts      -> userinit/etc/hosts.d/block-telemetry.hosts: KaiOS's report servers blocked

`python flip4.py show <mod>` prints this for any mod, after the diff of each change it makes.

`mods/sections.txt` lists every mod in the order the app shows them, under their section
headings. `mods/_common/` holds changes that several mods share (Flipfull's script in the system
app, the Home Screen Settings page) it has no switch and is always built in.

### mod.ini

    title = Seconds on the Clock
    about = The home screen clock shows the seconds next to the minutes. just below the AM/PM.
    default = off

| Key              |                                                                                            |
|------------------|--------------------------------------------------------------------------------------------|
| `title`, `about` | what the app shows                                                                         |
| `default`        | `on` or `off` on a new install                                                             |
| `requires`       | mods that are turned on with this one                                                      |
| `ask-off`        | a question the app asks before turning the mod off                                         |
| `dev`            | `yes`: left out of releases                                                                |
| `apps`           | Flipfull's own apps (`src/apps/<name>/`) installed while it's on                           |
| `services`       | `userinit/services/<name>/` run while it's on                                              |
| `overlays`       | stock apps it needs overlaid without changing them itself (it uses `_common`'s code there) |

The rest is worked out from the folder: a mod that has `launcher.patch` or `launcher.files/` needs
the launcher overlay, one with `prefs.js` sets prefs, and so on.

## How changes to stock apps work

For each stock app any mod changes, the build makes one copy (an overlay) with every mod's changes,
and the phone mounts it over the stock app while any of those mods is on.
So a change is in the app whether its mod is on or not, and checks at run time: `{{on}}` in a patch becomes
`!!(window.FlipfullFeatures&&FlipfullFeatures["<mod>"])`, true while the mod is on. Flipfull writes
`window.FlipfullFeatures` on the phone, and the overlay's pages load it before their own scripts.

Patches are made in order: `_common`'s first, then the mods in `sections.txt` order. A patch only
applies if its text is found exactly once, so a stock app that changes makes the build fail
with the patch's file and line, instead of making a broken app.

## .patch files

A patch file is a list of edits. `in FILE` says which file in the app they change; a `## title`
says what the edits under it do (`flip4.py show` and build errors use it). Lines starting with
`#` are comments.

      in dist/app.bundle.js

      ## Tick every second instead of every minute
      after:  this.timer=setTimeout(function(){e.start()},
      before: 1e3*(60-t.getSeconds()))
      insert: {{on}}?1020-t.getMilliseconds():

      ## Keep the seconds in the clock's state
      replace: m2:d[1],ampm:c})
      with:    m2:d[1],ampm:c,flipfullSeconds:("0"+e.getSeconds()).slice(-2)})

### Edits

| Edit                                       |                                                                                                                                                                 |
|--------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `replace:` OLD `with:` NEW                 | OLD appears once in the file and becomes NEW                                                                                                                    |
| `after:` A `insert:` NEW                   | NEW goes right after A, which appears once                                                                                                                      |
| `before:` B `insert:` NEW                  | NEW goes right before B                                                                                                                                         |
| `after:` A `before:` B `insert:` NEW       | NEW goes between A and B, which appear together once                                                                                                            |
| `remove:` OLD                              | OLD appears once and is taken out                                                                                                                               |
| `diff:`                                    | whole lines, like a diff: lines starting with a space stay, `-` lines go, `+` lines come. The lines that stay and go must appear once, from the start of a line |
| `append:` / `prepend:`                     | lines added at the end / start of the file                                                                                                                      |
| `rewrite: NAME`                            | the function NAME(text) in the mod's `<app>.py` returns the new text                                                                                            |
| `splice from:` A `up to:` B `with file:` F | the text from A up to B becomes the file F in the mod's folder                                                                                                  |
| `leave out:`                               | stock files (globs, one per line) left out of the app                                                                                                           |

`in` can name several files (`in index.html, index_open.html`) or a glob (`in locales-obj/*.json`),
the edits are made to each.

### Text

After `replace:`, `with:`, `after:`, `before:`, `insert:` and `remove:`, the text is either on the
same line (without the spaces around it), or on the lines under it, indented by at least 4
spaces. Those lines are **joined with nothing between them** and without the spaces at their
ends, so minified code can be broken up and indented where it reads best:

    with:
        {{on}}
        ?p.default.createElement("div",{className:"flipfull-clock-side"},
            p.default.createElement("div",{className:"clock-ampm"},this.state.ampm),
            p.default.createElement("div",{className:"flipfull-clock-seconds"},this.state.flipfullSeconds))
        :p.default.createElement("div",{className:"clock-ampm"},this.state.ampm)

is one line of code. Break lines only where there's no space in the code.

`append:` and `prepend:` keep their lines as they are, each ending with a newline (the first 4
spaces of indentation are the block's, the rest is kept). A blank line at the start adds an empty
line. In `diff:`, the first character of each line is the marker, and the rest is the line.

In new text, `{{on}}` is the check that this mod is on, and `{{on:ID}}` that the mod ID is on.

### Rewrites

For a change that a patch can't say well, name a function in the mod's `<app>.py`:

    in style/main.css
    rewrite: music_css

    # In music-no-mods
    def music_css(text):
        return remove_css_rules(text, "banner-ad", lambda n: n >= 3, "expected the banner styles")



`src/build/edits.py` has the helpers (`replace_exact`, `remove_exact`, `cut`, `remove_span`,
`remove_if_block`, `remove_css_rules`). Each fails the build if the text isn't there exactly as
expected. Raise `build.edits.PatchError` for the same.

## Scripts, prefs and hosts

`post-fs-data.sh` and `boot-completed.sh` are sourced by `userinit/needs/step.sh` with
`userinit/lib/common.sh` loaded, so they can use its helpers: `log`, `bind_over SRC DST...`
(bind-mounts a file over phone files, undone when the mod is turned off), `edit_file FILE SED`
(a sed-edited copy mounted over FILE), `edit_api_config SED` (the same for the web server's
config.toml and the stock one it is copied from), `stop_service NAME`, `$USERINIT`, `$STATE` and
more. On the phone they are `userinit/steps/<stage>/<mod>.sh`, and their files are in
`$USERINIT/etc/<mod>/`.

`prefs.js` is a list of `user_pref("name", value);` lines. Flipfull keeps them in a managed block
of the Gecko profile's user.js. `blocked.hosts` lines are added to the phone's /etc/hosts.


Switching a mod with a script or prefs waits for the phone's UI to restart, unless the file's first
line says otherwise:

- `# shows: boot` in a script whose change only shows as the phone starts (the boot animation):
  switching the mod waits for nothing, and it shows at the next start.
- `// shows: reload` in a `prefs.js` whose prefs Gecko takes while it runs: the UI restart only
  reloads the system app, when nothing else waits for a full one.

## A new mod

1. Make `mods/<id>/` with a `mod.ini`, and add `<id>` to `mods/sections.txt`.
2. Find the code to change in the stock app: unzip `src/stock-apps/<firmware>/<app>/application.zip`.
3. Write `<app>.patch`, using `{{on}}` so the change only acts while the mod is on.
4. `python flip4.py show <id>` to see the change against the stock app, `python flip4.py build` to
   check that every edit applies to every firmware, and `python flip4.py install --restart`.
