import json
import os
import socket
import threading


class BrokerRpcError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(f"[{code}] {message}" if code else message)
        self.code = code or "rpc_error"


class _Namespace:
    def __init__(self, mapping):
        for k, v in mapping.items():
            setattr(self, k, v)


class BrokerClient:
    def __init__(self, socket_path: str | None = None):
        self._socket_path = socket_path or os.environ.get("LIBERTY_BROKER_SOCK")
        self._lock = threading.Lock()
        self._next_id = 1
        self._sock = None
        self._pipe = None
        self._buf = bytearray()

        self.web = _Namespace({
            "search": lambda params: self.call("web.search", {"query": params} if isinstance(params, str) else params),
            "fetch": lambda params: self.call("web.fetch", {"url": params} if isinstance(params, str) else params),
        })
        self.vfs = _Namespace({
            "ls": lambda params: self.call("vfs.ls", {"path": params} if isinstance(params, str) else params),
            "cat": lambda params: self.call("vfs.cat", {"path": params} if isinstance(params, str) else params),
            "rg": lambda params: self.call("vfs.rg", params),
            "sql": lambda params: self.call("vfs.sql", {"query": params} if isinstance(params, str) else params),
            "search": lambda params: self.call("vfs.search", {"query": params} if isinstance(params, str) else params),
        })
        self.artifacts = _Namespace({
            "list": lambda params=None: self.call("artifacts.list", params or {}),
            "read": lambda params: self.call("artifacts.read", {"id": params} if isinstance(params, str) else params),
            "save": lambda params: self.call("artifacts.save", params),
            "patch": lambda params: self.call("artifacts.patch", params),
        })
        self.propose = _Namespace({
            "action": lambda params: self.call("propose.action", params),
        })

    def _ensure_open(self):
        path = self._socket_path or os.environ.get("LIBERTY_BROKER_SOCK")
        if not path:
            raise BrokerRpcError("no_broker", "LIBERTY_BROKER_SOCK is not configured")
        if os.name == "nt":
            if self._pipe is None:
                self._pipe = open(path, "r+b", buffering=0)
            return
        if self._sock is None:
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            sock.connect(path)
            self._sock = sock

    def _readline(self) -> str:
        if os.name == "nt":
            raw = self._pipe.readline()
            if not raw:
                raise BrokerRpcError("broker_closed", "Broker pipe closed")
            return raw.decode("utf-8")
        while True:
            idx = self._buf.find(b"\n")
            if idx != -1:
                line = bytes(self._buf[:idx]).decode("utf-8")
                del self._buf[: idx + 1]
                return line
            chunk = self._sock.recv(65536)
            if not chunk:
                raise BrokerRpcError("broker_closed", "Broker socket closed")
            self._buf.extend(chunk)

    def _write_all(self, data: bytes):
        if os.name == "nt":
            self._pipe.write(data)
            self._pipe.flush()
        else:
            self._sock.sendall(data)

    def call(self, method: str, params=None):
        with self._lock:
            self._ensure_open()
            req_id = self._next_id
            self._next_id += 1
            payload = (json.dumps({"id": req_id, "method": method, "params": params if params is not None else {}}) + "\n").encode("utf-8")
            self._write_all(payload)
            while True:
                raw_line = self._readline().strip()
                if not raw_line:
                    continue
                msg = json.loads(raw_line)
                if msg.get("id") != req_id:
                    continue
                if msg.get("ok"):
                    return msg.get("result")
                err = msg.get("error") or {}
                raise BrokerRpcError(str(err.get("code") or "rpc_error"), str(err.get("message") or "Broker request failed"))

    def extract(self, params):
        return self.call("extract", params)

    def close(self):
        with self._lock:
            if self._pipe is not None:
                try:
                    self._pipe.close()
                except Exception:
                    pass
                self._pipe = None
            if self._sock is not None:
                try:
                    self._sock.close()
                except Exception:
                    pass
                self._sock = None
            self._buf.clear()


def create_broker_client(socket_path: str | None = None) -> BrokerClient:
    return BrokerClient(socket_path)
