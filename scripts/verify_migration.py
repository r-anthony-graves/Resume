"""Checks for the move to the static site: compare two copies of the data, and check that every achievement
and certification survived the export.

Read-only: databases are opened with mode=ro, files are only read (SHA-256), nothing is copied or changed.
Output and return values hold ids, counts, field names and file names only, never resume text."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sqlite3
import sys
from pathlib import Path

from export_from_django import ALLOWED_EXTENSIONS, ExportError, _check_stored_name

TABLES = ["resume_personalinfo", "resume_education", "resume_workexperience", "resume_skill",
          "resume_certification", "resume_project", "resume_achievement", "resume_codesample",
          "resume_projectframework", "resume_projectdemo"]
SKIP_COLS = {"created_at", "updated_at"}
CARD_ID = re.compile(r'data-achievement="([^"]*)"')


def _ro(path):
    """Open an existing database read-only (mode=ro never creates a file)."""
    return sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)


def _sha_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _row_hashes(con, table) -> dict:
    """id -> hash of the row's columns. Only hashes leave this function, never values."""
    con.row_factory = sqlite3.Row
    out = {}
    for r in con.execute(f"SELECT * FROM {table}"):
        d = {k: r[k] for k in r.keys() if k not in SKIP_COLS}
        out[str(d.get("id"))] = hashlib.sha256(json.dumps(d, sort_keys=True, default=str).encode()).hexdigest()
    return out


def _row_hashes_or_none(con, table):
    """Like _row_hashes, but None when the table does not exist (an older database). Other errors still raise."""
    try:
        return _row_hashes(con, table)
    except sqlite3.OperationalError as e:
        if str(e).startswith("no such table"):
            return None
        raise


def _files(media) -> dict:
    media = Path(media)
    return {p.relative_to(media).as_posix(): _sha_file(p) for p in sorted(media.rglob("*")) if p.is_file()}


def compare_copies(db_a, media_a, db_b, media_b) -> dict:
    """Which rows and files exist in only one copy, and which differ. a is the local copy, b the live copy.
    Rows are reported by id, files by name, tables by count."""
    tables = {}
    ca, cb = _ro(db_a), _ro(db_b)
    try:
        for t in TABLES:
            a, b = _row_hashes_or_none(ca, t), _row_hashes_or_none(cb, t)
            missing = [side for side, rows in (("a", a), ("b", b)) if rows is None]
            if missing:
                # a table that one copy lacks is a difference in itself; its rows are not compared
                tables[t] = {"count_a": None if a is None else len(a), "count_b": None if b is None else len(b),
                             "only_a": [], "only_b": [], "changed": [], "missing_in": missing}
                continue
            tables[t] = {"count_a": len(a), "count_b": len(b),
                         "only_a": sorted(set(a) - set(b)), "only_b": sorted(set(b) - set(a)),
                         "changed": sorted(k for k in set(a) & set(b) if a[k] != b[k]), "missing_in": []}
    finally:
        ca.close()
        cb.close()
    fa, fb = _files(media_a), _files(media_b)
    files = {"only_a": sorted(set(fa) - set(fb)), "only_b": sorted(set(fb) - set(fa)),
             "different": sorted(k for k in set(fa) & set(fb) if fa[k] != fb[k])}
    return {"tables": tables, "files": files}


def compare_is_clean(r: dict) -> bool:
    return (all(not v["only_a"] and not v["only_b"] and not v["changed"] and not v["missing_in"]
                for v in r["tables"].values())
            and not any(r["files"].values()))


def _s(v):
    return "" if v is None else str(v)


def _d(v):
    return v if v else None


def _base(stored):
    return Path(str(stored).replace("\\", "/")).name if stored else None


# One entry per section checked. wants() turns a database row into the values resume.json must hold.
SECTIONS = {
    "achievement": {
        "table": "resume_achievement", "key": "achievements", "sub": "achievements", "file_col": "image",
        "file_key": "file",
        "wants": lambda r: {"title": _s(r["title"]), "description": _s(r["description"]),
                            "date_achieved": _d(r["date_achieved"])},
    },
    "certification": {
        "table": "resume_certification", "key": "certifications", "sub": "certifications",
        "file_col": "certificate_file", "file_key": "certificate_file",
        "wants": lambda r: {"name": _s(r["name"]), "issuing_organization": _s(r["issuing_organization"]),
                            "completion_date": _d(r["completion_date"]), "credential_url": _s(r["credential_url"]),
                            "description": _s(r["description"])},
    },
}


