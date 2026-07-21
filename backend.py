"""
spicetify-osu backend - proxy HTTP pour contourner le CORS de Spotify
Lance avec: python backend.py
"""
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import json, urllib.request, urllib.parse, os, time, threading
from collections import OrderedDict

PORT = 7270
HOST = "127.0.0.1"
BASE = os.path.dirname(os.path.abspath(__file__))
token_cache = {"token": None, "expiry": 0}
token_cache_lock = threading.Lock()
search_cache = OrderedDict()
search_cache_lock = threading.Lock()
SEARCH_CACHE_TTL = 60 * 60
SEARCH_CACHE_MAX = 256
MAX_QUERY_LENGTH = 200
ALLOWED_ORIGINS = {"https://xpui.app.spotify.com"}

def load_credentials():
    config_path = os.path.join(BASE, "config.json")
    try:
        with open(config_path, encoding="utf-8") as config_file:
            config = json.load(config_file)
        client_id = str(config.get("client_id", "")).strip()
        client_secret = str(config.get("client_secret", "")).strip()
        if not client_id.isdigit() or not client_secret:
            raise ValueError
        return client_id, client_secret
    except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
        raise RuntimeError("config.json manquant ou identifiants osu! invalides") from error

def get_token():
    with token_cache_lock:
        if token_cache["token"] and time.time() < token_cache["expiry"]:
            return token_cache["token"]
        client_id, client_secret = load_credentials()
        data = json.dumps({"client_id": int(client_id), "client_secret": client_secret, "grant_type": "client_credentials", "scope": "public"}).encode()
        req = urllib.request.Request("https://osu.ppy.sh/oauth/token", data=data, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=15) as res:
            result = json.loads(res.read())
            token_cache["token"] = result["access_token"]
            token_cache["expiry"] = time.time() + max(60, int(result.get("expires_in", 0)) - 60)
            return token_cache["token"]

def normalize_query(query):
    value = " ".join(str(query or "").split())
    if not value or len(value) > MAX_QUERY_LENGTH:
        raise ValueError(f"q doit contenir entre 1 et {MAX_QUERY_LENGTH} caractères")
    return value

def normalize_beatmapset_id(value):
    beatmapset_id = str(value or "").strip()
    if not beatmapset_id.isdigit() or not (1 <= len(beatmapset_id) <= 12):
        raise ValueError("identifiant de beatmapset invalide")
    return beatmapset_id

def open_beatmapset(beatmapset_id):
    os.startfile(f"osu://s/{normalize_beatmapset_id(beatmapset_id)}")

def search_osu(query):
    query = normalize_query(query)
    key = query.casefold()
    now = time.time()
    with search_cache_lock:
        cached = search_cache.get(key)
        if cached and now - cached[0] < SEARCH_CACHE_TTL:
            search_cache.move_to_end(key)
            return cached[1]
        if cached:
            del search_cache[key]

    token = get_token()
    url = f"https://osu.ppy.sh/api/v2/beatmapsets/search?q={urllib.parse.quote(query)}&s=any"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as res:
        data = res.read()

    with search_cache_lock:
        search_cache[key] = (now, data)
        search_cache.move_to_end(key)
        while len(search_cache) > SEARCH_CACHE_MAX:
            search_cache.popitem(last=False)
    return data

class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args): pass
    def origin_allowed(self):
        origin = self.headers.get("Origin")
        return not origin or origin in ALLOWED_ORIGINS
    def send_cors(self):
        origin = self.headers.get("Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_cors(); self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self):
        if not self.origin_allowed(): return self.send_json(403, {"error": "origin refusée"})
        self.send_response(204); self.send_cors(); self.end_headers()
    def do_GET(self):
        if not self.origin_allowed(): return self.send_json(403, {"error": "origin refusée"})
        parsed = urllib.parse.urlparse(self.path)
        params = dict(urllib.parse.parse_qsl(parsed.query))
        if parsed.path == "/health":
            self.send_json(200, {"ok": True})
        elif parsed.path == "/open":
            try:
                open_beatmapset(params.get("id"))
                self.send_json(200, {"ok": True})
            except ValueError as error:
                self.send_json(400, {"error": str(error)})
            except OSError:
                self.send_json(500, {"error": "impossible d’ouvrir osu!"})
        elif parsed.path == "/search":
            try:
                data = search_osu(params.get('q',''))
                self.send_response(200); self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.send_cors(); self.end_headers(); self.wfile.write(data)
            except ValueError as error:
                self.send_json(400, {"error": str(error)})
            except Exception as error:
                print(f"[spicetify-osu] Search error: {error}")
                self.send_json(502, {"error": "recherche osu! indisponible"})
        else:
            self.send_json(404, {"error": "route inconnue"})

if __name__ == "__main__":
    load_credentials()
    print(f"[spicetify-osu] Backend running on http://{HOST}:{PORT}")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    server.serve_forever()
