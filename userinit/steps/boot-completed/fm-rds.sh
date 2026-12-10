# edit b2g's libxul in memory, todo might be a dumb way to do it, but it works
# EnableRDS turns RDS on in the chip without waiting for the chip to say a station has RDS, which it can't say until RDS is on
# the station name and radio text callbacks hand the text to Gecko's RDS parser

XUL=/system/b2g/libxul.so

# addresses in libxul (src/native/fm-rds/link.ld), only fm_callbacks moved in 7AC9
SCAN_NEXT=$((0x2644ccd)) # fm_scan_next_cb, which only logs: the replaced stubs' callbacks go here
PS_AT=$((0x2644d24))     # where ps.bin goes, 144 bytes of stubs
RT_AT=$((0x2644de4))     # where rt.bin goes, 208 bytes of stubs
GATE=$((0x2645616))      # EnableRDS's "beq" when the chip hasn't said there's RDS
# fm_callbacks entries of the stubs that ps.bin and rt.bin go over
OVER="8 9 10 11 12 13 15 16 21 18 19 20 22 23 24 25 26 27 28 29 30 31"

# sets TABLE (fm_callbacks, 4 bytes an entry) and HOOKS for the libxul it was made for
xul_stock() {
    _key=$(stat -c '%i:%s:%Y' "$XUL") || return 1
    _sum=
    [ -f "$STATE/fm-rds.md5" ] && read -r _k _sum < "$STATE/fm-rds.md5" && [ "$_k" = "$_key" ] || _sum=
    if [ -z "$_sum" ]; then
        _sum=$(md5sum "$XUL" | cut -d' ' -f1)
        mkdir -p "$STATE" && echo "$_key $_sum" > "$STATE/fm-rds.md5"
    fi
    case $_sum in
        1a68b9251f51eb31e0e7ab36e3451d3e) TABLE=$((0x5bdd040)) HOOKS=$USERINIT/etc/fm-rds/7AC0 ;;
        fa2fdc0b295a330591da6a315df1ec28) TABLE=$((0x5bdd0c0)) HOOKS=$USERINIT/etc/fm-rds/7AC9 ;;
        *) return 1 ;;
    esac
}

mem_read() { dd if="/proc/$PID/mem" bs=2 skip=$(( ($1 >> 1) & 0x7fffffff )) count=$(($2 / 2)) 2>/dev/null | od -An -tx1 | tr -d ' \n'; }
mem_write() { dd of="/proc/$PID/mem" bs=2 seek=$(( ($1 >> 1) & 0x7fffffff )) conv=notrunc 2>/dev/null; }
# libxul's code is in the file 0x1000 below its address, its data 0x3000 below
xul_read() { dd if="$XUL" bs=2 skip=$(( ($1 - $3) >> 1 )) count=$(($2 / 2)) 2>/dev/null | od -An -tx1 | tr -d ' \n'; }

le32() {
    printf "\\$(printf %03o $(($1 & 255)))\\$(printf %03o $(($1 >> 8 & 255)))"
    printf "\\$(printf %03o $(($1 >> 16 & 255)))\\$(printf %03o $(($1 >> 24 & 255)))"
}

entry() { echo $((BASE + TABLE + $1 * 4)); }
set_entry() { le32 $((BASE + $2)) | mem_write "$(entry "$1")"; }

fm_rds() {
    PID=
    for _p in $(pidof b2g); do
        case $(tr '\0' ' ' < "/proc/$_p/cmdline" 2>/dev/null) in
            *-contentproc*) ;;
            /system/b2g/b2g*) PID=$_p ;;
        esac
    done
    if [ -z "$PID" ]; then
        log "b2g isn't running - RDS stays off"
        return
    fi
    if ! xul_stock; then
        log "$XUL isn't the one this was made for - RDS stays off"
        return 0
    fi
    _base=$(awk -v xul="$XUL" '$6 == xul && $3 == "00000000" { split($1, a, "-"); print a[1]; exit }' "/proc/$PID/maps")
    if [ -z "$_base" ]; then
        log "libxul isn't loaded in b2g ($PID) - RDS stays off"
        return 0
    fi
    BASE=$((0x$_base))

    if [ "$(mem_read $((BASE + GATE)) 2)" = 00bf ]; then
        log "b2g ($PID) already has RDS"
        return 0
    fi

    for _n in $OVER; do
        _want=$(xul_read $((TABLE + _n * 4)) 4 0x3000 | sed 's/\(..\)\(..\)\(..\)\(..\)/0x\4\3\2\1/')
        if [ "$(mem_read "$(entry "$_n")" 4)" != "$(le32 $((BASE + _want)) | od -An -tx1 | tr -d ' \n')" ]; then
            log "fm_callbacks[$_n] isn't stock in b2g ($PID) - RDS stays off"
            return 0
        fi
    done
    for _r in "$PS_AT 144" "$RT_AT 208" "$GATE 2"; do
        set -- $_r
        if [ "$(mem_read $((BASE + $1)) "$2")" != "$(xul_read "$1" "$2" 0x1000)" ]; then
            log "libxul's code at $(printf %x "$1") isn't stock in b2g ($PID) - RDS stays off"
            return 0
        fi
    done

    # the callbacks leave the stubs before the hooks go over them, and use the hooks once they're there
    for _n in $OVER; do set_entry "$_n" $SCAN_NEXT; done
    mem_write $((BASE + PS_AT)) < "$HOOKS/ps.bin"
    mem_write $((BASE + RT_AT)) < "$HOOKS/rt.bin"
    set_entry 10 $((PS_AT | 1))
    set_entry 9 $((RT_AT | 1))
    printf '\000\277' | mem_write $((BASE + GATE))

    if [ "$(mem_read $((BASE + GATE)) 2)" = 00bf ]; then
        log "RDS on for b2g ($PID)"
    else
        log "writing to b2g ($PID) failed - RDS stays off"
    fi
}

if mkdir /dev/flipfull-fm-rds.lock 2>/dev/null; then
    fm_rds
    rmdir /dev/flipfull-fm-rds.lock
else
    log "already running"
fi
