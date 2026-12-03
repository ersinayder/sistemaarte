@echo off
chcp 65001 >nul
title Sistema Arte - Agente de Impressão Local (PC Edu)

echo ========================================================
echo   Sistema Arte e Molduras - Agente de Impressão Local
echo ========================================================
echo.

cd /d "%~dp0"

where node >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERRO] Node.js não foi encontrado no PATH do sistema.
    echo Por favor, instale o Node.js 22 LTS ou superior.
    pause
    exit /b 1
)

set NODE_EXE="C:\Program Files\nodejs\node.exe"
if not exist %NODE_EXE% set NODE_EXE=node

if not exist "%~dp0SumatraPDF.exe" (
    echo [Configuracao] Baixando motor de impressao silenciosa SumatraPDF...
    curl.exe -L -s -o "%~dp0sumatra.zip" https://www.sumatrapdfreader.org/dl/rel/3.6.1/SumatraPDF-3.6.1-64.zip
    tar.exe -xf "%~dp0sumatra.zip" -C "%~dp0"
    if exist "%~dp0SumatraPDF-3.6.1-64.exe" move /Y "%~dp0SumatraPDF-3.6.1-64.exe" "%~dp0SumatraPDF.exe" >nul
    if exist "%~dp0sumatra.zip" del /f /q "%~dp0sumatra.zip" >nul
)

:loop
echo [%DATE% %TIME%] Iniciando o agente de impressão...
%NODE_EXE% "%~dp0agent.js"

echo.
echo [AVISO] O processo do agente foi encerrado com código %ERRORLEVEL%.
echo Reiniciando o agente em 5 segundos... (Pressione Ctrl+C para cancelar)
ping -n 6 127.0.0.1 >nul
goto loop
