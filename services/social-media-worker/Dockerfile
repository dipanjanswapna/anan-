FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends clamav ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py ./
RUN useradd --system --uid 10001 worker && mkdir -p /tmp/social-media && chown -R worker:worker /tmp/social-media /app
USER worker
EXPOSE 4100
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "4100"]
