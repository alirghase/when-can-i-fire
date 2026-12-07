@echo off
rem Double-click to open "When can I FIRE?" with your live Trading 212 pot, on this computer only.
rem It opens in your browser at http://127.0.0.1:8213. Close this window to stop it.
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (py -3 local\server.py --open & goto :end)
where python >nul 2>nul
if %errorlevel%==0 (python local\server.py --open & goto :end)
echo This needs Python 3. Get it free from https://www.python.org/downloads/ (tick "Add python.exe to PATH"), then run this again.
pause
:end
