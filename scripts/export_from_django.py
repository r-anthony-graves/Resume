"""One-time export of the Django resume database to site/src/content/resume.json.

Read-only: the database is opened with mode=ro and is never written to. Files are copied byte for byte
and checked by SHA-256. Refuses to run unless approved=True (Ray's yes in chat; the CLI flag is
--ray-approved). Table and column names come from resume/models.py (app label `resume`).
Nothing is written unless every check passes first."""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import shutil
import sqlite3
import sys
from pathlib import Path, PurePosixPath

ALLOWED_EXTENSIONS = (".pdf", ".png", ".jpg", ".jpeg")  # lowercase only: the schema pattern is case-sensitive


# The old landing-page copy: it was hard-coded in site/src/pages/index.astro. The Django database has no
# landing text, so the export carries it over once into the "landing" block of resume.json. After that
# resume.json is the only place it lives (it is edited there, not here). Plain characters, no HTML.
LANDING_FROM_DJANGO_TEMPLATE = {
    "lede": (
        "I translate business needs into working software. Over 15 years I have built "
        "and supported systems for government, healthcare, and corporate teams."
    ),
    "highlights": [
        {"title": "15+ years", "detail": "implementing business solutions"},
        {"title": "B.S. Information Technology", "detail": "Purdue Global University, 2024"},
        {"title": "Google Data Analytics", "detail": "Professional Certificate"},
    ],
    "journey_title": "My journey in technology and innovation",
    "journey": [
        {
            "title": "Foundations in Innovation",
            "body": (
                "My journey into technology began in the public sector, where a "
                "fascination with problem-solving sparked a transformative career path. "
                "This early experience blossomed into a robust career journey spanning "
                "multiple sectors including government, healthcare, and corporate "
                "environments."
            ),
            "tag": "Core: Proficient Across Diverse Programming Ecosystems",
        },
        {
            "title": "Technical Leadership",
            "body": (
                "Leading teams through complex technical challenges has been a cornerstone "
                "of my career. By fostering collaboration and innovation, I've helped "
                "organizations transform their technological landscape and achieve "
                "significant milestones in their digital journey."
            ),
            "tag": "Leadership: Building High-Performance Teams",
        },
        {
            "title": "Architecture & Design",
            "body": (
                "Designing scalable solutions requires both technical expertise and "
                "strategic thinking. My approach combines modern architectural patterns "
                "with practical implementation strategies to create robust, maintainable "
                "systems."
            ),
            "tag": "Systems: Scalable Architecture Design",
        },
        {
            "title": "Quality Assurance & Testing",
            "body": (
                "My professional development includes Board Infinity's Software Testing "
                "Fundamentals for ISTQB Exams Prep specialization, completed May 2026, "
                "encompassing static testing principles, test management practices, and "
                "ISTQB Foundation Level concepts."
            ),
            "tag": "Quality: Validating Systems Before They Ship",
        },
    ],
}


class ExportError(Exception):
    pass


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _rows(con, sql, *args):
    return [dict(r) for r in con.execute(sql, args)]


def _s(v):
    """NULL text becomes "" (the schema types these fields as plain strings)."""
    return "" if v is None else str(v)


def _date(v):
    return v if v else None


def _check_stored_name(stored: str, media_dir: Path) -> Path:
    """Validate a file name stored in the database and return its path under media_dir.
    Refuses absolute paths, drive letters, backslashes, '..' parts and extensions outside the allowed list."""
    p = PurePosixPath(stored)
    bad = (
        "\\" in stored or ":" in stored or p.is_absolute() or ".." in p.parts or "\x00" in stored
        or not p.name or p.name in (".", "..")
    )
    if bad:
        raise ExportError(f"unsafe file name in the database, refused: {stored!r}")
    if p.suffix not in ALLOWED_EXTENSIONS:
        raise ExportError(f"file type not allowed (only {', '.join(ALLOWED_EXTENSIONS)}), refused: {stored!r}")
    root = media_dir.resolve()
    full = (media_dir / stored).resolve()
    if root != full and root not in full.parents:
        raise ExportError(f"file name points outside the media folder, refused: {stored!r}")
    return media_dir / stored


