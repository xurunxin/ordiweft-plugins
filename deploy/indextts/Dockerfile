# syntax=docker/dockerfile:1.7
# Supply a clean indextts-agent checkout as the named build context itt_source.
# GPU and transport fixture are intentionally separate targets.
FROM python:3.11-slim AS fixture
LABEL org.opencontainers.image.source="https://github.com/xurunxin/indextts-agent" org.opencontainers.image.revision="b4af91f4ba7c2d8cccd613b041b221cdb338a7c0" org.opencontainers.image.description="Transport fixture only; produces synthetic tones, not speech"
COPY --from=itt_source /pyproject.toml /opt/agent/pyproject.toml
COPY --from=itt_source /src /opt/agent/src
RUN pip install --no-cache-dir '/opt/agent[server]'
EXPOSE 8095
ENTRYPOINT ["itt"]
CMD ["--home", "/data", "serve", "--host", "0.0.0.0", "--engine", "test"]

FROM nvidia/cuda:12.6.3-cudnn-runtime-ubuntu22.04 AS gpu
LABEL org.opencontainers.image.source="https://github.com/xurunxin/indextts-agent" org.opencontainers.image.revision="b4af91f4ba7c2d8cccd613b041b221cdb338a7c0"
ENV DEBIAN_FRONTEND=noninteractive PYTHONUNBUFFERED=1 PYTHONUTF8=1 UV_LINK_MODE=copy
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git libsndfile1 ffmpeg libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.12.9 /uv /uvx /bin/
ARG INDEXTTS_REVISION=ee40fa7d6c6b8a2c7f06105f9f1e65775b74868c
ARG PYTORCH_INDEX=https://download.pytorch.org/whl/cu126
RUN git clone --no-checkout --filter=blob:none https://github.com/index-tts/index-tts.git /opt/indextts && cd /opt/indextts && git checkout --detach ${INDEXTTS_REVISION}
WORKDIR /opt/indextts
# cu126 retains Pascal support required by GTX 1080 Ti deployments.
# Keep PyTorch's index explicit, so it cannot shadow ordinary PyPI packages.
# This image only targets Linux x86_64; do not resolve unused ARM/macOS extras.
RUN sed -i "s#https://download.pytorch.org/whl/cu128#${PYTORCH_INDEX}#g" pyproject.toml && printf '\n[tool.uv]\nenvironments = ["sys_platform == '\''linux'\'' and platform_machine == '\''x86_64'\''"]\n' >> pyproject.toml && uv sync --no-dev --python 3.11
COPY --from=itt_source /pyproject.toml /opt/agent/pyproject.toml
COPY --from=itt_source /src /opt/agent/src
# Upstream pins OpenCV 4.9 (NumPy 1 ABI) alongside NumPy 2.2.6.
# Override only that binary wheel; otherwise transformers image imports fail.
RUN uv pip install --python /opt/indextts/.venv/bin/python '/opt/agent[server]' && uv pip install --python /opt/indextts/.venv/bin/python --no-deps opencv-python==4.12.0.88 && /opt/indextts/.venv/bin/python -c "import cv2,numpy,torch; from indextts.infer_v2_5 import IndexTTS2; print('IndexTTS inference imports verified', cv2.__version__, numpy.__version__, torch.__version__)"
ENV PATH=/opt/indextts/.venv/bin:$PATH
EXPOSE 8095
HEALTHCHECK --interval=30s --timeout=5s --start-period=10m CMD python -c "import json,urllib.request; assert json.load(urllib.request.urlopen('http://127.0.0.1:8095/health'))['state']=='ready'"
ENTRYPOINT ["itt"]
CMD ["--home", "/data", "serve", "--host", "0.0.0.0", "--upstream", "/opt/indextts", "--model-dir", "/models", "--no-bf16", "--qwen-emotion"]
