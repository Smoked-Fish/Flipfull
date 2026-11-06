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
"$BIN/ld.lld" -T "$HERE/link.ld" -e 0 -o "$TMP/hook.elf" "$TMP/hook.o"
mkdir -p "$OUT"
"$BIN/llvm-objcopy" -O binary --only-section=.text.ps "$TMP/hook.elf" "$OUT/ps.bin"
"$BIN/llvm-objcopy" -O binary --only-section=.text.rt "$TMP/hook.elf" "$OUT/rt.bin"
ls -la "$OUT"
