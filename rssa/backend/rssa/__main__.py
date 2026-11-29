"""Command line: ``python -m rssa serve|refresh|import|status``."""

from __future__ import annotations

import argparse
import json


def main() -> None:
    ap = argparse.ArgumentParser(prog="rssa")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve", help="run the web app")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=8765)
    sub.add_parser("refresh", help="download CelesTrak GP data and SATCAT now")
    im = sub.add_parser("import", help="load already-downloaded CelesTrak CSV files")
    im.add_argument("--gp", help="OMM CSV (gp.php?GROUP=active&FORMAT=csv)")
    im.add_argument("--satcat", help="satcat.csv")
    sub.add_parser("status", help="print database statistics")
    sub.add_parser("hash-password", help="print a PBKDF2 hash for RSSA_AUTH_PASSWORD_HASH")
    args = ap.parse_args()

    if args.cmd == "hash-password":
        import getpass
        import sys

        from .auth import hash_password

        pw = sys.stdin.readline().rstrip("\n") if not sys.stdin.isatty() else getpass.getpass("Password: ")
        print(hash_password(pw))
        return

    from . import config, ingest
    from .store import Store

    if args.cmd == "serve":
        import uvicorn

        uvicorn.run("rssa.api:app", host=args.host, port=args.port, log_level="info")
        return
    store = Store(config.DB_PATH)
    if args.cmd == "refresh":
        print(json.dumps({"satcat": ingest.refresh_satcat(store), "gp": ingest.refresh_gp(store)}, indent=2))
    elif args.cmd == "import":
        ingest.import_local(store, args.gp, args.satcat)
        print(json.dumps(store.stats(), indent=2))
    elif args.cmd == "status":
        print(json.dumps(store.stats(), indent=2))


if __name__ == "__main__":
    main()
