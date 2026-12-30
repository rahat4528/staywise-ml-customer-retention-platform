# Start StayWise backend (FastAPI) and frontend (Next.js) locally
Write-Host "Starting StayWise backend on http://127.0.0.1:8000 ..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd 'c:\porject 03\StayWise\backend'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"
Write-Host "Starting StayWise frontend on http://127.0.0.1:3000 ..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd 'c:\porject 03\StayWise\frontend'; npm run dev"
