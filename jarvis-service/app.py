"""
Isolated JARVIS 2.0 FastAPI Microservice
Runs independently from the protected Workmate backend (default port 8001).
"""
from typing import Any, List, Optional
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from config import jarvis_settings
from security import sanitize_user_text, enforce_rate_limit
from workmate_tools import verify_workmate_user
from prompt_builder import build_system_prompt
from ai_provider import generate_jarvis_reply
from action_engine import execute_confirmed_action, cancel_pending_action
from proactive_engine import evaluate_proactive_insights, update_alert_state, get_scheduler_status
from role_intelligence import get_role_profile

app = FastAPI(title="JARVIS 2.0 Isolated AI Service", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=jarvis_settings.origins,
    allow_origin_regex=r"http://localhost:\d+|http://127\.0\.0\.1:\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatTurn(BaseModel):
    role: str
    content: str


class JarvisChatRequest(BaseModel):
    message: str
    conversation_id: Optional[str] = None
    history: List[ChatTurn] = []
    topic: Optional[str] = None
    language_hint: Optional[str] = None


class JarvisChatResponse(BaseModel):
    reply: str
    conversation_id: Optional[str] = None
    tools_used: List[str] = []
    tokens_used: int = 0
    provider: str
    model: str
    pending_action: Optional[dict[str, Any]] = None


class JarvisActionRequest(BaseModel):
    action_id: str


class ProactiveInsightsRequest(BaseModel):
    tz_offset_minutes: int = 0
    prefs: Optional[dict[str, Any]] = None


class ProactiveAlertStateRequest(BaseModel):
    alert_id: str
    action: str  # read | dismiss | snooze
    snooze_minutes: int = 60


@app.get("/api/jarvis/health")
def health():
    return {
        "status": "ok",
        "provider": jarvis_settings.JARVIS_AI_PROVIDER,
        "model": jarvis_settings.JARVIS_AI_MODEL,
        "configured": bool(jarvis_settings.JARVIS_AI_API_KEY),
    }


@app.post("/api/jarvis/chat", response_model=JarvisChatResponse)
def chat(req: JarvisChatRequest, authorization: Optional[str] = Header(default=None)):
    # 1. Verify caller identity & role directly with Workmate /api/auth/me
    user = verify_workmate_user(authorization or "")
    user_id = str(user["id"])

    # 2. Enforce per-user rate limit
    enforce_rate_limit(
        user_id,
        jarvis_settings.JARVIS_RATE_LIMIT_MAX_REQUESTS,
        jarvis_settings.JARVIS_RATE_LIMIT_WINDOW_SECONDS,
    )

    # 3. Validate and sanitize message + bounded history window (last 10 turns)
    clean_message = sanitize_user_text(req.message)
    bounded_history = [
        {
            "role": "assistant" if h.role == "assistant" else "user",
            "content": sanitize_user_text(h.content, max_length=1500),
        }
        for h in req.history[-10:]
        if h.content and h.content.strip()
    ]

    # 4. Build role-aware, bilingual system prompt
    system_prompt = build_system_prompt(user, topic=req.topic, language_hint=req.language_hint)

    # 5. Execute LLM call with read-only Workmate tool calling
    result = generate_jarvis_reply(
        system_prompt=system_prompt,
        history=bounded_history,
        user_message=clean_message,
        auth_header=authorization or "",
        user=user,
    )

    return JarvisChatResponse(
        reply=result["reply"],
        conversation_id=req.conversation_id,
        tools_used=result.get("tools_used", []),
        tokens_used=result.get("tokens_used", 0),
        provider=result.get("provider", jarvis_settings.JARVIS_AI_PROVIDER),
        model=result.get("model", jarvis_settings.JARVIS_AI_MODEL),
        pending_action=result.get("pending_action"),
    )


@app.post("/api/jarvis/action/confirm")
def confirm_action(req: JarvisActionRequest, authorization: Optional[str] = Header(default=None)):
    user = verify_workmate_user(authorization or "")
    user_id = str(user["id"])
    enforce_rate_limit(
        user_id,
        jarvis_settings.JARVIS_RATE_LIMIT_MAX_REQUESTS,
        jarvis_settings.JARVIS_RATE_LIMIT_WINDOW_SECONDS,
    )
    return execute_confirmed_action(req.action_id, user_id, authorization or "")


@app.post("/api/jarvis/action/cancel")
def cancel_action(req: JarvisActionRequest, authorization: Optional[str] = Header(default=None)):
    user = verify_workmate_user(authorization or "")
    user_id = str(user["id"])
    return cancel_pending_action(req.action_id, user_id)


@app.post("/api/jarvis/proactive/insights")
def proactive_insights(req: ProactiveInsightsRequest, authorization: Optional[str] = Header(default=None)):
    user = verify_workmate_user(authorization or "")
    user_id = str(user["id"])
    enforce_rate_limit(
        user_id,
        jarvis_settings.JARVIS_RATE_LIMIT_MAX_REQUESTS,
        jarvis_settings.JARVIS_RATE_LIMIT_WINDOW_SECONDS,
    )
    return evaluate_proactive_insights(
        user=user,
        auth_header=authorization or "",
        tz_offset_minutes=req.tz_offset_minutes,
        prefs=req.prefs,
    )


@app.post("/api/jarvis/proactive/alert/state")
def proactive_alert_state(req: ProactiveAlertStateRequest, authorization: Optional[str] = Header(default=None)):
    user = verify_workmate_user(authorization or "")
    user_id = str(user["id"])
    return update_alert_state(
        user_id=user_id,
        alert_id=req.alert_id,
        action=req.action,
        snooze_minutes=req.snooze_minutes,
    )


@app.get("/api/jarvis/proactive/scheduler/status")
def proactive_scheduler_status(authorization: Optional[str] = Header(default=None)):
    user = verify_workmate_user(authorization or "")
    return get_scheduler_status(str(user["id"]))


@app.get("/api/jarvis/role/profile")
def role_profile(authorization: Optional[str] = Header(default=None)):
    user = verify_workmate_user(authorization or "")
    return get_role_profile(user)
