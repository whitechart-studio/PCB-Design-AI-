ARG KICAD_IMAGE=kicad/kicad:9.0.7
FROM --platform=linux/amd64 ${KICAD_IMAGE}

LABEL org.opencontainers.image.title="PCB Design Platform KiCad CLI" \
      org.opencontainers.image.description="Pinned KiCad CLI runtime for deterministic PCB automation"

WORKDIR /workspace
ENTRYPOINT ["kicad-cli"]
CMD ["version"]
