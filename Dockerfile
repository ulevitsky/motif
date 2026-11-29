# --- frontend build ---
FROM node:24-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# --- backend image ---
FROM python:3.14-slim
WORKDIR /srv
COPY backend/app app/
COPY backend/pyproject.toml ./
RUN pip install --no-cache-dir .
COPY backend/alembic.ini ./
COPY backend/alembic alembic/
COPY --from=frontend /app/frontend/dist /srv/static

ENV MOTIF_STATIC_DIR=/srv/static \
    MOTIF_DATA_DIR=/data
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000"]
