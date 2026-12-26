#!/usr/bin/env python3
"""Fail-closed CI workflow hygiene, SHA-pinning, composite-action, and DCO verifier."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any

SHA40_RE = re.compile(r"^[0-9a-f]{40}$")
SHA40_ANYCASE_RE = re.compile(r"^[0-9a-fA-F]{40}$")
DOCKER_DIGEST_RE = re.compile(r"^docker://.+@sha256:[0-9a-f]{64}$")
TRAILER_VALUE_RE = re.compile(r"^\s*\S.*<([^<>\s]+)>\s*$")
UNSAFE_EXPR_INTERP_RE = re.compile(r"\$\{\{")


def parse_bool(name: str, raw: str) -> bool:
    if raw == "true":
        return True
    if raw == "false":
        return False
    raise ValueError(f"{name} must be 'true' or 'false', got {raw!r}")


def load_yaml_strict(path: Path) -> Any:
    """Parse YAML via PyYAML rejecting duplicate keys; fail closed if PyYAML is missing."""
    raw = path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore[import-untyped]
    except ImportError as exc:
        raise RuntimeError(
            "PyYAML is required for strict YAML parsing (duplicate-key detection); install PyYAML==6.0.2"
        ) from exc

    class UniqueKeySafeLoader(yaml.SafeLoader):
        pass

    def construct_mapping(loader: yaml.SafeLoader, node: Any, deep: bool = False) -> dict[Any, Any]:
        mapping: dict[Any, Any] = {}
        for key_node, value_node in node.value:
            key = loader.construct_object(key_node, deep=deep)
            if key in mapping:
                raise ValueError(f"{path}: duplicate YAML key {key!r}")
            mapping[key] = loader.construct_object(value_node, deep=deep)
        return mapping

    UniqueKeySafeLoader.add_constructor(
        yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG,
        construct_mapping,
    )
    return yaml.load(raw, Loader=UniqueKeySafeLoader)


def _on_block(doc: dict[Any, Any]) -> Any:
    if "on" in doc:
        return doc["on"]
    # YAML 1.1 (PyYAML) parses unquoted `on:` as boolean True.
    if True in doc:
        return doc[True]
    return None


def _triggers_pull_request(on_val: Any) -> bool:
    if isinstance(on_val, str):
        return on_val == "pull_request"
    if isinstance(on_val, list):
        return "pull_request" in on_val
    if isinstance(on_val, dict):
        return "pull_request" in on_val
    return False


def _check_contained(path: Path, repo_root: Path) -> tuple[Path | None, str | None]:
    """Verify `path` and all parent components up to `repo_root` resolve strictly inside `repo_root`."""
    resolved_root = repo_root.resolve()
    try:
        resolved = path.resolve(strict=False)
    except OSError as exc:
        return None, f"{path}: cannot resolve path: {exc}"
    if resolved != resolved_root and not resolved.is_relative_to(resolved_root):
        return None, f"{path}: path resolves outside repository root ({resolved_root})"
    current = path
    while True:
        try:
            cur_resolved = current.resolve(strict=False)
        except OSError as exc:
            return None, f"{path}: cannot resolve parent {current}: {exc}"
        if cur_resolved == resolved_root:
            break
        if not cur_resolved.is_relative_to(resolved_root):
            return None, f"{path}: parent {current} resolves outside repository root ({resolved_root})"
        if current.parent == current:
            break
        current = current.parent
    return resolved, None


def _resolve_contained_path(repo_root: Path, rel_uses: str) -> Path | None:
    """Resolve a `./...` local reference strictly within `repo_root` without escaping."""
    resolved_root = repo_root.resolve()
    rel = rel_uses[2:]
    if not rel or rel.startswith("/") or "\\" in rel:
        return None
    if any(part == ".." for part in Path(rel).parts):
        return None
    resolved, err = _check_contained(resolved_root / rel, resolved_root)
    if err is not None:
        return None
    return resolved


def _infer_repo_root_for_workflow(path: Path) -> Path:
    resolved = path.resolve()
    if resolved.parent.name == "workflows" and resolved.parent.parent.name == ".github":
        return resolved.parent.parent.parent
    return resolved.parent


def _infer_repo_root_for_action(path: Path) -> Path:
    resolved = path.resolve()
    parts = resolved.parts
    for idx, part in enumerate(parts):
        if part == "actions" and idx > 0:
            return Path(*parts[:idx])
    return resolved.parent


def _validate_uses(
    uses: str,
    location: str,
    *,
    require_sha_pins: bool,
    step_with: Any,
    require_persist_credentials_false: bool,
    errors: list[str],
    repo_root: Path | None = None,
    max_timeout_minutes: int = 60,
    is_reusable_workflow: bool = False,
    visited_actions: set[Path] | None = None,
    in_progress_actions: set[Path] | None = None,
    visited_workflows: set[Path] | None = None,
    in_progress_workflows: set[Path] | None = None,
) -> None:
    if not isinstance(uses, str) or not uses.strip():
        errors.append(f"{location}: empty or non-string `uses`")
        return
    if uses.startswith("./"):
        if repo_root is None:
            errors.append(f"{location}: cannot resolve local reference without repo_root: {uses}")
            return
        resolved_root = repo_root.resolve()
        target = _resolve_contained_path(resolved_root, uses)
        if target is None:
            errors.append(f"{location}: local reference escapes repository root or is invalid: {uses!r}")
            return
        if is_reusable_workflow:
            if not target.is_file():
                errors.append(f"{location}: referenced local workflow does not exist: {uses!r}")
                return
            w_in_progress = in_progress_workflows if in_progress_workflows is not None else set()
            w_visited = visited_workflows if visited_workflows is not None else set()
            if target in w_in_progress:
                errors.append(f"{location}: cyclic local workflow reference: {uses!r}")
                return
            if target not in w_visited:
                errors.extend(
                    check_workflow_file(
                        target,
                        max_timeout_minutes=max_timeout_minutes,
                        require_sha_pins=require_sha_pins,
                        require_persist_credentials_false=require_persist_credentials_false,
                        repo_root=resolved_root,
                        visited_actions=visited_actions,
                        in_progress_actions=in_progress_actions,
                        visited_workflows=w_visited,
                        in_progress_workflows=w_in_progress,
                    )
                )
            return

        if not target.is_dir():
            errors.append(f"{location}: referenced local action directory does not exist: {uses!r}")
            return
        candidates = [target / name for name in ("action.yml", "action.yaml") if (target / name).exists()]
        if not candidates:
            errors.append(f"{location}: referenced local action missing action.yml/action.yaml: {uses!r}")
            return
        if len(candidates) > 1:
            errors.append(f"{location}: referenced local action defines both action.yml and action.yaml: {uses!r}")
            return
        manifest = candidates[0].resolve()
        if not manifest.is_relative_to(resolved_root) or not manifest.is_file():
            errors.append(f"{location}: local action manifest escapes repository root: {uses!r}")
            return
        a_in_progress = in_progress_actions if in_progress_actions is not None else set()
        a_visited = visited_actions if visited_actions is not None else set()
        if manifest in a_in_progress:
            errors.append(f"{location}: cyclic local action reference: {uses!r}")
            return
        if manifest not in a_visited:
            errors.extend(
                check_action_file(
                    manifest,
                    require_sha_pins=require_sha_pins,
                    require_persist_credentials_false=require_persist_credentials_false,
                    repo_root=resolved_root,
                    visited_actions=a_visited,
                    in_progress_actions=a_in_progress,
                )
            )
        return

    if require_sha_pins:
        if uses.casefold().startswith("docker://"):
            if not DOCKER_DIGEST_RE.match(uses):
                errors.append(f"{location}: docker action must be pinned to @sha256:<64-hex>: {uses}")
        else:
            if "@" not in uses:
                errors.append(f"{location}: external action missing @<40-hex-sha> pin: {uses}")
            else:
                ref = uses.rsplit("@", 1)[1]
                if not SHA40_RE.match(ref):
                    errors.append(f"{location}: external action must pin a full 40-hex commit SHA, got {uses!r}")

    action_id = uses.rsplit("@", 1)[0].casefold()
    if not is_reusable_workflow and require_persist_credentials_false and action_id == "actions/checkout":
        persist = step_with.get("persist-credentials") if isinstance(step_with, dict) else None
        if persist is not False and persist != "false":
            errors.append(f"{location}: actions/checkout must set `persist-credentials: false`")


def check_workflow_file(
    path: Path,
    *,
    max_timeout_minutes: int,
    require_sha_pins: bool,
    require_persist_credentials_false: bool,
    repo_root: Path | None = None,
    visited_actions: set[Path] | None = None,
    in_progress_actions: set[Path] | None = None,
    visited_workflows: set[Path] | None = None,
    in_progress_workflows: set[Path] | None = None,
) -> list[str]:
    effective_root = (repo_root or _infer_repo_root_for_workflow(path)).resolve()
    resolved_path, containment_err = _check_contained(path, effective_root)
    if containment_err is not None or resolved_path is None:
        return [containment_err or f"{path}: path escapes repository root"]

    w_visited = visited_workflows if visited_workflows is not None else set()
    w_in_progress = in_progress_workflows if in_progress_workflows is not None else set()
    a_visited = visited_actions if visited_actions is not None else set()
    a_in_progress = in_progress_actions if in_progress_actions is not None else set()

    w_visited.add(resolved_path)
    w_in_progress.add(resolved_path)
    errors: list[str] = []
    try:
        try:
            doc = load_yaml_strict(path)
        except Exception as exc:
            return [f"{path}: YAML parse error: {exc}"]

        if not isinstance(doc, dict):
            return [f"{path}: workflow root must be a YAML mapping"]

        on_val = _on_block(doc)
        if on_val is None:
            errors.append(f"{path}: missing `on` trigger block")

        if _triggers_pull_request(on_val):
            concurrency = doc.get("concurrency")
            if not isinstance(concurrency, dict) or not concurrency.get("group") or "cancel-in-progress" not in concurrency:
                errors.append(
                    f"{path}: pull_request workflow must declare top-level `concurrency` with `group` and `cancel-in-progress`"
                )

        has_top_permissions = "permissions" in doc
        jobs = doc.get("jobs")
        if not isinstance(jobs, dict) or not jobs:
            errors.append(f"{path}: missing non-empty `jobs` mapping")
            return errors

        for job_id, job in jobs.items():
            if not isinstance(job, dict):
                errors.append(f"{path}: job `{job_id}` must be a mapping")
                continue
            if not has_top_permissions and "permissions" not in job:
                errors.append(f"{path}: job `{job_id}` missing explicit `permissions` (none at workflow level)")

            reusable_uses = job.get("uses")
            if reusable_uses is not None:
                _validate_uses(
                    str(reusable_uses),
                    f"{path}:job.{job_id}",
                    require_sha_pins=require_sha_pins,
                    step_with=None,
                    require_persist_credentials_false=require_persist_credentials_false,
                    errors=errors,
                    repo_root=effective_root,
                    max_timeout_minutes=max_timeout_minutes,
                    is_reusable_workflow=True,
                    visited_actions=a_visited,
                    in_progress_actions=a_in_progress,
                    visited_workflows=w_visited,
                    in_progress_workflows=w_in_progress,
                )
                continue

            timeout = job.get("timeout-minutes")
            if not isinstance(timeout, int) or isinstance(timeout, bool) or timeout < 1 or timeout > max_timeout_minutes:
                errors.append(
                    f"{path}: job `{job_id}` must set integer `timeout-minutes` between 1 and {max_timeout_minutes} (got {timeout!r})"
                )

            steps = job.get("steps")
            if not isinstance(steps, list) or not steps:
                errors.append(f"{path}: job `{job_id}` must define non-empty `steps`")
                continue

            for idx, step in enumerate(steps):
                if not isinstance(step, dict):
                    errors.append(f"{path}: job `{job_id}` step #{idx + 1} must be a mapping")
                    continue
                if "uses" in step:
                    _validate_uses(
                        str(step["uses"]),
                        f"{path}:job.{job_id}.steps[{idx}]",
                        require_sha_pins=require_sha_pins,
                        step_with=step.get("with"),
                        require_persist_credentials_false=require_persist_credentials_false,
                        errors=errors,
                        repo_root=effective_root,
                        max_timeout_minutes=max_timeout_minutes,
                        visited_actions=a_visited,
                        in_progress_actions=a_in_progress,
                        visited_workflows=w_visited,
                        in_progress_workflows=w_in_progress,
                    )

        return errors
    finally:
        w_in_progress.discard(resolved_path)


def check_action_file(
    path: Path,
    *,
    require_sha_pins: bool,
    require_persist_credentials_false: bool,
    repo_root: Path | None = None,
    visited_actions: set[Path] | None = None,
    in_progress_actions: set[Path] | None = None,
) -> list[str]:
    effective_root = (repo_root or _infer_repo_root_for_action(path)).resolve()
    resolved_path, containment_err = _check_contained(path, effective_root)
    if containment_err is not None or resolved_path is None:
        return [containment_err or f"{path}: path escapes repository root"]

    a_visited = visited_actions if visited_actions is not None else set()
    a_in_progress = in_progress_actions if in_progress_actions is not None else set()

    a_visited.add(resolved_path)
    a_in_progress.add(resolved_path)
    errors: list[str] = []
    try:
        try:
            doc = load_yaml_strict(path)
        except Exception as exc:
            return [f"{path}: YAML parse error: {exc}"]

        if not isinstance(doc, dict):
            return [f"{path}: action root must be a YAML mapping"]

        for field in ("name", "description"):
            val = doc.get(field)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"{path}: missing non-empty `{field}`")

        runs = doc.get("runs")
        using = runs.get("using") if isinstance(runs, dict) else None
        if not isinstance(runs, dict) or not isinstance(using, str) or not using.strip():
            errors.append(f"{path}: missing `runs.using`")
            return errors

        if using.casefold() == "composite":
            steps = runs.get("steps")
            if not isinstance(steps, list) or not steps:
                errors.append(f"{path}: composite action must define non-empty `runs.steps`")
                return errors
            for idx, step in enumerate(steps):
                if not isinstance(step, dict):
                    errors.append(f"{path}: runs.steps[{idx}] must be a mapping")
                    continue
                if "run" in step:
                    if not isinstance(step.get("shell"), str) or not str(step.get("shell")).strip():
                        errors.append(f"{path}: runs.steps[{idx}] with `run` must specify explicit `shell`")
                    if UNSAFE_EXPR_INTERP_RE.search(str(step["run"])):
                        errors.append(
                            f"{path}: runs.steps[{idx}] interpolates a GitHub Actions `${{{{ ... }}}}` expression directly inside `run:`; pass dynamic values via `env:` instead"
                        )
                if "uses" in step:
                    _validate_uses(
                        str(step["uses"]),
                        f"{path}:runs.steps[{idx}]",
                        require_sha_pins=require_sha_pins,
                        step_with=step.get("with"),
                        require_persist_credentials_false=require_persist_credentials_false,
                        errors=errors,
                        repo_root=effective_root,
                        visited_actions=a_visited,
                        in_progress_actions=a_in_progress,
                    )

        return errors
    finally:
        a_in_progress.discard(resolved_path)


def check_dco(repo_dir: Path, base_sha: str, head_sha: str) -> list[str]:
    errors: list[str] = []
    if not SHA40_ANYCASE_RE.match(base_sha) or not SHA40_ANYCASE_RE.match(head_sha):
        return [f"DCO check requires full 40-hex base/head SHAs (got base={base_sha!r}, head={head_sha!r})"]

    mb = subprocess.run(
        ["git", "-C", str(repo_dir), "merge-base", base_sha, head_sha],
        capture_output=True,
        text=True,
        check=False,
    )
    if mb.returncode != 0 or not mb.stdout.strip():
        return [f"DCO check failed: cannot compute merge-base for {base_sha}..{head_sha} (ensure checkout fetch-depth: 0)"]

    rev_range = f"{base_sha}..{head_sha}"
    log = subprocess.run(
        [
            "git",
            "-C",
            str(repo_dir),
            "log",
            "--format=%H%x1f%ae%x1f%ce%x1f%(trailers:key=Signed-off-by,valueonly=true,separator=%x1d)%x1e",
            rev_range,
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if log.returncode != 0:
        return [f"DCO check failed running git log {rev_range}: {log.stderr.strip()}"]

    entries = [entry.strip("\r\n") for entry in log.stdout.split("\x1e") if entry.strip("\r\n")]
    if not entries:
        return [f"DCO check failed: commit range {rev_range} is empty"]

    for entry in entries:
        parts = entry.split("\x1f", 3)
        if len(parts) < 4:
            errors.append(f"DCO check failed: malformed git log record: {entry[:40]!r}")
            continue
        sha, author_email, committer_email, trailers_raw = parts
        raw_values = [val.strip(" \t\r\n") for val in trailers_raw.split("\x1d") if val.strip(" \t\r\n")]
        emails: list[str] = []
        for value in raw_values:
            match = TRAILER_VALUE_RE.match(value)
            if match:
                emails.append(match.group(1))
        if not emails:
            errors.append(f"DCO {sha[:10]}: missing Signed-off-by trailer")
            continue
        allowed = {e.strip().lower() for e in (author_email, committer_email) if e.strip()}
        if not any(email.strip().lower() in allowed for email in emails):
            errors.append(
                f"DCO {sha[:10]}: Signed-off-by email does not match author ({author_email}) or committer ({committer_email})"
            )

    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo-root", default=os.environ.get("POLICY_REPO_ROOT", ""))
    parser.add_argument("--workflows-dir", default=os.environ.get("POLICY_WORKFLOWS_DIR", ".github/workflows"))
    parser.add_argument("--actions-dir", default=os.environ.get("POLICY_ACTIONS_DIR", "actions"))
    parser.add_argument("--check-workflows", default=os.environ.get("POLICY_CHECK_WORKFLOWS", "true"))
    parser.add_argument("--check-actions", default=os.environ.get("POLICY_CHECK_ACTIONS", "false"))
    parser.add_argument("--max-timeout-minutes", default=os.environ.get("POLICY_MAX_TIMEOUT_MINUTES", "60"))
    parser.add_argument("--require-sha-pins", default=os.environ.get("POLICY_REQUIRE_SHA_PINS", "false"))
    parser.add_argument(
        "--require-persist-credentials-false",
        default=os.environ.get("POLICY_REQUIRE_PERSIST_CREDENTIALS_FALSE", "false"),
    )
    parser.add_argument("--check-dco", default=os.environ.get("POLICY_CHECK_DCO", "false"))
    parser.add_argument("--dco-base-sha", default=os.environ.get("POLICY_DCO_BASE_SHA", ""))
    parser.add_argument("--dco-head-sha", default=os.environ.get("POLICY_DCO_HEAD_SHA", ""))
    args = parser.parse_args(argv)

    try:
        do_workflows = parse_bool("POLICY_CHECK_WORKFLOWS", args.check_workflows)
        do_actions = parse_bool("POLICY_CHECK_ACTIONS", args.check_actions)
        require_sha_pins = parse_bool("POLICY_REQUIRE_SHA_PINS", args.require_sha_pins)
        require_persist_false = parse_bool(
            "POLICY_REQUIRE_PERSIST_CREDENTIALS_FALSE",
            args.require_persist_credentials_false,
        )
        do_dco = parse_bool("POLICY_CHECK_DCO", args.check_dco)
        max_timeout = int(args.max_timeout_minutes)
        if max_timeout < 1:
            raise ValueError("POLICY_MAX_TIMEOUT_MINUTES must be >= 1")
    except ValueError as exc:
        print(f"[ci-policy-check] configuration error: {exc}", file=sys.stderr)
        return 2

    raw_workflows_dir = Path(args.workflows_dir)
    raw_actions_dir = Path(args.actions_dir)
    if args.repo_root.strip():
        repo_root = Path(args.repo_root).resolve()
    elif (
        do_workflows
        and raw_workflows_dir.is_absolute()
        and raw_workflows_dir.name == "workflows"
        and raw_workflows_dir.parent.name == ".github"
    ):
        repo_root = raw_workflows_dir.parent.parent.resolve()
    elif do_actions and raw_actions_dir.is_absolute():
        repo_root = raw_actions_dir.parent.resolve()
    else:
        repo_root = Path.cwd().resolve()

    workflows_dir = raw_workflows_dir if raw_workflows_dir.is_absolute() else (repo_root / raw_workflows_dir)
    actions_dir = raw_actions_dir if raw_actions_dir.is_absolute() else (repo_root / raw_actions_dir)

    errors: list[str] = []
    checked_workflows = 0
    checked_actions = 0
    visited_actions: set[Path] = set()
    visited_workflows: set[Path] = set()

    if do_workflows:
        resolved_wf_dir, wf_dir_err = _check_contained(workflows_dir, repo_root)
        if wf_dir_err is not None or resolved_wf_dir is None:
            errors.append(wf_dir_err or f"workflows directory escapes repository root: {workflows_dir}")
        elif not resolved_wf_dir.is_dir():
            errors.append(f"workflows directory not found: {workflows_dir}")
        else:
            try:
                entries = sorted(workflows_dir.iterdir())
            except OSError as exc:
                errors.append(f"cannot enumerate workflows directory {workflows_dir}: {exc}")
            else:
                files = [entry for entry in entries if entry.name.endswith((".yml", ".yaml"))]
                if not files:
                    errors.append(f"no workflow files found under {workflows_dir}")
                for wf in files:
                    checked_workflows += 1
                    resolved_wf, wf_err = _check_contained(wf, repo_root)
                    if wf_err is not None or resolved_wf is None:
                        errors.append(wf_err or f"{wf}: workflow escapes repository root")
                        continue
                    if resolved_wf in visited_workflows:
                        continue
                    errors.extend(
                        check_workflow_file(
                            wf,
                            max_timeout_minutes=max_timeout,
                            require_sha_pins=require_sha_pins,
                            require_persist_credentials_false=require_persist_false,
                            repo_root=repo_root,
                            visited_actions=visited_actions,
                            visited_workflows=visited_workflows,
                        )
                    )

    if do_actions:
        resolved_act_dir, act_dir_err = _check_contained(actions_dir, repo_root)
        if act_dir_err is not None or resolved_act_dir is None:
            errors.append(act_dir_err or f"actions directory escapes repository root: {actions_dir}")
        elif not resolved_act_dir.is_dir():
            errors.append(f"actions directory not found: {actions_dir}")
        else:
            files_set: set[Path] = set()
            walk_failed = False

            def walk_actions(directory: Path) -> None:
                nonlocal walk_failed
                try:
                    with os.scandir(directory) as it:
                        entries = sorted(it, key=lambda entry: entry.name)
                except OSError as exc:
                    walk_failed = True
                    target = exc.filename or str(directory)
                    errors.append(f"cannot enumerate action directory {target}: {exc}")
                    return

                for entry in entries:
                    entry_path = Path(entry.path)
                    try:
                        is_sym = entry.is_symlink()
                    except OSError as exc:
                        walk_failed = True
                        errors.append(f"cannot inspect action entry {entry_path}: {exc}")
                        continue
                    if is_sym:
                        walk_failed = True
                        _, sym_err = _check_contained(entry_path, repo_root)
                        if sym_err is not None:
                            errors.append(f"{entry_path}: symlink under actions root is not allowed ({sym_err})")
                        else:
                            errors.append(
                                f"{entry_path}: symlink under actions root is not allowed (prevents uninspected hidden manifests)"
                            )
                        continue
                    try:
                        is_dir = entry.is_dir(follow_symlinks=False)
                        is_file = entry.is_file(follow_symlinks=False)
                    except OSError as exc:
                        walk_failed = True
                        errors.append(f"cannot inspect action entry {entry_path}: {exc}")
                        continue
                    if is_dir:
                        walk_actions(entry_path)
                    elif is_file and entry.name in ("action.yml", "action.yaml"):
                        files_set.add(entry_path)
                    elif entry.name in ("action.yml", "action.yaml"):
                        errors.append(f"{entry_path}: action manifest must be a regular file")

            walk_actions(actions_dir)
            files = sorted(files_set)
            if not files and not walk_failed:
                errors.append(f"no composite action manifests found under {actions_dir}")
            for action_file in files:
                checked_actions += 1
                resolved_action, action_err = _check_contained(action_file, repo_root)
                if action_err is not None or resolved_action is None:
                    errors.append(action_err or f"{action_file}: action manifest escapes repository root")
                    continue
                if resolved_action in visited_actions:
                    continue
                errors.extend(
                    check_action_file(
                        action_file,
                        require_sha_pins=require_sha_pins,
                        require_persist_credentials_false=require_persist_false,
                        repo_root=repo_root,
                        visited_actions=visited_actions,
                    )
                )

    if do_dco:
        base_sha = args.dco_base_sha.strip()
        head_sha = args.dco_head_sha.strip()
        errors.extend(check_dco(repo_root, base_sha, head_sha))

    if errors:
        print(f"[ci-policy-check] FAILED ({len(errors)} violation(s)):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"[ci-policy-check] OK (workflows={checked_workflows}, actions={checked_actions}, dco={'on' if do_dco else 'off'})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
