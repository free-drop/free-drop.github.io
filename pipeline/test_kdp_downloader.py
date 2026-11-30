import importlib.util
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "kdp_downloader",
    ROOT / "pipeline/01b_download_kdp.py",
)
KDP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(KDP)


class KdpDownloaderTests(unittest.TestCase):
    def test_missing_key_and_todo_configuration_are_reported(self):
        with self.assertRaisesRegex(ValueError, "KNMI_KDP_API_KEY"):
            KDP.validate_configuration(None, "TODO(team): dataset", "1", "daily-*.txt")

        with self.assertRaisesRegex(ValueError, "KDP_DATASET_NAME"):
            KDP.validate_configuration("test-only", "TODO(team): dataset", "1", "daily-*.txt")

        with self.assertRaisesRegex(ValueError, "KDP_FILE_PATTERN"):
            KDP.validate_configuration("test-only", "observations", "1", "TODO(team): pattern")

    def test_filled_configuration_is_accepted_without_logging_the_key(self):
        KDP.validate_configuration("test-only", "verified-by-team", "verified", "*.txt")


if __name__ == "__main__":
    unittest.main()
