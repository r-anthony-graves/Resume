"""Tests for scripts/verify_migration.py. All data is made up and lives in temp folders; no real database or
media folder is ever opened. The marker below stands in for resume text: it must never be printed or returned."""
import contextlib
import hashlib
import io
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_from_django import export                         # noqa: E402
from test_export_from_django import SCHEMA                    # noqa: E402
import verify_migration                                       # noqa: E402
from verify_migration import compare_copies, check_preservation, preservation_report  # noqa: E402

MARKER = "ZZMARKER-private-resume-text"


def make_db(path: Path, extra=False):
    con = sqlite3.connect(path)
    con.executescript(SCHEMA)
    con.execute("INSERT INTO resume_personalinfo VALUES ('p','Test','Person','t@example.com','(555) 010-0000',"
                f"'1 Test St','','Testville','CA','90000','','','','Fixture summary {MARKER}','2024-01-01')")
    con.execute(f"INSERT INTO resume_achievement VALUES ('a1','p','One {MARKER}','d1 {MARKER}',"
                "'achievements/badge.png','2023-01-15')")
    con.execute("INSERT INTO resume_achievement VALUES ('a2','p','Two','',NULL,NULL)")
    con.execute(f"INSERT INTO resume_certification VALUES ('c1','p','Cert {MARKER}','Org {MARKER}','2024-03-01',"
                f"'https://example.com/{MARKER}','cd {MARKER}','certifications/cert.pdf')")
    con.execute("INSERT INTO resume_certification VALUES ('c2','p','Gone','Org B','2022-01-01','','',"
                "'certifications/GONE.pdf')")
    con.execute("INSERT INTO resume_certification VALUES ('c3','p','No file','Org C',NULL,'','',NULL)")
    if extra:
        con.execute("INSERT INTO resume_achievement VALUES ('a9','p','Live only','d9','achievements/new.pdf','2025-01-01')")
        con.execute("INSERT INTO resume_certification VALUES ('c9','p','Live cert','Org Z','2025-02-01','','',NULL)")
    con.commit()
    con.close()


def make_media(root: Path, extra=False):
    (root / "achievements").mkdir(parents=True)
    (root / "certifications").mkdir()
    (root / "achievements" / "badge.png").write_bytes(b"png-bytes")
    (root / "certifications" / "cert.pdf").write_bytes(b"%PDF-cert")
    if extra:
        (root / "achievements" / "new.pdf").write_bytes(b"%PDF-live")


def tree_hashes(root: Path) -> dict:
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(root.rglob("*")) if p.is_file()}


class Base(unittest.TestCase):
    def setUp(self):
        self.t = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.t, True)
        make_db(self.t / "local.db")
        make_media(self.t / "local_media")
        make_db(self.t / "live.db", extra=True)
        make_media(self.t / "live_media", extra=True)
        self.site = self.t / "site"

    def sql(self, db, statement, *args):
        con = sqlite3.connect(self.t / db)
        con.execute(statement, args)
        con.commit()
        con.close()

    def do_export(self, skip=True, skip_achievements=False):
        """Export the live copy the way Ray will: with the skip flag, since c2's file is missing."""
        return export(self.t / "live.db", self.t / "live_media", self.site, "Tester", self.t / "rep.json",
                      approved=True, skip_missing_certificate_files=skip,
                      skip_missing_achievement_files=skip_achievements)

    def content_path(self):
        return self.site / "src/content/resume.json"

    def content(self):
        return json.loads(self.content_path().read_text(encoding="utf8"))

    def save(self, data):
        self.content_path().write_text(json.dumps(data), encoding="utf8")

    def check(self, **kw):
        kw.setdefault("skipped_certificate_ids", ["c2"])
        return check_preservation(self.t / "live.db", self.t / "live_media", self.site, **kw)


