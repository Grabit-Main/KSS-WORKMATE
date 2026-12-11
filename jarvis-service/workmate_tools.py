"""
Read-Only Workmate API Client & Tool Executor for JARVIS 2.0
Forwards the authenticated user's own Bearer JWT to existing Workmate endpoints.
Never bypasses Workmate RBAC and never performs write operations in M2.
"""
import hashlib
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any
from fastapi import HTTPException, status
from config import jarvis_settings

_CACHE_LOCK = threading.Lock()
_GET_CACHE: dict[tuple[str, str, str], tuple[float, Any]] = {}
_GET_CACHE_TTL_SECONDS = 60


def _token_key(auth_header: str) -> str:
    return hashlib.sha256((auth_header or "").encode("utf-8")).hexdigest()


def invalidate_workmate_cache(auth_header: str) -> None:
    tkey = _token_key(auth_header)
    with _CACHE_LOCK:
        stale = [k for k in _GET_CACHE if k[0] == tkey]
        for k in stale:
            _GET_CACHE.pop(k, None)


def _workmate_get(path: str, auth_header: str, params: dict[str, Any] | None = None) -> Any:
    base = jarvis_settings.workmate_api_base
    url = f"{base}{path}"
    qs = ""
    if params:
        clean_params = {k: v for k, v in params.items() if v is not None and v != ""}
        if clean_params:
            qs = urllib.parse.urlencode(clean_params)
            url = f"{url}?{qs}"

    cache_key = (_token_key(auth_header), path, qs)
    now = time.monotonic()
    with _CACHE_LOCK:
        cached = _GET_CACHE.get(cache_key)
        if cached and (now - cached[0]) < _GET_CACHE_TTL_SECONDS:
            return cached[1]

    req = urllib.request.Request(
        url,
        headers={
            "Authorization": auth_header,
            "Accept": "application/json",
            "User-Agent": "KSS-Workmate-JARVIS/2.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            with _CACHE_LOCK:
                _GET_CACHE[cache_key] = (time.monotonic(), data)
            return data
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired Workmate session.")
        if exc.code == 403:
            return {"error": "Access denied by Workmate authorization rules.", "status_code": 403}
        return {"error": f"Workmate API returned HTTP {exc.code}.", "status_code": exc.code}
    except Exception as exc:
        return {"error": f"Could not reach Workmate API: {exc}"}


def verify_workmate_user(auth_header: str) -> dict[str, Any]:
    if not auth_header or not auth_header.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Workmate Bearer token.")
    user = _workmate_get("/auth/me", auth_header)
    if isinstance(user, dict) and user.get("error"):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Workmate verification error: {user['error']} (Check WORKMATE_API_BASE_URL in JARVIS Render env).",
        )
    if not isinstance(user, dict) or not user.get("id"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unable to verify Workmate user.")
    return user


def _summarize_task(t: dict[str, Any]) -> dict[str, Any]:
    assignee = t.get("assignee") or {}
    assignee_name = f"{assignee.get('first_name', '')} {assignee.get('last_name', '')}".strip() or None
    return {
        "id": t.get("id"),
        "title": t.get("title"),
        "status": t.get("status"),
        "priority": t.get("priority"),
        "deadline": t.get("deadline"),
        "scheduled_date": t.get("scheduled_date"),
        "deadline_exceeded": bool(t.get("deadline_exceeded")),
        "project_id": t.get("project_id"),
        "assigned_to": t.get("assigned_to"),
        "assignee_name": assignee_name,
        "updated_at": t.get("updated_at"),
    }


def _is_completed(status_val: str | None) -> bool:
    return (status_val or "").lower() in ("completed", "confirmed")


def _is_overdue(t: dict[str, Any], now_utc: datetime, today_str: str) -> bool:
    if _is_completed(t.get("status")):
        return False
    if t.get("deadline_exceeded"):
        return True
    dl = t.get("deadline")
    if not dl:
        return False
    try:
        dt = datetime.fromisoformat(str(dl).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.date().isoformat() < today_str or (dt < now_utc and dt.date().isoformat() != today_str)
    except Exception:
        return False


def _is_due_today(t: dict[str, Any], today_str: str) -> bool:
    if _is_completed(t.get("status")):
        return False
    dl = t.get("deadline")
    if dl and str(dl).startswith(today_str):
        return True
    sd = t.get("scheduled_date")
    if sd and (today_str in str(sd)):
        return True
    return False


TOOL_DECLARATIONS = [
    {
        "name": "get_my_tasks",
        "description": "Retrieve tasks visible to the authenticated user from Workmate /api/tasks. Supports optional filtering by status (pending, in_progress, completed, blocked, overdue, due_today), priority, or search text.",
        "parameters": {
            "type": "object",
            "properties": {
                "filter_type": {
                    "type": "string",
                    "description": "Optional filter: all | active | pending | in_progress | completed | blocked | overdue | due_today",
                },
                "search": {"type": "string", "description": "Optional keyword to match in task title"},
                "limit": {"type": "integer", "description": "Max tasks to return in list (default 15, max 30)"},
            },
        },
    },
    {
        "name": "get_my_projects",
        "description": "Retrieve projects visible to the authenticated user from Workmate /api/projects, including status (active, completed, blocked) and assigned teams.",
        "parameters": {
            "type": "object",
            "properties": {
                "status": {"type": "string", "description": "Optional status filter: active | completed | blocked"},
                "search": {"type": "string", "description": "Optional project name search"},
            },
        },
    },
    {
        "name": "get_work_summary",
        "description": "Retrieve role-scoped project and task aggregate counts and completion rate from Workmate /api/history/summary.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_recent_activity",
        "description": "Retrieve recent task and project activity logs from Workmate /api/history/activity.",
        "parameters": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "description": "Max activity entries (default 10)"},
            },
        },
    },
    {
        "name": "get_team_member_tasks",
        "description": "Retrieve tasks for a specific team member by name (only permitted for TL, PM, CTO, CEO). Returns access denied for TM role.",
        "parameters": {
            "type": "object",
            "properties": {
                "member_name": {"type": "string", "description": "Name or partial name of the employee"},
            },
            "required": ["member_name"],
        },
    },
    {
        "name": "get_my_teams",
        "description": "Retrieve teams and team memberships visible to the authenticated user from Workmate /api/teams.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_team_overview",
        "description": "Retrieve team workload breakdown: pending, in-progress, completed, and overdue task counts per team member (for TL, PM, CTO, CEO).",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_project_details",
        "description": "Retrieve details, progress percentage, task list, and overdue tasks for a specific project by name.",
        "parameters": {
            "type": "object",
            "properties": {
                "project_name": {"type": "string", "description": "Name or partial name of the project"},
            },
            "required": ["project_name"],
        },
    },
    {
        "name": "prepare_workmate_action",
        "description": "Validate and prepare a Workmate write operation for user confirmation (create_task, reassign_task, update_task_priority, update_task_status, create_project, send_reminder). NEVER executes immediately; returns either needs_clarification or pending_confirmation preview.",
        "parameters": {
            "type": "object",
            "properties": {
                "action_type": {
                    "type": "string",
                    "description": "create_task | reassign_task | update_task_priority | update_task_status | create_project | send_reminder",
                },
                "title": {"type": "string", "description": "Task title (for create_task)"},
                "description": {"type": "string", "description": "Task description (for create_task)"},
                "assignee_name": {"type": "string", "description": "Employee name or email (for create_task or reassign_task)"},
                "priority": {"type": "string", "description": "Priority: low | normal | high | urgent"},
                "deadline": {"type": "string", "description": "Optional deadline in YYYY-MM-DD or ISO format"},
                "project_name": {"type": "string", "description": "Project name (for create_task)"},
                "task_query": {"type": "string", "description": "Task title or ID (for reassign_task, update_task_priority, update_task_status, send_reminder)"},
                "status": {"type": "string", "description": "Target status: pending/not_started | in_progress | completed | blocked"},
                "reason": {"type": "string", "description": "Optional reason for reassignment"},
                "name": {"type": "string", "description": "Project name (for create_project)"},
                "aim": {"type": "string", "description": "Project aim/objective (for create_project)"},
                "recipient_name": {"type": "string", "description": "Employee name for direct reminder (for send_reminder)"},
                "channel_name": {"type": "string", "description": "Team channel name for team reminder (for send_reminder, e.g. general)"},
                "message": {"type": "string", "description": "Reminder message content (for send_reminder)"},
            },
            "required": ["action_type"],
        },
    },
]


