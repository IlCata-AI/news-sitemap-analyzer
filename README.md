# News Sitemap Analyzer

A web app designed for **News SEO Specialists and editorial teams** to analyze news sitemaps in XML format and get actionable insights about a publication's output over the last 48 hours.

## What it does

The app parses a news sitemap in XML format by copying the sitemap URL, and surfaces the following insights at a glance:

- **Total articles** — count of news published in the last 48 hours covered by the sitemap
- **Node coverage** — distribution of articles across top-level directories, useful for monitoring thematic coverage
- **Most active node** — the directory with the highest number of published articles
- **Most active subnode** — the subdirectory with the highest number of published articles
- **Peak time** — the hour when the most articles were published
- **Time window** — the date range covered by the sitemap (e.g. 07/05 – 09/05 2026)

## Features

- **Section distribution chart** — horizontal bar chart showing article volume per subdirectory, with peak publishing time per section; click any bar to filter the data stream
- **Hourly output cycle chart** — bar chart of publishing activity by hour of the day, with an optional filter by directory; click any bar to filter the data stream
- **Data stream table** — full article inventory in tabular format, filterable by title, directory, or subdirectory; each row includes a direct link to the article
- **Excel export** — download the full dataset as an `.xlsx` file
- **URL input** — paste the sitemap URL and fetch it live (proxied server-side)
- **Session-based auth** — login/logout to keep the tool private

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Tailwind CSS v4, Recharts |
| Backend | Node.js, Express, Vite (middleware mode) |
| Auth | express-session, bcryptjs, express-mysql-session |
| Database | MySQL (session storage + user accounts) |
| Parsing | fast-xml-parser |
| Export | ExcelJS |

## Prerequisites

- Node.js 18+
- MySQL database

## Setup

1. **Clone the repo**

```bash
git clone https://github.com/IlCata-AI/news-sitemap-analyzer.git
cd news-sitemap-analyzer
```

2. **Install dependencies**

```bash
npm install
```

3. **Configure environment variables**

```bash
cp .env.example .env
```

Edit `.env` with your values:

```
SESSION_SECRET=a-long-random-string
DB_HOST=localhost
DB_USER=your_db_user
DB_PASSWORD=your_db_password
DB_NAME=your_db_name
NODE_ENV=development
PORT=3000
```

4. **Create the users table**

```sql
CREATE TABLE users (
  uid VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

5. **Create a user account**

Generate a bcrypt hash for your password (the project uses ES modules, so use `--input-type=module`):

```bash
node --input-type=module -e "import bcrypt from 'bcryptjs'; console.log(bcrypt.hashSync('your-password', 12));"
```

Then insert the user:

```sql
INSERT INTO users (email, password_hash) VALUES ('your@email.com', '<hash from above>');
```

6. **Run the dev server**

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server with hot reload |
| `npm run build` | Build for production |
| `npm run lint` | TypeScript type check |