def _check_section(kind, spec, rows, data, media, site_dir, skipped_ids, fails, notes):
    """Compare one table with its resume.json section and every file it references. Messages carry ids,
    field names and file names only."""
    items = {str(a["id"]): a for a in data.get(spec["key"], [])}
    sub, file_key = spec["sub"], spec["file_key"]
    if len(rows) != len(items):
        fails.append(f"count: database has {len(rows)} {kind}s, resume.json has {len(items)}")
    ids = {str(r["id"]) for r in rows}
    for extra in sorted(set(items) - ids):
        fails.append(f"{kind} {extra} is in resume.json but not in the database")
    referenced = set()
    for r in rows:
        rid, stored = str(r["id"]), r[spec["file_col"]]
        item = items.get(rid)
        skipped = rid in skipped_ids.get(kind, ())
        if item is None:
            fails.append(f"{kind} {rid} is missing from resume.json")
        else:
            for k, want in spec["wants"](r).items():
                if item.get(k) != want:
                    fails.append(f"{kind} {rid}: {k} differs from the database")
            if skipped:
                if item.get(file_key) is not None:
                    fails.append(f"{kind} {rid}: skipped, so {file_key} must be null in resume.json")
            elif item.get(file_key) != _base(stored):
                fails.append(f"{kind} {rid}: {file_key} differs from the database")
        if not stored or skipped:
            continue
        try:
            src = _check_stored_name(stored, media)
        except ExportError:
            fails.append(f"{kind} {rid}: file name or type is not allowed (only {', '.join(ALLOWED_EXTENSIONS)})")
            continue
        name = src.name
        referenced.add(name)
        dst = site_dir / "public" / sub / name
        src_ok = src.is_file()
        if not src_ok:
            fails.append(f"{kind} {rid}: {name} is not in media")
        elif src.stat().st_size == 0:
            fails.append(f"{kind} {rid}: {name} is empty in media")
            src_ok = False
        if not dst.is_file():
            fails.append(f"{kind} {rid}: {name} is not in site/public/{sub}")
        elif src_ok and _sha_file(src) != _sha_file(dst):
            fails.append(f"{kind} {rid}: {name} in site/public/{sub} is not byte-identical to the original")
    # Files nobody points at: the export copies them (allowed types only), so they must be on the site too.
    expected = set(referenced)
    folder = media / sub
    if folder.is_dir():
        for f in sorted(folder.iterdir()):
            if not f.is_file() or f.name in referenced:
                continue
            if f.suffix not in ALLOWED_EXTENSIONS:
                notes.append(f"{sub}/{f.name}: type not allowed, the export does not copy it (ignored)")
                continue
            expected.add(f.name)
            dst = site_dir / "public" / sub / f.name
            if not dst.is_file():
                fails.append(f"unreferenced file {sub}/{f.name} was not copied to site/public/{sub}")
            elif _sha_file(f) != _sha_file(dst):
                fails.append(f"unreferenced file {sub}/{f.name} is not byte-identical in site/public/{sub}")
    site_folder = site_dir / "public" / sub
    if site_folder.is_dir():
        for f in sorted(site_folder.iterdir()):
            if f.is_file() and f.name not in expected:
                fails.append(f"extra file {sub}/{f.name} in site/public is not in the database or media")


def preservation_report(db, media, site_dir, dist_dir=None, skipped_certificate_ids=(),
                        skipped_achievement_ids=()) -> dict:
    """Run every preservation check. Returns {"failures": [...], "skipped": [certification ids],
    "skipped_achievements": [achievement ids], "notes": [...]}."""
    fails, notes = [], []
    media, site_dir = Path(media), Path(site_dir)
    skipped_ids = {str(i) for i in skipped_certificate_ids}
    skipped_ach_ids = {str(i) for i in skipped_achievement_ids}
    con = _ro(db)
    con.row_factory = sqlite3.Row
    try:
        rows = {k: [dict(r) for r in con.execute(f"SELECT * FROM {s['table']}")] for k, s in SECTIONS.items()}
    finally:
        con.close()
    data = json.loads((site_dir / "src/content/resume.json").read_text(encoding="utf8"))
    cert_ids = {str(r["id"]) for r in rows["certification"]}
    for i in sorted(skipped_ids - cert_ids):
        fails.append(f"skipped id {i[:40]} is not a certification in the database")
    ach_ids = {str(r["id"]) for r in rows["achievement"]}
    for i in sorted(skipped_ach_ids - ach_ids):
        fails.append(f"skipped id {i[:40]} is not an achievement in the database")
    skips = {"certification": skipped_ids, "achievement": skipped_ach_ids}
    for kind, spec in SECTIONS.items():
        _check_section(kind, spec, rows[kind], data, media, site_dir, skips, fails, notes)
    if dist_dir is None:
        notes.append("rendered check not run (no dist folder given)")
    else:
        page = Path(dist_dir) / "resume" / "achievements" / "index.html"
        if not page.is_file():
            fails.append("rendered: page not found at resume/achievements/index.html")
        else:
            cards = CARD_ID.findall(page.read_text(encoding="utf8"))
            want = {str(r["id"]) for r in rows["achievement"]}
            if len(cards) != len(rows["achievement"]):
                fails.append(f"rendered: the page shows {len(cards)} achievements, the database has "
                             f"{len(rows['achievement'])}")
            for i in sorted(want - set(cards)):
                fails.append(f"rendered: no card for achievement {i}")
            for i in sorted(set(cards) - want):
                fails.append(f"rendered: card for unknown achievement id {i[:40]}")
    return {"failures": fails, "skipped": sorted(skipped_ids & cert_ids),
            "skipped_achievements": sorted(skipped_ach_ids & ach_ids), "notes": notes}


