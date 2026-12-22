# Flipfull

Mods for the TCL Flip 4 5G (T440W, KaiOS 4.0). Each one is turned on and off
in the Flipfull app on the phone. Each mod is a folder in `mods/`, which also
explains how to write one (`mods/README.md`).

Needs a rooted phone done through the ota root patch [found here](https://smoked-fish.github.io/flip4-ota-patches/)

## Install

Get `flipfull-<version>.zip` from Releases, unzip it, plug in the phone and run
`install.bat` (Windows) or `sh install.sh`. Updates can be installed from the
app: Options > Check for updates.

From the repo (Python 3.10 or newer):

    python flip4.py show [MOD]
    python flip4.py install
    python flip4.py release

## Where things are

| Folder                             |                                                                                                                           |
|------------------------------------|---------------------------------------------------------------------------------------------------------------------------|
| `mods/`                            | every mod and its patches to the stock apps, files, boot scripts, prefs                                                   |
| `src/stock-apps/<firmware>/<app>/` | the stock apps the patches are made to, per firmware                                                                      |
| `src/apps/<name>/`                 | Flipfull's own apps (the Flipfull app, the modified KaiVA, the GBA app)                                                   |
| `src/build/`                       | the build: reads `mods/`, writes the overlays and `userinit/`                                                             |
| `src/daemons/`                     | the Rust services that run under api-daemon                                                                               |
| `src/native/`                      | small native tools (keystate, the FM RDS hooks)                                                                           |
| `userinit/`                        | what goes on the phone, in /data/local/userinit; the build adds `features.ini`, `steps/`, `etc/`, `overlays/` and `apps/` |

## If the phone doesn't start

If two boots in a row don't finish (the phone reboots or hangs before it has
started), the next boot turns Flipfull off and `python flip4.py status` says why.
Turn Flipfull back on with

    python flip4.py resume --reboot

or `adb shell rm /data/local/userinit/disable /data/local/userinit/disabled-by-crashloop`.
`adb shell touch /data/local/userinit/disable` turns it off by hand.

Without a computer: hold * and # while the phone is bootting and keep holding until the
start-up animation shows. This is the manual keycombo to disable Flipfull, the next boot is normal again.


<!-- FEATURES:START -->
## Features

### Privacy and Updates

| Feature | About |
|---|---|
| **Block System Updates** | On a rooted device, the updates will fail. This blocks TCL's and KaiOS's update servers and stops the phone's update checks. |
| **Block KaiAds** | Blocks apps request for ads from KaiAds. The ad servers are blocked and the ads SDK is replaced with a stub. |
| **Block Usage Reports** | KaiOS's event logger, api-daemon app usage reports, Mozilla's telemetry, and the servers KaiOS and TCL send reports to are blocked. |
| **Block Known Trackers** | The browser and apps block known trackers, with Mozilla's lists that are already on the phone |
| **Mozilla Push Server** | Sets the push server to Mozilla's (wss://push.services.mozilla.com/), for apps that use web push, at Cyans request for the Telekram app. |

### Home Screen

| Feature | About |
|---|---|
| **Home Screen Shortcuts** | Settings > Personalization > Home Screen Settings > Shortcuts picks an app for each arrow key, and an app or Voicemail for holding 0-9 in the dialer. Voicemail starts on 1. |
| **Side Menu Options** | Settings > Personalization > Home Screen Settings > Side Menu: turn the side menu off, hide it until Left opens it, and pick up to 8 apps for it. Places 1-5 start as the stock side menu's apps. Off or hidden, the clock and carrier name are centered. |
| **No App Folders** | Games and utilities are listed with the other apps instead of in two folders. Turn it off to get the folders back. |
| **Animated Wallpapers** | In Settings > Display > Wallpaper, choose Gallery for GIFs, Video for MP4s or File Manager for WebP. Animations stop when hidden. |
| **Seconds on the Clock** | The home screen clock shows the seconds next to the minutes. just below the AM/PM. |
| **Carrier Name: Metro** | Rename 'Metro by T-Mobile' to just Metro on the homescreen. |

### Phone Closed

| Feature | About |
|---|---|
| **Outer Screen Alarms** | The outer screen shows your next alarm under the clock. Known bug where if you have a notification it will display over the alarm. |
| **Outer Screen Album Cover** | While Music plays, the outer screen shows the song's album cover behind the clock, with a bar for how far into the song you are. |
| **Outer Screen Timeout** | Settings > Display > Sub-screen timeout: You can decide how long the sub-screen timeout is now, just like the main screen. |
| **Skip Tracks On a Closed Phone** | Holding Volume up or down will let you skip forward or back in a playlist while music is playing. |
| **Change Volume On a Closed Phone** | Volume keys will when the phone is closed and there is music playing. |
| **Music Pause On a Closed Phone** | With the phone closed and the outer screen lit, the quickdial button will pause an unpause music. You can wake the screen up by pressing the quickdial or volume keys once. |

