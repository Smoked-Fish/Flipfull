"""keys, volume, notifications, updates, sign-in, and the outer screen"""

from ..edits import Overlay, Patch, append, insert_after, insert_before
from ..snippets import is_feature_on, script

BUNDLE = "dist/app.bundle.js"
REMOTE_BUNDLE = "remote/dist/app.bundle.js"
BUTTONS_JS = "js/hardware_buttons.js"

SYSTEM_SCRIPTS = script("js/live_wallpaper.js") + script("js/flipfull_system.js")
TASKS_SCRIPT = script("js/flipfull_tasks.js")
SCRIPTS = [
    insert_after("index.html", script("js/external_screen_manager.js"), SYSTEM_SCRIPTS + TASKS_SCRIPT),
    insert_after("index_remote.html", script("remote/dist/app.bundle.js"), SYSTEM_SCRIPTS),
]

GOOGLE_CLIENT = """
window.FlipfullGoogleClient = (function(google) {
  const FILE = '/data/local/userinit/config/google-client.json';
  const stock = { client_id: google.client_id, client_secret: google.client_secret };
  let own = null;
  ['client_id', 'client_secret'].forEach(key => Object.defineProperty(google, key, {
    get: () => (own || stock)[key],
    enumerable: true
  }));
  function load() {
    if (!(window.FlipfullFeatures && window.FlipfullFeatures['google-accounts'])) {
      own = null;
      return Promise.resolve();
    }
    return IOUtils.readJSON(FILE).then(json => {
      own = { client_id: json.web.client_id, client_secret: json.web.client_secret };
    }, () => {
      own = null;
    });
  }
  load();
  return { load };
}(Oauth2Config.google));
"""
GOOGLE_ACCOUNTS = [
    append("js/account_manager/oauth2_config.js", GOOGLE_CLIENT),
    insert_before("js/account_manager/google_authenticator.js",
                  "    const codeChallenge = await getChallenge();\n",
                  "    await FlipfullGoogleClient.load();\n"),
]

EVENT_LOGGER_START = (
    'SettingsObserver.observe("metrics.type",null,function e(t){if("jio"===t)'
    'LazyLoader.load(["../js/app_usage_data.js","../js/app_usage_metrics.js","../js/telemetry.js"],'
    '()=>{window.appUsageMetrics=new AppUsageMetrics,window.appUsageMetrics.start(),new Ps,'
    'window.isJioApplication=!0});else{const e=new Cs;e.start(),window.evlm=e}'
    'SettingsObserver.unobserve("metrics.type",e)});')
BLOCK_TELEMETRY = [
    insert_before(BUNDLE, EVENT_LOGGER_START, is_feature_on("block-telemetry") + "||"),
]

BLOCK_UPDATES = [
    Patch("js/fota/fotaJs_Loader.js",
          "\nfotaLoader.init();\n",
          "\n" + is_feature_on("block-updates") + "||fotaLoader.init();\n"),
]

HARDWARE_BUTTONS = [
    # track-skip
    Patch(BUTTONS_JS,
          '.prototype.repeat=function(){this.repeating=!0,this.repeatCount++,',
          '.prototype.repeat=function(){if(!this.repeating&&window.FlipfullMedia&&'
          'window.FlipfullMedia.hold(this.direction))return void(this.repeating=!0);'
          'this.repeating=!0,this.repeatCount++,'),
    # volume-keys
    Patch(BUTTONS_JS,
          'turnscreenOnHandle=function(e){this.browserKeyEventManager.screenOff()&&('
          '"qd-call-button-press"!==this.browserKeyEventManager.getButtonEventType(e)&&(',
          'turnscreenOnHandle=function(e){(this.flipfullScreenWasOff=this.browserKeyEventManager.screenOff())&&('
          '"qd-call-button-press"!==this.browserKeyEventManager.getButtonEventType(e)&&'
          '!(window.FlipfullMedia&&FlipfullMedia.passKey(e))&&('),
    Patch(BUTTONS_JS,
          'if(this.qdProcess(e,s),this.browserKeyEventManager.screenOff())return',
          'if(this.qdProcess(e,s),this.browserKeyEventManager.screenOff()&&'
          '!(window.FlipfullMedia&&FlipfullMedia.passKey(e)))return'),
    # play-pause-button
    Patch(BUTTONS_JS,
          'if(clearTimeout(this.qdTimer),this.qdCount++,this.qdTimer=setTimeout(()=>{var e;',
          'if(clearTimeout(this.qdTimer),this.qdCount++||window.FlipfullMedia&&'
          'FlipfullMedia.quickPress(this.flipfullScreenWasOff,this._isCalling),'
          'this.qdTimer=setTimeout(()=>{var e;window.FlipfullMedia&&FlipfullMedia.quickPresses(this.qdCount);'),
    # gba: favorite contacts and messages keys are game buttons in the gba app
    Patch(BUTTONS_JS,
          'case"favoritecontacts-button-release":var s=Service.query("getTopMostWindow").manifestUrl;'
          'if(-1<s.indexOf("mmitest")||',
          'case"favoritecontacts-button-release":var s=Service.query("getTopMostWindow").manifestUrl;'
          'if(-1<s.indexOf("mmitest")||-1<s.indexOf("retro.localhost")||'),
    Patch(BUTTONS_JS,
          'else if(this.hardwareButtons.shouldLaunchApp()){var s=Service.query("getTopMostWindow").manifestUrl;'
          'if(s&&(-1<s.indexOf("sms.localhost")||',
          'else if(this.hardwareButtons.shouldLaunchApp()){var s=Service.query("getTopMostWindow").manifestUrl;'
          'if(s&&(-1<s.indexOf("retro.localhost")||-1<s.indexOf("sms.localhost")||'),
    Patch(BUTTONS_JS,
          'case"sms-button-release":if(this.hardwareButtons.shouldLaunchApp()){',
          'case"sms-button-release":if(-1===(Service.query("getTopMostWindow").manifestUrl||"")'
          '.indexOf("retro.localhost")&&this.hardwareButtons.shouldLaunchApp()){'),
]

