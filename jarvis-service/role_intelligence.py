"""
Centralized M6 Role-Based Intelligence & Context Layer for JARVIS 2.0.
Always derives role from the server-verified Workmate /api/auth/me response.
Never grants permissions beyond what Workmate backend enforces.
"""
from typing import Any, Dict, List

SUPPORTED_ROLES = ("CEO", "CTO", "PM", "TL", "TM")


def normalize_role(raw_role: Any) -> str:
    r = str(raw_role or "TM").strip().upper()
    if r in ("DEVELOPER", "DEV", "MEMBER", "EMPLOYEE"):
        return "TM"
    if r in SUPPORTED_ROLES:
        return r
    return "TM"


def get_role_profile(user: Dict[str, Any]) -> Dict[str, Any]:
    role = normalize_role(user.get("role"))
    first_name = (user.get("first_name") or "").strip() or "there"

    profiles: Dict[str, Dict[str, Any]] = {
        "CEO": {
            "role": "CEO",
            "role_title": "Chief Executive Officer",
            "welcome_message": f"Welcome back, {first_name}. Here's your executive overview.",
            "briefing_focus": "Executive Organizational & Project Overview",
            "quick_actions": [
                {"label": "Company Overview", "icon": "bar_chart", "prompt": "Give me the overall company work summary and active project progress."},
                {"label": "Project Performance", "icon": "target", "prompt": "Summarize the overall project progress and identify any delayed projects."},
                {"label": "Team & Workload", "icon": "users", "prompt": "Show me pending and overdue work across teams and departments."},
                {"label": "Critical Alerts", "icon": "alert", "prompt": "Which overdue tasks or critical deadlines need management attention right now?"},
                {"label": "Recent Activities", "icon": "activity", "prompt": "Give me the latest organizational activities across Workmate."},
            ],
            "prompt_guidance": (
                "Focus on executive organizational summaries, active vs delayed projects, cross-team pending/overdue work, "
                "and evidence-based management attention areas. Never invent financial revenue, business KPIs, or ratings not in Workmate. "
                "Note: CEO has read-only access to individual task records in Workmate."
            ),
        },
        "CTO": {
            "role": "CTO",
            "role_title": "Chief Technology Officer",
            "welcome_message": f"Welcome back, {first_name}. Let's review your technical operations.",
            "briefing_focus": "Technical Operations & Delivery Overview",
            "quick_actions": [
                {"label": "Technical Overview", "icon": "bar_chart", "prompt": "Give me the technical project overview and overall development progress."},
                {"label": "Overdue Dev Tasks", "icon": "alert", "prompt": "Which development tasks are overdue or delayed right now?"},
                {"label": "Dev Workload", "icon": "users", "prompt": "Show the current development team workload distribution."},
                {"label": "Project Risks", "icon": "target", "prompt": "Which active projects need technical attention or have approaching deadlines?"},
                {"label": "Recent Activities", "icon": "activity", "prompt": "Show recent technical team activities."},
            ],
            "prompt_guidance": (
                "Focus on technical project status, development task progress, overdue engineering items, and team workload. "
                "Never invent bugs, outages, or deployment failures not present in Workmate data. "
                "Note: CTO has read-only access to individual task records in Workmate."
            ),
        },
        "PM": {
            "role": "PM",
            "role_title": "Project Manager",
            "welcome_message": f"Welcome back, {first_name}. Here's your project management briefing.",
            "briefing_focus": "Project Delivery & Milestone Overview",
            "quick_actions": [
                {"label": "My Projects", "icon": "bar_chart", "prompt": "Show my active projects and their current completion progress."},
                {"label": "Project Deadlines", "icon": "clock", "prompt": "Which project deadlines and project tasks are approaching or overdue?"},
                {"label": "Pending Project Tasks", "icon": "message", "prompt": "Show all pending tasks across my projects."},
                {"label": "Team Overview", "icon": "users", "prompt": "Give me an overview of workload and overdue items across my project teams."},
                {"label": "Recent Activities", "icon": "activity", "prompt": "Summarize today's latest project activities."},
            ],
            "prompt_guidance": (
                "Focus on assigned/managed projects, project completion progress, overdue project tasks, and upcoming milestones. "
                "PM is authorized to create projects (POST /api/projects) via M4 confirmation, while individual task records are read-only for PM."
            ),
        },
        "TL": {
            "role": "TL",
            "role_title": "Team Lead",
            "welcome_message": f"Welcome back, {first_name}. Here's your team progress.",
            "briefing_focus": "Team Execution & Assignment Overview",
            "quick_actions": [
                {"label": "Team Overview", "icon": "users", "prompt": "Give me an overview of my team's pending, in-progress, and overdue tasks."},
                {"label": "Pending Assignments", "icon": "message", "prompt": "Show my team's pending assignments and who has the highest workload."},
                {"label": "Overdue Tasks", "icon": "alert", "prompt": "Which team members have overdue tasks right now?"},
                {"label": "My Task Summary", "icon": "target", "prompt": "Give me a concise summary of my own tasks and what I should focus on today."},
                {"label": "Team Activities", "icon": "activity", "prompt": "Show my latest team and project activities."},
            ],
            "prompt_guidance": (
                "Focus on team task distribution, member workload, overdue assignments, and upcoming team deadlines. "
                "TL can create/assign/update team tasks and send authorized reminders via M4 confirmation."
            ),
        },
        "TM": {
            "role": "TM",
            "role_title": "Developer / Team Member",
            "welcome_message": f"Welcome back, {first_name}. Here's your work summary.",
            "briefing_focus": "Personal Tasks & Priorities",
            "quick_actions": [
                {"label": "My Tasks", "icon": "message", "prompt": "Give me a concise summary of my assigned tasks."},
                {"label": "Today's Priorities", "icon": "target", "prompt": "What should I focus on first today and why?"},
                {"label": "Due Today", "icon": "clock", "prompt": "What tasks are due today?"},
                {"label": "Overdue Tasks", "icon": "alert", "prompt": "Which of my tasks are overdue right now?"},
                {"label": "My Work Progress", "icon": "bar_chart", "prompt": "How is my overall work progress looking?"},
                {"label": "Recent Activities", "icon": "activity", "prompt": "Show my recent task activities and updates."},
            ],
            "prompt_guidance": (
                "Focus strictly on the user's own assigned tasks, personal deadlines, priorities, and allowed status updates. "
                "Never reveal other employees' private tasks or team-wide management metrics."
            ),
        },
    }

    return profiles.get(role, profiles["TM"])
