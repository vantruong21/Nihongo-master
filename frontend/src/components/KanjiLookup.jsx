import { useState, useEffect, useRef, useCallback } from 'react';
import { API_BASE_URL } from '../config';

const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];

const LEVEL_LABELS = {
  N5: 'N5 — Basic',
  N4: 'N4 — Elementary',
  N3: 'N3 — Intermediate',
  N2: 'N2 — Upper Intermediate',
  N1: 'N1 — Advanced',
};

const KanjiLookup = ({ onBack }) => {
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokes, setStrokes] = useState([]);
  const currentStroke = useRef([]);
  const [candidates, setCandidates] = useState([]);
  const [activeCandidate, setActiveCandidate] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeLevel, setActiveLevel] = useState('N5');
  const [allKanji, setAllKanji] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedKanji, setSelectedKanji] = useState(null);

  // Instant LLM lookup state
  const [llmQuery, setLlmQuery] = useState('');
  const [llmResult, setLlmResult] = useState(null);
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState('');

  const recognitionTimer = useRef(null);
  const searchDebounceTimer = useRef(null);
  const llmCacheRef = useRef(new Map());
  const llmAbortRef = useRef(null);
  const handwritingAbortRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/study-sets/kanji-cards`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to fetch kanji cards');
        return res.json();
      })
      .then(kanji => {
        if (!cancelled) setAllKanji(Array.isArray(kanji) ? kanji : []);
      })
      .catch(e => {
        console.error('Error fetching kanji:', e);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      clearTimeout(recognitionTimer.current);
      clearTimeout(searchDebounceTimer.current);
      llmAbortRef.current?.abort();
      handwritingAbortRef.current?.abort();
    };
  }, []);

  const triggerLlmLookup = useCallback(async (rawQuery) => {
    const query = (rawQuery || '').trim();
    if (!query) {
      llmAbortRef.current?.abort();
      setLlmQuery('');
      setLlmResult(null);
      setLlmError('');
      setLlmLoading(false);
      return;
    }

    setLlmQuery(query);
    setLlmError('');

    const cacheKey = query.toLowerCase();
    if (llmCacheRef.current.has(cacheKey)) {
      llmAbortRef.current?.abort();
      setLlmResult({ ...llmCacheRef.current.get(cacheKey), cached: true, latencyMs: 0 });
      setLlmLoading(false);
      return;
    }

    llmAbortRef.current?.abort();
    const controller = new AbortController();
    llmAbortRef.current = controller;

    setLlmLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/kanji/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
        signal: controller.signal,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Lookup failed');
      }

      llmCacheRef.current.set(cacheKey, data);
      setLlmResult(data);
    } catch (err) {
      if (err.name === 'AbortError') return;
      setLlmError(err.message || 'Cannot connect to LLM lookup server');
    } finally {
      if (llmAbortRef.current === controller) {
        setLlmLoading(false);
      }
    }
  }, []);

  const handleSearchChange = (value) => {
    setSearchTerm(value);
    setActiveCandidate(null);
    clearTimeout(searchDebounceTimer.current);

    if (!value.trim()) {
      triggerLlmLookup('');
      return;
    }

    searchDebounceTimer.current = setTimeout(() => {
      triggerLlmLookup(value);
    }, 300);
  };

  const getPos = (e, canvas) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    if (e.touches && e.touches.length > 0) {
      return [
        (e.touches[0].clientX - rect.left) * scaleX,
        (e.touches[0].clientY - rect.top) * scaleY,
      ];
    }
    if (e.changedTouches && e.changedTouches.length > 0) {
      return [
        (e.changedTouches[0].clientX - rect.left) * scaleX,
        (e.changedTouches[0].clientY - rect.top) * scaleY,
      ];
    }
    return [
      (e.clientX - rect.left) * scaleX,
      (e.clientY - rect.top) * scaleY,
    ];
  };

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(canvas.width / 2, 0);
    ctx.lineTo(canvas.width / 2, canvas.height);
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    strokes.forEach(stroke => {
      if (stroke.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(stroke[0][0], stroke[0][1]);
      stroke.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.stroke();
    });
  }, [strokes]);

  useEffect(() => { redraw(); }, [redraw]);

  const recognizeHandwriting = useCallback(async (currentStrokes) => {
    if (!currentStrokes || currentStrokes.length === 0) return;

    handwritingAbortRef.current?.abort();
    const controller = new AbortController();
    handwritingAbortRef.current = controller;

    try {
      const ink = currentStrokes.map(stroke => [
        stroke.map(p => p[0]),
        stroke.map(p => p[1]),
        stroke.map((_, i) => i * 100),
      ]);
      const body = JSON.stringify({
        options: 'enable_pre_space',
        requests: [{
          writing_guide: { writing_area_width: 200, writing_area_height: 200 },
          ink,
          language: 'ja',
          max_num_results: 8,
          max_completions: 0,
        }],
      });
      const res = await fetch(
        'https://inputtools.google.com/request?itc=ja-t-i0-handwrit&app=translate',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal }
      );
      const json = await res.json();
      if (json[0] === 'SUCCESS' && json[1]?.[0]?.[1]) {
        const list = json[1][0][1].slice(0, 8);
        setCandidates(list);
        if (list.length > 0) {
          setActiveCandidate(list[0]);
          triggerLlmLookup(list[0]);
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.error('Handwriting recognition error:', e);
      }
    }
  }, [triggerLlmLookup]);

  const onMouseDown = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    const [x, y] = getPos(e, canvas);
    currentStroke.current = [[x, y]];
    setIsDrawing(true);
  };

  const onMouseMove = (e) => {
    if (!isDrawing) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const [x, y] = getPos(e, canvas);
    const stroke = currentStroke.current;
    const prev = stroke[stroke.length - 1];
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev[0], prev[1]);
    ctx.lineTo(x, y);
    ctx.stroke();
    currentStroke.current = [...stroke, [x, y]];
  };

  const onMouseUp = (e) => {
    if (!isDrawing) return;
    e.preventDefault();
    const newStrokes = [...strokes, currentStroke.current];
    setStrokes(newStrokes);
    currentStroke.current = [];
    setIsDrawing(false);
    clearTimeout(recognitionTimer.current);
    recognitionTimer.current = setTimeout(() => {
      recognizeHandwriting(newStrokes);
    }, 280);
  };

  const undoStroke = () => {
    if (strokes.length === 0) return;
    const nextStrokes = strokes.slice(0, -1);
    setStrokes(nextStrokes);
    clearTimeout(recognitionTimer.current);
    if (nextStrokes.length === 0) {
      setCandidates([]);
      setActiveCandidate(null);
      if (!searchTerm.trim()) triggerLlmLookup('');
    } else {
      recognitionTimer.current = setTimeout(() => {
        recognizeHandwriting(nextStrokes);
      }, 220);
    }
  };

  const clearCanvas = () => {
    setStrokes([]);
    setCandidates([]);
    setActiveCandidate(null);
    clearTimeout(recognitionTimer.current);
    handwritingAbortRef.current?.abort();
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    redraw();
  };

  const displayKanji = searchTerm
    ? allKanji.filter(q => {
        const s = searchTerm.toLowerCase();
        return (
          (q.prompt && q.prompt.includes(searchTerm)) ||
          (q.answer && q.answer.toLowerCase().includes(s)) ||
          (q.hint && q.hint.toLowerCase().includes(s))
        );
      })
    : allKanji.filter(q => {
        const lvl = (q.level || '').toUpperCase();
        return lvl === activeLevel || (!q.level && activeLevel === 'N5');
      });

  return (
    <div className="min-h-screen flex flex-col relative overflow-x-hidden">
      <div className="mt-16 px-8 md:px-16 pt-10 pb-6 z-10">
        <button
          onClick={onBack}
          className="glass-link text-[10px] uppercase tracking-[0.2em] text-zen-black/60 hover:text-zen-black transition-colors duration-300 mb-6 inline-block font-bold cursor-pointer"
        >
          ← Repository
        </button>
        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-[0.4em] text-zen-black/60 font-bold">Instant AI Exploration</p>
          <h1 className="text-4xl md:text-5xl font-extralight text-zen-black tracking-tighter">
            Kanji Explorer
          </h1>
        </div>
        <div className="w-full h-0.5 bg-gradient-to-r from-zen-black via-white/50 to-transparent mt-6" />
      </div>

      <div className="flex-1 px-8 md:px-16 pb-16 z-10">
        <div className="flex flex-col lg:flex-row gap-8 max-w-7xl mx-auto">

          {/* Left: Search + Canvas */}
          <div className="lg:w-80 flex-shrink-0 space-y-6">
            <div className="glass-panel p-6 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[9px] uppercase tracking-[0.3em] text-zen-black/60 font-bold">⚡ Instant Search</p>
                {searchTerm && (
                  <button
                    onClick={() => handleSearchChange('')}
                    className="text-[8px] uppercase tracking-[0.2em] font-bold text-zen-black/40 hover:text-zen-black cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                type="text"
                value={searchTerm}
                onChange={e => handleSearchChange(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    clearTimeout(searchDebounceTimer.current);
                    triggerLlmLookup(searchTerm);
                  }
                }}
                placeholder="Kanji, Romaji, Hán Việt, nghĩa..."
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck="false"
                className="w-full glass-input px-4 py-2.5 text-sm font-light focus:outline-none rounded-xl text-zen-black placeholder-black/30"
              />
              <p className="text-[9px] text-zen-black/40 leading-relaxed">
                Type Kanji, Kana, Romaji, or Vietnamese — LLM returns instant details.
              </p>
            </div>

            <div className="glass-panel p-6 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-[9px] uppercase tracking-[0.3em] text-zen-black/60 font-bold">✏ Draw Kanji</p>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={undoStroke}
                    disabled={strokes.length === 0}
                    className={`text-[8px] uppercase tracking-[0.2em] font-bold border border-black/10 rounded-full px-2.5 py-1 transition-colors duration-200 ${
                      strokes.length === 0
                        ? 'text-zen-black/20 cursor-not-allowed'
                        : 'text-zen-black/50 hover:text-zen-black/80 hover:border-black/20 cursor-pointer'
                    }`}
                  >
                    Undo
                  </button>
                  <button
                    onClick={clearCanvas}
                    className="text-[8px] uppercase tracking-[0.2em] font-bold text-zen-black/40 hover:text-zen-black/70 border border-black/10 hover:border-black/20 rounded-full px-3 py-1 transition-colors duration-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <canvas
                ref={canvasRef}
                width={400}
                height={400}
                className="w-full aspect-square rounded-xl border border-black/10 bg-white/60 cursor-crosshair touch-none"
                style={{ touchAction: 'none' }}
                onMouseDown={onMouseDown}
                onMouseMove={onMouseMove}
                onMouseUp={onMouseUp}
                onMouseLeave={onMouseUp}
                onTouchStart={onMouseDown}
                onTouchMove={onMouseMove}
                onTouchEnd={onMouseUp}
              />
              {candidates.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[8px] uppercase tracking-[0.2em] text-zen-black/40 font-bold">
                    Recognized Candidates (click to inspect)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {candidates.map((c, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          setActiveCandidate(c);
                          triggerLlmLookup(c);
                        }}
                        className={`w-10 h-10 flex items-center justify-center text-lg font-light transition-all duration-200 cursor-pointer rounded-xl border ${
                          activeCandidate === c
                            ? 'bg-zen-black text-white border-zen-black scale-105 shadow-md'
                            : 'glass-panel glass-panel-hover text-zen-black border-black/10 hover:scale-110'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[8px] text-zen-black/35 leading-relaxed">
                Draw a Kanji — top candidate is looked up automatically via LLM.
              </p>
            </div>
          </div>

          {/* Right: Instant LLM Result + Level Tabs + Local Grid */}
          <div className="flex-1 space-y-6">
            {/* Instant LLM Result Card */}
            {(llmLoading || llmResult || llmError) && (
              <div className="glass-panel p-6 md:p-8 space-y-5 animate-fade-in border border-black/10">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] uppercase tracking-[0.3em] font-bold text-zen-black/60">
                      ⚡ Instant AI Dictionary
                    </span>
                    {llmQuery && (
                      <span className="text-[9px] px-2 py-0.5 rounded-full bg-black/5 text-zen-black/60 font-medium">
                        &ldquo;{llmQuery}&rdquo;
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {llmResult && !llmLoading && (
                      <span className="text-[9px] uppercase tracking-[0.15em] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2.5 py-0.5 rounded-full">
                        {llmResult.cached ? '⚡ Cached' : `⚡ ${((llmResult.latencyMs || 0) / 1000).toFixed(2)}s`}
                      </span>
                    )}
                    <button
                      onClick={() => triggerLlmLookup('')}
                      className="text-[9px] uppercase tracking-[0.2em] font-bold text-zen-black/40 hover:text-zen-black cursor-pointer px-2 py-0.5"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {llmLoading && !llmResult ? (
                  <div className="flex items-center gap-3 py-6">
                    <div className="w-5 h-5 border-2 border-black/15 border-t-black rounded-full animate-spin" />
                    <p className="text-xs text-zen-black/60 font-medium">Looking up &ldquo;{llmQuery}&rdquo;...</p>
                  </div>
                ) : llmError ? (
                  <div className="text-xs text-red-600 bg-red-50/50 border border-red-200/60 rounded-xl px-4 py-3">
                    {llmError}
                  </div>
                ) : llmResult && (
                  <div className={`space-y-5 transition-opacity duration-150 ${llmLoading ? 'opacity-60' : 'opacity-100'}`}>
                    <div className="flex flex-col sm:flex-row sm:items-start gap-6">
                      {/* Main Kanji Box */}
                      <div className="w-28 h-28 flex-shrink-0 rounded-2xl bg-white/70 border border-black/10 flex flex-col items-center justify-center p-2 shadow-sm">
                        <span className="text-5xl font-light text-zen-black leading-none">
                          {llmResult.kanji}
                        </span>
                        {llmResult.hanViet && (
                          <span className="mt-2 text-[9px] uppercase tracking-[0.2em] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                            {llmResult.hanViet}
                          </span>
                        )}
                      </div>

                      {/* Details */}
                      <div className="flex-1 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {llmResult.jlpt && (
                            <span className="text-[9px] uppercase tracking-[0.2em] font-bold text-amber-700 bg-amber-50 border border-amber-200/60 px-2.5 py-0.5 rounded-full">
                              JLPT {llmResult.jlpt}
                            </span>
                          )}
                          {Number.isFinite(llmResult.strokes) && llmResult.strokes > 0 && (
                            <span className="text-[9px] uppercase tracking-[0.2em] font-bold text-zen-black/60 bg-white/60 border border-black/10 px-2.5 py-0.5 rounded-full">
                              {llmResult.strokes} nét
                            </span>
                          )}
                        </div>

                        <div>
                          <p className="text-[9px] uppercase tracking-[0.25em] text-zen-black/40 font-bold">Nghĩa tiếng Việt</p>
                          <p className="text-base font-medium text-zen-black mt-0.5">{llmResult.meaningVi}</p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div>
                            <p className="text-[9px] uppercase tracking-[0.25em] text-zen-black/40 font-bold">Onyomi</p>
                            <p className="text-xs text-zen-black/80 font-medium mt-0.5">
                              {Array.isArray(llmResult.onyomi) && llmResult.onyomi.length > 0
                                ? llmResult.onyomi.join(' · ')
                                : '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[9px] uppercase tracking-[0.25em] text-zen-black/40 font-bold">Kunyomi</p>
                            <p className="text-xs text-zen-black/80 font-medium mt-0.5">
                              {Array.isArray(llmResult.kunyomi) && llmResult.kunyomi.length > 0
                                ? llmResult.kunyomi.join(' · ')
                                : '—'}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {llmResult.mnemonic && (
                      <div className="bg-amber-50/50 border border-amber-200/50 rounded-xl px-4 py-2.5 text-xs text-amber-900/80 italic">
                        🧠 {llmResult.mnemonic}
                      </div>
                    )}

                    {Array.isArray(llmResult.examples) && llmResult.examples.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[9px] uppercase tracking-[0.25em] text-zen-black/40 font-bold">Ví dụ</p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {llmResult.examples.map((ex, idx) => (
                            <div key={idx} className="bg-white/60 border border-black/5 rounded-xl px-3.5 py-2.5">
                              <p className="text-sm font-medium text-zen-black">{ex.word}</p>
                              <p className="text-[11px] text-zen-black/50">{ex.reading}</p>
                              <p className="text-xs text-zen-black/75 mt-1">{ex.meaningVi}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {Array.isArray(llmResult.related) && llmResult.related.length > 0 && (
                      <div className="space-y-2 pt-1 border-t border-black/5">
                        <p className="text-[9px] uppercase tracking-[0.25em] text-zen-black/40 font-bold">Kanji liên quan</p>
                        <div className="flex flex-wrap gap-2">
                          {llmResult.related.map((rel, idx) => (
                            <button
                              key={idx}
                              onClick={() => triggerLlmLookup(rel.kanji)}
                              className="px-3 py-1.5 rounded-xl bg-white/60 hover:bg-white border border-black/10 text-left transition-all cursor-pointer flex items-center gap-2 hover:scale-[1.02]"
                            >
                              <span className="text-base font-light text-zen-black">{rel.kanji}</span>
                              <span className="text-[10px] text-zen-black/60">
                                {rel.hanViet ? `${rel.hanViet} · ` : ''}{rel.meaningVi}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Local Repository Level Tabs */}
            {!searchTerm && (
              <div className="flex flex-wrap gap-2">
                {LEVELS.map(level => (
                  <button
                    key={level}
                    onClick={() => setActiveLevel(level)}
                    className={`px-4 py-2 rounded-full text-[9px] uppercase tracking-[0.2em] font-bold transition-all duration-200 cursor-pointer border ${
                      activeLevel === level
                        ? 'bg-zen-black text-white border-zen-black'
                        : 'glass-btn text-zen-black/60 border-black/10 hover:border-black/20'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            )}

            <p className="text-[10px] uppercase tracking-[0.3em] text-zen-black/60 font-bold">
              {searchTerm
                ? `Saved Decks for "${searchTerm}" — ${displayKanji.length} found`
                : `${LEVEL_LABELS[activeLevel]} — ${displayKanji.length} characters in decks`}
            </p>

            {loading ? (
              <div className="flex items-center justify-center py-24">
                <div className="glass-panel p-10 text-center space-y-4">
                  <div className="w-10 h-10 border-2 border-black/10 border-t-black rounded-full mx-auto animate-spin" />
                  <p className="text-[10px] uppercase tracking-[0.3em] text-zen-black/60 font-semibold">Loading...</p>
                </div>
              </div>
            ) : displayKanji.length === 0 ? (
              <div className="glass-panel p-12 text-center">
                <p className="text-4xl font-light text-zen-black/20 mb-4">空</p>
                <p className="text-zen-black/60 text-sm">
                  {searchTerm ? 'No saved deck cards matched your search.' : `No Kanji tagged as ${activeLevel} in decks yet.`}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-5 sm:grid-cols-7 md:grid-cols-9 lg:grid-cols-10 xl:grid-cols-12 gap-2">
                {displayKanji.map((q, i) => (
                  <button
                    key={q.id || i}
                    onClick={() => setSelectedKanji(q)}
                    title={q.answer}
                    className="aspect-square glass-panel glass-panel-hover flex items-center justify-center text-2xl font-light text-zen-black hover:scale-110 transition-transform duration-200 cursor-pointer rounded-2xl relative group"
                  >
                    {q.prompt}
                    {q.level && (
                      <span className="absolute top-0.5 right-1 text-[6px] text-zen-black/30 font-bold opacity-0 group-hover:opacity-100 transition-opacity">
                        {q.level}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detail Popup */}
      {selectedKanji && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(6px)' }}
          onClick={() => setSelectedKanji(null)}
        >
          <div
            className="bg-[#fafafa] border border-black/10 shadow-2xl rounded-[28px] p-10 max-w-sm w-full animate-scale-in text-center space-y-5"
            onClick={e => e.stopPropagation()}
          >
            {selectedKanji.level && (
              <span className="text-[8px] uppercase tracking-[0.3em] font-bold text-amber-600 bg-amber-50 border border-amber-200/50 rounded-full px-3 py-1">
                JLPT {selectedKanji.level}
              </span>
            )}
            <p className="text-8xl font-light text-zen-black leading-none">{selectedKanji.prompt}</p>
            <div className="space-y-1 pt-2 border-t border-black/5">
              <p className="text-[9px] uppercase tracking-[0.3em] text-zen-black/40 font-bold">Meaning</p>
              <p className="text-lg font-light text-zen-black">{selectedKanji.answer}</p>
            </div>
            {selectedKanji.hint && (
              <div className="space-y-1">
                <p className="text-[9px] uppercase tracking-[0.3em] text-zen-black/40 font-bold">💡 Hint</p>
                <p className="text-sm text-zen-black/60 font-light italic">{selectedKanji.hint}</p>
              </div>
            )}
            {selectedKanji.mnemonic && (
              <div className="space-y-1">
                <p className="text-[9px] uppercase tracking-[0.3em] text-zen-black/40 font-bold">🧠 Mnemonic</p>
                <p className="text-sm text-amber-700/80 font-medium italic bg-amber-50/60 border border-amber-100 rounded-xl px-4 py-2">
                  {selectedKanji.mnemonic}
                </p>
              </div>
            )}
            <div className="flex items-center justify-center gap-4 pt-2">
              <button
                onClick={() => {
                  const prompt = selectedKanji.prompt;
                  setSelectedKanji(null);
                  triggerLlmLookup(prompt);
                }}
                className="px-4 py-2 glass-btn text-[9px] uppercase tracking-[0.2em] font-bold cursor-pointer"
              >
                ⚡ AI Lookup
              </button>
              <button
                onClick={() => setSelectedKanji(null)}
                className="text-[9px] uppercase tracking-[0.2em] font-bold text-zen-black/40 hover:text-zen-black transition-colors duration-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default KanjiLookup;
