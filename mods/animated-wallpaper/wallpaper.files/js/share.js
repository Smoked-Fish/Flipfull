!function(exports) {
    'use strict';

    // "set-wallpaper" activity
    const Share = {
        DM_WALLPAPER_SETTINGS_KEY: 'dm.wallpaper.image',
        imageBlob: null,
        previewURL: null,
        previewVideo: null,

        serviceWorkerMessageHandler(evt) {
            window.keepSWStateInterval && clearInterval(window.keepSWStateInterval);
            window.keepSWStateInterval = setInterval(() => {
                navigator.serviceWorker.controller &&
                navigator.serviceWorker.controller.postMessage({ isDummy: true });
            }, 300000);

            const { source } = evt.data;
            if ('set-wallpaper' !== source.name) {
                return;
            }
            [this.imageBlob] = source.data.blobs;
            window.api.l10n.once(() => {
                WallpaperProcessor.getMediaType(this.imageBlob).then(type => {
                    WallpaperProcessor.getWallpaperBlobByBlob(this.imageBlob, blob => {
                        this.initSoftKey();
                        const isVideo = type === 'mp4';
                        this.preview(isVideo ? this.imageBlob : blob, isVideo);
                    }, err => this.displayError(err));
                });
            });
        },

        initSoftKey() {
            SoftkeyHelper.init({
                header: { l10nId: 'message' },
                items: [
                    { name: 'Cancel', l10nId: 'cancel', priority: 1,
                        method: this.returnResult.bind(this, false) },
                    { name: 'Set', l10nId: 'set-wallpaper', priority: 3,
                        method: this.setWallpaper.bind(this) }
                ]
            }, this.returnResult.bind(this, false));
        },

        preview(blob, isVideo) {
            this.clearPreview();
            this.previewURL = URL.createObjectURL(blob);
            if (isVideo) {
                const video = document.createElement('video');
                video.muted = true;
                video.loop = true;
                video.autoplay = true;
                this.previewVideo = video;
            }
            this.updatePreview();
        },

        updatePreview(visible = !document.hidden) {
            if (!this.previewURL) {
                return;
            }
            const frame = document.querySelector('#frame');
            const video = this.previewVideo;
            if (!video) {
                frame.style.backgroundImage = visible ? `url(${this.previewURL})` : '';
            } else if (visible) {
                video.src = this.previewURL;
                frame.appendChild(video);
            } else {
                video.pause();
                video.removeAttribute('src');
                video.load();
                video.remove();
            }
        },

        clearPreview() {
            if (this.previewURL) {
                this.updatePreview(false);
                URL.revokeObjectURL(this.previewURL);
                this.previewURL = null;
                this.previewVideo = null;
            }
        },

        showToaster(l10nId) {
            Toaster.showToast({ messageL10nId: l10nId });
        },

        displayError(l10nId) {
            this.showToaster(l10nId);
            this.returnResult(true);
        },

        setWallpaper() {
            SettingsObserver.getValue(this.DM_WALLPAPER_SETTINGS_KEY).then(disabled => {
                if (disabled) {
                    this.showDialog();
                    return;
                }
                WallpaperProcessor.setWallpaperByBlob(this.imageBlob, () => {
                    this.showToaster('kai-wallpaper-set');
                    this.returnResult(false);
                }, err => this.displayError(err));
            });
        },

        showDialog() {
            const dialog = new ConfirmDialogHelper({
                title: { id: 'dialog-title-action-disabled', args: {} },
                body: { id: 'dialog-body-action-disabled', args: {} },
                accept: {
                    l10nId: 'dialog-button-ok',
                    priority: 2,
                    callback: this.returnResult.bind(this, false)
                }
            });
            dialog.show(document.getElementById('app-dialog'));
        },

        returnResult(isError, result) {
            clearInterval(window.keepSWStateInterval);
            this.clearPreview();
            navigator.serviceWorker.controller.postMessage({
                isError,
                activityResult: result
            });
            window.close();
        }
    };

    window.onload = () => {
        window.libSession.initService(['settingsService', 'devicecapabilityService']);
        navigator.serviceWorker.addEventListener('message',
            Share.serviceWorkerMessageHandler.bind(Share));
    };

    exports.Share = Share;
    document.addEventListener('visibilitychange', () => Share.updatePreview());
}(window);
