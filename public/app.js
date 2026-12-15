const transactionList = document.querySelector("#transaction-list");
const emptyState = document.querySelector("#empty-state");
const filterSelect = document.querySelector("#type-filter");
const dialog = document.querySelector("#transaction-dialog");
const form = document.querySelector("#transaction-form");
const errorMessage = document.querySelector("#form-error");
const toast = document.querySelector("#toast");
const dialogTitle = dialog.querySelector("h2");
const submitButton = form.querySelector(".submit-button");

let transactions = [];
let toastTimeout;
let editingTransactionId = null;

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD"
});

document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric"
}).format(new Date());

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 2800);
}

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Request failed. Please try again.");
  }
  return response.status === 204 ? null : response.json();
}

function formatDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(`${date}T00:00:00.000Z`));
}

function createIcon(pathData) {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  const path = document.createElementNS(namespace, "path");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  path.setAttribute("d", pathData);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.8");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  icon.append(path);
  return icon;
}

function render() {
  const income = transactions
    .filter((transaction) => transaction.type === "income")
    .reduce((total, transaction) => total + transaction.amount, 0);
  const expenses = transactions
    .filter((transaction) => transaction.type === "expense")
    .reduce((total, transaction) => total + transaction.amount, 0);

  document.querySelector("#balance-total").textContent = money.format(income - expenses);
  document.querySelector("#income-total").textContent = money.format(income);
  document.querySelector("#expense-total").textContent = money.format(expenses);

  const filter = filterSelect.value;
  const visibleTransactions = transactions
    .filter((transaction) => filter === "all" || transaction.type === filter)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  transactionList.replaceChildren();
  emptyState.hidden = visibleTransactions.length > 0;
  transactionList.closest("table").hidden = visibleTransactions.length === 0;
  const isFilteredEmpty = transactions.length > 0 && visibleTransactions.length === 0;
  emptyState.querySelector("strong").textContent = isFilteredEmpty ? "No matching transactions" : "No transactions yet";
  emptyState.querySelector("p").textContent = isFilteredEmpty
    ? "Try a different filter to see more entries."
    : "Add your salary or an expense to get started.";
  document.querySelector("#empty-add-button").hidden = isFilteredEmpty;

  for (const transaction of visibleTransactions) {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const name = document.createElement("div");
    const icon = document.createElement("span");
    const description = document.createElement("span");
    const dateCell = document.createElement("td");
    const typeCell = document.createElement("td");
    const badge = document.createElement("span");
    const badgeIcon = document.createElement("span");
    const amountCell = document.createElement("td");
    const actionCell = document.createElement("td");
    const actions = document.createElement("div");
    const editButton = document.createElement("button");
    const deleteButton = document.createElement("button");
    const isIncome = transaction.type === "income";

    name.className = "transaction-name";
    icon.className = `transaction-icon${isIncome ? "" : " expense"}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = isIncome ? "↙" : "↗";
    description.textContent = transaction.description;
    name.append(icon, description);
    nameCell.append(name);

    dateCell.textContent = formatDate(transaction.date);
    badge.className = `type-badge${isIncome ? "" : " expense"}`;
    badgeIcon.setAttribute("aria-hidden", "true");
    badgeIcon.textContent = isIncome ? "↙" : "↗";
    badge.append(badgeIcon, document.createTextNode(isIncome ? "Income" : "Expense"));
    typeCell.append(badge);

    amountCell.className = `amount-cell${isIncome ? "" : " expense-amount"}`;
    amountCell.textContent = `${isIncome ? "+" : "−"}${money.format(transaction.amount)}`;
    actions.className = "row-actions";
    editButton.className = "action-button edit-button";
    editButton.type = "button";
    editButton.setAttribute("aria-label", `Edit ${transaction.description}`);
    editButton.title = "Edit transaction";
    editButton.append(createIcon("M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"));
    editButton.addEventListener("click", () => openDialog(transaction));
    actions.append(editButton);
    deleteButton.className = "action-button delete-button";
    deleteButton.type = "button";
    deleteButton.setAttribute("aria-label", `Delete ${transaction.description}`);
    deleteButton.title = "Delete transaction";
    deleteButton.append(createIcon("M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6"));
    deleteButton.addEventListener("click", () => deleteTransaction(transaction.id));
    actions.append(deleteButton);
    actionCell.append(actions);

    row.append(nameCell, dateCell, typeCell, amountCell, actionCell);
    transactionList.append(row);
  }
}

async function loadTransactions() {
  try {
    transactions = await request("/api/transactions");
    render();
  } catch (error) {
    showToast(error.message);
  }
}

function openDialog(transaction = null) {
  editingTransactionId = transaction ? transaction.id : null;
  form.reset();
  if (transaction) {
    form.elements.type.value = transaction.type;
    form.elements.description.value = transaction.description;
    form.elements.amount.value = transaction.amount;
    form.elements.date.value = transaction.date;
  } else {
    const today = new Date();
    form.elements.date.value = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
  }
  dialogTitle.textContent = transaction ? "Edit transaction" : "Add transaction";
  submitButton.textContent = transaction ? "Save changes" : "Save transaction";
  errorMessage.hidden = true;
  dialog.showModal();
  document.querySelector("#description").focus();
}

async function deleteTransaction(id) {
  try {
    await request(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" });
    transactions = transactions.filter((transaction) => transaction.id !== id);
    render();
    showToast("Transaction deleted.");
  } catch (error) {
    showToast(error.message);
  }
}

document.querySelector("#add-transaction-button").addEventListener("click", () => openDialog());
document.querySelector("#empty-add-button").addEventListener("click", () => openDialog());
document.querySelector("#close-dialog-button").addEventListener("click", () => dialog.close());
document.querySelector("#cancel-button").addEventListener("click", () => dialog.close());
filterSelect.addEventListener("change", render);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;

  const formData = new FormData(form);
  const transaction = {
    type: formData.get("type"),
    description: formData.get("description").trim(),
    amount: Number(formData.get("amount")),
    date: formData.get("date")
  };

  try {
    const transactionId = editingTransactionId;
    const savedTransaction = await request(
      transactionId ? `/api/transactions/${encodeURIComponent(transactionId)}` : "/api/transactions",
      {
        method: transactionId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(transaction)
      }
    );
    if (transactionId) {
      transactions = transactions.map((item) =>
        item.id === transactionId ? savedTransaction : item
      );
    } else {
      transactions.push(savedTransaction);
      filterSelect.value = "all";
    }
    render();
    dialog.close();
    showToast(transactionId ? "Transaction updated." : "Transaction saved.");
  } catch (error) {
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
  }
});

loadTransactions();
