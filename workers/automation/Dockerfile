FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg gosu && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY render.py service.py ./
RUN ffmpeg -v error -f lavfi -i testsrc2=size=180x320:rate=15 -f lavfi -i sine=frequency=440 -t 2 -c:v libx264 -c:a aac /tmp/test.mp4 && python render.py /tmp/test.mp4 /tmp/export.mp4 --duration 15 --width 720 && rm /tmp/test.mp4 /tmp/export.mp4
RUN useradd --uid 10001 --create-home worker && mkdir /data && chown worker:worker /data
ENV AUTOMATION_DATA_DIR=/data
EXPOSE 8080
CMD ["sh","-c","mkdir -p /data/approved /data/clips && chown -R worker:worker /data && exec gosu worker gunicorn --workers 1 --threads 4 --bind 0.0.0.0:8080 service:app"]
