import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Chessboard } from 'react-chessboard'
import { Chess } from 'chess.js'
import { useApp } from '../App'
import { AGENTS } from '../data/agents'
import { LEVELS } from '../data/levels'
import { getBestMove } from '../utils/chessAI'
import GameOverModal from '../components/GameOverModal'

function fmt(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function GameScreen() {
  const { profile, updateProfile } = useApp()
  const nav = useNavigate()
  const [params] = useSearchParams()

  const agentId = params.get('agent') || 'pawn-e'
  const levelId  = parseInt(params.get('level') || '1')
  const agent    = AGENTS.find(a => a.id === agentId) || AGENTS.find(a => a.level === levelId) || AGENTS[0]
  const level    = LEVELS.find(l => l.id === agent.level) || LEVELS[0]
  const playerTurn = 'w'
  const aiTurn     = 'b'
  const TIME = 600

  // Board size — fills available vertical space
  const [bSize, setBSize] = useState(() =>
    Math.min(window.innerWidth - 32, window.innerHeight - 290, 540)
  )
  useEffect(() => {
    const fn = () => setBSize(Math.min(window.innerWidth - 32, window.innerHeight - 290, 540))
    window.addEventListener('resize', fn)
    return () => window.removeEventListener('resize', fn)
  }, [])

  // Core chess state
  const chess   = useRef(new Chess())
  const [fen,     setFen]      = useState(chess.current.fen())
  const [history, setHistory]  = useState([])
  const [gameOver,setGameOver] = useState(null)
  const [aiThink, setAiThink]  = useState(false)
  const done = useRef(false)

  // Click-to-move state
  const [selSq,  setSelSq]  = useState(null)   // selected square
  const [legalSq,setLegalSq]= useState([])      // legal target squares

  // Clocks
  const clockRef = useRef(null)
  const [clocks, setClocks] = useState({ w: TIME * 1000, b: TIME * 1000 })
  const [lastMove,setLastMove] = useState(null)

  // ── End game ──────────────────────────────────
  const endGame = useCallback((outcome, reason) => {
    if (done.current) return
    done.current = true
    clearInterval(clockRef.current)
    const delta = outcome === 'win' ? 15 : outcome === 'loss' ? -15 : 3
    updateProfile({
      wins:   profile.wins   + (outcome === 'win'  ? 1 : 0),
      losses: profile.losses + (outcome === 'loss' ? 1 : 0),
      draws:  profile.draws  + (outcome === 'draw' ? 1 : 0),
      elo: Math.max(100, profile.elo + delta),
    })
    setGameOver({ outcome, reason, eloDelta: delta })
  }, [profile, updateProfile])

  const checkEnd = useCallback(() => {
    const c = chess.current
    if (c.isCheckmate()) { endGame(c.turn() !== playerTurn ? 'win' : 'loss', 'Checkmate'); return true }
    if (c.isStalemate()) { endGame('draw', 'Stalemate'); return true }
    if (c.isDraw())      { endGame('draw', 'Draw'); return true }
    return false
  }, [playerTurn, endGame])

  // ── Clock tick ────────────────────────────────
  useEffect(() => {
    if (gameOver) return
    clockRef.current = setInterval(() => {
      const t = chess.current.turn()
      setClocks(p => {
        const nv = p[t] - 100
        if (nv <= 0) { endGame(t === playerTurn ? 'loss' : 'win', 'Timeout'); return { ...p, [t]: 0 } }
        return { ...p, [t]: nv }
      })
    }, 100)
    return () => clearInterval(clockRef.current)
  }, [gameOver, playerTurn, endGame])

  // ── Shared move executor ───────────────────────
  const execMove = useCallback((from, to) => {
    const mv = chess.current.move({ from, to, promotion: 'q' })
    if (!mv) return false
    setLastMove({ from: mv.from, to: mv.to })
    setFen(chess.current.fen())
    setHistory(chess.current.history({ verbose: true }))
    setSelSq(null)
    setLegalSq([])
    checkEnd()
    return true
  }, [checkEnd])

  // ── Drag-to-move ──────────────────────────────
  const onDrop = (from, to) => {
    if (gameOver || aiThink || chess.current.turn() !== playerTurn) return false
    return execMove(from, to)
  }

  // ── Click-to-move ─────────────────────────────
  const onSquareClick = (sq) => {
    if (gameOver || aiThink || chess.current.turn() !== playerTurn) return
    const piece = chess.current.get(sq)

    if (selSq) {
      // Clicking a legal target → move
      if (legalSq.includes(sq)) {
        execMove(selSq, sq)
        return
      }
      // Clicking own piece → re-select
      if (piece && piece.color === playerTurn) {
        const moves = chess.current.moves({ square: sq, verbose: true })
        setSelSq(sq)
        setLegalSq(moves.map(m => m.to))
        return
      }
      // Clicking empty / enemy without move → deselect
      setSelSq(null)
      setLegalSq([])
      return
    }

    // Nothing selected yet — pick up own piece
    if (piece && piece.color === playerTurn) {
      const moves = chess.current.moves({ square: sq, verbose: true })
      setSelSq(sq)
      setLegalSq(moves.map(m => m.to))
    }
  }

  // ── AI move ───────────────────────────────────
  const doAI = useCallback(async () => {
    if (done.current || chess.current.isGameOver()) return
    setAiThink(true)
    await new Promise(r => setTimeout(r, 350 + Math.random() * 550))
    const mv = getBestMove(chess.current.fen(), level.depth)
    if (mv && !done.current) {
      const m = chess.current.move(mv)
      if (m) {
        setLastMove({ from: m.from, to: m.to })
        setFen(chess.current.fen())
        setHistory(chess.current.history({ verbose: true }))
        checkEnd()
      }
    }
    setAiThink(false)
  }, [level.depth, checkEnd])

  useEffect(() => {
    if (!gameOver && chess.current.turn() === aiTurn && !aiThink) doAI()
  }, [fen, gameOver, aiTurn, aiThink, doAI])

  // ── New game ──────────────────────────────────
  const reset = () => {
    done.current = false
    chess.current = new Chess()
    setFen(chess.current.fen())
    setHistory([])
    setLastMove(null)
    setSelSq(null)
    setLegalSq([])
    setClocks({ w: TIME * 1000, b: TIME * 1000 })
    setGameOver(null)
    setAiThink(false)
  }

  // ── Square highlight styles ───────────────────
  const sqStyles = {}
  if (lastMove) {
    sqStyles[lastMove.from] = { background: 'rgba(255,255,100,0.22)' }
    sqStyles[lastMove.to]   = { background: 'rgba(255,255,100,0.38)' }
  }
  if (selSq) {
    sqStyles[selSq] = { background: 'rgba(100,160,255,0.55)' }
  }
  legalSq.forEach(sq => {
    const occupied = chess.current.get(sq)
    sqStyles[sq] = occupied
      ? { background: 'radial-gradient(circle at center, rgba(100,160,255,0) 55%, rgba(100,160,255,0.45) 55%)' }
      : { background: 'radial-gradient(circle at center, rgba(100,160,255,0.45) 30%, transparent 30%)' }
  })
  // Check highlight
  if (chess.current.isCheck() && !gameOver) {
    const board = chess.current.board()
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f]
        if (p && p.type === 'k' && p.color === chess.current.turn()) {
          sqStyles[`${'abcdefgh'[f]}${8 - r}`] = { background: 'rgba(220,50,50,0.55)' }
        }
      }
    }
  }

  const isMyTurn = !gameOver && !aiThink && chess.current.turn() === playerTurn
  const inCheck  = chess.current.isCheck()
  const moveNum  = Math.ceil(history.length / 2)

  // Pair moves for display
  const movePairs = history.reduce((acc, m, i) => {
    if (i % 2 === 0) acc.push([m])
    else acc[acc.length - 1].push(m)
    return acc
  }, [])

  return (
    <div className="cg-root">

      {/* ── Top bar ── */}
      <header className="cg-topbar">
        <button className="cg-btn-icon" onClick={() => nav('/')} aria-label="Home">
          ←
        </button>
        <div className="cg-topbar-info">
          <span className="cg-topbar-name">{agent.icon} {agent.name}</span>
          <span className="cg-topbar-sub">Level {agent.level} · ELO {agent.elo}</span>
        </div>
        <button className="cg-btn-new" onClick={reset}>New</button>
      </header>

      {/* ── Opponent row ── */}
      <div className="cg-prow cg-opp">
        <div className="cg-avatar">{agent.icon}</div>
        <div className="cg-pinfo">
          <span className="cg-pname">{agent.name}</span>
          <span className="cg-pmeta">
            {aiThink
              ? <span className="cg-thinking-dot">⟳ thinking…</span>
              : `ELO ${agent.elo}`
            }
          </span>
        </div>
        <div className={`cg-clock${!isMyTurn && !gameOver ? ' cg-clock-on' : ''}${clocks.b < 30000 ? ' cg-clock-low' : ''}`}>
          {fmt(clocks.b)}
        </div>
      </div>

      {/* ── Board ── */}
      <main className="cg-board-area">
        {aiThink && (
          <div className="cg-pill cg-pill-think" role="status" aria-live="polite">
            🤖 {agent.name} is thinking…
          </div>
        )}
        {inCheck && !gameOver && (
          <div className="cg-pill cg-pill-check" role="alert">♔ CHECK</div>
        )}
        <Chessboard
          id="cg-board"
          position={fen}
          onPieceDrop={onDrop}
          onSquareClick={onSquareClick}
          boardWidth={Math.max(bSize, 220)}
          boardOrientation="white"
          arePiecesDraggable={isMyTurn}
          customSquareStyles={sqStyles}
          customBoardStyle={{
            borderRadius: '6px',
            boxShadow: '0 6px 32px rgba(0,0,0,.7)',
          }}
          customDarkSquareStyle={{ backgroundColor: '#2d2d2d' }}
          customLightSquareStyle={{ backgroundColor: '#efefef' }}
          customDropSquareStyle={{ boxShadow: 'inset 0 0 2px 4px rgba(100,160,255,0.8)' }}
        />
      </main>

      {/* ── Player row ── */}
      <div className="cg-prow cg-you">
        <div className="cg-avatar">♟</div>
        <div className="cg-pinfo">
          <span className="cg-pname">{profile.handle || 'You'}</span>
          <span className="cg-pmeta">ELO {profile.elo}</span>
        </div>
        <div className={`cg-clock${isMyTurn ? ' cg-clock-on' : ''}${clocks.w < 30000 ? ' cg-clock-low' : ''}`}>
          {fmt(clocks.w)}
        </div>
      </div>

      {/* ── Status bar ── */}
      <div className="cg-status">
        {gameOver ? (
          <>
            <span className={`cg-status-txt cg-${gameOver.outcome}`}>
              {gameOver.outcome === 'win' ? '🏆 You won' : gameOver.outcome === 'loss' ? '💀 You lost' : '🤝 Draw'}
              {' · '}{gameOver.reason}
            </span>
            <button className="cg-btn-new cg-btn-rematch" onClick={reset}>Play Again</button>
          </>
        ) : (
          <span className="cg-status-txt">
            {aiThink
              ? `⟳ ${agent.name} thinking…`
              : isMyTurn
                ? '◉ Your turn — drag or click to move'
                : '⌛ Waiting…'
            }
            {moveNum > 0 && <span className="cg-movenum"> · Move {moveNum}</span>}
          </span>
        )}
      </div>

      {/* ── Move history strip ── */}
      {movePairs.length > 0 && (
        <div className="cg-history" aria-label="Move history">
          <div className="cg-history-inner">
            {movePairs.map((pair, i) => (
              <span key={i} className="cg-mv">
                <span className="cg-mv-n">{i + 1}.</span>
                <span className="cg-mv-w">{pair[0].san}</span>
                {pair[1] && <span className="cg-mv-b">{pair[1].san}</span>}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ── Game Over modal ── */}
      {gameOver && (
        <GameOverModal
          result={gameOver}
          onPlayAgain={reset}
        />
      )}
    </div>
  )
}
