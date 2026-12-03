ARG BASE_IMAGE=registry-1.docker.io/pytorch/pytorch:2.8.0-cuda12.6-cudnn9-runtime
FROM ${BASE_IMAGE}

ARG BREEZE_REVISION=6eba901d1845353802652c708a4740fdfc5baa75
LABEL org.opencontainers.image.source="https://github.com/breezeblue-ai/breeze-tts" \
      org.opencontainers.image.revision="6eba901d1845353802652c708a4740fdfc5baa75"
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 TOKENIZERS_PARALLELISM=false \
    HF_HUB_DISABLE_TELEMETRY=1 HF_HOME=/cache PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update && apt-get install -y --no-install-recommends git libsndfile1 sox ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/breeze
RUN git clone https://github.com/breezeblue-ai/breeze-tts.git . \
    && git checkout --detach ${BREEZE_REVISION} \
    && python -m ensurepip --upgrade \
    && python -m pip install --no-cache-dir torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu126 \
    && python -m pip install --no-cache-dir --no-build-isolation qwen-tts==0.1.1 transformers==4.57.3 \
       'huggingface-hub>=0.34,<1' 'numpy>=2,<3' 'soundfile>=0.13,<1' \
       'fastapi>=0.115,<1' 'uvicorn>=0.30,<1' 'python-multipart>=0.0.18,<1' \
    && python -c "import torch; assert torch.__version__.startswith('2.8.0'); print(torch.cuda.get_arch_list())"
COPY service.py /opt/breeze/service.py
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=5s --start-period=5m --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7860/health', timeout=3)"
ENTRYPOINT ["python", "/opt/breeze/service.py"]
CMD ["/models", "--host", "0.0.0.0", "--port", "7860", "--no-fast-all"]
