ARG KICAD_IMAGE=kicad/kicad:9.0.7
FROM --platform=linux/amd64 ${KICAD_IMAGE}

LABEL org.opencontainers.image.title="PCB Design Platform KiCad Browser GUI" \
      org.opencontainers.image.description="Local-only noVNC desktop for interactive KiCad review"

USER root
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    dbus-x11 \
    fluxbox \
    novnc \
    supervisor \
    websockify \
    x11vnc \
    xvfb \
  && rm -rf /var/lib/apt/lists/*

COPY infra/docker/kicad-gui/supervisord.conf /etc/supervisor/conf.d/kicad-gui.conf

WORKDIR /workspace
EXPOSE 6080
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/kicad-gui.conf"]