class CompareTests(Base):
    def compare(self, a="local", b="live"):
        return compare_copies(self.t / f"{a}.db", self.t / f"{a}_media", self.t / f"{b}.db", self.t / f"{b}_media")

    def test_compare_finds_rows_and_files_only_in_the_live_copy(self):
        r = self.compare()
        self.assertEqual(r["tables"]["resume_achievement"]["only_b"], ["a9"])
        self.assertEqual(r["tables"]["resume_achievement"]["only_a"], [])
        self.assertEqual(r["tables"]["resume_certification"]["only_b"], ["c9"])
        self.assertEqual(r["tables"]["resume_achievement"]["count_a"], 2)
        self.assertEqual(r["tables"]["resume_achievement"]["count_b"], 3)
        self.assertEqual(r["files"]["only_b"], ["achievements/new.pdf"])

    def test_compare_of_identical_copies_is_clean(self):
        shutil.copy(self.t / "local.db", self.t / "same.db")
        shutil.copytree(self.t / "local_media", self.t / "same_media")
        r = self.compare(b="same")
        self.assertTrue(all(not v["only_a"] and not v["only_b"] and not v["changed"] for v in r["tables"].values()))
        self.assertEqual(r["files"], {"only_a": [], "only_b": [], "different": []})

    def test_compare_reports_a_changed_row_and_a_changed_file_by_id_and_name_only(self):
        self.sql("live.db", "UPDATE resume_certification SET name=? WHERE id='c1'", "Edited " + MARKER)
        self.sql("live.db", "UPDATE resume_personalinfo SET summary=?", "Edited " + MARKER)
        (self.t / "live_media/certifications/cert.pdf").write_bytes(b"different")
        r = self.compare()
        self.assertEqual(r["tables"]["resume_certification"]["changed"], ["c1"])
        self.assertEqual(r["tables"]["resume_personalinfo"]["changed"], ["p"])
        self.assertEqual(r["files"]["different"], ["certifications/cert.pdf"])
        self.assertNotIn(MARKER, json.dumps(r))

    def test_compare_ignores_timestamp_columns(self):
        self.sql("live.db", "UPDATE resume_personalinfo SET updated_at='2030-01-01'")
        self.assertEqual(self.compare()["tables"]["resume_personalinfo"]["changed"], [])

    def test_compare_changes_nothing_on_either_side(self):
        files = {n: (self.t / n).read_bytes() for n in ("local.db", "live.db")}
        media = (tree_hashes(self.t / "local_media"), tree_hashes(self.t / "live_media"))
        self.compare()
        self.assertEqual(files, {n: (self.t / n).read_bytes() for n in ("local.db", "live.db")})
        self.assertEqual(media, (tree_hashes(self.t / "local_media"), tree_hashes(self.t / "live_media")))
        self.assertEqual(sorted(p.name for p in self.t.iterdir()),
                         sorted(["local.db", "live.db", "local_media", "live_media"]))

    def test_compare_does_not_create_a_missing_database(self):
        with self.assertRaises(sqlite3.Error):
            compare_copies(self.t / "nope.db", self.t / "local_media", self.t / "live.db", self.t / "live_media")
        self.assertFalse((self.t / "nope.db").exists())


def write_dist(dist: Path, ids, subpath="resume/achievements"):
    page = dist / subpath / "index.html"
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text("".join(f'<article data-achievement="{i}" class="card"></article>' for i in ids), encoding="utf8")
    return dist


