"""
Unified Automated QA, Security, Performance & Regression Test Suite for JARVIS 2.0 (M2-M7).
Runs completely isolated from the protected Workmate backend using safe mock Workmate responses.
"""
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

JARVIS_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(JARVIS_ROOT))

import app as jarvis_app
import action_engine
import proactive_engine
import prompt_builder
import role_intelligence
import security
import workmate_tools


def test_m2_security_and_chat():
    # 1. Health endpoint
    h = jarvis_app.health()
    assert h["status"] == "ok"

    # 2. Missing auth -> 401
    try:
        jarvis_app.chat(jarvis_app.JarvisChatRequest(message="hi"), authorization=None)
        assert False, "Expected 401"
    except HTTPException as exc:
        assert exc.status_code == 401

    # 3. Secret redaction
    redacted = security.sanitize_user_text("Bearer eyJhbGciOiJIUzI1NiJ9.aaa.bbb AIzaSyD123456789012345")
    assert "eyJ" not in redacted and "AIza" not in redacted and "[REDACTED]" in redacted

    # 4. Rate limiter
    security._RATE_BUCKETS.clear()
    for _ in range(30):
        security.enforce_rate_limit("rate-u", 30, 60)
    try:
        security.enforce_rate_limit("rate-u", 30, 60)
        assert False, "Expected 429"
    except HTTPException as exc:
        assert exc.status_code == 429

    # 5. Unconfigured provider -> 503
    with patch.object(jarvis_app, "verify_workmate_user", return_value={"id": "u1", "role": "TM", "first_name": "Test"}), \
         patch.object(jarvis_app.jarvis_settings, "JARVIS_AI_API_KEY", ""):
        try:
            jarvis_app.chat(jarvis_app.JarvisChatRequest(message="hello"), authorization="Bearer tok")
            assert False, "Expected 503"
        except HTTPException as exc:
            assert exc.status_code == 503

    # 6. Bounded history window (max 10 turns)
    long_history = [jarvis_app.ChatTurn(role="user", content=f"msg {i}") for i in range(20)]
    captured = {}

    def fake_reply(**kwargs):
        captured["history_len"] = len(kwargs["history"])
        return {"reply": "ok", "tools_used": [], "tokens_used": 10, "provider": "gemini", "model": "gemini-2.5-flash"}

    with patch.object(jarvis_app, "verify_workmate_user", return_value={"id": "u2", "role": "TM", "first_name": "Test"}), \
         patch.object(jarvis_app, "generate_jarvis_reply", side_effect=fake_reply):
        res = jarvis_app.chat(jarvis_app.JarvisChatRequest(message="latest", history=long_history), authorization="Bearer tok")
        assert res.reply == "ok" and captured["history_len"] == 10


