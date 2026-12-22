import importlib
import os
import sys
import types
import unittest
from datetime import datetime, timedelta, timezone
from typing import Optional
from unittest import mock

from fastapi.testclient import TestClient

import interservice_auth

KEY = "shared kéy"


def clean_environment(**values: str) -> mock._patch:
    """Replaces the environment, so variables set where the tests run do not leak in."""
    return mock.patch.dict(os.environ, values, clear=True)


def bearer(key: str, offset: timedelta = timedelta()) -> dict[str, str]:
    token = interservice_auth.generate_token(key, datetime.now(timezone.utc) + offset)
    return {"Authorization": f"Bearer {token}"}


def load_server(**environment: str):
    """Imports server.py afresh, with stand-ins for the Picamera2 modules."""
    picamera2 = types.ModuleType("picamera2")
    picamera2.Picamera2 = mock.MagicMock()
    encoders = types.ModuleType("picamera2.encoders")
    encoders.MJPEGEncoder = mock.MagicMock()
    outputs = types.ModuleType("picamera2.outputs")
    outputs.FileOutput = mock.MagicMock()
    stubs = {
        "picamera2": picamera2,
        "picamera2.encoders": encoders,
        "picamera2.outputs": outputs,
    }
    sys.modules.pop("server", None)
    with (
        clean_environment(CAMERA_DISABLE_STREAM="true", **environment),
        mock.patch.dict(sys.modules, stubs),
        mock.patch.object(sys, "argv", ["server.py"]),
    ):
        server = importlib.import_module("server")
    sys.modules.pop("server", None)
    server.camera_service.capture_jpeg = lambda: b"jpeg"
    return server


class TokenTests(unittest.TestCase):
    def test_same_token_as_the_sproot_server(self):
        # InterserviceAuthentication.spec.ts in common expects the same value.
        self.assertEqual(
            interservice_auth.generate_token(
                KEY, datetime(2026, 1, 1, 10, 30, tzinfo=timezone.utc)
            ),
            "547f50fde12efc4017c115661db8ccd8aebeffc5463cb02aa15ae10b2a0bd326",
        )

    def test_does_not_depend_on_the_time_zone(self):
        utc = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        local = utc.astimezone(timezone(timedelta(hours=-8)))
        self.assertEqual(
            interservice_auth.generate_token(KEY, utc),
            interservice_auth.generate_token(KEY, local),
        )

    def test_accepts_clocks_up_to_an_hour_apart(self):
        # Just before and after a token change, and near the middle of its hour.
        for minute in (0, 29, 30, 59):
            now = datetime(2026, 1, 1, 10, minute, tzinfo=timezone.utc)
            for minutes_apart, accepted in ((-60, True), (0, True), (60, True), (-120, False), (120, False)):
                with self.subTest(minute=minute, minutes_apart=minutes_apart):
                    token = interservice_auth.generate_token(
                        KEY, now + timedelta(minutes=minutes_apart)
                    )
                    self.assertEqual(
                        interservice_auth.is_authorized(KEY, f"Bearer {token}".encode(), now),
                        accepted,
                    )


class ServerAuthenticationTests(unittest.TestCase):
    PATHS = ("/capture", "/health", "/stream.mjpg", "/docs", "/openapi.json", "/missing")

    def get_status(self, server, path: str, headers: Optional[dict[str, str]] = None) -> int:
        return TestClient(server.app).get(path, headers=headers).status_code

    def test_open_by_default(self):
        for environment in ({}, {"INTERSERVICE_AUTHENTICATION_KEY": KEY}):
            server = load_server(**environment)
            self.assertEqual(self.get_status(server, "/capture"), 200)
            self.assertEqual(self.get_status(server, "/health"), 200)
            # Sproot sends its token whether or not the camera checks it.
            self.assertEqual(self.get_status(server, "/capture", bearer("other key")), 200)

    def load_protected(self):
        return load_server(
            CAMERA_REQUIRE_AUTHENTICATION="true", INTERSERVICE_AUTHENTICATION_KEY=KEY
        )

    def test_every_path_is_closed_without_a_token(self):
        server = self.load_protected()
        for path in self.PATHS:
            with self.subTest(path=path):
                response = TestClient(server.app).get(path)
                self.assertEqual(response.status_code, 401)
                self.assertTrue(response.headers["WWW-Authenticate"].startswith("Bearer "))

    def test_accepts_a_valid_token(self):
        server = self.load_protected()
        self.assertEqual(self.get_status(server, "/capture", bearer(KEY)), 200)
        self.assertEqual(self.get_status(server, "/health", bearer(KEY)), 200)
        # 404 because the stream is disabled, so the request got past authentication.
        self.assertEqual(self.get_status(server, "/stream.mjpg", bearer(KEY)), 404)

    def test_rejects_invalid_tokens(self):
        server = self.load_protected()
        token = bearer(KEY)["Authorization"].removeprefix("Bearer ")
        rejected = [
            bearer("other key"),
            bearer(KEY, timedelta(hours=-3)),
            {"Authorization": "Bearer"},
            {"Authorization": "Bearer "},
            {"Authorization": f"Bearer {token[:-1]}"},
            {"Authorization": token},
            {"Authorization": f"Basic {token}"},
            {"Authorization": f"Bearer {KEY}".encode()},
            {"X-Interservice-Authentication-Token": token},
        ]
        for headers in rejected:
            with self.subTest(headers=headers):
                self.assertEqual(self.get_status(server, "/capture", headers), 401)

    def test_does_not_start_without_a_key(self):
        for environment in ({}, {"INTERSERVICE_AUTHENTICATION_KEY": ""}):
            with self.assertRaisesRegex(ValueError, "INTERSERVICE_AUTHENTICATION_KEY is not set"):
                load_server(CAMERA_REQUIRE_AUTHENTICATION="true", **environment)

    def test_does_not_start_with_an_unknown_setting(self):
        with self.assertRaises(Exception):
            load_server(CAMERA_REQUIRE_AUTHENTICATION="ture")


if __name__ == "__main__":
    unittest.main()
