"""Central configuration for TourOS AI Service."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent  # ai-service/
DATA_DIR = BASE_DIR / "data"
KB_DIR = DATA_DIR / "knowledge_base"
STRUCTURED_DIR = DATA_DIR / "structured"
DEMO_DB_PATH = DATA_DIR / "touros_demo.db"


@dataclass
class Settings:
    llm_provider: str = os.getenv("LLM_PROVIDER", "gemini")  # gemini | mock
    llm_model: str = os.getenv("LLM_MODEL", "gemini-2.5-flash")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY") or os.getenv("LLM_API_KEY", "")
    llm_timeout_seconds: float = float(os.getenv("LLM_TIMEOUT_SECONDS", "15"))
    llm_max_agent_steps: int = int(os.getenv("LLM_MAX_AGENT_STEPS", "5"))

    embedding_provider: str = os.getenv("EMBEDDING_PROVIDER", "tfidf")  # tfidf | gemini
    semantic_cache_enabled: bool = os.getenv("SEMANTIC_CACHE_ENABLED", "true").lower() == "true"
    semantic_cache_threshold: float = float(os.getenv("SEMANTIC_CACHE_THRESHOLD", "0.55"))

    public_widget_rpm: int = int(os.getenv("PUBLIC_WIDGET_RPM", "20"))
    public_widget_daily_token_cap: int = int(os.getenv("PUBLIC_WIDGET_DAILY_TOKEN_CAP", "50000"))

    internal_shared_secret: str = os.getenv("AI_INTERNAL_SHARED_SECRET", "")
    enable_live_external_apis: bool = os.getenv("ENABLE_LIVE_EXTERNAL_APIS", "false").lower() == "true"
    weather_api_base_url: str = os.getenv("WEATHER_API_BASE_URL", "https://api.open-meteo.com/v1/forecast")

    # Cost estimation rates for Gemini 2.5 Flash (USD per 1M tokens)
    cost_per_1m_input_usd: float = 0.15
    cost_per_1m_output_usd: float = 0.60

    @property
    def has_gemini_key(self) -> bool:
        return bool(self.gemini_api_key and not self.gemini_api_key.startswith("your_"))


settings = Settings()
