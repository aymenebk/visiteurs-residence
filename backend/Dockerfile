# Backend API image. Build from the repository root (the backend uses the shared contract package):
#   docker build -f backend/Dockerfile -t visiteurs-backend .
# Configuration comes from the environment (backend/.env.example); photos and exports go to
# PHOTO_DIR / EXPORT_DIR, which should be volumes.
FROM node:24-bookworm-slim

# Typst CLI for the PDF exports (006 research D-1). The fonts are bundled in
# src/exports/templates/fonts and typst runs with --ignore-system-fonts, so none is installed here.
ARG TYPST_VERSION=0.15.1
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl xz-utils \
  && curl -fsSL "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-x86_64-unknown-linux-musl.tar.xz" \
    | tar -xJ -C /opt \
  && ln -s /opt/typst-x86_64-unknown-linux-musl/typst /usr/local/bin/typst \
  && apt-get purge -y curl xz-utils && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY packages/contract/package.json packages/contract/
# Only the backend workspace and what it uses; tsx (a dev dependency) runs the server.
RUN npm ci --workspace backend --include-workspace-root=false --include=dev

COPY packages/contract packages/contract
COPY backend backend

WORKDIR /app/backend
ENV PHOTO_DIR=/data/photos EXPORT_DIR=/data/exports
EXPOSE 3000
CMD ["npm", "run", "start"]
