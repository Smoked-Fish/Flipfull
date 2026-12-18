# shows: boot
# b2g asks for imsd's imsservicemanager before b2g_telephony_binder has been registered.
# It asks 3 times for 5 seconds, so we wait for 15 seconds for no reason.

omni=/system/b2g/omni.ja
copy=$STATE/omni.ja
# the stock omni.ja builds
OMNI_BUILDS='
d59cdd75714fbabe9c6dbe222818faf5 8915584 8915539 29980629 8a301a003f1640ccc7f002c27f8ec41c 7AC0
c73a2cb23ce0c505bffeedf1d64cabeb 8916380 8916335 29982209 4128603944a28bd0478b9a01176a6937 7AC9
'
MOD_SIZE=39835
MOD_MD5=4315527c418543ac956611e6c6c957d5
CRC='\x36\x85\x23\x63'

make_copy() {
    set -- $(md5sum "$omni")
    set -- $(echo "$OMNI_BUILDS" | awk -v sum="$1" '$1 == sum')
    if [ $# != 6 ]; then
        # not tried again until omni.ja changes
        echo "$key" > "$copy.key"
        log "$omni isn't one this was made for - stock in use"
        return 1
    fi
    MOD_AT=$2
    CRC_AT="$3 $4"
    COPY_MD5=$5
    _m=$STATE/ImsRegService.sys.mjs

    tail -c +$((MOD_AT + 1)) "$omni" | head -c $MOD_SIZE | sed '/^[[:space:]]*\/\//d
/^  init() {$/{
n
s/^    if (IMS_ENABLED && lazy\.gImsServiceManager) {$/    if (IMS_ENABLED \&\& !this._firstTryLater) {\n      this._firstTryLater = true;\n      this.debug("first binder try on the retry timer, so startup goes on without waiting");\n      this.timer = Cc["@mozilla.org\/timer;1"].createInstance(Ci.nsITimer);\n      this.timer.initWithCallback(this, 5000, Ci.nsITimer.TYPE_ONE_SHOT);\n      return;\n    }\n&/
}' > "$_m"
    _n=$(wc -c < "$_m")
    head -c $((MOD_SIZE - _n)) /dev/zero | tr '\0' ' ' >> "$_m"
    set -- $(md5sum "$_m")
    if [ "$1" != $MOD_MD5 ]; then
        rm -f "$_m"
        log "editing ImsRegService.sys.mjs came out different - stock in use"
        return 1
    fi
    cp "$omni" "$copy.tmp" &&
        dd if="$_m" of="$copy.tmp" bs=1 seek=$MOD_AT conv=notrunc 2>/dev/null
    for _at in $CRC_AT; do
        printf "$CRC" | dd of="$copy.tmp" bs=1 seek=$_at conv=notrunc 2>/dev/null
    done
    rm -f "$_m"
    set -- $(md5sum "$copy.tmp")
    if [ "$1" != $COPY_MD5 ]; then
        rm -f "$copy.tmp"
        log "the copy of omni.ja came out different - stock in use"
        return 1
    fi
    label_system_file "$copy.tmp"
    mv -f "$copy.tmp" "$copy"
    log "made $copy"
}

if mounted_on "$omni"; then
    log "$omni already has something mounted on it - skipped"
    exit 0
fi

# tried again when omni.ja changes, or this knows other builds
set -- $(echo "$OMNI_BUILDS" | md5sum)
key="$(stat -c '%s %Y %i' "$omni") $1"
_was=
[ -f "$copy.key" ] && read -r _was < "$copy.key"
if [ "$_was" = "$key" ]; then
    if [ ! -f "$copy" ]; then
        log "no copy of this omni.ja ($copy) - stock in use"
        exit 0
    fi
else
    rm -f "$copy" "$copy.key"
    make_copy || exit 0
    echo "$key" > "$copy.key"
fi
bind_over "$copy" "$omni"
