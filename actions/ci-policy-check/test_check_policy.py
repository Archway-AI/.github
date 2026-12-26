#!/usr/bin/env python3
"""Unit tests for actions/ci-policy-check/check_policy.py."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock

SCRIPT = Path(__file__).resolve().parent / "check_policy.py"
SPEC = importlib.util.spec_from_file_location("check_policy", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
check_policy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(check_policy)


class CheckPolicyTests(unittest.TestCase):
    def test_valid_workflow_passes_strict_checks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            local_action = root / "actions" / "setup-node-pnpm" / "action.yml"
            local_action.parent.mkdir(parents=True)
            local_action.write_text(
                "\n".join(
                    [
                        "name: Local Setup",
                        "description: Valid local composite",
                        "runs:",
                        "  using: composite",
                        "  steps:",
                        "    - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            wf = root / ".github" / "workflows" / "ci.yml"
            wf.parent.mkdir(parents=True)
            wf.write_text(
                "\n".join(
                    [
                        "name: CI",
                        "on:",
                        "  pull_request:",
                        "permissions:",
                        "  contents: read",
                        "concurrency:",
                        "  group: ci-${{ github.ref }}",
                        "  cancel-in-progress: true",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-latest",
                        "    timeout-minutes: 15",
                        "    steps:",
                        "      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
                        "        with:",
                        "          persist-credentials: false",
                        "      - uses: ./actions/setup-node-pnpm",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            errors = check_policy.check_workflow_file(
                wf,
                max_timeout_minutes=60,
                require_sha_pins=True,
                require_persist_credentials_false=True,
                repo_root=root,
            )
            self.assertEqual(errors, [])

    def test_unpinned_tag_missing_timeout_concurrency_and_persist_credentials_fail(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            wf = Path(tmp) / "bad.yml"
            wf.write_text(
                "\n".join(
                    [
                        "name: Bad",
                        "on: [pull_request]",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-latest",
                        "    steps:",
                        "      - uses: actions/checkout@v4",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            errors = check_policy.check_workflow_file(
                wf,
                max_timeout_minutes=30,
                require_sha_pins=True,
                require_persist_credentials_false=True,
            )
            joined = "\n".join(errors)
            self.assertIn("concurrency", joined)
            self.assertIn("permissions", joined)
            self.assertIn("timeout-minutes", joined)
            self.assertIn("40-hex commit SHA", joined)
            self.assertIn("persist-credentials: false", joined)

    def test_duplicate_yaml_keys_fail_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            wf = Path(tmp) / "dup.yml"
            wf.write_text(
                "name: Dup\non: push\npermissions:\n  contents: read\npermissions:\n  contents: write\n",
                encoding="utf-8",
            )
            errors = check_policy.check_workflow_file(
                wf,
                max_timeout_minutes=60,
                require_sha_pins=False,
                require_persist_credentials_false=False,
            )
            self.assertEqual(len(errors), 1)
            self.assertIn("duplicate YAML key", errors[0])

    def test_composite_action_rejects_unpinned_uses_and_direct_expr_interpolation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            action = Path(tmp) / "action.yml"
            action.write_text(
                "\n".join(
                    [
                        "name: Bad Action",
                        "description: Unsafe test",
                        "runs:",
                        "  using: composite",
                        "  steps:",
                        "    - uses: actions/setup-node@v4",
                        "    - shell: bash",
                        "      run: echo ${{ inputs.foo }}",
                        "    - shell: bash",
                        "      run: echo ${{ inputs['foo'] }}",
                        "    - shell: bash",
                        "      run: echo ${{ format('{0}', inputs.foo) }}",
                        "    - shell: bash",
                        "      run: echo ${{ env.X || inputs.foo }}",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            errors = check_policy.check_action_file(
                action,
                require_sha_pins=True,
                require_persist_credentials_false=True,
            )
            joined = "\n".join(errors)
            self.assertIn("40-hex commit SHA", joined)
            interp_errors = [err for err in errors if "interpolates" in err]
            self.assertEqual(len(interp_errors), 4)

    def test_dco_verifies_signed_and_rejects_unsigned_commits(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            env = {
                "GIT_AUTHOR_NAME": "Test Dev",
                "GIT_AUTHOR_EMAIL": "dev@example.com",
                "GIT_COMMITTER_NAME": "Test Dev",
                "GIT_COMMITTER_EMAIL": "dev@example.com",
                "PATH": "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin",
            }
            subprocess.run(["git", "init", "-q"], cwd=repo, env=env, check=True)
            (repo / "a.txt").write_text("base\n", encoding="utf-8")
            subprocess.run(["git", "add", "a.txt"], cwd=repo, env=env, check=True)
            subprocess.run(["git", "commit", "-q", "-m", "base"], cwd=repo, env=env, check=True)
            base_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, env=env, text=True).strip()

            (repo / "a.txt").write_text("signed\n", encoding="utf-8")
            subprocess.run(["git", "add", "a.txt"], cwd=repo, env=env, check=True)
            subprocess.run(
                ["git", "commit", "-q", "-s", "-m", "feat: signed change"],
                cwd=repo,
                env=env,
                check=True,
            )
            signed_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, env=env, text=True).strip()
            self.assertEqual(check_policy.check_dco(repo, base_sha, signed_sha), [])

            (repo / "a.txt").write_text("unsigned\n", encoding="utf-8")
            subprocess.run(["git", "add", "a.txt"], cwd=repo, env=env, check=True)
            subprocess.run(
                ["git", "commit", "-q", "-m", "feat: unsigned change"],
                cwd=repo,
                env=env,
                check=True,
            )
            unsigned_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, env=env, text=True).strip()
            dco_errors = check_policy.check_dco(repo, signed_sha, unsigned_sha)
            self.assertEqual(len(dco_errors), 1)
            self.assertIn("missing Signed-off-by trailer", dco_errors[0])

            (repo / "a.txt").write_text("prose-spoof\n", encoding="utf-8")
            subprocess.run(["git", "add", "a.txt"], cwd=repo, env=env, check=True)
            subprocess.run(
                [
                    "git",
                    "commit",
                    "-q",
                    "-m",
                    "feat: body prose spoof\n\nSigned-off-by: Test Dev <dev@example.com>\n\nOrdinary prose after the line means it is not a trailer block.",
                ],
                cwd=repo,
                env=env,
                check=True,
            )
            prose_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, env=env, text=True).strip()
            prose_errors = check_policy.check_dco(repo, unsigned_sha, prose_sha)
            self.assertEqual(len(prose_errors), 1)
            self.assertIn("missing Signed-off-by trailer", prose_errors[0])

            empty_errors = check_policy.check_dco(repo, signed_sha, signed_sha)
            self.assertEqual(len(empty_errors), 1)
            self.assertIn("empty", empty_errors[0])

            bad_sha_errors = check_policy.check_dco(repo, "not-a-sha", signed_sha)
            self.assertEqual(len(bad_sha_errors), 1)
            self.assertIn("40-hex", bad_sha_errors[0])

    def test_docker_pinning_and_reusable_caller_jobs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            wf = Path(tmp) / "release.yml"
            wf.write_text(
                "\n".join(
                    [
                        "name: Release",
                        "on:",
                        "  workflow_dispatch:",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  caller:",
                        "    uses: Archway-AI/other/.github/workflows/sub.yml@11bd71901bbe5b1630ceea73d27597364c9af683",
                        "  container_step:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: docker://alpine:3.20",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            errors = check_policy.check_workflow_file(
                wf,
                max_timeout_minutes=60,
                require_sha_pins=True,
                require_persist_credentials_false=False,
            )
            self.assertEqual(len(errors), 1)
            self.assertIn("@sha256:", errors[0])

    def test_nested_local_composite_and_missing_local_action_fail_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            nested = root / "actions" / "foo" / "internal" / "action.yml"
            nested.parent.mkdir(parents=True)
            nested.write_text(
                "\n".join(
                    [
                        "name: Nested Helper",
                        "description: Nested composite with policy violations",
                        "runs:",
                        "  using: composite",
                        "  steps:",
                        "    - uses: actions/setup-node@v4",
                        "    - shell: bash",
                        "      run: echo ${{ inputs.secret }}",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            outer = root / "actions" / "foo" / "action.yml"
            outer.write_text(
                "\n".join(
                    [
                        "name: Outer Action",
                        "description: Calls nested local helper",
                        "runs:",
                        "  using: composite",
                        "  steps:",
                        "    - uses: ./actions/foo/internal",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            wf = root / ".github" / "workflows" / "ci.yml"
            wf.parent.mkdir(parents=True)
            wf.write_text(
                "\n".join(
                    [
                        "name: CI",
                        "on:",
                        "  push:",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: ./actions/foo",
                        "      - uses: ./actions/does-not-exist",
                        "      - uses: ./../outside",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            errors = check_policy.check_workflow_file(
                wf,
                max_timeout_minutes=60,
                require_sha_pins=True,
                require_persist_credentials_false=True,
                repo_root=root,
            )
            joined = "\n".join(errors)
            self.assertIn("40-hex commit SHA", joined)
            self.assertIn("interpolates", joined)
            self.assertIn("does not exist", joined)
            self.assertIn("escapes repository root", joined)

            # Recursive discovery via main() must also catch nested actions even without workflows referencing them.
            rc = check_policy.main(
                [
                    "--repo-root",
                    str(root),
                    "--actions-dir",
                    str(root / "actions"),
                    "--check-workflows",
                    "false",
                    "--check-actions",
                    "true",
                    "--require-sha-pins",
                    "true",
                ]
            )
            self.assertEqual(rc, 1)

    def test_mixed_case_checkout_enforces_persist_credentials_false(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            wf_missing = root / "missing.yml"
            wf_missing.write_text(
                "\n".join(
                    [
                        "name: Mixed Case Checkout Missing",
                        "on: push",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: Actions/Checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            err_missing = check_policy.check_workflow_file(
                wf_missing,
                max_timeout_minutes=60,
                require_sha_pins=True,
                require_persist_credentials_false=True,
                repo_root=root,
            )
            self.assertEqual(len(err_missing), 1)
            self.assertIn("persist-credentials: false", err_missing[0])

            wf_true = root / "true.yml"
            wf_true.write_text(
                "\n".join(
                    [
                        "name: Mixed Case Checkout True",
                        "on: push",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: Actions/Checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
                        "        with:",
                        "          persist-credentials: true",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            err_true = check_policy.check_workflow_file(
                wf_true,
                max_timeout_minutes=60,
                require_sha_pins=True,
                require_persist_credentials_false=True,
                repo_root=root,
            )
            self.assertEqual(len(err_true), 1)
            self.assertIn("persist-credentials: false", err_true[0])

            wf_false = root / "false.yml"
            wf_false.write_text(
                "\n".join(
                    [
                        "name: Mixed Case Checkout False",
                        "on: push",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: Actions/Checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
                        "        with:",
                        "          persist-credentials: false",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            err_false = check_policy.check_workflow_file(
                wf_false,
                max_timeout_minutes=60,
                require_sha_pins=True,
                require_persist_credentials_false=True,
                repo_root=root,
            )
            self.assertEqual(err_false, [])

    def test_reusable_workflow_preserves_persist_credentials_enforcement_in_nested_composite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            helper = root / "actions" / "helper" / "action.yml"
            helper.parent.mkdir(parents=True)
            helper.write_text(
                "\n".join(
                    [
                        "name: Helper",
                        "description: Noncompliant checkout inside nested helper",
                        "runs:",
                        "  using: composite",
                        "  steps:",
                        "    - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            wf_dir = root / ".github" / "workflows"
            wf_dir.mkdir(parents=True)
            (wf_dir / "a-caller.yml").write_text(
                "\n".join(
                    [
                        "name: Caller",
                        "on: push",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  call:",
                        "    uses: ./.github/workflows/z-reusable.yml",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            (wf_dir / "z-reusable.yml").write_text(
                "\n".join(
                    [
                        "name: Reusable",
                        "on:",
                        "  workflow_call:",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  run:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: ./actions/helper",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                rc = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "true",
                        "--check-actions",
                        "true",
                        "--require-sha-pins",
                        "true",
                        "--require-persist-credentials-false",
                        "true",
                    ]
                )
            self.assertEqual(rc, 1)
            self.assertIn("persist-credentials: false", stderr.getvalue())

    def test_repo_root_resolves_default_dirs_independent_of_cwd_and_rejects_escaping_symlink(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            root = base / "repo"
            outside = base / "outside"
            outside.mkdir()
            (outside / "evil.yml").write_text(
                "name: Evil\ndescription: Outside\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: echo ok\n",
                encoding="utf-8",
            )
            wf_dir = root / ".github" / "workflows"
            wf_dir.mkdir(parents=True)
            (wf_dir / "ci.yml").write_text(
                "\n".join(
                    [
                        "name: CI",
                        "on: push",
                        "permissions:",
                        "  contents: read",
                        "jobs:",
                        "  verify:",
                        "    runs-on: ubuntu-24.04",
                        "    timeout-minutes: 10",
                        "    steps:",
                        "      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
                        "        with:",
                        "          persist-credentials: false",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            action_dir = root / "actions" / "good"
            action_dir.mkdir(parents=True)
            (action_dir / "action.yml").write_text(
                "name: Good\ndescription: Ok\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: echo ok\n",
                encoding="utf-8",
            )

            # (a) Default relative dirs resolve against --repo-root even when process CWD is elsewhere.
            self.assertNotEqual(Path.cwd().resolve(), root.resolve())
            stdout_ok = io.StringIO()
            with contextlib.redirect_stdout(stdout_ok):
                rc_ok = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "true",
                        "--check-actions",
                        "true",
                        "--require-sha-pins",
                        "true",
                        "--require-persist-credentials-false",
                        "true",
                    ]
                )
            self.assertEqual(rc_ok, 0)
            self.assertIn("workflows=1, actions=1", stdout_ok.getvalue())

            # (b1) Discovered action manifest symlink escaping outside repo_root fails closed.
            escaped_dir = root / "actions" / "escaped"
            escaped_dir.mkdir(parents=True)
            (escaped_dir / "action.yml").symlink_to(outside / "evil.yml")
            stderr_action = io.StringIO()
            with contextlib.redirect_stderr(stderr_action):
                rc_escaped = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "false",
                        "--check-actions",
                        "true",
                        "--require-sha-pins",
                        "true",
                    ]
                )
            self.assertEqual(rc_escaped, 1)
            self.assertIn("outside repository root", stderr_action.getvalue())
            (escaped_dir / "action.yml").unlink()

            # (b2) Symlinked directory under actions/ escaping outside repo_root fails closed.
            (root / "actions" / "escaped-dir").symlink_to(outside, target_is_directory=True)
            stderr_dir = io.StringIO()
            with contextlib.redirect_stderr(stderr_dir):
                rc_escaped_dir = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "false",
                        "--check-actions",
                        "true",
                        "--require-sha-pins",
                        "true",
                    ]
                )
            self.assertEqual(rc_escaped_dir, 1)
            self.assertIn("outside repository root", stderr_dir.getvalue())
            (root / "actions" / "escaped-dir").unlink()

            # (b3) Discovered workflow symlink escaping outside repo_root fails closed.
            (wf_dir / "escaped.yml").symlink_to(outside / "evil.yml")
            stderr_wf = io.StringIO()
            with contextlib.redirect_stderr(stderr_wf):
                rc_escaped_wf = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "true",
                        "--check-actions",
                        "false",
                        "--require-sha-pins",
                        "true",
                    ]
                )
            self.assertEqual(rc_escaped_wf, 1)
            self.assertIn("outside repository root", stderr_wf.getvalue())

    def test_mixed_case_composite_using_still_enforces_step_policies(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            action = root / "actions" / "mixed" / "action.yml"
            action.parent.mkdir(parents=True)
            action.write_text(
                "\n".join(
                    [
                        "name: Mixed Case Composite",
                        "description: Uppercase Composite runtime value",
                        "runs:",
                        "  using: Composite",
                        "  steps:",
                        "    - uses: actions/setup-node@v4",
                        "    - shell: bash",
                        "      run: echo ${{ inputs.x }}",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            errors = check_policy.check_action_file(
                action,
                require_sha_pins=True,
                require_persist_credentials_false=True,
                repo_root=root,
            )
            joined = "\n".join(errors)
            self.assertIn("40-hex commit SHA", joined)
            self.assertIn("interpolates", joined)

    def test_in_repo_symlinked_action_directory_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            good = root / "actions" / "good" / "action.yml"
            good.parent.mkdir(parents=True)
            good.write_text(
                "name: Good\ndescription: Valid action\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: echo ok\n",
                encoding="utf-8",
            )
            hidden = root / "shared" / "helper" / "action.yml"
            hidden.parent.mkdir(parents=True)
            hidden.write_text(
                "\n".join(
                    [
                        "name: Hidden Helper",
                        "description: In-repo unpinned composite behind symlinked dir",
                        "runs:",
                        "  using: composite",
                        "  steps:",
                        "    - uses: actions/setup-node@v4",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            (root / "actions" / "helper").symlink_to(Path("../shared/helper"), target_is_directory=True)
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                rc = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "false",
                        "--check-actions",
                        "true",
                        "--require-sha-pins",
                        "true",
                    ]
                )
            self.assertEqual(rc, 1)
            self.assertIn("symlink under actions root is not allowed", stderr.getvalue())

    def test_unreadable_nested_action_directory_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            good = root / "actions" / "good" / "action.yml"
            good.parent.mkdir(parents=True)
            good.write_text(
                "name: Good\ndescription: Valid action\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: echo ok\n",
                encoding="utf-8",
            )
            blocked_dir = root / "actions" / "blocked"
            blocked_dir.mkdir(parents=True)
            (blocked_dir / "action.yml").write_text(
                "name: Blocked\ndescription: Hidden behind PermissionError\nruns:\n  using: composite\n  steps:\n    - uses: actions/setup-node@v4\n",
                encoding="utf-8",
            )

            real_scandir = os.scandir

            def flaky_scandir(path: os.PathLike[str] | str = ".") -> object:
                if Path(path).resolve() == blocked_dir.resolve():
                    raise PermissionError(13, "Permission denied", str(path))
                return real_scandir(path)

            stderr = io.StringIO()
            with mock.patch("os.scandir", side_effect=flaky_scandir), contextlib.redirect_stderr(stderr):
                rc = check_policy.main(
                    [
                        "--repo-root",
                        str(root),
                        "--check-workflows",
                        "false",
                        "--check-actions",
                        "true",
                        "--require-sha-pins",
                        "true",
                    ]
                )
            self.assertEqual(rc, 1)
            self.assertIn("cannot enumerate action directory", stderr.getvalue())
            self.assertIn("Permission denied", stderr.getvalue())

    def test_unclassifiable_symlinked_action_directory_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            good = root / "actions" / "good" / "action.yml"
            good.parent.mkdir(parents=True)
            good.write_text(
                "name: Good\ndescription: Valid action\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: echo ok\n",
                encoding="utf-8",
            )
            shared_dir = root / "shared"
            hidden = shared_dir / "helper" / "action.yml"
            hidden.parent.mkdir(parents=True)
            hidden.write_text(
                "name: Hidden\ndescription: Unpinned composite inside unreadable parent\nruns:\n  using: composite\n  steps:\n    - uses: actions/setup-node@v4\n",
                encoding="utf-8",
            )
            link_path = root / "actions" / "helper"
            link_path.symlink_to(Path("../shared/helper"), target_is_directory=True)

            stderr = io.StringIO()
            if hasattr(os, "geteuid") and os.geteuid() != 0:
                os.chmod(shared_dir, 0o000)
                try:
                    with contextlib.redirect_stderr(stderr):
                        rc = check_policy.main(
                            [
                                "--repo-root",
                                str(root),
                                "--check-workflows",
                                "false",
                                "--check-actions",
                                "true",
                                "--require-sha-pins",
                                "true",
                            ]
                        )
                finally:
                    os.chmod(shared_dir, 0o755)
            else:
                real_resolve = Path.resolve

                def deny_target(self: Path, strict: bool = False) -> Path:
                    if self == link_path:
                        raise PermissionError(13, "Permission denied", str(self))
                    return real_resolve(self, strict=strict)

                with mock.patch.object(Path, "resolve", deny_target), contextlib.redirect_stderr(stderr):
                    rc = check_policy.main(
                        [
                            "--repo-root",
                            str(root),
                            "--check-workflows",
                            "false",
                            "--check-actions",
                            "true",
                            "--require-sha-pins",
                            "true",
                        ]
                    )

            self.assertEqual(rc, 1)
            self.assertIn("symlink under actions root is not allowed", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
