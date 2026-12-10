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