class PreservationTests(Base):
    def setUp(self):
        super().setUp()
        self.report = self.do_export()

    def fails(self, **kw):
        return self.check(**kw)

    def test_passes_after_a_real_export_and_reports_the_skipped_certificate_by_id(self):
        r = preservation_report(self.t / "live.db", self.t / "live_media", self.site, skipped_certificate_ids=["c2"])
        self.assertEqual(r["failures"], [])
        self.assertEqual(r["skipped"], ["c2"])
        self.assertEqual(self.fails(), [])
        self.assertEqual([s["id"] for s in self.report["skipped_certificate_files"]], ["c2"])

    def test_a_certification_with_no_file_at_all_is_not_a_failure(self):
        self.assertNotIn("c3", " ".join(self.fails()))
        self.assertEqual(self.fails(), [])

    def test_a_missing_certificate_file_is_a_failure_unless_its_id_is_skipped(self):
        fails = self.fails(skipped_certificate_ids=[])
        self.assertTrue(any("c2" in f and "GONE.pdf" in f for f in fails), fails)

    def test_a_skipped_certification_must_have_a_null_file_in_resume_json(self):
        data = self.content()
        next(c for c in data["certifications"] if c["id"] == "c2")["certificate_file"] = "GONE.pdf"
        self.save(data)
        fails = self.fails()
        self.assertTrue(any("c2" in f and "null" in f for f in fails), fails)

    def test_a_skipped_id_that_is_not_a_certification_is_a_failure(self):
        fails = self.fails(skipped_certificate_ids=["c2", "zzz"])
        self.assertTrue(any("zzz" in f for f in fails), fails)

    def test_a_changed_achievement_file_is_a_failure_naming_the_file(self):
        (self.site / "public/achievements/badge.png").write_bytes(b"tampered")
        fails = self.fails()
        self.assertTrue(any("badge.png" in f for f in fails), fails)

    def test_a_changed_certificate_file_is_a_failure_naming_the_file(self):
        (self.site / "public/certifications/cert.pdf").write_bytes(b"tampered")
        fails = self.fails()
        self.assertTrue(any("cert.pdf" in f and "c1" in f for f in fails), fails)

    def test_a_file_missing_from_the_site_is_a_failure(self):
        (self.site / "public/achievements/badge.png").unlink()
        (self.site / "public/certifications/cert.pdf").unlink()
        fails = self.fails()
        self.assertTrue(any("badge.png" in f for f in fails), fails)
        self.assertTrue(any("cert.pdf" in f for f in fails), fails)

    def test_a_file_missing_from_media_is_a_failure(self):
        (self.t / "live_media/achievements/badge.png").unlink()
        fails = self.fails()
        self.assertTrue(any("badge.png" in f and "media" in f for f in fails), fails)

    def test_an_empty_file_is_a_failure_even_when_the_copy_matches(self):
        (self.t / "live_media/achievements/badge.png").write_bytes(b"")
        (self.site / "public/achievements/badge.png").write_bytes(b"")
        fails = self.fails()
        self.assertTrue(any("badge.png" in f and "empty" in f for f in fails), fails)

    def test_a_file_type_outside_the_allowed_set_is_a_failure(self):
        (self.t / "live_media/achievements/run.exe").write_bytes(b"x")
        self.sql("live.db", "UPDATE resume_achievement SET image='achievements/run.exe' WHERE id='a1'")
        fails = self.fails()
        self.assertTrue(any("a1" in f and "not allowed" in f for f in fails), fails)

    def test_an_unsafe_stored_name_is_a_failure_and_is_not_read(self):
        (self.t / "secret.pdf").write_bytes(b"secret")
        self.sql("live.db", "UPDATE resume_achievement SET image='../secret.pdf' WHERE id='a1'")
        fails = self.fails()
        self.assertTrue(any("a1" in f and "not allowed" in f for f in fails), fails)

    def test_an_extra_file_on_the_site_is_reported_by_name(self):
        (self.site / "public/achievements/stray.png").write_bytes(b"x")
        (self.site / "public/certifications/stray.pdf").write_bytes(b"x")
        fails = self.fails()
        self.assertTrue(any("stray.png" in f and "extra" in f for f in fails), fails)
        self.assertTrue(any("stray.pdf" in f and "extra" in f for f in fails), fails)

    def test_an_unreferenced_media_file_that_was_not_copied_is_reported_by_name(self):
        (self.t / "live_media/achievements/orphan.png").write_bytes(b"orphan")
        fails = self.fails()
        self.assertTrue(any("orphan.png" in f for f in fails), fails)

    def test_a_changed_achievement_field_is_a_failure_that_names_the_field_not_the_text(self):
        data = self.content()
        data["achievements"][0]["title"] = "Changed " + MARKER
        self.save(data)
        fails = self.fails()
        self.assertTrue(any("title" in f for f in fails), fails)
        self.assertNotIn(MARKER, " ".join(fails))

    def test_a_changed_certification_field_is_a_failure(self):
        for field in ("name", "issuing_organization", "completion_date", "credential_url", "description"):
            data = self.content()
            next(c for c in data["certifications"] if c["id"] == "c1")[field] = "x"
            self.save(data)
            fails = self.fails()
            self.assertTrue(any("c1" in f and field in f for f in fails), (field, fails))
            self.do_export()

    def test_a_missing_achievement_row_is_a_count_failure(self):
        data = self.content()
        data["achievements"].pop()
        self.save(data)
        fails = self.fails()
        self.assertTrue(any("count" in f for f in fails), fails)

    def test_a_missing_certification_row_is_a_count_failure(self):
        data = self.content()
        data["certifications"].pop()
        self.save(data)
        fails = self.fails()
        self.assertTrue(any("count" in f and "certification" in f for f in fails), fails)

    def test_an_extra_row_in_resume_json_is_a_failure(self):
        data = self.content()
        data["achievements"].append({**data["achievements"][0], "id": "ghost"})
        self.save(data)
        fails = self.fails()
        self.assertTrue(any("ghost" in f for f in fails), fails)

    def test_the_rendered_card_count_must_match_the_database(self):
        dist = write_dist(self.t / "dist", ["a1", "a2", "a9"])
        self.assertEqual(self.fails(dist_dir=dist), [])
        write_dist(self.t / "dist", ["a1"])
        fails = self.fails(dist_dir=dist)
        self.assertTrue(any("rendered" in f for f in fails), fails)

    def test_a_duplicated_rendered_card_is_a_count_failure(self):
        dist = write_dist(self.t / "dist", ["a1", "a1", "a2", "a9"])
        fails = self.fails(dist_dir=dist)
        self.assertTrue(any("rendered" in f and "4" in f for f in fails), fails)

    def test_the_rendered_page_is_read_from_resume_achievements(self):
        dist = write_dist(self.t / "dist", ["a1", "a2", "a9"], subpath="achievements")  # the old route
        fails = self.fails(dist_dir=dist)
        self.assertTrue(any("rendered" in f and "not found" in f for f in fails), fails)

    def test_rendered_cards_with_the_wrong_ids_are_a_failure(self):
        dist = write_dist(self.t / "dist", ["a1", "zzz", "a9"])
        fails = self.fails(dist_dir=dist)
        self.assertTrue(any("rendered" in f and "a2" in f for f in fails), fails)

    def test_the_check_changes_nothing(self):
        before = ((self.t / "live.db").read_bytes(), tree_hashes(self.t / "live_media"), tree_hashes(self.site))
        self.fails()
        self.assertEqual(before, ((self.t / "live.db").read_bytes(), tree_hashes(self.t / "live_media"),
                                  tree_hashes(self.site)))


