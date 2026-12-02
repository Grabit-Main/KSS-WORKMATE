import csv
import io
import calendar
from datetime import date, datetime, timedelta
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import or_, and_, func
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.dependencies import get_current_user
from app.models.kpi import DailyKPILog
from app.models.notification import Notification
from app.models.project import TeamMembership
from app.models.user import User
from app.schemas.kpi import KPICreate, KPIResponse, KPISummary, KPIUpdate, KPIUserSummary
from app.websocket.events import NOTIFICATION_NEW
from app.websocket.manager import manager

router = APIRouter(prefix="/api/kpi", tags=["kpi"])


def is_team_lead(db: Session, user: User) -> bool:
    if user.role == "TL":
        return True
    lead_m = db.query(TeamMembership).filter(
        TeamMembership.user_id == user.id,
        TeamMembership.is_lead == True
    ).first()
    return lead_m is not None


def get_teammate_ids_for_lead(db: Session, lead_user: User) -> List[UUID]:
    """Returns all teammate user IDs across teams where lead_user is the lead."""
    lead_teams = db.query(TeamMembership.team_id).filter(
        TeamMembership.user_id == lead_user.id,
        TeamMembership.is_lead == True
    ).scalar_subquery()

    # Members in those teams (excluding the lead themselves)
    members = db.query(TeamMembership.user_id).filter(
        TeamMembership.team_id.in_(lead_teams),
        TeamMembership.user_id != lead_user.id
    ).distinct().all()
    return [m[0] for m in members]


def get_tl_user_ids(db: Session) -> List[UUID]:
    """Returns all user IDs who are Team Leads (TL), excluding PMs."""
    tl_by_role = db.query(User.id).filter(
        and_(
            User.role != "PM",
            or_(
                func.upper(func.trim(User.role)) == "TL",
                func.upper(User.role).ilike("%TEAM LEAD%"),
                func.upper(User.role).ilike("%LEAD%")
            )
        )
    ).all()
    tl_by_membership = db.query(TeamMembership.user_id).join(
        User, TeamMembership.user_id == User.id
    ).filter(
        TeamMembership.is_lead == True,
        User.role != "PM"
    ).distinct().all()

    tl_ids = set([m[0] for m in tl_by_role] + [m[0] for m in tl_by_membership])
    return list(tl_ids)


def get_base_kpi_query(db: Session, user: User):
    """
    Applies role-based filtering:
    - CEO, CTO, CO: see everyone's KPI
    - PM: see all KPIs EXCEPT TL employees' KPI records
    - TL: see KPIs of their teammates, evaluated by them, or their own
    - TM: see ONLY their own KPI
    """
    q = db.query(DailyKPILog).options(
        joinedload(DailyKPILog.employee),
        joinedload(DailyKPILog.evaluator)
    )

    if user.role in ("CEO", "CTO", "CO"):
        return q
    elif user.role == "PM":
        tl_ids = get_tl_user_ids(db)
        if tl_ids:
            return q.filter(~DailyKPILog.employee_id.in_(tl_ids))
        return q
    elif is_team_lead(db, user):
        teammate_ids = get_teammate_ids_for_lead(db, user)
        # TL can see teammates' KPIs, KPIs they evaluated, and their own KPI
        return q.filter(
            or_(
                DailyKPILog.employee_id.in_(teammate_ids),
                DailyKPILog.evaluator_id == user.id,
                DailyKPILog.employee_id == user.id
            )
        )
    else:
        # TM / regular employee: only see their own KPI
        return q.filter(DailyKPILog.employee_id == user.id)


