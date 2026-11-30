#!/usr/bin/env python3
"""Download configured KNMI Data Platform files and reuse the KNMI daily parser."""

import argparse
import csv
import fnmatch
import importlib.util
import json
import os
from datetime import date, datetime, timezone
from pathlib import Path
import re
import sys

import requests

ROOT = Path(__file__).resolve().parents[1]
OPEN_DATA_API = "https://api.dataplatform.knmi.nl/open-data/v1"
PAGE_SIZE = 500
REQUEST_TIMEOUT_SECONDS = 120
KDP_DATASET_NAME = "TODO(team): confirm the KNMI Data Platform dataset name"
KDP_DATASET_VERSION = "TODO(team): confirm the dataset version"
KDP_FILE_PATTERN = "TODO(team): confirm the station/year filename glob"


def load_knmi_downloader():
    module_path = ROOT / "pipeline/01_download_knmi.py"
    spec = importlib.util.spec_from_file_location("knmi_downloader", module_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load the shared KNMI parser at {module_path}.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def validate_configuration(api_key, dataset_name, dataset_version, file_pattern):
    missing = []
    if not api_key:
        missing.append("environment variable KNMI_KDP_API_KEY")
    for label, value in (
        ("KDP_DATASET_NAME", dataset_name),
        ("KDP_DATASET_VERSION", dataset_version),
        ("KDP_FILE_PATTERN", file_pattern),
    ):
        if not value or value.startswith("TODO(team):"):
            missing.append(f"{label} TODO(team) configuration")
    if missing:
        raise ValueError("KDP download is not configured: " + ", ".join(missing) + ".")


def list_dataset_files(session, dataset_name, dataset_version):
    files = []
    next_page_token = None
    while True:
        params = {"maxKeys": str(PAGE_SIZE), "sorting": "desc", "orderBy": "created"}
        if next_page_token:
            params["nextPageToken"] = next_page_token
        url = f"{OPEN_DATA_API}/datasets/{dataset_name}/versions/{dataset_version}/files"
        response = session.get(url, params=params, timeout=REQUEST_TIMEOUT_SECONDS)
        response.raise_for_status()
        payload = response.json()
        page_files = payload.get("files")
        if not isinstance(page_files, list):
            raise ValueError("KDP file listing did not include a files array.")
        files.extend(page_files)
        next_page_token = payload.get("nextPageToken")
        if not next_page_token:
            return files


def download_matching_files(session, files, file_pattern, dataset_name, dataset_version, output_root):
    matches = [
        item for item in files
        if isinstance(item, dict)
        and isinstance(item.get("filename"), str)
        and fnmatch.fnmatchcase(item["filename"], file_pattern)
    ]
    if not matches:
        raise RuntimeError(
            f"No KDP dataset files match configured pattern {file_pattern!r}; "
            "verify the dataset, version, and file pattern with the team."
        )

    raw_dir = output_root / "pipeline/raw/knmi"
    raw_dir.mkdir(parents=True, exist_ok=True)
    downloaded = []
    for item in matches:
        filename = item["filename"]
        encoded_name = requests.utils.quote(filename, safe="")
        url_endpoint = (
            f"{OPEN_DATA_API}/datasets/{dataset_name}/versions/{dataset_version}"
            f"/files/{encoded_name}/url"
        )
        response = session.get(url_endpoint, timeout=REQUEST_TIMEOUT_SECONDS)
        response.raise_for_status()
        download_url = response.json().get("temporaryDownloadUrl")
        if not isinstance(download_url, str):
            raise ValueError(f"KDP did not provide a download URL for {filename!r}.")
        file_response = requests.get(download_url, timeout=REQUEST_TIMEOUT_SECONDS)
        file_response.raise_for_status()
        text = file_response.content.decode("utf-8-sig")
        raw_name = f"kdp_{Path(filename).name}.txt"
        raw_path = raw_dir / raw_name
        raw_path.write_text(text, encoding="utf-8")
        sidecar = {
            "dataset": dataset_name,
            "version": dataset_version,
            "filename": filename,
            "downloadTimestamp": datetime.now(timezone.utc).isoformat(),
        }
        raw_path.with_suffix(raw_path.suffix + ".json").write_text(
            json.dumps(sidecar, indent=2) + "\n",
            encoding="utf-8",
        )
        downloaded.append((filename, text))
    return downloaded


def parse_downloads(downloaded, start, end, station_filter):
    knmi = load_knmi_downloader()
    rows_by_key = {}
    stations = {}
    for filename, text in downloaded:
        try:
            rows, file_stations = knmi.parse_response(text)
        except (KeyError, ValueError, csv.Error) as error:
            raise RuntimeError(
                f"KDP file {filename!r} is not compatible with the shared KNMI daily parser: {error}. "
                "Confirm the dataset format and add a verified adapter before use."
            ) from error
        stations.update(file_stations)
        for row in rows:
            ymd = row["date"].replace("-", "")
            if ymd < start or ymd > end:
                continue
            if station_filter is not None and row["station"] not in station_filter:
                continue
            rows_by_key[(row["station"], row["date"])] = row
    if not rows_by_key:
        raise RuntimeError("The configured KDP files contain no daily rows in the selected date and station range.")
    rows = sorted(rows_by_key.values(), key=lambda row: (row["station"], row["date"]))
    stations = {
        station: record for station, record in stations.items()
        if station_filter is None or station in station_filter
    }
    return rows, stations, knmi


def save_outputs(rows, stations, output_root, parameters, knmi):
    knmi.write_outputs(
        rows,
        stations,
        output_root,
        parameters["season"]["startDate"],
        parameters["season"]["endDate"],
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stations", default="all", help="all or comma-separated KNMI station IDs")
    parser.add_argument("--start", default="19910101")
    parser.add_argument("--end", default=f"{date.today().year - 1}1231")
    parser.add_argument("--output-dir")
    args = parser.parse_args(argv)
    try:
        validate_configuration(
            os.environ.get("KNMI_KDP_API_KEY"),
            KDP_DATASET_NAME,
            KDP_DATASET_VERSION,
            KDP_FILE_PATTERN,
        )
        if not re.fullmatch(r"\d{8}", args.start) or not re.fullmatch(r"\d{8}", args.end):
            raise ValueError("--start and --end must use YYYYMMDD.")
        station_filter = None if args.stations == "all" else set(args.stations.split(","))
        output_root = Path(args.output_dir) if args.output_dir else ROOT
        parameters = json.loads((ROOT / "data/parameters.json").read_text(encoding="utf-8"))
        session = requests.Session()
        session.headers.update({"Authorization": os.environ["KNMI_KDP_API_KEY"]})
        files = list_dataset_files(session, KDP_DATASET_NAME, KDP_DATASET_VERSION)
        downloaded = download_matching_files(
            session,
            files,
            KDP_FILE_PATTERN,
            KDP_DATASET_NAME,
            KDP_DATASET_VERSION,
            output_root,
        )
        rows, stations, knmi = parse_downloads(downloaded, args.start, args.end, station_filter)
        save_outputs(rows, stations, output_root, parameters, knmi)
    except (OSError, requests.RequestException, ValueError, RuntimeError) as error:
        parser.exit(2, f"{parser.prog}: error: {error}\n")


if __name__ == "__main__":
    main()
