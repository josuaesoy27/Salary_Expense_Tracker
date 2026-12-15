const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");

const app = express();
const port = Number(process.env.PORT) || 3000;
const dataDirectory = path.join(__dirname, "data");
const dataFile = path.join(dataDirectory, "transactions.json");

app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));

async function readTransactions() {
  const contents = await fs.readFile(dataFile, "utf8");
  return JSON.parse(contents);
}

async function saveTransactions(transactions) {
  await fs.writeFile(dataFile, `${JSON.stringify(transactions, null, 2)}\n`);
}

app.get("/api/transactions", async (req, res, next) => {
  try {
    res.json(await readTransactions());
  } catch (error) {
    next(error);
  }
});

app.post("/api/transactions", async (req, res, next) => {
  const { type, description, amount, date } = req.body;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);

  if (
    !["income", "expense"].includes(type) ||
    typeof description !== "string" ||
    !description.trim() ||
    description.trim().length > 100 ||
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date || "") ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return res.status(400).json({ error: "Enter a valid type, description, amount, and date." });
  }

  try {
    const transactions = await readTransactions();
    const transaction = {
      id: crypto.randomUUID(),
      type,
      description: description.trim(),
      amount: Math.round(amount * 100) / 100,
      date
    };

    transactions.push(transaction);
    await saveTransactions(transactions);
    res.status(201).json(transaction);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/transactions/:id", async (req, res, next) => {
  try {
    const transactions = await readTransactions();
    const remaining = transactions.filter((transaction) => transaction.id !== req.params.id);

    if (remaining.length === transactions.length) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    await saveTransactions(remaining);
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

async function start() {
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

start().catch((error) => {
  console.error("Could not start the tracker:", error);
  process.exitCode = 1;
});
