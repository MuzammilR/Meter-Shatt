const configuredApiUrl = document.querySelector('meta[name="api-base-url"]')?.content.trim();
const API_URL = configuredApiUrl ?? ""; // "" = same server that serves this page
const MAX_SCORE = 10; // gauge scale; change if your model uses a different range
const CIRCUMFERENCE = 2 * Math.PI * 54;

const $ = (id) => document.getElementById(id);
const form = $("form");
const submitBtn = $("submitBtn");
const banner = $("banner");
const result = $("result");

const LABELS = {
  age: "Age", gender: "Gender", country: "Country", academic_level: "Academic level",
  most_used_platform: "Most used platform", purpose_of_use: "Main purpose",
  avg_daily_usage_hours: "Daily usage", daily_unlocks: "Phone unlocks",
  study_hours: "Study hours", physical_activity_hours: "Physical activity",
  sleep_hours_per_night: "Sleep hours", stress_level: "Stress level",
};

/* Validation rules mirror the Pydantic StudentData model */
const NUMBER_RULES = {
  age:                     { int: true,  min: 11, max: 100 },
  avg_daily_usage_hours:   { int: false, min: 0,  max: 24 },
  daily_unlocks:           { int: true,  min: 0 },
  study_hours:             { int: false, min: 0,  max: 24 },
  physical_activity_hours: { int: false, min: 0,  max: 24 },
  sleep_hours_per_night:   { int: false, min: 0,  max: 24 },
};
const CHOICES = ["gender", "academic_level", "most_used_platform", "purpose_of_use"];

