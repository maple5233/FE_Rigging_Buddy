import importlib.util
import json
from pathlib import Path
import tempfile
from threading import Thread
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from http.client import HTTPConnection

spec = importlib.util.spec_from_file_location('local_server', Path(__file__).with_name('dev-server.py'))
server_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server_module)


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        server_module.BACKUPS = Path(self.directory.name) / '.local-backups'
        self.server = server_module.Server(('127.0.0.1', 0), server_module.Handler)
        self.url = f'http://127.0.0.1:{self.server.server_port}'
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.directory.cleanup()

    def request(self, path='', value=None, headers=None, method=None):
        data = json.dumps(value).encode() if value is not None else None
        request = Request(self.url + '/api/backups' + path, data=data, headers={'Content-Type': 'application/json', **(headers or {})}, method=method)
        with urlopen(request) as response:
            return json.load(response)

    def test_page_reload_versions_all_scripts_and_styles_together(self):
        import re
        versions = []
        for _ in range(2):
            with urlopen(self.url + '/') as response:
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                html = response.read().decode()
            version = re.search(r'<meta name="app-version" content="([^"]+)"', html).group(1)
            self.assertRegex(version, r'^local-\d+$')
            self.assertEqual(set(re.findall(r'[?]v=(local-\d+)', html)), {version})
            versions.append(version)
        self.assertNotEqual(*versions)

    def test_parallel_page_resources_do_not_reset_connections(self):
        barrier = Barrier(32)

        def fetch(index):
            connection = HTTPConnection('127.0.0.1', self.server.server_port, timeout=3)
            try:
                barrier.wait()
                connection.request('GET', f'/core/persistence.js?burst={index}')
                response = connection.getresponse()
                return response.status == 200 and b'RiggingPersistence' in response.read()
            except OSError:
                return False
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=32) as pool:
            responses = list(pool.map(fetch, range(32)))
        self.assertTrue(all(responses), f'{responses.count(False)} page resources failed under a burst')

    def test_roundtrip_and_unique_files(self):
        original = {'version': 2, 'roster': [{'id': 'c031', 'records': []}]}
        first = self.request(value=original)['name']
        second = self.request(value=original)['name']
        self.assertNotEqual(first, second)
        self.assertEqual(self.request('/' + first), original)
        self.assertEqual([f['name'] for f in self.request()], [second, first])
        self.assertEqual(json.loads((server_module.BACKUPS / first).read_text()), original)

    def test_invalid_write_and_foreign_origin_leave_files_untouched(self):
        for value, headers in [({'version': 2}, {}), ({'version': 2, 'roster': []}, {'Origin': 'https://example.com'})]:
            with self.assertRaises(HTTPError):
                self.request(value=value, headers=headers)
        self.assertEqual(self.request(), [])

    def test_traversal_and_symlinks_are_not_readable(self):
        server_module.BACKUPS.mkdir()
        outside = Path(self.directory.name) / 'secret.json'
        outside.write_text('{"secret":true}')
        (server_module.BACKUPS / 'linked.json').symlink_to(outside)
        self.assertEqual(self.request(), [])
        for path in ['/linked.json', '/..%2Fsecret.json']:
            with self.assertRaises(HTTPError):
                self.request(path)
        for method in ['GET', 'HEAD']:
            with self.assertRaises(HTTPError):
                urlopen(Request(self.url + '/.git/config', method=method))

    def test_config_supports_env_and_cli_flags(self):
        host, port, backups = server_module.parse_config([], {})
        self.assertEqual((host, port, backups), ('127.0.0.1', 8765, server_module.ROOT / '.local-backups'))
        env = {
            'RIGGING_BUDDY_HOST': '0.0.0.0',
            'RIGGING_BUDDY_PORT': '9001',
            'RIGGING_BUDDY_BACKUP_DIR': str(Path(self.directory.name) / 'env-backups'),
        }
        host, port, backups = server_module.parse_config([], env)
        self.assertEqual((host, port, backups), ('0.0.0.0', 9001, Path(self.directory.name) / 'env-backups'))
        host, port, backups = server_module.parse_config(['8888'], env)
        self.assertEqual((host, port), ('0.0.0.0', 8888))
        host, port, backups = server_module.parse_config(['--host', '127.0.0.1', '--port', '9002', '--backup-dir', 'custom-backups'], env)
        self.assertEqual((host, port, backups), ('127.0.0.1', 9002, (server_module.ROOT / 'custom-backups').resolve()))

    def test_v3_bundle_backup_round_trip(self):
        bundle = {'version': 3, 'activeSlotId': 'main', 'slots': [{'id': 'main', 'name': '凯伊', 'data': {'version': 2, 'roster': []}}]}
        saved = self.request(value=bundle)['name']
        self.assertEqual(self.request('/' + saved), bundle)


if __name__ == '__main__':
    unittest.main()
