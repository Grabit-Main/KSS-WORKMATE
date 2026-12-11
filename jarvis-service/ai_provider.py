"""
Provider-Independent AI Adapter for JARVIS 2.0
Supports Gemini, OpenAI-compatible (OpenAI, Groq, OpenRouter, etc.), and Anthropic.
"""
import json
import urllib.error
import urllib.request
from typing import Any
from fastapi import HTTPException
from config import jarvis_settings
from workmate_tools import TOOL_DECLARATIONS, execute_tool


def _http_post_json(url: str, headers: dict[str, str], payload: dict[str, Any], timeout: int) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **headers}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        if exc.code == 429:
            raise HTTPException(status_code=429, detail="AI provider rate limit reached. Please retry shortly.")
        if exc.code in (401, 403):
            raise HTTPException(status_code=502, detail="AI provider authentication failed. Check JARVIS_AI_API_KEY.")
        raise HTTPException(status_code=502, detail=f"AI provider error ({exc.code}): {body[:200]}")
    except TimeoutError:
        raise HTTPException(status_code=504, detail="AI provider request timed out. Please retry.")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI provider connection error: {exc}")


def _run_gemini(system_prompt: str, history: list[dict[str, str]], user_message: str, auth_header: str, user: dict[str, Any]) -> dict[str, Any]:
    api_key = jarvis_settings.JARVIS_AI_API_KEY
    model = jarvis_settings.JARVIS_AI_MODEL or "gemini-3.5-flash-lite"
    base = (jarvis_settings.JARVIS_AI_BASE_URL or "https://generativelanguage.googleapis.com/v1beta").rstrip("/")
    url = f"{base}/models/{model}:generateContent?key={api_key}"

    contents = []
    for msg in history:
        role = "model" if msg.get("role") == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": msg.get("content", "")}]})
    contents.append({"role": "user", "parts": [{"text": user_message}]})

    tools_called = []
    total_tokens = 0
    pending_action = None

    for _ in range(4):
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "tools": [{"functionDeclarations": TOOL_DECLARATIONS}],
            "generationConfig": {"temperature": 0.3, "maxOutputTokens": 900},
        }
        res = _http_post_json(url, {}, payload, jarvis_settings.JARVIS_REQUEST_TIMEOUT_SECONDS)
        usage = res.get("usageMetadata") or {}
        total_tokens += int(usage.get("totalTokenCount") or 0)

        candidates = res.get("candidates") or []
        if not candidates:
            raise HTTPException(status_code=502, detail="AI provider returned an empty response.")

        content_obj = candidates[0].get("content") or {}
        parts = content_obj.get("parts") or []
        fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]

        if not fn_calls:
            reply_text = "\n".join(p.get("text", "") for p in parts if "text" in p).strip()
            return {
                "reply": reply_text or "I could not generate a response. Please try rephrasing.",
                "tools_used": tools_called,
                "tokens_used": total_tokens,
                "provider": "gemini",
                "model": model,
                "pending_action": pending_action,
            }

        contents.append({"role": "model", "parts": parts})
        fn_response_parts = []
        for fc in fn_calls:
            fn_name = fc.get("name", "")
            fn_args = fc.get("args") or {}
            tools_called.append(fn_name)
            result = execute_tool(fn_name, fn_args, auth_header, user)
            if isinstance(result, dict) and result.get("pending_action"):
                pending_action = result["pending_action"]
            fn_response_parts.append({
                "functionResponse": {
                    "name": fn_name,
                    "response": {"result": result},
                }
            })
        contents.append({"role": "user", "parts": fn_response_parts})

    return {
        "reply": "I gathered your Workmate data, but the response exceeded the tool-call limit. Please ask a more specific question.",
        "tools_used": tools_called,
        "tokens_used": total_tokens,
        "provider": "gemini",
        "model": model,
    }


def _run_openai_compatible(system_prompt: str, history: list[dict[str, str]], user_message: str, auth_header: str, user: dict[str, Any]) -> dict[str, Any]:
    api_key = jarvis_settings.JARVIS_AI_API_KEY
    model = jarvis_settings.JARVIS_AI_MODEL or "gpt-4o-mini"
    base = (jarvis_settings.JARVIS_AI_BASE_URL or "https://api.openai.com/v1").rstrip("/")
    url = f"{base}/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}"}

    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for msg in history:
        messages.append({
            "role": "assistant" if msg.get("role") == "assistant" else "user",
            "content": msg.get("content", ""),
        })
    messages.append({"role": "user", "content": user_message})

    tools = [{"type": "function", "function": t} for t in TOOL_DECLARATIONS]
    tools_called = []
    total_tokens = 0
    pending_action = None

    for _ in range(4):
        payload = {
            "model": model,
            "messages": messages,
            "tools": tools,
            "temperature": 0.3,
            "max_tokens": 900,
        }
        res = _http_post_json(url, headers, payload, jarvis_settings.JARVIS_REQUEST_TIMEOUT_SECONDS)
        usage = res.get("usage") or {}
        total_tokens += int(usage.get("total_tokens") or 0)

        choice = (res.get("choices") or [{}])[0]
        msg_obj = choice.get("message") or {}
        tool_calls = msg_obj.get("tool_calls") or []

        if not tool_calls:
            return {
                "reply": (msg_obj.get("content") or "").strip() or "I could not generate a response.",
                "tools_used": tools_called,
                "tokens_used": total_tokens,
                "provider": "openai",
                "model": model,
                "pending_action": pending_action,
            }

        messages.append(msg_obj)
        for tc in tool_calls:
            fn = tc.get("function") or {}
            fn_name = fn.get("name", "")
            try:
                fn_args = json.loads(fn.get("arguments") or "{}")
            except Exception:
                fn_args = {}
            tools_called.append(fn_name)
            result = execute_tool(fn_name, fn_args, auth_header, user)
            if isinstance(result, dict) and result.get("pending_action"):
                pending_action = result["pending_action"]
            messages.append({
                "role": "tool",
                "tool_call_id": tc.get("id", fn_name),
                "content": json.dumps(result),
            })

    return {
        "reply": "I gathered your Workmate data, but the response exceeded the tool-call limit.",
        "tools_used": tools_called,
        "tokens_used": total_tokens,
        "provider": "openai",
        "model": model,
    }


def generate_jarvis_reply(
    system_prompt: str,
    history: list[dict[str, str]],
    user_message: str,
    auth_header: str,
    user: dict[str, Any],
) -> dict[str, Any]:
    if not jarvis_settings.JARVIS_AI_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="JARVIS AI provider key (JARVIS_AI_API_KEY) is not configured in jarvis-service/.env.",
        )

    provider = (jarvis_settings.JARVIS_AI_PROVIDER or "gemini").strip().lower()
    if provider == "gemini":
        return _run_gemini(system_prompt, history, user_message, auth_header, user)
    if provider in ("openai", "groq", "openrouter", "openai_compatible"):
        return _run_openai_compatible(system_prompt, history, user_message, auth_header, user)
    raise HTTPException(status_code=400, detail=f"Unsupported JARVIS_AI_PROVIDER: {provider}")
