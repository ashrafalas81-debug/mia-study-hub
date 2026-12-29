// ==================== SMART PLAN: DAILY STREAK & SPACED REVIEW QUEUE ====================
import { safeLS } from "../../core/dom-utils.js";

const STORAGE_KEY = "mia-smart-daily-v1";
const MAX_QUEUE = 60;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function todayKey(offsetDays = 0) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function defaultState() {
  return {
    streak: 0,
    lastDate: "",
    todayDone: 0,
    todayDate: todayKey(),
    queue: []
  };
}

function loadState() {
  try {
    const raw = safeLS.get(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return defaultState();
    return {
      streak: Math.max(0, Number(parsed.streak) || 0),
      lastDate: String(parsed.lastDate || ""),
      todayDone: Math.max(0, Number(parsed.todayDone) || 0),
      todayDate: String(parsed.todayDate || todayKey()),
      queue: Array.isArray(parsed.queue) ? parsed.queue : []
    };
  } catch {
    return defaultState();
  }
}

function saveState(st) {
  try {
    safeLS.set(STORAGE_KEY, JSON.stringify(st));
  } catch {}
}

export function getDailyStats() {
  const st = loadState();
  const today = todayKey();
  const yesterday = todayKey(-1);
  const effectiveStreak = (st.lastDate === today || st.lastDate === yesterday) ? st.streak : 0;
  const todayDone = st.todayDate === today ? st.todayDone : 0;
  const dueCount = st.queue.filter(it => !it.dueDate || it.dueDate <= today).length;
  return {
    streak: effectiveStreak,
    lastDate: st.lastDate,
    todayDone,
    dueCount,
    totalQueued: st.queue.length
  };
}

export function recordItemMastered() {
  const st = loadState();
  const today = todayKey();
  const yesterday = todayKey(-1);

  if (st.todayDate !== today) {
    st.todayDate = today;
    st.todayDone = 0;
  }
  st.todayDone += 1;

  if (st.lastDate !== today) {
    if (st.lastDate === yesterday) {
      st.streak = Math.max(1, (st.streak || 0) + 1);
    } else {
      st.streak = 1;
    }
    st.lastDate = today;
  }

  saveState(st);
  return getDailyStats();
}

export function addReviewItem(item, lectureTitle = "") {
  if (!item?.id) return getDailyStats();
  const st = loadState();
  const existingIdx = st.queue.findIndex(q => q.id === item.id);
  const entry = {
    id: item.id,
    lectureTitle: String(lectureTitle || item.lectureTitle || "محاضرة طبية"),
    slide: Number(item.slide) || 1,
    cat: item.cat || "exam",
    title_ar: String(item.title_ar || ""),
    explain_points: Array.isArray(item.explain_points) ? item.explain_points.slice(0, 4) : [],
    trick_ar: String(item.trick_ar || ""),
    quiz: item.quiz ? { ...item.quiz } : null,
    addedAt: Date.now(),
    dueDate: todayKey()
  };

  if (existingIdx >= 0) {
    st.queue.splice(existingIdx, 1);
  }
  st.queue.unshift(entry);
  if (st.queue.length > MAX_QUEUE) st.queue.length = MAX_QUEUE;
  saveState(st);
  return getDailyStats();
}

export function removeReviewItem(id) {
  if (!id) return getDailyStats();
  const st = loadState();
  st.queue = st.queue.filter(q => q.id !== id);
  saveState(st);
  return getDailyStats();
}

export function getDueReviewItems() {
  const st = loadState();
  const today = todayKey();
  return st.queue.filter(it => !it.dueDate || it.dueDate <= today);
}
