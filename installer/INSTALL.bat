@echo off
setlocal EnableDelayedExpansion
title Shortkiller Installer

echo.
echo  ============================================
echo   Shortkiller - YouTube Shorts Blocker
echo   Installer
echo  ============================================
echo.

rem ---- 1. Copy extension files to a stable per-user location ----
set "TARGET=%LOCALAPPDATA%\Shortkiller"

if not exist "%~dp0extension\manifest.json" (
    echo  [ERROR] Could not find the "extension" folder next to this script.
    echo  Please extract the ENTIRE zip before running INSTALL.bat.
    echo.
    pause
    exit /b 1
)

echo  Installing files to: %TARGET%
if exist "%TARGET%" rmdir /s /q "%TARGET%"
mkdir "%TARGET%" 2>nul
xcopy /e /i /q /y "%~dp0extension" "%TARGET%" >nul
if errorlevel 1 (
    echo  [ERROR] Failed to copy files.
    pause
    exit /b 1
)
echo  Files installed.
echo.

rem ---- 2. Copy the folder path to the clipboard for easy pasting ----
echo|set /p="%TARGET%" | clip
echo  The folder path has been copied to your clipboard.
echo.

rem ---- 3. Locate Chrome ----
set "CHROME="
for /f "tokens=2*" %%a in ('reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" /ve 2^>nul') do set "CHROME=%%b"
if not defined CHROME if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"

rem ---- 4. Open chrome://extensions and print final steps ----
echo  ============================================
echo   2 CLICKS LEFT - in the Chrome tab that opens:
echo.
echo   1. Turn ON "Developer mode"  (toggle, top-right)
echo   2. Click "Load unpacked" and paste the folder
echo      path from your clipboard:
echo      %TARGET%
echo  ============================================
echo.

if defined CHROME (
    start "" "%CHROME%" "chrome://extensions/"
) else (
    echo  [NOTE] Chrome was not found automatically.
    echo  Open Chrome yourself and go to:  chrome://extensions
)

echo  When done, YouTube Shorts will be blocked automatically.
echo  To turn blocking off temporarily, click the Shortkiller
echo  icon in the Chrome toolbar.
echo.
pause
