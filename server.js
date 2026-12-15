const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const { neon } = require("@neondatabase/serverless");

const app = express();
const port = Number(process.env.PORT) || 3000;
const dataDirectory = path.join(__dirname, "data");
const dataFile = path.join(dataDirectory, "transactions.json");
let database;

app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));

function getDatabase() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    if (process.env.VERCEL) {
      throw new Error("DATABASE_URL must be configured in Vercel to store transactions.");
    }
    return null;
  }

  if (!database) {
    database = neon(connectionString);
  }
  return database;
}

async function ensureTransactionsTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      description TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      transaction_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

function mapTransaction(row) {
  return { ...row, amount: Number(row.amount) };
}

async function readTransactions() {
  const sql = getDatabase();
  if (sql) {
    await ensureTransactionsTable(sql);
    const rows = await sql`
      SELECT id, type, description, amount::float8 AS amount,
        TO_CHAR(transaction_date, 'YYYY-MM-DD') AS date
      FROM transactions
      ORDER BY transaction_date DESC, created_at DESC
    `;
    return rows.map(mapTransaction);
  }

  const contents = await fs.readFile(dataFile, "utf8");
  return JSON.parse(contents);
}

async function saveTransactions(transactions) {
  await fs.writeFile(dataFile, `${JSON.stringify(transactions, null, 2)}\n`);
}

async function addTransaction(transaction) {
  const sql = getDatabase();
  if (sql) {
    await ensureTransactionsTable(sql);
    const [saved] = await sql`
      INSERT INTO transactions (id, type, description, amount, transaction_date)
      VALUES (${transaction.id}, ${transaction.type}, ${transaction.description},
        ${transaction.amount}, ${transaction.date})
      RETURNING id, type, description, amount::float8 AS amount,
        TO_CHAR(transaction_date, 'YYYY-MM-DD') AS date
    `;
    return mapTransaction(saved);
  }

  const transactions = await readTransactions();
  transactions.push(transaction);
  await saveTransactions(transactions);
  return transaction;
}

async function updateTransaction(transaction) {
  const sql = getDatabase();
  if (sql) {
    await ensureTransactionsTable(sql);
    const [updated] = await sql`
      UPDATE transactions
      SET type = ${transaction.type}, description = ${transaction.description},
        amount = ${transaction.amount}, transaction_date = ${transaction.date}
      WHERE id = ${transaction.id}
      RETURNING id, type, description, amount::float8 AS amount,
        TO_CHAR(transaction_date, 'YYYY-MM-DD') AS date
    `;
    return updated ? mapTransaction(updated) : null;
  }

  const transactions = await readTransactions();
  const index = transactions.findIndex((item) => item.id === transaction.id);
  if (index === -1) {
    return null;
  }

  transactions[index] = transaction;
  await saveTransactions(transactions);
  return transaction;
}

async function deleteTransaction(id) {
  const sql = getDatabase();
  if (sql) {
    await ensureTransactionsTable(sql);
    const deleted = await sql`DELETE FROM transactions WHERE id = ${id} RETURNING id`;
    return deleted.length > 0;
  }

  const transactions = await readTransactions();
  const remaining = transactions.filter((transaction) => transaction.id !== id);
  if (remaining.length === transactions.length) {
    return false;
  }

  await saveTransactions(remaining);
  return true;
}

function isValidTransaction({ type, description, amount, date }) {
  const parsedDate = new Date(`${date}T00:00:00.000Z`);

  return (
    ["income", "expense"].includes(type) &&
    typeof description === "string" &&
    Boolean(description.trim()) &&
    description.trim().length <= 100 &&
    typeof amount === "number" &&
    Number.isFinite(amount) &&
    amount > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(date || "") &&
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === date
  );
}

app.get("/api/transactions", async (req, res, next) => {
  try {
    res.json(await readTransactions());
  } catch (error) {
    next(error);
  }
});

app.post("/api/transactions", async (req, res, next) => {
  const input = req.body || {};
  if (!isValidTransaction(input)) {
    return res.status(400).json({ error: "Enter a valid type, description, amount, and date." });
  }

  try {
    const transaction = {
      id: crypto.randomUUID(),
      type: input.type,
      description: input.description.trim(),
      amount: Math.round(input.amount * 100) / 100,
      date: input.date
    };

    res.status(201).json(await addTransaction(transaction));
  } catch (error) {
    next(error);
  }
});

app.put("/api/transactions/:id", async (req, res, next) => {
  const input = req.body || {};
  if (!isValidTransaction(input)) {
    return res.status(400).json({ error: "Enter a valid type, description, amount, and date." });
  }

  try {
    const transaction = {
      id: req.params.id,
      type: input.type,
      description: input.description.trim(),
      amount: Math.round(input.amount * 100) / 100,
      date: input.date
    };
    const updated = await updateTransaction(transaction);

    if (!updated) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    res.json(updated);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/transactions/:id", async (req, res, next) => {
  try {
    if (!(await deleteTransaction(req.params.id))) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) {
    return next(error);
  }
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

async function startLocalServer() {
  await fs.mkdir(dataDirectory, { recursive: true });

  try {
    await fs.access(dataFile);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
    await saveTransactions([]);
  }

  app.listen(port, () => {
    console.log(`Salary Expense Tracker is running at http://localhost:${port}`);
  });
}

module.exports = app;

if (require.main === module) {
  startLocalServer().catch((error) => {
    console.error("Could not start the tracker:", error);
    process.exitCode = 1;
  });
}
