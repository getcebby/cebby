#!/usr/bin/env python3
"""Synthetic integration tests. Requires Docker, SUPABASE and SUPABASE_LINUX_BINARY.

Never calls backup.sh or uses production credentials. Uses the real rehearsal cleanup.
"""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTAINER = "supabase_db_cebby-restore-rehearsal"
BASE = "supabase_db_cebby-synthetic-check"
URL = "postgresql://postgres:postgres@127.0.0.1:5432/postgres"


def command(args, **kwargs):
    return subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **kwargs)


def main():
    # Create a synthetic fixture on the isolated local database started by the caller.
    # BASE is intentionally distinct from the rehearsal's container.
    subprocess.run([str(ROOT / "scripts/db-migration-check/isolate.sh"), BASE, "--verify"], check=True)
    with tempfile.TemporaryDirectory(prefix="cebby-synthetic-") as directory:
        work = Path(directory)
        backup = work / "backup"
        backup.mkdir()
        (backup / "roles.sql").write_text("create role cebby_reader;\n")
        (backup / "schema.sql").write_text("create extension if not exists pg_cron;\ncreate table public.fixture(id int primary key, value text);\n")
        (backup / "data.sql").write_text("COPY public.fixture (id, value) FROM stdin;\n1\tSYNTHETIC_PRIVATE_SENTINEL\n\\.\n")
        (backup / "cron.sql").write_text("-- no jobs\n")
        (backup / "manifest.json").write_text("{}\n")
        (backup / "migrations.txt").write_text("20260101000000 baseline\n")
        env = dict(os.environ, DB_CONTAINER=BASE, PSQL_VERBOSITY="sqlstate")
        result = command(["docker", "exec", BASE, "psql", "-U", "postgres", "-c",
                          "drop table if exists public.fixture; drop role if exists cebby_reader;"])
        assert result.returncode == 0, result.stdout
        result = command([str(ROOT / "scripts/db-backup/restore.sh"), str(backup), URL], env=env)
        assert result.returncode == 0, result.stdout
        query = "source scripts/db-backup/lib.sh; url_sql \"$1\" \"$2\""
        for filename, sql in [("fingerprint.txt", "fingerprint.sql"), ("dump-rows.txt", "counts.sql")]:
            result = command(["bash", "-c", query, "bash", URL, str(ROOT / "scripts/db-backup/sql" / sql)], env=env, cwd=ROOT)
            assert result.returncode == 0, result.stdout
            (backup / filename).write_text(result.stdout)
        repo = work / "repo"
        (repo / "scripts").mkdir(parents=True)
        (repo / "scripts/db-migration-check").symlink_to(ROOT / "scripts/db-migration-check", target_is_directory=True)
        (repo / ".github/workflows").mkdir(parents=True)
        shutil.copy(ROOT / ".github/workflows/deploy-services.yml", repo / ".github/workflows/deploy-services.yml")
        migrations = repo / "services/core/supabase/migrations"
        migrations.mkdir(parents=True)
        (migrations / "20260101000000_baseline.sql").write_text("create table public.fixture(id int primary key, value text);\n")
        tests = repo / "services/core/supabase/tests"
        tests.mkdir()
        (tests / "fixture_test.sql").write_text("begin; select plan(1); select has_column('public', 'fixture', 'extra', 'pending migration ran'); select * from finish(); rollback;\n")
        cases = [
            ("good", "20260102000000_good.sql", "alter table public.fixture add column extra int;", True),
            ("broken", "20260102000000_broken.sql", "select missing_column from public.fixture;", False),
            ("out_of_order", "20250101000000_old.sql", "select 1;", False),
            ("existing_rows", "20260102000000_rows.sql", "alter table public.fixture add constraint empty_value check (value = '');", False),
            ("duplicate", "20260101000000_duplicate.sql", "select 1;", False),
        ]
        env.update(MIGRATION_CHECK_REPO=str(repo))
        env.pop("DB_CONTAINER")
        for label, name, sql, success in cases:
            migration = migrations / name
            migration.write_text(sql + "\n")
            result = command([str(ROOT / "scripts/db-backup/rehearse.sh"), str(backup)], env=env)
            print(result.stdout, end="")
            assert (result.returncode == 0) == success, label
            assert success or name in result.stdout, f"missing filename: {label}"
            assert "SYNTHETIC_PRIVATE_SENTINEL" not in result.stdout, "row leaked"
            assert command(["docker", "inspect", CONTAINER]).returncode != 0, "container survived failure"
            assert command(["docker", "volume", "inspect", CONTAINER]).returncode != 0, "volume survived failure"
            migration.unlink()
            print(f"Synthetic case passed: {label}; database and volume removed")
        # Open egress MUST fail the same gate (no production requests are attempted).
        subprocess.run(["docker", "network", "disconnect", "none", BASE], check=True)
        subprocess.run(["docker", "network", "connect", "bridge", BASE], check=True)
        canary = command(["docker", "run", "-d", "--rm", "--entrypoint", "sh", "postgres:17-alpine",
                          "-c", "nc -l -p 8765 >/dev/null"]).stdout.strip()
        try:
            address = command(["docker", "inspect", "-f", "{{.NetworkSettings.Networks.bridge.IPAddress}}", canary]).stdout.strip()
            result = command(["docker", "exec", BASE, "bash", "-c",
                              'timeout 3 bash -c \'echo >/dev/tcp/$1/8765\' bash "$1"', "bash", address])
            assert result.returncode == 0, "open-network canary unreachable"
        finally:
            command(["docker", "rm", "-f", canary])
        result = command([str(ROOT / "scripts/db-migration-check/isolate.sh"), BASE, "--verify"])
        assert result.returncode != 0, "open network passed isolation gate"
        print("Synthetic case passed: open egress rejected")
        # Exercise the dump owner's failure trap without ever calling backup.sh.
        fake = work / "cleanup-repo/scripts"
        (fake / "db-migration-check").mkdir(parents=True)
        (fake / "db-backup").mkdir()
        shutil.copy(ROOT / "scripts/db-migration-check/run.sh", fake / "db-migration-check/run.sh")
        (fake / "db-backup/backup.sh").write_text('#!/bin/sh\nmkdir -p "$1"\nprintf synthetic > "$1/data.sql"\n')
        (fake / "db-backup/rehearse.sh").write_text('#!/bin/sh\nexit 1\n')
        for file in (fake / "db-backup").glob("*.sh"):
            file.chmod(0o700)
        result = command([str(fake / "db-migration-check/run.sh")], env=dict(env, RUNNER_TEMP=str(work)))
        assert result.returncode != 0
        assert not (work / "cebby-migration-check").exists(), "dump survived failure"
        print("Synthetic case passed: dump removed after failure")


if __name__ == "__main__":
    main()
