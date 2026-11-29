import os
from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session")
def service(tmp_path_factory):
    """Service over a small fixed element set (tests/fixtures/gp_sample.csv)."""
    d = tmp_path_factory.mktemp("rssa")
    os.environ["RSSA_DATA_DIR"] = str(d)
    os.environ["RSSA_WORKERS"] = "1"
    from rssa import config, ingest
    from rssa.service import Service
    from rssa.store import Store

    config.WORKERS = 1
    store = Store(d / "test.duckdb")
    ingest.import_local(store, str(FIXTURES / "gp_sample.csv"), str(FIXTURES / "satcat_sample.csv"))
    return Service(store)
