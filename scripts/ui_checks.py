"""Run both browser suites in order. Preserve failures even if another engine passes."""
from pathlib import Path
import subprocess
import sys


def main():
    root = Path(__file__).resolve().parents[1]
    failed = []
    for channel in ("chrome", "camoufox"):
        for script, flags in (("boards_browser.py", []), ("demo_browser.py", ["--dist", "logs/ui-demo"])):
            print(f"Running {script} on {channel}", flush=True)
            try:
                run = subprocess.run(
                    [sys.executable, "scripts/" + script, "--channel", channel, *flags],
                    cwd=root, timeout=240,
                )
                if run.returncode:
                    failed.append(f"{channel}/{script} exit {run.returncode}")
            except subprocess.TimeoutExpired:
                failed.append(f"{channel}/{script} timeout")
    if failed:
        print("Failed checks: " + ", ".join(failed), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
