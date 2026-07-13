"""Create a byte-reproducible installable source archive for the KiCad IPC bridge."""

from __future__ import annotations

import gzip
import io
import re
import sys
import tarfile
from pathlib import Path


def main() -> None:
    if len(sys.argv) != 4:
        raise SystemExit("usage: build-bridge-archive.py SOURCE OUTPUT VERSION")
    source = Path(sys.argv[1]).resolve()
    output = Path(sys.argv[2]).resolve()
    version = sys.argv[3]
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version):
        raise SystemExit("release version is not valid semver")
    files = sorted(
        path for path in source.rglob("*")
        if path.is_file() and "__pycache__" not in path.parts and path.suffix not in {".pyc", ".pyo"}
    )
    output.parent.mkdir(parents=True, exist_ok=True)
    root = f"pcb-kicad-ipc-bridge-{version}"
    raw_tar = io.BytesIO()
    with tarfile.open(fileobj=raw_tar, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        for path in files:
            relative = path.relative_to(source).as_posix()
            data = path.read_bytes()
            if relative == "pyproject.toml":
                text = data.decode("utf-8")
                text, count = re.subn(
                    r'(?m)^version = "[^"]+"$', f'version = "{version}"', text, count=1
                )
                if count != 1:
                    raise SystemExit("bridge pyproject version field is missing")
                data = text.encode("utf-8")
            info = tarfile.TarInfo(f"{root}/{relative}")
            info.size = len(data)
            info.mtime = 0
            info.mode = 0o644
            info.uid = info.gid = 0
            info.uname = info.gname = "root"
            archive.addfile(info, io.BytesIO(data))
    with output.open("wb") as destination:
        with gzip.GzipFile(filename="", mode="wb", fileobj=destination, mtime=0) as compressed:
            compressed.write(raw_tar.getvalue())


if __name__ == "__main__":
    main()