class OldDatabaseTests(Base):
    """An older database (like the pre-sync backup) lacks tables the current one has."""
    def drop_table(self, db, table="resume_certification"):
        self.sql(db, f"DROP TABLE {table}")

    def compare(self):
        return compare_copies(self.t / "local.db", self.t / "local_media", self.t / "live.db", self.t / "live_media")

    def run_cli(self, *args):
        p = subprocess.run([sys.executable, str(SCRIPTS / "verify_migration.py"), *map(str, args)],
                           capture_output=True, text=True, cwd=str(self.t))
        return p.returncode, p.stdout, p.stderr

    def cli_compare(self):
        return self.run_cli("compare", "--db-a", self.t / "local.db", "--media-a", self.t / "local_media",
                            "--db-b", self.t / "live.db", "--media-b", self.t / "live_media")

    def test_a_table_missing_from_one_copy_is_reported_and_the_rest_is_still_compared(self):
        self.drop_table("local.db")
        r = self.compare()
        self.assertEqual(r["tables"]["resume_certification"]["missing_in"], ["a"])
        self.assertEqual(r["tables"]["resume_certification"]["count_b"], 4)
        self.assertEqual(r["tables"]["resume_achievement"]["only_b"], ["a9"])  # still compared
        self.assertEqual(r["tables"]["resume_personalinfo"]["missing_in"], [])
        self.assertEqual(r["files"]["only_b"], ["achievements/new.pdf"])
        self.assertFalse(verify_migration.compare_is_clean(r))

    def test_a_missing_table_alone_makes_the_result_not_clean(self):
        shutil.copy(self.t / "local.db", self.t / "same.db")
        shutil.copytree(self.t / "local_media", self.t / "same_media")
        self.drop_table("same.db", "resume_certification")
        r = compare_copies(self.t / "local.db", self.t / "local_media", self.t / "same.db", self.t / "same_media")
        self.assertEqual(r["tables"]["resume_certification"]["missing_in"], ["b"])
        self.assertFalse(verify_migration.compare_is_clean(r))

    def test_a_table_missing_from_both_is_reported_for_both_sides(self):
        self.drop_table("local.db")
        self.drop_table("live.db")
        r = self.compare()
        self.assertEqual(r["tables"]["resume_certification"]["missing_in"], ["a", "b"])
        self.assertFalse(verify_migration.compare_is_clean(r))

    def test_the_cli_prints_a_line_per_missing_table_and_exits_one(self):
        self.drop_table("local.db")
        self.drop_table("local.db", "resume_codesample")
        code, out, err = self.cli_compare()
        self.assertEqual(code, 1, out + err)
        self.assertIn("resume_certification: table missing in a", out)
        self.assertIn("resume_codesample: table missing in a", out)
        self.assertIn("a9", out)  # the other tables were still compared

    def test_a_table_missing_from_both_exits_one_and_names_both_sides(self):
        self.drop_table("local.db")
        self.drop_table("live.db")
        code, out, _ = self.cli_compare()
        self.assertEqual(code, 1)
        self.assertIn("resume_certification: table missing in a and b", out)

    def test_marker_text_stays_out_of_the_output_when_a_table_is_missing(self):
        self.drop_table("local.db")
        self.sql("live.db", "UPDATE resume_achievement SET title=? WHERE id='a1'", "Edited " + MARKER)
        code, out, err = self.cli_compare()
        self.assertEqual(code, 1)
        self.assertNotIn(MARKER, out + err)
        self.assertNotIn(MARKER, json.dumps(self.compare()))

    def test_other_database_errors_still_stop_the_run(self):
        self.sql("live.db", "DROP TABLE resume_skill")
        self.sql("live.db", "CREATE TABLE resume_skill (name)")  # no id column: not a missing table
        r = self.compare()  # row hashes tolerate a missing id; this must not raise
        self.assertEqual(r["tables"]["resume_skill"]["missing_in"], [])
        (self.t / "bad.db").write_bytes(b"not a database at all, just bytes " * 20)
        with self.assertRaises(sqlite3.Error):
            compare_copies(self.t / "bad.db", self.t / "local_media", self.t / "live.db", self.t / "live_media")


