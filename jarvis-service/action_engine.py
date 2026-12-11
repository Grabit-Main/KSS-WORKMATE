"""
Isolated M4 Action Execution Engine for JARVIS 2.0
Lifecycle: Understand -> Validate -> Collect Missing -> Resolve Entities -> Preview -> Confirm -> Execute -> Verify -> Respond
Never executes write operations without explicit user confirmation, and always enforces Workmate backend RBAC.
"""
import json
import re
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from config import jarvis_settings
from security import sanitize_user_text
from workmate_tools import _workmate_get, _summarize_task, invalidate_workmate_cache

ACTION_TTL_SECONDS = 300  # 5 minutes confirmation window

ALLOWED_ACTIONS = {
    "create_task",
    "reassign_task",
    "update_task_priority",
    "update_task_status",
    "create_project",
    "send_reminder",
}

PRIORITY_ALIASES = {
    "low": "low",
    "normal": "normal",
    "medium": "normal",
    "med": "normal",
    "default": "normal",
    "high": "high",
    "urgent": "urgent",
    "critical": "urgent",
}

STATUS_ALIASES = {
    "pending": "not_started",
    "not_started": "not_started",
    "not started": "not_started",
    "todo": "not_started",
    "reopen": "not_started",
    "in_progress": "in_progress",
    "in progress": "in_progress",
    "started": "in_progress",
    "start": "in_progress",
    "in_review": "in_review",
    "in review": "in_review",
    "completed": "completed",
    "complete": "completed",
    "done": "completed",
    "finished": "completed",
    "confirmed": "confirmed",
    "confirm": "confirmed",
    "blocked": "blocked",
    "block": "blocked",
}

_PENDING_LOCK = threading.Lock()
_PENDING_ACTIONS: Dict[str, Dict[str, Any]] = {}


def _workmate_write(method: str, path: str, auth_header: str, body: Optional[dict] = None) -> Tuple[int, Any]:
    base = jarvis_settings.workmate_api_base
    url = f"{base}{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "Authorization": auth_header,
        "Accept": "application/json",
        "User-Agent": "KSS-Workmate-JARVIS/2.0",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            invalidate_workmate_cache(auth_header)
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw_err = ""
        try:
            raw_err = exc.read().decode("utf-8")
            parsed = json.loads(raw_err)
            detail = parsed.get("detail") or parsed.get("message") or raw_err
        except Exception:
            detail = raw_err or f"HTTP {exc.code}"
        return exc.code, {"error": detail, "status_code": exc.code}
    except Exception as exc:
        return 502, {"error": f"Could not reach Workmate API: {exc}", "status_code": 502}


