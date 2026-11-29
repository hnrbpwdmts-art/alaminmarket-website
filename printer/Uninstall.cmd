@echo off
title Remove Al-Amin Order Printer
set "APP=%LOCALAPPDATA%\AlAminPrinter\AlAminPrinter.ps1"
if not exist "%APP%" set "APP=%~dp0AlAminPrinter.ps1"
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%APP%" -Uninstall