class MalformedInputTests(Base):
    def setUp(self):
        super().setUp()
        self.do_export()

    def run_check(self, *extra):
        p = subprocess.run([sys.executable, str(SCRIPTS / "verify_migration.py"), "check", "--db", str(self.t / "live.db"),
                            "--media", str(self.t / "live_media"), "--site", str(self.site), *extra],
                           capture_output=True, text=True, cwd=str(self.t))
        return p.returncode, p.stdout, p.stderr

    def test_a_resume_json_of_the_wrong_shape_exits_two_and_echoes_no_text(self):
        for bad in ([MARKER, 1], {"achievements": [MARKER], "certifications": [MARKER]},
                    {"achievements": MARKER, "certifications": []}):
            self.content_path().write_text(json.dumps(bad), encoding="utf8")
            code, out, err = self.run_check()
            self.assertEqual(code, 2, (bad, out, err))
            self.assertNotIn(MARKER, out + err)
            self.assertIn("ERROR", err)

    def test_an_export_report_of_the_wrong_shape_exits_two_and_echoes_no_text(self):
        (self.t / "bad_report.json").write_text(json.dumps([MARKER]), encoding="utf8")
        code, out, err = self.run_check("--report", str(self.t / "bad_report.json"))
        self.assertEqual(code, 2, out + err)
        self.assertNotIn(MARKER, out + err)


