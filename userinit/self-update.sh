#entry
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib/common.sh"
. "$HERE/needs/app.sh"
. "$HERE/lib/store.sh"

INSTALLED=/data/local/webapps/installed

verb=$1
app=$2
[ $# -ge 2 ] || die "usage: self-update installed|stage-file|install NAME ..."
shift 2
store_name_ok "$app" || die "not an app's name: $app"
case $app in
    "$STORE_PROTECTED") die "Flipfull updates itself in the Flipfull app" ;;
    "$STORE_ORIGIN") die "OStore updates through OStore" ;;
esac

STORE_DIR=/data/local/tmp/self-update/$app


self_entry() {
    apps_cmd list | tr -d '\\' | tr '{' '\n' | grep -F "\"manifest_url\":\"http://$app.localhost/manifest.webmanifest\""
}

app_type() {
    types=$(tr -d '\n' | grep -oE '"type"[[:space:]]*:[[:space:]]*"(web|privileged|certified)"' |
        grep -oE '(web|privileged|certified)"$' | tr -d '"' | sort -u)
    case $(printf '%s\n' "$types" | grep -c .) in
        0) echo web ;;
        1) echo "$types" ;;
        *) return 1 ;;
    esac
}

type_rank() {
    case $1 in
        web) echo 0 ;;
        privileged) echo 1 ;;
        *) echo 2 ;;
    esac
}

case $verb in
    installed)
        store_installed_cached | awk -F '\t' -v n="$app" '$2 == n' ;;
    stage-file)
        [ $# -eq 1 ] || die "usage: self-update stage-file NAME ZIP"
        mkdir -p "${STORE_DIR%/*}" && chmod 0700 "${STORE_DIR%/*}" || die "can't write ${STORE_DIR%/*}"
        store_stage_file "$1" ;;
    install)
        [ $# -ge 1 ] && [ $# -le 2 ] || die "usage: self-update install NAME ORIGIN [SOURCE]"
        [ "$1" = "$app" ] || die "$app may only install itself, not $1"
        [ -f "$STORE_DIR/app.zip" ] || die "nothing staged to install"
        m=$STORE_DIR/manifest.webmanifest
        grep -q '\\u' "$m" && die "the zip's manifest has \\u escapes; Flipfull can't check which app it is"
        [ "$(awk '{ n += gsub(/"origin"/, "") } END { print n + 0 }' "$m")" = 1 ] ||
            die "the zip's manifest has to name its origin once"
        origin=$(json_value origin < "$m" | tr A-Z a-z)
        [ "$origin" = "$app" ] || die "the zip is ${origin:-an app with no origin}, not $app"
        entry=$(self_entry)
        case $entry in
            *'"preloaded":false'*) ;;
            '') die "$app isn't installed" ;;
            *) die "$app is a preloaded app" ;;
        esac
        old=$(unzip -p "$INSTALLED/$app/application.zip" manifest.webmanifest 2>/dev/null | app_type) ||
            die "the installed $app's manifest names two types"
        new=$(app_type < "$m") || die "the zip's manifest names two types"
        [ "$(type_rank "$new")" -le "$(type_rank "$old")" ] || die "$app is $old, and an update can't make it $new"
        install_zip "$STORE_DIR/app.zip" "$app" || exit 1
        rm -rf "$STORE_DIR"
        case $(apps_cmd list) in
            *"http://$app.localhost/manifest.webmanifest"*) ;;
            *) die "the phone installed it under another name than $app" ;;
        esac ;;
    *)
        die "self-update may only installed, stage-file and install" ;;
esac
