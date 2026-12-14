# MotoTrack Python (FastAPI + SQLite + Leaflet GPS)

Implementasi ulang **MotoTrack** menggunakan Python dengan dukungan **Multi-Kendaraan**, **Peta Interaktif Leaflet + Geolocation GPS**, **SQLite persistence**, **Ekspor CSV aman**, dan konfigurasi siap-deploy.

## Menjalankan Secara Lokal
```powershell
cd mototrack-py
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Atau jalankan:
```powershell
.\start.ps1
```
Buka **`http://127.0.0.1:8000`** (Dokumentasi API otomatis: `http://127.0.0.1:8000/docs`, Healthcheck: `http://127.0.0.1:8000/health`).

## Menjalankan Automated Tests
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

## Deploy ke Cloud / Container
- **Docker**: `docker build -t mototrack-py . && docker run -p 8000:8000 mototrack-py`
- **Render / Railway**: Sudah tersedia `render.yaml` dan `Procfile`.
