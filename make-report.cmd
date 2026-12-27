@echo off
rem Double-click to make the report. Delayed expansion stays off, so that a "!" in the folder's name is safe.
setlocal DisableDelayedExpansion
title Showdown habit report
cd /d "%~dp0"
if errorlevel 1 goto nofolder
rem Opened from inside a ZIP, or copied out, this file is on its own.
if not exist "src\start.ts" goto incomplete

where node >nul 2>nul
if not errorlevel 1 goto checkversion
rem Right after installing Node.js, it is not on the path until the computer is restarted.
if not exist "%ProgramFiles%\nodejs\node.exe" goto nonode
set "PATH=%ProgramFiles%\nodejs;%PATH%"

:checkversion
rem 24.2 is the first version that can tell whether a file was started directly, which src\start.ts relies on.
set "MAJOR="
set "MINOR="
for /f "tokens=1,2 delims=v." %%a in ('node --version 2^>nul') do (
  set "MAJOR=%%a"
  set "MINOR=%%b"
)
if not defined MAJOR goto nonode
if not defined MINOR goto nonode
rem Anything left over after the digits means the version cannot be read.
for /f "delims=0123456789" %%a in ("%MAJOR%%MINOR%") do goto nonode
if %MAJOR% LSS 24 goto oldnode
if %MAJOR% EQU 24 if %MINOR% LSS 2 goto oldnode

rem npm writes this file when an install has finished, so a stopped one is done again.
if exist "node_modules\.package-lock.json" goto report
echo Installing what the report needs. This only happens once.
call npm ci
if not "%ERRORLEVEL%"=="0" goto noinstall

:report
call node src\start.ts
if not "%ERRORLEVEL%"=="0" goto noreport
start "" "report\index.html"
if errorlevel 1 goto noopen
echo Done. Your report is open in your browser.
exit /b 0

:nofolder
echo The folder this file is in could not be opened. Copy the folder to your computer and try again.
goto failed
:incomplete
echo The rest of the program is missing. If you downloaded a ZIP, extract the whole folder and open this file from there.
goto failed
:nonode
echo Node.js is needed to make the report. Install version 24.2 or newer from https://nodejs.org and open this file again.
goto failed
:oldnode
echo Your Node.js is too old. Install version 24.2 or newer from https://nodejs.org and open this file again.
goto failed
:noinstall
echo Installing did not work. Check your internet connection and open this file again.
goto failed
:noreport
echo The report was not made. If something went wrong, it is shown above.
goto failed
:noopen
echo The report is made. Open report\index.html in your browser.
:failed
echo.
pause
exit /b 1
