@echo off
chcp 65001 >nul
setlocal

set "ROOT_DIR=%~dp0"
cd /d "%ROOT_DIR%"

echo ==================================================
echo   Novel Platform Local Full-Stack Launcher
echo ==================================================
echo.

echo [1/4] Checking Docker services (PostgreSQL / Redis / MinIO)...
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

set "LITELLM_LOCAL_MODEL_COST_MAP=True"
set "VITE_USE_MOCK=false"
set "VITE_API_BASE_URL=http://127.0.0.1:8000"

echo [2/4] Starting ARQ Worker...
start "Novel Platform - ARQ Worker" /D "%ROOT_DIR%backend" cmd /k uv run arq app.workers.WorkerSettings

echo [3/4] Starting FastAPI Backend (http://127.0.0.1:8000)...
start "Novel Platform - FastAPI (8000)" /D "%ROOT_DIR%backend" cmd /k uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

echo [4/4] Starting Vite Frontend (http://127.0.0.1:5173, LIVE mode)...
start "Novel Platform - Vite Frontend (5173)" /D "%ROOT_DIR%frontend" cmd /k npm run dev

echo.
echo All services launched in separate windows!
echo Waiting 4 seconds before opening browser...
timeout /t 4 /nobreak >nul
start "" "http://127.0.0.1:5173"

echo Done. You can close this launcher window.
endlocal
