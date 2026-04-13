require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const QUESTIONS = [
  { expression: '8 + 14', answer: 22 },
  { expression: '19 - 7', answer: 12 },
  { expression: '6 + 9', answer: 15 },
  { expression: '20 - 3', answer: 17 },
  { expression: '11 + 5', answer: 16 },
  { expression: '15 - 8', answer: 7 },
  { expression: '7 + 13', answer: 20 },
  { expression: '18 - 9', answer: 9 },
  { expression: '4 + 12', answer: 16 },
  { expression: '16 - 4', answer: 12 },
  { expression: '2 + 19', answer: 21 },
  { expression: '14 - 6', answer: 8 },
  { expression: '10 + 7', answer: 17 },
  { expression: '13 - 5', answer: 8 },
  { expression: '9 + 8', answer: 17 },
  { expression: '17 - 2', answer: 15 },
  { expression: '5 + 6', answer: 11 },
  { expression: '12 - 1', answer: 11 },
  { expression: '3 + 16', answer: 19 },
  { expression: '20 - 10', answer: 10 },
  { expression: '7 × 8', answer: 56 },
  { expression: '48 ÷ 6', answer: 8 },
  { expression: '9 × 4', answer: 36 },
  { expression: '81 ÷ 9', answer: 9 },
  { expression: '6 × 7', answer: 42 },
  { expression: '64 ÷ 8', answer: 8 },
  { expression: '12 × 5', answer: 60 },
  { expression: '45 ÷ 5', answer: 9 },
  { expression: '11 × 3', answer: 33 },
  { expression: '72 ÷ 9', answer: 8 },
  { expression: '8 × 6', answer: 48 },
  { expression: '56 ÷ 7', answer: 8 },
  { expression: '15 × 2', answer: 30 },
  { expression: '36 ÷ 4', answer: 9 },
  { expression: '14 × 3', answer: 42 },
  { expression: '63 ÷ 7', answer: 9 },
  { expression: '5 × 9', answer: 45 },
  { expression: '100 ÷ 10', answer: 10 },
  { expression: '16 × 4', answer: 64 },
  { expression: '24 ÷ 3', answer: 8 },
  { expression: '3 + 4 × 5', answer: 23 },
  { expression: '20 - 3 × 4', answer: 8 },
  { expression: '8 × 3 + 6', answer: 30 },
  { expression: '18 ÷ 3 + 7', answer: 13 },
  { expression: '12 + 6 ÷ 3', answer: 14 },
  { expression: '25 - 5 × 2', answer: 15 },
  { expression: '7 × 4 - 10', answer: 18 },
  { expression: '9 + 16 ÷ 4', answer: 13 },
  { expression: '30 - 12 ÷ 3', answer: 26 },
  { expression: '5 + 6 × 3', answer: 23 }
];

