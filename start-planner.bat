@echo off
cd /d "%~dp0"
python tools\dev_server.py --open
if errorlevel 1 pause