def _copy(src: Path, dst_dir: Path) -> dict:
    dst_dir.mkdir(parents=True, exist_ok=True)
    dst = dst_dir / src.name
    shutil.copyfile(src, dst)
    if _sha(src) != _sha(dst):
        raise ExportError(f"copy of {src.name} does not match the original")
    return {"file": src.name, "sha256": _sha(dst), "copied": True}


def _read_database(db_path: Path) -> dict:
    uri = db_path.resolve().as_uri() + "?mode=ro"
    try:
        con = sqlite3.connect(uri, uri=True)
    except sqlite3.Error as e:
        raise ExportError(f"cannot open the database read-only: {e}") from e
    con.row_factory = sqlite3.Row
    try:
        pi_rows = _rows(con, "SELECT * FROM resume_personalinfo ORDER BY updated_at DESC")
        if not pi_rows:
            raise ExportError("no personal info row in the database")
        pi = pi_rows[0]
        who = (pi["id"],)
        # ordering copies each model's Meta.ordering; SQLite sorts NULL smallest, so DESC puts
        # open-ended rows last, exactly as Django's "-end_date" did
        return {
            "pi": pi,
            "education": _rows(con, "SELECT * FROM resume_education WHERE personal_info_id=? "
                                    "ORDER BY end_date DESC, start_date DESC", *who),
            "work": _rows(con, "SELECT * FROM resume_workexperience WHERE personal_info_id=? "
                               "ORDER BY end_date DESC, start_date DESC", *who),
            "skills": _rows(con, "SELECT * FROM resume_skill WHERE personal_info_id=? ORDER BY level DESC, name", *who),
            "certifications": _rows(con, "SELECT * FROM resume_certification WHERE personal_info_id=? "
                                         "ORDER BY completion_date DESC, name", *who),
            "projects": _rows(con, "SELECT * FROM resume_project WHERE personal_info_id=? "
                                   "ORDER BY end_date DESC, start_date DESC", *who),
            "techs": _rows(con, "SELECT project_id, skill_id FROM resume_project_technologies ORDER BY id"),
            "achievements": _rows(con, "SELECT * FROM resume_achievement WHERE personal_info_id=? "
                                       "ORDER BY date_achieved IS NULL, date_achieved DESC, title", *who),
            "samples": _rows(con, "SELECT * FROM resume_codesample ORDER BY filename"),
            "frameworks": _rows(con, "SELECT * FROM resume_projectframework ORDER BY id"),
            "demos": _rows(con, "SELECT * FROM resume_projectdemo ORDER BY id"),
        }
    except sqlite3.Error as e:
        raise ExportError(f"cannot read the database: {e}") from e
    finally:
        con.close()


