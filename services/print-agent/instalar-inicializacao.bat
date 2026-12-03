@echo off
chcp 65001 >nul
title Sistema Arte - Configurar Inicialização do Agente

echo ========================================================
echo   Configuração de Inicialização Automática com o Windows
echo ========================================================
echo.

set AGENT_DIR=%~dp0
set VBS_LAUNCHER=%AGENT_DIR%iniciar-silencioso.vbs

if not exist "%VBS_LAUNCHER%" (
    echo [ERRO] Arquivo iniciar-silencioso.vbs nao encontrado em %AGENT_DIR%.
    if /i not "%~1"=="--no-pause" pause
    exit /b 1
)

echo Criando atalho na pasta Inicializar do Usuário...
set STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
set SHORTCUT_PATH=%STARTUP_DIR%\SistemaArte-PrintAgent.lnk

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT_PATH%'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '//B //Nologo \"%VBS_LAUNCHER%\"'; $s.WorkingDirectory = '%AGENT_DIR%'; $s.Description = 'Sistema Arte - Agente de Impressão Local'; $s.Save()"

if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERRO] Não foi possível criar o atalho de inicialização.
    echo.
    if /i not "%~1"=="--no-pause" pause
    exit /b 1
)

echo Registrando tarefa agendada de monitoramento (logon + verificacao a cada 5 min)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument '//B //Nologo \"%VBS_LAUNCHER%\"' -WorkingDirectory '%AGENT_DIR%'; $tLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME; $tWatchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5); $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew; Register-ScheduledTask -TaskName 'SistemaArte-PrintAgent' -Action $action -Trigger $tLogon, $tWatchdog -Settings $settings -Description 'Mantem o agente de impressao local do Sistema Arte ativo em segundo plano.' -Force | Out-Null; Start-ScheduledTask -TaskName 'SistemaArte-PrintAgent'"

if %ERRORLEVEL% equ 0 (
    echo.
    echo [SUCESSO] O agente foi configurado para iniciar automaticamente e se manter ativo!
    echo Local do atalho: %SHORTCUT_PATH%
    echo Tarefa agendada: SistemaArte-PrintAgent
    echo.
) else (
    echo.
    echo [AVISO] Atalho criado, mas nao foi possivel registrar a tarefa agendada.
    echo.
)

if /i not "%~1"=="--no-pause" pause
