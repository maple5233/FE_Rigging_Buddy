"""Serve this GitHub Pages app locally: python3 dev-server.py [port]."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from datetime import datetime
import json
import re
import sys
import time
import uuid
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent
BACKUPS = ROOT / '.local-backups'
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
        return host == f'127.0.0.1:{self.server.server_port}' and self.headers.get('Origin', f'http://{host}') == f'http://{host}'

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
            if not isinstance(data, dict) or data.get('version') not in (1, 2) or not isinstance(data.get('roster'), list):
                raise ValueError('备份格式无效')
            BACKUPS.mkdir(exist_ok=True)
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


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    print(f'Rigging Buddy: http://127.0.0.1:{port}', flush=True)
    Server(('127.0.0.1', port), Handler).serve_forever()
