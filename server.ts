import express from "express";
import session from "express-session";
import bcrypt from "bcryptjs";
import mysql from "mysql2/promise";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import cors from "cors";
import MySQLStoreFactory from "express-mysql-session";
import "dotenv/config";

// express-mysql-session conflicts with express-session's Request augmentation — redeclare it explicitly
declare module "express-serve-static-core" {
  interface Request {
    session: {
      user?: { uid: string; email: string };
      destroy: (callback?: (err?: any) => void) => void;
      [key: string]: any;
    };
  }
}

const required = ["SESSION_SECRET", "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`FATAL: ${key} is not set. Exiting.`);
    process.exit(1);
  }
}

const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

const MySQLStore = MySQLStoreFactory(session);
const sessionStore = new MySQLStore({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

function isSafeUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const h = parsed.hostname;
  const blocked = [
    /^localhost$/i,
    /^127\./,
    /^10\./,
    /^172\.(1[6-9]|2\d|3[01])\./,
    /^192\.168\./,
    /^169\.254\./,
    /^::1$/,
    /^::ffff:/i,
    /^fd/i,
    /^fe80:/i,
    /^0\./,
  ];
  return !blocked.some((pattern) => pattern.test(h));
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set("trust proxy", 1);
  app.use(helmet({
    contentSecurityPolicy: process.env.NODE_ENV === "production" ? undefined : false,
  }));
  app.use(cors({ origin: false }));
  app.use(express.json());

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { error: "Too many attempts, please try again later." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  const proxyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: "Too many requests." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use(
    session({
      name: "sid",
      store: sessionStore,
      secret: process.env.SESSION_SECRET!,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      },
    })
  );

  // --- Auth endpoints ---

  app.get("/api/auth/me", (req, res) => {
    if (!(req.session as any).user) return res.status(401).json({ error: "Not authenticated" });
    res.json({ user: (req.session as any).user });
  });

  app.post("/api/auth/login", authLimiter, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

    try {
      const [rows]: any = await db.query("SELECT uid, email, password_hash FROM users WHERE email = ?", [email]);
      if (rows.length === 0) return res.status(401).json({ error: "Invalid email or password" });

      const valid = await bcrypt.compare(password, rows[0].password_hash);
      if (!valid) return res.status(401).json({ error: "Invalid email or password" });

      const user = { uid: rows[0].uid, email: rows[0].email };
      (req.session as any).user = user;
      res.json({ user });
    } catch (err: any) {
      console.error("Login error:", err.message);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });

  // --- App endpoints ---

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/proxy-sitemap", proxyLimiter, async (req, res) => {
    if (!(req.session as any).user) return res.status(401).json({ error: "Not authenticated" });

    const { url } = req.query;
    if (!url || typeof url !== "string") {
      return res.status(400).json({ error: "URL is required" });
    }
    if (!isSafeUrl(url)) {
      return res.status(400).json({ error: "Invalid or disallowed URL" });
    }

    try {
      const response = await axios.get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
        },
        timeout: 10000,
        maxRedirects: 0,
        maxContentLength: 10 * 1024 * 1024,
        maxBodyLength: 10 * 1024 * 1024,
      });
      res.set("Content-Type", "application/xml");
      res.send(response.data);
    } catch (error: any) {
      console.error("Proxy error:", error.message);
      res.status(500).json({ error: "Failed to fetch sitemap" });
    }
  });

  // --- Frontend ---

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
    app.get("*", (req, res) => {
      res.sendFile("dist/index.html", { root: "." });
    });
  }

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
