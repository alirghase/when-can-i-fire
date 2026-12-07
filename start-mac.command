#!/bin/bash
# Double-click to open "When can I FIRE?" with your live Trading 212 pot, on this Mac only.
# It opens in your browser at http://127.0.0.1:8213. Close this window to stop it
# (or run local/install-mac.sh once to keep it running in the background).
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo "This needs Python 3. macOS will now offer to install it (the Command Line Tools). Run this again afterwards."
  xcode-select --install 2>/dev/null
  read -r -p "Press Enter to close."
  exit 1
fi
python3 local/server.py --open