function shuffle(array) {
  const arr = array.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

let questionQueue = shuffle(QUESTIONS);
let questionIndex = 0;

function generateQuestion() {
  if (questionIndex >= questionQueue.length) {
    questionQueue = shuffle(QUESTIONS);
    questionIndex = 0;
  }
  const question = questionQueue[questionIndex];
  questionIndex += 1;
  return question;
}

async function findOrCreateUser(username) {
  const result = await pool.query(
    'INSERT INTO users (username) VALUES ($1) ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username RETURNING *',
    [username]
  );
  return result.rows[0];
}

async function getActiveQuestion() {
  const result = await pool.query(
    "SELECT * FROM questions WHERE status = 'active' ORDER BY created_at DESC LIMIT 1"
  );
  return result.rows[0] || null;
}

async function createQuestion(expression, answer) {
  const result = await pool.query(
    'INSERT INTO questions (expression, answer) VALUES ($1, $2) RETURNING *',
    [expression, answer]
  );
  return result.rows[0];
}

async function claimWinner(questionId, userId) {
  const result = await pool.query(
    `UPDATE questions 
     SET winner_id = $1, status = 'closed', closed_at = NOW()
     WHERE id = $2 AND status = 'active' AND winner_id IS NULL`,
    [userId, questionId]
  );
  return result.rowCount === 1;
}

async function incrementWins(userId) {
  await pool.query('UPDATE users SET total_wins = total_wins + 1 WHERE id = $1', [userId]);
}

async function getLeaderboard() {
  const result = await pool.query(
    'SELECT username, total_wins, RANK() OVER (ORDER BY total_wins DESC) as rank FROM users WHERE total_wins > 0 ORDER BY total_wins DESC LIMIT 10'
  );
  return result.rows;
}

let currentQuestion = null;
let playerCount = 0;

async function initServer() {
  const existing = await getActiveQuestion();
  if (existing) {
    currentQuestion = existing;
  } else {
    const next = generateQuestion();
    currentQuestion = await createQuestion(next.expression, next.answer);
  }

  const port = process.env.PORT || 3333;
  server.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

app.get('/api/leaderboard', async (req, res) => {
  try {
    const leaderboard = await getLeaderboard();
    res.json(leaderboard);
  } catch (err) {
    console.error('Leaderboard error:', err);
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', players: playerCount });
});

io.on('connection', (socket) => {
  try {
    playerCount += 1;
    io.emit('player_count', { count: playerCount });

    if (currentQuestion) {
      socket.emit('question_update', {
        id: currentQuestion.id,
        expression: currentQuestion.expression
      });
    }

    console.log(`User connected, total: ${playerCount}`);
  } catch (err) {
    console.error('Connection handler error:', err);
  }

  socket.on('join_quiz', async (payload) => {
    try {
      const username = payload && typeof payload.username === 'string' ? payload.username.trim() : '';
      if (!username) {
        socket.emit('error', { message: 'Username is required' });
        return;
      }

      const user = await findOrCreateUser(username);
      socket.data.userId = user.id;
      socket.data.username = user.username;

      socket.emit('joined', { userId: user.id, username: user.username });
    } catch (err) {
      console.error('join_quiz error:', err);
      socket.emit('error', { message: 'Failed to join' });
    }
  });

  socket.on('submit_answer', async (payload) => {
    try {
      if (!socket.data.userId) {
        socket.emit('error', { message: 'Please join first' });
        return;
      }

      if (!currentQuestion) {
        socket.emit('error', { message: 'No active question' });
        return;
      }

      const submittedAnswer = parseFloat(payload && payload.answer);
      const questionId = payload && payload.questionId;
      const questionStartedAt = payload && payload.questionStartedAt;

      if (!Number.isFinite(submittedAnswer)) {
        socket.emit('answer_result', { correct: false, message: 'Please enter a valid number.' });
        return;
      }

      const correctAnswer = parseFloat(currentQuestion.answer);
      if (Math.abs(submittedAnswer - correctAnswer) > 0.001) {
        socket.emit('answer_result', { correct: false, message: 'Wrong answer, try again!' });
        return;
      }

      const won = await claimWinner(questionId, socket.data.userId);
      if (won) {
        await incrementWins(socket.data.userId);
        const solveTimeMs = Date.now() - (Number(questionStartedAt) || Date.now());

        io.emit('winner_declared', {
          username: socket.data.username,
          solveTimeMs,
          questionId
        });

        socket.emit('answer_result', { correct: true, message: 'You won! 🎉' });

        setTimeout(async () => {
          try {
            const next = generateQuestion();
            currentQuestion = await createQuestion(next.expression, next.answer);
            io.emit('question_update', {
              id: currentQuestion.id,
              expression: currentQuestion.expression
            });
          } catch (err) {
            console.error('Next question error:', err);
          }
        }, 3000);
      } else {
        socket.emit('answer_result', { correct: false, message: 'Too slow! Someone beat you to it.' });
      }
    } catch (err) {
      console.error('submit_answer error:', err);
      socket.emit('error', { message: 'Failed to submit answer' });
    }
  });

  socket.on('disconnect', () => {
    try {
      playerCount = Math.max(0, playerCount - 1);
      io.emit('player_count', { count: playerCount });
      console.log(`User disconnected, total: ${playerCount}`);
    } catch (err) {
      console.error('Disconnect handler error:', err);
    }
  });
});

initServer().catch((err) => {
  console.error('Server init error:', err);
  process.exit(1);
});