### Calls and Voice

| Feature | About |
|---|---|
| **KaiVA (Voice Assistant)** | Installs a modified KaiVA app that can work without internet once you download a speech model in KaiVA's Settings. Adds some other misc features too in the settings. |
| **Call Recording** | Settings > Call Settings > Call Recording: record both sides of a phone call. Recordings are .m4a files in the callrecording folder. May be a slight delay at the start of the call before recording starts. Recording laws differ, some places require everyone on the call to agree. |

### Apps

| Feature | About |
|---|---|
| **OStore (App Store)** | Installs OStore, a custom app store that can also sideload. Needs the internet when you turn it on. |
| **GBA Emulator** | Installs a remote service and an app that will run mGBA's libretro core |
| **Messages Redesign** | A denser Messages app: you can see more texts at once, has a dark theme, and settings for text size, accent color, spacing, message style and times. They are at the top of Messages > Options > Settings. |
| **Camera Rework** | Adds a smooth viewfinder mode that stays at 24 frames a second in the dark instead of auto mode dropping to 10fps. Photos in under a second, color looks, exposure, white balance, 16:9 and square photos, and 1080p or 720p video at 30 or 24 fps that can be paused. |
| **Music App Without Ads** | No banner or radio ads in the Music app. |
| **Video App Without Ads** | Remove YouTube suggestions and ads from the Video app. |
| **FM Radio RDS Support** | The phone supports RDS but TCL forgot to enable it and displays it in the radio app. |

### Start-up and Power-off

| Feature | About |
|---|---|
| **Custom Startup/Shutdown Media** | Put any of these files in the a folder called boot in your phone's storage: bootanimation.zip (main screen), bootanimation_external.zip (outer screen), poweron-sound.wav (startup sound), initlogo.png (startup logo), or carrier_power_off.mp4 (shutdown video and sound). Use a short silent WAV for silent startup. |
| **Faster Boot** | Makes the phone boot up 15 seconds faster, fixes an issue causing the phone would wait 15 seconds for a service that doesn't run until the phone is booted. |

### Web and Performance

| Feature | About |
|---|---|
| **Desktop Mode** | In the browser, you can set any site to desktop mode by going to Options > Enter desktop mode. This will show you the desktop version of the site. |
| **Responsive Cursor** | Experimental. Tap a direction to move the pointer as soon as you press. Hold to pick up speed and release to stop. Scrolling mode and text selection keep their usual controls. |
| **WebGL 2** | Websites and apps can use WebGL 2. Gecko's GPU blocklist turns it off on this phone, even though the GPU supports OpenGL ES 3.2. |
| **Enable Shared Memory** | Apps and websites get SharedArrayBuffer, Atomics and WebAssembly threads, and full-precision timers instead of 1 millisecond ones. If you do not need this, do not enable it. |
| **WebAssembly Fix** | The Firefox 123 update blocked WebAssembly in apps by default. This adds 'wasm-unsafe-eval' to the CSP so WebAssembly works again. (gecko-b2g issue #66) |
| **Website Crash Fix** | Lets the browser switch processes for sites that need cross-origin isolation. |
| **Smoother apps** | Gives JavaScript garbage collection a 10 ms slice budget and a 4 MiB allocation floor. This reduced long frame gaps in my testing. |
| **Disable Wi-Fi Logging** | cnss_diag is a Wi-Fi log sink, it only drains the battery, nothing uses it. |

### System

| Feature | About |
|---|---|
| **App Switcher** | Press the Favorite contacts button to switch apps, or hold it to go home without exiting the app. This replaces the favorites button functionality. Settings > Personalization > Home Screen Settings > App Switcher has more customization options. |
| **Network SIM Details** | Settings shows the preferred network type (5G, LTE, 3G) in the SIM's details |
| **No Battery Full Notification** | The phone no longer posts a Battery Full notification when it finishes charging. Mostly just because I found it annoying. |
| **Custom Google Client** | Google blocks KaiOS's own sign-in, my workaround for now is to add a custom client: see Options > Google sign-in client. Accounts added with it stop syncing if you turn this off. |

<!-- FEATURES:END -->
