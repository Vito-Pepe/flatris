const COLS = 10;
const ROWS = 20;
const BLOCK = 24;

const board = document.getElementById('board');
const ctx = board.getContext('2d');
const nextCanvas = document.getElementById('next');
const nctx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayMsg = document.getElementById('overlay-msg');

const COLORS = {
  I: '#7fe39a',
  O: '#f5d020',
  T: '#34c759',
  S: '#fff066',
  Z: '#1f5c2e',
  J: '#b89400',
  L: '#a8e063',
};

const SHAPES = {
  I: [
    [0,0,0,0],
    [1,1,1,1],
    [0,0,0,0],
    [0,0,0,0],
  ],
  O: [
    [1,1],
    [1,1],
  ],
  T: [
    [0,1,0],
    [1,1,1],
    [0,0,0],
  ],
  S: [
    [0,1,1],
    [1,1,0],
    [0,0,0],
  ],
  Z: [
    [1,1,0],
    [0,1,1],
    [0,0,0],
  ],
  J: [
    [1,0,0],
    [1,1,1],
    [0,0,0],
  ],
  L: [
    [0,0,1],
    [1,1,1],
    [0,0,0],
  ],
};

const TYPES = Object.keys(SHAPES);

let grid, current, next, score, lines, level, dropTimer, dropInterval, lastTime, paused, gameOver;
let particles = [];

// ---------- Audio (8-bit stile chiptune) ----------
let audioCtx = null;
let musicGain = null;
let sfxGain = null;
let musicEnabled = true;
let musicTimer = null;
let musicStep = 0;

const MELODY = [
  // Tetris "Korobeiniki" semplificata, frequenze in Hz, [nota, durata in beat]
  ['E5',1],['B4',0.5],['C5',0.5],['D5',1],['C5',0.5],['B4',0.5],
  ['A4',1],['A4',0.5],['C5',0.5],['E5',1],['D5',0.5],['C5',0.5],
  ['B4',1.5],['C5',0.5],['D5',1],['E5',1],
  ['C5',1],['A4',1],['A4',1],[null,1],
  ['D5',1],['F5',0.5],['A5',1],['G5',0.5],['F5',0.5],
  ['E5',1.5],['C5',0.5],['E5',1],['D5',0.5],['C5',0.5],
  ['B4',1],['B4',0.5],['C5',0.5],['D5',1],['E5',1],
  ['C5',1],['A4',1],['A4',1],[null,1],
];

const NOTE_FREQ = {
  'A4':440,'B4':493.88,'C5':523.25,'D5':587.33,'E5':659.25,'F5':698.46,'G5':783.99,'A5':880,
};

function ensureAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  musicGain = audioCtx.createGain();
  musicGain.gain.value = 0.06;
  musicGain.connect(audioCtx.destination);
  sfxGain = audioCtx.createGain();
  sfxGain.gain.value = 0.18;
  sfxGain.connect(audioCtx.destination);
  startMusic();
}

function playNote(freq, duration, type = 'square', gainNode = musicGain, vol = 1) {
  if (!audioCtx || !freq) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(g);
  g.connect(gainNode);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

function startMusic() {
  if (musicTimer) clearInterval(musicTimer);
  musicStep = 0;
  const beatMs = 180;
  const tick = () => {
    if (!musicEnabled || paused || gameOver) return;
    const [note, beats] = MELODY[musicStep % MELODY.length];
    if (note) playNote(NOTE_FREQ[note], beats * beatMs / 1000 * 0.9, 'square', musicGain, 1);
    // bassline ottava sotto ogni 2 step
    if (musicStep % 2 === 0 && note) {
      playNote(NOTE_FREQ[note] / 2, beats * beatMs / 1000 * 0.9, 'triangle', musicGain, 0.6);
    }
    musicStep++;
  };
  musicTimer = setInterval(tick, beatMs);
}

function sfxLineClear(count) {
  if (!audioCtx) return;
  const base = count >= 4 ? 880 : 660;
  for (let i = 0; i < 4; i++) {
    setTimeout(() => playNote(base + i * 110, 0.08, 'square', sfxGain, 1), i * 40);
  }
}

function sfxDrop() {
  if (!audioCtx) return;
  playNote(180, 0.06, 'square', sfxGain, 0.7);
}

function sfxRotate() {
  if (!audioCtx) return;
  playNote(520, 0.04, 'square', sfxGain, 0.5);
}

function sfxGameOver() {
  if (!audioCtx) return;
  [440, 392, 349, 294, 220].forEach((f, i) => {
    setTimeout(() => playNote(f, 0.18, 'sawtooth', sfxGain, 0.9), i * 110);
  });
}

// ---------- Particelle ----------
function spawnLineParticles(rowsCleared) {
  rowsCleared.forEach(r => {
    for (let c = 0; c < COLS; c++) {
      const type = grid[r] && grid[r][c] ? grid[r][c] : TYPES[Math.floor(Math.random() * TYPES.length)];
      const cx = c * BLOCK + BLOCK / 2;
      const cy = r * BLOCK + BLOCK / 2;
      for (let i = 0; i < 6; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1 + Math.random() * 4;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1,
          life: 1,
          decay: 0.015 + Math.random() * 0.02,
          size: 3 + Math.random() * 3,
          color: COLORS[type],
        });
      }
    }
  });
}

