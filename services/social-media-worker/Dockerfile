FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends clamav clamav-freshclam ffmpeg ca-certificates gosu && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py ./
COPY tests/ ./tests/
COPY entrypoint.sh ./
RUN chmod 755 entrypoint.sh
RUN useradd --system --uid 10001 worker && mkdir -p /tmp/social-media && chown -R worker:worker /tmp/social-media /app
EXPOSE 4100
CMD ["./entrypoint.sh"]
