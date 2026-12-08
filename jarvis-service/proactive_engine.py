"""
Isolated M5 Proactive Intelligence & Smart Work Management Engine for JARVIS 2.0.
Uses deterministic rules for deadlines, overdue detection, workload counts, and project risks.
Never invents tasks, permissions, or fake notifications, and never modifies Workmate backend.
"""
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from workmate_tools import _workmate_get, _summarize_task, _is_completed
from role_intelligence import get_role_profile

_ALERT_LOCK = threading.Lock()
# Per-user isolated alert state: { user_id: { dedupe_key: { "alert_id": ..., "read": bool, "dismissed": bool, "snoozed_until": float, "created_at": str } } }
_USER_ALERT_STATE: Dict[str, Dict[str, Dict[str, Any]]] = {}

_SCHEDULER_LOCK = threading.Lock()
_SCHEDULER_STATE: Dict[str, Any] = {
    "last_run_by_user": {},
    "running_users": set(),
    "total_runs": 0,
}

PRIORITY_RANK = {"urgent": 4, "high": 3, "normal": 2, "medium": 2, "low": 1}


def _parse_dt(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _local_now(tz_offset_minutes: int = 0) -> datetime:
    # JS getTimezoneOffset() returns (UTC - local) in minutes, e.g. -330 for IST (+05:30)
    delta = timedelta(minutes=-int(tz_offset_minutes or 0))
    return datetime.now(timezone.utc) + delta


def _get_or_register_alert(user_id: str, alert: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """
    Deduplicates alerts per user using stable dedupe_key and respects dismissed/snoozed state.
    Returns enriched alert dict or None if suppressed.
    """
    now_ts = time.time()
    dkey = alert["dedupe_key"]
    with _ALERT_LOCK:
        ustore = _USER_ALERT_STATE.setdefault(user_id, {})
        existing = ustore.get(dkey)
        if existing:
            if existing.get("dismissed"):
                return None
            if existing.get("snoozed_until", 0) > now_ts:
                return None
            alert["id"] = existing["alert_id"]
            alert["read"] = bool(existing.get("read", False))
            alert["created_at"] = existing["created_at"]
            return alert

        alert_id = f"pa-{abs(hash((user_id, dkey))) % 10**10}"
        created_iso = datetime.now(timezone.utc).isoformat()
        ustore[dkey] = {
            "alert_id": alert_id,
            "dedupe_key": dkey,
            "read": False,
            "dismissed": False,
            "snoozed_until": 0.0,
            "created_at": created_iso,
        }
        alert["id"] = alert_id
        alert["read"] = False
        alert["created_at"] = created_iso
        return alert


def update_alert_state(
    user_id: str,
    alert_id: str,
    action: str,
    snooze_minutes: int = 60,
) -> Dict[str, Any]:
    with _ALERT_LOCK:
        ustore = _USER_ALERT_STATE.get(user_id, {})
        target = None
        for rec in ustore.values():
            if rec["alert_id"] == alert_id:
                target = rec
                break
        if not target:
            return {"status": "not_found", "message": "Alert not found for this user."}

        if action == "read":
            target["read"] = True
        elif action == "dismiss":
            target["dismissed"] = True
            target["read"] = True
        elif action == "snooze":
            mins = min(max(int(snooze_minutes or 60), 5), 1440)
            target["snoozed_until"] = time.time() + mins * 60
            target["read"] = True
        else:
            return {"status": "invalid_action", "message": f"Unsupported alert action: {action}"}

        return {"status": "ok", "alert_id": alert_id, "action": action}


def _is_cancelled_or_done(status_val: Optional[str]) -> bool:
    s = (status_val or "").lower()
    return s in ("completed", "confirmed", "cancelled")


def evaluate_proactive_insights(
    user: Dict[str, Any],
    auth_header: str,
    tz_offset_minutes: int = 0,
    prefs: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Deterministic proactive analysis using live authenticated Workmate APIs.
    """
    prefs = prefs or {}
    user_id = str(user["id"])
    profile = get_role_profile(user)
    role = profile["role"]
    first_name = (user.get("first_name") or "").strip() or "there"
    is_lead_role = role in ("TL", "PM", "CTO", "CEO")

    # Single-flight / rate guard for scheduler tracking
    with _SCHEDULER_LOCK:
        _SCHEDULER_STATE["running_users"].add(user_id)

    try:
        local_dt = _local_now(tz_offset_minutes)
        today_date = local_dt.date()
        tomorrow_date = today_date + timedelta(days=1)
        three_days_date = today_date + timedelta(days=3)
        today_str = today_date.isoformat()
        now_utc = datetime.now(timezone.utc)

        raw_tasks = _workmate_get("/tasks", auth_header)
        if isinstance(raw_tasks, dict) and raw_tasks.get("error"):
            return {
                "status": "degraded",
                "error": raw_tasks["error"],
                "briefing": None,
                "alerts": [],
                "recommendations": [],
                "team_insights": None,
                "project_insights": [],
                "generated_at": now_utc.isoformat(),
            }
        all_tasks = raw_tasks if isinstance(raw_tasks, list) else []

        # Strictly isolate personal tasks for personal briefing; team roles also see team tasks returned by Workmate
        my_tasks = [t for t in all_tasks if str(t.get("assigned_to")) == user_id]
        if not my_tasks and not is_lead_role:
            my_tasks = all_tasks

        raw_projects = _workmate_get("/projects", auth_header)
        all_projects = raw_projects if isinstance(raw_projects, list) else []

        # Classify personal tasks
        completed_tasks = []
        pending_tasks = []
        in_progress_tasks = []
        overdue_tasks = []
        due_today_tasks = []
        due_tomorrow_tasks = []
        due_3_days_tasks = []
        stale_tasks = []

        for t in my_tasks:
            st = (t.get("status") or "").lower()
            if _is_cancelled_or_done(st):
                completed_tasks.append(t)
                continue

            if st in ("in_progress", "started"):
                in_progress_tasks.append(t)
            else:
                pending_tasks.append(t)

            dl_dt = _parse_dt(t.get("deadline"))
            dl_local_date = (dl_dt + timedelta(minutes=-int(tz_offset_minutes or 0))).date() if dl_dt else None

            is_overdue = bool(t.get("deadline_exceeded")) or (dl_local_date is not None and dl_local_date < today_date)
            if is_overdue:
                overdue_days = (today_date - dl_local_date).days if dl_local_date else 1
                overdue_tasks.append((t, max(1, overdue_days)))
            elif dl_local_date == today_date:
                due_today_tasks.append(t)
            elif dl_local_date == tomorrow_date:
                due_tomorrow_tasks.append(t)
            elif dl_local_date is not None and today_date < dl_local_date <= three_days_date:
                due_3_days_tasks.append(t)

            upd_dt = _parse_dt(t.get("updated_at"))
            if upd_dt and (now_utc - upd_dt).total_seconds() >= 48 * 3600:
                if dl_local_date is not None and dl_local_date <= three_days_date:
                    stale_tasks.append(t)

        # Build deduplicated alerts respecting user preferences
        raw_alerts: List[Dict[str, Any]] = []
        allow_overdue = prefs.get("overdueAlerts", True)
        allow_deadline = prefs.get("deadlineAlerts", True)
        allow_team = prefs.get("teamInsightsEnabled", True) and is_lead_role

        if allow_overdue and overdue_tasks:
            # Top overdue high-priority first
            sorted_overdue = sorted(
                overdue_tasks,
                key=lambda pair: (PRIORITY_RANK.get((pair[0].get("priority") or "normal").lower(), 2), pair[1]),
                reverse=True,
            )
            for t, od_days in sorted_overdue[:5]:
                prio = (t.get("priority") or "normal").lower()
                sev = "high" if prio in ("high", "urgent") or od_days >= 2 else "medium"
                raw_alerts.append({
                    "dedupe_key": f"overdue:{t.get('id')}:{today_str}",
                    "title": f"Overdue Task: {t.get('title')}",
                    "message": f"'{t.get('title')}' is overdue by {od_days} day(s) (Priority: {prio.upper()}).",
                    "category": "overdue_task",
                    "severity": sev,
                    "ref_type": "task",
                    "ref_id": str(t.get("id")),
                    "reason": f"Deadline passed ({t.get('deadline') or 'flagged overdue'}) and status is '{t.get('status')}'.",
                })

        if allow_deadline:
            for t in due_today_tasks[:5]:
                prio = (t.get("priority") or "normal").lower()
                raw_alerts.append({
                    "dedupe_key": f"due_today:{t.get('id')}:{today_str}",
                    "title": f"Due Today: {t.get('title')}",
                    "message": f"'{t.get('title')}' is due today (Priority: {prio.upper()}).",
                    "category": "upcoming_deadline",
                    "severity": "high" if prio in ("high", "urgent") else "medium",
                    "ref_type": "task",
                    "ref_id": str(t.get("id")),
                    "reason": f"Task deadline falls on {today_str}.",
                })
            for t in due_tomorrow_tasks[:5]:
                prio = (t.get("priority") or "normal").lower()
                raw_alerts.append({
                    "dedupe_key": f"due_tomorrow:{t.get('id')}:{today_str}",
                    "title": f"Due Tomorrow: {t.get('title')}",
                    "message": f"'{t.get('title')}' is due tomorrow ({tomorrow_date.isoformat()}).",
                    "category": "upcoming_deadline",
                    "severity": "high" if prio in ("high", "urgent") else "low",
                    "ref_type": "task",
                    "ref_id": str(t.get("id")),
                    "reason": f"Task deadline is {tomorrow_date.isoformat()}.",
                })
            for t in stale_tasks[:3]:
                raw_alerts.append({
                    "dedupe_key": f"stale_deadline:{t.get('id')}:{today_str}",
                    "title": f"No Recent Progress: {t.get('title')}",
                    "message": f"'{t.get('title')}' has an approaching deadline with no updates in over 48 hours.",
                    "category": "pending_work",
                    "severity": "medium",
                    "ref_type": "task",
                    "ref_id": str(t.get("id")),
                    "reason": f"Last updated at {t.get('updated_at')} and deadline is within 3 days.",
                })

        # Smart deterministic recommendations
        recommendations: List[Dict[str, Any]] = []
        active_my = [t for t in my_tasks if not _is_cancelled_or_done(t.get("status"))]
        if overdue_tasks:
            top_od, od_days = sorted(
                overdue_tasks,
                key=lambda p: (PRIORITY_RANK.get((p[0].get("priority") or "normal").lower(), 2), p[1]),
                reverse=True,
            )[0]
            recommendations.append({
                "title": f"Prioritize overdue task: {top_od.get('title')}",
                "message": f"Consider completing '{top_od.get('title')}' first — it is overdue by {od_days} day(s).",
                "category": "recommendation",
                "reason": "Overdue tasks carry immediate delivery risk.",
                "ref_id": str(top_od.get("id")),
            })
        elif due_today_tasks:
            top_today = sorted(
                due_today_tasks,
                key=lambda t: PRIORITY_RANK.get((t.get("priority") or "normal").lower(), 2),
                reverse=True,
            )[0]
            recommendations.append({
                "title": f"Focus on today's deadline: {top_today.get('title')}",
                "message": f"You should prioritize '{top_today.get('title')}' today (due {today_str}).",
                "category": "recommendation",
                "reason": f"Due today with priority {(top_today.get('priority') or 'normal').upper()}.",
                "ref_id": str(top_today.get("id")),
            })

        if len(pending_tasks) >= 4:
            recommendations.append({
                "title": "Multiple pending tasks awaiting start",
                "message": f"You have {len(pending_tasks)} pending tasks not yet started. Reviewing and starting the highest-priority item can reduce deadline pressure.",
                "category": "recommendation",
                "reason": f"{len(pending_tasks)} tasks are currently in not_started/pending state.",
            })

        # Team Lead Proactive Intelligence (strictly authorized)
        team_insights = None
        if allow_team:
            member_stats: Dict[str, Dict[str, Any]] = {}
            team_overdue_count = 0
            team_upcoming_count = 0

            for t in all_tasks:
                if _is_cancelled_or_done(t.get("status")):
                    continue
                assignee = t.get("assignee") or {}
                aid = str(t.get("assigned_to") or "unknown")
                aname = f"{assignee.get('first_name', '')} {assignee.get('last_name', '')}".strip() or "Team Member"
                st_entry = member_stats.setdefault(aid, {
                    "user_id": aid,
                    "name": aname,
                    "pending": 0,
                    "in_progress": 0,
                    "overdue": 0,
                    "upcoming_3d": 0,
                })
                st = (t.get("status") or "").lower()
                if st in ("in_progress", "started"):
                    st_entry["in_progress"] += 1
                else:
                    st_entry["pending"] += 1

                dl_dt = _parse_dt(t.get("deadline"))
                dl_local_date = (dl_dt + timedelta(minutes=-int(tz_offset_minutes or 0))).date() if dl_dt else None
                if bool(t.get("deadline_exceeded")) or (dl_local_date is not None and dl_local_date < today_date):
                    st_entry["overdue"] += 1
                    team_overdue_count += 1
                elif dl_local_date is not None and today_date <= dl_local_date <= three_days_date:
                    st_entry["upcoming_3d"] += 1
                    team_upcoming_count += 1

            overloaded = [m for m in member_stats.values() if m["overdue"] >= 2 or (m["pending"] + m["in_progress"]) >= 5]
            team_insights = {
                "total_active_tasks": sum(m["pending"] + m["in_progress"] for m in member_stats.values()),
                "overdue_tasks": team_overdue_count,
                "upcoming_3d_tasks": team_upcoming_count,
                "members": list(member_stats.values())[:20],
                "workload_alerts": [
                    f"{m['name']} has {m['overdue']} overdue and {m['pending'] + m['in_progress']} active tasks."
                    for m in overloaded[:5]
                ],
            }

            if team_overdue_count > 0:
                raw_alerts.append({
                    "dedupe_key": f"team_overdue:{today_str}:{team_overdue_count}",
                    "title": f"Team Overdue Summary ({team_overdue_count})",
                    "message": f"Your team currently has {team_overdue_count} overdue task(s) and {team_upcoming_count} upcoming deadline(s) in the next 3 days.",
                    "category": "team_workload",
                    "severity": "high" if team_overdue_count >= 3 else "medium",
                    "ref_type": "team",
                    "ref_id": None,
                    "reason": "Aggregated from authorized team tasks returned by Workmate /api/tasks.",
                })

        # Proactive Project Intelligence
        project_insights: List[Dict[str, Any]] = []
        for p in all_projects:
            if (p.get("status") or "").lower() != "active":
                continue
            pid = str(p.get("id"))
            p_tasks = [t for t in all_tasks if str(t.get("project_id")) == pid]
            p_completed = sum(1 for t in p_tasks if _is_cancelled_or_done(t.get("status")))
            p_pending = len(p_tasks) - p_completed
            p_overdue = 0
            for t in p_tasks:
                if _is_cancelled_or_done(t.get("status")):
                    continue
                dl_dt = _parse_dt(t.get("deadline"))
                dl_local_date = (dl_dt + timedelta(minutes=-int(tz_offset_minutes or 0))).date() if dl_dt else None
                if bool(t.get("deadline_exceeded")) or (dl_local_date is not None and dl_local_date < today_date):
                    p_overdue += 1

            progress_pct = round((p_completed / len(p_tasks)) * 100) if p_tasks else 0
            p_dl_dt = _parse_dt(p.get("deadline"))
            p_dl_date = (p_dl_dt + timedelta(minutes=-int(tz_offset_minutes or 0))).date() if p_dl_dt else None
            approaching = p_dl_date is not None and today_date <= p_dl_date <= (today_date + timedelta(days=5))

            if p_overdue > 0 or (approaching and p_pending > 0):
                risk_reason = []
                if p_overdue > 0:
                    risk_reason.append(f"{p_overdue} overdue task(s)")
                if approaching:
                    risk_reason.append(f"deadline on {p_dl_date.isoformat()}")
                project_insights.append({
                    "project_id": pid,
                    "name": p.get("name"),
                    "total_tasks": len(p_tasks),
                    "completed_tasks": p_completed,
                    "pending_tasks": p_pending,
                    "overdue_tasks": p_overdue,
                    "progress_percent": progress_pct,
                    "calculation_method": f"Calculated from {p_completed} completed out of {len(p_tasks)} visible tasks.",
                    "risk_summary": ", ".join(risk_reason),
                })

        # Deduplicate alerts against user alert store
        active_alerts: List[Dict[str, Any]] = []
        for al in raw_alerts:
            registered = _get_or_register_alert(user_id, al)
            if registered:
                active_alerts.append(registered)

        # Personalized Daily Briefing
        top_priority_tasks = sorted(
            active_my,
            key=lambda t: (
                1 if bool(t.get("deadline_exceeded")) else 0,
                PRIORITY_RANK.get((t.get("priority") or "normal").lower(), 2),
                -(_parse_dt(t.get("deadline")).timestamp() if _parse_dt(t.get("deadline")) else 9e12),
            ),
            reverse=True,
        )[:3]

        portfolio_summary = None
        if role in ("CEO", "CTO", "PM"):
            active_projects_count = sum(1 for p in all_projects if (p.get("status") or "").lower() == "active")
            delayed_projects_count = len([pi for pi in project_insights if pi.get("overdue_tasks", 0) > 0])
            org_active_tasks = sum(1 for t in all_tasks if not _is_cancelled_or_done(t.get("status")))
            org_overdue_tasks = team_insights["overdue_tasks"] if team_insights else 0
            portfolio_summary = {
                "active_projects": active_projects_count,
                "delayed_projects": delayed_projects_count,
                "total_visible_projects": len(all_projects),
                "organization_active_tasks": org_active_tasks,
                "organization_overdue_tasks": org_overdue_tasks,
            }

        briefing = {
            "greeting": profile["welcome_message"],
            "role": role,
            "role_title": profile["role_title"],
            "role_focus": profile["briefing_focus"],
            "date": today_str,
            "date_range": f"{today_str} to {three_days_date.isoformat()}",
            "counts": {
                "total": len(my_tasks),
                "completed": len(completed_tasks),
                "in_progress": len(in_progress_tasks),
                "pending": len(pending_tasks),
                "overdue": len(overdue_tasks),
                "due_today": len(due_today_tasks),
                "upcoming_3_days": len(due_today_tasks) + len(due_tomorrow_tasks) + len(due_3_days_tasks),
            },
            "top_priorities": [_summarize_task(t) for t in top_priority_tasks],
            "portfolio_summary": portfolio_summary,
            "team_briefing": (
                f"Team/Org has {team_insights['overdue_tasks']} overdue and {team_insights['upcoming_3d_tasks']} upcoming tasks (next 3 days)."
                if team_insights
                else None
            ),
        }

        with _SCHEDULER_LOCK:
            _SCHEDULER_STATE["last_run_by_user"][user_id] = now_utc.isoformat()
            _SCHEDULER_STATE["total_runs"] += 1

        return {
            "status": "ok",
            "briefing": briefing,
            "alerts": active_alerts,
            "recommendations": recommendations,
            "team_insights": team_insights,
            "project_insights": project_insights[:10],
            "generated_at": now_utc.isoformat(),
        }
    finally:
        with _SCHEDULER_LOCK:
            _SCHEDULER_STATE["running_users"].discard(user_id)


def get_scheduler_status(user_id: str) -> Dict[str, Any]:
    with _SCHEDULER_LOCK:
        return {
            "last_run_at": _SCHEDULER_STATE["last_run_by_user"].get(user_id),
            "is_running": user_id in _SCHEDULER_STATE["running_users"],
            "total_runs": _SCHEDULER_STATE["total_runs"],
        }
