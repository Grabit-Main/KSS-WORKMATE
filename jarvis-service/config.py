import os
from pydantic_settings import BaseSettings


class JarvisSettings(BaseSettings):
    JARVIS_AI_PROVIDER: str = "gemini"
    JARVIS_AI_API_KEY: str = ""
    JARVIS_AI_MODEL: str = "gemini-3.5-flash-lite"
    JARVIS_AI_BASE_URL: str = ""

    WORKMATE_API_BASE_URL: str = "http://localhost:8000/api"
    JARVIS_ALLOWED_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,https://kalpanaaa-workmate.vercel.app"
    )

    JARVIS_RATE_LIMIT_MAX_REQUESTS: int = 30
    JARVIS_RATE_LIMIT_WINDOW_SECONDS: int = 60
    JARVIS_REQUEST_TIMEOUT_SECONDS: int = 45

    class Config:
        env_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
        extra = "ignore"

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.JARVIS_ALLOWED_ORIGINS.split(",") if o.strip()]

    @property
    def workmate_api_base(self) -> str:
        clean = (self.WORKMATE_API_BASE_URL or "").strip().rstrip("/")
        if not clean:
            return "http://localhost:8000/api"
        if clean.endswith("/api"):
            return clean
        return f"{clean}/api"


jarvis_settings = JarvisSettings()
