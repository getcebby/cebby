#!/usr/bin/env python3
"""Run the real CLI against the isolated restore; never forward database output."""
import ast
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile


def run(args, *, data=None):
    return subprocess.run(args, input=data, text=True, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, timeout=600)


def require(result, label, files=()):
    if result.returncode:
        # Only repository filenames and SQLSTATEs may cross the logging boundary.
        applying = re.findall(r"(?m)^Applying migration ([a-zA-Z0-9_]+\.sql)\.\.\.$", result.stdout)
        named = [f for f in files if f.name in applying[-1:]]
        if not named:
            named = [f for f in files if f.name in result.stdout]
        print(f"FAILED: {label}", flush=True)
        for file in named:
            print(f"Migration: {file}", flush=True)
        for code in sorted(set(re.findall(r"SQLSTATE ([0-9A-Z]{5})\b", result.stdout))):
            print(f"SQLSTATE {code}", flush=True)
        raise SystemExit(1)


def main():
    repo = Path(os.environ["MIGRATION_CHECK_REPO"]).resolve()
    backup, url = sys.argv[1:]
    container = os.environ["DB_CONTAINER"]
    binary = Path(os.environ["SUPABASE_LINUX_BINARY"]).resolve()
    # CLI release binaries require glibc; the database/client images use musl.
    image = "debian:bookworm-slim"
    # Read the deploy matrix itself, so a service cannot be silently forgotten.
    deploy = (repo / ".github/workflows/deploy-services.yml").read_text()
    matrix = re.search(r"service:\s*(\[[^\n]+\])", deploy.split("  run-migrations:", 1)[1])
    services = ast.literal_eval(matrix[1])
    if not services or any(not re.fullmatch(r"[a-z]+", s) for s in services):
        raise ValueError("invalid deploy matrix")
    all_files = []
    seen = {}
    for service in services:
        for file in sorted((repo / f"services/{service}/supabase/migrations").glob("*.sql")):
            if not re.fullmatch(r"[0-9]+_[a-zA-Z0-9_]+\.sql", file.name):
                raise ValueError("invalid migration filename")
            relative = file.relative_to(repo)
            version = file.name.split("_", 1)[0]
            if version in seen:
                print(f"Duplicate migration number: {seen[version]} and {relative}", flush=True)
                raise SystemExit(1)
            seen[version] = relative
            all_files.append(relative)

    def sql(statement):
        return run(["docker", "exec", "-i", container, "psql", "-X", "-qAt", "-U", "postgres",
                    "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"], data=statement)

    with tempfile.TemporaryDirectory(prefix="cebby-migrations-") as directory:
        stage = Path(directory)
        (stage / "supabase/migrations").mkdir(parents=True)
        (stage / "supabase/config.toml").write_text('project_id = "migration-check"\n[db.seed]\nenabled = false\n')

        def cli(*args):
            return run(["docker", "run", "--rm", "--label", "cebby-migration-check", "--network", f"container:{container}",
                        "--user", f"{os.getuid()}:{os.getgid()}", "-e", "HOME=/tmp",
                        "-v", f"{binary}:/usr/local/bin/supabase:ro",
                        "-v", f"{stage}:/work", "-w", "/work", "--entrypoint", "/usr/local/bin/supabase", image,
                        *args, f"--remote={url}", "--yes"])

        # The normal backup deliberately exports versions separately from the dump.
        history = [line.split(" ", 1) for line in Path(backup, "migrations.txt").read_text().splitlines()]
        versions = [entry[0] for entry in history]
        if not versions or any(not re.fullmatch(r"[0-9]+", v) for v in versions):
            raise ValueError("invalid migration history")
        for entry in history:
            name = entry[1] if len(entry) > 1 else ""
            if not re.fullmatch(r"[a-zA-Z0-9_]*", name):
                raise ValueError("invalid migration history name")
            # repair requires matching local files, including remote-only versions.
            # Empty bodies restore history without executing historical migrations.
            (stage / "supabase/migrations" / f"{entry[0]}_{name}.sql").write_text("-- restored history\n")
        require(cli("migration", "repair", "--status", "applied", *versions), "restore migration history")
        # Same grants documented for a backup restore; the dump excludes this schema.
        require(sql("grant usage on schema supabase_migrations to cebby_reader;\n"
                    "grant select on supabase_migrations.schema_migrations to cebby_reader;\n"), "migration history grants")
        for service in services:
            files = [f for f in all_files if f.parts[1] == service]
            print(f"Checking migrations: {service}", flush=True)
            if not files:
                continue  # Exactly the deploy job's has_migrations guard.
            for previous in (stage / "supabase/migrations").glob("*.sql"):
                previous.unlink()
            for file in files:
                (stage / "supabase/migrations" / file.name).write_bytes((repo / file).read_bytes())
            # No include-all, history rewriting, or resetting between services.
            require(cli("db", "push"), f"db push for {service}", files)
        require(sql("create extension if not exists pgtap with schema extensions;\n"), "enable pgTAP")
        require(run([str(repo / "scripts/db-migration-check/isolate.sh"), container, "--verify"]), "isolation before tests")
        tests = sorted((repo / "services/core/supabase/tests").glob("*.sql"))
        if not tests:
            raise ValueError("no database tests found")
        for test in tests:
            if not re.fullmatch(r"[a-zA-Z0-9_]+\.sql", test.name):
                raise ValueError("invalid test filename")
            result = run(["docker", "run", "--rm", "--label", "cebby-migration-check", "--network", f"container:{container}",
                          "-e", "PGPASSWORD=postgres", "-v", f"{test}:/test.sql:ro",
                          "public.ecr.aws/supabase/pg_prove:3.36", "pg_prove",
                          "--host", "127.0.0.1", "--username", "postgres", "--dbname", "postgres", "/test.sql"])
            require(result, f"database test {test.relative_to(repo)}")
            print(f"Passed: {test.name}", flush=True)
    print("Production-copy migration check passed", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, IndexError, TypeError, subprocess.TimeoutExpired):
        # Exceptions can embed commands, output and connection strings.
        print("Migration check failed (infrastructure or invalid input; details withheld)", flush=True)
        sys.exit(1)