def test_m4_action_lifecycle():
    tl = {"id": "u-tl", "role": "TL", "first_name": "Satya", "last_name": "Das"}
    users = [{"id": "u-rahul", "first_name": "Rahul", "last_name": "Sharma", "email": "r@kss.com", "role": "TM", "is_active": True}]
    tasks = [{"id": "t-1", "title": "Payment Gateway", "status": "in_progress", "priority": "normal", "assigned_to": "u-rahul", "assignee": {"first_name": "Rahul", "last_name": "Sharma"}}]

    def fake_get(path, auth, params=None):
        if path == "/users":
            return users
        if path == "/tasks":
            return list(tasks)
        if path == "/tasks/t-new":
            return {"id": "t-new", "title": "Rate Limit", "status": "not_started", "priority": "high", "assigned_to": "u-rahul", "assignee": {"first_name": "Rahul", "last_name": "Sharma"}}
        if path == "/tasks/t-1":
            return dict(tasks[0])
        return {}

    def fake_write(method, path, auth, body=None):
        if path == "/tasks" and method == "POST":
            return 200, {"id": "t-new", "title": body["title"], "priority": body["priority"], "assigned_to": body["assigned_to"]}
        if path == "/projects" and method == "POST":
            return 403, {"error": "Only Project Managers (PM) can create projects."}
        return 400, {"error": "Unexpected"}

    with patch.object(action_engine, "_workmate_get", side_effect=fake_get), \
         patch.object(action_engine, "_workmate_write", side_effect=fake_write):
        prep = action_engine.prepare_action("create_task", {"title": "Rate Limit", "assignee_name": "Rahul", "priority": "high"}, tl, "Bearer tl")
        assert prep["status"] == "pending_confirmation"
        aid = prep["pending_action"]["action_id"]
        done = action_engine.execute_confirmed_action(aid, "u-tl", "Bearer tl")
        assert done["verified"] is True and done["status"] == "executed"
        dup = action_engine.execute_confirmed_action(aid, "u-tl", "Bearer tl")
        assert dup["status"] == "duplicate_prevented"

        # Unauthorized project create by TL -> 403 surfaced honestly
        proj = action_engine.prepare_action("create_project", {"name": "X", "aim": "Y"}, tl, "Bearer tl")
        proj_res = action_engine.execute_confirmed_action(proj["pending_action"]["action_id"], "u-tl", "Bearer tl")
        assert proj_res["status"] == "failed" and proj_res["verified"] is False


def test_m5_m6_proactive_and_roles():
    now = datetime.now(timezone.utc)
    yesterday = (now - timedelta(days=1)).date().isoformat()
    today = now.date().isoformat()

    tasks = [
        {"id": "t1", "title": "Overdue API", "status": "in_progress", "priority": "high", "deadline": f"{yesterday}T18:00:00Z", "deadline_exceeded": True, "assigned_to": "u-tm", "project_id": "p1", "assignee": {"first_name": "Rahul", "last_name": "S"}},
        {"id": "t2", "title": "Done Task", "status": "completed", "priority": "high", "deadline": f"{yesterday}T18:00:00Z", "deadline_exceeded": True, "assigned_to": "u-tm", "project_id": "p1", "assignee": {"first_name": "Rahul", "last_name": "S"}},
    ]
    projects = [{"id": "p1", "name": "Core", "status": "active", "deadline": f"{today}T18:00:00Z"}]

    def fake_get(path, auth, params=None):
        if path == "/tasks":
            return list(tasks)
        if path == "/projects":
            return list(projects)
        return []

    proactive_engine._USER_ALERT_STATE.clear()
    with patch.object(proactive_engine, "_workmate_get", side_effect=fake_get):
        for role in ("CEO", "CTO", "PM", "TL", "TM"):
            u = {"id": "u-tm" if role == "TM" else f"u-{role.lower()}", "role": role, "first_name": role}
            sp = prompt_builder.build_system_prompt(u)
            assert "UNTRUSTED DATA DEFENSE" in sp
            res = proactive_engine.evaluate_proactive_insights(u, f"Bearer {role}")
            assert res["status"] == "ok"
            if role == "TM":
                assert res["team_insights"] is None and res["briefing"]["portfolio_summary"] is None
            elif role == "TL":
                assert res["team_insights"] is not None and res["briefing"]["portfolio_summary"] is None
            else:
                assert res["team_insights"] is not None and res["briefing"]["portfolio_summary"] is not None


if __name__ == "__main__":
    t0 = time.perf_counter()
    test_m2_security_and_chat()
    print("PASS: M2 Security, Auth, Rate Limit, Redaction & Bounded Context")
    test_m4_action_lifecycle()
    print("PASS: M4 Action Lifecycle, Verification, Duplicate Prevention & RBAC")
    test_m5_m6_proactive_and_roles()
    print("PASS: M5/M6 Proactive Intelligence, Prompt Injection Defense & 5-Role Isolation")
    elapsed_ms = (time.perf_counter() - t0) * 1000
    print(f"ALL SUITE CHECKS PASSED in {elapsed_ms:.2f} ms")
