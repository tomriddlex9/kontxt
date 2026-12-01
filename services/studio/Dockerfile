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
RUN useradd -r -u 10001 app
WORKDIR /workspace/services/studio
COPY --from=build /opt/venv /opt/venv
COPY services/studio/app ./app
COPY packages/contracts /workspace/packages/contracts
COPY db /workspace/db
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
