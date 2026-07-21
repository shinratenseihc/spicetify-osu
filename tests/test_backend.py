import unittest
from unittest.mock import patch
from http.server import ThreadingHTTPServer
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import backend


class BackendValidationTests(unittest.TestCase):
    def test_normalize_query(self):
        self.assertEqual(backend.normalize_query("  artist   title "), "artist title")
        with self.assertRaises(ValueError):
            backend.normalize_query("")
        with self.assertRaises(ValueError):
            backend.normalize_query("x" * 201)

    def test_beatmapset_id_rejects_command_injection(self):
        self.assertEqual(backend.normalize_beatmapset_id("12345"), "12345")
        for value in ("", "12&calc", "../12", "1 2"):
            with self.assertRaises(ValueError):
                backend.normalize_beatmapset_id(value)

    @patch.object(backend.os, "startfile", create=True)
    def test_open_beatmapset_uses_uri_without_shell(self, startfile):
        backend.open_beatmapset("42")
        startfile.assert_called_once_with("osu://s/42")


class BackendHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer((backend.HOST, 0), backend.Handler)
        cls.thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://{backend.HOST}:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def test_health_without_browser_origin(self):
        with urlopen(f"{self.base_url}/health", timeout=2) as response:
            self.assertEqual(response.status, 200)

    def test_unknown_browser_origin_is_rejected(self):
        request = Request(f"{self.base_url}/health", headers={"Origin": "https://example.com"})
        with self.assertRaises(HTTPError) as raised:
            urlopen(request, timeout=2)
        self.assertEqual(raised.exception.code, 403)
        raised.exception.close()


if __name__ == "__main__":
    unittest.main()
