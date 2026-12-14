import { useState, useEffect, useCallback } from 'react';
import Navbar from './components/Navbar';
import ImportModal from './components/ImportModal';
import QuizEngine from './components/QuizEngine';
import QuizResults from './components/QuizResults';
import StatsPage from './components/StatsPage';
import AuthPage from './components/AuthPage';
import KanjiLookup from './components/KanjiLookup';
import { API_BASE_URL } from './config';

const LiquidBackground = () => (
  <div className="liquid-bg-container">
    <div className="liquid-blob blob-1"></div>
    <div className="liquid-blob blob-2"></div>
    <div className="liquid-blob blob-3"></div>
    <div className="liquid-blob blob-4"></div>
  </div>
);

function App() {
  // Auth state
  const [user, setUser] = useState(null); // { username, role }
  const [token, setToken] = useState(null);

  // App state
  const [view, setView] = useState('LIBRARY');
  const [pendingQuiz, setPendingQuiz] = useState(null); // { set, mode }
  const [authPrompt, setAuthPrompt] = useState(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [studySets, setStudySets] = useState([]);
  const [folders, setFolders] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState('ALL'); // 'ALL' | 'UNCATEGORIZED' | number
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('newest');

  // Edit study set modal state
  const [editingSet, setEditingSet] = useState(null); // { id, title, description, folderId }
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editFolderId, setEditFolderId] = useState('');
  const [editLoading, setEditLoading] = useState(false);

  // Folder create/edit modal state
  const [folderModal, setFolderModal] = useState(null); // { mode: 'create'|'edit', id?, name, level, description }
  const [folderSaving, setFolderSaving] = useState(false);

  // Assign lessons to folder modal state
  const [assignFolder, setAssignFolder] = useState(null); // folder object
  const [assignSelectedIds, setAssignSelectedIds] = useState([]);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignSaving, setAssignSaving] = useState(false);
  
  const [activeSet, setActiveSet] = useState(null);
  const [quizMode, setQuizMode] = useState('TYPING');
  const [currentResults, setCurrentResults] = useState(null);
  const [sessionStartTime, setSessionStartTime] = useState(null);

  const isAdmin = user?.role === 'ADMIN';

  const fetchFolders = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/folders`);
      if (!response.ok) return;
      const data = await response.json();
      setFolders(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching folders:', error);
    }
  }, []);

  const fetchStudySets = useCallback(async () => {
    setLoading(true);
    try {
      const [setsRes, foldersRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/study-sets`),
        fetch(`${API_BASE_URL}/api/folders`),
      ]);
      if (!setsRes.ok) throw new Error('API request failed');
      const setsData = await setsRes.json();
      setStudySets(Array.isArray(setsData) ? setsData : []);
      if (foldersRes.ok) {
        const foldersData = await foldersRes.json();
        setFolders(Array.isArray(foldersData) ? foldersData : []);
      }
    } catch (error) {
      console.error('Error fetching study sets:', error);
      setStudySets([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Restore session from localStorage (if present) and always load study sets & folders for landing page
  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetch(`${API_BASE_URL}/api/study-sets`).then(res => (res.ok ? res.json() : Promise.reject(new Error('API request failed')))),
      fetch(`${API_BASE_URL}/api/folders`).then(res => (res.ok ? res.json() : [])).catch(() => []),
    ])
      .then(([setsData, foldersData]) => {
        if (!cancelled) {
          setStudySets(Array.isArray(setsData) ? setsData : []);
          setFolders(Array.isArray(foldersData) ? foldersData : []);
        }
      })
      .catch(error => {
        console.error('Error fetching study sets:', error);
        if (!cancelled) setStudySets([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const savedToken = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');

    if (savedToken && savedUser) {
      fetch(`${API_BASE_URL}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${savedToken}` }
      }).then(res => {
        if (res.ok) return res.json();
        throw new Error('Token expired');
      }).then(data => {
        if (!cancelled) {
          setToken(savedToken);
          setUser({ username: data.username, role: data.role });
        }
      }).catch(() => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      });
    }

    return () => { cancelled = true; };
  }, []);

  // Helper to get auth headers
  const authHeaders = (overrideToken) => {
    const activeToken = overrideToken ?? token;
    return {
      'Content-Type': 'application/json',
      ...(activeToken ? { 'Authorization': `Bearer ${activeToken}` } : {})
    };
  };

  const handleOpenLogin = () => {
    setPendingQuiz(null);
    setAuthPrompt(null);
    setView('AUTH');
  };

  const handleAuth = ({ token: newToken, username, role }) => {
    setToken(newToken);
    setUser({ username, role });
    setAuthPrompt(null);

    if (pendingQuiz) {
      const { set, mode } = pendingQuiz;
      setPendingQuiz(null);
      setView('LIBRARY');
      startQuiz(set, mode, newToken);
    } else {
      setView('LIBRARY');
    }
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setPendingQuiz(null);
    setAuthPrompt(null);
    setActiveSet(null);
    setEditingSet(null);
    setFolderModal(null);
    setAssignFolder(null);
    setIsImportModalOpen(false);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setView('LIBRARY');
  };

  const startQuiz = async (set, mode, authToken = token) => {
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/study-sets/${set.id}`, {
        headers: authHeaders(authToken)
      });
      if (response.status === 401 || response.status === 403) {
        setToken(null);
        setUser(null);
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setPendingQuiz({ set, mode });
        setAuthPrompt('Session expired. Please sign in to continue.');
        setView('AUTH');
        return;
      }
      if (!response.ok) throw new Error('Failed to fetch study set details');
      const detailedSet = await response.json();
      setActiveSet(detailedSet);
      setQuizMode(mode);
      setView('QUIZ');
    } catch (error) {
      console.error('Error starting quiz:', error);
      alert('Failed to load study set cards. Please check your network connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleStartQuiz = (set, mode) => {
    if (!user || !token) {
      setPendingQuiz({ set, mode });
      setAuthPrompt('Sign in or create an account to start practicing');
      setView('AUTH');
      return;
    }
    startQuiz(set, mode, token);
  };

  const handleDeleteSet = async (id, title) => {
    if (!isAdmin) return;
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      const response = await fetch(`${API_BASE_URL}/api/study-sets/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (response.ok) {
        fetchStudySets();
      } else if (response.status === 403) {
        alert('Admin permission required.');
      } else {
        alert('Failed to delete study set: Server error.');
      }
    } catch (error) {
      console.error('Error deleting study set:', error);
      alert('Failed to delete study set: Network error.');
    }
  };

  const handleOpenEdit = (set) => {
    if (!isAdmin) return;
    setEditingSet(set);
    setEditTitle(set.title);
    setEditDescription(set.description || '');
    setEditFolderId(set.folderId ? String(set.folderId) : '');
  };

  const handleSaveEdit = async () => {
    if (!isAdmin || !editingSet || !editTitle.trim()) return;
    setEditLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/study-sets/${editingSet.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          title: editTitle,
          description: editDescription,
          folderId: editFolderId ? Number(editFolderId) : null,
        }),
      });
      if (res.ok) {
        fetchStudySets();
        setEditingSet(null);
      } else if (res.status === 403) {
        alert('Admin permission required.');
      } else {
        alert('Failed to update study set.');
      }
    } catch {
      alert('Network error.');
    } finally {
      setEditLoading(false);
    }
  };

  const handleSaveFolder = async () => {
    if (!isAdmin || !folderModal || !folderModal.name.trim()) return;
    setFolderSaving(true);
    try {
      const isEdit = folderModal.mode === 'edit';
      const url = isEdit
        ? `${API_BASE_URL}/api/folders/${folderModal.id}`
        : `${API_BASE_URL}/api/folders`;
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          name: folderModal.name.trim(),
          level: folderModal.level || null,
          description: folderModal.description || '',
        }),
      });
      if (res.ok) {
        const saved = await res.json();
        await fetchFolders();
        if (!isEdit && saved?.id) {
          setSelectedFolderId(saved.id);
        }
        setFolderModal(null);
      } else if (res.status === 403) {
        alert('Admin permission required.');
      } else {
        alert('Failed to save folder.');
      }
    } catch {
      alert('Network error.');
    } finally {
      setFolderSaving(false);
    }
  };

  const handleDeleteFolder = async (folder) => {
    if (!isAdmin || !folder) return;
    if (!window.confirm(`Delete folder "${folder.name}"? Lessons inside will stay in Repository as uncategorized.`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/folders/${folder.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        if (selectedFolderId === folder.id) setSelectedFolderId('ALL');
        fetchStudySets();
      } else if (res.status === 403) {
        alert('Admin permission required.');
      } else {
        alert('Failed to delete folder.');
      }
    } catch {
      alert('Network error.');
    }
  };

  const handleOpenAssignModal = (folder) => {
    if (!isAdmin || !folder) return;
    setAssignFolder(folder);
    setAssignSelectedIds([]);
    setAssignSearch('');
  };

  const handleAssignStudySets = async () => {
    if (!isAdmin || !assignFolder || assignSelectedIds.length === 0) return;
    setAssignSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/folders/${assignFolder.id}/study-sets`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ studySetIds: assignSelectedIds }),
      });
      if (res.ok) {
        await fetchStudySets();
        setAssignFolder(null);
      } else if (res.status === 403) {
        alert('Admin permission required.');
      } else {
        alert('Failed to assign lessons to folder.');
      }
    } catch {
      alert('Network error.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleRemoveFromFolder = async (folderId, studySetId) => {
    if (!isAdmin) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/folders/${folderId}/study-sets/${studySetId}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        fetchStudySets();
      }
    } catch {
      alert('Network error.');
    }
  };

  const handleQuizFinish = async (results, startTime) => {
    setCurrentResults(results);
    setSessionStartTime(startTime);
    setView('RESULTS');

    try {
      await fetch(`${API_BASE_URL}/api/quiz/session`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          studySet: { id: activeSet.id },
          mode: quizMode,
          score: results.filter(r => r.isCorrect).length,
          totalQuestions: results.length,
          startTime: startTime,
          endTime: new Date(),
          details: results.map(r => ({
            question: { id: r.questionId },
            userAnswer: r.userAnswer,
            isCorrect: r.isCorrect
          }))
        }),
      });
    } catch (error) {
      console.error('Error saving session:', error);
    }
  };

  // Auth view (triggered when clicking a study mode while unauthenticated, or clicking Sign In)
  if (view === 'AUTH') {
    return (
      <AuthPage
        onAuth={handleAuth}
        promptMessage={authPrompt}
        onBack={() => {
          setPendingQuiz(null);
          setAuthPrompt(null);
          setView('LIBRARY');
        }}
      />
    );
  }

  // Quiz view
  if (view === 'QUIZ') {
    return <QuizEngine studySet={activeSet} mode={quizMode} onFinish={handleQuizFinish} onBack={() => setView('LIBRARY')} />;
  }

  // Results view
  if (view === 'RESULTS') {
    return (
      <QuizResults 
        studySet={activeSet} 
        results={currentResults} 
        startTime={sessionStartTime} 
        onBackToLibrary={() => { setView('LIBRARY'); fetchStudySets(); }} 
      />
    );
  }

  // Stats view
  if (view === 'STATS') {
    return (
      <>
        <Navbar
          user={user}
          onImportClick={() => setIsImportModalOpen(true)}
          onLibraryClick={() => setView('LIBRARY')}
          onStatsClick={() => setView('STATS')}
          onKanjiExplorerClick={() => setView('KANJI_EXPLORER')}
          onLoginClick={handleOpenLogin}
          onLogout={handleLogout}
        />
        <StatsPage onBack={() => setView('LIBRARY')} />
      </>
    );
  }

  // Kanji Explorer view
  if (view === 'KANJI_EXPLORER') {
    return (
      <>
        <LiquidBackground />
        <Navbar
          user={user}
          onImportClick={() => setIsImportModalOpen(true)}
          onLibraryClick={() => setView('LIBRARY')}
          onStatsClick={() => setView('STATS')}
          onKanjiExplorerClick={() => setView('KANJI_EXPLORER')}
          onLoginClick={handleOpenLogin}
          onLogout={handleLogout}
        />
        <KanjiLookup onBack={() => setView('LIBRARY')} />
      </>
    );
  }

  // Library view (default)
  return (
    <div className="min-h-screen flex flex-col relative overflow-x-hidden">
      <LiquidBackground />

      <Navbar
        user={user}
        onImportClick={() => setIsImportModalOpen(true)}
        onLibraryClick={() => setView('LIBRARY')}
        onStatsClick={() => setView('STATS')}
        onKanjiExplorerClick={() => setView('KANJI_EXPLORER')}
        onLoginClick={handleOpenLogin}
        onLogout={handleLogout}
      />
      
      <main className="flex-1 mt-16 p-8 md:p-16 max-w-7xl mx-auto w-full z-10">
        {/* Hero Header */}
        <header className="pt-8 pb-10 space-y-4 animate-fade-in-up">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-[0.4em] text-zen-black/60 font-bold mb-3 animate-fade-in stagger-1">academic portfolio</p>
              <h2 className="text-5xl md:text-6xl font-extralight text-zen-black tracking-tighter leading-none">
                Repository
              </h2>
            </div>
            <div className="flex items-center space-x-4">
              <p className="text-zen-black/60 text-xs font-medium hidden md:block">
                {studySets.length} {studySets.length === 1 ? 'set' : 'sets'} available
              </p>
              {/* Sort Selector */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="text-[9px] uppercase tracking-[0.15em] font-bold text-zen-black/60 bg-white/40 border border-black/10 rounded-xl px-3 py-2 focus:outline-none cursor-pointer hover:bg-white/60 transition-all duration-200"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="az">A → Z</option>
                <option value="za">Z → A</option>
              </select>
            </div>
          </div>
          <div className="w-full h-0.5 bg-gradient-to-r from-zen-black via-white/50 to-transparent mt-6"></div>

          {/* Folders Bar (N1-N5 & custom folders) */}
          {(folders.length > 0 || isAdmin) && (() => {
            const activeFolder = typeof selectedFolderId === 'number'
              ? folders.find(f => f.id === selectedFolderId)
              : null;
            const uncategorizedCount = studySets.filter(s => !s.folderId).length;

            return (
              <div className="pt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setSelectedFolderId('ALL')}
                    className={`px-4 py-1.5 rounded-full text-[9px] uppercase tracking-[0.18em] font-bold transition-all duration-200 cursor-pointer border ${
                      selectedFolderId === 'ALL'
                        ? 'bg-zen-black text-white border-zen-black shadow-sm'
                        : 'bg-white/40 text-zen-black/60 border-black/10 hover:bg-white/70 hover:text-zen-black'
                    }`}
                  >
                    All ({studySets.length})
                  </button>

                  {folders.map(folder => {
                    const count = studySets.filter(s => s.folderId === folder.id).length;
                    const isSelected = selectedFolderId === folder.id;
                    return (
                      <button
                        key={folder.id}
                        onClick={() => setSelectedFolderId(folder.id)}
                        className={`px-4 py-1.5 rounded-full text-[9px] uppercase tracking-[0.18em] font-bold transition-all duration-200 cursor-pointer border flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-zen-black text-white border-zen-black shadow-sm'
                            : 'bg-white/40 text-zen-black/70 border-black/10 hover:bg-white/70 hover:text-zen-black'
                        }`}
                      >
                        <span>📁</span>
                        <span>{folder.name}</span>
                        <span className={`text-[8px] ${isSelected ? 'text-white/70' : 'text-zen-black/40'}`}>({count})</span>
                      </button>
                    );
                  })}

                  {folders.length > 0 && uncategorizedCount > 0 && (
                    <button
                      onClick={() => setSelectedFolderId('UNCATEGORIZED')}
                      className={`px-4 py-1.5 rounded-full text-[9px] uppercase tracking-[0.18em] font-bold transition-all duration-200 cursor-pointer border ${
                        selectedFolderId === 'UNCATEGORIZED'
                          ? 'bg-zen-black text-white border-zen-black shadow-sm'
                          : 'bg-white/40 text-zen-black/60 border-black/10 hover:bg-white/70 hover:text-zen-black'
                      }`}
                    >
                      Uncategorized ({uncategorizedCount})
                    </button>
                  )}

                  {isAdmin && (
                    <button
                      onClick={() => setFolderModal({ mode: 'create', name: '', level: '', description: '' })}
                      className="px-4 py-1.5 rounded-full text-[9px] uppercase tracking-[0.18em] font-bold border border-dashed border-black/25 text-zen-black/70 hover:text-zen-black hover:border-zen-black hover:bg-white/60 transition-all duration-200 cursor-pointer"
                    >
                      + New Folder
                    </button>
                  )}
                </div>

                {/* Selected Folder Admin Toolbar */}
                {isAdmin && activeFolder && (
                  <div className="glass-panel px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs text-zen-black/70">
                      <span className="font-semibold text-zen-black">📁 {activeFolder.name}</span>
                      {activeFolder.level && (
                        <span className="px-2 py-0.5 text-[8px] uppercase tracking-[0.2em] font-bold bg-amber-100/70 text-amber-800 rounded-full">
                          {activeFolder.level}
                        </span>
                      )}
                      {activeFolder.description && (
                        <span className="text-zen-black/50 text-xs hidden sm:inline">— {activeFolder.description}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleOpenAssignModal(activeFolder)}
                        className="px-3.5 py-1.5 glass-btn text-[9px] uppercase tracking-[0.18em] font-bold cursor-pointer"
                      >
                        + Add Lessons
                      </button>
                      <button
                        onClick={() => setFolderModal({
                          mode: 'edit',
                          id: activeFolder.id,
                          name: activeFolder.name,
                          level: activeFolder.level || '',
                          description: activeFolder.description || '',
                        })}
                        className="px-3 py-1.5 rounded-xl border border-black/10 text-[9px] uppercase tracking-[0.18em] font-bold text-zen-black/60 hover:text-zen-black hover:bg-white/60 transition-colors cursor-pointer"
                      >
                        Edit Folder
                      </button>
                      <button
                        onClick={() => handleDeleteFolder(activeFolder)}
                        className="px-3 py-1.5 rounded-xl border border-red-200 text-[9px] uppercase tracking-[0.18em] font-bold text-red-500 hover:text-red-700 hover:bg-red-50/50 transition-colors cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </header>
 
        {/* Content */}
        {loading ? (
          <div className="flex items-center justify-center py-32">
            <div className="glass-panel p-12 space-y-4 text-center animate-fade-in max-w-xs w-full">
              <div className="w-12 h-12 border-2 border-black/10 border-t-black rounded-full mx-auto animate-spin"></div>
              <p className="text-[10px] uppercase tracking-[0.3em] text-zen-black/60 font-semibold">Loading sets...</p>
            </div>
          </div>
        ) : (() => {
          const filteredSets = studySets.filter(set => {
            if (selectedFolderId === 'ALL') return true;
            if (selectedFolderId === 'UNCATEGORIZED') return !set.folderId;
            return set.folderId === selectedFolderId;
          });

          if (filteredSets.length === 0) {
            const activeFolder = typeof selectedFolderId === 'number'
              ? folders.find(f => f.id === selectedFolderId)
              : null;

            return (
              <div className="glass-panel p-16 flex flex-col items-center justify-center py-24 animate-fade-in-up max-w-2xl mx-auto text-center">
                <div className="w-20 h-20 border border-dashed border-black/20 rounded-full flex items-center justify-center mb-8 animate-float bg-white/20">
                  <span className="text-3xl font-light text-zen-black/80">空</span>
                </div>
                <p className="text-zen-black font-semibold text-base mb-2">
                  {activeFolder ? `Folder "${activeFolder.name}" has no lessons yet` : 'Your repository is empty'}
                </p>
                <p className="text-zen-black/60 text-xs mb-8 max-w-md">
                  {isAdmin
                    ? (activeFolder ? 'Add existing lessons to this folder or import a new JSON set' : 'Import a JSON study set to begin learning')
                    : 'No study sets available here yet'}
                </p>
                {isAdmin && (
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {activeFolder && (
                      <button
                        onClick={() => handleOpenAssignModal(activeFolder)}
                        className="px-8 py-3.5 glass-btn text-[10px] uppercase tracking-[0.2em] font-bold cursor-pointer"
                      >
                        + Add Existing Lessons
                      </button>
                    )}
                    <button
                      onClick={() => setIsImportModalOpen(true)}
                      className="px-8 py-3.5 glass-btn text-[10px] uppercase tracking-[0.2em] font-bold cursor-pointer"
                    >
                      {activeFolder ? 'Import New Set' : 'Import First Set'}
                    </button>
                  </div>
                )}
              </div>
            );
          }

          const sorted = [...filteredSets].sort((a, b) => {
            if (sortBy === 'oldest') return a.id - b.id;
            if (sortBy === 'az') return a.title.localeCompare(b.title);
            if (sortBy === 'za') return b.title.localeCompare(a.title);
            return b.id - a.id; // newest
          });

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {sorted.map((set, index) => (
              <div
                key={set.id}
                className={`glass-panel glass-panel-hover group p-8 flex flex-col justify-between md:aspect-square aspect-auto min-h-[300px] animate-fade-in-up stagger-${Math.min(index + 1, 6)}`}
              >
                {/* Card Top */}
                <div>
                  <div className="flex items-center justify-between mb-6 gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] text-zen-black/60 font-bold uppercase tracking-[0.3em]">
                        {set.cardCount ?? (set.questions?.length || 0)} cards
                      </span>
                      {set.folderName && (
                        <span className="px-2 py-0.5 rounded-full bg-black/5 text-zen-black/60 text-[8px] uppercase tracking-[0.15em] font-bold">
                          {set.folderName}
                        </span>
                      )}
                    </div>
                    {isAdmin ? (
                      <div className="flex items-center space-x-3 flex-shrink-0">
                        {typeof selectedFolderId === 'number' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveFromFolder(selectedFolderId, set.id);
                            }}
                            title="Remove from folder"
                            className="text-[9px] uppercase tracking-[0.2em] text-zen-black/40 hover:text-amber-600 transition-colors duration-300 cursor-pointer font-bold"
                          >
                            Unlink
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEdit(set);
                          }}
                          className="text-[9px] uppercase tracking-[0.2em] text-zen-black/40 hover:text-zen-black transition-colors duration-300 cursor-pointer font-bold"
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSet(set.id, set.title);
                          }}
                          className="text-[9px] uppercase tracking-[0.2em] text-red-500 hover:text-red-700 transition-colors duration-300 cursor-pointer font-bold"
                        >
                          Delete
                        </button>
                      </div>
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-lg shadow-emerald-400/50 flex-shrink-0"></span>
                    )}
                  </div>
                  <h3 className="text-2xl font-light text-zen-black mb-3 tracking-tight group-hover:translate-x-1 transition-transform duration-300">
                    {set.title}
                  </h3>
                  <p className="text-zen-black/60 text-sm font-light line-clamp-2 leading-relaxed">{set.description}</p>
                </div>
                
                {/* Card Bottom - Mode Selection */}
                <div className="pt-6 border-t border-white/50 flex flex-col space-y-3 opacity-100 translate-y-0 md:opacity-0 md:group-hover:opacity-100 md:translate-y-2 md:group-hover:translate-y-0 transition-all duration-500">
                  <button
                    onClick={() => handleStartQuiz(set, 'TYPING')}
                    className="option-btn text-[10px] text-left uppercase tracking-[0.15em] text-zen-black/60 hover:text-zen-black font-semibold py-1.5 cursor-pointer"
                  >
                    ⌨ Typing Mode
                  </button>
                  <button
                    onClick={() => handleStartQuiz(set, 'MCQ')}
                    className="option-btn text-[10px] text-left uppercase tracking-[0.15em] text-zen-black/60 hover:text-zen-black font-semibold py-1.5 cursor-pointer"
                  >
                    ◉ Multiple Choice
                  </button>
                  <button
                    onClick={() => handleStartQuiz(set, 'GENIUS')}
                    className="option-btn text-[10px] text-left uppercase tracking-[0.15em] text-zen-black font-bold py-1.5 cursor-pointer"
                  >
                    ⚡ Genius Mode
                  </button>
                </div>
              </div>
              ))}
            </div>
          );
        })()}
      </main>

      {/* Footer */}
      <footer className="py-8 text-center border-t border-white/30 z-10">
        <p className="text-[9px] uppercase tracking-[0.4em] text-zen-black/40 font-semibold">日本語 — Built for mastery</p>
      </footer>

      {isAdmin && isImportModalOpen && (
        <ImportModal 
          isOpen={isImportModalOpen} 
          onClose={() => setIsImportModalOpen(false)} 
          folders={folders}
          defaultFolderId={typeof selectedFolderId === 'number' ? selectedFolderId : ''}
          onImport={(data) => {
            return fetch(`${API_BASE_URL}/api/study-sets/import`, {
              method: 'POST',
              headers: authHeaders(),
              body: JSON.stringify(data),
            }).then(res => {
              if (res.ok) {
                fetchStudySets();
                setIsImportModalOpen(false);
              } else {
                throw new Error('Backend error');
              }
            });
          }}
        />
      )}

      {/* Edit Study Set Modal */}
      {isAdmin && editingSet && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)' }}
          onClick={() => setEditingSet(null)}
        >
          <div
            className="bg-[#fafafa] border border-black/10 shadow-2xl rounded-[24px] p-10 max-w-sm w-full animate-scale-in space-y-5"
            onClick={e => e.stopPropagation()}
          >
            <p className="text-[10px] uppercase tracking-[0.3em] font-bold text-zen-black">✏ Edit Study Set</p>
            <div className="space-y-3">
              <div>
                <label className="text-[9px] uppercase tracking-[0.25em] text-zen-black/60 font-bold block mb-1">Title</label>
                <input
                  value={editTitle}
                  onChange={e => setEditTitle(e.target.value)}
                  className="w-full glass-input px-4 py-2.5 text-sm font-light focus:outline-none rounded-xl text-zen-black"
                  placeholder="Study set title"
                />
              </div>
              <div>
                <label className="text-[9px] uppercase tracking-[0.25em] text-zen-black/60 font-bold block mb-1">Description</label>
                <textarea
                  value={editDescription}
                  onChange={e => setEditDescription(e.target.value)}
                  className="w-full glass-input px-4 py-2.5 text-sm font-light focus:outline-none rounded-xl text-zen-black resize-none h-20"
                  placeholder="Optional description"
                />
              </div>
              <div>
                <label className="text-[9px] uppercase tracking-[0.25em] text-zen-black/60 font-bold block mb-1">Folder</label>
                <select
                  value={editFolderId}
                  onChange={e => setEditFolderId(e.target.value)}
                  className="w-full glass-input px-4 py-2.5 text-sm font-light focus:outline-none rounded-xl text-zen-black cursor-pointer"
                >
                  <option value="">Uncategorized</option>
                  {folders.map(folder => (
                    <option key={folder.id} value={folder.id}>
                      {folder.level ? `[${folder.level}] ` : ''}{folder.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex space-x-3 pt-2">
              <button
                onClick={() => setEditingSet(null)}
                className="flex-1 py-2.5 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={!editTitle.trim() || editLoading}
                className={`flex-1 py-2.5 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold ${
                  !editTitle.trim() || editLoading ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                {editLoading ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Folder Modal */}
      {isAdmin && folderModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)' }}
          onClick={() => setFolderModal(null)}
        >
          <div
            className="bg-[#fafafa] border border-black/10 shadow-2xl rounded-[24px] p-8 max-w-sm w-full animate-scale-in space-y-5"
            onClick={e => e.stopPropagation()}
          >
            <p className="text-[10px] uppercase tracking-[0.3em] font-bold text-zen-black">
              {folderModal.mode === 'edit' ? '✏ Edit Folder' : '📁 New Folder'}
            </p>
            <div className="space-y-4">
              <div>
                <label className="text-[9px] uppercase tracking-[0.25em] text-zen-black/60 font-bold block mb-2">Quick Level (N1–N5)</label>
                <div className="flex flex-wrap gap-1.5">
                  {['N5', 'N4', 'N3', 'N2', 'N1'].map(lvl => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setFolderModal(prev => ({
                        ...prev,
                        level: prev.level === lvl ? '' : lvl,
                        name: !prev.name || ['N5', 'N4', 'N3', 'N2', 'N1'].includes(prev.name) ? lvl : prev.name,
                      }))}
                      className={`px-3 py-1 rounded-full text-[9px] uppercase tracking-[0.15em] font-bold border transition-all cursor-pointer ${
                        folderModal.level === lvl
                          ? 'bg-zen-black text-white border-zen-black'
                          : 'bg-white text-zen-black/60 border-black/10 hover:border-black/30'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[9px] uppercase tracking-[0.25em] text-zen-black/60 font-bold block mb-1">Folder Name</label>
                <input
                  value={folderModal.name}
                  onChange={e => setFolderModal(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full glass-input px-4 py-2.5 text-sm font-light focus:outline-none rounded-xl text-zen-black"
                  placeholder="e.g. N5, N4 Kanji..."
                  autoFocus
                />
              </div>
              <div>
                <label className="text-[9px] uppercase tracking-[0.25em] text-zen-black/60 font-bold block mb-1">Description</label>
                <input
                  value={folderModal.description}
                  onChange={e => setFolderModal(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full glass-input px-4 py-2.5 text-sm font-light focus:outline-none rounded-xl text-zen-black"
                  placeholder="Optional note"
                />
              </div>
            </div>
            <div className="flex space-x-3 pt-2">
              <button
                onClick={() => setFolderModal(null)}
                className="flex-1 py-2.5 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveFolder}
                disabled={!folderModal.name.trim() || folderSaving}
                className={`flex-1 py-2.5 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold cursor-pointer ${
                  !folderModal.name.trim() || folderSaving ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                {folderSaving ? 'Saving...' : folderModal.mode === 'edit' ? 'Save' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Lessons to Folder Modal */}
      {isAdmin && assignFolder && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)' }}
          onClick={() => setAssignFolder(null)}
        >
          <div
            className="bg-[#fafafa] border border-black/10 shadow-2xl rounded-[24px] p-8 max-w-md w-full animate-scale-in space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-[0.3em] font-bold text-zen-black">
                📁 Add Lessons to &ldquo;{assignFolder.name}&rdquo;
              </p>
              <button
                onClick={() => setAssignFolder(null)}
                className="text-zen-black/40 hover:text-zen-black text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <input
              value={assignSearch}
              onChange={e => setAssignSearch(e.target.value)}
              placeholder="Search study sets..."
              className="w-full glass-input px-4 py-2 text-xs font-light focus:outline-none rounded-xl text-zen-black"
            />
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
              {studySets
                .filter(s => s.folderId !== assignFolder.id)
                .filter(s => !assignSearch.trim() || s.title.toLowerCase().includes(assignSearch.toLowerCase()))
                .map(s => {
                  const checked = assignSelectedIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                        checked ? 'border-zen-black bg-black/5' : 'border-black/10 bg-white/70 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setAssignSelectedIds(prev =>
                            checked ? prev.filter(id => id !== s.id) : [...prev, s.id]
                          )}
                          className="accent-black cursor-pointer"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-zen-black truncate">{s.title}</p>
                          <p className="text-[10px] text-zen-black/50">
                            {s.cardCount} cards {s.folderName ? `· currently in ${s.folderName}` : ''}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })}
              {studySets.filter(s => s.folderId !== assignFolder.id).length === 0 && (
                <p className="text-xs text-zen-black/50 text-center py-6">All lessons are already in this folder.</p>
              )}
            </div>
            <div className="flex space-x-3 pt-2">
              <button
                onClick={() => setAssignFolder(null)}
                className="flex-1 py-2.5 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleAssignStudySets}
                disabled={assignSelectedIds.length === 0 || assignSaving}
                className={`flex-1 py-2.5 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold cursor-pointer ${
                  assignSelectedIds.length === 0 || assignSaving ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                {assignSaving ? 'Adding...' : `Add Selected (${assignSelectedIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
