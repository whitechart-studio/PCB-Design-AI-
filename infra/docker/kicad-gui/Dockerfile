ARG KICAD_IMAGE=kicad/kicad:9.0.9@sha256:e638b79b0321f29395a5b783e94bb9f3c73303e8da15da27b8f5cb4b67a37729
FROM --platform=linux/amd64 ${KICAD_IMAGE}

LABEL org.opencontainers.image.title="PCB Design Platform KiCad Browser GUI" \
      org.opencontainers.image.description="Local-only noVNC desktop for interactive KiCad review"

USER root
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
  && apt-get -o Acquire::ForceIPv4=true update \
  && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::ForceIPv4=true upgrade -y --no-install-recommends \
  && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::ForceIPv4=true install -y --no-install-recommends \
    dbus-x11 \
    fluxbox \
    novnc \
    supervisor \
    websockify \
    x11vnc \
    xvfb \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

COPY infra/docker/kicad-gui/supervisord.conf /etc/supervisor/conf.d/kicad-gui.conf

WORKDIR /workspace
ENV HOME=/tmp
USER 65532:65532
EXPOSE 6080
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/kicad-gui.conf"]