def normalize_priority(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    return PRIORITY_ALIASES.get(raw.strip().lower())


def normalize_status(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    return STATUS_ALIASES.get(raw.strip().lower())


def normalize_deadline(raw: Optional[str]) -> Optional[str]:
    if not raw or not str(raw).strip():
        return None
    text = str(raw).strip()
    # Accept YYYY-MM-DD or full ISO datetime
    if re.match(r"^\d{4}-\d{2}-\d{2}$", text):
        return f"{text}T18:00:00"
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return dt.isoformat()
    except Exception:
        return None


def _cleanup_expired_actions() -> None:
    now = time.time()
    stale = [k for k, v in _PENDING_ACTIONS.items() if now - v["created_at"] > ACTION_TTL_SECONDS * 2]
    for k in stale:
        _PENDING_ACTIONS.pop(k, None)


def _clean_opt(val: Any, max_length: int = 160) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    if not s:
        return ""
    return sanitize_user_text(s, max_length=max_length).strip()


def resolve_employee(query: str, auth_header: str) -> Dict[str, Any]:
    q = _clean_opt(query, max_length=120).lower()
    if not q:
        return {"status": "missing", "candidates": []}

    users = _workmate_get("/users", auth_header)
    if not isinstance(users, list):
        return {"status": "error", "error": users.get("error", "Unable to fetch users."), "candidates": []}

    exact_matches = []
    partial_matches = []
    for u in users:
        if not u.get("is_active", True):
            continue
        first = (u.get("first_name") or "").strip()
        last = (u.get("last_name") or "").strip()
        full = f"{first} {last}".strip()
        email = (u.get("email") or "").strip().lower()
        role = u.get("role") or ""
        candidate = {"id": str(u["id"]), "name": full or email, "email": email, "role": role}

        if q == full.lower() or q == first.lower() or q == email:
            exact_matches.append(candidate)
        elif q in full.lower() or q in email:
            partial_matches.append(candidate)

    matches = exact_matches if exact_matches else partial_matches
    if len(matches) == 1:
        return {"status": "resolved", "match": matches[0], "candidates": matches}
    if len(matches) > 1:
        return {"status": "ambiguous", "candidates": matches[:5]}
    return {"status": "not_found", "candidates": []}


def resolve_task(query: str, auth_header: str, assignee_id: Optional[str] = None) -> Dict[str, Any]:
    q = _clean_opt(query, max_length=200).lower()
    if not q:
        return {"status": "missing", "candidates": []}

    tasks = _workmate_get("/tasks", auth_header)
    if not isinstance(tasks, list):
        return {"status": "error", "error": tasks.get("error", "Unable to fetch tasks."), "candidates": []}

    # Direct UUID match
    for t in tasks:
        if str(t.get("id", "")).lower() == q:
            return {"status": "resolved", "match": _summarize_task(t), "candidates": [_summarize_task(t)]}

    exact_matches = []
    partial_matches = []
    for t in tasks:
        if assignee_id and str(t.get("assigned_to")) != str(assignee_id):
            continue
        title = (t.get("title") or "").strip().lower()
        summary = _summarize_task(t)
        if q == title:
            exact_matches.append(summary)
        elif q in title:
            partial_matches.append(summary)

    matches = exact_matches if exact_matches else partial_matches
    if len(matches) == 1:
        return {"status": "resolved", "match": matches[0], "candidates": matches}
    if len(matches) > 1:
        return {"status": "ambiguous", "candidates": matches[:5]}
    return {"status": "not_found", "candidates": []}


def resolve_project(query: str, auth_header: str) -> Dict[str, Any]:
    q = _clean_opt(query, max_length=160).lower()
    if not q:
        return {"status": "missing", "candidates": []}

    projects = _workmate_get("/projects", auth_header)
    if not isinstance(projects, list):
        return {"status": "error", "error": projects.get("error", "Unable to fetch projects."), "candidates": []}

    exact_matches = []
    partial_matches = []
    for p in projects:
        name = (p.get("name") or "").strip()
        cand = {"id": str(p["id"]), "name": name, "status": p.get("status")}
        if q == name.lower() or q == str(p["id"]).lower():
            exact_matches.append(cand)
        elif q in name.lower():
            partial_matches.append(cand)

    matches = exact_matches if exact_matches else partial_matches
    if len(matches) == 1:
        return {"status": "resolved", "match": matches[0], "candidates": matches}
    if len(matches) > 1:
        return {"status": "ambiguous", "candidates": matches[:5]}
    return {"status": "not_found", "candidates": []}


def prepare_action(
    action_type: str,
    params: Dict[str, Any],
    user: Dict[str, Any],
    auth_header: str,
    conversation_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Validate, resolve entities, and create a short-lived pending confirmation preview.
    Never executes any write operation.
    """
    if action_type not in ALLOWED_ACTIONS:
        return {"status": "rejected", "error": f"Unsupported action type: {action_type}"}

    user_id = str(user["id"])
    preview_fields: List[Dict[str, str]] = []
    payload: Dict[str, Any] = {}
    action_label = ""

    if action_type == "create_task":
        title = _clean_opt(params.get("title"), max_length=160)
        description = _clean_opt(params.get("description") or title, max_length=800)
        assignee_query = _clean_opt(params.get("assignee_name"), max_length=120)
        priority_raw = params.get("priority") or "normal"
        priority = normalize_priority(priority_raw) or "normal"
        deadline_iso = normalize_deadline(params.get("deadline"))
        project_query = _clean_opt(params.get("project_name"), max_length=120)

        missing = []
        if not title:
            missing.append("task title")
        if not assignee_query:
            missing.append("assigned employee")
        if missing:
            return {
                "status": "needs_clarification",
                "missing_fields": missing,
                "message": f"Missing required details: {', '.join(missing)}.",
            }

        emp_res = resolve_employee(assignee_query, auth_header)
        if emp_res["status"] != "resolved":
            return {
                "status": "needs_clarification",
                "reason": emp_res["status"],
                "candidates": emp_res.get("candidates", []),
                "message": f"Could not uniquely resolve employee '{assignee_query}'.",
            }
        emp = emp_res["match"]

        project_id = None
        project_name = None
        if project_query:
            proj_res = resolve_project(project_query, auth_header)
            if proj_res["status"] != "resolved":
                return {
                    "status": "needs_clarification",
                    "reason": proj_res["status"],
                    "candidates": proj_res.get("candidates", []),
                    "message": f"Could not uniquely resolve project '{project_query}'.",
                }
            project_id = proj_res["match"]["id"]
            project_name = proj_res["match"]["name"]

        action_label = "Create Task"
        payload = {
            "title": title,
            "description": description or title,
            "assigned_to": emp["id"],
            "priority": priority,
            "deadline": deadline_iso,
            "project_id": project_id,
        }
        preview_fields = [
            {"label": "Title", "value": title},
            {"label": "Assigned To", "value": f"{emp['name']} ({emp['role']})"},
            {"label": "Priority", "value": priority.upper()},
        ]
        if deadline_iso:
            preview_fields.append({"label": "Deadline", "value": deadline_iso[:10]})
        if project_name:
            preview_fields.append({"label": "Project", "value": project_name})

    elif action_type == "reassign_task":
        task_query = _clean_opt(params.get("task_query"), max_length=200)
        assignee_query = _clean_opt(params.get("assignee_name"), max_length=120)
        reason = _clean_opt(params.get("reason"), max_length=240)

        if not task_query or not assignee_query:
            missing = []
            if not task_query:
                missing.append("task")
            if not assignee_query:
                missing.append("new assignee")
            return {"status": "needs_clarification", "missing_fields": missing, "message": f"Please specify: {', '.join(missing)}."}

        task_res = resolve_task(task_query, auth_header)
        if task_res["status"] != "resolved":
            return {
                "status": "needs_clarification",
                "reason": task_res["status"],
                "candidates": task_res.get("candidates", []),
                "message": f"Could not uniquely resolve task '{task_query}'.",
            }
        task = task_res["match"]

        emp_res = resolve_employee(assignee_query, auth_header)
        if emp_res["status"] != "resolved":
            return {
                "status": "needs_clarification",
                "reason": emp_res["status"],
                "candidates": emp_res.get("candidates", []),
                "message": f"Could not uniquely resolve employee '{assignee_query}'.",
            }
        emp = emp_res["match"]

        action_label = "Reassign Task"
        payload = {
            "task_id": task["id"],
            "task_title": task["title"],
            "assigned_to": emp["id"],
            "assignee_name": emp["name"],
            "reason": reason or None,
        }
        preview_fields = [
            {"label": "Task", "value": task["title"]},
            {"label": "Current Assignee", "value": task.get("assignee_name") or "Current assignee"},
            {"label": "New Assignee", "value": f"{emp['name']} ({emp['role']})"},
        ]

    elif action_type == "update_task_priority":
        task_query = _clean_opt(params.get("task_query"), max_length=200)
        new_priority = normalize_priority(params.get("priority"))
        if not task_query or not new_priority:
            return {
                "status": "needs_clarification",
                "message": "Please specify both the task and a valid priority (low, normal/medium, high, urgent).",
            }

        task_res = resolve_task(task_query, auth_header)
        if task_res["status"] != "resolved":
            return {
                "status": "needs_clarification",
                "reason": task_res["status"],
                "candidates": task_res.get("candidates", []),
                "message": f"Could not uniquely resolve task '{task_query}'.",
            }
        task = task_res["match"]

        action_label = "Update Task Priority"
        payload = {"task_id": task["id"], "task_title": task["title"], "priority": new_priority}
        preview_fields = [
            {"label": "Task", "value": task["title"]},
            {"label": "Current Priority", "value": str(task.get("priority") or "normal").upper()},
            {"label": "New Priority", "value": new_priority.upper()},
        ]

    elif action_type == "update_task_status":
        task_query = _clean_opt(params.get("task_query"), max_length=200)
        new_status = normalize_status(params.get("status"))
        if not task_query or not new_status:
            return {
                "status": "needs_clarification",
                "message": "Please specify both the task and target status (pending/not_started, in_progress, completed, blocked).",
            }

        task_res = resolve_task(task_query, auth_header)
        if task_res["status"] != "resolved":
            return {
                "status": "needs_clarification",
                "reason": task_res["status"],
                "candidates": task_res.get("candidates", []),
                "message": f"Could not uniquely resolve task '{task_query}'.",
            }
        task = task_res["match"]

        action_label = "Update Task Status"
        payload = {"task_id": task["id"], "task_title": task["title"], "status": new_status}
        preview_fields = [
            {"label": "Task", "value": task["title"]},
            {"label": "Current Status", "value": str(task.get("status") or "not_started")},
            {"label": "New Status", "value": new_status},
        ]

    elif action_type == "create_project":
        name = _clean_opt(params.get("name"), max_length=160)
        aim = _clean_opt(params.get("aim"), max_length=600)
        deadline_iso = normalize_deadline(params.get("deadline"))
        if not name or not aim:
            missing = []
            if not name:
                missing.append("project name")
            if not aim:
                missing.append("project aim/objective")
            return {"status": "needs_clarification", "missing_fields": missing, "message": f"Please provide: {', '.join(missing)}."}

        action_label = "Create Project"
        payload = {"name": name, "aim": aim, "deadline": deadline_iso}
        preview_fields = [
            {"label": "Project Name", "value": name},
            {"label": "Aim", "value": aim},
        ]
        if deadline_iso:
            preview_fields.append({"label": "Deadline", "value": deadline_iso[:10]})

    elif action_type == "send_reminder":
        content = _clean_opt(params.get("message"), max_length=500)
        recipient_query = _clean_opt(params.get("recipient_name"), max_length=120)
        task_query = _clean_opt(params.get("task_query"), max_length=200)
        channel_name = _clean_opt(params.get("channel_name"), max_length=80)

        if not content:
            return {"status": "needs_clarification", "missing_fields": ["reminder message"], "message": "What reminder message should I send?"}

        if task_query:
            task_res = resolve_task(task_query, auth_header)
            if task_res["status"] != "resolved":
                return {
                    "status": "needs_clarification",
                    "reason": task_res["status"],
                    "candidates": task_res.get("candidates", []),
                    "message": f"Could not uniquely resolve task '{task_query}'.",
                }
            task = task_res["match"]
            action_label = "Send Task Reminder"
            payload = {"mode": "task_chat", "task_id": task["id"], "task_title": task["title"], "content": content}
            preview_fields = [
                {"label": "Delivery", "value": f"Task Chat ({task['title']})"},
                {"label": "Message", "value": content},
            ]
        elif recipient_query:
            emp_res = resolve_employee(recipient_query, auth_header)
            if emp_res["status"] != "resolved":
                return {
                    "status": "needs_clarification",
                    "reason": emp_res["status"],
                    "candidates": emp_res.get("candidates", []),
                    "message": f"Could not uniquely resolve recipient '{recipient_query}'.",
                }
            emp = emp_res["match"]
            action_label = "Send Direct Reminder"
            payload = {"mode": "direct_chat", "user_id": emp["id"], "recipient_name": emp["name"], "content": content}
            preview_fields = [
                {"label": "Recipient", "value": f"{emp['name']} ({emp['role']})"},
                {"label": "Message", "value": content},
            ]
        else:
            target_channel = channel_name or "general"
            action_label = "Send Team Channel Reminder"
            payload = {"mode": "channel_chat", "channel_name": target_channel, "content": content}
            preview_fields = [
                {"label": "Channel", "value": f"#{target_channel}"},
                {"label": "Message", "value": content},
            ]

    action_id = f"act-{uuid.uuid4().hex[:12]}"
    created_at = time.time()
    record = {
        "action_id": action_id,
        "action_type": action_type,
        "action_label": action_label,
        "user_id": user_id,
        "conversation_id": conversation_id,
        "payload": payload,
        "preview_fields": preview_fields,
        "created_at": created_at,
        "expires_at": datetime.fromtimestamp(created_at + ACTION_TTL_SECONDS, tz=timezone.utc).isoformat(),
        "status": "pending",
        "result": None,
    }

    with _PENDING_LOCK:
        _cleanup_expired_actions()
        _PENDING_ACTIONS[action_id] = record

    return {
        "status": "pending_confirmation",
        "pending_action": {
            "action_id": action_id,
            "action_type": action_type,
            "action_label": action_label,
            "preview_fields": preview_fields,
            "expires_at": record["expires_at"],
        },
    }


def cancel_pending_action(action_id: str, user_id: str) -> Dict[str, Any]:
    with _PENDING_LOCK:
        rec = _PENDING_ACTIONS.get(action_id)
        if not rec or rec["user_id"] != user_id:
            return {"status": "not_found", "message": "No active pending action found to cancel."}
        if rec["status"] == "executed":
            return {"status": "already_executed", "message": "This action was already executed."}
        rec["status"] = "cancelled"
        return {"status": "cancelled", "action_id": action_id, "message": f"{rec['action_label']} cancelled."}


def execute_confirmed_action(action_id: str, user_id: str, auth_header: str) -> Dict[str, Any]:
    with _PENDING_LOCK:
        rec = _PENDING_ACTIONS.get(action_id)
        if not rec or rec["user_id"] != user_id:
            return {"status": "not_found", "verified": False, "message": "Action confirmation was not found or belongs to another user."}
        if rec["status"] == "cancelled":
            return {"status": "cancelled", "verified": False, "message": "This action was already cancelled."}
        if rec["status"] == "executing":
            return {"status": "in_progress", "verified": False, "message": "This action is already being executed."}
        if rec["status"] == "executed":
            return {
                "status": "duplicate_prevented",
                "verified": True,
                "message": "This action was already executed. Duplicate execution prevented.",
                "entity": rec.get("result"),
            }
        if time.time() - rec["created_at"] > ACTION_TTL_SECONDS:
            rec["status"] = "expired"
            return {"status": "expired", "verified": False, "message": "Confirmation expired (older than 5 minutes). Please ask JARVIS again."}
        rec["status"] = "executing"

    action_type = rec["action_type"]
    payload = rec["payload"]
    verified_entity: Any = None
    http_code = 500
    resp_data: Any = {}

    try:
        if action_type == "create_task":
            body = {k: v for k, v in payload.items() if v is not None}
            http_code, resp_data = _workmate_write("POST", "/tasks", auth_header, body)
            if 200 <= http_code < 300 and isinstance(resp_data, dict) and resp_data.get("id"):
                check = _workmate_get(f"/tasks/{resp_data['id']}", auth_header)
                verified_entity = _summarize_task(check) if isinstance(check, dict) and check.get("id") else None

        elif action_type == "reassign_task":
            task_id = payload["task_id"]
            http_code, resp_data = _workmate_write(
                "PUT",
                f"/tasks/{task_id}/reassign",
                auth_header,
                {"assigned_to": payload["assigned_to"], "reason": payload.get("reason")},
            )
            if 200 <= http_code < 300:
                check = _workmate_get(f"/tasks/{task_id}", auth_header)
                if isinstance(check, dict) and str(check.get("assigned_to")) == str(payload["assigned_to"]):
                    verified_entity = _summarize_task(check)

        elif action_type == "update_task_priority":
            task_id = payload["task_id"]
            http_code, resp_data = _workmate_write(
                "PUT",
                f"/tasks/{task_id}",
                auth_header,
                {"priority": payload["priority"]},
            )
            if 200 <= http_code < 300:
                check = _workmate_get(f"/tasks/{task_id}", auth_header)
                if isinstance(check, dict) and (check.get("priority") or "").lower() == payload["priority"]:
                    verified_entity = _summarize_task(check)

        elif action_type == "update_task_status":
            task_id = payload["task_id"]
            target_status = payload["status"]
            if target_status == "in_progress":
                http_code, resp_data = _workmate_write("PUT", f"/tasks/{task_id}/start", auth_header)
                if http_code == 400:
                    http_code, resp_data = _workmate_write("PUT", f"/tasks/{task_id}", auth_header, {"status": "in_progress"})
            elif target_status == "completed":
                http_code, resp_data = _workmate_write("PUT", f"/tasks/{task_id}/complete", auth_header)
                if http_code == 400:
                    http_code, resp_data = _workmate_write("PUT", f"/tasks/{task_id}", auth_header, {"status": "completed"})
            elif target_status == "confirmed":
                http_code, resp_data = _workmate_write("PUT", f"/tasks/{task_id}/confirm", auth_header)
            else:
                http_code, resp_data = _workmate_write("PUT", f"/tasks/{task_id}", auth_header, {"status": target_status})

            if 200 <= http_code < 300:
                check = _workmate_get(f"/tasks/{task_id}", auth_header)
                if isinstance(check, dict) and (check.get("status") or "").lower() == target_status:
                    verified_entity = _summarize_task(check)

        elif action_type == "create_project":
            body = {k: v for k, v in payload.items() if v is not None}
            http_code, resp_data = _workmate_write("POST", "/projects", auth_header, body)
            if 200 <= http_code < 300 and isinstance(resp_data, dict) and resp_data.get("id"):
                check = _workmate_get(f"/projects/{resp_data['id']}", auth_header)
                if isinstance(check, dict) and check.get("id"):
                    verified_entity = {"id": str(check["id"]), "name": check.get("name"), "status": check.get("status")}

        elif action_type == "send_reminder":
            mode = payload["mode"]
            if mode == "task_chat":
                http_code, resp_data = _workmate_write("POST", f"/tasks/{payload['task_id']}/chat", auth_header, {"content": payload["content"]})
            elif mode == "direct_chat":
                http_code, resp_data = _workmate_write("POST", f"/chat/direct/{payload['user_id']}", auth_header, {"content": payload["content"]})
            else:
                http_code, resp_data = _workmate_write("POST", f"/chat/channel/{payload['channel_name']}", auth_header, {"content": payload["content"]})

            if 200 <= http_code < 300 and isinstance(resp_data, dict) and resp_data.get("id"):
                verified_entity = {"id": str(resp_data["id"]), "created_at": resp_data.get("created_at")}

        if 200 <= http_code < 300 and verified_entity is not None:
            with _PENDING_LOCK:
                rec["status"] = "executed"
                rec["result"] = verified_entity
            return {
                "status": "executed",
                "verified": True,
                "action_label": rec["action_label"],
                "entity": verified_entity,
                "message": f"{rec['action_label']} completed and verified.",
            }

        err_msg = resp_data.get("error") if isinstance(resp_data, dict) else f"Workmate API returned HTTP {http_code}."
        if http_code == 403:
            err_msg = f"Permission denied by Workmate: {err_msg}"
        with _PENDING_LOCK:
            rec["status"] = "failed"
        return {
            "status": "failed",
            "verified": False,
            "http_status": http_code,
            "message": err_msg or "Action failed or could not be verified.",
        }
    except Exception as exc:
        with _PENDING_LOCK:
            rec["status"] = "failed"
        return {
            "status": "failed",
            "verified": False,
            "message": f"Execution error: {exc}",
        }
