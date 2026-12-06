FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY render.py service.py ./
RUN useradd --uid 10001 --create-home worker && mkdir /data && chown worker:worker /data
USER worker
ENV AUTOMATION_DATA_DIR=/data
EXPOSE 8080
CMD ["gunicorn","--workers","1","--threads","4","--bind","0.0.0.0:8080","service:app"]
