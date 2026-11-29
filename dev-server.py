"""Serve this GitHub Pages app locally: python3 dev-server.py [port] [--host HOST] [--port PORT] [--backup-dir DIR]."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from datetime import datetime
import json
import re
import sys
import time
import uuid
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent
DEFAULT_HOST = '127.0.0.1'
DEFAULT_PORT = 8765
BACKUPS = Path(os.environ['RIGGING_BUDDY_BACKUP_DIR']).expanduser() if os.environ.get('RIGGING_BUDDY_BACKUP_DIR') else ROOT / '.local-backups'
MAX_BYTES = 10 * 1024 * 1024


class Server(ThreadingHTTPServer):
    # Chrome opens connections in bursts; macOS resets excess connections with the default backlog of 5.
    request_queue_size = 128


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def reply(self, value, status=200):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def backup_path(self, name):
        if not name or Path(name).name != name or not name.endswith('.json'):
            raise ValueError('备份名称无效')
        path = BACKUPS / name
        if path.is_symlink():
            raise ValueError('备份路径无效')
        return path

    def local_request(self):
        # A public page must not write to this local service via DNS rebinding or a form.
        host = self.headers.get('Host', '')
        bound_host, port = self.server.server_address[:2]
        allowed_hosts = {f'{bound_host}:{port}'}
        if bound_host == '127.0.0.1':
            allowed_hosts.add(f'localhost:{port}')
        return host in allowed_hosts and self.headers.get('Origin', f'http://{host}') == f'http://{host}'

    def do_POST(self):
        if urlsplit(self.path).path != '/api/backups':
            return self.reply({'error': '不存在的接口'}, 404)
        if not self.local_request() or self.headers.get_content_type() != 'application/json':
            return self.reply({'error': '仅接受本地页面的 JSON 备份'}, 403)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= MAX_BYTES:
                raise ValueError('备份须小于 10 MB')
            data = json.loads(self.rfile.read(size))
            valid_single = isinstance(data, dict) and data.get('version') in (1, 2) and isinstance(data.get('roster'), list)
            valid_bundle = isinstance(data, dict) and data.get('version') == 3 and isinstance(data.get('slots'), list) and len(data.get('slots')) > 0
            if not (valid_single or valid_bundle):
                raise ValueError('备份格式无效')
            BACKUPS.mkdir(parents=True, exist_ok=True)
            name = f"Rigging-Buddy-{datetime.now():%Y-%m-%d_%H-%M-%S}_{uuid.uuid4().hex[:8]}.json"
            text = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False)
            if len(text.encode()) > MAX_BYTES:
                raise ValueError('格式化后的备份超过 10 MB')
            with self.backup_path(name).open('x', encoding='utf-8') as file:
                file.write(text)
            return self.reply({'name': name}, 201)
        except (ValueError, OSError) as error:
            return self.reply({'error': str(error)}, 400)

    def do_HEAD(self):
        if any(part.startswith('.') for part in Path(unquote(urlsplit(self.path).path)).parts):
            return self.send_error(404)
        return super().do_HEAD()

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path.startswith('/api/'):
            if not self.local_request():
                return self.reply({'error': '仅供本地页面读取'}, 403)
            try:
                if path == '/api/backups':
                    files = [file for file in BACKUPS.glob('*.json') if file.is_file() and not file.is_symlink()]
                    files.sort(key=lambda file: file.stat().st_mtime_ns, reverse=True)
                    return self.reply([{'name': file.name, 'size': file.stat().st_size, 'modified': file.stat().st_mtime} for file in files])
                if path.startswith('/api/backups/'):
                    file = self.backup_path(path.removeprefix('/api/backups/'))
                    if file.stat().st_size > MAX_BYTES:
                        raise ValueError('备份超过 10 MB')
                    return self.reply(json.loads(file.read_text()))
                return self.reply({'error': '不存在的接口'}, 404)
            except (ValueError, OSError) as error:
                return self.reply({'error': str(error)}, 400)
        if any(part.startswith('.') for part in Path(path).parts):
            return self.send_error(404)
        if path not in ('/', '/index.html'):
            return super().do_GET()
        text = (ROOT / 'index.html').read_text()
        text = re.sub(r'^---\n.*?\n---\n', '', text, count=1, flags=re.S)
        text = text.replace('{% include update-check.js %}', '')
        text = text.replace('{{ site.github.build_revision }}', f'local-{time.time_ns()}')
        text = re.sub(r'<script type=\'module\' src=\'https://static.cloudflareinsights.com/.*?</script>', '', text)
        data = text.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


def parse_config(argv=None, environ=None):
    env = os.environ if environ is None else environ
    parser = argparse.ArgumentParser(description='Serve Rigging Buddy locally with project backup API.')
    parser.add_argument('positional_port', nargs='?', type=int, help='Port to listen on (legacy positional form).')
    parser.add_argument('--host', default=env.get('RIGGING_BUDDY_HOST', DEFAULT_HOST), help='Bind host (env: RIGGING_BUDDY_HOST).')
    parser.add_argument('--port', type=int, default=None, help='Bind port (env: RIGGING_BUDDY_PORT).')
    parser.add_argument('--backup-dir', default=env.get('RIGGING_BUDDY_BACKUP_DIR'), help='Backup directory (env: RIGGING_BUDDY_BACKUP_DIR).')
    args = parser.parse_args(argv)
    port = args.port if args.port is not None else (args.positional_port if args.positional_port is not None else int(env.get('RIGGING_BUDDY_PORT', DEFAULT_PORT)))
    backup_dir = Path(args.backup_dir).expanduser() if args.backup_dir else ROOT / '.local-backups'
    if not backup_dir.is_absolute():
        backup_dir = (ROOT / backup_dir).resolve()
    return args.host, port, backup_dir


if __name__ == '__main__':
    host, port, BACKUPS = parse_config()
    print(f'Rigging Buddy: http://{host}:{port}', flush=True)
    Server((host, port), Handler).serve_forever()
