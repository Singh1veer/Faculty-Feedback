import "dotenv/config";
import express from "express";
import cors from "cors";
import pool from "./lib/db.js";
import supabase from "./lib/supabase.js";
import rateLimit from 'express-rate-limit';
const app = express();
const allowedOrigins = [process.env.FRONTEND_URL, 'http://localhost:5173'].filter(Boolean);
app.use(cors({
  origin: allowedOrigins,
}));
app.use(express.json());


app.get("/", (req, res) => {
  res.json({ status: "ok" });
});
const commentLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10, 
  message: { error: 'Too many comments submitted. Please try again later.' },
});
const ratingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, 
  max: 1,
  message: { error: '1 rating per faculty' },
});
// app.get("/api/faculty", async (req, res) => {
//   try {
//     const { department, name } = req.query;
    
//     let query = "SELECT * FROM faculty WHERE 1=1";
//     const values = [];
    
//     if (department) {
//       values.push(`%${department}%`);
//       query += ` AND department ILIKE $${values.length}`;
//     }

//     if (name) {
//       values.push(`%${name}%`);
//       query += ` AND name ILIKE $${values.length}`;
//     }

//     const result = await pool.query(query, values);
//     res.json(result.rows);
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: "Something went wrong" });
//   }
// });

app.post("/api/visits", async (req, res) => {
  try {
    const { deviceToken } = req.body;
    if (!deviceToken) {
      return res.status(400).json({ error: "deviceToken is required" });
    }
    await pool.query(
      `INSERT INTO visit (device_token) VALUES ($1) ON CONFLICT (device_token) DO NOTHING`,
      [deviceToken]
    );
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.get("/api/stats", async (req, res) => {
  try {
    const [visitors, ratings, comments] = await Promise.all([
      pool.query("SELECT COUNT(*)::int AS count FROM visit"),
      pool.query("SELECT COUNT(*)::int AS count FROM rating"),
      pool.query("SELECT COUNT(*)::int AS count FROM comment WHERE status = 'approved'"),
    ]);
    res.json({
      visitors: visitors.rows[0].count,
      ratings: ratings.rows[0].count,
      comments: comments.rows[0].count,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.get("/api/faculty", async (req, res) => {
  try {
    const { department, name } = req.query;

    let query = `
      SELECT f.id, f.name, f.department,
        COALESCE(AVG(r.score), 0)::numeric(10,1) AS average,
        COUNT(r.id) AS total
      FROM faculty f
      LEFT JOIN rating r ON r.faculty_id = f.id
      WHERE 1=1
    `;
    const values = [];

    if (department) {
      values.push(`%${department}%`);
      query += ` AND f.department ILIKE $${values.length}`;
    }
    if (name) {
      values.push(`%${name}%`);
      query += ` AND f.name ILIKE $${values.length}`;
    }

    query += ` GROUP BY f.id, f.name, f.department ORDER BY f.name`;

    const result = await pool.query(query, values);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});


app.get("/api/faculty/:id/rating-summary", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "SELECT AVG(score)::numeric(10,1) AS average, COUNT(*) AS total FROM rating WHERE faculty_id = $1",
      [id],
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.get("/api/faculty/:id/rating-breakdown", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT score, COUNT(*) AS count FROM rating WHERE faculty_id = $1 GROUP BY score`,
      [id]
    );
    const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    result.rows.forEach(row => { breakdown[row.score] = parseInt(row.count); });
    res.json(breakdown);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});



app.get("/api/faculty/:name", async (req, res) => {
  try {
    const { name } = req.params;
    const result = await pool.query("SELECT * FROM faculty WHERE name = $1", [
      name,
    ]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Faculty not found" });
    }
    
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});
app.post("/api/ratings",async (req, res) => {
  try {
    const facultyId = req.body.facultyId;
    const score = req.body.score;
    const deviceToken =req.body.deviceToken;
    if (!facultyId || !score || score < 1 || score > 5) {
      return res
      .status(400)
      .json({ error: "facultyId and score are required" });
    }
    
    const existing = await pool.query(
      'SELECT * FROM rating WHERE faculty_id = $1 AND device_token = $2',
      [facultyId, deviceToken]
    );
        if (existing.rows.length > 0) {
      return res.status(409).json({
        error: 'You have already rated this faculty member',
        existingRating: existing.rows[0],
      });
    }
    const result = await pool.query(
      'INSERT INTO rating (faculty_id, score, device_token) VALUES ($1, $2, $3) RETURNING *',
      [facultyId, score, deviceToken]
    );
    
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

//<<<<-------------------------AUTHENTICATION------------------------->>

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const token = authHeader.replace('Bearer ', '');
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      return res.status(401).json({ error: 'Invalid session' });
    }
    if (!data.user.email.endsWith('@thapar.edu')) {
     await supabase.auth.admin.deleteUser(user.id); 
     return res.status(403).json({ error: 'Only college accounts are allowed' });
}
    const suspendedCheck = await pool.query(
      'SELECT * FROM suspended_user WHERE user_id = $1',
      [data.user.id]
    );
    await pool.query(
      `INSERT INTO users (id, email) VALUES ($1, $2)ON CONFLICT (id) DO NOTHING`,
      [data.user.id, data.user.email]
    );
    if (suspendedCheck.rows.length > 0) {
      return res.status(403).json({ error: 'Your account has been suspended' });
    }

    req.user = data.user;
    next();
  } 
  catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
}

app.post("/api/auth/send-otp", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.endsWith("@thapar.edu")) {
      return res
        .status(400)
        .json({ error: "A valid college email is required" });
    }

    const { error } = await supabase.auth.signInWithOtp({
      email,
    });

    if (error) {
      console.error(error);
      return res.status(500).json({ error: "Failed to send OTP" });
    }

    res.json({ message: "OTP sent" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.post("/api/auth/verify-otp", async (req, res) => {
  try {
    const { email, token } = req.body;

    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });

    if (error) {
      return res.status(401).json({ error: "Invalid or expired code" });
    }

    res.json({ session: data.session, user: data.user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.get("/api/protected-test", requireAuth, (req, res) => {
  res.json({ message: `Hello ${req.user.email}, you are authenticated` });
});

//<<-----------------------------------Comment Section-------------------------------------->>
import { Filter } from 'bad-words';
const filter = new Filter();

app.post('/api/comments', requireAuth,commentLimiter, async (req, res) => {
  try {
    const { facultyId, text, semester } = req.body;
    const userId = req.user.id;

    if (!facultyId || !text || !semester) {
      return res.status(400).json({ error: 'facultyId, text, and semester are required' });
    }

    if (filter.isProfane(text)) {
      return res.status(400).json({ error: 'Please remove inappropriate language and try again' });
    }

    const result = await pool.query(
      'INSERT INTO comment (faculty_id, user_id, text, semester) VALUES ($1, $2, $3, $4) RETURNING *',
      [facultyId, userId, text, semester]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

import { toPublicComment } from './lib/serializers.js';

app.get('/api/comments', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.faculty_id, c.text, c.semester, c.status, c.created_at,
              f.name AS faculty_name, f.department AS faculty_department
       FROM comment c
       JOIN faculty f ON f.id = c.faculty_id
       WHERE c.status = 'approved'
       ORDER BY c.created_at DESC, c.id DESC`
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

app.get('/api/ratings', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.id, r.faculty_id, r.score, r.created_at,
              f.name AS faculty_name, f.department AS faculty_department
       FROM rating r
       JOIN faculty f ON f.id = r.faculty_id
       ORDER BY r.created_at DESC, r.id DESC`
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

app.get('/api/faculty/:id/comments', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "SELECT * FROM comment WHERE faculty_id = $1 AND status = 'approved' ORDER BY created_at DESC",
      [id]
    );
    res.json(result.rows.map(toPublicComment));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});


//<<--------- Admin moderation in comment section--------->>

//requireAdmin Middleware

async function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const token = authHeader.replace('Bearer ', '');
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return res.status(401).json({ error: 'Invalid session' });
  }

  const adminCheck = await pool.query(
    'SELECT * FROM admin_user WHERE user_id = $1',
    [data.user.id]
  );

  if (adminCheck.rows.length === 0) {
    return res.status(403).json({ error: 'Admin access required' });
  }

  req.user = data.user;
  next();
}

app.get('/api/admin/comments/pending', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM comment WHERE status = 'pending' ORDER BY created_at ASC"
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

app.patch('/api/admin/comments/:id/moderate', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be approved or rejected' });
    }

    const result = await pool.query(
      'UPDATE comment SET status = $1 WHERE id = $2 RETURNING *',
      [status, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});
app.get('/api/admin/protected-test', requireAdmin, (req, res) => {
  res.json({ message: `Hello admin ${req.user.email}` });
});
//<<=------------------------------Admin priveleges---------------------------------->>


//<<=--------------------For adding faculties------------------------->>

app.post('/api/admin/faculty', requireAdmin, async (req, res) => {
  try {
    const { name, department } = req.body;
    if (!name || !department) {
      return res.status(400).json({ error: 'name and department are required' });
    }
    const result = await pool.query(
      'INSERT INTO faculty (name, department) VALUES ($1, $2) RETURNING *',
      [name, department]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

app.patch('/api/admin/faculty/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, department } = req.body;
    const result = await pool.query(
      'UPDATE faculty SET name = COALESCE($1, name), department = COALESCE($2, department) WHERE id = $3 RETURNING *',
      [name, department, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Faculty not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

app.delete('/api/admin/faculty/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM faculty WHERE id = $1 RETURNING *', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Faculty not found' });
    }
    res.json({ message: 'Faculty deleted', faculty: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

//<<=--------------------For suspension of student accounts------------------------->>
app.post('/api/admin/users/:userId/suspend', requireAdmin, async (req, res) => {
  try {
    const { userId } = req.params;
    const { reason } = req.body;
    const result = await pool.query(
      'INSERT INTO suspended_user (user_id, reason) VALUES ($1, $2) RETURNING *',
      [userId, reason || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});


const PORT = 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));