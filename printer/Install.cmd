@echo off
title Install Al-Amin Order Printer
if not exist "%~dp0AlAminPrinter.ps1" (
  echo.
  echo  Please unzip first:
  echo  right-click the zip file, choose "Extract All", then open the new folder
  echo  and double-click Install again.
  echo.
  pause
  exit /b 1
)
echo Installing Al-Amin Order Printer...
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0AlAminPrinter.ps1" -Install
