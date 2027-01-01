"""Mirror managed heads/tags from the fixed upstream; never push partial changes."""
import json
import os
import re
import subprocess
from pathlib import Path

UPSTREAM = "https://github.com/rerun-build/rerun.git"
CI = "refs/heads/fork-ci"
STABLE = "refs/heads/stable"
DEV = "refs/heads/dev"
STATE = Path(".github/fork-mirror-state.json")
BASE = "4c35d4892d7c9454267e5c4aafd80d59e4eb93bf"


# Git reads the token from the environment of the push: a failed command prints its arguments.
TOKEN_HELPER = '!f() { test "$1" = get && echo username=x-access-token && echo "password=$MIRROR_TOKEN"; }; f'


def git(*args, env=None):
    return subprocess.check_output(["git", "-c", "core.hooksPath=/dev/null", *args],
                                   text=True, env=env).strip()


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def remote(url):
    return {ref: oid for oid, ref in
            (line.split("\t") for line in git("ls-remote", "--refs", url,
                                               "refs/heads/*", "refs/tags/*").splitlines())}


def main():
    token = os.environ.pop("MIRROR_TOKEN", "").strip()
    require(token, "MIRROR_TOKEN is missing: see docs/build-selfhost-app-fr.md")
    fork = remote("origin")
    require(fork[CI] == git("rev-parse", "HEAD") == os.environ["GITHUB_SHA"],
            "fork-ci moved; retry from current head")
    first = not STATE.exists()
    state = {"base": BASE, "managed": []} if first else json.loads(STATE.read_text())
    managed = set(state["managed"])
    git("fetch", "--prune", "--no-tags", UPSTREAM,
        "+refs/heads/*:refs/mirror-src/heads/*", "+refs/tags/*:refs/mirror-src/tags/*")
    upstream = {ref.replace("refs/mirror-src/", "refs/", 1): oid for oid, ref in
                (line.split() for line in git("for-each-ref", "--format=%(objectname) %(refname)",
                                               "refs/mirror-src/").splitlines())}
    require(DEV in upstream and CI not in upstream and STABLE not in upstream,
            "Missing dev or reserved upstream branch name: stop for review")
    tag, tip = os.environ["TAG"], os.environ["TIP"]
    require(re.fullmatch(r"v\d+\.\d+\.\d+", tag), "Invalid release tag")
    def commit(version):
        return git("rev-parse", "--verify", f"refs/mirror-src/tags/{version}^{{commit}}")
    require(commit(tag) == tip, "Release moved during discovery")
    for release in json.loads(os.environ["MATRIX"]):
        require(commit("v" + release["version"]) == release["sha"], "Build tag changed")
    require(not first or STABLE not in fork, "Existing stable requires explicit adoption")
    # Initially adopt inherited names, but do not silently take over a divergent
    # fork-only name. After bootstrap, any new upstream/fork name collision stops.
    for ref in (upstream.keys() & fork.keys()) - managed:
        if first and (ref == DEV or upstream[ref] == fork[ref]):
            continue
        if first and ref.startswith("refs/heads/"):
            git("merge-base", "--is-ancestor", fork[ref], upstream[ref])
            continue
        raise SystemExit("Ref collision requires review: " + ref)

    # Replay only the fork's commits. Never infer the old base after an upstream rewrite.
    git("merge-base", "--is-ancestor", state["base"], "HEAD")
    git("rebase", "--onto", upstream[DEV], state["base"], "HEAD")
    STATE.write_text(json.dumps({"base": upstream[DEV], "managed": sorted(upstream)}, indent=2) + "\n")
    git("add", "--", str(STATE))
    if git("diff", "--cached", "--name-only"):
        git("commit", "-m", "ci: record mirror baseline", "--", str(STATE))
    targets = {**dict.fromkeys(managed - upstream.keys(), ""), **upstream,
               CI: git("rev-parse", "HEAD"), STABLE: tip}
    changes = {r: oid for r, oid in targets.items() if fork.get(r, "") != oid}
    if changes:
        print("Aligning", len(changes), "refs", flush=True)
        leases = ["--force-with-lease=" + r + ":" + fork.get(r, "") for r in changes]
        specs = [oid + ":" + r for r, oid in changes.items()]
        git("-c", "push.followTags=false", "-c", "credential.helper=",
            "-c", "credential.helper=" + TOKEN_HELPER,
            "push", "--atomic", *leases, "origin", *specs,
            env={**os.environ, "MIRROR_TOKEN": token, "GIT_TERMINAL_PROMPT": "0"})


if __name__ == "__main__":
    main()
