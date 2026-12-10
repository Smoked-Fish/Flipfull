/* TCL's libxul (gecko-b2g hal/gonk/qti_fm/GonkFMRadio.cpp) gets the station name and radio text
 * from Qualcomm's fm_helium.so in fm_ps_update_cb and fm_rt_update_cb, which only log.
 *
 * The buffers are laid out by fm_helium.so's hci_ev_program_service / hci_ev_radio_text:
 *   [0] PS: number of 8-character names, RT: text length
 *   [1] program type   [2] PI high byte   [3] PI low byte   [4] RT: text A/B flag (unused:
 *   Gecko reads the A/B flag from a program type bit)
 *   [5...] the text
 */

typedef unsigned char u8;
typedef unsigned short u16;

// hal::FMRadioRDSGroup
struct group { u16 a, b, c, d; };

// hal::Observer<FMRadioRDSGroup>
typedef void (*notify_fn)(void *observer, const struct group *g);
struct observer { notify_fn *vtable; };

// hal::ObserverList<FMRadioRDSGroup>
struct observers { void *iterators; unsigned *header; };

/* Hal.cpp's sFMRadioRDSObservers, an address in libxul (link.ld) */
extern struct observers *rds_observers __attribute__((visibility("hidden")));

static inline u16 pair(u8 hi, u8 lo) { return (u16)(hi << 8 | lo); }

// hal::NotifyFMRadioRDSGroup
__attribute__((section(".text.ps"), noinline))
static void deliver(const struct group *g)
{
    struct observers *list = rds_observers;
    if (!list) return;
    unsigned *header = list->header;
    for (unsigned i = 0; i < header[0]; i++) {
        struct observer *o = (struct observer *)header[2 + i];
        o->vtable[2](o, g);
    }
}

__attribute__((section(".text.ps")))
void ps_hook(const u8 *ps)
{
    if (!ps || !(ps[0] & 0x0f)) return;
    struct group g;
    g.a = pair(ps[2], ps[3]);
    g.c = 0;
    // group 0A
    for (int i = 0; i < 4; i++) {
        g.b = (u16)((ps[1] & 0x1f) << 5 | i);
        g.d = pair(ps[5 + 2 * i], ps[6 + 2 * i]);
        deliver(&g);
    }
}

// the text from 0 to len
static inline u8 rt_char(const u8 *rt, int len, int i) { return i < len ? rt[5 + i] : 0x0d; } /* CR */

__attribute__((section(".text.rt")))
void rt_hook(const u8 *rt)
{
    if (!rt) return;
    int len = rt[0] > 64 ? 64 : rt[0];
    struct group g;
    g.a = pair(rt[2], rt[3]);
    // group 2A
    int segs = len < 64 ? len / 4 + 1 : 16;
    for (int s = 0; s < segs; s++) {
        int i = s * 4;
        g.b = (u16)(4 << 11 | (rt[1] & 0x1f) << 5 | s);
        g.c = pair(rt_char(rt, len, i), rt_char(rt, len, i + 1));
        g.d = pair(rt_char(rt, len, i + 2), rt_char(rt, len, i + 3));
        deliver(&g);
    }
}