function updateParticles(delta) {
  const dt = Math.min(delta, 50) / 16.67;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 0.25 * dt;
    p.life -= p.decay * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    const s = p.size;
    ctx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
  }
  ctx.globalAlpha = 1;
}

function makeGrid() {
  return Array.from({length: ROWS}, () => Array(COLS).fill(null));
}

function randomPiece() {
  const type = TYPES[Math.floor(Math.random() * TYPES.length)];
  const shape = SHAPES[type].map(r => r.slice());
  return {
    type,
    shape,
    x: Math.floor((COLS - shape[0].length) / 2),
    y: type === 'I' ? -1 : 0,
  };
}

function rotate(matrix) {
  const N = matrix.length;
  const result = Array.from({length: N}, () => Array(N).fill(0));
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      result[c][N - 1 - r] = matrix[r][c];
    }
  }
  return result;
}

function collides(piece, dx = 0, dy = 0, shape = piece.shape) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = piece.x + c + dx;
      const ny = piece.y + r + dy;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && grid[ny][nx]) return true;
    }
  }
  return false;
}

function merge(piece) {
  for (let r = 0; r < piece.shape.length; r++) {
    for (let c = 0; c < piece.shape[r].length; c++) {
      if (piece.shape[r][c]) {
        const ny = piece.y + r;
        if (ny < 0) { gameOver = true; return; }
        grid[ny][piece.x + c] = piece.type;
      }
    }
  }
}

function clearLines() {
  const fullRows = [];
  for (let r = 0; r < ROWS; r++) {
    if (grid[r].every(cell => cell)) fullRows.push(r);
  }
  if (fullRows.length) {
    spawnLineParticles(fullRows);
    sfxLineClear(fullRows.length);
    for (let i = fullRows.length - 1; i >= 0; i--) {
      grid.splice(fullRows[i], 1);
      grid.unshift(Array(COLS).fill(null));
    }
    const cleared = fullRows.length;
    const points = [0, 40, 100, 300, 1200][cleared] * level;
    score += points;
    lines += cleared;
    const newLevel = Math.floor(lines / 10) + 1;
    if (newLevel !== level) {
      level = newLevel;
      dropInterval = Math.max(80, 800 - (level - 1) * 60);
    }
  }
}

function drawBlock(context, x, y, type, size = BLOCK) {
  const color = COLORS[type];
  context.fillStyle = color;
  context.fillRect(x * size, y * size, size, size);
  context.fillStyle = 'rgba(255,255,255,0.25)';
  context.fillRect(x * size, y * size, size, 3);
  context.fillRect(x * size, y * size, 3, size);
  context.fillStyle = 'rgba(0,0,0,0.35)';
  context.fillRect(x * size + size - 3, y * size, 3, size);
  context.fillRect(x * size, y * size + size - 3, size, 3);
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(52, 199, 89, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath();
    ctx.moveTo(x * BLOCK, 0);
    ctx.lineTo(x * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * BLOCK);
    ctx.lineTo(COLS * BLOCK, y * BLOCK);
    ctx.stroke();
  }
}

function drawGhost() {
  let dy = 0;
  while (!collides(current, 0, dy + 1)) dy++;
  ctx.globalAlpha = 0.18;
  for (let r = 0; r < current.shape.length; r++) {
    for (let c = 0; c < current.shape[r].length; c++) {
      if (current.shape[r][c]) {
        drawBlock(ctx, current.x + c, current.y + r + dy, current.type);
      }
    }
  }
  ctx.globalAlpha = 1;
}

