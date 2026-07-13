ARG KICAD_IMAGE=kicad/kicad:9.0.7@sha256:4ddaa54d9ead1f1b453e10a8420e0fcfba693e2143ee14b8b9c3b3c63b2a320f
FROM ${KICAD_IMAGE}

ARG RELEASE_VERSION=development

LABEL org.opencontainers.image.title="PCB Design Platform KiCad CLI" \
      org.opencontainers.image.description="Pinned KiCad CLI runtime for deterministic PCB automation" \
      org.opencontainers.image.version="${RELEASE_VERSION}" \
      org.opencontainers.image.source="https://github.com/whitechart-studio/PCB-Design-AI-"

WORKDIR /workspace
ENV HOME=/tmp
USER 65532:65532
ENTRYPOINT ["kicad-cli"]
CMD ["version"]
