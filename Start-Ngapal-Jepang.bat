@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
title Ngapal Jepang
cd /d "%~dp0"

echo ==========================================
echo   Ngapal Jepang - Launcher Lokal
echo ==========================================
echo.

REM 1. Cek apakah server sudah berjalan di port 3000
powershell -NoProfile -Command "try { $c = New-Object System.Net.Sockets.TcpClient; $ar = $c.BeginConnect('127.0.0.1', 3000, $null, $null); $ok = $ar.AsyncWaitHandle.WaitOne(500, $false); if ($ok -and $c.Connected) { $c.EndConnect($ar); $c.Close(); exit 0 }; $c.Close() } catch {}; exit 1" >nul 2>&1
if not errorlevel 1 goto :already_running

REM 2. Cek ketersediaan Node.js dan npm
where node >nul 2>&1
if errorlevel 1 goto :missing_node
where npm >nul 2>&1
if errorlevel 1 goto :missing_node

REM 3. Setup pertama kali (dilewati pada klik berikutnya)
if not exist "node_modules" (
    echo [1/4] Memasang dependensi aplikasi...
    call npm install
    if errorlevel 1 goto :setup_failed
    echo.
)

if not exist ".env" (
    echo [2/4] Membuat konfigurasi database lokal .env...
    > ".env" echo DATABASE_URL="file:./dev.db"
    echo.
)

if not exist "node_modules\.prisma\client\index.js" (
    echo [3/4] Menyiapkan database SQLite dan Prisma Client...
    call npx prisma db push
    if errorlevel 1 goto :setup_failed
    echo.
) else if not exist "prisma\dev.db" (
    echo [3/4] Membuat file database SQLite lokal...
    call npx prisma db push --skip-generate
    if errorlevel 1 goto :setup_failed
    echo.
)

if not exist ".next\BUILD_ID" (
    echo [4/4] Membangun aplikasi produksi pertama kali...
    call npm run build
    if errorlevel 1 goto :setup_failed
    echo.
)

REM 4. Jalankan server dan buka jendela aplikasi setelah port siap
echo Menjalankan server Ngapal Jepang di http://localhost:3000 ...
echo Jendela aplikasi akan terbuka otomatis setelah server siap.
echo Tutup jendela terminal ini jika Anda ingin mematikan aplikasi.
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$url = 'http://localhost:3000'; for ($i = 0; $i -lt 120; $i++) { try { $c = New-Object System.Net.Sockets.TcpClient; $ar = $c.BeginConnect('127.0.0.1', 3000, $null, $null); $ok = $ar.AsyncWaitHandle.WaitOne(300, $false); if ($ok -and $c.Connected) { $c.EndConnect($ar); $c.Close(); try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -lt 500) { break } } catch {} } else { $c.Close() } } catch {}; Start-Sleep -Milliseconds 500 }; $exe = @(${env:ProgramFiles(x86)}, $env:ProgramFiles) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1; if (-not $exe) { $exe = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1 }; if (-not $exe) { $cmd = Get-Command msedge,chrome -ErrorAction SilentlyContinue | Select-Object -First 1; if ($cmd) { $exe = $cmd.Source } }; if ($exe) { Start-Process -FilePath $exe -ArgumentList ('--app=' + $url) } else { Start-Process $url }"

call npm run start
if errorlevel 1 goto :start_failed
exit /b 0

:already_running
echo Ngapal Jepang sudah berjalan, membuka jendela aplikasi...
powershell -NoProfile -Command "$url = 'http://localhost:3000'; $exe = @(${env:ProgramFiles(x86)}, $env:ProgramFiles) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1; if (-not $exe) { $exe = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1 }; if (-not $exe) { $cmd = Get-Command msedge,chrome -ErrorAction SilentlyContinue | Select-Object -First 1; if ($cmd) { $exe = $cmd.Source } }; if ($exe) { Start-Process -FilePath $exe -ArgumentList ('--app=' + $url) } else { Start-Process $url }"
exit /b 0

:missing_node
echo [ERROR] Node.js dan npm belum terpasang di komputer ini.
echo Silakan unduh dan pasang Node.js versi 20+ ^(LTS^) dari:
echo https://nodejs.org
echo.
pause
exit /b 1

:setup_failed
echo.
echo [ERROR] Proses penyiapan gagal. Periksa pesan error di atas.
pause
exit /b 1

:start_failed
echo.
echo [ERROR] Server gagal dijalankan. Periksa pesan error di atas.
pause
exit /b 1
