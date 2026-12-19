"""Tests for scripts/export_from_django.py. All data here is made up; the database is a throwaway
SQLite file in a temp directory. Table and column names follow resume/models.py (app label `resume`)."""
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]
REPO = SCRIPTS.parent
sys.path.insert(0, str(SCRIPTS))
from export_from_django import export, ExportError  # noqa: E402

SCHEMA = """
CREATE TABLE resume_personalinfo (id char(32), first_name, last_name, email, phone, address1, address2,
  city, state, zip_code, linkedin, github, portfolio, summary, updated_at);
CREATE TABLE resume_education (id char(32), personal_info_id, institution, degree, field_of_study,
  start_date, end_date, gpa, description);
CREATE TABLE resume_workexperience (id char(32), personal_info_id, company, position, city, state,
  start_date, end_date, description);
CREATE TABLE resume_skill (id char(32), personal_info_id, name, level);
CREATE TABLE resume_certification (id char(32), personal_info_id, name, issuing_organization,
  completion_date, credential_url, description, certificate_file);
CREATE TABLE resume_project (id char(32), personal_info_id, title, description, project_url, github_url,
  image, start_date, end_date);
CREATE TABLE resume_project_technologies (id integer, project_id char(32), skill_id char(32));
CREATE TABLE resume_achievement (id char(32), personal_info_id, title, description, image, date_achieved);
CREATE TABLE resume_codesample (id integer, project_id char(32), technology_id char(32), code, filename, description);
CREATE TABLE resume_projectframework (id integer, name, icon, description, language);
CREATE TABLE resume_projectdemo (id integer, project_id char(32), framework_id integer, source_code, configuration, demo_url);
"""


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.db = self.tmp / "db.sqlite3"
        self.media = self.tmp / "media"
        (self.media / "achievements").mkdir(parents=True)
        (self.media / "certifications").mkdir()
        (self.media / "achievements" / "badge.png").write_bytes(b"\x89PNG-fake-bytes")
        (self.media / "achievements" / "cert.pdf").write_bytes(b"%PDF-1.4 fake pdf bytes")
        (self.media / "achievements" / "orphan.png").write_bytes(b"orphan")
        (self.media / "certifications" / "cert.pdf").write_bytes(b"%PDF-1.4 certification bytes")
        con = sqlite3.connect(self.db)
        con.executescript(SCHEMA)
        con.execute("INSERT INTO resume_personalinfo VALUES ('p','Test','Person','t@example.com','(555) 010-0000',"
                    "'1 Test St','','Testville','CA','90000','','','','Fixture summary','2024-01-01')")
        con.execute("INSERT INTO resume_achievement VALUES ('a1','p','Older','', 'achievements/badge.png','2023-01-15')")
        con.execute("INSERT INTO resume_achievement VALUES ('a2','p','Newer','line1\nline2','achievements/cert.pdf','2024-06-01')")
        con.execute("INSERT INTO resume_achievement VALUES ('a3','p','Undated','', NULL, NULL)")
        con.execute("INSERT INTO resume_certification VALUES ('c1','p','Cert One','Org A','2024-03-01',"
                    "'https://example.com/c1','d1','certifications/cert.pdf')")
        con.commit()
        con.close()
        self.site = self.tmp / "site"
        self.report = self.tmp / "report.json"

    def sql(self, statement, *args):
        con = sqlite3.connect(self.db)
        con.execute(statement, args)
        con.commit()
        con.close()

    def run_export(self, approved=True, skip=False, skip_achievements=False):
        return export(self.db, self.media, self.site, "Tester", self.report, approved, skip,
                      skip_missing_achievement_files=skip_achievements)

    def content(self):
        return json.loads((self.site / "src/content/resume.json").read_text(encoding="utf8"))

    def assertNothingWritten(self):
        self.assertFalse((self.site / "src/content/resume.json").exists())
        self.assertFalse((self.site / "public").exists())
        self.assertFalse(self.report.exists())