class CliAndLeakTests(Base):
    def setUp(self):
        super().setUp()
        self.do_export()

    def run_cli(self, *args):
        p = subprocess.run([sys.executable, str(SCRIPTS / "verify_migration.py"), *map(str, args)],
                           capture_output=True, text=True, cwd=str(self.t))
        return p.returncode, p.stdout, p.stderr

    def check_args(self, *extra):
        return ["check", "--db", self.t / "live.db", "--media", self.t / "live_media", "--site", self.site, *extra]

    def compare_args(self, a="local", b="live"):
        return ["compare", "--db-a", self.t / f"{a}.db", "--media-a", self.t / f"{a}_media",
                "--db-b", self.t / f"{b}.db", "--media-b", self.t / f"{b}_media"]

    def test_check_exits_zero_when_everything_passes_and_lists_the_skipped_ids(self):
        code, out, err = self.run_cli(*self.check_args("--skipped-certificate-id", "c2"))
        self.assertEqual(code, 0, out + err)
        self.assertIn("skipped certificate c2", out)
        self.assertIn("passed", out)

    def test_check_reads_skipped_ids_from_the_export_report(self):
        code, out, err = self.run_cli(*self.check_args("--report", self.t / "rep.json"))
        self.assertEqual(code, 0, out + err)
        self.assertIn("skipped certificate c2", out)

    def test_check_exits_non_zero_on_a_failure(self):
        (self.site / "public/achievements/badge.png").write_bytes(b"tampered")
        code, out, _ = self.run_cli(*self.check_args("--skipped-certificate-id", "c2"))
        self.assertEqual(code, 1)
        self.assertIn("badge.png", out)

    def test_check_exits_non_zero_when_a_skipped_id_is_not_given(self):
        code, out, _ = self.run_cli(*self.check_args())
        self.assertEqual(code, 1)
        self.assertIn("c2", out)

    def test_compare_exits_zero_for_identical_copies_and_non_zero_for_differences(self):
        shutil.copy(self.t / "local.db", self.t / "same.db")
        shutil.copytree(self.t / "local_media", self.t / "same_media")
        code, out, _ = self.run_cli(*self.compare_args(b="same"))
        self.assertEqual(code, 0, out)
        code, out, _ = self.run_cli(*self.compare_args())
        self.assertEqual(code, 1)
        self.assertIn("a9", out)
        self.assertIn("achievements/new.pdf", out)

    def test_a_missing_database_stops_with_an_error_and_is_not_created(self):
        code, out, err = self.run_cli("check", "--db", self.t / "nope.db", "--media", self.t / "live_media",
                                      "--site", self.site)
        self.assertEqual(code, 2)
        self.assertFalse((self.t / "nope.db").exists())

    def test_no_resume_text_reaches_the_output_or_the_returned_data(self):
        # make every kind of failure and difference happen, with the marker text in the rows
        self.sql("live.db", "UPDATE resume_achievement SET title=? WHERE id='a1'", "Edited " + MARKER)
        self.sql("live.db", "UPDATE resume_certification SET description=? WHERE id='c1'", "Edited " + MARKER)
        data = self.content()
        data["achievements"][0]["description"] = "Changed " + MARKER
        data["certifications"][0]["name"] = "Changed " + MARKER
        self.save(data)
        (self.site / "public/achievements/badge.png").write_bytes(b"tampered")
        dist = write_dist(self.t / "dist", ["a1"])
        # command line runs
        outputs = []
        for args in (self.check_args("--skipped-certificate-id", "c2", "--dist", dist), self.compare_args()):
            code, out, err = self.run_cli(*args)
            self.assertEqual(code, 1)
            outputs += [out, err]
        # in-process runs, including anything printed
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            fails = check_preservation(self.t / "live.db", self.t / "live_media", self.site, dist,
                                       skipped_certificate_ids=["c2"])
            rep = preservation_report(self.t / "live.db", self.t / "live_media", self.site, dist,
                                      skipped_certificate_ids=["c2"])
            cmp_ = compare_copies(self.t / "local.db", self.t / "local_media", self.t / "live.db", self.t / "live_media")
        self.assertTrue(fails)
        self.assertTrue(any(v["changed"] for v in cmp_["tables"].values()))
        for text in outputs + [buf.getvalue(), json.dumps(fails), json.dumps(rep), json.dumps(cmp_)]:
            self.assertNotIn(MARKER, text)
        self.assertTrue(any(len(o) > 0 for o in outputs))


