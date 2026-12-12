@echo off
rem TKT Water Smart System - start the local server on this PC (double-click this file)
rem Pipe lines are saved to data\pipe-lines.json - closing this window stops the server
title TKT local server
cd /d "%~dp0"
chcp 65001 >nul
node tools\local-server.mjs --open %*
pause
