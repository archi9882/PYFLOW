"""Build the VS Code extension and install it: ``python scripts/install_vscode.py [--no-install]``.

One command for a fresh clone or a new machine. Run it in the same place you open VS Code from:
inside WSL it installs on the WSL side, which is where the extension has to run to read your files.

Needs Node.js 18+ (npm, to compile the TypeScript) and the ``code`` command on PATH.
The first run downloads the web page libraries (about 14 MB, cached afterwards).
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "vscode-impact"


def run(*cmd: str) -> None:
    """Run one step in the extension folder; stop with its message if it fails."""
    print("$", " ".join(cmd), flush=True)
    if subprocess.run(cmd, cwd=EXT).returncode:
        sys.exit(f"failed: {' '.join(cmd)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the pyflow VS Code extension and install it.")
    parser.add_argument("--no-install", action="store_true", help="only build the .vsix")
    args = parser.parse_args()

    # Find the tools first, so a missing one is reported before anything is built.
    npm, code = shutil.which("npm"), shutil.which("code")
    if not npm:
        sys.exit("npm not found: install Node.js 18 or newer (https://nodejs.org)")
    if not code and not args.no_install:
        sys.exit("`code` not found: open VS Code once, or add it to PATH (Shell Command: Install 'code')")

    version = json.loads((EXT / "package.json").read_text(encoding="utf-8"))["version"]
    vsix = EXT / f"pyflow-{version}.vsix"           # *.vsix is ignored by git

    run(npm, "ci")                                   # exact versions from package-lock.json
    run(npm, "run", "prepare-assets")                # the analyzer and the web page; the tests need them too
    run(npm, "run", "compile")
    run(npm, "exec", "--", "vsce", "package", "--out", str(vsix))
    print(f"built {vsix}")

    if not args.no_install:
        run(code, "--install-extension", str(vsix), "--force")
        print("installed: reload the VS Code window (Ctrl+Shift+P, Developer: Reload Window)")


if __name__ == "__main__":
    main()
