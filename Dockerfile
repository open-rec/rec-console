ARG NODE_IMAGE=node:22-alpine
ARG PYTHON_IMAGE=python:3.12-slim
FROM ${NODE_IMAGE} AS frontend

WORKDIR /opt/rec-console/frontend
COPY frontend/package*.json ./
ARG CONSOLE_NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --registry="$CONSOLE_NPM_REGISTRY" --no-fund --no-audit
COPY frontend ./
RUN npm run build

FROM ${PYTHON_IMAGE}

WORKDIR /opt/rec-console
COPY requirements.txt .
ARG CONSOLE_PIP_INDEX_URL=https://pypi.org/simple
RUN pip install --no-cache-dir --index-url "${CONSOLE_PIP_INDEX_URL}" -r requirements.txt
COPY rec_console ./rec_console
COPY --from=frontend /opt/rec-console/frontend/dist ./rec_console/static

EXPOSE 8095
CMD ["uvicorn", "rec_console.main:app", "--host", "0.0.0.0", "--port", "8095"]
