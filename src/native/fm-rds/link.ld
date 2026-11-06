/* Addresses in the T440W's /system/b2g/libxul.so (md5 1a68b9251f51eb31e0e7ab36e3451d3e).
 * Linked at libxul's own addresses so the calls between them stay right at any load address. */

/* Hal.cpp's sFMRadioRDSObservers, in .bss */
rds_observers = 0x5c29f9c;

ASSERT(SIZEOF(.text.ps) <= 0x2644db4 - 0x2644d24, "ps_hook is too big")
ASSERT(SIZEOF(.text.rt) <= 0x2644eb4 - 0x2644de4, "rt_hook is too big")

SECTIONS
{
    /* fm_af_list_update_cb up to fm_disabled_cb: 9 log-only callback stubs, 144 bytes */
    .text.ps 0x2644d24 : { *(.text.ps) }
    /* fm_ssbi_peek_rsp_cb up to fm_enable_slimbus_cb: 13 more, 208 bytes */
    .text.rt 0x2644de4 : { *(.text.rt) }
    /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment) }
}
