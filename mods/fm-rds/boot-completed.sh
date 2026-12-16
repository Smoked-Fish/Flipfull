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

# sh's arithmetic is 32-bit, hence the masks
mem_dd() { dd if="/proc/$PID/mem" bs=2 skip=$(( ($1 >> 1) & 0x7fffffff )) count=$(($2 / 2)); }
mem_write() { dd of="/proc/$PID/mem" bs=2 seek=$(( ($1 >> 1) & 0x7fffffff )) conv=notrunc 2>/dev/null; }
table_write() { dd of="/proc/$PID/mem" bs=4 seek=$(( ($1 >> 2) & 0x3fffffff )) conv=notrunc 2>/dev/null; }
# libxul's code is in the file 0x1000 below its address, its data 0x3000 below
xul_dd() { dd if="$XUL" bs=2 skip=$(( ($1 - $3) >> 1 )) count=$(($2 / 2)); }

# fm_callbacks[8-31] in b2g and in the file, then the ps.bin, rt.bin and gate regions in b2g and in the file
regions() {
    {
        mem_dd $((BASE + TABLE + 32)) 96
        xul_dd $((TABLE + 32)) 96 0x3000
        for _r in "$PS_AT 144" "$RT_AT 208" "$GATE 2"; do
            set -- $_r
            mem_dd $((BASE + $1)) "$2"
            xul_dd "$1" "$2" 0x1000
        done
    } 2>/dev/null | od -An -v -tx1
}

# prints done, bad WHY, or patch TABLE HOOKS: the new fm_callbacks[8-31] and [9-10] as printf escapes
CHECK='
function hex(s,    i, v) {
    for (i = 1; i <= length(s); i++)
        v = v * 16 + index("0123456789abcdef", substr(s, i, 1)) - 1
    return v
}
function bytes(at, n) { return substr(h, at * 2 + 1, n * 2) }
function word(at,    s) {
    s = bytes(at, 4)
    return hex(substr(s, 7, 2) substr(s, 5, 2) substr(s, 3, 2) substr(s, 1, 2))
}
function le32(v,    i, out) {
    v = v % 4294967296
    for (i = 0; i < 4; i++) {
        out = out sprintf("\\%03o", v % 256)
        v = int(v / 256)
    }
    return out
}
{ for (i = 1; i <= NF; i++) h = h $i }
END {
    if (length(h) != 1800) { print "bad couldn\047t read libxul"; exit }
    if (bytes(896, 2) == "00bf") { print "done"; exit }
    base = hex(base)
    k = split(over, n, " ")
    for (j = 1; j <= k; j++) {
        at = (n[j] - 8) * 4
        if (word(at) != (base + word(96 + at)) % 4294967296) { print "bad fm_callbacks[" n[j] "] isn\047t stock"; exit }
        stub[n[j]] = 1
    }
    split("192 144 " ps " 480 208 " rt " 896 2 " gate, r, " ")
    for (j = 1; j <= 9; j += 3)
        if (bytes(r[j], r[j + 1]) != bytes(r[j] + r[j + 1], r[j + 1])) {
            printf "bad libxul\047s code at %x isn\047t stock\n", r[j + 2]
            exit
        }
    for (e = 8; e <= 31; e++)
        table = table le32((e in stub) ? base + scan : word((e - 8) * 4))
    print "patch", table, le32(base + rt + 1) le32(base + ps + 1)
}'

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

    _out=$(regions | awk -v base="$_base" -v over="$OVER" -v scan=$SCAN_NEXT -v ps=$PS_AT -v rt=$RT_AT \
        -v gate=$GATE "$CHECK")
    case $_out in
        done)
            log "b2g ($PID) already has RDS"
            return 0 ;;
        "patch "*)
            set -- $_out ;;
        *)
            _out=${_out#bad }
            [ -n "$_out" ] || _out="couldn't check libxul"
            log "$_out in b2g ($PID) - RDS stays off"
            return 0 ;;
    esac

    # the callbacks leave the stubs before the hooks go over them, and use the hooks once they're there
    printf "$2" | table_write $((BASE + TABLE + 32))
    mem_write $((BASE + PS_AT)) < "$HOOKS/ps.bin"
    mem_write $((BASE + RT_AT)) < "$HOOKS/rt.bin"
    printf "$3" | table_write $((BASE + TABLE + 36))
    printf '\000\277' | mem_write $((BASE + GATE))

    if [ "$(mem_dd $((BASE + GATE)) 2 2>/dev/null | od -An -tx1 | tr -d ' \n')" = 00bf ]; then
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