class ExportTests(Base):
    def test_refuses_without_approval_and_writes_nothing(self):
        with self.assertRaises(ExportError):
            self.run_export(approved=False)
        self.assertNothingWritten()

    def test_achievements_kept_in_order_with_files_byte_for_byte(self):
        report = self.run_export()
        data = self.content()
        titles = [a["title"] for a in data["achievements"]]
        self.assertEqual(titles, ["Newer", "Older", "Undated"])  # newest first, undated last
        self.assertEqual(report["counts"]["achievements"], 3)
        newer = data["achievements"][0]
        self.assertEqual(newer["file"], "cert.pdf")
        self.assertEqual(newer["description"], "line1\nline2")
        self.assertIsNone(data["achievements"][2]["file"])
        self.assertIsNone(data["achievements"][2]["date_achieved"])
        for name in ("badge.png", "cert.pdf"):
            self.assertEqual(sha(self.media / "achievements" / name),
                             sha(self.site / "public/achievements" / name))
        self.assertEqual([a["id"] for a in report["achievements"]], ["a2", "a1"])
        self.assertTrue(all(a["copied"] and len(a["sha256"]) == 64 for a in report["achievements"]))

    def test_unreferenced_file_is_reported_and_copied(self):
        report = self.run_export()
        self.assertEqual(report["unreferenced_files"], ["orphan.png"])
        self.assertTrue((self.site / "public/achievements/orphan.png").exists())

    def test_missing_referenced_file_stops_the_export(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        with self.assertRaises(ExportError) as ctx:
            self.run_export()
        self.assertIn("cert.pdf", str(ctx.exception))
        self.assertNothingWritten()

    def test_database_is_not_changed(self):
        before = sha(self.db)
        self.run_export()
        self.assertEqual(before, sha(self.db))

    def test_missing_database_is_an_export_error_and_is_not_created(self):
        self.db.unlink()
        with self.assertRaises(ExportError):
            self.run_export()
        self.assertFalse(self.db.exists())

    def test_headline_comes_from_the_argument(self):
        self.run_export()
        self.assertEqual(self.content()["personal_info"]["headline"], "Tester")

    def test_stored_name_with_path_traversal_is_refused(self):
        (self.tmp / "secret.pdf").write_bytes(b"secret")
        self.sql("UPDATE resume_achievement SET image='../secret.pdf' WHERE id='a1'")
        with self.assertRaises(ExportError) as ctx:
            self.run_export()
        self.assertIn("secret.pdf", str(ctx.exception))
        self.assertNothingWritten()

    def test_absolute_stored_name_is_refused(self):
        self.sql("UPDATE resume_achievement SET image=? WHERE id='a1'", str(self.tmp / "secret.pdf"))
        (self.tmp / "secret.pdf").write_bytes(b"secret")
        with self.assertRaises(ExportError):
            self.run_export()
        self.assertNothingWritten()

    def test_disallowed_extension_is_refused(self):
        (self.media / "achievements" / "run.exe").write_bytes(b"x")
        self.sql("UPDATE resume_achievement SET image='achievements/run.exe' WHERE id='a1'")
        with self.assertRaises(ExportError) as ctx:
            self.run_export()
        self.assertIn("run.exe", str(ctx.exception))
        self.assertNothingWritten()

    def test_unreferenced_file_with_disallowed_extension_is_not_copied(self):
        (self.media / "achievements" / "notes.txt").write_bytes(b"x")
        report = self.run_export()
        self.assertNotIn("notes.txt", report["unreferenced_files"])
        self.assertFalse((self.site / "public/achievements/notes.txt").exists())
        self.assertTrue(any("notes.txt" in w for w in report["warnings"]))

    def test_education_start_date_may_be_null_and_gpa_is_a_number(self):
        self.sql("INSERT INTO resume_education VALUES ('e1','p','Uni','BS','CS',NULL,'2020-05-01',3.5,NULL)")
        self.run_export()
        e = self.content()["education"][0]
        self.assertIsNone(e["start_date"])
        self.assertEqual(e["gpa"], 3.5)
        self.assertEqual(e["description"], "")

    def test_report_is_written_and_counts_cover_every_table(self):
        report = self.run_export()
        self.assertEqual(json.loads(self.report.read_text(encoding="utf8")), report)
        self.assertEqual(report["counts"]["personal_info"], 1)
        self.assertEqual(report["counts"]["certifications"], 1)
        self.assertEqual(report["skipped_certificate_files"], [])
        for key in ("education", "work_experience", "skills", "projects", "code_samples",
                    "project_frameworks", "project_demos"):
            self.assertEqual(report["counts"][key], 0)

    def test_projects_frameworks_demos_and_samples_export(self):
        (self.media / "projects").mkdir()
        (self.media / "frameworks").mkdir()
        (self.media / "projects" / "shot.png").write_bytes(b"shot")
        (self.media / "frameworks" / "icon.png").write_bytes(b"icon")
        self.sql("INSERT INTO resume_skill VALUES ('s1','p','Python','expert')")
        self.sql("INSERT INTO resume_project VALUES ('pr1','p','Proj','desc','','https://github.com/x/y',"
                 "'projects/shot.png','2023-01-01',NULL)")
        self.sql("INSERT INTO resume_project_technologies VALUES (1,'pr1','s1')")
        self.sql("INSERT INTO resume_projectframework VALUES (1,'MVC','frameworks/icon.png','fd','Python')")
        self.sql("INSERT INTO resume_projectdemo VALUES (1,'pr1',1,'print(1)','{\"a\": 1}','')")
        self.sql("INSERT INTO resume_codesample VALUES (1,'pr1','s1','x=1','a.py',NULL)")
        self.run_export()
        d = self.content()
        self.assertEqual(d["projects"][0]["technologies"], ["s1"])
        self.assertEqual(d["projects"][0]["image"], "shot.png")
        self.assertEqual(d["project_frameworks"][0]["icon"], "icon.png")
        self.assertEqual(d["project_demos"][0]["framework_id"], "1")
        self.assertEqual(d["project_demos"][0]["configuration"], {"a": 1})
        self.assertEqual(d["code_samples"][0]["technology"], "s1")
        self.assertEqual(sha(self.media / "projects/shot.png"), sha(self.site / "public/projects/shot.png"))
        self.assertEqual(sha(self.media / "frameworks/icon.png"), sha(self.site / "public/frameworks/icon.png"))


class CertificationTests(Base):
    def test_certification_pdf_copied_byte_for_byte(self):
        report = self.run_export()
        c = self.content()["certifications"][0]
        self.assertEqual(c["certificate_file"], "cert.pdf")
        self.assertEqual(c["issuing_organization"], "Org A")
        self.assertEqual(c["completion_date"], "2024-03-01")
        self.assertEqual(sha(self.media / "certifications/cert.pdf"),
                         sha(self.site / "public/certifications/cert.pdf"))
        self.assertEqual([x["id"] for x in report["certifications"]], ["c1"])
        self.assertTrue(report["certifications"][0]["copied"])
        self.assertEqual(report["counts"]["certifications"], 1)

    def test_certification_without_a_file_exports_null(self):
        self.sql("INSERT INTO resume_certification VALUES ('c2','p','No File','Org B','2023-01-01','','',NULL)")
        self.run_export()
        by_id = {c["id"]: c for c in self.content()["certifications"]}
        self.assertIsNone(by_id["c2"]["certificate_file"])
        self.assertEqual(by_id["c2"]["credential_url"], "")
        self.assertEqual(by_id["c2"]["description"], "")

    def test_in_progress_certification_has_null_completion_date_and_sorts_last(self):
        self.sql("INSERT INTO resume_certification VALUES ('c3','p','Underway','Org C',NULL,'','','')")
        self.run_export()
        certs = self.content()["certifications"]
        self.assertEqual([c["id"] for c in certs], ["c1", "c3"])
        self.assertIsNone(certs[1]["completion_date"])
        self.assertIsNone(certs[1]["certificate_file"])  # '' means no file

    def test_missing_certificate_file_stops_the_export(self):
        (self.media / "certifications" / "cert.pdf").unlink()
        with self.assertRaises(ExportError) as ctx:
            self.run_export()
        self.assertIn("certifications/cert.pdf", str(ctx.exception).replace("\\", "/"))
        self.assertNothingWritten()

    def test_skip_flag_exports_null_for_missing_certificate_and_reports_it(self):
        self.sql("INSERT INTO resume_certification VALUES ('c4','p','Gone','Org D','2022-01-01','','',"
                 "'certifications/GONE.pdf')")
        report = self.run_export(skip=True)
        by_id = {c["id"]: c for c in self.content()["certifications"]}
        self.assertIsNone(by_id["c4"]["certificate_file"])
        self.assertEqual(by_id["c1"]["certificate_file"], "cert.pdf")  # others unaffected
        self.assertTrue((self.site / "public/certifications/cert.pdf").is_file())
        self.assertEqual(report["skipped_certificate_files"],
                         [{"id": "c4", "original_path": "certifications/GONE.pdf"}])
        self.assertEqual(sum("GONE.pdf" in w for w in report["warnings"]), 1)
        self.assertEqual([x["id"] for x in report["certifications"]], ["c1"])

    def test_without_skip_flag_the_same_case_stops_and_writes_nothing(self):
        self.sql("INSERT INTO resume_certification VALUES ('c4','p','Gone','Org D','2022-01-01','','',"
                 "'certifications/GONE.pdf')")
        with self.assertRaises(ExportError) as ctx:
            self.run_export(skip=False)
        self.assertIn("GONE.pdf", str(ctx.exception))
        self.assertNothingWritten()

    def test_skip_flag_does_not_excuse_missing_achievement_files(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        with self.assertRaises(ExportError):
            self.run_export(skip=True)
        self.assertNothingWritten()

    def test_skip_flag_does_not_excuse_path_traversal(self):
        self.sql("UPDATE resume_certification SET certificate_file='../x.pdf' WHERE id='c1'")
        with self.assertRaises(ExportError):
            self.run_export(skip=True)
        self.assertNothingWritten()


NODE_OK = shutil.which("node") is not None and (SCRIPTS / "node_modules").is_dir()


class AchievementSkipTests(Base):
    """--skip-missing-achievement-files: an achievement whose file is gone exports with file null."""

    def validate(self):
        proc = subprocess.run(
            ["node", str(SCRIPTS / "validate-content.mjs"),
             "--content", str(self.site / "src/content/resume.json"),
             "--schema", str(REPO / "site/src/content/resume.schema.json"),
             "--public", str(self.site / "public")],
            capture_output=True, text=True, cwd=str(REPO))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)

    def test_flag_on_exports_null_file_and_reports_it(self):
        (self.media / "achievements" / "cert.pdf").unlink()  # a2 "Newer"
        report = self.run_export(skip_achievements=True)
        by_id = {a["id"]: a for a in self.content()["achievements"]}
        self.assertIsNone(by_id["a2"]["file"])
        self.assertEqual(by_id["a2"]["title"], "Newer")
        self.assertEqual(by_id["a2"]["description"], "line1\nline2")
        self.assertEqual(by_id["a2"]["date_achieved"], "2024-06-01")
        self.assertEqual(by_id["a1"]["file"], "badge.png")  # others unaffected
        self.assertIsNone(by_id["a3"]["file"])
        self.assertEqual(report["skipped_achievement_files"],
                         [{"id": "a2", "original_path": "achievements/cert.pdf"}])
        self.assertEqual(sum("cert.pdf" in w and "achievement" in w for w in report["warnings"]), 1)
        self.assertEqual([x["id"] for x in report["achievements"]], ["a1"])
        self.assertTrue(all(len(x["sha256"]) == 64 for x in report["achievements"]))
        self.assertEqual(sha(self.media / "achievements/badge.png"), sha(self.site / "public/achievements/badge.png"))
        self.assertFalse((self.site / "public/achievements/cert.pdf").exists())
        self.assertEqual(sha(self.media / "certifications/cert.pdf"), sha(self.site / "public/certifications/cert.pdf"))
        self.assertEqual(report["skipped_certificate_files"], [])
        self.assertEqual(report["counts"]["achievements"], 3)
        self.assertEqual(json.loads(self.report.read_text(encoding="utf8")), report)
        self.assertEqual([a["title"] for a in self.content()["achievements"]], ["Newer", "Older", "Undated"])

    def test_flag_on_changes_nothing_else_in_resume_json(self):
        full = self.run_export()
        reference = self.content()
        full_counts = full["counts"]
        shutil.rmtree(self.site)
        self.report.unlink()
        (self.media / "achievements" / "cert.pdf").unlink()
        report = self.run_export(skip_achievements=True)
        for a in reference["achievements"]:
            if a["id"] == "a2":
                a["file"] = None
        self.assertEqual(self.content(), reference)
        self.assertEqual(report["counts"], full_counts)

    @unittest.skipUnless(NODE_OK, "node or scripts/node_modules is missing: cannot run the real validator")
    def test_flag_on_result_validates_against_the_schema(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        self.run_export(skip_achievements=True)
        self.validate()

    def test_flag_off_still_stops_and_writes_nothing(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        with self.assertRaises(ExportError) as ctx:
            self.run_export(skip_achievements=False)
        self.assertIn("cert.pdf", str(ctx.exception))
        self.assertNothingWritten()

    def test_flag_on_does_not_hide_a_missing_certificate_file(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        (self.media / "certifications" / "cert.pdf").unlink()
        with self.assertRaises(ExportError) as ctx:
            self.run_export(skip_achievements=True)
        self.assertIn("certifications/cert.pdf", str(ctx.exception).replace("\\", "/"))
        self.assertNothingWritten()

    def test_flag_on_does_not_hide_a_missing_project_file(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        self.sql("INSERT INTO resume_project VALUES ('pr1','p','Proj','desc','','','projects/GONE.png','2023-01-01',NULL)")
        with self.assertRaises(ExportError) as ctx:
            self.run_export(skip_achievements=True)
        self.assertIn("GONE.png", str(ctx.exception))
        self.assertNothingWritten()

    def test_flag_on_does_not_hide_a_missing_framework_icon(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        self.sql("INSERT INTO resume_projectframework VALUES (1,'MVC','frameworks/GONE.png','fd','Python')")
        with self.assertRaises(ExportError) as ctx:
            self.run_export(skip_achievements=True)
        self.assertIn("GONE.png", str(ctx.exception))
        self.assertNothingWritten()

    def test_flag_on_does_not_excuse_an_unsafe_achievement_name(self):
        self.sql("UPDATE resume_achievement SET image='../x.pdf' WHERE id='a1'")
        with self.assertRaises(ExportError):
            self.run_export(skip_achievements=True)
        self.assertNothingWritten()

    def test_empty_or_null_image_is_unchanged_and_not_reported_as_skipped(self):
        self.sql("INSERT INTO resume_achievement VALUES ('a4','p','Blank','','','2020-01-01')")
        for flag in (False, True):
            if self.site.exists():
                shutil.rmtree(self.site)
            report = self.run_export(skip_achievements=flag)
            by_id = {a["id"]: a for a in self.content()["achievements"]}
            self.assertIsNone(by_id["a3"]["file"])
            self.assertIsNone(by_id["a4"]["file"])
            self.assertEqual(report["skipped_achievement_files"], [])

    def test_no_flag_report_has_an_empty_skipped_achievement_list(self):
        self.assertEqual(self.run_export()["skipped_achievement_files"], [])

    def test_cli_flag_prints_a_count_only_line(self):
        (self.media / "achievements" / "cert.pdf").unlink()
        args = [sys.executable, str(SCRIPTS / "export_from_django.py"), "--db", str(self.db),
                "--media", str(self.media), "--site", str(self.site), "--headline", "Tester",
                "--report", str(self.report), "--ray-approved"]
        bad = subprocess.run(args, capture_output=True, text=True)
        self.assertEqual(bad.returncode, 2)
        good = subprocess.run(args + ["--skip-missing-achievement-files"], capture_output=True, text=True)
        self.assertEqual(good.returncode, 0, good.stderr)
        self.assertIn("skipped 1 missing achievement file(s); see the report", good.stdout)
        for marker in ("Newer", "Older", "line1"):
            self.assertNotIn(marker, good.stdout + good.stderr)


class SchemaValidationTest(Base):
    @unittest.skipUnless(NODE_OK, "node or scripts/node_modules is missing: cannot run the real validator")
    def test_null_personal_info_columns_export_as_empty_strings_and_validate(self):
        self.sql("UPDATE resume_personalinfo SET address1=NULL, address2=NULL, zip_code=NULL, "
                 "linkedin=NULL, github=NULL, portfolio=NULL")
        self.sql("INSERT INTO resume_education VALUES ('e1','p','Uni','BS','CS',NULL,NULL,NULL,NULL)")
        self.sql("INSERT INTO resume_certification VALUES ('c3','p','Underway','Org C',NULL,NULL,NULL,NULL)")
        self.run_export()
        pi = self.content()["personal_info"]
        for k in ("address1", "address2", "zip_code", "linkedin", "github", "portfolio"):
            self.assertEqual(pi[k], "", k)
        proc = subprocess.run(
            ["node", str(SCRIPTS / "validate-content.mjs"),
             "--content", str(self.site / "src/content/resume.json"),
             "--schema", str(REPO / "site/src/content/resume.schema.json"),
             "--public", str(self.site / "public")],
            capture_output=True, text=True, cwd=str(REPO))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("valid", proc.stdout)


class LandingTests(Base):
    """The Django database has no landing text; the export carries over the old hard-coded landing copy once."""

    def test_export_writes_the_landing_block(self):
        self.run_export()
        landing = self.content()["landing"]
        self.assertEqual(len(landing["highlights"]), 3)
        self.assertEqual(len(landing["journey"]), 4)
        self.assertTrue(landing["lede"].startswith("I translate business needs into working software."))
        self.assertEqual(landing["journey_title"], "My journey in technology and innovation")
        self.assertEqual(landing["highlights"][0], {"title": "15+ years", "detail": "implementing business solutions"})
        self.assertEqual([j["title"] for j in landing["journey"]],
                         ["Foundations in Innovation", "Technical Leadership", "Architecture & Design",
                          "Quality Assurance & Testing"])
        for text in [landing["lede"]] + [j["body"] for j in landing["journey"]]:
            self.assertNotIn("\n", text)
            self.assertNotIn("  ", text)
            self.assertNotIn("&amp;", text)

    def test_landing_is_not_counted_as_a_database_table(self):
        report = self.run_export()
        self.assertNotIn("landing", report["counts"])

    @unittest.skipUnless(NODE_OK, "node or scripts/node_modules is missing: cannot run the real validator")
    def test_exported_content_with_landing_validates_against_the_schema(self):
        self.run_export()
        proc = subprocess.run(
            ["node", str(SCRIPTS / "validate-content.mjs"),
             "--content", str(self.site / "src/content/resume.json"),
             "--schema", str(REPO / "site/src/content/resume.schema.json"),
             "--public", str(self.site / "public")],
            capture_output=True, text=True, cwd=str(REPO))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)


if __name__ == "__main__":
    unittest.main()
