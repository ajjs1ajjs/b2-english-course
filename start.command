#!/bin/bash
# Starts B2 English Course from the source folder on macOS.
set -e
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  osascript -e 'display alert "Python 3 не знайдено" message "Встановіть Python 3 з python.org і спробуйте ще раз."'
  exit 1
fi

# Detach so the Terminal window can be closed without stopping the app.
nohup python3 app.py "$@" >/dev/null 2>&1 &
echo "B2 English Course запускається… Якщо вікно не з'явилося, перегляньте data/app.log."
