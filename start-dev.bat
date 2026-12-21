@echo off
chcp 65001 >nul
setlocal

set "ROOT_DIR=%~dp0"
cd /d "%ROOT_DIR%"

echo ==================================================
echo   Novel Platform v1.5 Full-Stack Launcher (LIVE)
echo ==================================================
echo.

echo [1/5] Checking Docker services (PostgreSQL / Redis / MinIO)...
docker info >nul 2>&1
if errorlevel 1 (
    echo Docker Desktop is not running. Attempting to start Docker Desktop...
    docker desktop start
    if errorlevel 1 (
        echo [ERROR] Please start Docker Desktop manually and re-run this script.
        pause
        exit /b 1
    )
)

docker compose up -d postgres redis minio
if errorlevel 1 (
    echo [ERROR] docker compose up -d postgres redis minio failed.
    pause
    exit /b 1
)

echo [2/5] Applying v1.5 / v1.6 incremental PostgreSQL DDL (idempotent)...
powershell -NoProfile -Command "for ($i=0; $i -lt 15; $i++) { docker compose exec -T postgres pg_isready -U novel -d novel_db *> $null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep -Seconds 1 }"
docker compose exec -T postgres psql -U novel -d novel_db -v ON_ERROR_STOP=1 < "%ROOT_DIR%backend\migrations\v15_prewriting_outline.sql"
if errorlevel 1 (
    echo [WARN] Could not apply v15 migration via docker compose exec; continuing...
)
docker compose exec -T postgres psql -U novel -d novel_db -v ON_ERROR_STOP=1 < "%ROOT_DIR%backend\migrations\v16_trend_style_profile.sql"
if errorlevel 1 (
    echo [WARN] Could not apply v16 migration via docker compose exec; continuing...
)
docker compose exec -T postgres psql -U novel -d novel_db -v ON_ERROR_STOP=1 < "%ROOT_DIR%backend\migrations\v17_book_templates.sql"
if errorlevel 1 (
    echo [WARN] Could not apply v17 migration via docker compose exec; continuing...
)

echo [3/5] Stopping any stale Novel Platform processes...
taskkill /FI "WINDOWTITLE eq Novel Platform - *" /F /T >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and ($_.CommandLine -match 'app\.workers\.WorkerSettings' -or ($_.CommandLine -match 'app\.main:app' -and $_.CommandLine -match '8000') -or ($_.CommandLine -match 'novel-platform' -and $_.CommandLine -match 'vite')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"

set "FRONTEND_PORT=5173"
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "foreach ($p in 5173..5179) { if (-not (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)) { $p; break } }"`) do set "FRONTEND_PORT=%%P"

set "LITELLM_LOCAL_MODEL_COST_MAP=True"
set "VITE_USE_MOCK=false"
set "VITE_API_BASE_URL=http://127.0.0.1:8000"

echo [4/5] Launching ARQ Worker, FastAPI (:8000 + /mcp/), and Vite (:%FRONTEND_PORT% LIVE)...
start "Novel Platform - ARQ Worker" /D "%ROOT_DIR%backend" cmd /k uv run arq app.workers.WorkerSettings
start "Novel Platform - FastAPI (8000)" /D "%ROOT_DIR%backend" cmd /k uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
start "Novel Platform - Vite Frontend (%FRONTEND_PORT%)" /D "%ROOT_DIR%frontend" cmd /k npm run dev -- --port %FRONTEND_PORT% --strictPort

echo [5/5] Waiting for backend and frontend ports to become ready...
powershell -NoProfile -Command "for ($i=0; $i -lt 20; $i++) { $ok1 = Test-NetConnection 127.0.0.1 -Port 8000 -WarningAction SilentlyContinue | Select-Object -ExpandProperty TcpTestSucceeded; $ok2 = Test-NetConnection 127.0.0.1 -Port %FRONTEND_PORT% -WarningAction SilentlyContinue | Select-Object -ExpandProperty TcpTestSucceeded; if ($ok1 -and $ok2) { break }; Start-Sleep -Seconds 1 }"
start "" "http://127.0.0.1:%FRONTEND_PORT%"

echo.
echo All Novel Platform v1.5 services launched!
echo - Backend API / MCP : http://127.0.0.1:8000  (/mcp/, /api/v1/prewriting/*, /api/v1/books/*/outline/*)
echo - Frontend (LIVE)   : http://127.0.0.1:%FRONTEND_PORT%
endlocal
