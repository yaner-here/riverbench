"""Read and write the repository's frozen external solver answers."""
import gzip
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ANSWERS = HERE / "answers"
SCHEMA_VERSION = 1


def fingerprint(model):
    content = model.read_bytes().replace(b"\r\n", b"\n")
    return {"path": model.relative_to(HERE.parents[1]).as_posix(),
            "sha256": hashlib.sha256(content).hexdigest()}


def load_answer(case, model):
    path = ANSWERS / f"{case}.json.gz"
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        record = json.load(stream)
    if record["schema_version"] != SCHEMA_VERSION or record["case_id"] != case:
        raise ValueError(f"{path}: invalid answer schema or case ID")
    if record["input"] != fingerprint(model):
        raise ValueError(f"{path}: answer does not match {model}")
    return record


def save_answer(case, model, source, reported, answer, strategy):
    path = ANSWERS / f"{case}.json.gz"
    record = dict(schema_version=SCHEMA_VERSION, case_id=case, input=fingerprint(model),
                  source=source, reported=reported, answer=answer, strategy=strategy)
    payload = json.dumps(record, separators=(",", ":"), sort_keys=True, allow_nan=False)
    path.write_bytes(gzip.compress(payload.encode("utf-8"), mtime=0))
    return path
