#!/bin/sh
# Opens a separate Chrome window where https://vesprel.com is answered by this laptop
# (127.0.0.1:8443). The address bar shows https://vesprel.com. No hosts file, no sudo.
# This window ignores any system proxy (it only needs to reach this laptop).
# Start the server first:  npm run start:vesprel.com
PORT="${PORT:-8443}"
PROFILE="${TMPDIR:-/tmp}/vesprel-demo-chrome"
RULES="MAP vesprel.com 127.0.0.1:$PORT,MAP www.vesprel.com 127.0.0.1:$PORT"
for c in "${CHROME:-}" "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$(command -v google-chrome 2>/dev/null)" "$(command -v google-chrome-stable 2>/dev/null)" "$(command -v chromium 2>/dev/null)" "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"; do
  if [ -n "$c" ] && [ -x "$c" ]; then
    exec "$c" --user-data-dir="$PROFILE" --host-resolver-rules="$RULES" --no-proxy-server --no-first-run "https://vesprel.com/"
  fi
done
echo "Chrome not found. Start it yourself with:"
echo "  chrome --user-data-dir=\"$PROFILE\" --host-resolver-rules=\"$RULES\" --no-proxy-server https://vesprel.com/"
exit 1
