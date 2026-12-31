#!/bin/sh
set -eu
cd /workspace
node scripts/preview.mjs stop || true
for p in /proc/[0-9]*; do
  cmd=$(tr "\0" " " < "$p/cmdline" 2>/dev/null || true)
  case "$cmd" in
    *desk-schedule.mjs*|*worker/loop.ts*|*desk-worker.mjs*) kill "$(basename "$p")" 2>/dev/null || true ;;
  esac
done
pid=""
cmd=""
if [ -f /tmp/desk-jobs.pid ]; then
  pid=$(cat /tmp/desk-jobs.pid)
fi
if [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ]; then
  cmd=$(tr "\0" " " < "/proc/$pid/cmdline")
fi
case "$cmd" in
  *desk-jobs.ts*) ;;
  *)
    if [ -n "$pid" ]; then
      kill "$pid" 2>/dev/null || true
    fi
    npx tsx scripts/desk-jobs.ts >>/tmp/desk-jobs.log 2>&1 &
    echo $! >/tmp/desk-jobs.pid
    ;;
esac
if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8080/; then
  exit 0
fi
npm run dev >>/tmp/app-startup.log 2>&1 &
