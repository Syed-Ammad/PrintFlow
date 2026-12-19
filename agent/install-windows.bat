@echo off
setlocal enabledelayedexpansion
title PrintFlow Print Agent - Windows Setup

echo ==================================================
echo   PrintFlow Local Print Agent (Windows Setup)
echo   A VEXNOVA Product
echo ==================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js 18+ is required. Please install Node.js LTS from https://nodejs.org and re-run this script.
  pause
  exit /b 1
)

set "DEFAULT_URL=https://print-flow-nuces-pwr.austriaeast.cloudapp.azure.com"
set /p SERVER_URL="Enter PrintFlow Server URL [%DEFAULT_URL%]: "
if "%SERVER_URL%"=="" set "SERVER_URL=%DEFAULT_URL%"

set /p AGENT_TOKEN="Paste your Shop Pairing Token (from Dashboard -> Shop): "
if "%AGENT_TOKEN%"=="" (
  echo [ERROR] Pairing Token cannot be empty.
  pause
  exit /b 1
)

set "AGENT_DIR=%~dp0"
set "CONFIG_FILE=%AGENT_DIR%config.json"

(
echo {
echo   "serverUrl": "%SERVER_URL%",
echo   "token": "%AGENT_TOKEN%",
echo   "pollMs": 2500
echo }
) > "%CONFIG_FILE%"

echo.
echo [1/3] Saved config.json

if not exist "%AGENT_DIR%SumatraPDF.exe" (
  echo [2/3] Downloading portable SumatraPDF.exe for silent PDF/image printing...
  powershell -NoProfile -Command "try { Invoke-WebRequest -Uri 'https://www.sumatrapdfreader.org/dl/rel/3.5.2/SumatraPDF-3.5.2-64.zip' -OutFile '%AGENT_DIR%sumatra.zip'; Expand-Archive -Path '%AGENT_DIR%sumatra.zip' -DestinationPath '%AGENT_DIR%' -Force; Move-Item -Path '%AGENT_DIR%SumatraPDF-3.5.2-64.exe' -Destination '%AGENT_DIR%SumatraPDF.exe' -Force; Remove-Item '%AGENT_DIR%sumatra.zip' -Force } catch { Write-Host 'Could not auto-download SumatraPDF. Agent will use Windows Print fallback.' }"
) else (
  echo [2/3] SumatraPDF.exe already present.
)

set "STARTUP_VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PrintFlowAgent.vbs"
(
echo Set WshShell = CreateObject("WScript.Shell"^)
echo WshShell.Run "node ""%AGENT_DIR%printflow-agent.mjs""", 0, False
) > "%STARTUP_VBS%"

echo [3/3] Registered PrintFlow Agent in Windows Startup (auto-starts silently on boot).
echo.
echo Starting PrintFlow Agent now...
wscript "%STARTUP_VBS%"

echo.
echo Done! Open your PrintFlow Dashboard -> Shop tab to confirm "Online" status and map your printers.
pause
