#!/bin/bash
# Checks that the vendored stylesheet is byte-identical to the family's canonical standalone-ui.css, and has not been
# hand-edited since it was vendored.
#
# Canonical copy, first match wins: STANDALONE_UI_CANONICAL (a path), then
# $HOME/Development/AI-DEMO-Standalone/shared/standalone-ui.css, then (CI, or any machine without the meta repo) a fresh
# download of shared/standalone-ui.css from the meta repo's main on GitHub (STANDALONE_UI_CANONICAL_URL overrides the URL,
# STANDALONE_UI_NO_FETCH=1 turns the download off). If the download itself fails (offline, GitHub down) the script says so
# and falls back to the pinned hash alone, so an outage never turns CI red.
# An older copy (canonical moved on) follows conversion (final UI standard section 6): a converted app
# (docs/FINAL-UI-CONVERSION.md) FAILS; any other app passes if its copy is one of the shared sheet's past versions
# (scripts/ui-sheet-versions.txt beside the canonical copy, or downloaded; STANDALONE_UI_VERSIONS / _VERSIONS_URL override).
# A copy that matches no version was edited by hand and FAILS; only a failed download of the list skips that check.
# scripts/standalone-ui.sha256 is the hash of the copy as vendored: it catches a hand-edited copy.
#
# Fix a DRIFT: copy the canonical file over the vendored one (never edit the vendored copy), then run with --pin.
# Usage: scripts/check-ui-standard.sh [--pin]   (--pin writes the hash after you re-vendor)
set -u
copy_rel="web/src/standalone-ui.css"   # <- the one line that differs per repo: where the vendored copy lives
root="$(cd "$(dirname "$0")/.." && pwd)"
canonical="${STANDALONE_UI_CANONICAL:-$HOME/Development/AI-DEMO-Standalone/shared/standalone-ui.css}"
canonical_url="${STANDALONE_UI_CANONICAL_URL:-https://raw.githubusercontent.com/curtismu7/AI-DEMO-Standalone/main/shared/standalone-ui.css}"
copy="$root/$copy_rel"
pin="$root/scripts/standalone-ui.sha256"
hash() { shasum -a 256 "$1" | cut -d' ' -f1; }
tmp=""
tmp_versions=""
cleanup() { rm -f ${tmp:+"$tmp"} ${tmp_versions:+"$tmp_versions"}; }
trap cleanup EXIT
if [ ! -f "$copy" ]; then echo "MISSING $copy_rel"; exit 1; fi

source_note="$canonical"
versions="${STANDALONE_UI_VERSIONS:-}"
versions_url="${STANDALONE_UI_VERSIONS_URL:-https://raw.githubusercontent.com/curtismu7/AI-DEMO-Standalone/main/scripts/ui-sheet-versions.txt}"
fetch() { # url, destination, pattern a real file has (an HTML error page does not)
  for attempt in 1 2 3; do
    if curl -fsSL --max-time 15 -o "$2" "$1" 2>/dev/null && grep -qE "$3" "$2"; then return 0; fi
    sleep 2
  done
  return 1
}
downloaded=0
if [ ! -f "$canonical" ] && [ "${STANDALONE_UI_NO_FETCH:-}" != "1" ]; then
  tmp="$(mktemp)"
  # a real stylesheet defines the theme tokens on :root
  if fetch "$canonical_url" "$tmp" ':root'; then canonical="$tmp"; downloaded=1; source_note="downloaded from $canonical_url"
  else echo "skip    could not download the canonical stylesheet from $canonical_url; checking the pinned hash only"; fi
fi

if [ "${1:-}" = "--pin" ]; then
  if [ -f "$canonical" ] && ! cmp -s "$canonical" "$copy"; then echo "DRIFT   re-vendor first: $copy_rel differs from the canonical copy ($source_note)"; exit 1; fi
  hash "$copy" > "$pin"; echo "pinned  $(cat "$pin")"; exit 0
fi

# Is the copy a version the shared sheet has had? 0 yes, 1 no, 2 the list cannot be read.
past_version() {
  if [ -z "$versions" ]; then
    if [ "$downloaded" = "1" ]; then
      tmp_versions="$(mktemp)"
      fetch "$versions_url" "$tmp_versions" '^[0-9a-f]{64} ' || return 2
      versions="$tmp_versions"
    else versions="$(dirname "$canonical")/../scripts/ui-sheet-versions.txt"; fi
  fi
  grep -qE '^[0-9a-f]{64} ' "$versions" 2>/dev/null || return 2
  grep -q "^$(hash "$copy") " "$versions"
}

status=0
drift() {
  echo "DRIFT   $copy_rel $1 ($source_note): copy the canonical file over it, then run scripts/check-ui-standard.sh --pin"
  status=1
}
if [ -f "$canonical" ]; then
  if cmp -s "$canonical" "$copy"; then echo "OK      $copy_rel matches the canonical copy ($source_note)"
  elif [ -f "$root/docs/FINAL-UI-CONVERSION.md" ]; then drift "differs from the canonical copy"
  else
    past_version
    case $? in
      0) echo "OK      $copy_rel is an older shared version; allowed until this app converts (docs/FINAL-UI-CONVERSION.md)" ;;
      1) drift "matches no version the shared sheet has had (edited by hand?)" ;;
      *) # an outage never turns CI red; a local checkout with no list is not an outage and excuses nothing
         if [ "$downloaded" = "1" ]; then echo "skip    could not read the list of past versions; checking the pinned hash only"
         else drift "differs from the canonical copy, and the list of past versions cannot be read"; fi ;;
    esac
  fi
else
  echo "skip    canonical standalone-ui.css not available (set STANDALONE_UI_CANONICAL); drift against canonical not checked"
fi
if [ -f "$pin" ]; then
  if [ "$(hash "$copy")" = "$(cut -d' ' -f1 "$pin")" ]; then echo "OK      matches the pinned hash"
  else echo "DRIFT   $copy_rel differs from scripts/standalone-ui.sha256 (edited copy, or re-vendored without --pin)"; status=1; fi
else
  echo "MISSING scripts/standalone-ui.sha256 (run scripts/check-ui-standard.sh --pin)"; status=1
fi
exit $status

# Rule 24 (owner, 2026-11-14): no hand-rolled JSON panes. A lab rendering JSON with
# a bare <pre>{JSON.stringify(...)} in JSX (and no vendored JsonView) fails.
# Advisory until labs converge; fix drift in the PR that touches the page.
hand_rolled=$(grep -rn --include='*.jsx' -E '<pre[^>]*>\{?\s*JSON\.stringify' web/src 2>/dev/null | grep -v JsonView | wc -l | tr -d ' ')
if [ "${RULE24_STRICT:-0}" = "1" ] && [ "$hand_rolled" -gt 0 ]; then
  echo "RULE24 FAIL: $hand_rolled hand-rolled JSON pane(s) in web/src (use the shared JsonView)"
  exit 1
fi
if [ "$hand_rolled" -gt 0 ]; then
  echo "RULE24 WARN: $hand_rolled hand-rolled JSON pane(s) in web/src (migrate to shared JsonView when touching the page)"
fi
