@echo off
rem Pizza Home - Liberador de Porta 3009
chcp 65001 > nul
title Pizza Home - Liberar Porta 3009

echo =======================================================
echo             PIZZA HOME - LIBERADOR DE PORTA
echo =======================================================
echo.
echo Procurando conexoes ativas na porta 3009...
echo.

set found=0

for /f "tokens=5" %%a in ('netstat -aon ^| findstr /r /c:":3009 "') do (
    set found=1
    echo [ALERT] Processo com PID %%a esta bloqueando a porta 3009!
    echo Finalizando processo de forma forcada...
    taskkill /f /pid %%a
    echo.
)

if %found%==0 (
    echo [INFO] A porta 3009 ja esta livre e pronta para uso!
) else (
    echo [SUCCESS] A porta 3009 foi liberada e limpa com sucesso!
)

echo.
echo =======================================================
echo.
pause
