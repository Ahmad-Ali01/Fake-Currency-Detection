import React, { useState, useEffect, useRef } from "react";

const getApiBase = () => {
  let envBase = import.meta.env.VITE_API_BASE;
  if (envBase) {
    // Strip accidental newlines, carriage returns, spaces, and trailing slashes
    envBase = String(envBase).trim().replace(/[\r\n\s]+/g, "").replace(/\/+$/, "");
  }
  if (envBase && envBase.startsWith("http")) {
    return envBase;
  }
  // If hosted on Render, automatically route to deployed backend
  if (typeof window !== "undefined" && window.location.hostname.includes("onrender.com")) {
    return "https://notecheck-backend.onrender.com";
  }
  return "http://127.0.0.1:8000";
};

const API_BASE = getApiBase();

export default function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [backendOnline, setBackendOnline] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [viewTab, setViewTab] = useState("cropped"); // "cropped" or "original"
  const fileInputRef = useRef(null);
  // --- auth state ---
  const [token, setToken] = useState(() => localStorage.getItem("jaaltaka_token") || "");
  const [refreshToken, setRefreshToken] = useState(() => localStorage.getItem("jaaltaka_refresh_token") || "");
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("jaaltaka_user") || "null"); } catch { return null; }
  });
  const [authMode, setAuthMode] = useState("login"); // login | register
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [authLoading, setAuthLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [adminStats, setAdminStats] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: "", email: "", current_password: "" });
  const [passwordForm, setPasswordForm] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");
  const [settingsError, setSettingsError] = useState("");


  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (token) {
      fetchMe();
      fetchHistory();
    }
    // eslint-disable-next-line
  }, [token]);

  const authHeaders = (t = token) => ({ Authorization: `Bearer ${t}` });

  const refreshTokens = async () => {
    const curRefresh = localStorage.getItem("jaaltaka_refresh_token");
    if (!curRefresh) {
      logout();
      return null;
    }
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: curRefresh }),
      });
      if (!res.ok) {
        logout();
        return null;
      }
      const data = await res.json();
      setToken(data.access_token);
      setRefreshToken(data.refresh_token);
      localStorage.setItem("jaaltaka_token", data.access_token);
      localStorage.setItem("jaaltaka_refresh_token", data.refresh_token);
      return data.access_token;
    } catch {
      logout();
      return null;
    }
  };

  const authFetch = async (url, options = {}) => {
    let currentTok = token || localStorage.getItem("jaaltaka_token");
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${currentTok}`,
    };
    let res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      const newTok = await refreshTokens();
      if (newTok) {
        const retryHeaders = {
          ...(options.headers || {}),
          Authorization: `Bearer ${newTok}`,
        };
        res = await fetch(url, { ...options, headers: retryHeaders });
      }
    }
    return res;
  };

  const checkHealth = async () => {
    try {
      const res = await fetch(`${API_BASE}/health`);
      if (res.ok) {
        const data = await res.json();
        setBackendOnline(data.model_loaded ? "ready" : "no-model");
      } else {
        setBackendOnline("offline");
      }
    } catch {
      setBackendOnline("offline");
    }
  };

  const saveSession = (tok, refTok, usr) => {
    setToken(tok);
    if (refTok) {
      setRefreshToken(refTok);
      localStorage.setItem("jaaltaka_refresh_token", refTok);
    }
    setUser(usr);
    localStorage.setItem("jaaltaka_token", tok);
    localStorage.setItem("jaaltaka_user", JSON.stringify(usr));
  };

  const logout = () => {
    setToken("");
    setRefreshToken("");
    setUser(null);
    setHistory([]);
    setAdminStats(null);
    setShowSettings(false);
    localStorage.removeItem("jaaltaka_token");
    localStorage.removeItem("jaaltaka_refresh_token");
    localStorage.removeItem("jaaltaka_user");
  };

  const fetchMe = async () => {
    try {
      const res = await authFetch(`${API_BASE}/auth/me`);
      if (res.status === 401) { logout(); return; }
      if (res.ok) {
        const me = await res.json();
        setUser(me);
        localStorage.setItem("jaaltaka_user", JSON.stringify(me));
        if (me.role === "admin") fetchAdminStats();
      }
    } catch { /* ignore */ }
  };

  const fetchHistory = async () => {
    try {
      const res = await authFetch(`${API_BASE}/history?limit=10`);
      if (res.ok) setHistory(await res.json());
    } catch { /* ignore */ }
  };

  const fetchAdminStats = async () => {
    try {
      const res = await authFetch(`${API_BASE}/admin/overview`);
      if (res.ok) setAdminStats(await res.json());
    } catch { /* ignore */ }
  };

  const openSettings = () => {
    setProfileForm({ name: user?.name || "", email: user?.email || "", current_password: "" });
    setPasswordForm({ current_password: "", new_password: "", confirm_password: "" });
    setSettingsMessage("");
    setSettingsError("");
    setShowSettings(true);
  };

  const updateProfile = async (e) => {
    e.preventDefault();
    setSettingsBusy(true);
    setSettingsError("");
    setSettingsMessage("");
    try {
      const res = await authFetch(`${API_BASE}/admin/profile`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profileForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Unable to update profile.");
      if (data.login_required) {
        logout();
        setShowSettings(false);
        setAuthMode("login");
        setAuthForm({ name: "", email: data.user.email, password: "" });
        setError("Profile updated. Please sign in with your new email.");
      } else {
        setUser(data.user);
        localStorage.setItem("jaaltaka_user", JSON.stringify(data.user));
        setProfileForm(prev => ({ ...prev, current_password: "" }));
        setSettingsMessage("Profile updated successfully.");
      }
    } catch (err) { setSettingsError(err.message); }
    finally { setSettingsBusy(false); }
  };

  const updatePassword = async (e) => {
    e.preventDefault();
    setSettingsError("");
    setSettingsMessage("");
    if (passwordForm.new_password !== passwordForm.confirm_password) {
      setSettingsError("New passwords do not match."); return;
    }
    setSettingsBusy(true);
    try {
      const res = await authFetch(`${API_BASE}/admin/change-password`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: passwordForm.current_password, new_password: passwordForm.new_password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Unable to change password.");
      logout();
      setShowSettings(false);
      setAuthMode("login");
      setAuthForm({ name: "", email: user.email, password: "" });
      setError("Password updated. Please sign in with your new password.");
    } catch (err) { setSettingsError(err.message); }
    finally { setSettingsBusy(false); }
  };

  const handleAuth = async (e) => {
    e?.preventDefault();
    setAuthLoading(true);
    setError(null);
    try {
      const endpoint = authMode === "login" ? "/auth/login" : "/auth/register";
      const body = authMode === "login"
        ? { email: authForm.email, password: authForm.password }
        : { name: authForm.name, email: authForm.email, password: authForm.password };
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Authentication failed");
      saveSession(data.access_token, data.refresh_token, data.user);
      fetchHistory();
      if (data.user?.role === "admin") fetchAdminStats();
    } catch (err) {
      setError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const processFile = (file) => {
    if (!file || !file.type.startsWith("image/")) {
      setError("Please select a valid image file (JPG, PNG, WebP)");
      return;
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setResult(null);
    setError(null);
    setViewTab("cropped");
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    if (!token) { setError("Please login first."); return; }

    setLoading(true);
    setError(null);

    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
      const response = await authFetch(`${API_BASE}/predict`, {
        method: "POST",
        body: formData,
      });

      if (response.status === 401) {
        logout();
        throw new Error("Session expired. Please login again.");
      }

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.detail || `Server error (${response.status})`);
      }

      const data = await response.json();
      setResult(data);
      if (data.note_detected_and_cropped) {
        setViewTab("cropped");
      }
      fetchHistory();
      if (user?.role === "admin") fetchAdminStats();
    } catch (err) {
      setError(err.message || "Failed to analyze banknote image");
    } finally {
      setLoading(false);
    }
  };

  const resetAll = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const isGenuine = result?.prediction?.toLowerCase() === "genuine";

  const scansTotal = adminStats?.total_scans ?? history.length;
  const fakeTotal = adminStats?.fake_count ?? history.filter((h) => h.prediction === "counterfeit").length;
  const genuineTotal = Math.max(0, scansTotal - fakeTotal);
  const BanknoteMark = ({ size = 36 }) => (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="4" y="10" width="40" height="28" rx="6" fill="#143F76" stroke="#5AB4FF" strokeWidth="1.6"/>
      <rect x="9" y="15" width="30" height="18" rx="3" stroke="#A6D9FF" strokeWidth="1.5"/>
      <circle cx="24" cy="24" r="6" fill="#5AB4FF" fillOpacity=".2" stroke="#8DCCFF" strokeWidth="1.4"/>
      <path d="M21 24h6M24 21v6" stroke="#D6EFFF" strokeWidth="1.6" strokeLinecap="round"/>
      <path d="M12 24h3M33 24h3" stroke="#8DCCFF" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );

  return (
    <div className="fn-app">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap');
        :root {color-scheme:dark} * {box-sizing:border-box}
        body {margin:0;background:#060d19;color:#eaf2ff;font-family:'DM Sans',system-ui,sans-serif}
        button,input {font:inherit} button {cursor:pointer} button:disabled {cursor:not-allowed}
        .fn-app {min-height:100vh;background:radial-gradient(ellipse at 70% -15%,#142c50 0%,transparent 50%),#060d19;color:#eaf2ff}
        .fn-top {height:78px;border-bottom:1px solid #1b2b41;background:rgba(8,17,31,.9);display:flex;align-items:center;justify-content:space-between;padding:0 max(24px,calc((100vw - 1320px)/2));gap:20px}
        .fn-brand {display:flex;align-items:center;gap:12px}.fn-brand strong {font:800 20px Manrope,sans-serif;letter-spacing:-.7px}.fn-brand small {display:block;color:#6e8eaf;font-size:11px;letter-spacing:1.8px;margin-top:3px}
        .fn-brandmark {width:48px;height:48px;border:1px solid #2d5780;border-radius:14px;background:linear-gradient(145deg,#153456,#0a192e);display:grid;place-items:center}
        .fn-topright {display:flex;align-items:center;gap:12px;flex-wrap:wrap}.fn-pill {display:flex;align-items:center;gap:8px;border:1px solid #253a55;border-radius:30px;padding:9px 13px;color:#b5c8de;background:#0e1b2e;font-size:12px}
        .fn-dot {height:8px;width:8px;border-radius:50%;display:inline-block;background:#22c55e;box-shadow:0 0 12px #22c55e70}.fn-dot.off {background:#fb7185;box-shadow:none}
        .fn-user {font-size:13px;color:#a8bfda}.fn-shell {max-width:1320px;margin:auto;padding:35px 24px 70px}
        .fn-eyebrow {font-size:11px;letter-spacing:2.2px;font-weight:800;color:#59b5ff;text-transform:uppercase;margin:0 0 11px}
        .fn-title {font:800 clamp(27px,3vw,38px) Manrope,sans-serif;letter-spacing:-1.4px;margin:0 0 8px}.fn-muted {color:#8fa8c4;font-size:14px;line-height:1.65;margin:0}
        .fn-hero {display:flex;justify-content:space-between;align-items:center;gap:24px;margin-bottom:30px}.fn-hero-right {color:#8fa8c4;font-size:12px;border:1px solid #253a55;padding:12px 15px;border-radius:12px;background:#101e31}
        .fn-stats {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-bottom:22px}
        .fn-stat {border:1px solid #23354d;border-radius:16px;background:linear-gradient(135deg,#132238,#0b1729);padding:21px;min-height:115px}
        .fn-stat-label {font-size:12px;color:#9db3cc;margin-bottom:13px}.fn-stat-value {font:800 29px Manrope,sans-serif;letter-spacing:-1px}.fn-stat-foot {font-size:11px;color:#6d8eaf;margin-top:6px}
        .fn-grid {display:grid;grid-template-columns:1.1fr 1fr;gap:20px}.fn-panel {background:linear-gradient(160deg,#101f33,#0b1728);border:1px solid #243852;border-radius:19px;padding:25px;min-width:0;box-shadow:0 12px 38px #00000020}
        .fn-panelhead {display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:9px}.fn-panel h2 {font:800 18px Manrope,sans-serif;letter-spacing:-.45px;margin:0}.fn-panel .fn-muted {margin-bottom:21px}
        .fn-chip {font-size:11px;padding:6px 10px;border:1px solid #285480;border-radius:8px;background:#102b49;color:#7cc6ff;white-space:nowrap}
        .fn-drop {min-height:260px;border:1.5px dashed #315374;border-radius:15px;background:linear-gradient(145deg,#0c2038,#0a182a);display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:24px;transition:.2s}
        .fn-drop:hover {border-color:#61b8ff;background:#102842}.fn-upload-icon {width:64px;height:64px;display:grid;place-items:center;background:#15395e;border:1px solid #295f91;border-radius:18px;font-size:29px;margin-bottom:16px}
        .fn-drop strong {font:700 15px Manrope,sans-serif}.fn-drop span {color:#7e9ab8;font-size:12px;margin-top:8px}.fn-preview {width:100%;height:245px;object-fit:contain;background:#060e1a;border:1px solid #263c56;border-radius:13px}
        .fn-btn {background:linear-gradient(100deg,#1685eb,#3577e6);color:white;border:1px solid #4399ff;border-radius:11px;padding:13px 18px;font-weight:800;font-size:13px;box-shadow:0 8px 22px #0871d029;transition:filter .15s}
        .fn-btn:hover:not(:disabled) {filter:brightness(1.13)}.fn-btn:disabled {opacity:.5}.fn-btn-outline {background:#15263d;border:1px solid #35506c;color:#d7e8fa;box-shadow:none}
        .fn-actions {display:flex;gap:10px;margin-top:15px}.fn-actions .fn-btn:first-child {flex:1}
        .fn-empty {min-height:260px;display:flex;align-items:center;justify-content:center;flex-direction:column;text-align:center;border:1px solid #21364e;border-radius:14px;background:#0a1728;padding:20px}
        .fn-empty-icon {width:68px;height:68px;border-radius:50%;display:grid;place-items:center;background:#142b46;font-size:30px;margin-bottom:18px}.fn-empty strong {font:700 16px Manrope,sans-serif;margin-bottom:8px}.fn-empty p {color:#829cb9;font-size:13px;max-width:290px;line-height:1.6}
        .fn-banner {border-radius:14px;padding:19px;display:flex;align-items:center;gap:13px;border:1px solid #24563e;background:#0d3029;margin-bottom:18px}.fn-banner.fake {border-color:#783b47;background:#341a27}.fn-banner strong {display:block;font:800 17px Manrope,sans-serif}.fn-banner small {color:#b9d0d8;font-size:12px}
        .fn-progress-row {margin:15px 0}.fn-progress-head {display:flex;justify-content:space-between;color:#abc0d8;font-size:12px;margin-bottom:9px}.fn-track {height:9px;border-radius:10px;background:#263a51;overflow:hidden}.fn-fill {height:100%;border-radius:10px;transition:width .4s}
        .fn-detail {display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}.fn-detail div {background:#0b192a;border:1px solid #263951;border-radius:11px;padding:14px}.fn-detail small {display:block;color:#7896b4;font-size:11px;margin-bottom:8px}.fn-detail strong {font-size:13px}
        .fn-bottom {display:grid;grid-template-columns:1.1fr 1fr;gap:20px;margin-top:20px}.fn-history {display:flex;justify-content:space-between;align-items:center;gap:10px;padding:13px 0;border-bottom:1px solid #24364b;font-size:12px}.fn-history:last-child {border-bottom:0}.fn-history strong {text-transform:capitalize}
        .fn-alert {margin-top:15px;background:#361c29;border:1px solid #88445a;color:#ffc0cc;border-radius:11px;padding:13px;font-size:13px;line-height:1.5}
        .fn-auth-wrap {min-height:calc(100vh - 78px);display:grid;grid-template-columns:1.1fr 1fr;max-width:1320px;margin:auto;padding:60px 24px;gap:70px;align-items:center}
        .fn-auth-hero {padding:30px 15px}.fn-auth-hero h1 {font:800 clamp(35px,4.5vw,61px)/1.12 Manrope,sans-serif;letter-spacing:-2.2px;margin:18px 0}.fn-accent {color:#5ab7ff}.fn-auth-hero p {color:#99b1cd;font-size:16px;line-height:1.85;max-width:490px}
        .fn-auth-feature {margin-top:35px;display:flex;gap:12px;align-items:center;color:#bbd0e6;font-size:13px}.fn-feature-icon {background:#143b61;border:1px solid #275c8c;padding:11px;border-radius:12px}
        .fn-auth-card {max-width:455px;width:100%;margin:auto;background:linear-gradient(160deg,#13243b,#0b182a);border:1px solid #2b4260;border-radius:22px;padding:36px;box-shadow:0 24px 65px #0006}
        .fn-auth-card h2 {font:800 26px Manrope,sans-serif;margin:0 0 7px}.fn-auth-card .fn-muted {margin-bottom:26px}
        .fn-field {display:block;margin-bottom:17px}.fn-field span {display:block;color:#b2c6dd;font-size:12px;font-weight:700;margin-bottom:8px}.fn-input {width:100%;border-radius:10px;border:1px solid #34506b;background:#0a1728;color:#eaf3ff;padding:13px 14px;outline:none;font-size:14px}.fn-input:focus {border-color:#54adff;box-shadow:0 0 0 3px #1e87db33}
        .fn-auth-card .fn-btn {width:100%;margin-top:6px}.fn-link {display:block;margin:21px auto 0;background:transparent;border:0;color:#72c3ff;font-weight:700;font-size:13px}
        .fn-note {font-size:11px;color:#6d8aa9;margin-top:20px;line-height:1.7}.fn-mini-tabs {display:flex;gap:7px;margin-bottom:10px}.fn-mini-tabs button {flex:1;padding:9px 10px;border-radius:9px;border:1px solid #2c4661;background:#0d1e32;color:#8ea9c4;font-size:12px}.fn-mini-tabs button.active {color:#a3d9ff;background:#15385a;border-color:#3676ad}
        @media(max-width:950px){.fn-stats {grid-template-columns:repeat(2,1fr)}.fn-grid,.fn-bottom,.fn-auth-wrap {grid-template-columns:1fr}.fn-auth-wrap {gap:20px;padding-top:25px}.fn-auth-hero {padding:15px}.fn-auth-card {max-width:560px}}
        @media(max-width:600px){.fn-top {height:auto;min-height:72px;padding:13px 16px}.fn-brand strong {font-size:17px}.fn-brand small {font-size:9px}.fn-topright {justify-content:flex-end}.fn-user {display:none}.fn-shell {padding:25px 14px}.fn-stats {gap:10px}.fn-stat {padding:15px;min-height:100px}.fn-stat-value {font-size:24px}.fn-panel {padding:18px}.fn-hero {align-items:flex-start;flex-direction:column}.fn-hero-right {display:none}.fn-auth-card {padding:25px 20px}.fn-auth-wrap {padding:20px 14px 45px}.fn-detail {gap:8px}.fn-history {flex-wrap:wrap}}
      `}</style>
      <header className="fn-top">
        <div className="fn-brand"><div className="fn-brandmark"><BanknoteMark /></div><div><strong>FakeNote <span className="fn-accent">Detector</span></strong><small>AI BANKNOTE AUTHENTICATION</small></div></div>
        <div className="fn-topright"><div className="fn-pill"><span className={`fn-dot ${backendOnline !== "ready" ? "off" : ""}`} />{backendOnline === "ready" ? "AI Engine Online" : backendOnline === "no-model" ? "Model Unavailable" : "Engine Offline"}</div>{user && <><span className="fn-user">{user.name} · {user.role}</span>{user.role === "admin" && <button className="fn-btn fn-btn-outline" style={{padding:"9px 13px"}} onClick={showSettings ? () => setShowSettings(false) : openSettings}>{showSettings ? "← Dashboard" : "⚙ Settings"}</button>}<button className="fn-btn fn-btn-outline" style={{padding:"9px 13px"}} onClick={logout}>Sign out</button></>}</div>
      </header>
      {!user ? (
        <div className="fn-auth-wrap">
          <section className="fn-auth-hero"><div className="fn-eyebrow">INTELLIGENT CURRENCY ANALYSIS</div><h1>Confidence in every <span className="fn-accent">banknote.</span></h1><p>Modern AI-powered banknote screening with intelligent image processing, clear analysis results and secure scan history.</p><div className="fn-auth-feature"><span className="fn-feature-icon">✦</span><span>AI-powered counterfeit classification</span></div><div className="fn-auth-feature" style={{marginTop:14}}><span className="fn-feature-icon">▣</span><span>Smart banknote isolation and image enhancement</span></div><div className="fn-auth-feature" style={{marginTop:14}}><span className="fn-feature-icon">◈</span><span>Personal scan records and insights</span></div></section>
          <section className="fn-auth-card"><div className="fn-eyebrow">SECURE ACCESS</div><h2>{authMode === "login" ? "Welcome back" : "Create your account"}</h2><p className="fn-muted">{authMode === "login" ? "Sign in to your FakeNote Detector workspace." : "Get started with intelligent banknote screening."}</p><form onSubmit={handleAuth}>{authMode === "register" && <label className="fn-field"><span>FULL NAME</span><input className="fn-input" placeholder="Your full name" value={authForm.name} onChange={e=>setAuthForm({...authForm,name:e.target.value})} minLength={2} required /></label>}<label className="fn-field"><span>EMAIL ADDRESS</span><input className="fn-input" type="email" placeholder="you@example.com" value={authForm.email} onChange={e=>setAuthForm({...authForm,email:e.target.value})} required /></label><label className="fn-field"><span>PASSWORD</span><input className="fn-input" type="password" placeholder="Enter your password" value={authForm.password} onChange={e=>setAuthForm({...authForm,password:e.target.value})} minLength={6} required /></label><button className="fn-btn" type="submit" disabled={authLoading}>{authLoading ? "Please wait..." : authMode === "login" ? "Sign in securely →" : "Create account →"}</button></form><button className="fn-link" onClick={()=>{setAuthMode(authMode === "login" ? "register" : "login");setError(null)}}>{authMode === "login" ? "New here? Create an account" : "Already registered? Sign in"}</button>{error && <div className="fn-alert">{error}</div>}<p className="fn-note">AI results are informational and are not a substitute for professional currency authentication.</p></section>
        </div>
      ) : showSettings && user.role === "admin" ? (
        <main className="fn-shell">
          <div className="fn-hero"><div><div className="fn-eyebrow">ACCOUNT / ADMINISTRATION</div><h1 className="fn-title">Admin Profile & Settings</h1><p className="fn-muted">Manage your administrator profile and account security.</p></div><button className="fn-btn fn-btn-outline" onClick={() => setShowSettings(false)}>← Back to Dashboard</button></div>
          {settingsMessage && <div className="fn-banner"><strong>✓ {settingsMessage}</strong></div>}
          {settingsError && <div className="fn-alert" style={{marginBottom:20}}>{settingsError}</div>}
          <div className="fn-settings-grid">
            <section className="fn-settings-card">
              <div className="fn-eyebrow">PROFILE INFORMATION</div><h2>Personal Details</h2><p className="fn-muted">Update the name and email linked to your admin account.</p>
              <form onSubmit={updateProfile}>
                <label className="fn-field"><span>FULL NAME</span><input className="fn-input" value={profileForm.name} onChange={e => setProfileForm({...profileForm, name:e.target.value})} minLength={2} maxLength={100} required /></label>
                <label className="fn-field"><span>EMAIL ADDRESS</span><input className="fn-input" type="email" value={profileForm.email} onChange={e => setProfileForm({...profileForm, email:e.target.value})} required /></label>
                <label className="fn-field"><span>CURRENT PASSWORD (REQUIRED TO SAVE)</span><input className="fn-input" type="password" autoComplete="current-password" value={profileForm.current_password} onChange={e => setProfileForm({...profileForm, current_password:e.target.value})} required /></label>
                <button className="fn-btn" disabled={settingsBusy} type="submit">{settingsBusy ? "Saving..." : "Save Profile Changes →"}</button>
              </form>
              <div className="fn-settings-tip">Changing your email signs you out. Log back in using your new email address.</div>
            </section>
            <section className="fn-settings-card">
              <div className="fn-eyebrow">ACCOUNT SECURITY</div><h2>Change Password</h2><p className="fn-muted">Choose a strong password to protect administrator access.</p>
              <form onSubmit={updatePassword}>
                <label className="fn-field"><span>CURRENT PASSWORD</span><input className="fn-input" type="password" autoComplete="current-password" value={passwordForm.current_password} onChange={e => setPasswordForm({...passwordForm, current_password:e.target.value})} required /></label>
                <label className="fn-field"><span>NEW PASSWORD</span><input className="fn-input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={passwordForm.new_password} onChange={e => setPasswordForm({...passwordForm, new_password:e.target.value})} required /></label>
                <label className="fn-field"><span>CONFIRM NEW PASSWORD</span><input className="fn-input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={passwordForm.confirm_password} onChange={e => setPasswordForm({...passwordForm, confirm_password:e.target.value})} required /></label>
                <button className="fn-btn" disabled={settingsBusy} type="submit">{settingsBusy ? "Updating..." : "Update Password →"}</button>
              </form>
              <div className="fn-settings-tip">For security, changing your password signs you out of all existing sessions.</div>
            </section>
          </div>
        </main>
      ) : (
        <main className="fn-shell">
          <div className="fn-hero"><div><div className="fn-eyebrow">OVERVIEW / AI WORKSPACE</div><h1 className="fn-title">Authentication Dashboard</h1><p className="fn-muted">Upload, analyze and review banknote scans in one secure workspace.</p></div><div className="fn-hero-right">● AI-powered visual screening</div></div>
          <div className="fn-stats"><div className="fn-stat"><div className="fn-stat-label">Total Scans</div><div className="fn-stat-value">{scansTotal}</div><div className="fn-stat-foot">{user.role === "admin" ? "All registered scans" : "Recent scans shown"}</div></div><div className="fn-stat"><div className="fn-stat-label">Genuine Predictions</div><div className="fn-stat-value" style={{color:"#4adeaa"}}>{genuineTotal}</div><div className="fn-stat-foot">AI-classified genuine</div></div><div className="fn-stat"><div className="fn-stat-label">Counterfeit Predictions</div><div className="fn-stat-value" style={{color:"#ff8c99"}}>{fakeTotal}</div><div className="fn-stat-foot">AI-classified counterfeit</div></div><div className="fn-stat"><div className="fn-stat-label">AI Model</div><div className="fn-stat-value" style={{fontSize:21}}>{backendOnline === "ready" ? "Ready" : "Offline"}</div><div className="fn-stat-foot">DeiT Vision Transformer</div></div></div>
          <div className="fn-grid"><section className="fn-panel"><div className="fn-panelhead"><h2>Banknote Scanner</h2><span className="fn-chip">IMAGE ANALYSIS</span></div><p className="fn-muted">Upload a clear banknote image to begin AI screening.</p><input ref={fileInputRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleFileChange}/>{!previewUrl ? <div className="fn-drop" onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} onClick={()=>fileInputRef.current?.click()} style={isDragging ? {borderColor:"#66bbff"}:undefined}><div className="fn-upload-icon">💵</div><strong>Drop your banknote image here</strong><span>or click to browse · JPG, PNG, WebP</span></div> : <><div className="fn-mini-tabs">{result?.note_detected_and_cropped && <button className={viewTab === "cropped" ? "active" : ""} onClick={()=>setViewTab("cropped")}>Processed image</button>}<button className={viewTab === "original" || !result?.note_detected_and_cropped ? "active" : ""} onClick={()=>setViewTab("original")}>Original image</button></div><img className="fn-preview" alt="Banknote preview" src={viewTab === "cropped" && result?.cropped_banknote_base64 ? result.cropped_banknote_base64 : previewUrl}/><div className="fn-actions"><button className="fn-btn" onClick={handleAnalyze} disabled={loading || backendOnline !== "ready"}>{loading ? "Analyzing banknote..." : "Run AI Analysis →"}</button><button className="fn-btn fn-btn-outline" onClick={resetAll} disabled={loading}>Replace</button></div></>}{error && <div className="fn-alert">{error}</div>}</section>
          <section className="fn-panel"><div className="fn-panelhead"><h2>AI Analysis Result</h2><span className="fn-chip">LIVE RESULTS</span></div><p className="fn-muted">Classification results and model confidence breakdown.</p>{loading ? <div className="fn-empty"><div className="fn-empty-icon">⌛</div><strong>Analyzing image</strong><p>Processing your banknote with the AI model...</p></div> : result ? <><div className={`fn-banner ${!isGenuine ? "fake" : ""}`}><span style={{fontSize:28}}>{isGenuine ? "✓" : "!"}</span><div><strong>{isGenuine ? "Genuine Prediction" : "Counterfeit Prediction"}</strong><small>Model confidence: {(result.confidence*100).toFixed(2)}%</small></div></div><div className="fn-progress-row"><div className="fn-progress-head"><span>Genuine confidence</span><strong>{(result.probabilities.genuine*100).toFixed(2)}%</strong></div><div className="fn-track"><div className="fn-fill" style={{width:`${result.probabilities.genuine*100}%`,background:"#36d4a1"}}/></div></div><div className="fn-progress-row"><div className="fn-progress-head"><span>Counterfeit confidence</span><strong>{(result.probabilities.counterfeit*100).toFixed(2)}%</strong></div><div className="fn-track"><div className="fn-fill" style={{width:`${result.probabilities.counterfeit*100}%`,background:"#f87187"}}/></div></div><div className="fn-detail"><div><small>INFERENCE TIME</small><strong>{result.inference_time_ms} ms</strong></div><div><small>IMAGE PROCESSING</small><strong>{result.note_detected_and_cropped ? "Auto-cropped" : "Full image"}</strong></div></div><p className="fn-note">This is an AI prediction, not a guarantee of banknote authenticity.</p></> : <div className="fn-empty"><div className="fn-empty-icon">◈</div><strong>Ready for analysis</strong><p>Your AI inspection results will appear here after you upload and analyze a banknote.</p></div>}</section></div>
          <div className="fn-bottom"><section className="fn-panel"><div className="fn-panelhead"><h2>Recent Scans</h2><span className="fn-chip">HISTORY</span></div><p className="fn-muted">Your latest saved banknote analyses.</p>{history.length ? history.map(h=><div className="fn-history" key={h.id}><span style={{color:"#8ca8c5"}}>#{h.id}</span><strong style={{color:h.prediction === "genuine" ? "#4adeaa" : "#ff8c99"}}>{h.prediction}</strong><span>{(h.confidence*100).toFixed(1)}% confidence</span><span style={{color:"#829ab6"}}>{new Date(h.created_at).toLocaleString()}</span></div>) : <p className="fn-muted">No scans yet. Your results will appear here.</p>}</section><section className="fn-panel"><div className="fn-panelhead"><h2>{user.role === "admin" ? "Admin Overview" : "Workspace Information"}</h2><span className="fn-chip">{user.role === "admin" ? "ADMIN" : "ACCOUNT"}</span></div><p className="fn-muted">{user.role === "admin" ? "Platform-wide usage at a glance." : "Your current workspace details."}</p>{user.role === "admin" ? <div className="fn-detail"><div><small>TOTAL USERS</small><strong>{adminStats?.total_users ?? "—"}</strong></div><div><small>TOTAL SCANS</small><strong>{adminStats?.total_scans ?? "—"}</strong></div><div><small>COUNTERFEIT RESULTS</small><strong>{adminStats?.fake_count ?? "—"}</strong></div><div><small>COUNTERFEIT RATE</small><strong>{adminStats ? `${(adminStats.fake_rate*100).toFixed(1)}%` : "—"}</strong></div></div> : <div className="fn-detail"><div><small>ACCOUNT</small><strong style={{overflowWrap:"anywhere"}}>{user.email}</strong></div><div><small>ROLE</small><strong>{user.role}</strong></div></div>}</section></div>
        </main>
      )}
    </div>
  );
}
