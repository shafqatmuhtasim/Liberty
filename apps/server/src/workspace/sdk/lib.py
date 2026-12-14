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
        self.research = _Namespace({
            "deep": lambda params: self.call("research.deep", {"goal": params} if isinstance(params, str) else params),
        })
        self.browser = _Namespace({
            "open": lambda params: self.call("browser.open", {"url": params} if isinstance(params, str) else params),
            "snapshot": lambda params: self.call("browser.snapshot", {"sessionId": params} if isinstance(params, str) else params),
            "click": lambda params: self.call("browser.click", params),
            "type": lambda params: self.call("browser.type", params),
            "select": lambda params: self.call("browser.select", params),
            "scroll": lambda params: self.call("browser.scroll", params),
            "wait": lambda params: self.call("browser.wait", params),
            "back": lambda params: self.call("browser.back", {"sessionId": params} if isinstance(params, str) else params),
            "extract": lambda params: self.call("browser.extract", params),
            "close": lambda params: self.call("browser.close", {"sessionId": params} if isinstance(params, str) else params),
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
            "gmail_send": lambda params: self.call("propose.gmail_send", params),
            "gmailSend": lambda params: self.call("propose.gmail_send", params),
            "gmail_draft": lambda params: self.call("propose.gmail_draft", params),
            "gmailDraft": lambda params: self.call("propose.gmail_draft", params),
            "github_issue": lambda params: self.call("propose.github_issue", params),
            "githubIssue": lambda params: self.call("propose.github_issue", params),
            "github_comment": lambda params: self.call("propose.github_comment", params),
            "githubComment": lambda params: self.call("propose.github_comment", params),
            "discord_post": lambda params: self.call("propose.discord_post", params),
            "discordPost": lambda params: self.call("propose.discord_post", params),
            "zitemaker_lead": lambda params: self.call("propose.zitemaker_lead", params),
            "zitemakerLead": lambda params: self.call("propose.zitemaker_lead", params),
            "zitemaker_draft": lambda params: self.call("propose.zitemaker_draft", params),
            "zitemakerDraft": lambda params: self.call("propose.zitemaker_draft", params),
        })
        self.gmail = _Namespace({
            "search": lambda params: self.call("gmail.search", {"query": params} if isinstance(params, str) else params),
            "read_thread": lambda params: self.call("gmail.read_thread", {"threadId": params} if isinstance(params, str) else params),
            "readThread": lambda params: self.call("gmail.read_thread", {"threadId": params} if isinstance(params, str) else params),
        })
        self.gcal = _Namespace({
            "list_events": lambda params=None: self.call("gcal.list_events", params or {}),
            "listEvents": lambda params=None: self.call("gcal.list_events", params or {}),
            "free_slots": lambda params=None: self.call("gcal.free_slots", params or {}),
            "freeSlots": lambda params=None: self.call("gcal.free_slots", params or {}),
        })
        self.github = _Namespace({
            "list_issues": lambda params: self.call("github.list_issues", {"repo": params} if isinstance(params, str) else params),
            "listIssues": lambda params: self.call("github.list_issues", {"repo": params} if isinstance(params, str) else params),
            "list_prs": lambda params: self.call("github.list_prs", {"repo": params} if isinstance(params, str) else params),
            "listPrs": lambda params: self.call("github.list_prs", {"repo": params} if isinstance(params, str) else params),
            "read_item": lambda params: self.call("github.read_item", params),
            "readItem": lambda params: self.call("github.read_item", params),
        })
        self.discord = _Namespace({
            "list_channels": lambda: self.call("discord.list_channels", {}),
            "listChannels": lambda: self.call("discord.list_channels", {}),
            "read_messages": lambda params: self.call("discord.read_messages", {"channelId": params} if isinstance(params, str) else params),
            "readMessages": lambda params: self.call("discord.read_messages", {"channelId": params} if isinstance(params, str) else params),
        })
        self.zitemaker = _Namespace({
            "get_today": lambda: self.call("zitemaker.get_today", {}),
            "getToday": lambda: self.call("zitemaker.get_today", {}),
            "list_due_followups": lambda: self.call("zitemaker.list_due_followups", {}),
            "listDueFollowups": lambda: self.call("zitemaker.list_due_followups", {}),
            "list_approval_queue": lambda: self.call("zitemaker.list_approval_queue", {}),
            "listApprovalQueue": lambda: self.call("zitemaker.list_approval_queue", {}),
            "find_leads": lambda params=None: self.call("zitemaker.find_leads", params or {}),
            "findLeads": lambda params=None: self.call("zitemaker.find_leads", params or {}),
            "get_lead": lambda params: self.call("zitemaker.get_lead", {"lead_id": params} if isinstance(params, str) else params),
            "getLead": lambda params: self.call("zitemaker.get_lead", {"lead_id": params} if isinstance(params, str) else params),
            "get_approval_status": lambda params: self.call("zitemaker.get_approval_status", {"approval_id": params} if isinstance(params, str) else params),
            "getApprovalStatus": lambda params: self.call("zitemaker.get_approval_status", {"approval_id": params} if isinstance(params, str) else params),
        })
        self.mcp = _Namespace({
            "list_tools": lambda: self.call("mcp.list_tools", {}),
            "listTools": lambda: self.call("mcp.list_tools", {}),
            "call": lambda tool, args=None, raw=False: self.call("mcp.call_read", {"tool": tool, "args": args or {}, "raw": raw}),
            "tool": lambda name: (lambda args=None, raw=False: self.call("mcp.call_read", {"tool": name, "args": args or {}, "raw": raw})),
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
