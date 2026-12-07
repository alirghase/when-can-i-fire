#!/bin/bash
# One-time setup on a Mac: keeps "When can I FIRE?" (with your live pot) running in the background,
# starts it when you log in, and restarts it if it stops. Then just open http://127.0.0.1:8213
# To switch it off:  bash local/install-mac.sh --remove
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PY="$(command -v python3)"
LABEL="io.github.alirghase.when-can-i-fire"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "$1" = "--remove" ]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Switched off. Your key is still in $DIR/local/config.json: delete that file too if you want it gone."
  exit 0
fi
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$PY</string><string>$DIR/local/server.py</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DIR/local/server.log</string>
  <key>StandardErrorPath</key><string>$DIR/local/server.log</string>
</dict></plist>
PL
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
sleep 2
if curl -s -o /dev/null http://127.0.0.1:8213/api/live; then
  echo "Done. It runs in the background: http://127.0.0.1:8213"
else
  echo "Installed, but it isn't answering yet. Check $DIR/local/server.log"
fi