/* ---------- API status ---------- */
async function checkApi() {
  const el = $("status");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${API_URL}/health`, {
      mode: "cors",
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`API health check returned HTTP ${res.status}.`);
    el.dataset.state = "online";
    $("statusText").textContent = "API connected";
    el.title = `Connected to ${API_URL || "this origin"}`;
  } catch (err) {
    if (el.dataset.state !== "offline") console.error("API health check failed:", err);
    el.dataset.state = "offline";
    $("statusText").textContent = "API offline";
    el.title = err.name === "TypeError"
      ? "Network or CORS error. Check the API URL and backend CORS settings."
      : `Could not reach the API: ${err.message}`;
  } finally {
    clearTimeout(timeoutId);
  }
}

/* ---------- Helpers ---------- */
function fieldWrap(name) {
  const el = form.elements[name];
  const node = el instanceof RadioNodeList ? el[0] : el;
  return node.closest(".field");
}

function setFieldError(name, message) {
  const wrap = fieldWrap(name);
  if (!wrap) return false;
  wrap.classList.toggle("invalid", Boolean(message));
  wrap.querySelector(".err").textContent = message || "";
  return true;
}

function clearErrors() {
  Object.keys(LABELS).forEach((n) => setFieldError(n, ""));
  hideBanner();
}

function showBanner(title, items = []) {
  $("bannerTitle").textContent = title;
  const list = $("bannerList");
  list.innerHTML = "";
  items.forEach((t) => {
    const li = document.createElement("li");
    li.textContent = t;
    list.appendChild(li);
  });
  banner.hidden = false;
  banner.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
function hideBanner() { banner.hidden = true; }

/* ---------- Client-side validation ---------- */
function collect() {
  const data = {};
  const errors = {};

  for (const [name, rule] of Object.entries(NUMBER_RULES)) {
    const raw = form.elements[name].value.trim();
    const label = LABELS[name];
    if (raw === "") { errors[name] = `${label} is required.`; continue; }
    const num = Number(raw);
    if (!Number.isFinite(num)) { errors[name] = `${label} must be a number.`; continue; }
    if (rule.int && !Number.isInteger(num)) { errors[name] = `${label} must be a whole number.`; continue; }
    if (rule.min !== undefined && num < rule.min) { errors[name] = `${label} must be at least ${rule.min}.`; continue; }
    if (rule.max !== undefined && num > rule.max) { errors[name] = `${label} must be ${rule.max} or less.`; continue; }
    data[name] = num;
  }

  CHOICES.forEach((name) => {
    const v = form.elements[name].value;
    if (!v) errors[name] = `Choose a ${LABELS[name].toLowerCase()}.`;
    else data[name] = v;
  });

  const country = form.elements.country.value.trim();
  if (!country) errors.country = "Country is required.";
  else data.country = country;

  const stress = form.elements.stress_level.value;
  if (!stress) errors.stress_level = "Choose a stress level.";
  else data.stress_level = stress;

  return { data, errors };
}

/* ---------- Parse FastAPI errors ---------- */
function handleApiError(status, body) {
  // FastAPI 422: { detail: [{ loc: ["body", "age"], msg: "...", type: "..." }] }
  if (status === 422 && Array.isArray(body?.detail)) {
    const unmatched = [];
    body.detail.forEach((d) => {
      const field = d.loc?.[d.loc.length - 1];
      const msg = `${LABELS[field] || field}: ${d.msg}`;
      if (!setFieldError(field, d.msg)) unmatched.push(msg);
    });
    showBanner("The server rejected some values. Check the highlighted fields.", unmatched);
    focusFirstInvalid();
    return;
  }
  if (status >= 500) {
    showBanner("The server hit an error while predicting.",
      ["Check the FastAPI terminal for the traceback, then try again."]);
    return;
  }
  const detail = typeof body?.detail === "string" ? body.detail : `Request failed with status ${status}.`;
  showBanner("The request could not be completed.", [detail]);
}

function focusFirstInvalid() {
  const first = form.querySelector(".field.invalid input, .field.invalid select");
  if (first) first.focus();
}

/* ---------- Result card ---------- */
function setLoading(on) {
  submitBtn.disabled = on;
  submitBtn.classList.toggle("loading", on);
  submitBtn.querySelector(".btn-label").textContent = on ? "Predicting…" : "Predict score";
  if (on) {
    result.dataset.state = "loading";
    result.style.removeProperty("--tone");
    $("score").textContent = "…";
    $("resultTitle").textContent = "Analysing profile";
    $("resultText").textContent = "Sending the answers to the model. The first request after a break can take up to a minute.";
  }
}

function showResult(score) {
  const rounded = Math.round(score);
  const tone = rounded >= 7 ? "var(--good)" : rounded >= 5 ? "var(--mid)" : "var(--low)";
  const band = rounded >= 7 ? "Higher score" : rounded >= 5 ? "Middle score" : "Lower score";
  const text = rounded >= 7
    ? "The model estimates relatively good mental wellbeing for this profile."
    : rounded >= 5
      ? "The model estimates moderate wellbeing. Sleep, activity and screen time may be worth a look."
      : "The model estimates lower wellbeing for this profile. Consider talking with a counsellor or doctor.";

  result.style.setProperty("--tone", tone);
  result.dataset.state = "done";
  $("resultTitle").textContent = band;
  $("resultText").textContent = text;

  // animate number and arc
  const arc = $("arc");
  arc.style.strokeDashoffset = CIRCUMFERENCE;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const pct = Math.min(Math.max(score / MAX_SCORE, 0), 1);
    arc.style.strokeDashoffset = CIRCUMFERENCE * (1 - pct);
  }));
  countUp($("score"), score);

  if (window.matchMedia("(max-width: 960px)").matches) {
    result.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function countUp(el, target) {
  const start = performance.now(), dur = 800;
  (function tick(now) {
    const t = Math.min((now - start) / dur, 1);
    el.textContent = (target * (1 - Math.pow(1 - t, 3))).toFixed(1);
    if (t < 1) requestAnimationFrame(tick);
  })(start);
}

function resetResult() {
  result.dataset.state = "idle";
  result.style.removeProperty("--tone");
  $("arc").style.strokeDashoffset = CIRCUMFERENCE;
  $("score").textContent = "–";
  $("resultTitle").textContent = "No prediction yet";
  $("resultText").innerHTML = "Fill in the form and select <strong>Predict score</strong> to see the result here.";
}

/* ---------- Submit ---------- */
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearErrors();

  const { data, errors } = collect();
  const names = Object.keys(errors);
  if (names.length) {
    names.forEach((n) => setFieldError(n, errors[n]));
    showBanner("Please fix the highlighted fields.");
    focusFirstInvalid();
    return;
  }

  setLoading(true);
  try {
    const res = await fetch(API_URL + "/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(90000), // free hosting can take ~1 min to wake up
    });

    let body = null;
    try { body = await res.json(); } catch { /* non-JSON response */ }

    if (!res.ok) {
      resetResult();
      handleApiError(res.status, body);
      return;
    }

    const score = body?.predicted_Mental_Health_Score;
    if (typeof score !== "number") throw new Error("Unexpected response from the API.");
    showResult(score);
    setTimeout(openQuiz, 2500); // wait for the gauge animation
  } catch (err) {
    console.error("Prediction request failed:", err);
    resetResult();
    if (err.name === "TimeoutError") {
      showBanner("The server took too long to respond.", ["Try again in a moment."]);
    } else if (err instanceof TypeError) {
      showBanner("Could not reach the API.", [
        `Make sure FastAPI is running at ${API_URL} (uvicorn main:app --reload).`,
      ]);
      checkApi();
    } else {
      showBanner("Something went wrong.", [err.message]);
    }
  } finally {
    setLoading(false);
    if (result.dataset.state === "loading") resetResult();
  }
});

/* Clear a field's error as soon as the person edits it */
form.addEventListener("input", (e) => {
  const name = e.target.name;
  if (name && LABELS[name]) setFieldError(name, "");
});

$("resetBtn").addEventListener("click", () => {
  form.reset();
  clearErrors();
  resetResult();
});

checkApi();
setInterval(checkApi, 15000);
/* ---------- Quick question popup ---------- */
const quiz = $("quiz");
const memeVideo = $("memeVideo");

function openQuiz() {
  const gender = form.elements.gender.value;
  $("quizTitle").textContent = gender === "Female"
    ? "Do you have a boyfriend?"
    : "Do you have a girlfriend?";
  $("quizActions").hidden = false;
  $("quizMeme").hidden = true;
  quiz.hidden = false;
}

function showMeme(src, text) {
  $("quizActions").hidden = true;
  $("memeText").textContent = text;
  $("quizMeme").hidden = false;
  memeVideo.src = src;
  memeVideo.currentTime = 0;
  memeVideo.play().catch((err) => console.warn("Video could not play:", err));
}

function closeQuiz() {
  memeVideo.pause();
  memeVideo.removeAttribute("src");
  memeVideo.load();
  quiz.hidden = true;
}

$("quizNo").addEventListener("click", () =>
  showMeme("memes/cat-laugh.mp4", "Hahaha 😹"));
$("quizYes").addEventListener("click", () =>
  showMeme("memes/munna.mp4", "Padhai likhai pe dhyan do, IAS-YAS bano! 📚"));
$("quizClose").addEventListener("click", closeQuiz);
quiz.addEventListener("click", (e) => { if (e.target === quiz) closeQuiz(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !quiz.hidden) closeQuiz(); });