'use strict';
define(function(require) {
    const SettingsPanel = require('modules/settings_panel');

    return function createHomeScreenPanel() {
        return SettingsPanel({
            onInit: function onInit(panel) {
                panel.querySelector('#home-screen-shortcuts').classList.toggle('hidden',
                    !(window.FlipfullFeatures && FlipfullFeatures['home-shortcuts']));
                panel.querySelector('#home-screen-side-menu').classList.toggle('hidden',
                    !(window.FlipfullFeatures && FlipfullFeatures['launcher-side-menu']));
                panel.querySelector('#home-screen-app-switcher').classList.toggle('hidden',
                    !(window.FlipfullFeatures && FlipfullFeatures['app-switcher']));
            }
        });
    };
});
