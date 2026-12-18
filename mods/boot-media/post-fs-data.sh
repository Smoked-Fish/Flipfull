# shows: boot
if src=$(boot_media bootanimation.zip); then
    label_system_file "$src"
    bind_over "$src" /system/media/bootanimation.zip /system/media/bootanimation_metro.zip \
        /system/media/bootanimation_tcl.zip
fi

if src=$(boot_media bootanimation_external.zip); then
    label_system_file "$src"
    bind_over "$src" /system/media/bootanimation_external.zip /system/media/bootanimation_external_mpcs.zip \
        /system/media/bootanimation_external_tcl.zip
fi

if src=$(boot_media poweron-sound.wav); then
    label_system_file "$src"
    bind_over "$src" /system/media/poweron-sound.wav /system/media/poweron-sound_metro.wav \
        /system/media/poweron-sound_tcl.ogg /system/media/poweron-sound.ogg
fi