class AchievementSkipTests(Base):
    """An achievement whose file is gone: a3 points at achievements/GONE.png, which is not in media."""

    def setUp(self):
        super().setUp()
        self.sql("live.db", f"INSERT INTO resume_achievement VALUES ('a3','p','Lost {MARKER}','dl {MARKER}',"
                            "'achievements/GONE.png','2022-05-05')")
        self.report = self.do_export(skip_achievements=True)

    def fails(self, **kw):
        kw.setdefault("skipped_achievement_ids", ["a3"])
        return self.check(**kw)

    def cli(self, *args):
        p = subprocess.run([sys.executable, str(SCRIPTS / "verify_migration.py"), "check", "--db",
                            str(self.t / "live.db"), "--media", str(self.t / "live_media"), "--site", str(self.site),
                            *map(str, args)], capture_output=True, text=True, cwd=str(self.t))
        return p.returncode, p.stdout, p.stderr

    def test_a_skipped_achievement_is_reported_by_id_and_is_not_a_failure(self):
        self.assertEqual([s["id"] for s in self.report["skipped_achievement_files"]], ["a3"])
        r = preservation_report(self.t / "live.db", self.t / "live_media", self.site,
                                skipped_certificate_ids=["c2"], skipped_achievement_ids=["a3"])
        self.assertEqual(r["failures"], [])
        self.assertEqual(r["skipped_achievements"], ["a3"])
        self.assertEqual(r["skipped"], ["c2"])
        self.assertEqual(self.fails(), [])

    def test_the_missing_achievement_file_is_a_failure_unless_its_id_is_skipped(self):
        fails = self.fails(skipped_achievement_ids=[])
        self.assertTrue(any("a3" in f and "GONE.png" in f for f in fails), fails)

    def test_a_skipped_achievement_must_have_a_null_file_in_resume_json(self):
        data = self.content()
        next(a for a in data["achievements"] if a["id"] == "a3")["file"] = "GONE.png"
        self.save(data)
        fails = self.fails()
        self.assertTrue(any("a3" in f and "null" in f for f in fails), fails)

    def test_a_skipped_id_that_is_not_an_achievement_is_a_failure(self):
        fails = self.fails(skipped_achievement_ids=["a3", "zzz"])
        self.assertTrue(any("zzz" in f and "achievement" in f for f in fails), fails)
        fails = self.fails(skipped_achievement_ids=["a3", "c1"])  # a certification id is not an achievement id
        self.assertTrue(any("c1" in f for f in fails), fails)

    def test_other_achievements_are_still_checked_byte_for_byte(self):
        (self.site / "public/achievements/badge.png").write_bytes(b"tampered")
        fails = self.fails()
        self.assertTrue(any("badge.png" in f and "a1" in f for f in fails), fails)

    def test_a_non_skipped_achievement_with_a_missing_site_copy_is_still_a_failure(self):
        (self.site / "public/achievements/badge.png").unlink()
        fails = self.fails()
        self.assertTrue(any("a1" in f and "badge.png" in f and "not in site/public" in f for f in fails), fails)

    def test_a_non_skipped_achievement_with_a_missing_media_file_is_still_a_failure(self):
        (self.t / "live_media/achievements/badge.png").unlink()
        fails = self.fails()
        self.assertTrue(any("a1" in f and "badge.png" in f for f in fails), fails)

    def test_the_other_file_checks_still_hold(self):
        (self.site / "public/achievements/stray.png").write_bytes(b"x")
        self.assertTrue(any("stray.png" in f for f in self.fails()))
        (self.site / "public/achievements/stray.png").unlink()
        (self.t / "live_media/achievements/loose.png").write_bytes(b"loose")
        self.assertTrue(any("loose.png" in f for f in self.fails()))

    def test_a_skipped_achievement_still_counts_as_one_rendered_card(self):
        dist = write_dist(self.t / "dist", ["a1", "a2", "a3", "a9"])
        self.assertEqual(self.fails(dist_dir=dist), [])
        write_dist(self.t / "dist", ["a1", "a2", "a9"])
        fails = self.fails(dist_dir=dist)
        self.assertTrue(any("rendered" in f and "a3" in f for f in fails), fails)

    def test_the_cli_takes_a_repeatable_skipped_achievement_id(self):
        code, out, err = self.cli("--skipped-certificate-id", "c2", "--skipped-achievement-id", "a3")
        self.assertEqual(code, 0, out + err)
        self.assertIn("skipped achievement a3", out)
        self.assertIn("passed", out)
        code, out, err = self.cli("--skipped-certificate-id", "c2", "--skipped-achievement-id", "a3",
                                  "--skipped-achievement-id", "a2")
        self.assertEqual(code, 0, out + err)  # a2 has no file at all: skipping it changes nothing but is allowed
        self.assertIn("skipped achievement a2", out)

    def test_the_cli_exits_non_zero_when_the_skipped_id_is_not_given(self):
        code, out, _ = self.cli("--skipped-certificate-id", "c2")
        self.assertEqual(code, 1)
        self.assertIn("a3", out)

    def test_the_cli_reads_skipped_achievement_ids_from_the_export_report(self):
        code, out, err = self.cli("--report", self.t / "rep.json")
        self.assertEqual(code, 0, out + err)
        self.assertIn("skipped achievement a3", out)
        self.assertIn("skipped certificate c2", out)

    def test_a_report_without_the_achievement_key_is_tolerated(self):
        rep = json.loads((self.t / "rep.json").read_text(encoding="utf8"))
        del rep["skipped_achievement_files"]
        (self.t / "rep_old.json").write_text(json.dumps(rep), encoding="utf8")
        code, out, err = self.cli("--report", self.t / "rep_old.json")
        self.assertEqual(code, 1, out + err)  # a3 is not skipped now, so it fails; but the run does not crash
        self.assertIn("a3", out)
        self.assertIn("skipped certificate c2", out)
        self.assertNotIn("Traceback", err)

    def test_no_resume_text_reaches_the_output_or_the_returned_data(self):
        data = self.content()
        next(a for a in data["achievements"] if a["id"] == "a3")["file"] = "GONE.png"  # a failure on a3
        next(a for a in data["achievements"] if a["id"] == "a1")["title"] = "Changed " + MARKER
        self.save(data)
        dist = write_dist(self.t / "dist", ["a1"])
        code, out, err = self.cli("--report", self.t / "rep.json", "--dist", dist)
        self.assertEqual(code, 1)
        self.assertTrue(out)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            fails = self.fails(dist_dir=dist)
            rep = preservation_report(self.t / "live.db", self.t / "live_media", self.site, dist,
                                      ["c2"], ["a3"])
        self.assertTrue(fails)
        for text in (out, err, buf.getvalue(), json.dumps(fails), json.dumps(rep), json.dumps(self.report)):
            self.assertNotIn(MARKER, text)


if __name__ == "__main__":
    unittest.main()
