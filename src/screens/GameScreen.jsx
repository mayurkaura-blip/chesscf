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
  const agent = AGENTS.find(a => a.id === agentId) || AGENTS.find(a => a.level === levelId) || AGENTS[0]
  const level = LEVELS.find(l => l.id === agent.level) || LEVELS[0]
  const PLAYER = 'w', AI = 'b', TIME_MS = 600_000

  const calcSize = () => Math.max(220, Math.min(window.innerWidth - 16, window.innerHeight - 230, 580))
  const [bSize, setBSize] = useState(calcSize)
  useEffect(() => {
    const fn = () => setBSize(calcSize())
    window.addEventListener('resize', fn)
    return () => window.removeEventListener('resize', fn)
  }, [])

  const chess = useRef(new Chess()), done = useRef(false), clockRef = useRef(null)
  const [fen,      setFen]      = useState(() => chess.current.fen())
  const [history,  setHistory]  = useState([])
  const [gameOver, setGameOver] = useState(null)
  const [aiThink,  setAiThink]  = useState(false)
  const [selSq,    setSelSq]    = useState(null)
  const [legalSq,  setLegalSq]  = useState([])
  const [lastMove, setLastMove] = useState(null)
  const [clocks,   setClocks]   = useState({ w: TIME_MS, b: TIME_MS })

  const endGame = useCallback((outcome, reason) => {
    if (done.current) return
    done.current = true
    clearInterval(clockRef.current)
    const delta = outcome === 'win' ? 15 : outcome === 'loss' ? -15 : 3
    updateProfile({
      wins:   (profile.wins   || 0) + (outcome === 'win'  ? 1 : 0),
      losses: (profile.losses || 0) + (outcome === 'loss' ? 1 : 0),
      draws:  (profile.draws  || 0) + (outcome === 'draw' ? 1 : 0),
      elo:    Math.max(100, (profile.elo || 1200) + delta),
    })
    setGameOver({ outcome, reason, eloDelta: delta })
  }, [profile, updateProfile])

  const checkEnd = useCallback(() => {
    const c = chess.current
    if (c.isCheckmate()) { endGame(c.turn() !== PLAYER ? 'win' : 'loss', 'Checkmate'); return true }
    if (c.isStalemate()) { endGame('draw', 'Stalemate'); return true }
    if (c.isDraw())      { endGame('draw', 'Draw');      return true }
    return false
  }, [endGame])

  useEffect(() => {
    if (gameOver) { clearInterval(clockRef.current); return }
    clockRef.current = setInterval(() => {
      const t = chess.current.turn()
      setClocks(p => {
        const nv = p[t] - 100
        if (nv <= 0) { endGame(t === PLAYER ? 'loss' : 'win', 'Time'); return { ...p, [t]: 0 } }
        return { ...p, [t]: nv }
      })
    }, 100)
    return () => clearInterval(clockRef.current)
  }, [gameOver, endGame])

  const execMove = useCallback((from, to) => {
    const mv = chess.current.move({ from, to, promotion: 'q' })
    if (!mv) return false
    setLastMove({ from: mv.from, to: mv.to })
    setFen(chess.current.fen())
    setHistory(chess.current.history({ verbose: true }))
    setSelSq(null); setLegalSq([])
    checkEnd(); return true
  }, [checkEnd])

  const onDrop = (from, to) => {
    if (gameOver || aiThink || chess.current.turn() !== PLAYER) return false
    return execMove(from, to)
  }

  const onSquareClick = (sq) => {
    if (gameOver || aiThink || chess.current.turn() !== PLAYER) return
    const piece = chess.current.get(sq)
    if (selSq) {
      if (legalSq.includes(sq)) { execMove(selSq, sq); return }
      if (piece && piece.color === PLAYER) {
        const mvs = chess.current.moves({ square: sq, verbose: true })
        setSelSq(sq); setLegalSq(mvs.map(m => m.to)); return
      }
      setSelSq(null); setLegalSq([]); return
    }
    if (piece && piece.color === PLAYER) {
      const mvs = chess.current.moves({ square: sq, verbose: true })
      setSelSq(sq); setLegalSq(mvs.map(m => m.to))
    }
  }

  const doAI = useCallback(async () => {
    if (done.current || chess.current.isGameOver()) return
    setAiThink(true)
    await new Promise(r => setTimeout(r, 300 + Math.random() * 600))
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
    if (!gameOver && chess.current.turn() === AI && !aiThink) doAI()
  }, [fen, gameOver, aiThink, doAI])

  const reset = () => {
    done.current = false; chess.current = new Chess(); clearInterval(clockRef.current)
    setFen(chess.current.fen()); setHistory([]); setLastMove(null)
    setSelSq(null); setLegalSq([]); setClocks({ w: TIME_MS, b: TIME_MS })
    setGameOver(null); setAiThink(false)
  }

  const sqStyles = {}
  if (lastMove) {
    sqStyles[lastMove.from] = { background: 'rgba(255,210,0,0.28)' }
    sqStyles[lastMove.to]   = { background: 'rgba(255,210,0,0.48)' }
  }
  if (selSq) sqStyles[selSq] = { background: 'rgba(70,160,255,0.65)' }
  legalSq.forEach(sq => {
    const occ = chess.current.get(sq)
    sqStyles[sq] = occ
      ? { background: 'radial-gradient(circle, transparent 55%, rgba(70,160,255,0.55) 55%)' }
      : { background: 'radial-gradient(circle, rgba(0,0,0,0.3) 28%, transparent 28%)' }
  })
  if (chess.current.isCheck() && !gameOver) {
    const board = chess.current.board()
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = board[r][f]
      if (p && p.type === 'k' && p.color === chess.current.turn())
        sqStyles[`${'abcdefgh'[f]}${8 - r}`] = { background: 'rgba(220,40,40,0.7)' }
    }
  }

  const isMyTurn = !gameOver && !aiThink && chess.current.turn() === PLAYER
  const inCheck  = chess.current.isCheck() && !gameOver
  const turn     = chess.current.turn()
  const moveNum  = Math.ceil(history.length / 2)
  const movePairs = history.reduce((acc, m, i) => {
    if (i % 2 === 0) acc.push([m]); else acc[acc.length - 1].push(m); return acc
  }, [])

  /* position:fixed + zIndex:999 makes this screen sit ABOVE the global fixed
     Navbar (z-index:100) and BottomNav (z-index:100) so they can't block clicks */
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 999,
      background: '#0d0d0d', display: 'flex', flexDirection: 'column',
      fontFamily: "'Rajdhani', system-ui, sans-serif", overflow: 'hidden',
    }}>

      {/* Top bar */}
      <div style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px',
        background:'#141414', borderBottom:'1px solid #242424', flexShrink:0 }}>
        <button onClick={() => nav('/')} style={{
          background:'none', border:'1px solid #333', color:'#bbb',
          borderRadius:8, width:36, height:36, cursor:'pointer', fontSize:18,
          display:'flex', alignItems:'center', justifyContent:'center' }}>←</button>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ color:'#fff', fontWeight:700, fontSize:'1rem',
            overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
            {agent.icon} {agent.name}
          </div>
          <div style={{ color:'#555', fontSize:'.7rem' }}>Level {agent.level} · ELO {agent.elo}</div>
        </div>
        <button onClick={reset} style={{
          background:'#f0f0f0', color:'#111', border:'none',
          borderRadius:8, padding:'6px 14px', cursor:'pointer', fontWeight:700, fontSize:'.82rem' }}>
          New Game
        </button>
      </div>

      {/* AI row */}
      <div style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px',
        flexShrink:0, borderBottom:'1px solid #1a1a1a', transition:'background .25s',
        background: turn === AI && !gameOver ? '#161b2e' : '#111' }}>
        <div style={{ width:36, height:36, borderRadius:'50%', background:'#1e1e1e',
          display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.25rem' }}>
          {agent.icon}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ color:'#ddd', fontWeight:600, fontSize:'.88rem' }}>{agent.name}</div>
          <div style={{ color:'#555', fontSize:'.7rem' }}>
            {aiThink ? <span style={{ color:'#aaa' }}>⟳ thinking…</span> : `ELO ${agent.elo}`}
          </div>
        </div>
        <div style={{ fontSize:'1.4rem', fontWeight:700, fontVariantNumeric:'tabular-nums',
          transition:'color .25s',
          color: clocks.b < 30000 ? '#e04444' : turn === AI && !gameOver ? '#fff' : '#333' }}>
          {fmt(clocks.b)}
        </div>
      </div>

      {/* Board area */}
      <div style={{ flex:1, minHeight:0, display:'flex', alignItems:'center',
        justifyContent:'center', padding:8, background:'#0d0d0d', position:'relative' }}>
        {inCheck && (
          <div style={{ position:'absolute', top:10, left:'50%', transform:'translateX(-50%)',
            background:'#c0282a', color:'#fff', padding:'3px 14px', borderRadius:20,
            fontWeight:700, fontSize:'.78rem', zIndex:10, pointerEvents:'none', whiteSpace:'nowrap' }}>
            ♔ CHECK
          </div>
        )}
        {aiThink && (
          <div style={{ position:'absolute', bottom:14, left:'50%', transform:'translateX(-50%)',
            background:'rgba(0,0,0,.85)', color:'#aaa', border:'1px solid #2a2a2a',
            padding:'3px 14px', borderRadius:20, fontSize:'.76rem',
            zIndex:10, pointerEvents:'none', whiteSpace:'nowrap' }}>
            🤖 {agent.name} thinking…
          </div>
        )}
        <Chessboard
          id="main-board"
          position={fen}
          onPieceDrop={onDrop}
          onSquareClick={onSquareClick}
          boardWidth={bSize}
          boardOrientation="white"
          arePiecesDraggable={isMyTurn}
          customSquareStyles={sqStyles}
          customBoardStyle={{ borderRadius:4, boxShadow:'0 6px 40px rgba(0,0,0,.9)' }}
          customDarkSquareStyle={{ backgroundColor: '#404040' }}
          customLightSquareStyle={{ backgroundColor: '#f2f2f2' }}
          customDropSquareStyle={{ boxShadow:'inset 0 0 2px 4px rgba(70,160,255,.8)' }}
        />
      </div>

      {/* Player row */}
      <div style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px',
        flexShrink:0, borderTop:'1px solid #1a1a1a', transition:'background .25s',
        background: turn === PLAYER && !gameOver ? '#161b2e' : '#111' }}>
        <div style={{ width:36, height:36, borderRadius:'50%', background:'#1e1e1e',
          display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.25rem' }}>♟</div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ color:'#ddd', fontWeight:600, fontSize:'.88rem' }}>{profile.handle || 'You'}</div>
          <div style={{ color:'#555', fontSize:'.7rem' }}>ELO {profile.elo || 1200}</div>
        </div>
        <div style={{ fontSize:'1.4rem', fontWeight:700, fontVariantNumeric:'tabular-nums',
          transition:'color .25s',
          color: clocks.w < 30000 ? '#e04444' : turn === PLAYER && !gameOver ? '#fff' : '#333' }}>
          {fmt(clocks.w)}
        </div>
      </div>

      {/* Status bar */}
      <div style={{ padding:'7px 12px', background:'#0a0a0a', borderTop:'1px solid #181818',
        flexShrink:0, display:'flex', alignItems:'center', justifyContent:'space-between', gap:10 }}>
        {gameOver ? (
          <>
            <span style={{ fontSize:'.82rem', fontWeight:600,
              color: gameOver.outcome==='win' ? '#4caf50' : gameOver.outcome==='loss' ? '#f44336' : '#ff9800' }}>
              {gameOver.outcome==='win' ? '🏆 You won' : gameOver.outcome==='loss' ? '💀 You lost' : '🤝 Draw'}
              {' · '}{gameOver.reason}{' · '}{gameOver.eloDelta > 0 ? '+' : ''}{gameOver.eloDelta} ELO
            </span>
            <button onClick={reset} style={{
              background:'#f0f0f0', color:'#111', border:'none',
              borderRadius:8, padding:'5px 14px', cursor:'pointer', fontWeight:700, fontSize:'.8rem' }}>
              Play Again
            </button>
          </>
        ) : (
          <span style={{ fontSize:'.8rem', fontWeight: isMyTurn ? 600 : 400,
            color: isMyTurn ? '#4fc3f7' : '#555' }}>
            {aiThink
              ? `⟳ ${agent.name} thinking…`
              : isMyTurn
                ? '◉ Your turn — click a piece, then click a square to move'
                : '⌛ AI is moving…'}
            {moveNum > 0 && <span style={{ color:'#333', marginLeft:8, fontWeight:400 }}>Move {moveNum}</span>}
          </span>
        )}
      </div>

      {/* Move history */}
      {movePairs.length > 0 && (
        <div style={{ display:'flex', gap:6, overflowX:'auto', padding:'4px 12px',
          background:'#080808', flexShrink:0, scrollbarWidth:'none' }}>
          {movePairs.map((pair, i) => (
            <span key={i} style={{ display:'flex', gap:4, whiteSpace:'nowrap', fontSize:'.72rem' }}>
              <span style={{ color:'#333' }}>{i+1}.</span>
              <span style={{ color:'#ccc' }}>{pair[0].san}</span>
              {pair[1] && <span style={{ color:'#777' }}>{pair[1].san}</span>}
            </span>
          ))}
        </div>
      )}

      {gameOver && <GameOverModal result={gameOver} onPlayAgain={reset} />}
    </div>
  )
}
