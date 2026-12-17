@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_BIN="
for %%I in (node.exe) do set "NODE_BIN=%%~$PATH:I"
if not defined NODE_BIN goto :need_node
"%NODE_BIN%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto :need_node
pushd "%~dp0" || goto :failed
"%NODE_BIN%" server.mjs --open
if errorlevel 1 (
  popd
  goto :failed
)
popd
exit /b 0

:need_node
echo Fiberbench requires Node.js 22 or later, available on PATH.
echo Install Node.js LTS from nodejs.org or ask your IT administrator.
echo Reopen this folder and double-click Start-Fiberbench.cmd again.
goto :wait

:failed
echo Could not start Fiberbench. Extract the entire ZIP before starting.
echo Check the README for manual startup and troubleshooting.

:wait
if not defined FIBERBENCH_NO_OPEN pause
exit /b 1
