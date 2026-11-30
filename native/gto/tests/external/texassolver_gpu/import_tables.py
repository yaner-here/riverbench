"""Rebuild the offline fixture from a clean TexasSolverGPU checkout."""
import argparse
import gzip
import json
from pathlib import Path
import subprocess

REVISION = "02b4e03f7f3ef1dbdefc2884e82ffcaa5b99033d"
FIXTURE = Path(__file__).with_name("preflop-tables.json.gz")
INDEXES = ("6max", "spin_go_hu", "spin_go_3h")


def import_tables(source, destination):
    # Read the pinned Git tree directly, independent of checkout line endings
    # and local changes.
    def git(*args):
        return subprocess.check_output(["git", "-C", str(source), *args])

    paths = git("ls-tree", "-r", "-z", "--name-only", REVISION, "ranges").decode().split("\0")
    paths = sorted(path for path in paths if path.endswith(".txt"))
    with subprocess.Popen(["git", "-C", str(source), "cat-file", "--batch"],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as blobs:
        def read(path):
            blobs.stdin.write(f"{REVISION}:{path}\n".encode())
            blobs.stdin.flush()
            _, kind, length = blobs.stdout.readline().split()
            assert kind == b"blob", path
            payload = blobs.stdout.read(int(length))
            assert blobs.stdout.read(1) == b"\n", path
            return payload.decode("ascii")

        tables = {path.removeprefix("ranges/"): read(path) for path in paths}
        indexes = {index: read(f"quick_start/{index}.jsonl") for index in INDEXES}
        blobs.stdin.close()
        assert blobs.wait() == 0

    payload = json.dumps({"revision": REVISION, "tables": tables, "quick_start": indexes},
                         sort_keys=True, separators=(",", ":")).encode("ascii")
    with destination.open("wb") as output:
        with gzip.GzipFile(filename="", fileobj=output, mode="wb", mtime=0) as compressed:
            compressed.write(payload)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=FIXTURE)
    args = parser.parse_args()
    import_tables(args.source, args.output)
