# API (FastAPI) nad PostGIS. Build kontext je koreň repozitára (docker-compose.yml), aby sa do image
# dostali aj kurátorské dáta data/seed/ – API z nich číta názvy krajov a kategórií (/regions, /categories, T4-16).
# Bez nich vracali tieto endpointy v kontajneri 500 – odhalil to záťažový test k6 (T4-13).
FROM python:3.12-slim

WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/pipelines ./pipelines
# app/repositories/{regions,categories}.py hľadajú <koreň>/data/seed (parents[3] od /srv/app/repositories)
COPY data/seed /data/seed

ENV REPOSITORY=postgis
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
