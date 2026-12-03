FROM python:3.12-slim-bookworm

ARG PYTORCH_CUDA=cu126
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /opt/video-depth

COPY requirements.txt .
RUN python -m pip install --no-cache-dir torch==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/${PYTORCH_CUDA} \
    && python -m pip install --no-cache-dir -r requirements.txt

COPY worker.py models.json resolutions.json download_weights.py check_alignment.py ./
USER 10001:10001
ENTRYPOINT ["python", "/opt/video-depth/worker.py"]