def check_preservation(db, media, site_dir, dist_dir=None, skipped_certificate_ids=(),
                       skipped_achievement_ids=()) -> list:
    """The preservation checks for achievements and certifications. Returns the failures (ids, field names
    and file names only); an empty list means every check passed. dist_dir is the built site's folder: the
    achievements page is read from <dist_dir>/resume/achievements/index.html. None skips that check."""
    return preservation_report(db, media, site_dir, dist_dir, skipped_certificate_ids,
                               skipped_achievement_ids)["failures"]


def _join(ids) -> str:
    return ", ".join(ids)


def _run_compare(a) -> int:
    r = compare_copies(a.db_a, a.media_a, a.db_b, a.media_b)
    for t, v in r["tables"].items():
        if v["missing_in"]:
            print(f"{t}: table missing in {' and '.join(v['missing_in'])}")
        elif v["only_a"] or v["only_b"] or v["changed"] or v["count_a"] != v["count_b"]:
            print(f"{t}: rows a={v['count_a']} b={v['count_b']}")
            for label, key in (("only in a", "only_a"), ("only in b", "only_b"), ("changed", "changed")):
                if v[key]:
                    print(f"  {label}: {_join(v[key])}")
    for label, key in (("files only in a", "only_a"), ("files only in b", "only_b"), ("files that differ", "different")):
        if r["files"][key]:
            print(f"{label}: {_join(r['files'][key])}")
    if compare_is_clean(r):
        print(f"the two copies match ({len(r['tables'])} tables compared)")
        return 0
    print("the two copies differ")
    return 1


def _run_check(a) -> int:
    skipped = list(a.skipped_certificate_id)
    if a.report:
        rep = json.loads(Path(a.report).read_text(encoding="utf8"))
        skipped += [str(x["id"]) for x in rep.get("skipped_certificate_files", [])]  # ids only
    skipped_ach = list(a.skipped_achievement_id)
    if a.report:
        skipped_ach += [str(x["id"]) for x in rep.get("skipped_achievement_files", [])]  # ids only
    r = preservation_report(a.db, a.media, a.site, a.dist, skipped, skipped_ach)
    for i in r["skipped"]:
        print(f"skipped certificate {i} (file not on this PC; certificate_file is null)")
    for i in r["skipped_achievements"]:
        print(f"skipped achievement {i} (file not on this PC; file is null)")
    for n in r["notes"]:
        print(f"note: {n}")
    for f in r["failures"]:
        print(f"FAIL: {f}")
    if r["failures"]:
        print(f"FAILED: {len(r['failures'])} problem(s)")
        return 1
    print("all achievement and certification checks passed")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("compare", help="compare two copies of the database and media (read-only)")
    for x in ("db-a", "media-a", "db-b", "media-b"):
        c.add_argument(f"--{x}", required=True)
    k = sub.add_parser("check", help="check every achievement and certification survived the export")
    for x in ("db", "media", "site"):
        k.add_argument(f"--{x}", required=True)
    k.add_argument("--dist", help="the built site folder; reads resume/achievements/index.html in it")
    k.add_argument("--skipped-certificate-id", action="append", default=[], metavar="ID",
                   help="a certification whose file was skipped by the export (repeatable)")
    k.add_argument("--skipped-achievement-id", action="append", default=[], metavar="ID",
                   help="an achievement whose file was skipped by the export (repeatable)")
    k.add_argument("--report", help="the export report; its skipped_certificate_files and "
                                    "skipped_achievement_files ids are used")
    a = ap.parse_args(argv)
    try:
        return _run_compare(a) if a.cmd == "compare" else _run_check(a)
    except (TypeError, AttributeError) as e:
        # valid JSON of the wrong shape: name the exception type only, never echo values
        print(f"ERROR: {type(e).__name__}: resume.json or the export report has an unexpected shape",
              file=sys.stderr)
        return 2
    except (OSError, sqlite3.Error, ValueError, KeyError) as e:
        print(f"ERROR: {type(e).__name__}: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
