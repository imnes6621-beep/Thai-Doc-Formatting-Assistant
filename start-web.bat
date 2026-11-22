@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================================
echo   Thai Doc ^& Formatting Assistant
echo   URL: http://localhost:3000
echo   (เปิดหน้าต่างนี้ค้างไว้ขณะใช้งาน / กดปิดเมื่อเลิกใช้)
echo ========================================================
start "" /min cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node server.js
pause
