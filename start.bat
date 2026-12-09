@echo off
setlocal
cd /d "%~dp0"

set "PYEXE="
for /f "delims=" %%i in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PYEXE=%%i"
if not defined PYEXE (
  for /f "delims=" %%i in ('python3 -c "import sys; print(sys.executable)" 2^>nul') do set "PYEXE=%%i"
)
if not defined PYEXE (
  for /f "delims=" %%i in ('python -c "import sys; print(sys.executable)" 2^>nul') do set "PYEXE=%%i"
)

if not defined PYEXE (
  echo.
  echo Python 3 was not found on this computer.
  echo Install Python from https://www.python.org/downloads/ and try again.
  echo.
  pause
  exit /b 1
)

set "PYW=%PYEXE:python.exe=pythonw.exe%"
if exist "%PYW%" (
  start "" "%PYW%" "%~dp0app.py" %*
) else (
  start "" "%PYEXE%" "%~dp0app.py" %*
)
exit /b 0