@router.get("", response_model=List[KPIResponse])
def list_kpis(
    date_val: Optional[date] = Query(None, alias="date"),
    month: Optional[str] = None,
    status: Optional[str] = None,
    employee_id: Optional[UUID] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    today = date.today()
    if date_val and date_val > today:
        raise HTTPException(400, "Future dates are not allowed. Only present and previous dates can be viewed.")
    if start_date and start_date > today:
        raise HTTPException(400, "Future dates are not allowed. Only present and previous dates can be viewed.")
    if end_date and end_date > today:
        end_date = today

    q = get_base_kpi_query(db, user)
    # Strictly forbid future dates - only present and previous dates can be viewed
    q = q.filter(DailyKPILog.date <= today)

    if date_val:
        q = q.filter(DailyKPILog.date == date_val)
    if month:
        q = q.filter(DailyKPILog.month == month)
    if status:
        q = q.filter(DailyKPILog.status.ilike(f"%{status}%"))
    if employee_id:
        # For TM, restrict to self only
        if user.role == "TM" and employee_id != user.id:
            raise HTTPException(403, "You can only view your own KPI logs")
        if user.role == "PM":
            tl_ids = get_tl_user_ids(db)
            if employee_id in tl_ids:
                return []
        q = q.filter(DailyKPILog.employee_id == employee_id)
    if start_date:
        q = q.filter(DailyKPILog.date >= start_date)
    if end_date:
        q = q.filter(DailyKPILog.date <= end_date)

    return q.order_by(DailyKPILog.date.desc(), DailyKPILog.created_at.desc()).all()


@router.get("/summary", response_model=KPISummary)
def get_kpi_summary(
    month: Optional[str] = None,
    employee_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    today = date.today()
    q = get_base_kpi_query(db, user).filter(DailyKPILog.date <= today)
    if month:
        q = q.filter(DailyKPILog.month == month)
    if employee_id:
        if user.role == "TM" and employee_id != user.id:
            raise HTTPException(403, "You can only view your own KPI summary")
        if user.role == "PM":
            tl_ids = get_tl_user_ids(db)
            if employee_id in tl_ids:
                return KPISummary(
                    total_logs=0,
                    total_days=0,
                    average_kpi=0.0,
                    status_counts={
                        "Excellent": 0,
                        "Very Good": 0,
                        "Meets Expectation": 0,
                        "Needs Improvement": 0,
                        "Needs Attention": 0,
                    }
                )
        q = q.filter(DailyKPILog.employee_id == employee_id)

    logs = q.all()
    total = len(logs)
    if total == 0:
        return KPISummary(
            total_logs=0,
            total_days=0,
            average_kpi=0.0,
            status_counts={
                "Excellent": 0,
                "Very Good": 0,
                "Meets Expectation": 0,
                "Needs Improvement": 0,
                "Needs Attention": 0,
            }
        )

    unique_days = len(set(str(l.date) for l in logs if l.date))
    avg_pct = round(sum(l.daily_kpi_percentage for l in logs) / total, 1)
    status_counts = {
        "Excellent": 0,
        "Very Good": 0,
        "Meets Expectation": 0,
        "Needs Improvement": 0,
        "Needs Attention": 0,
    }
    for l in logs:
        st = l.status
        if st in status_counts:
            status_counts[st] += 1
        else:
            status_counts[st] = 1

    return KPISummary(
        total_logs=total,
        total_days=unique_days,
        average_kpi=avg_pct,
        status_counts=status_counts
    )


def get_user_employee_ids(db: Session, user: User) -> list[UUID]:
    user_ids = [user.id]
    prefix = user.email.split('@')[0].lower().replace('.', '').replace('-', '')
    all_users = db.query(User).all()
    for u in all_users:
        if u.id in user_ids:
            continue
        u_prefix = u.email.split('@')[0].lower().replace('.', '').replace('-', '')
        if u_prefix == prefix or sorted(u_prefix) == sorted(prefix):
            user_ids.append(u.id)
            continue
        u1_fn = (user.first_name or '').lower().split()[0] if user.first_name else ''
        u2_fn = (u.first_name or '').lower().split()[0] if u.first_name else ''
        u1_ln = (user.last_name or '').lower().split()[-1] if user.last_name else ''
        u2_ln = (u.last_name or '').lower().split()[-1] if u.last_name else ''
        if u1_fn and u2_fn and u1_fn == u2_fn and u1_ln and u2_ln and u1_ln == u2_ln:
            user_ids.append(u.id)
    return user_ids


def get_prev_period_logs(db: Session, employee_ids: list[UUID], period_type: str, current_offset: int, today: date, is_specific: bool = True):
    prev_offset = current_offset - 1
    if period_type == "week":
        current_start = today - timedelta(days=today.weekday())
        start_date = current_start + timedelta(weeks=prev_offset)
        end_date = start_date + timedelta(days=6)
    else:
        total_months = today.year * 12 + (today.month - 1) + prev_offset
        target_year = total_months // 12
        target_month = (total_months % 12) + 1
        start_date = date(target_year, target_month, 1)
        last_day = calendar.monthrange(target_year, target_month)[1]
        end_date = date(target_year, target_month, last_day)

    logs = db.query(DailyKPILog).filter(
        DailyKPILog.employee_id.in_(employee_ids),
        DailyKPILog.date >= start_date,
        DailyKPILog.date <= min(end_date, today)
    ).all()

    return logs


def get_trend_history(db: Session, employee_ids: list[UUID], period_type: str, current_offset: int, is_specific: bool = False):
    today = date.today()
    points = []
    # Return 5 historical points ending at current_offset
    for i in range(4, -1, -1):
        off = current_offset - i
        if period_type == "week":
            current_start = today - timedelta(days=today.weekday())
            start_date = current_start + timedelta(weeks=off)
            end_date = start_date + timedelta(days=6)
            if off == 0:
                short_label = "This Wk"
            elif off == -1:
                short_label = "Prev Wk"
            else:
                short_label = start_date.strftime("%b %d")
        else:
            total_months = today.year * 12 + (today.month - 1) + off
            target_year = total_months // 12
            target_month = (total_months % 12) + 1
            start_date = date(target_year, target_month, 1)
            last_day = calendar.monthrange(target_year, target_month)[1]
            end_date = date(target_year, target_month, last_day)
            short_label = start_date.strftime("%b %y")

        period_logs = db.query(DailyKPILog).filter(
            DailyKPILog.employee_id.in_(employee_ids),
            DailyKPILog.date >= start_date,
            DailyKPILog.date <= min(end_date, today)
        ).all()

        if period_logs:
            avg_pct = round(sum(l.daily_kpi_percentage for l in period_logs) / len(period_logs), 1)
        else:
            avg_pct = None

        points.append({
            "label": short_label,
            "percentage": avg_pct,
            "offset": off,
            "is_current": (off == current_offset)
        })
    return points


@router.get("/my-kpi")
def get_my_kpi(
    period_type: str = Query("week", pattern="^(week|month)$"),
    offset: int = Query(0),
    employee_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    """
    Developer / Employee Dashboard API (Aggregated KPI View).
    Provides aggregated weekly/monthly KPI performance for the authenticated user or specified employee.
    Excludes raw daily records, evaluator identity, internal notes, and peer data.
    """
    today = date.today()

    if period_type == "week":
        current_start = today - timedelta(days=today.weekday())
        start_date = current_start + timedelta(weeks=offset)
        end_date = start_date + timedelta(days=6)

        if offset == 0:
            period_label = "This Week"
        elif offset == -1:
            period_label = "Previous Week"
        else:
            period_label = f"Week of {start_date.strftime('%b %d')} - {end_date.strftime('%b %d')}"

        eval_until = min(end_date, today)
        expected_days = 0
        if start_date <= eval_until:
            cur = start_date
            while cur <= eval_until:
                if cur.weekday() < 5:
                    expected_days += 1
                cur += timedelta(days=1)
        else:
            expected_days = 5
    else:
        total_months = today.year * 12 + (today.month - 1) + offset
        target_year = total_months // 12
        target_month = (total_months % 12) + 1

        start_date = date(target_year, target_month, 1)
        last_day = calendar.monthrange(target_year, target_month)[1]
        end_date = date(target_year, target_month, last_day)

        period_label = start_date.strftime("%B %Y")

        eval_until = min(end_date, today)
        expected_days = 0
        if start_date <= eval_until:
            cur = start_date
            while cur <= eval_until:
                if cur.weekday() < 5:
                    expected_days += 1
                cur += timedelta(days=1)
        else:
            expected_days = sum(1 for d in range(1, last_day + 1) if date(target_year, target_month, d).weekday() < 5)

    is_specific = True
    if employee_id:
        if user.role in ("CEO", "CTO", "CO"):
            emp_ids = [employee_id]
        elif user.role == "PM":
            tl_ids = get_tl_user_ids(db)
            if employee_id in tl_ids:
                raise HTTPException(403, "TL KPI records cannot be viewed on the PM dashboard")
            emp_ids = [employee_id]
        elif is_team_lead(db, user):
            teammate_ids = get_teammate_ids_for_lead(db, user)
            if employee_id in teammate_ids or employee_id == user.id:
                emp_ids = [employee_id]
            else:
                raise HTTPException(403, "You can only view KPI details for your teammates")
        elif employee_id == user.id:
            emp_ids = [employee_id]
        else:
            raise HTTPException(403, "You can only view your own KPI details")
    else:
        emp_ids = get_user_employee_ids(db, user)

    logs = db.query(DailyKPILog).filter(
        DailyKPILog.employee_id.in_(emp_ids),
        DailyKPILog.date >= start_date,
        DailyKPILog.date <= min(end_date, today)
    ).order_by(DailyKPILog.date.asc()).all()

    days_evaluated = len(logs)

    categories_meta = [
        ("task_completion", "Task Completion", 3),
        ("quality", "Quality", 3),
        ("productivity", "Productivity", 3),
        ("deadline_adherence", "Deadline Adherence", 2),
        ("ownership", "Ownership", 2),
        ("problem_solving", "Problem Solving", 2),
        ("communication", "Communication", 1),
        ("team_collaboration", "Team Collaboration", 1),
        ("learning_improvement", "Learning / Improvement", 1),
        ("attendance_discipline", "Attendance & Discipline", 2)
    ]

    trend_history = get_trend_history(db, emp_ids, period_type, offset, is_specific=is_specific)

    if days_evaluated == 0:
        return {
            "period": {
                "type": period_type,
                "label": period_label,
                "start": start_date.isoformat(),
                "end": end_date.isoformat(),
                "offset": offset
            },
            "summary": {
                "overall_percentage": None,
                "average_score": None,
                "status": None,
                "trend_percentage": None,
                "trend_direction": None,
                "days_evaluated": 0,
                "expected_days": max(expected_days, 1)
            },
            "kpis": [],
            "trend": trend_history,
            "strengths": [],
            "focus_areas": [],
            "has_data": False
        }

    total_pct = sum(l.daily_kpi_percentage for l in logs)
    overall_percentage = round(total_pct / days_evaluated, 1)
    average_score = round((overall_percentage / 100.0) * 5.0, 1)

    if overall_percentage >= 95.0:
        status = "Excellent"
    elif overall_percentage >= 80.0:
        status = "Very Good"
    elif overall_percentage >= 65.0:
        status = "Meets Expectation"
    elif overall_percentage >= 50.0:
        status = "Needs Improvement"
    else:
        status = "Needs Attention"

    kpis_list = []
    category_items = []
    for key, name, weight in categories_meta:
        scores = [getattr(l, key) for l in logs]
        cat_score = round(sum(scores) / len(scores), 2)
        cat_pct = round((cat_score / 5.0) * 100)
        kpis_list.append({
            "name": name,
            "key": key,
            "score": cat_score,
            "percentage": cat_pct
        })
        category_items.append((name, cat_pct, cat_score))

    sorted_cats = sorted(category_items, key=lambda x: x[1], reverse=True)
    strengths = [
        {"name": item[0], "percentage": item[1], "score": item[2]}
        for item in sorted_cats[:3]
    ]

    # Focus Areas must ONLY contain categories that are NOT 100% (< 100%)
    below_100_cats = [item for item in category_items if item[1] < 100]
    below_100_sorted = sorted(below_100_cats, key=lambda x: x[1])
    focus_areas = [
        {"name": item[0], "percentage": item[1], "score": item[2]}
        for item in below_100_sorted[:3]
    ]

    prev_logs = get_prev_period_logs(db, emp_ids, period_type, offset, today, is_specific=is_specific)
    if prev_logs and len(prev_logs) > 0:
        prev_pct = sum(l.daily_kpi_percentage for l in prev_logs) / len(prev_logs)
        if prev_pct > 0:
            raw_diff = overall_percentage - prev_pct
            trend_percentage = round((raw_diff / prev_pct) * 100, 1)
            if trend_percentage > 0:
                trend_direction = "up"
            elif trend_percentage < 0:
                trend_direction = "down"
            else:
                trend_direction = "flat"
        else:
            trend_percentage = None
            trend_direction = None
    else:
        trend_percentage = None
        trend_direction = None

    return {
        "period": {
            "type": period_type,
            "label": period_label,
            "start": start_date.isoformat(),
            "end": end_date.isoformat(),
            "offset": offset
        },
        "summary": {
            "overall_percentage": overall_percentage,
            "average_score": average_score,
            "status": status,
            "trend_percentage": trend_percentage,
            "trend_direction": trend_direction,
            "days_evaluated": days_evaluated,
            "expected_days": max(expected_days, days_evaluated)
        },
        "kpis": kpis_list,
        "trend": trend_history,
        "strengths": strengths,
        "focus_areas": focus_areas,
        "has_data": True
    }


@router.get("/teammates", response_model=List[KPIUserSummary])
def get_teammates(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    """
    Returns users available for KPI evaluation or filtering:
    - TL: returns teammates under their lead
    - CEO, CTO, CO: returns all active team members / users
    - PM: returns active team members / users excluding TL employees
    - TM: returns empty list
    """
    if user.role in ("CEO", "CTO", "CO"):
        users = db.query(User).filter(User.is_active == True).order_by(User.first_name, User.last_name).all()
        return users
    elif user.role == "PM":
        tl_ids = get_tl_user_ids(db)
        query = db.query(User).filter(User.is_active == True)
        if tl_ids:
            query = query.filter(~User.id.in_(tl_ids))
        return query.order_by(User.first_name, User.last_name).all()
    elif is_team_lead(db, user):
        teammate_ids = get_teammate_ids_for_lead(db, user)
        users = db.query(User).filter(
            User.is_active == True,
            User.id != user.id,
            or_(
                User.id.in_(teammate_ids),
                User.role == "TM"
            )
        ).order_by(User.first_name, User.last_name).all()
        return users
    return []


@router.post("", response_model=KPIResponse)
async def create_or_update_kpi(
    req: KPICreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    """
    Only the team lead can give or edit the KPI to teammates daily.
    If a record exists for that employee on that date, it is updated.
    """
    if not (is_team_lead(db, user) or user.role in ("CEO", "CTO")):
        raise HTTPException(403, "Only Team Leads, CEO, and CTO can give or edit KPIs")

    today = date.today()
    if req.date > today:
        raise HTTPException(400, "Cannot allocate KPI for future dates. Only present and previous dates are allowed.")

    # Verify employee exists and is active
    employee = db.query(User).filter(User.id == req.employee_id, User.is_active == True).first()
    if not employee:
        raise HTTPException(404, "Target employee not found or inactive")

    pct, month_str, status_str = DailyKPILog.calculate_metrics(
        req.task_completion,
        req.quality,
        req.productivity,
        req.deadline_adherence,
        req.ownership,
        req.problem_solving,
        req.communication,
        req.team_collaboration,
        req.learning_improvement,
        req.attendance_discipline,
        req.date
    )

    # Check if a log already exists for this (employee_id, date)
    existing = db.query(DailyKPILog).filter(
        DailyKPILog.employee_id == req.employee_id,
        DailyKPILog.date == req.date
    ).first()

    if existing:
        # Update existing
        existing.evaluator_id = user.id
        existing.task_completion = req.task_completion
        existing.quality = req.quality
        existing.productivity = req.productivity
        existing.deadline_adherence = req.deadline_adherence
        existing.ownership = req.ownership
        existing.problem_solving = req.problem_solving
        existing.communication = req.communication
        existing.team_collaboration = req.team_collaboration
        existing.learning_improvement = req.learning_improvement
        existing.attendance_discipline = req.attendance_discipline
        existing.daily_kpi_percentage = pct
        existing.month = month_str
        existing.status = status_str
        existing.notes = req.notes
        existing.updated_at = datetime.utcnow()
        kpi_log = existing
    else:
        # Create new
        kpi_log = DailyKPILog(
            date=req.date,
            employee_id=req.employee_id,
            evaluator_id=user.id,
            task_completion=req.task_completion,
            quality=req.quality,
            productivity=req.productivity,
            deadline_adherence=req.deadline_adherence,
            ownership=req.ownership,
            problem_solving=req.problem_solving,
            communication=req.communication,
            team_collaboration=req.team_collaboration,
            learning_improvement=req.learning_improvement,
            attendance_discipline=req.attendance_discipline,
            daily_kpi_percentage=pct,
            month=month_str,
            status=status_str,
            notes=req.notes
        )
        db.add(kpi_log)

    # Notification to the teammate
    evaluator_role_name = user.role if user.role in ("CEO", "CTO") else "Team Lead"
    notif = Notification(
        user_id=req.employee_id,
        title="Daily KPI Logged",
        message=f"Your {evaluator_role_name} {user.first_name} {user.last_name} evaluated your daily KPI for {req.date.strftime('%d-%b-%Y')}: {pct}% ({status_str})",
        event_type="kpi.logged",
        ref_id=str(kpi_log.id)
    )
    db.add(notif)
    db.commit()
    db.refresh(kpi_log)

    # Send real-time notification
    await manager.send_to_user(str(req.employee_id), {
        "type": NOTIFICATION_NEW,
        "data": {
            "user_id": str(req.employee_id),
            "title": "Daily KPI Logged",
            "message": f"Your KPI for {req.date.strftime('%d-%b-%Y')} is {pct}% ({status_str})",
            "ref_id": str(kpi_log.id),
            "event_type": "kpi.logged"
        }
    })

    return kpi_log


@router.put("/{kpi_id}", response_model=KPIResponse)
async def update_kpi(
    kpi_id: UUID,
    req: KPIUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    """
    Only the team lead (or CEO, CTO) can edit the KPI to teammates daily.
    """
    if not (is_team_lead(db, user) or user.role in ("CEO", "CTO")):
        raise HTTPException(403, "Only Team Leads, CEO, and CTO can edit KPIs")

    kpi_log = db.query(DailyKPILog).filter(DailyKPILog.id == kpi_id).first()
    if not kpi_log:
        raise HTTPException(404, "KPI log not found")

    if user.role not in ("CEO", "CTO"):
        teammate_ids = get_teammate_ids_for_lead(db, user)
        if kpi_log.employee_id not in teammate_ids:
            raise HTTPException(403, "You can only edit KPIs of your assigned team mates")

    # Update scores
    if req.task_completion is not None:
        kpi_log.task_completion = req.task_completion
    if req.quality is not None:
        kpi_log.quality = req.quality
    if req.productivity is not None:
        kpi_log.productivity = req.productivity
    if req.deadline_adherence is not None:
        kpi_log.deadline_adherence = req.deadline_adherence
    if req.ownership is not None:
        kpi_log.ownership = req.ownership
    if req.problem_solving is not None:
        kpi_log.problem_solving = req.problem_solving
    if req.communication is not None:
        kpi_log.communication = req.communication
    if req.team_collaboration is not None:
        kpi_log.team_collaboration = req.team_collaboration
    if req.learning_improvement is not None:
        kpi_log.learning_improvement = req.learning_improvement
    if req.attendance_discipline is not None:
        kpi_log.attendance_discipline = req.attendance_discipline
    if req.notes is not None:
        kpi_log.notes = req.notes

    pct, month_str, status_str = DailyKPILog.calculate_metrics(
        kpi_log.task_completion,
        kpi_log.quality,
        kpi_log.productivity,
        kpi_log.deadline_adherence,
        kpi_log.ownership,
        kpi_log.problem_solving,
        kpi_log.communication,
        kpi_log.team_collaboration,
        kpi_log.learning_improvement,
        kpi_log.attendance_discipline,
        kpi_log.date
    )

    kpi_log.daily_kpi_percentage = pct
    kpi_log.month = month_str
    kpi_log.status = status_str
    kpi_log.evaluator_id = user.id
    kpi_log.updated_at = datetime.utcnow()

    db.commit()
    db.refresh(kpi_log)

    await manager.send_to_user(str(kpi_log.employee_id), {
        "type": NOTIFICATION_NEW,
        "data": {
            "user_id": str(kpi_log.employee_id),
            "title": "Daily KPI Updated",
            "message": f"Your KPI for {kpi_log.date.strftime('%d-%b-%Y')} was updated: {pct}% ({status_str})",
            "ref_id": str(kpi_log.id),
            "event_type": "kpi.logged"
        }
    })

    return kpi_log


@router.delete("/{kpi_id}")
async def delete_kpi(
    kpi_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    """
    Only Team Leads (or PM, CTO, CEO) can delete a KPI log entry.
    """
    can_delete = user.role in ("CEO", "CTO", "PM") or is_team_lead(db, user)
    if not can_delete:
        raise HTTPException(403, "Only Team Leads and Executives can delete KPI logs")

    kpi_log = db.query(DailyKPILog).filter(DailyKPILog.id == kpi_id).first()
    if not kpi_log:
        raise HTTPException(404, "KPI log not found")

    if user.role == "TL" and user.role not in ("CEO", "CTO", "PM"):
        teammate_ids = get_teammate_ids_for_lead(db, user)
        if kpi_log.employee_id not in teammate_ids and kpi_log.evaluator_id != user.id:
            raise HTTPException(403, "You can only delete KPIs of your assigned team mates")

    db.delete(kpi_log)
    db.commit()
    return {"message": "KPI log deleted successfully", "id": str(kpi_id)}


@router.get("/export-csv")
def export_kpi_csv(
    month: Optional[str] = None,
    status: Optional[str] = None,
    employee_id: Optional[UUID] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    """
    Downloadable as .csv file for CEO, CTO, PM and TL.
    TM cannot download.
    Matches exact structure from Employee_KPI_Tracker-01(Daily KPI Log).csv
    """
    can_download = user.role in ("CEO", "CTO", "PM") or is_team_lead(db, user)
    if not can_download:
        raise HTTPException(403, "Only CEO, CTO, PM and Team Leads can download KPI logs as CSV")

    today = date.today()
    if start_date and start_date > today:
        raise HTTPException(400, "Future dates are not allowed.")
    if end_date and end_date > today:
        end_date = today

    q = get_base_kpi_query(db, user).filter(DailyKPILog.date <= today)
    if month:
        q = q.filter(DailyKPILog.month == month)
    if status:
        q = q.filter(DailyKPILog.status.ilike(f"%{status}%"))
    if employee_id:
        q = q.filter(DailyKPILog.employee_id == employee_id)
    if start_date:
        q = q.filter(DailyKPILog.date >= start_date)
    if end_date:
        q = q.filter(DailyKPILog.date <= end_date)

    logs = q.order_by(DailyKPILog.date.asc(), DailyKPILog.created_at.asc()).all()

    output = io.StringIO()
    writer = csv.writer(output)

    # Reference sheet top metadata
    writer.writerow(["Daily KPI Log", "", "", "", "", "", "", "", "", "", "", "", "", "", ""])
    writer.writerow([
        "Type scores 1-5 in the blue columns (dropdowns provided). Daily KPI %, Month and Status fill in automatically. Click any column header's arrow to filter/sort - e.g. filter Status = 'Needs Attention' to see problem days, or Month = one month.",
        "", "", "", "", "", "", "", "", "", "", "", "", "", ""
    ])
    writer.writerow(["", "", "", "", "", "", "", "", "", "", "", "", "", "", ""])

    # Headers exactly matching reference CSV
    headers = [
        "Date",
        "Employee",
        "Task Completion",
        "Quality",
        "Productivity",
        "Deadline Adherence",
        "Ownership",
        "Problem Solving",
        "Communication",
        "Team Collaboration",
        "Learning / Improvement",
        "Attendance & Discipline",
        "Daily KPI %",
        "Month",
        "Status"
    ]
    writer.writerow(headers)

    for l in logs:
        emp_name = l.employee.full_name if l.employee else "Unknown"
        date_str = l.date.strftime("%d-%b-%y") if l.date else ""
        pct_str = f"{l.daily_kpi_percentage:.1f}%"
        writer.writerow([
            date_str,
            emp_name,
            l.task_completion,
            l.quality,
            l.productivity,
            l.deadline_adherence,
            l.ownership,
            l.problem_solving,
            l.communication,
            l.team_collaboration,
            l.learning_improvement,
            l.attendance_discipline,
            pct_str,
            l.month,
            l.status
        ])

    csv_content = output.getvalue()
    today_str = datetime.utcnow().strftime("%Y-%m-%d")
    filename = f"Daily_KPI_Log_{today_str}.csv"

    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Access-Control-Expose-Headers": "Content-Disposition"
        }
    )
