@echo off
rem Pizza Home - Inicializador do Sistema
chcp 65001 > nul
title Pizza Home - Inicializador do Sistema

echo =======================================================
echo          PIZZA HOME - INICIALIZADOR DO SISTEMA
echo =======================================================
echo.

rem Verifica se o Node.js esta instalado
where node >nul 2>nul
if errorlevel 1 goto :no_node

rem Auto instala pacotes se node_modules estiver faltando
if not exist node_modules goto :install_deps
goto :run_app

:install_deps
echo [INFO] Pasta 'node_modules' nao encontrada.
echo Instalando dependencias (Express, MySQL2, CORS)...
echo Isso pode levar alguns segundos, aguarde...
call npm install
if errorlevel 1 goto :install_error
echo.
echo [SUCCESS] Dependencias instaladas com sucesso!
echo.

:run_app
rem =======================================================
rem CONFIGURAÇÃO DO BANCO DE DADOS LOCAL (HEIDISQL / MYSQL)
rem Se o seu MySQL local exige senha, preencha abaixo:
rem =======================================================
set DB_HOST=127.0.0.1
set DB_USER=root
set DB_PASSWORD=svi70iq4
set DB_PORT=3306
set DB_NAME=PizzaHomePira

echo [INFO] Iniciando o servidor Node.js na porta 3009...
echo Conectando ao banco de dados MySQL: "PizzaHomePira"...
echo.

rem Abre o navegador automaticamente
start "" "http://localhost:3009"

rem Inicia o servidor Express
node server.js
if errorlevel 1 goto :run_error
goto :end

:no_node
echo [ERRO] O Node.js nao foi localizado no seu computador.
echo Por favor, instale o Node.js para rodar o sistema!
echo Baixe em: https://nodejs.org/
echo.
pause
exit /b

:install_error
echo [ERRO] Houve uma falha ao instalar as dependencias via npm.
echo.
pause
exit /b

:run_error
echo.
echo [ERRO] O servidor Node.js fechou inesperadamente.
echo Isso costuma acontecer se:
echo 1. A porta 3009 ja estiver ocupada por outro processo.
echo 2. Seu banco de dados MySQL (HeidiSQL) nao esta ativo.
echo.
echo DICA: Se a porta estiver presa, execute o 'liberar_porta_3009.bat'
echo e depois tente abrir este inicializador novamente!
echo.
pause
exit /b

:end
pause
