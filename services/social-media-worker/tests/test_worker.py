import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from PIL import Image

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


class WorkerS3FlowTests(unittest.TestCase):
    def setUp(self):
        self.original_token = app.TOKEN
        app.TOKEN = "test-secret"

    def tearDown(self):
        app.TOKEN = self.original_token

    def test_preview_signs_only_existing_quarantine_object_for_60_seconds(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        client = Mock()
        client.generate_presigned_url.return_value = "https://bucket.s3.example.test/signed"
        with patch.object(app, "BUCKET", "private-bucket"), patch.object(app, "REGION", "us-east-1"), patch.object(app.boto3, "client", return_value=client):
            result = app.preview_media(body, "test-secret")
        client.head_object.assert_called_once_with(Bucket="private-bucket", Key=body.storageKey)
        client.generate_presigned_url.assert_called_once_with(
            "get_object", Params={"Bucket": "private-bucket", "Key": body.storageKey}, ExpiresIn=60
        )
        self.assertEqual(result, {"previewUrl": "https://bucket.s3.example.test/signed", "expiresInSeconds": 60})

    def test_preview_returns_not_found_when_quarantine_object_is_missing(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        client = Mock()
        client.head_object.side_effect = RuntimeError("missing")
        with patch.object(app, "BUCKET", "private-bucket"), patch.object(app, "REGION", "us-east-1"), patch.object(app.boto3, "client", return_value=client):
            with self.assertRaises(HTTPException) as error:
                app.preview_media(body, "test-secret")
        self.assertEqual(error.exception.status_code, 404)
        client.generate_presigned_url.assert_not_called()

    def test_image_processing_scans_sanitizes_and_promotes_to_approved_prefix(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
            sizeBytes=0 + 633,
        )
        with tempfile.TemporaryDirectory() as directory:
            source_image = Path(directory) / "input.jpg"
            Image.new("RGB", (16, 12), (120, 80, 40)).save(source_image, format="JPEG")
            image_bytes = source_image.read_bytes()
        body.sizeBytes = len(image_bytes)
        client = Mock()
        uploaded = {}
        def download_file(bucket, key, destination):
            self.assertEqual(bucket, "private-bucket")
            self.assertEqual(key, body.storageKey)
            Path(destination).write_bytes(image_bytes)
        def upload_file(filename, bucket, key, ExtraArgs):
            uploaded.update({"filename": filename, "bucket": bucket, "key": key, "args": ExtraArgs})
            uploaded["size"] = Path(filename).stat().st_size
        client.download_file.side_effect = download_file
        client.upload_file.side_effect = upload_file
        client.head_object.side_effect = lambda **kwargs: {
            "ContentLength": uploaded["size"], "ContentType": uploaded["args"]["ContentType"]
        }
        completed = subprocess.CompletedProcess(["clamscan"], 0, stdout=b"", stderr=b"")
        with patch.object(app, "TOKEN", "test-secret"), patch.object(app, "BUCKET", "private-bucket"), patch.object(app, "REGION", "us-east-1"), patch.object(app.boto3, "client", return_value=client), patch.object(app, "run", return_value=completed) as scanner:
            result = app.process_media(body, "test-secret")
        scanner.assert_called_once()
        self.assertEqual(scanner.call_args.args[0][0], "clamscan")
        self.assertEqual(uploaded["bucket"], "private-bucket")
        self.assertTrue(uploaded["key"].startswith("social/approved/"))
        self.assertEqual(uploaded["args"]["ContentType"], "image/jpeg")
        self.assertEqual(result["storageKey"], uploaded["key"])
        self.assertEqual(result["sizeBytes"], uploaded["size"])
        self.assertEqual(len(result["sha256"]), 64)
        client.head_object.assert_called_once_with(Bucket="private-bucket", Key=uploaded["key"])

    def test_process_downloads_quarantine_from_private_and_promotes_to_public(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        with tempfile.TemporaryDirectory() as directory:
            source_image = Path(directory) / "input.jpg"
            Image.new("RGB", (16, 12), (10, 20, 30)).save(source_image, format="JPEG")
            image_bytes = source_image.read_bytes()
        body.sizeBytes = len(image_bytes)
        private_client, public_client = Mock(), Mock()
        uploaded = {}
        def download_file(bucket, key, destination):
            self.assertEqual(bucket, "anan-private-files")
            Path(destination).write_bytes(image_bytes)
        def upload_file(filename, bucket, key, ExtraArgs):
            uploaded.update({"bucket": bucket, "key": key, "size": Path(filename).stat().st_size, "args": ExtraArgs})
        private_client.download_file.side_effect = download_file
        public_client.upload_file.side_effect = upload_file
        public_client.head_object.side_effect = lambda **kwargs: {
            "ContentLength": uploaded["size"], "ContentType": uploaded["args"]["ContentType"]
        }
        completed = subprocess.CompletedProcess(["clamscan"], 0, stdout=b"", stderr=b"")
        with patch.object(app, "TOKEN", "test-secret"), patch.object(app, "BUCKET", "anan-public-media"), patch.object(app, "PRIVATE_BUCKET", "anan-private-files"), patch.object(app, "REGION", "auto"), patch.object(app.boto3, "client", side_effect=[private_client, public_client]), patch.object(app, "run", return_value=completed):
            result = app.process_media(body, "test-secret")
        self.assertEqual(uploaded["bucket"], "anan-public-media")
        self.assertTrue(result["storageKey"].startswith("social/approved/"))
        private_client.upload_file.assert_not_called()


class WorkerStorageConfigTests(unittest.TestCase):
    """KI-091: R2 endpoint/path-style config and private/public bucket split."""

    def test_private_bucket_falls_back_to_shared_bucket_when_unset(self):
        with patch.object(app, "BUCKET", "shared-bucket"), patch.object(app, "PRIVATE_BUCKET", ""):
            self.assertEqual(app.private_bucket(), "shared-bucket")
            self.assertEqual(app.public_bucket(), "shared-bucket")

    def test_private_bucket_wins_when_set(self):
        with patch.object(app, "BUCKET", "anan-public-media"), patch.object(app, "PRIVATE_BUCKET", "anan-private-files"):
            self.assertEqual(app.private_bucket(), "anan-private-files")
            self.assertEqual(app.public_bucket(), "anan-public-media")

    def test_r2_endpoint_uses_endpoint_url_and_path_style(self):
        with patch.object(app, "REGION", "auto"), patch.object(app, "ENDPOINT_URL", "https://account123.r2.cloudflarestorage.com"), patch.object(app, "PRIVATE_ENDPOINT_URL", ""), patch.object(app.boto3, "client") as client:
            app.s3_client("private", max_attempts=2)
        kwargs = client.call_args.kwargs
        self.assertEqual(kwargs["endpoint_url"], "https://account123.r2.cloudflarestorage.com")
        self.assertEqual(kwargs["region_name"], "auto")
        self.assertEqual(kwargs["config"].s3, {"addressing_style": "path"})

    def test_aws_default_has_no_endpoint_or_path_style(self):
        with patch.object(app, "REGION", "ap-south-1"), patch.object(app, "ENDPOINT_URL", ""), patch.object(app, "PRIVATE_ENDPOINT_URL", ""), patch.object(app.boto3, "client") as client:
            app.s3_client("public")
        kwargs = client.call_args.kwargs
        self.assertIsNone(kwargs["endpoint_url"])
        self.assertFalse(getattr(kwargs["config"], "s3", None))

    def test_preview_presigns_from_private_bucket(self):
        body = app.ProcessRequest(
            storageKey="social/quarantine/creator/123e4567-e89b-12d3-a456-426614174000.jpg",
            mediaType="IMAGE",
            contentType="image/jpeg",
        )
        client = Mock()
        client.generate_presigned_url.return_value = "https://account123.r2.cloudflarestorage.com/anan-private-files/signed"
        with patch.object(app, "TOKEN", "test-secret"), patch.object(app, "BUCKET", "anan-public-media"), patch.object(app, "PRIVATE_BUCKET", "anan-private-files"), patch.object(app, "REGION", "auto"), patch.object(app.boto3, "client", return_value=client):
            result = app.preview_media(body, "test-secret")
        client.head_object.assert_called_once_with(Bucket="anan-private-files", Key=body.storageKey)
        client.generate_presigned_url.assert_called_once_with(
            "get_object", Params={"Bucket": "anan-private-files", "Key": body.storageKey}, ExpiresIn=60
        )
        self.assertEqual(result["expiresInSeconds"], 60)


if __name__ == "__main__":
    unittest.main()
