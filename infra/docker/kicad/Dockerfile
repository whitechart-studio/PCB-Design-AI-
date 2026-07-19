ARG KICAD_IMAGE=kicad/kicad:9.0.9@sha256:e638b79b0321f29395a5b783e94bb9f3c73303e8da15da27b8f5cb4b67a37729
FROM ${KICAD_IMAGE}

ARG RELEASE_VERSION=development

LABEL org.opencontainers.image.title="PCB Design Platform KiCad CLI" \
      org.opencontainers.image.description="Pinned KiCad CLI runtime for deterministic PCB automation" \
      org.opencontainers.image.version="${RELEASE_VERSION}" \
      org.opencontainers.image.source="https://github.com/whitechart-studio/PCB-Design-AI-"

USER root
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
  && apt-get -o Acquire::ForceIPv4=true update \
  && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::ForceIPv4=true upgrade -y --no-install-recommends \
  && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::ForceIPv4=true install -y --no-install-recommends poppler-utils \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
ENV HOME=/tmp
USER 65532:65532
ENTRYPOINT ["kicad-cli"]
CMD ["version"]
