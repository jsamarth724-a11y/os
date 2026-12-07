"use strict";

const foodEmoji = {
  Pizza: "🍕",
  Burger: "🍔",
  Pasta: "🍝",
  Sandwich: "🥪",
  Dosa: "🥞"
};

const elements = {
  connection: document.querySelector("#connection"),
  runState: document.querySelector("#run-state"),
  runStateLabel: document.querySelector("#run-state-label"),
  start: document.querySelector("#start-button"),
  pause: document.querySelector("#pause-button"),
  resume: document.querySelector("#resume-button"),
  reset: document.querySelector("#reset-button"),
  form: document.querySelector("#order-form"),
  food: document.querySelector("#food-choice"),
  foodEmoji: document.querySelector("#food-emoji"),
  preparationEstimate: document.querySelector("#preparation-estimate"),
  toast: document.querySelector("#toast"),
  totalCount: document.querySelector("#total-count"),
  pendingCount: document.querySelector("#pending-count"),
  completedCount: document.querySelector("#completed-count"),
  bufferCount: document.querySelector("#buffer-count"),
  bufferCapacity: document.querySelector("#buffer-capacity"),
  emptyCount: document.querySelector("#empty-count"),
  fullCount: document.querySelector("#full-count"),
  incomingCount: document.querySelector("#incoming-count"),
  mutex: document.querySelector("#mutex-state"),
  orders: document.querySelector("#orders-list"),
  chefs: document.querySelector("#chef-list"),
  performanceCompleted: document.querySelector("#performance-completed"),
  averagePreparation: document.querySelector("#average-preparation"),
  buffer: document.querySelector("#buffer-slots"),
  historyCount: document.querySelector("#history-count"),
  history: document.querySelector("#order-history"),
  activity: document.querySelector("#activity-feed")
};

let toastTimer;
let hasInitialStatus = false;
let knownCompletedIds = new Set();
let lastStatusSnapshot;
let preparationTimes = [];

function showToast(message, isError = false) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("is-error", isError);
  if (message) {
    toastTimer = setTimeout(() => {
      elements.toast.textContent = "";
      elements.toast.classList.remove("is-error");
    }, 4200);
  }
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers }
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Server returned an invalid response (${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(result.message || `Request failed (${response.status}).`);
  }
  return result;
}

function setConnection(online) {
  elements.connection.classList.toggle("is-online", online);
  elements.connection.classList.toggle("is-offline", !online);
  elements.connection.querySelector("span").textContent = online
    ? "Backend connected"
    : "Backend offline";
}

function setRunState(state) {
  const labels = { idle: "IDLE", running: "RUNNING", paused: "PAUSED" };
  const safeState = Object.hasOwn(labels, state) ? state : "idle";
  elements.runState.className = `state-pill state-${safeState}`;
  elements.runStateLabel.textContent = labels[safeState];
  elements.start.disabled = safeState !== "idle";
  elements.pause.disabled = safeState !== "running";
  elements.resume.disabled = safeState !== "paused";
}

function displayStatus(status) {
  if (status === "completed") return "completed";
  if (status === "cooking") return "preparing";
  return "waiting";
}

function formatTime(timestamp, includeSeconds = false) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return "";
  const options = {
    hour: "2-digit",
    minute: "2-digit"
  };
  if (includeSeconds) options.second = "2-digit";
  return new Date(value).toLocaleTimeString([], options);
}

function makeOrderRow(order) {
  const status = displayStatus(order.status);
  const row = document.createElement("article");
  row.className = "order-row";

  const main = document.createElement("div");
  main.className = "order-main";
  const icon = document.createElement("span");
  icon.className = "food-bullet";
  icon.textContent = foodEmoji[order.food] || "🍽️";

  const details = document.createElement("div");
  details.className = "order-details";
  const title = document.createElement("strong");
  title.className = "order-title";
  title.textContent = `#${String(order.id).padStart(3, "0")} · ${order.food}`;
  const subtitle = document.createElement("small");
  const customer = order.customer
    ? `Customer ${String(order.customer).padStart(2, "0")}`
    : "Waiting for customer";
  const chef = order.chef
    ? ` · Chef ${String(order.chef).padStart(2, "0")}`
    : "";
  const time = formatTime(order.createdAt);
  subtitle.textContent = `${customer}${chef}${time ? ` · ${time}` : ""}`;
  details.append(title, subtitle);
  main.append(icon, details);

  const stage = document.createElement("span");
  stage.className = `stage-pill stage-${status}`;
  stage.textContent = status;
  row.append(main, stage);
  return row;
}