function draw() {
  ctx.fillStyle = '#0d1f0d';
  ctx.fillRect(0, 0, board.width, board.height);
  drawGrid();

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (grid[r][c]) drawBlock(ctx, c, r, grid[r][c]);
    }
  }

  if (current) {
    drawGhost();
    for (let r = 0; r < current.shape.length; r++) {
      for (let c = 0; c < current.shape[r].length; c++) {
        if (current.shape[r][c] && current.y + r >= 0) {
          drawBlock(ctx, current.x + c, current.y + r, current.type);
        }
      }
    }
  }

  drawParticles();
  drawNext();
  scoreEl.textContent = score;
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawNext() {
  nctx.fillStyle = '#0d1f0d';
  nctx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  if (!next) return;
  const size = 22;
  const shape = next.shape;
  const offsetX = (nextCanvas.width - shape[0].length * size) / 2;
  const offsetY = (nextCanvas.height - shape.length * size) / 2;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (shape[r][c]) {
        const x = offsetX + c * size;
        const y = offsetY + r * size;
        nctx.fillStyle = COLORS[next.type];
        nctx.fillRect(x, y, size, size);
        nctx.fillStyle = 'rgba(255,255,255,0.25)';
        nctx.fillRect(x, y, size, 3);
        nctx.fillRect(x, y, 3, size);
        nctx.fillStyle = 'rgba(0,0,0,0.35)';
        nctx.fillRect(x + size - 3, y, 3, size);
        nctx.fillRect(x, y + size - 3, size, 3);
      }
    }
  }
}

function spawn() {
  current = next || randomPiece();
  next = randomPiece();
  if (collides(current)) {
    gameOver = true;
    showOverlay('Game Over', 'Premi INVIO per ricominciare');
  }
}

function softDrop() {
  if (collides(current, 0, 1)) {
    merge(current);
    if (gameOver) {
      sfxGameOver();
      showOverlay('Game Over', 'Premi INVIO per ricominciare');
      return;
    }
    sfxDrop();
    clearLines();
    spawn();
  } else {
    current.y++;
  }
}

function hardDrop() {
  let dy = 0;
  while (!collides(current, 0, dy + 1)) dy++;
  current.y += dy;
  score += dy * 2;
  softDrop();
}

function tryRotate() {
  const rotated = rotate(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const k of kicks) {
    if (!collides(current, k, 0, rotated)) {
      current.x += k;
      current.shape = rotated;
      sfxRotate();
      return;
    }
  }
}

function showOverlay(title, msg) {
  overlayTitle.textContent = title;
  overlayMsg.textContent = msg;
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

function reset() {
  grid = makeGrid();
  score = 0;
  lines = 0;
  level = 1;
  dropInterval = 800;
  dropTimer = 0;
  lastTime = 0;
  paused = false;
  gameOver = false;
  next = randomPiece();
  spawn();
  hideOverlay();
}

function loop(time = 0) {
  const delta = time - lastTime;
  lastTime = time;
  if (!paused && !gameOver) {
    dropTimer += delta;
    if (dropTimer > dropInterval) {
      softDrop();
      dropTimer = 0;
    }
    updateParticles(delta);
    draw();
  } else if (particles.length) {
    updateParticles(delta);
    draw();
  }
  requestAnimationFrame(loop);
}

document.addEventListener('keydown', (e) => {
  ensureAudio();
  if (gameOver) {
    if (e.key === 'Enter') reset();
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    musicEnabled = !musicEnabled;
    return;
  }
  if (e.key === 'p' || e.key === 'P') {
    paused = !paused;
    if (paused) showOverlay('Pausa', 'Premi P per continuare');
    else hideOverlay();
    return;
  }
  if (paused) return;
  switch (e.key) {
    case 'ArrowLeft':
      if (!collides(current, -1, 0)) current.x--;
      break;
    case 'ArrowRight':
      if (!collides(current, 1, 0)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      dropTimer = 0;
      break;
    case 'ArrowUp':
      tryRotate();
      break;
    case ' ':
      e.preventDefault();
      hardDrop();
      dropTimer = 0;
      break;
  }
  draw();
});

board.addEventListener('click', ensureAudio);

reset();
loop();