APP_SWITCHER = [
    # above the apps, so they can't take focus while it's up
    insert_before("js/hierarchy_manager.js", "      'AppWindowManager'\n", "      'FlipfullTasks',\n"),
]

NO_BATTERY_FULL = [
    insert_after("js/battery_overlay.js",
                 "    shouldNotifyBatteryFull: function() {\n",
                 "      if (" + is_feature_on("no-battery-full") + ") {\n"
                                                                   "        return false;\n"
                                                                   "      }\n"),
]

OUTER_SCREEN_TIMEOUT = [
    Patch(REMOTE_BUNDLE,
          ',this._timerID=window.setTimeout(function(){!t.state.lidOpen&&t.attentionScreen.state.show',
          ',this._timerID=null,window.FlipfullOuterScreen&&FlipfullOuterScreen.stayOn()||'
          '(this._timerID=window.setTimeout(function(){!t.state.lidOpen&&t.attentionScreen.state.show'),
    Patch(REMOTE_BUNDLE,
          't._timerID=null},this.state.timeout)}},{key:"setOffTimeout"',
          't._timerID=null},window.FlipfullOuterScreen?FlipfullOuterScreen.dimAfter(this.state.timeout,'
          'this.props.timeout):this.state.timeout))}},{key:"setOffTimeout"'),
]

BOOT_LOGO_FILES = '["file:///data/media/boot/initlogo.png","file:///data/local/userinit/media/initlogo.png"]'
BOOT_LOGO = [
    Patch("js/init_logo_handler.js",
          'InitLogoHandler.init(new LogoLoader(CustomLogoPath.poweron))',
          '(function t(f,d){if(!f.length||!' + is_feature_on("boot-logo") + ')return d();'
                                                                            'let i=new Image;i.onload=()=>{CustomLogoPath.oslogo.image=i.src;d()};'
                                                                            'i.onerror=()=>t(f.slice(1),d);i.src=f[0]})(' + BOOT_LOGO_FILES
          + ',()=>InitLogoHandler.init(new LogoLoader(CustomLogoPath.poweron)))'),
]

POWER_OFF_FILES = '["file:///data/media/boot/carrier_power_off.mp4","file:///data/local/userinit/media/carrier_power_off.mp4"]'
POWER_OFF_ANIMATION = [
    insert_after("js/init_logo_handler.js",
                 'CustomLogoPath.init(function(){',
                 '(function t(f){if(!f.length||!' + is_feature_on("power-off-animation") + ')return;'
                                                                                           'let v=document.createElement("video");v.preload="metadata";'
                                                                                           'v.onloadedmetadata=()=>{CustomLogoPath.poweroff.video=f[0];v.removeAttribute("src");v.load()};'
                                                                                           'v.onerror=()=>t(f.slice(1));v.src=f[0]})(' + POWER_OFF_FILES + ');'),
]

OVERLAY = Overlay(shows="ui", edits=[
    *SCRIPTS,
    *GOOGLE_ACCOUNTS,
    *BLOCK_TELEMETRY,
    *BLOCK_UPDATES,
    *HARDWARE_BUTTONS,
    *APP_SWITCHER,
    *NO_BATTERY_FULL,
    *OUTER_SCREEN_TIMEOUT,
    *BOOT_LOGO,
    *POWER_OFF_ANIMATION,
])
