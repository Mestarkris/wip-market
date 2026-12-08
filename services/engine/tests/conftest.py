import os

os.environ["WIP_NO_DOTENV"] = "1"   # tests ignore the developer .env

os.environ["DATABASE_URL"] = "sqlite://"   # in-memory per process
os.environ["READ_CACHE"] = "0"             # reads go straight to the database in tests
os.environ["WORKER"] = "0"
os.environ.setdefault("WIP_DISABLE_CLAUDE", "1")
os.environ.setdefault("WIP_OFFLINE", "1")
# keep ANTHROPIC_API_KEY so `pytest -m evals` can call Claude

import pytest  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402

from app import db as dbmod  # noqa: E402

dbmod.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
dbmod.SessionLocal.configure(bind=dbmod.engine)


@pytest.fixture()
def db():
    dbmod.Base.metadata.drop_all(dbmod.engine)
    dbmod.Base.metadata.create_all(dbmod.engine)
    with dbmod.SessionLocal() as s:
        yield s