def export(db_path, media_dir, site_dir, headline, report_path, approved=False,
           skip_missing_certificate_files=False, skip_missing_achievement_files=False) -> dict:
    if not approved:
        raise ExportError("Ray's yes is required before reading the database (approved=False)")
    db_path, media_dir, site_dir = Path(db_path), Path(media_dir), Path(site_dir)
    if not db_path.is_file():
        raise ExportError(f"database file not found: {db_path}")
    d = _read_database(db_path)
    pi = d["pi"]

    # ---- Every check happens before anything is written. ----
    # jobs: (kind, row id, stored name, source path, destination sub folder of public/)
    jobs, missing, skipped, warnings = [], [], [], []
    claimed: dict = {}  # (sub folder, file name) -> source, to catch two different files with one name

    def plan(kind, row_id, stored, sub):
        src = _check_stored_name(stored, media_dir)
        if not src.is_file():
            return None
        key = (sub, src.name)
        if claimed.setdefault(key, src.resolve()) != src.resolve():
            raise ExportError(f"two different files would both be written to public/{sub}/{src.name}")
        jobs.append((kind, row_id, stored, src, sub))
        return src

    skipped_achievement_ids, skipped_achievements = set(), []
    for a in d["achievements"]:
        if a["image"]:
            if plan("achievement", a["id"], a["image"], "achievements") is None:
                if skip_missing_achievement_files:
                    skipped_achievement_ids.add(a["id"])
                    skipped_achievements.append({"id": str(a["id"]), "original_path": a["image"]})
                    warnings.append(f"achievement {a['id']}: file {a['image']} is not on disk; "
                                    "exported with file null")
                else:
                    missing.append(a["image"])
    for p in d["projects"]:
        if p["image"]:
            if plan("project", p["id"], p["image"], "projects") is None:
                missing.append(p["image"])
    for f in d["frameworks"]:
        if f["icon"]:
            if plan("framework", f["id"], f["icon"], "frameworks") is None:
                missing.append(f["icon"])
    skipped_ids = set()
    for c in d["certifications"]:
        if c["certificate_file"]:
            if plan("certification", c["id"], c["certificate_file"], "certifications") is None:
                if skip_missing_certificate_files:
                    skipped_ids.add(c["id"])
                    skipped.append({"id": str(c["id"]), "original_path": c["certificate_file"]})
                    warnings.append(f"certification {c['id']}: file {c['certificate_file']} is not on disk; "
                                    "exported with certificate_file null")
                else:
                    missing.append(c["certificate_file"])
    if missing:
        raise ExportError("files named in the database are missing on disk: " + ", ".join(sorted(set(missing))))

    # Files in the media folders that no row points at: report and copy (allowed types only).
    orphans: dict = {"achievements": [], "certifications": []}
    for sub in orphans:
        referenced = {src.name for _kind, _id, _stored, src, s in jobs if s == sub}
        folder = media_dir / sub
        if folder.is_dir():
            for f in sorted(folder.iterdir()):
                if not f.is_file() or f.name in referenced:
                    continue
                if f.suffix in ALLOWED_EXTENSIONS:
                    orphans[sub].append(f)
                else:
                    warnings.append(f"{sub}/{f.name}: not an allowed file type, not copied")

    # ---- Build the content ----
    try:
        configs = [json.loads(r["configuration"] or "{}") if not isinstance(r["configuration"], dict)
                   else r["configuration"] for r in d["demos"]]
    except (TypeError, ValueError) as e:
        raise ExportError(f"a project demo has configuration that is not valid JSON: {e}") from e
    if not all(isinstance(c, dict) for c in configs):
        raise ExportError("a project demo has configuration that is not a JSON object")

    def base(stored):
        return PurePosixPath(stored).name if stored else None

    tech_by_project: dict = {}
    for t in d["techs"]:
        tech_by_project.setdefault(t["project_id"], []).append(str(t["skill_id"]))

    data = {
        "landing": copy.deepcopy(LANDING_FROM_DJANGO_TEMPLATE),
        "personal_info": {
            "first_name": _s(pi["first_name"]), "last_name": _s(pi["last_name"]), "headline": headline,
            "email": _s(pi["email"]), "phone": _s(pi["phone"]), "address1": _s(pi["address1"]),
            "address2": _s(pi["address2"]), "city": _s(pi["city"]), "state": _s(pi["state"]),
            "zip_code": _s(pi["zip_code"]), "linkedin": _s(pi["linkedin"]), "github": _s(pi["github"]),
            "portfolio": _s(pi["portfolio"]), "summary": _s(pi["summary"]),
        },
        "education": [{"id": str(r["id"]), "institution": _s(r["institution"]), "degree": _s(r["degree"]),
                       "field_of_study": _s(r["field_of_study"]), "start_date": _date(r["start_date"]),
                       "end_date": _date(r["end_date"]),
                       "gpa": round(float(r["gpa"]), 2) if r["gpa"] not in (None, "") else None,
                       "description": _s(r["description"])} for r in d["education"]],
        "work_experience": [{"id": str(r["id"]), "company": _s(r["company"]), "position": _s(r["position"]),
                             "city": _s(r["city"]), "state": _s(r["state"]), "start_date": r["start_date"],
                             "end_date": _date(r["end_date"]), "description": _s(r["description"])}
                            for r in d["work"]],
        "skills": [{"id": str(r["id"]), "name": r["name"], "level": r["level"]} for r in d["skills"]],
        "projects": [{"id": str(r["id"]), "title": _s(r["title"]), "description": _s(r["description"]),
                      "technologies": tech_by_project.get(r["id"], []), "project_url": _s(r["project_url"]),
                      "github_url": _s(r["github_url"]), "image": base(r["image"]),
                      "start_date": r["start_date"], "end_date": _date(r["end_date"])} for r in d["projects"]],
        "achievements": [{"id": str(r["id"]), "title": _s(r["title"]), "description": _s(r["description"]),
                          "date_achieved": _date(r["date_achieved"]), "file": None if r["id"] in skipped_achievement_ids else base(r["image"])}
                         for r in d["achievements"]],
        "certifications": [{"id": str(r["id"]), "name": _s(r["name"]),
                            "issuing_organization": _s(r["issuing_organization"]),
                            "completion_date": _date(r["completion_date"]),
                            "credential_url": _s(r["credential_url"]), "description": _s(r["description"]),
                            "certificate_file": None if r["id"] in skipped_ids else base(r["certificate_file"])}
                           for r in d["certifications"]],
        "code_samples": [{"id": str(r["id"]), "project_id": str(r["project_id"]),
                          "technology": str(r["technology_id"]), "code": _s(r["code"]),
                          "filename": _s(r["filename"]), "description": _s(r["description"])}
                         for r in d["samples"]],
        "project_frameworks": [{"id": str(r["id"]), "name": _s(r["name"]), "icon": base(r["icon"]),
                                "description": _s(r["description"]), "language": _s(r["language"])}
                               for r in d["frameworks"]],
        "project_demos": [{"id": str(r["id"]), "project_id": str(r["project_id"]),
                           "framework_id": str(r["framework_id"]), "source_code": _s(r["source_code"]),
                           "configuration": cfg, "demo_url": _s(r["demo_url"])}
                          for r, cfg in zip(d["demos"], configs)],
    }

    # ---- Write ----
    pub = site_dir / "public"
    copied = {"achievement": [], "certification": []}
    for kind, row_id, _stored, src, sub in jobs:
        res = _copy(src, pub / sub)
        if kind in copied:
            copied[kind].append({"id": str(row_id), **res})
    unreferenced = {}
    for sub, files in orphans.items():
        unreferenced[sub] = []
        for f in files:
            _copy(f, pub / sub)
            unreferenced[sub].append(f.name)

    out = site_dir / "src/content/resume.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf8")

    report = {
        "counts": {k: (1 if k == "personal_info" else len(v)) for k, v in data.items() if k != "landing"},
        "achievements": copied["achievement"],
        "certifications": copied["certification"],
        "unreferenced_files": unreferenced["achievements"],
        "unreferenced_certification_files": unreferenced["certifications"],
        "skipped_certificate_files": skipped,
        "skipped_achievement_files": skipped_achievements,
        "warnings": warnings,
    }
    Path(report_path).parent.mkdir(parents=True, exist_ok=True)
    Path(report_path).write_text(json.dumps(report, indent=2), encoding="utf8")
    return report


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--db", required=True)
    ap.add_argument("--media", required=True)
    ap.add_argument("--site", default="site")
    ap.add_argument("--headline", required=True)
    ap.add_argument("--report", required=True, help="a path OUTSIDE the repo")
    ap.add_argument("--ray-approved", action="store_true", help="pass only after Ray said yes in chat")
    ap.add_argument("--skip-missing-certificate-files", action="store_true",
                    help="export certificate_file null for a certification whose file is not on disk")
    ap.add_argument("--skip-missing-achievement-files", action="store_true",
                    help="export file null for an achievement whose file is not on disk")
    a = ap.parse_args(argv)
    try:
        r = export(a.db, a.media, a.site, a.headline, a.report, a.ray_approved, a.skip_missing_certificate_files,
                   a.skip_missing_achievement_files)
    except ExportError as e:
        print(f"EXPORT STOPPED: {e}", file=sys.stderr)
        return 2
    print(json.dumps(r["counts"]))
    if r["skipped_certificate_files"]:
        print(f"skipped {len(r['skipped_certificate_files'])} missing certificate file(s); see the report")
    if r["skipped_achievement_files"]:
        print(f"skipped {len(r['skipped_achievement_files'])} missing achievement file(s); see the report")
    return 0


if __name__ == "__main__":
    sys.exit(main())
