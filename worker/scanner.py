"""
KEVIN / PHOTOGRAPHY — NAS Worker Scanner Blueprint (ZSpace Z4 Pro)
------------------------------------------------------------------
Read-only incremental scanner intended for deployment inside the Docker
worker container with `/source:ro` volume mount.
"""

from __future__ import annotations

import hashlib
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

SUPPORTED_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff",
    ".heic", ".heif", ".arw", ".nef", ".cr2", ".cr3", ".dng",
}
IGNORED_FILES = {".DS_Store", "Thumbs.db"}
IGNORED_SUFFIXES = {".xmp", ".aae", ".tmp"}


def file_sha256(path: Path, chunk_size: int = 1024 * 1024) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(chunk_size), b""):
            digest.update(chunk)
    return digest.hexdigest()


def discover_photos(source_root: Path) -> Iterable[Path]:
    for root, dirs, files in os.walk(source_root):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for name in files:
            if name.startswith(".") or name.startswith("._") or name in IGNORED_FILES:
                continue
            p = Path(root) / name
            if p.suffix.lower() in IGNORED_SUFFIXES:
                continue
            if p.suffix.lower() in SUPPORTED_EXTENSIONS:
                yield p


def run_incremental_scan(source_root: Path, db_path: Path) -> dict[str, int]:
    conn = sqlite3.connect(db_path, timeout=30.0)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=15000;")

    scanned = 0
    seen_paths: set[str] = set()
    now_iso = datetime.now(timezone.utc).isoformat()

    for file_path in discover_photos(source_root):
        scanned += 1
        rel = file_path.relative_to(source_root).as_posix()
        seen_paths.add(rel)
        stat = file_path.stat()
        _ = (stat.st_size, now_iso)
        # Compute SHA-256 only for new or changed files in production worker.

    conn.close()
    return {"scanned": scanned, "unique_paths": len(seen_paths)}


if __name__ == "__main__":
    root = Path(os.environ.get("PHOTO_ROOT", "/source"))
    db = Path(os.environ.get("DATABASE_PATH", "/app/data/portfolio.db"))
    print(run_incremental_scan(root, db))
