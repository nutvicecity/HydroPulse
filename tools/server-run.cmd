@echo off
rem TKT Water Smart System - run the server for good (Task Scheduler starts this file when the PC boots).
rem If node stops or crashes it is started again after 5 seconds. That is also how tools\server-update.ps1
rem restarts the server: it just ends the node process and this loop brings it back with the new code.
rem
rem Folder layout (see SERVER_SETUP.md):
rem   <root>\app    this repository (git clone)
rem   <root>\data   real data - users, payments, pipe lines (TKT_DATA_DIR) - never inside the repository
rem   <root>\logs   server.log, update.log
rem Optional environment variables: TKT_DATA_DIR, TKT_SERVER_ARGS (default --behind-proxy), PORT (or put them in <root>\server.env)
setlocal
cd /d "%~dp0.."
for %%I in ("%~dp0..\..") do set "ROOT=%%~fI"
if not defined TKT_DATA_DIR set "TKT_DATA_DIR=%ROOT%\data"
if not defined TKT_SERVER_ARGS set "TKT_SERVER_ARGS=--behind-proxy"
if not exist "%ROOT%\logs" mkdir "%ROOT%\logs"
rem Optional settings file (NOT in git, kept inside the locked <root> folder): <root>\server.env - one KEY=VALUE per line, "#" starts a comment.
rem Used for the municipal login mode (TKT_AUTH=central, TKT_SSO_SECRET ...). See SERVER_FRESH_INSTALL.md and tools\server.env.example.
if exist "%ROOT%\server.env" for /f "usebackq eol=# tokens=1* delims==" %%A in ("%ROOT%\server.env") do set "%%A=%%B"
:loop
echo [%date% %time%] starting server (data: %TKT_DATA_DIR%) >> "%ROOT%\logs\server.log"
node tools\local-server.mjs %TKT_SERVER_ARGS% >> "%ROOT%\logs\server.log" 2>&1
echo [%date% %time%] server exited with code %errorlevel% - restarting in 5s >> "%ROOT%\logs\server.log"
rem ping is used as the sleep because "timeout" fails when the task has no console
ping -n 6 127.0.0.1 >nul
goto loop
