FROM python:3.12-slim AS build
ENV UV_PROJECT_ENVIRONMENT=/opt/venv UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1
RUN pip install --no-cache-dir uv==0.12.18
WORKDIR /workspace/services/studio
COPY services/studio/pyproject.toml services/studio/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY services/studio/app ./app
RUN uv sync --frozen --no-dev

FROM python:3.12-slim
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
# Apply vendor security updates; the source scan retains deferred advisories.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -r -u 10001 app
WORKDIR /workspace/services/studio
COPY --from=build /opt/venv /opt/venv
# Keep SDK source/locks. Fail closed if reviewed nonruntime-source evidence changes.
# See tools/dev/image-scan-policy.json; this does not patch or suppress a runtime dependency.
RUN /opt/venv/bin/python -c "import importlib.metadata as m,pathlib,hashlib,tomllib; d=m.distribution('temporalio'); b=pathlib.Path(d.locate_file('temporalio/bridge')); lock=(b/'Cargo.lock').read_bytes(); assert d.version=='1.37.0'; assert hashlib.sha256(lock).hexdigest()=='1706d4676f48813a02b0536e6efe87bd8dd69fc89cc5658bcb341fa28d13be60'; assert not any(p['name']=='aws-smithy-json' for p in tomllib.loads(lock.decode())['package'])"
COPY services/studio/app ./app
COPY packages/contracts /workspace/packages/contracts
COPY db /workspace/db
COPY services/orchestrator/manifests /workspace/services/orchestrator/manifests
RUN python -c "from pathlib import Path; import json; p=Path('/workspace/services/orchestrator/manifests'); [json.loads((p / (name + '.source.json')).read_text()) for name in ('ctx_wfa', 'ctx_pl_elig')]"
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
