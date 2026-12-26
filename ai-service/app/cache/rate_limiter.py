"""Sliding-window Rate Limiter & Daily Token Cap for Public Widget."""
from __future__ import annotations

import time
from collections import defaultdict, deque
from typing import Deque, Dict, Tuple


class PublicRateLimiter:
    def __init__(self, rpm: int = 20, daily_token_cap: int = 50000):
        self.rpm = rpm
        self.daily_token_cap = daily_token_cap
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._daily_tokens: Dict[str, Tuple[str, int]] = {}

    def _today_key(self) -> str:
        return time.strftime("%Y-%m-%d", time.gmtime(time.time() + 7 * 3600))

    def check_allowed(self, client_ip: str) -> Tuple[bool, str]:
        now = time.time()
        q = self._hits[client_ip]
        while q and now - q[0] > 60.0:
            q.popleft()
        if len(q) >= self.rpm:
            return False, f"Bạn đã gửi quá {self.rpm} yêu cầu/phút. Vui lòng thử lại sau giây lát."

        tk_date = self._today_key()
        used_date, used_tokens = self._daily_tokens.get(client_ip, (tk_date, 0))
        if used_date != tk_date:
            used_tokens = 0
        if used_tokens >= self.daily_token_cap:
            return False, "Đã vượt hạn mức token miễn phí trong ngày cho Public Widget."

        q.append(now)
        return True, "ok"

    def record_tokens(self, client_ip: str, tokens: int) -> None:
        tk_date = self._today_key()
        used_date, used_tokens = self._daily_tokens.get(client_ip, (tk_date, 0))
        if used_date != tk_date:
            used_tokens = 0
        self._daily_tokens[client_ip] = (tk_date, used_tokens + max(0, int(tokens)))