function renderOrders(data) {
  const orders = [...data.pending].sort((a, b) => b.id - a.id);
  elements.orders.replaceChildren();
  if (!orders.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No orders waiting or being prepared.";
    elements.orders.append(empty);
    return;
  }
  orders.forEach((order) => elements.orders.append(makeOrderRow(order)));
}

function renderChefs(data) {
  elements.chefs.replaceChildren();
  data.chefs.forEach((chef) => {
    const state = chef.status;
    const stateClass = ["Idle", "Preparing", "Waiting"].includes(state)
      ? state.toLowerCase()
      : "unknown";
    const card = document.createElement("article");
    card.className = "chef-card";

    const header = document.createElement("div");
    header.className = "chef-header";
    const name = document.createElement("strong");
    name.textContent = `Chef ${String(chef.id).padStart(2, "0")}`;
    const badge = document.createElement("span");
    badge.className = `chef-state chef-${stateClass}`;
    badge.textContent = state || "Unknown";
    header.append(name, badge);

    const detail = document.createElement("p");
    detail.className = "chef-detail";
    detail.textContent = state === "Preparing" && chef.currentOrder
      ? `Preparing #${String(chef.currentOrder).padStart(3, "0")} · ${chef.currentFood}`
      : state === "Waiting"
        ? "Waiting for the next order"
        : state === "Idle"
          ? "Service is idle"
          : `Backend status: ${state || "unavailable"}`;

    const workload = document.createElement("div");
    workload.className = "chef-workload";
    const label = document.createElement("span");
    label.textContent = "Workload";
    const count = document.createElement("strong");
    count.textContent =
      `${chef.ordersHandled} handled · ${chef.completedOrders} completed`;
    workload.append(label, count);
    card.append(header, detail, workload);
    elements.chefs.append(card);
  });
}

function renderHistory(data) {
  const orders = [...data.completed].sort((a, b) => b.id - a.id);
  elements.historyCount.textContent =
    `${orders.length} ${orders.length === 1 ? "order" : "orders"}`;
  elements.history.replaceChildren();
  if (!orders.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "history-empty";
    cell.colSpan = 3;
    cell.textContent = "Completed orders will appear here.";
    row.append(cell);
    elements.history.append(row);
    return;
  }

  orders.forEach((order) => {
    const row = document.createElement("tr");
    const id = document.createElement("td");
    id.textContent = `#${String(order.id).padStart(3, "0")}`;
    const food = document.createElement("td");
    food.textContent = order.food;
    const completed = document.createElement("td");
    const time = document.createElement("time");
    const timestamp = Number(order.completedAt);
    if (Number.isFinite(timestamp) && timestamp > 0) {
      time.dateTime = new Date(timestamp).toISOString();
      time.textContent = formatTime(timestamp, true);
    } else {
      time.textContent = "—";
    }
    completed.append(time);
    row.append(id, food, completed);
    elements.history.append(row);
  });
}

function renderPreparationEstimate() {
  const preparation = preparationTimes.find(
    (item) => item.food === elements.food.value
  );
  if (!preparation) {
    elements.preparationEstimate.textContent = "Preparation time unavailable.";
    return;
  }

  const seconds = Number(preparation.durationMs) / 1000;
  const display = Number.isInteger(seconds)
    ? `${seconds} s`
    : `${seconds.toFixed(1)} s`;
  elements.preparationEstimate.textContent = `C kitchen time · ${display}`;
}

function renderBuffer(data) {
  data.buffer.forEach((slot, index) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / data.buffer.length;
    let card = elements.buffer.querySelector(
      `.buffer-slot[data-slot="${slot.slot}"]`
    );
    if (!card) {
      card = document.createElement("div");
      card.dataset.slot = slot.slot;
      card.className = "buffer-slot";
      const number = document.createElement("span");
      number.className = "slot-number";
      const item = document.createElement("span");
      item.className = "slot-item";
      card.append(number, item);
      elements.buffer.append(card);
    }

    card.className = `buffer-slot ${slot.order ? "is-filled" : "is-empty"}`;
    card.style.setProperty("--slot-x", `${50 + Math.cos(angle) * 36}%`);
    card.style.setProperty("--slot-y", `${50 + Math.sin(angle) * 36}%`);
    card.setAttribute("aria-label", slot.order
      ? `Slot ${slot.slot + 1}, order ${slot.order.id}, ${slot.order.food}`
      : `Slot ${slot.slot + 1}, available`);
    card.querySelector(".slot-number").textContent =
      String(slot.slot + 1).padStart(2, "0");
    card.querySelector(".slot-item").textContent = slot.order
      ? `#${slot.order.id} ${slot.order.food}`
      : "Available";
  });

  elements.bufferCount.textContent = data.bufferCount;
  elements.bufferCapacity.textContent = data.bufferCapacity;
}

