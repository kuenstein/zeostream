FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg gosu fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY render.py media.py media_sources.py service.py staging_verify.py backup_verify.py promotion.py promotion_verify.py facebook_handoff.py recurring_publisher.py remote_catalog.py test_*.py ./
# Fail the build before a release if auth, recovery, cleanup or HLS export regresses.
RUN python -m unittest -v
RUN useradd --uid 10001 --create-home worker && mkdir /data && chown worker:worker /data
ENV AUTOMATION_DATA_DIR=/data
EXPOSE 8080
CMD ["sh","-c","mkdir -p /data/approved /data/clips && chown -R worker:worker /data && exec gosu worker sh -c '(python staging_verify.py || :) & exec gunicorn --workers 1 --threads 4 --bind 0.0.0.0:8080 service:app'"]

