@echo off
rem TKT Login (central login, copied from repo Log-in-by-Toe into login\) - run it for good on the municipal server.
rem Task Scheduler job "TKT Login" starts this file at boot (tools\setup-login-local.ps1 registers it).
rem If node stops or crashes it is started again after 5 seconds. tools\server-update.ps1 restarts it the same way
rem (it ends the node process listening on port 8790) when a deploy changes login\.
rem
rem   <root>\app         this repository (code in app\login)
rem   <root>\login-data  accounts, sessions, audit log, app releases (DATA_DIR) - never inside the repository
rem   <root>\login.env   secrets (SSO_SECRET_TKT_WATER_PROD=...) - NOT in git, written by setup-login-local.ps1
rem   <root>\logs\login.log
setlocal
cd /d "%~dp0..\login"
for %%I in ("%~dp0..\..") do set "ROOT=%%~fI"
if not defined DATA_DIR set "DATA_DIR=%ROOT%\login-data"
if not defined PORT set "PORT=8790"
if not exist "%ROOT%\logs" mkdir "%ROOT%\logs"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if exist "%ROOT%\login.env" for /f "usebackq eol=# tokens=1* delims==" %%A in ("%ROOT%\login.env") do set "%%A=%%B"
:loop
echo [%date% %time%] starting TKT Login (data: %DATA_DIR%) >> "%ROOT%\logs\login.log"
node server.mjs --behind-proxy >> "%ROOT%\logs\login.log" 2>&1
echo [%date% %time%] TKT Login exited with code %errorlevel% - restarting in 5s >> "%ROOT%\logs\login.log"
rem ping is used as the sleep because "timeout" fails when the task has no console
ping -n 6 127.0.0.1 >nul
goto loop
