#!/usr/bin/env python3
"""
mock-tree-server.py — 树组件动态获取的参考后端（自包含，无第三方依赖）。

演示 web-craft 树组件的两层动态获取：
  1. 根层全量接口  → GET /api/tree/root       （dataMode="api" 时由 useApiDataFetch 拉取）
  2. 展开懒加载    → GET /api/tree/children?value={value}  （tree-async 的 lazyUrl 模板，默认按 value 索引）

数据类型契约（与 src/editor/data/tableData/tree.ts 的 normalizeTreePayload 对齐）：
  节点 = { "label": str, "value": str, "isLeaf": bool, "children"?: [...] }
  - 根层故意不返回 children，只标 isLeaf:false → 渲染端显示展开箭头，展开时才请求子层。
  - /children 返回的数组里，叶子节点必须显式 isLeaf:true，否则会被当成"待加载"反复请求。

运行：
  python3 scripts/mock-tree-server.py            # 默认 8787
  python3 scripts/mock-tree-server.py 9000       # 自定义端口
然后用浏览器/前端把下面两组配置填进 tree-async 组件即可。
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787

# 用 value 作为 key 的层级字典；None 表示尚未展开到这一层（按需返回）。
CHILDREN = {
    "rd": [
        {"label": "前端组", "value": "fe", "isLeaf": True},
        {"label": "后端组", "value": "be", "isLeaf": True},
        {"label": "算法组", "value": "algo", "isLeaf": True},
    ],
    "pd": [
        {"label": "设计组", "value": "design", "isLeaf": True},
        {"label": "策划组", "value": "plan", "isLeaf": True},
    ],
    "mkt": [
        {"label": "华东大区", "value": "east", "isLeaf": False},
        {"label": "华南大区", "value": "south", "isLeaf": False},
    ],
    "east": [
        {"label": "上海", "value": "sh", "isLeaf": True},
        {"label": "杭州", "value": "hz", "isLeaf": True},
    ],
    "south": [
        {"label": "深圳", "value": "sz", "isLeaf": True},
        {"label": "广州", "value": "gz", "isLeaf": True},
    ],
    # 演示「留空分支 → 展开时懒加载更深层级」（默认 data 里的「算法组」value=algo）
    "algo": [
        {"label": "算法平台", "value": "algo-platform", "isLeaf": False},
        {"label": "数据挖掘", "value": "algo-dm", "isLeaf": True},
    ],
    "algo-platform": [
        {"label": "推荐系统", "value": "rec", "isLeaf": True},
        {"label": "搜索排序", "value": "rank", "isLeaf": True},
        {"label": "NLP 组", "value": "nlp", "isLeaf": True},
        {"label": "CV 组", "value": "cv", "isLeaf": True},
    ],
}

# 根层骨架：只给第一层、不返回 children，迫使展开时走懒加载。
ROOT = [
    {"label": "研发部", "value": "rd", "isLeaf": False},
    {"label": "产品部", "value": "pd", "isLeaf": False},
    {"label": "市场部", "value": "mkt", "isLeaf": False},
]


class Handler(BaseHTTPRequestHandler):
    def _send(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/tree/root":
            self._send(ROOT)
            return
        if parsed.path == "/api/tree/children":
            # 优先取 value（与 tree-async 默认 lazyUrl ?value={value} 对齐），兼容老的 ?key=
            qs = parse_qs(parsed.query)
            key = (qs.get("value") or qs.get("key") or [""])[0]
            self._send(CHILDREN.get(key, []))  # 未知 key → 空数组（内核会标 loaded+isLeaf）
            return
        self._send({"error": "not found"}, status=404)

    def log_message(self, *args):
        pass  # 静默


if __name__ == "__main__":
    print(f"mock tree server on http://localhost:{PORT}")
    print("  GET /api/tree/root")
    print("  GET /api/tree/children?value=<value>")
    HTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