def execute_tool(name: str, args: dict[str, Any], auth_header: str, user: dict[str, Any]) -> dict[str, Any]:
    role = (user.get("role") or "TM").upper()
    user_id = str(user.get("id"))
    now_utc = datetime.now(timezone.utc)
    today_str = now_utc.date().isoformat()

    if name == "get_my_tasks":
        raw = _workmate_get("/tasks", auth_header)
        if isinstance(raw, dict) and raw.get("error"):
            return raw
        if not isinstance(raw, list):
            return {"error": "Unexpected response from /api/tasks"}

        # For TM, restrict strictly to own tasks if backend returned assigned_by items too
        tasks = raw if role != "TM" else [t for t in raw if str(t.get("assigned_to")) == user_id]

        counts = {
            "total": len(tasks),
            "completed": sum(1 for t in tasks if _is_completed(t.get("status"))),
            "in_progress": sum(1 for t in tasks if (t.get("status") or "").lower() in ("in_progress", "started")),
            "pending": sum(1 for t in tasks if (t.get("status") or "").lower() in ("pending", "accepted", "not_started")),
            "blocked": sum(1 for t in tasks if (t.get("status") or "").lower() == "blocked"),
            "overdue": sum(1 for t in tasks if _is_overdue(t, now_utc, today_str)),
            "due_today": sum(1 for t in tasks if _is_due_today(t, today_str)),
        }

        ftype = (args.get("filter_type") or "all").lower()
        filtered = tasks
        if ftype == "active":
            filtered = [t for t in tasks if not _is_completed(t.get("status"))]
        elif ftype == "completed":
            filtered = [t for t in tasks if _is_completed(t.get("status"))]
        elif ftype == "pending":
            filtered = [t for t in tasks if (t.get("status") or "").lower() in ("pending", "accepted", "not_started")]
        elif ftype == "in_progress":
            filtered = [t for t in tasks if (t.get("status") or "").lower() in ("in_progress", "started")]
        elif ftype == "blocked":
            filtered = [t for t in tasks if (t.get("status") or "").lower() == "blocked"]
        elif ftype == "overdue":
            filtered = [t for t in tasks if _is_overdue(t, now_utc, today_str)]
        elif ftype == "due_today":
            filtered = [t for t in tasks if _is_due_today(t, today_str)]

        search = (args.get("search") or "").strip().lower()
        if search:
            filtered = [t for t in filtered if search in (t.get("title") or "").lower()]

        limit = min(max(int(args.get("limit") or 15), 1), 30)
        return {
            "source": "/api/tasks",
            "counts": counts,
            "filtered_count": len(filtered),
            "tasks": [_summarize_task(t) for t in filtered[:limit]],
        }

    if name == "get_my_projects":
        raw = _workmate_get("/projects", auth_header)
        if isinstance(raw, dict) and raw.get("error"):
            return raw
        if not isinstance(raw, list):
            return {"error": "Unexpected response from /api/projects"}

        status_filter = (args.get("status") or "").strip().lower()
        search = (args.get("search") or "").strip().lower()
        filtered = raw
        if status_filter:
            filtered = [p for p in filtered if (p.get("status") or "").lower() == status_filter]
        if search:
            filtered = [p for p in filtered if search in (p.get("name") or "").lower()]

        return {
            "source": "/api/projects",
            "total": len(raw),
            "filtered_count": len(filtered),
            "projects": [
                {
                    "id": p.get("id"),
                    "name": p.get("name"),
                    "status": p.get("status"),
                    "aim": p.get("aim"),
                    "deadline": p.get("deadline"),
                    "teams": [tm.get("name") for tm in (p.get("teams") or [])],
                }
                for p in filtered[:25]
            ],
        }

    if name == "get_work_summary":
        return _workmate_get("/history/summary", auth_header)

    if name == "get_recent_activity":
        raw = _workmate_get("/history/activity", auth_header)
        if isinstance(raw, dict) and raw.get("error"):
            return raw
        limit = min(max(int(args.get("limit") or 10), 1), 25)
        if isinstance(raw, list):
            return {"source": "/api/history/activity", "activities": raw[:limit]}
        return raw

    if name == "get_my_teams":
        raw = _workmate_get("/teams", auth_header)
        if isinstance(raw, dict) and raw.get("error"):
            return raw
        if not isinstance(raw, list):
            return {"error": "Unexpected response from /api/teams"}
        return {
            "source": "/api/teams",
            "teams": [
                {
                    "id": tm.get("id"),
                    "name": tm.get("name"),
                    "members": [
                        {
                            "user_id": m.get("user_id"),
                            "is_lead": m.get("is_lead"),
                            "name": f"{(m.get('user') or {}).get('first_name', '')} {(m.get('user') or {}).get('last_name', '')}".strip(),
                        }
                        for m in (tm.get("memberships") or [])
                    ],
                }
                for tm in raw
            ],
        }

    if name == "get_team_member_tasks":
        if role not in ("CEO", "CTO", "PM", "TL"):
            return {
                "error": "Authorization denied: Only Team Leads, Project Managers, CTO, or CEO can view another team member's tasks.",
                "status_code": 403,
            }
        member_query = (args.get("member_name") or "").strip().lower()
        if not member_query:
            return {"error": "Please specify the team member's name."}

        tasks = _workmate_get("/tasks", auth_header)
        if isinstance(tasks, dict) and tasks.get("error"):
            return tasks
        if not isinstance(tasks, list):
            return {"error": "Could not retrieve tasks."}

        matched = []
        for t in tasks:
            assignee = t.get("assignee") or {}
            full_name = f"{assignee.get('first_name', '')} {assignee.get('last_name', '')}".strip().lower()
            if member_query in full_name:
                matched.append(t)

        return {
            "source": "/api/tasks",
            "member_query": args.get("member_name"),
            "task_count": len(matched),
            "pending_count": sum(1 for t in matched if not _is_completed(t.get("status"))),
            "overdue_count": sum(1 for t in matched if _is_overdue(t, now_utc, today_str)),
            "tasks": [_summarize_task(t) for t in matched[:20]],
        }

    if name == "get_team_overview":
        if role not in ("CEO", "CTO", "PM", "TL"):
            return {
                "error": "Authorization denied: Only Team Leads, Project Managers, CTO, or CEO can view team overview.",
                "status_code": 403,
            }
        tasks = _workmate_get("/tasks", auth_header)
        if isinstance(tasks, dict) and tasks.get("error"):
            return tasks
        if not isinstance(tasks, list):
            return {"error": "Could not retrieve tasks."}

        by_member: dict[str, dict[str, Any]] = {}
        for t in tasks:
            assignee = t.get("assignee") or {}
            aid = str(t.get("assigned_to") or "unknown")
            aname = f"{assignee.get('first_name', '')} {assignee.get('last_name', '')}".strip() or "Unknown"
            entry = by_member.setdefault(aid, {
                "name": aname,
                "total": 0,
                "pending": 0,
                "in_progress": 0,
                "completed": 0,
                "overdue": 0,
            })
            entry["total"] += 1
            st = (t.get("status") or "").lower()
            if _is_completed(st):
                entry["completed"] += 1
            elif st in ("in_progress", "started"):
                entry["in_progress"] += 1
            else:
                entry["pending"] += 1
            if _is_overdue(t, now_utc, today_str):
                entry["overdue"] += 1

        return {
            "source": "/api/tasks",
            "total_tasks": len(tasks),
            "members": list(by_member.values())[:25],
        }

    if name == "get_project_details":
        p_query = (args.get("project_name") or "").strip().lower()
        if not p_query:
            return {"error": "Please provide a project name."}
        projects = _workmate_get("/projects", auth_header)
        if isinstance(projects, dict) and projects.get("error"):
            return projects
        if not isinstance(projects, list):
            return {"error": "Could not retrieve projects."}

        matches = [p for p in projects if p_query in (p.get("name") or "").lower()]
        if not matches:
            return {"error": f"No project matching '{args.get('project_name')}' found."}
        if len(matches) > 1:
            exact = [p for p in matches if (p.get("name") or "").strip().lower() == p_query]
            if len(exact) == 1:
                matches = exact
            else:
                return {"ambiguous": True, "candidates": [{"id": p.get("id"), "name": p.get("name")} for p in matches[:5]]}

        proj = matches[0]
        tasks = _workmate_get("/tasks", auth_header)
        proj_tasks = [t for t in (tasks if isinstance(tasks, list) else []) if str(t.get("project_id")) == str(proj.get("id"))]
        completed = sum(1 for t in proj_tasks if _is_completed(t.get("status")))
        overdue = [t for t in proj_tasks if _is_overdue(t, now_utc, today_str)]
        progress_pct = round((completed / len(proj_tasks)) * 100) if proj_tasks else 0

        return {
            "source": "/api/projects",
            "project": {
                "id": proj.get("id"),
                "name": proj.get("name"),
                "aim": proj.get("aim"),
                "status": proj.get("status"),
                "deadline": proj.get("deadline"),
            },
            "task_count": len(proj_tasks),
            "completed_count": completed,
            "overdue_count": len(overdue),
            "progress_percent": progress_pct,
            "tasks": [_summarize_task(t) for t in proj_tasks[:20]],
            "overdue_tasks": [_summarize_task(t) for t in overdue[:10]],
        }

    if name == "prepare_workmate_action":
        from action_engine import prepare_action
        action_type = (args.get("action_type") or "").strip()
        return prepare_action(action_type, args, user, auth_header)

    return {"error": f"Unknown tool: {name}"}