function makeActivityItem(event) {
  const item = document.createElement("article");
  item.className = `activity-item activity-${event.type}`;
  const marker = document.createElement("span");
  marker.className = "activity-marker";
  const markers = {
    customer: "↗",
    chef: "♨",
    mutex: "▣",
    semaphore: "⇅",
    system: "•"
  };
  marker.textContent = markers[event.type] || "•";

  const details = document.createElement("div");
  const heading = document.createElement("div");
  heading.className = "activity-heading";
  const actor = document.createElement("strong");
  actor.textContent = event.actor;
  const time = document.createElement("time");
  const timestamp = Number(event.timestamp);
  if (Number.isFinite(timestamp) && timestamp > 0) {
    time.dateTime = new Date(timestamp).toISOString();
    time.textContent = new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }
  heading.append(actor, time);

  const message = document.createElement("p");
  message.textContent = event.message;
  details.append(heading, message);
  item.append(marker, details);
  return item;
}

function renderActivity(data) {
  const events = [...data.activity].sort((a, b) => b.id - a.id).slice(0, 36);

  elements.activity.replaceChildren();
  if (!events.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "System events will appear here.";
    elements.activity.append(empty);
    return;
  }
  events.forEach((event) => elements.activity.append(makeActivityItem(event)));
}

function renderStatus(data) {
  const snapshot = JSON.stringify(data);
  if (snapshot === lastStatusSnapshot) return;
  lastStatusSnapshot = snapshot;
  preparationTimes = data.preparationTimes;
  renderPreparationEstimate();

  const completedIds = new Set(data.completed.map((order) => order.id));
  if (hasInitialStatus) {
    const newOrders = data.completed.filter((order) =>
      !knownCompletedIds.has(order.id)
    );
    if (newOrders.length === 1) {
      const order = newOrders[0];
      showToast(
        `Order #${order.id} completed by Chef ${String(order.chef).padStart(2, "0")}.`
      );
    } else if (newOrders.length > 1) {
      showToast(`${newOrders.length} orders completed.`);
    }
  }
  knownCompletedIds = completedIds;
  hasInitialStatus = true;

  setRunState(data.state);
  elements.totalCount.textContent = data.pending.length + data.completed.length;
  elements.pendingCount.textContent = data.pending.length;
  elements.completedCount.textContent = data.completed.length;
  elements.emptyCount.textContent = data.emptySlots;
  elements.fullCount.textContent = data.fullSlots;
  elements.incomingCount.textContent = data.incomingCount;
  elements.mutex.textContent = data.mutex.toUpperCase();
  elements.mutex.classList.toggle("is-locked", data.mutex === "locked");
  elements.performanceCompleted.textContent =
    data.statistics.completedOrders.toLocaleString();
  const averageMs = Number(data.statistics.averagePreparationTimeMs);
  elements.averagePreparation.textContent = averageMs > 0
    ? `${(averageMs / 1000).toFixed(1)} s`
    : "—";
  renderOrders(data);
  renderChefs(data);
  renderHistory(data);
  renderBuffer(data);
  renderActivity(data);
}

async function refreshStatus() {
  try {
    const data = await request("/api/status");
    renderStatus(data);
    setConnection(true);
  } catch (error) {
    setConnection(false);
    elements.orders.replaceChildren();
    const message = document.createElement("div");
    message.className = "empty-state";
    message.textContent = "Cannot reach the C backend. Start it from the terminal.";
    elements.orders.append(message);
    console.error("Status refresh failed:", error);
  }
}

async function runAction(path) {
  try {
    const result = await request(path, { method: "POST", body: "{}" });
    showToast(result.message);
    await refreshStatus();
  } catch (error) {
    showToast(error.message, true);
  }
}

elements.start.addEventListener("click", () => runAction("/api/start"));
elements.pause.addEventListener("click", () => runAction("/api/pause"));
elements.resume.addEventListener("click", () => runAction("/api/resume"));
elements.reset.addEventListener("click", async () => {
  if (!window.confirm("Reset the restaurant and clear all orders?")) return;
  await runAction("/api/reset");
});

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = elements.form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const result = await request("/api/orders", {
      method: "POST",
      body: JSON.stringify({ food: elements.food.value })
    });
    showToast(result.message);
    await refreshStatus();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

elements.food.addEventListener("change", () => {
  elements.foodEmoji.textContent = foodEmoji[elements.food.value] || "🍽️";
  renderPreparationEstimate();
});

refreshStatus();
setInterval(refreshStatus, 900);
