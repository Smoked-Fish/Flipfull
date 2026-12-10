#!/usr/bin/env bash
set -euo pipefail

# needs the NDK that src/remote/callrec/callcap/setup.sh fetches
HERE="$(cd "$(dirname "$0")" && pwd)"
AB="${AB:-$HOME/ab}"
OUT="${OUT:-$HERE/../../../userinit/etc/fm-rds}"
BIN="$AB/android-ndk-r27c/toolchains/llvm/prebuilt/linux-x86_64/bin"

[ -x "$BIN/clang" ] || { echo "no NDK at $AB/android-ndk-r27c: run src/remote/callrec/callcap/setup.sh first" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
"$BIN/armv7a-linux-androideabi34-clang" -Oz -mthumb -ffreestanding -fno-stack-protector -fomit-frame-pointer \
    -fno-unwind-tables -fno-asynchronous-unwind-tables -Wall -Wextra -c "$HERE/hook.c" -o "$TMP/hook.o"

for build in "7AC0 0x5c29f9c" "7AC9 0x5c2a01c"; do
    set -- $build
    "$BIN/ld.lld" -T "$HERE/link.ld" --defsym=rds_observers="$2" -e 0 -o "$TMP/hook-$1.elf" "$TMP/hook.o"
    mkdir -p "$OUT/$1"
    "$BIN/llvm-objcopy" -O binary --only-section=.text.ps "$TMP/hook-$1.elf" "$OUT/$1/ps.bin"
    "$BIN/llvm-objcopy" -O binary --only-section=.text.rt "$TMP/hook-$1.elf" "$OUT/$1/rt.bin"
done
ls -la "$OUT"/*
