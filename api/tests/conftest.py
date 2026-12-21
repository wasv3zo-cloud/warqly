"""Each test session gets its own empty data folder and SQLite database."""
import os
import tempfile

os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="warqly-test-")
os.environ["RETENTION_MINUTES"] = "60"
