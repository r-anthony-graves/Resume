@echo off
rem Opens the private admin page for raygraves.com on this PC. Double-click to run.
cd /d "%~dp0"
node scripts\admin.mjs
pause
