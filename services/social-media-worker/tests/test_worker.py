import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError

import app


class WorkerHashTests(unittest.TestCase):
    def test_sha256_file_reads_in_small_chunks_and_matches_standard_digest(self):
        payload = (b"anan-social-media" * 200_000) + b"end"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "processed.mp4"
            path.write_bytes(payload)
            self.assertEqual(app.sha256_file(path, chunk_size=4096), hashlib.sha256(payload).hexdigest())

    def test_sha256_file_handles_empty_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "empty.bin"
            path.write_bytes(b"")
            self.assertEqual(app.sha256_file(path), hashlib.sha256(b"").hexdigest())


class WorkerValidationTests(unittest.TestCase):
    def setUp(self):
        self.original_token = app.TOKEN
        app.TOKEN = "test-secret"

    def tearDown(self):
        app.TOKEN = self.original_token

    def test_worker_token_uses_constant_time_comparison_contract(self):
        self.assertTrue(app.authorized("test-secret"))
        self.assertFalse(app.authorized("wrong-secret"))
        self.assertFalse(app.authorized(None))

    def test_missing_worker_token_configuration_fails_closed(self):
        app.TOKEN = ""
        self.assertFalse(app.authorized("test-secret"))

    def test_quarantine_key_accepts_uuid_object_key(self):
        key = "social/quarantine/creator_123/123e4567-e89b-12d3-a456-426614174000.jpg"
        self.assertIsNotNone(app.KEY_RE.fullmatch(key))

    def test_quarantine_key_rejects_approved_prefix_and_traversal(self):
        self.assertIsNone(app.KEY_RE.fullmatch("social/approved/123e4567-e89b-12d3-a456-426614174000.jpg"))
        self.assertIsNone(app.KEY_RE.fullmatch("social/quarantine/../123e4567-e89b-12d3-a456-426614174000.jpg"))
        self.assertIsNone(app.KEY_RE.fullmatch("social/quarantine/creator/file.jpg"))

    def test_process_request_rejects_zero_or_negative_size(self):
        base = {
            "storageKey": "social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            "mediaType": "IMAGE",
            "contentType": "image/jpeg",
        }
        self.assertIsNone(app.ProcessRequest(**base).sizeBytes)
        with self.assertRaises(ValidationError):
            app.ProcessRequest(**base, sizeBytes=0)
        with self.assertRaises(ValidationError):
            app.ProcessRequest(**base, sizeBytes=-1)

    def test_process_request_rejects_size_above_global_maximum(self):
        base = {
            "storageKey": "social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            "mediaType": "IMAGE",
            "contentType": "image/jpeg",
        }
        with self.assertRaises(ValidationError):
            app.ProcessRequest(**base, sizeBytes=app.MAX_VIDEO_BYTES + 1)

    def test_preview_rejects_unauthorized_request_before_storage_access(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        with self.assertRaises(HTTPException) as error:
            app.preview_media(body, "wrong-secret")
        self.assertEqual(error.exception.status_code, 401)

    def test_process_rejects_unauthorized_request_before_storage_access(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        with self.assertRaises(HTTPException) as error:
            app.process_media(body, "wrong-secret")
        self.assertEqual(error.exception.status_code, 401)

    def test_process_rejects_media_extension_mismatch(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.png",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        with self.assertRaises(HTTPException) as error:
            app.process_media(body, "test-secret")
        self.assertEqual(error.exception.status_code, 400)

    @patch("app.subprocess.run", side_effect=subprocess.CalledProcessError(1, ["clamscan"]))
    def test_scanner_nonzero_exit_fails_closed(self, _mock_run):
        with self.assertRaises(HTTPException) as error:
            app.run(["clamscan", "malware.bin"])
        self.assertEqual(error.exception.status_code, 422)

    @patch("app.subprocess.run", side_effect=FileNotFoundError("clamscan"))
    def test_missing_scanner_fails_closed(self, _mock_run):
        with self.assertRaises(HTTPException) as error:
            app.run(["clamscan", "file.bin"])
        self.assertEqual(error.exception.status_code, 422)

    @patch("app.subprocess.run", side_effect=subprocess.TimeoutExpired(["clamscan"], 1))
    def test_scanner_timeout_fails_closed(self, _mock_run):
        with self.assertRaises(HTTPException) as error:
            app.run(["clamscan", "file.bin"])
        self.assertEqual(error.exception.status_code, 422)


if __name__ == "__main__":
    unittest.main()
