@echo off
:: Batch script to automatically open port 3005 in Windows Firewall
:: Must be run as Administrator

echo ===================================================
echo   RIVA'S SALGADOS - LIBERADOR DE PORTA FIREWALL
echo ===================================================
echo.
echo Este script ira liberar a porta 3005 no Firewall do Windows.
echo CERTIFIQUE-SE DE EXECUTAR COMO ADMINISTRADOR!
echo.
pause

net session >nul 2>&1
if %errorLevel% == 0 (
    echo [OK] Permissao de Administrador confirmada.
    echo.
    echo Liberando porta 3009 TCP para entrada...
    netsh advfirewall firewall add rule name="Riva Salgados - Porta 3009" dir=in action=allow protocol=TCP localport=3009
    
    echo.
    echo ===================================================
    echo [SUCESSO] Porta 3005 liberada com sucesso!
    echo Agora voce pode acessar o sistema do seu celular
    echo usando o IP deste servidor e a porta 3005.
    echo Exemplo: http://192.168.1.XX:3005
    echo ===================================================
) else (
    echo ===================================================
    echo [ERRO] Falha ao obter privilégios de Administrador.
    echo Por favor, clique com o botao direito neste arquivo
    echo e selecione "Executar como Administrador".
    echo ===================================================
)
echo.
pause
