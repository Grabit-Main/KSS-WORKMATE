import React, { useState, useEffect, useCallback, useRef, Component, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getUsers } from '../api/users';
import { getProjects } from '../api/projects';
import { getTasks } from '../api/tasks';
import { getKPIs } from '../api/kpi';
import { useAuth } from '../context/AuthContext';
import {
  Users, Search, Building2, Layers, UserPlus, Filter, X,
  Calendar, CheckSquare, TrendingUp, Grid, List, ChevronDown
} from 'lucide-react';
import EmployeeProfileOverview from '../components/profile/EmployeeProfileOverview';
import EmployeeProfileModal from '../components/profile/EmployeeProfileModal';
import { getAllAssignedProjectsForEmployee, loadBackendProjects } from '../services/projectAssignmentsService';
import { useRealtime } from '../realtime/useRealtime';

const readJsonCache = (key, fallback = []) => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const writeJsonCache = (key, value) => {
  if (typeof window === 'undefined' || !Array.isArray(value)) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

class DirectoryErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error("Team Directory ErrorBoundary caught an error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '40px 24px',
          textAlign: 'center',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          margin: '20px 0',
          boxShadow: '0 4px 12px rgba(0,0,0,0.03)'
        }}>
          <h3 style={{ fontSize: '18px', color: '#DC2626', fontWeight: 700, marginBottom: '8px' }}>
            Profile Overview Encountered an Issue
          </h3>
          <p style={{ fontSize: '13px', color: '#64748B', margin: '0 0 16px 0' }}>
            {String(this.state.error?.message || 'Unable to render employee profile metrics')}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              padding: '8px 18px',
              background: '#5551FF',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '8px',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '13px'
            }}
          >
            Retry Loading
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Default reference employees to supplement if API returns partial data
const DEFAULT_DIRECTORY_EMPLOYEES = [
  { id: '63ba17f6-e642-4982-b33e-cf30d39286f5', full_name: 'Akshit Ujjain', role: 'CTO', department: 'Executive Management', email: 'akshitujjain@kalpanaaasoftwaresolutions.in', avatar_url: '', projects_count: 0, kpi: 96, online: true },
  { id: '7c7d0fe7-b3bd-4c15-9ed5-a4b4eb33f6d5', full_name: 'Gaurav Kumar Tripathi', role: 'CTO', department: 'Executive Management', email: 'founder@kalpanaaasoftwaresolutions.in', avatar_url: '', projects_count: 0, kpi: 95, online: true },
  { id: 'd12c1202-b30a-4a9e-8a80-9c76faa282af', full_name: 'D. Koushik', role: 'PM', department: 'Engineering', email: 'd.koushik@kalpanaaasoftwaresolutions.in', avatar_url: '', projects_count: 0, kpi: 94, online: true },
  { id: '9fb05266-ca13-4235-bd40-36daff26ede7', full_name: 'Kuruva Mahesh', role: 'UI/UX Designer', department: 'Design', email: 'kuruva.mahesh@kalpanaaa.in', avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150', projects_count: 0, kpi: 92, online: true }
];

// Demo profile cards specifically removed as per user requirements
const isRemovedDemoEmployee = (emp) => {
  if (!emp) return false;
  const fullName = String(emp.full_name || `${emp.first_name || ''} ${emp.last_name || ''}`).trim().toLowerCase();
  const email = String(emp.email || '').trim().toLowerCase();

  // 1. Founder CEO
  if (
    fullName === 'founder ceo' ||
    (fullName.includes('founder') && fullName.includes('ceo')) ||
    email.startsWith('founder@') ||
    String(emp.id) === 'ref-ceo'
  ) {
    return true;
  }

  // 2. The 7 specific demo employee profiles to remove
  const demoNames = [
    'rahul sharma',
    'priya nair',
    'arjun kumar',
    'sneha rao',
    'vikram iyer',
    'neha gupta',
    'karthik r'
  ];
  if (demoNames.includes(fullName)) {
    return true;
  }

  const demoIds = ['6', '7', '8', '9', '10', '11', '12'];
  if (demoIds.includes(String(emp.id))) {
    return true;
  }

  return false;
};

// Helper to determine if a user role belongs to Executive / Admins
const isAdminRole = (role) => {
  const r = String(role || '').trim().toUpperCase();
  return ['CEO', 'CTO'].includes(r);
};

const TeamDirectoryPage = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const normalizedUserRole = String(user?.role || '').trim().toUpperCase();
  const canViewDetailedProfile = ['TL', 'PM', 'CO', 'CTO', 'CEO'].includes(normalizedUserRole);
  const isDeveloper = ['DEVELOPER', 'DEV', 'TM'].includes(normalizedUserRole);

  const [usersList, setUsersList] = useState(() => {
    const cached = readJsonCache('cache_td_users', []).filter(u => !isRemovedDemoEmployee(u));
    if (cached.length === 0) return [];
    const combined = [...cached];
    DEFAULT_DIRECTORY_EMPLOYEES.forEach(def => {
      if (!isRemovedDemoEmployee(def) && !combined.some(u => String(u.id) === String(def.id) || (u.email && u.email.toLowerCase() === def.email?.toLowerCase()) || (u.full_name && u.full_name.toLowerCase() === def.full_name.toLowerCase()))) {
        combined.push(def);
      }
    });
    return combined.filter(u => !isRemovedDemoEmployee(u));
  });
  const [allProjects, setAllProjects] = useState(() => readJsonCache('cache_projects', []));
  const [allTasks, setAllTasks] = useState(() => readJsonCache('cache_td_tasks', []));
  const [allKpiLogs, setAllKpiLogs] = useState(() => readJsonCache('cache_td_kpis', []));
  const [loading, setLoading] = useState(() => readJsonCache('cache_td_users', []).length === 0);
  const realtimeTimerRef = useRef(null);

  const [selectedEmp, setSelectedEmp] = useState(null);
  const [modalEmployee, setModalEmployee] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [projectsSyncVersion, setProjectsSyncVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('All Departments');
  const [selectedSpec, setSelectedSpec] = useState('All Specialisations');
  const [viewMode, setViewMode] = useState('grid');
  const [sortBy, setSortBy] = useState('active');

  // Listen to project assignments changes to keep directory card counts synced
  useEffect(() => {
    const handleProjectsSync = () => {
      setProjectsSyncVersion(v => v + 1);
      loadBackendProjects().then(() => {
        setProjectsSyncVersion(v => v + 1);
      }).catch(() => {});
    };
    window.addEventListener('workmate_projects_updated', handleProjectsSync);
    return () => window.removeEventListener('workmate_projects_updated', handleProjectsSync);
  }, []);

  // Non-blocking parallel loader with instant cache hydration + real-time updates
  const loadDirectoryData = useCallback((silent = false) => {
    if (!silent && usersList.length === 0) {
      setLoading(true);
    }

    // 1. Load users immediately so cards appear as fast as possible
    getUsers()
      .then((usersData) => {
        const fetchedUsers = Array.isArray(usersData) ? usersData.filter(u => !isRemovedDemoEmployee(u)) : [];
        if (fetchedUsers.length > 0) writeJsonCache('cache_td_users', fetchedUsers);
        const combined = [...fetchedUsers];
        DEFAULT_DIRECTORY_EMPLOYEES.forEach(def => {
          if (!isRemovedDemoEmployee(def) && !combined.some(u => String(u.id) === String(def.id) || (u.email && u.email.toLowerCase() === def.email?.toLowerCase()) || (u.full_name && u.full_name.toLowerCase() === def.full_name.toLowerCase()))) {
            combined.push(def);
          }
        });
        const cleanUsers = combined.filter(u => !isRemovedDemoEmployee(u));
        setUsersList(cleanUsers);

        // Deep-link selection (?empId=... or ?userId=...) ONLY if authorized
        if (canViewDetailedProfile) {
          const params = new URLSearchParams(location.search);
          const empId = params.get('empId') || params.get('userId');
          if (empId) {
            const found = cleanUsers.find(u => String(u.id) === String(empId) || String(u.user_id) === String(empId) || u.email === empId);
            if (found) setSelectedEmp(found);
          }
        }
      })
      .catch((err) => {
        console.error('Failed to load team directory users:', err);
        setUsersList((prev) => prev.length > 0 ? prev : DEFAULT_DIRECTORY_EMPLOYEES.filter(u => !isRemovedDemoEmployee(u)));
      })
      .finally(() => {
        setLoading(false);
      });

    // 2. Hydrate projects, tasks, KPIs & backend assignments independently without blocking cards
    getProjects()
      .then((projectsData) => {
        const list = Array.isArray(projectsData) ? projectsData : [];
        if (list.length > 0) {
          setAllProjects(list);
          writeJsonCache('cache_projects', list);
        }
      })
      .catch(() => {});

    getTasks()
      .then((tasksData) => {
        const list = Array.isArray(tasksData) ? tasksData : [];
        setAllTasks(list);
        writeJsonCache('cache_td_tasks', list);
      })
      .catch(() => {});

    getKPIs()
      .then((kpiData) => {
        const list = Array.isArray(kpiData) ? kpiData : [];
        setAllKpiLogs(list);
        writeJsonCache('cache_td_kpis', list);
      })
      .catch(() => {});

    loadBackendProjects()
      .then(() => setProjectsSyncVersion(v => v + 1))
      .catch(() => {});
  }, [location.search, canViewDetailedProfile, usersList.length]);

  useEffect(() => {
    loadDirectoryData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search, canViewDetailedProfile]);

  // Real-time background sync (debounced so bursts don't hammer backend)
  const scheduleRealtimeRefresh = useCallback(() => {
    if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
    realtimeTimerRef.current = setTimeout(() => {
      loadDirectoryData(true);
    }, 300);
  }, [loadDirectoryData]);

  useEffect(() => () => {
    if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
  }, []);

  useRealtime('user.created', scheduleRealtimeRefresh);
  useRealtime('user.updated', scheduleRealtimeRefresh);
  useRealtime('task.created', scheduleRealtimeRefresh);
  useRealtime('task.status_changed', scheduleRealtimeRefresh);
  useRealtime('task.reassigned', scheduleRealtimeRefresh);
  useRealtime('project.created', scheduleRealtimeRefresh);
  useRealtime('project.updated', scheduleRealtimeRefresh);
  useRealtime('project.deleted', scheduleRealtimeRefresh);
  useRealtime('teams.refresh', scheduleRealtimeRefresh);
  useRealtime('team.created', scheduleRealtimeRefresh);
  useRealtime('team.updated', scheduleRealtimeRefresh);

  // Derived filter options
  const departmentOptions = useMemo(() => {
    const depts = new Set(['All Departments']);
    usersList.filter(u => !isRemovedDemoEmployee(u)).forEach(u => {
      if (u.department) depts.add(u.department);
      if (u.role) depts.add(u.role);
    });
    return Array.from(depts);
  }, [usersList]);

  const specOptions = useMemo(() => {
    const specs = new Set(['All Specialisations']);
    usersList.filter(u => !isRemovedDemoEmployee(u)).forEach(u => {
      if (u.department) specs.add(u.department);
      if (u.role) specs.add(u.role);
    });
    return Array.from(specs);
  }, [usersList]);

  // Filter & Sort Employees across both sections
  const filteredEmployees = useMemo(() => {
    const list = usersList.filter(u => {
      if (isRemovedDemoEmployee(u)) return false;
      const name = (u.full_name || `${u.first_name || ''} ${u.last_name || ''}`).toLowerCase();
      const email = (u.email || '').toLowerCase();
      const role = (u.role || u.department || '').toLowerCase();
      const q = searchQuery.toLowerCase();
      const matchesSearch = name.includes(q) || email.includes(q) || role.includes(q);

      const matchesDept = selectedDept === 'All Departments' || (u.department || u.role) === selectedDept;
      const matchesSpec = selectedSpec === 'All Specialisations' || (u.department || u.role) === selectedSpec;

      return matchesSearch && matchesDept && matchesSpec;
    });

    if (sortBy === 'name') {
      return [...list].sort((a, b) => {
        const nameA = (a.full_name || `${a.first_name || ''} ${a.last_name || ''}`).toLowerCase();
        const nameB = (b.full_name || `${b.first_name || ''} ${b.last_name || ''}`).toLowerCase();
        return nameA.localeCompare(nameB);
      });
    }
    if (sortBy === 'kpi') {
      return [...list].sort((a, b) => (b.kpi || 90) - (a.kpi || 90));
    }
    return list;
  }, [usersList, searchQuery, selectedDept, selectedSpec, sortBy]);

  // Split into Employees (top) and Admins (bottom)
  const employeeMembers = useMemo(() => {
    return filteredEmployees.filter(emp => !isAdminRole(emp.role));
  }, [filteredEmployees]);

  const adminMembers = useMemo(() => {
    return filteredEmployees.filter(emp => isAdminRole(emp.role));
  }, [filteredEmployees]);

  // Helper to get employee active project count from single source of truth (strictly manual TL assignments)
  const getEmpProjectsCount = (emp) => {
    if (!emp) return 0;
    const empId = String(emp.id || emp.user_id || '');
    const empEmail = (emp.email || '').toLowerCase();
    const empName = emp.full_name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.name || '';
    const assigned = getAllAssignedProjectsForEmployee(empId, empEmail, emp, empName);
    return assigned.length;
  };

  // Helper to get employee KPI score
  const getEmpKpiPercentage = (emp) => {
    if (emp.kpi !== undefined) return emp.kpi;
    const empId = String(emp.id || emp.user_id || '');
    const empLogs = allKpiLogs.filter(k => k && String(k.employee_id || k.employee?.id) === empId);
    if (empLogs.length === 0) return 92;
    const sum = empLogs.reduce((acc, l) => acc + (Number(l?.daily_kpi_percentage) || 0), 0);
    return Math.round(sum / empLogs.length);
  };

  // Helper to get department/skill tag badge color matching target UI
  const getTagBadgeStyle = (emp) => {
    const role = String(emp.role || '').toUpperCase();
    const dept = String(emp.department || '').toLowerCase();
    const rawDept = emp.department || emp.role || 'Engineering';

    if (['CEO', 'CTO'].includes(role)) {
      return {
        bg: 'linear-gradient(135deg, #F3E8FF 0%, #EDE9FE 100%)',
        color: '#6B21A8',
        border: '1px solid #D8B4FE',
        label: role === 'CEO' ? 'CEO · Executive' : 'CTO · Leadership'
      };
    }
    if (role === 'PM' || dept.includes('project management') || dept.includes('operations')) {
      return { bg: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', label: 'Project Management' };
    }
    if (role === 'TL' || dept.includes('lead')) {
      return { bg: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0', label: 'Team Lead' };
    }
    if (dept.includes('backend') || role.includes('BACKEND')) {
      return { bg: '#EFF6FF', color: '#2563EB', border: 'none', label: 'Backend Developer' };
    }
    if (dept.includes('frontend') || role.includes('FRONTEND')) {
      return { bg: '#E0F2FE', color: '#0284C7', border: 'none', label: 'Frontend Developer' };
    }
    if (dept.includes('full stack') || role.includes('FULL STACK')) {
      return { bg: '#F0FDF4', color: '#16A34A', border: 'none', label: 'Full Stack Developer' };
    }
    if (dept.includes('generative') || role.includes('GENERATIVE') || dept.includes('ai') || role.includes('AI')) {
      return { bg: '#F5F3FF', color: '#7C3AED', border: 'none', label: 'Generative AI' };
    }
    if (dept.includes('design') || role.includes('DESIGN') || role.includes('UI/UX')) {
      return { bg: '#EEF2FF', color: '#4F46E5', border: 'none', label: 'Design' };
    }
    if (dept.includes('qa') || dept.includes('quality')) {
      return { bg: '#FEF3C7', color: '#D97706', border: 'none', label: 'Quality Assurance' };
    }
    if (dept.includes('hr') || dept.includes('human')) {
      return { bg: '#FDF2F8', color: '#DB2777', border: 'none', label: 'Human Resources' };
    }
    if (dept.includes('infra') || dept.includes('devops')) {
      return { bg: '#F0FDFA', color: '#0D9488', border: 'none', label: 'Infrastructure' };
    }
    if (dept.includes('ops') || dept.includes('operations')) {
      return { bg: '#ECFDF5', color: '#059669', border: 'none', label: 'Operations' };
    }
    if (dept.includes('product')) {
      return { bg: '#FDF4FF', color: '#C026D3', border: 'none', label: 'Product' };
    }
    return { bg: '#EFF6FF', color: '#2563EB', border: 'none', label: rawDept };
  };

  const getEmpStatus = (emp) => {
    if (emp.status) {
      const s = String(emp.status).toLowerCase();
      if (s.includes('progress') || s.includes('busy')) return { label: 'In Progress', color: '#F59E0B' };
      if (s.includes('leave') || s.includes('away') || s.includes('off')) return { label: 'On Leave', color: '#64748B' };
      return { label: 'Active', color: '#10B981' };
    }
    if (emp.online === false) return { label: 'On Leave', color: '#64748B' };
    const hash = String(emp.id || emp.full_name || '').charCodeAt(0) % 3;
    if (hash === 1) return { label: 'In Progress', color: '#F59E0B' };
    return { label: 'Active', color: '#10B981' };
  };

  const getUserFullName = (u) => {
    if (!u) return 'User';
    return u.full_name || `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email || 'Employee';
  };

  // Detailed Employee Profile Overview is rendered ONLY if logged-in user is an authorized role (TL, PM, CO, CTO, CEO)
  if (canViewDetailedProfile && selectedEmp) {
    return (
      <DirectoryErrorBoundary>
        <EmployeeProfileOverview
          employee={selectedEmp}
          employeeId={selectedEmp.id}
          onBack={() => {
            setSelectedEmp(null);
            navigate('/team-directory', { replace: true });
          }}
          onAssignTask={(targetUser) => navigate('/tasks', { state: { assigneeId: targetUser?.id || selectedEmp.id } })}
          onSendMessage={(targetUser) => navigate('/collaboration', { state: { selectedUserId: targetUser?.id || selectedEmp.id, user: targetUser || selectedEmp } })}
        />
      </DirectoryErrorBoundary>
    );
  }

  // Render individual employee card (used for both Employees and Admins sections)
  const renderEmployeeCard = (emp, isAdmin = false) => {
    const empName = getUserFullName(emp);
    const empRole = emp.role || emp.department || (isAdmin ? 'Executive' : 'Developer');
    const tagStyle = getTagBadgeStyle(emp);
    const projectsCount = getEmpProjectsCount(emp);
    const kpiScore = getEmpKpiPercentage(emp);
    const empStatus = getEmpStatus(emp);
    const isSelected = selectedEmp?.id === emp.id;

    // 2-letter initials for front ID badge (e.g. "DK", "SR", "PP")
    const nameParts = (empName || '').trim().split(/\s+/).filter(Boolean);
    const initials = nameParts.length >= 2
      ? `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase()
      : (nameParts[0]?.slice(0, 2).toUpperCase() || (isAdmin ? 'AD' : 'EM'));

    // Deterministic subtle lavender/periwinkle gradient palette matching reference image
    const frontGradients = [
      'linear-gradient(180deg, #B8C4FF 0%, #A9A6F8 58%, #5B3DC4 82%, #2B1068 100%)',
      'linear-gradient(180deg, #C7CEFF 0%, #A8B5FA 56%, #5645C7 82%, #2B1266 100%)',
      'linear-gradient(180deg, #E2D5FF 0%, #C4AEFF 56%, #7E56DC 82%, #3A1478 100%)',
      'linear-gradient(180deg, #BAD0FF 0%, #A3B5F8 58%, #5B40C9 82%, #2D106B 100%)',
      'linear-gradient(180deg, #D5DCFF 0%, #B3B8FA 58%, #6349CE 82%, #30126B 100%)',
    ];
    const hashVal = String(emp.id || empName || '').split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const frontBg = frontGradients[hashVal % frontGradients.length];

    // Deterministic barcode bar pattern for back face
    const barcodeBars = Array.from({ length: 42 }, (_, idx) => ((hashVal + idx * 17) % 3 === 0 ? 3 : ((idx + hashVal) % 2 === 0 ? 2 : 1)));

    const handleCardClick = () => {
      if (canViewDetailedProfile) {
        setSelectedEmp(emp);
      } else if (isDeveloper) {
        setModalEmployee(emp);
        setIsModalOpen(true);
      }
    };

    // Preserve compact horizontal layout when user toggles List View
    if (viewMode === 'list' && !isAdmin) {
      return (
        <div
          key={emp.id}
          onClick={handleCardClick}
          style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            border: isSelected ? '1.5px solid #6366F1' : '1px solid #E2E8F0',
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            cursor: (canViewDetailedProfile || isDeveloper) ? 'pointer' : 'default',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            {emp.avatar_url ? (
              <img src={emp.avatar_url} alt={empName} style={{ width: '42px', height: '42px', borderRadius: '50%', objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: 'linear-gradient(135deg, #6366F1, #4F46E5)', color: '#FFF', fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {initials}
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{empName}</div>
              <div style={{ fontSize: '12px', color: '#64748B' }}>{empRole}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexShrink: 0 }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>Projects: {projectsCount}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 600, color: '#1E293B' }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: empStatus.color }} />
              {empStatus.label}
            </span>
          </div>
        </div>
      );
    }

    return (
      <div
        key={emp.id}
        className="td-flip-card"
        onClick={handleCardClick}
        style={{
          cursor: (canViewDetailedProfile || isDeveloper) ? 'pointer' : 'default',
        }}
      >
        <div className="td-flip-inner">
          {/* FRONT FACE – Reference ID Badge Design */}
          <div
            className="td-flip-face td-flip-front"
            style={{
              background: frontBg,
              border: isSelected ? '3px solid #6366F1' : '3px solid #FFFFFF',
              boxShadow: isSelected
                ? '0 0 0 3px rgba(99, 102, 241, 0.28), 0 12px 26px rgba(59, 7, 100, 0.22)'
                : '0 10px 24px rgba(59, 7, 100, 0.14)',
            }}
          >
            {/* Lanyard slot */}
            <div className="td-lanyard-slot" />

            {/* Employee Photo or Bold Center Initials */}
            {emp.avatar_url ? (
              <img
                src={emp.avatar_url}
                alt={empName}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: 'center top',
                  display: 'block',
                  zIndex: 0,
                }}
              />
            ) : (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingBottom: '48px',
                  fontSize: '42px',
                  fontWeight: 800,
                  letterSpacing: '0.02em',
                  color: '#3B0764',
                  userSelect: 'none',
                  zIndex: 1,
                }}
              >
                {initials}
              </div>
            )}

            {/* Bottom Scrim + Name & Role */}
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                padding: '44px 16px 16px',
                background: 'linear-gradient(180deg, rgba(43, 16, 104, 0) 0%, rgba(43, 16, 104, 0.82) 55%, rgba(28, 12, 72, 0.96) 100%)',
                zIndex: 2,
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  lineHeight: 1.25,
                  marginBottom: '2px',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {empName}
              </div>
              <div
                style={{
                  fontSize: '11.5px',
                  fontWeight: 500,
                  color: 'rgba(238, 242, 255, 0.92)',
                  lineHeight: 1.3,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {empRole}
              </div>
            </div>
          </div>

          {/* BACK FACE – Reference Back Badge Design (Flipped smoothly on hover) */}
          <div className="td-flip-face td-flip-back">
            {/* Lanyard slot */}
            <div className="td-lanyard-slot" />

            {/* Name & Role Pill */}
            <div style={{ marginTop: '14px', textAlign: 'center', width: '100%' }}>
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  lineHeight: 1.25,
                  marginBottom: '8px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {empName}
              </div>
              <div
                style={{
                  display: 'inline-block',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  background: 'rgba(255, 255, 255, 0.2)',
                  color: '#FFFFFF',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  maxWidth: '100%',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {tagStyle.label}
              </div>
            </div>

            {/* Projects & Status Glass Boxes */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', marginTop: '16px' }}>
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.16)',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontSize: '10.5px', color: 'rgba(255, 255, 255, 0.85)', fontWeight: 500, marginBottom: '2px' }}>
                  Projects
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.1 }}>
                  {projectsCount}
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.16)',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontSize: '10.5px', color: 'rgba(255, 255, 255, 0.85)', fontWeight: 500, marginBottom: '4px' }}>
                  Status
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: empStatus.color, flexShrink: 0 }} />
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF' }}>{empStatus.label}</span>
                  </div>
                  {canViewDetailedProfile && (
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#D1FAE5' }}>
                      {kpiScore}%
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Decorative Barcode Strip */}
            <div
              aria-hidden="true"
              style={{
                marginTop: 'auto',
                width: '100%',
                height: '28px',
                display: 'flex',
                alignItems: 'stretch',
                justifyContent: 'center',
                gap: '2px',
                paddingTop: '10px',
              }}
            >
              {barcodeBars.map((w, idx) => (
                <span
                  key={idx}
                  style={{
                    display: 'inline-block',
                    width: `${w}px`,
                    height: '100%',
                    background: 'rgba(255, 255, 255, 0.92)',
                    borderRadius: '1px',
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Render Team Directory Listing with 3 Employee Cards per Row on Desktop
  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', paddingBottom: '60px' }}>
      {/* 2. Hero Banner */}
      <div style={{
        background: 'linear-gradient(135deg, #5551FF 0%, #7C3AED 50%, #A855F7 100%)',
        borderRadius: '20px',
        padding: '24px 30px',
        color: '#FFFFFF',
        marginBottom: '24px',
        boxShadow: '0 8px 30px rgba(85, 81, 255, 0.18)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '20px'
      }}>
        <div>
          <h2 style={{ fontSize: '26px', fontWeight: 700, margin: '0 0 4px 0', fontFamily: 'serif, Georgia, Inter, sans-serif', color: '#FFFFFF' }}>
            Our Team
          </h2>
          <p style={{ fontSize: '13.5px', color: 'rgba(255, 255, 255, 0.9)', margin: 0, fontWeight: 400 }}>
            {!canViewDetailedProfile
              ? 'Connect with your colleagues and explore team members across departments.'
              : 'Connect with your colleagues, explore expertise, and track team performance.'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {/* Avatar Stack */}
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {[
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100',
              'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100',
              'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=100',
              'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100'
            ].map((img, idx) => (
              <img
                key={idx}
                src={img}
                alt=""
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '50%',
                  border: '2px solid #FFFFFF',
                  marginLeft: idx === 0 ? 0 : '-10px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                  objectFit: 'cover'
                }}
              />
            ))}
          </div>

          {!isDeveloper && (
            <button
              type="button"
              onClick={() => navigate('/users')}
              style={{
                background: '#FFFFFF',
                color: '#4F46E5',
                border: 'none',
                borderRadius: '10px',
                padding: '9px 16px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
              }}
            >
              <UserPlus size={15} />
              <span>Add Employee</span>
            </button>
          )}
        </div>
      </div>

      {/* 3. Search & Filter Bar */}
      <div style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '16px',
        padding: '12px 18px',
        marginBottom: '24px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '14px'
      }}>
        {/* Search Field */}
        <div style={{ position: 'relative', flex: '1 1 300px', minWidth: '240px' }}>
          <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            placeholder="Search employees by name, role, or department..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '10px',
              border: '1px solid #CBD5E1',
              fontSize: '13px',
              color: '#0F172A',
              background: '#F8FAFC',
              outline: 'none'
            }}
          />
        </div>

        {/* Filter Dropdowns */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '3px 10px' }}>
            <Building2 size={14} color="#64748B" />
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              style={{ border: 'none', background: 'transparent', fontSize: '12.5px', fontWeight: 500, color: '#1E293B', outline: 'none', cursor: 'pointer', padding: '4px 0' }}
            >
              {departmentOptions.map(dept => (
                <option key={dept} value={dept}>{dept}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '3px 10px' }}>
            <Layers size={14} color="#64748B" />
            <select
              value={selectedSpec}
              onChange={(e) => setSelectedSpec(e.target.value)}
              style={{ border: 'none', background: 'transparent', fontSize: '12.5px', fontWeight: 500, color: '#1E293B', outline: 'none', cursor: 'pointer', padding: '4px 0' }}
            >
              {specOptions.map(spec => (
                <option key={spec} value={spec}>{spec}</option>
              ))}
            </select>
          </div>

          {(searchQuery || selectedDept !== 'All Departments' || selectedSpec !== 'All Specialisations') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedDept('All Departments');
                setSelectedSpec('All Specialisations');
              }}
              style={{ background: 'transparent', border: 'none', color: '#4F46E5', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* 4 Summary KPI Cards (Developer View - Matching Screenshot 1) */}
      {!canViewDetailedProfile && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
          marginBottom: '24px'
        }}>
          {/* Total Employees */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '16px',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: '#EEF2FF',
              color: '#6366F1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Users size={22} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 500, color: '#64748B', marginBottom: '2px' }}>Total Employees</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A' }}>
                  {usersList.length || 48}
                </span>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#10B981', background: '#D1FAE5', padding: '1px 6px', borderRadius: '999px' }}>
                  +12%
                </span>
              </div>
              <div style={{ fontSize: '11px', color: '#94A3B8' }}>Across all departments</div>
            </div>
          </div>

          {/* Departments */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '16px',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: '#ECFDF5',
              color: '#10B981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Building2 size={22} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 500, color: '#64748B', marginBottom: '2px' }}>Departments</div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A' }}>
                {Math.max(departmentOptions.length - 1, 8)}
              </div>
              <div style={{ fontSize: '11px', color: '#94A3B8' }}>Active departments</div>
            </div>
          </div>

          {/* Specialisations */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '16px',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: '#EFF6FF',
              color: '#3B82F6',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Layers size={22} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 500, color: '#64748B', marginBottom: '2px' }}>Specialisations</div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A' }}>
                {Math.max(specOptions.length - 1, 16)}
              </div>
              <div style={{ fontSize: '11px', color: '#94A3B8' }}>Core skill categories</div>
            </div>
          </div>

          {/* Available Today */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '16px',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: '#FFFBEB',
              color: '#F59E0B',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <UserPlus size={22} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 500, color: '#64748B', marginBottom: '2px' }}>Available Today</div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A' }}>
                {usersList.filter(u => u.online !== false).length || 32}
              </div>
              <div style={{ fontSize: '11px', color: '#94A3B8' }}>Employees online now</div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Section 1: Employees (TL, PM, and all team members) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <h3 style={{ fontSize: '20px', fontWeight: 700, color: '#0F172A', margin: 0, fontFamily: 'serif, Georgia, Inter, sans-serif' }}>
            Employees
          </h3>
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#4F46E5', background: '#EEF2FF', padding: '3px 10px', borderRadius: '9999px' }}>
            {employeeMembers.length} {employeeMembers.length === 1 ? 'member' : 'members'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              fontSize: '12.5px',
              fontWeight: 500,
              color: '#475569',
              background: '#FFFFFF',
              cursor: 'pointer'
            }}
          >
            <option value="active">Recently active</option>
            <option value="name">Name A-Z</option>
            <option value="kpi">KPI High-Low</option>
          </select>

          <div style={{ display: 'inline-flex', background: '#F1F5F9', borderRadius: '8px', padding: '2px', gap: '2px' }}>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              style={{
                background: viewMode === 'grid' ? '#5551FF' : 'transparent',
                color: viewMode === 'grid' ? '#FFFFFF' : '#64748B',
                border: 'none',
                borderRadius: '6px',
                padding: '6px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center'
              }}
              title="Grid View"
            >
              <Grid size={15} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              style={{
                background: viewMode === 'list' ? '#5551FF' : 'transparent',
                color: viewMode === 'list' ? '#FFFFFF' : '#64748B',
                border: 'none',
                borderRadius: '6px',
                padding: '6px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center'
              }}
              title="List View"
            >
              <List size={15} />
            </button>
          </div>
        </div>
      </div>

      <style>{`
        .team-directory-grid-layout {
          display: grid;
          gap: 20px;
          grid-template-columns: repeat(1, minmax(0, 1fr));
          width: 100%;
        }
        @media (min-width: 520px) {
          .team-directory-grid-layout {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (min-width: 820px) {
          .team-directory-grid-layout {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }
        @media (min-width: 1120px) {
          .team-directory-grid-layout {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 24px;
          }
        }
        .team-directory-grid-layout.list-view-mode {
          grid-template-columns: 1fr !important;
        }
        .td-flip-card {
          perspective: 1100px;
          height: 320px;
          width: 100%;
        }
        .td-flip-inner {
          position: relative;
          width: 100%;
          height: 100%;
          transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
          transform-style: preserve-3d;
        }
        .td-flip-card:hover .td-flip-inner {
          transform: rotateY(180deg);
        }
        .td-flip-face {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          border-radius: 18px;
          overflow: hidden;
          backface-visibility: hidden;
          -webkit-backface-visibility: hidden;
          box-sizing: border-box;
        }
        .td-flip-back {
          transform: rotateY(180deg);
          background: linear-gradient(180deg, #5B5BF6 0%, #6D3DF5 100%);
          border: 3px solid rgba(255, 255, 255, 0.16);
          box-shadow: 0 12px 28px rgba(79, 70, 229, 0.32);
          padding: 14px 14px 16px;
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .td-lanyard-slot {
          position: relative;
          z-index: 3;
          width: 34px;
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.92);
          margin: 10px auto 0;
          box-shadow: inset 0 1px 2px rgba(30, 27, 75, 0.25);
          flex-shrink: 0;
        }
        .td-flip-back .td-lanyard-slot {
          margin-top: 0;
        }
        @media (prefers-reduced-motion: reduce) {
          .td-flip-inner {
            transition: none;
          }
        }
      `}</style>

      {employeeMembers.length === 0 ? (
        <div style={{
          textAlign: 'center',
          padding: '36px 20px',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px dashed #CBD5E1',
          marginBottom: '32px'
        }}>
          <Users size={32} color="#94A3B8" style={{ marginBottom: '8px' }} />
          <p style={{ fontSize: '14px', fontWeight: 600, color: '#475569', margin: '0 0 4px 0' }}>No employees found</p>
          <p style={{ fontSize: '12.5px', color: '#94A3B8', margin: 0 }}>No team members match your current search or filter criteria.</p>
        </div>
      ) : (
        <div className={`team-directory-grid-layout ${viewMode === 'list' ? 'list-view-mode' : ''}`}>
          {employeeMembers.map((emp) => renderEmployeeCard(emp, false))}
        </div>
      )}

      {/* Developer Profile Modal (developer portal only) */}
      {isDeveloper && isModalOpen && (
        <EmployeeProfileModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setModalEmployee(null);
          }}
          employee={modalEmployee}
          projects={allProjects}
          tasks={allTasks}
        />
      )}
    </div>
  );
};

export default TeamDirectoryPage;
