@echo off
title Live PC Architecture Flow - Windows 11
cd /d "%~dp0"

echo Checking Python...
where python >nul 2>nul
if %errorlevel%==0 (
    set PY=python
) else (
    where py >nul 2>nul
    if %errorlevel%==0 (
        set PY=py -3
    ) else (
        echo Python 3 was not found. Install it from https://www.python.org/downloads/
        pause
        exit /b 1
    )
)

echo Checking psutil dependency...
%PY% -c "import psutil" >nul 2>nul
if %errorlevel% neq 0 (
    echo Installing psutil...
    %PY% -m pip install --user psutil
)

where nvidia-smi >nul 2>nul
if %errorlevel%==0 (
    %PY% -c "import pynvml" >nul 2>nul
    if %errorlevel% neq 0 (
        echo Optional: installing nvidia-ml-py for faster zero-subprocess NVIDIA metrics...
        %PY% -m pip install --user nvidia-ml-py >nul 2>nul
    )
)

echo Starting Live PC Architecture Flow...
%PY% win11_collector.py
pause
