const NEIS_BASE = "https://open.neis.go.kr/hub";

const MEAL_TYPES = {
  "1": { name: "조식", emoji: "🌅", cssClass: "" },
  "2": { name: "중식", emoji: "☀️", cssClass: "lunch" },
  "3": { name: "석식", emoji: "🌙", cssClass: "dinner" },
};

const STORAGE_KEY = "mealInfoSettings";

const $ = (sel) => document.querySelector(sel);

const todayDateEl = $("#todayDate");
const schoolNameEl = $("#schoolName");
const mealContainer = $("#mealContainer");
const settingsModal = $("#settingsModal");
const settingsForm = $("#settingsForm");
const apiKeyInput = $("#apiKey");
const schoolSearchInput = $("#schoolSearch");
const searchResults = $("#searchResults");
const selectedSchoolBox = $("#selectedSchool");
const selectedSchoolName = $("#selectedSchoolName");

let pendingSchool = null;

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function formatTodayDate() {
  const now = new Date();
  return now.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

function formatMealDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function parseMenuItems(ddishNm) {
  return ddishNm
    .replace(/<br\s*\/?>/gi, "\n")
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

function showLoading() {
  mealContainer.innerHTML = `
    <div class="loading">
      <div class="spinner"></div>
      <p>급식 정보를 불러오는 중...</p>
    </div>
  `;
}

function showState(icon, title, message, buttonText, buttonAction) {
  mealContainer.innerHTML = `
    <div class="state-card">
      <div class="state-icon">${icon}</div>
      <h2>${title}</h2>
      <p>${message}</p>
      ${buttonText ? `<button type="button" class="btn-primary" id="stateAction">${buttonText}</button>` : ""}
    </div>
  `;
  if (buttonAction) {
    $("#stateAction").addEventListener("click", buttonAction);
  }
}

function renderMeals(meals) {
  if (!meals.length) {
    showState(
      "📭",
      "오늘 급식 정보가 없어요",
      "주말·공휴일이거나 아직 급식 정보가 등록되지 않았을 수 있어요.",
      "다시 불러오기",
      () => init()
    );
    return;
  }

  meals.sort((a, b) => Number(a.MEAL_SC_CODE) - Number(b.MEAL_SC_CODE));

  mealContainer.innerHTML = meals
    .map((meal) => {
      const type = MEAL_TYPES[meal.MEAL_SC_CODE] || {
        name: "급식",
        emoji: "🍽️",
        cssClass: "",
      };
      const items = parseMenuItems(meal.DDISH_NM);
      const calories = meal.CAL_INFO || meal.MLSV_FGR;

      return `
        <article class="meal-card">
          <div class="meal-header ${type.cssClass}">
            <span class="meal-type">${type.emoji} ${type.name}</span>
            ${calories ? `<span class="meal-calories">${calories} kcal</span>` : ""}
          </div>
          <ul class="meal-menu">
            ${items.map((item) => `<li>${item}</li>`).join("")}
          </ul>
        </article>
      `;
    })
    .join("");
}

async function fetchNeis(endpoint, params) {
  const settings = loadSettings();
  const query = new URLSearchParams({
    KEY: settings.apiKey,
    Type: "json",
    pIndex: "1",
    pSize: "100",
    ...params,
  });

  const res = await fetch(`${NEIS_BASE}/${endpoint}?${query}`);
  if (!res.ok) throw new Error("API 요청에 실패했습니다.");

  const data = await res.json();

  if (data.RESULT && data.RESULT.CODE !== "INFO-000") {
    throw new Error(data.RESULT.MESSAGE || "API 인증에 실패했습니다.");
  }

  const info = data[Object.keys(data)[0]];
  if (!info) return [];

  const head = info[0]?.head?.[0];
  if (head?.RESULT && head.RESULT.CODE !== "INFO-000") {
    throw new Error(head.RESULT.MESSAGE || "데이터를 가져올 수 없습니다.");
  }

  if (!info[1]) return [];
  const rows = info[1].row;
  if (!rows) return [];
  return Array.isArray(rows) ? rows : [rows];
}

async function searchSchools(name) {
  const rows = await fetchNeis("schoolInfo", {
    SCHUL_NM: name,
  });
  return Array.isArray(rows) ? rows : [rows];
}

async function fetchTodayMeals(officeCode, schoolCode) {
  const rows = await fetchNeis("mealServiceDietInfo", {
    ATPT_OFCDC_SC_CODE: officeCode,
    SD_SCHUL_CODE: schoolCode,
    MLSV_YMD: formatMealDate(),
  });
  return Array.isArray(rows) ? rows : rows ? [rows] : [];
}

function openSettings() {
  const settings = loadSettings();
  apiKeyInput.value = settings.apiKey || "";
  schoolSearchInput.value = "";
  searchResults.hidden = true;
  searchResults.innerHTML = "";

  if (settings.school) {
    pendingSchool = settings.school;
    selectedSchoolBox.hidden = false;
    selectedSchoolName.textContent = settings.school.name;
  } else {
    pendingSchool = null;
    selectedSchoolBox.hidden = true;
  }

  settingsModal.showModal();
}

async function handleSchoolSearch() {
  const keyword = schoolSearchInput.value.trim();
  if (!keyword) return;

  const settings = loadSettings();
  if (!settings.apiKey && !apiKeyInput.value.trim()) {
    alert("먼저 API 키를 입력해 주세요.");
    return;
  }

  if (apiKeyInput.value.trim()) {
    saveSettings({ ...settings, apiKey: apiKeyInput.value.trim() });
  }

  searchResults.hidden = false;
  searchResults.innerHTML = `<button type="button" disabled>검색 중...</button>`;

  try {
    const schools = await searchSchools(keyword);

    if (!schools.length) {
      searchResults.innerHTML = `<button type="button" disabled>검색 결과가 없습니다</button>`;
      return;
    }

    searchResults.innerHTML = schools
      .slice(0, 10)
      .map(
        (s, i) => `
        <button type="button" data-index="${i}">
          ${s.SCHUL_NM}
          <small>${s.ORG_RDNMA || s.LCTN_SC_NM || ""}</small>
        </button>
      `
      )
      .join("");

    searchResults.querySelectorAll("button[data-index]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const school = schools[Number(btn.dataset.index)];
        pendingSchool = {
          name: school.SCHUL_NM,
          officeCode: school.ATPT_OFCDC_SC_CODE,
          schoolCode: school.SD_SCHUL_CODE,
        };
        selectedSchoolBox.hidden = false;
        selectedSchoolName.textContent = pendingSchool.name;
        searchResults.hidden = true;
      });
    });
  } catch (err) {
    searchResults.innerHTML = `<button type="button" disabled>${err.message}</button>`;
  }
}

async function init() {
  todayDateEl.textContent = formatTodayDate();

  const settings = loadSettings();

  if (!settings.apiKey || !settings.school) {
    schoolNameEl.textContent = "학교를 설정해 주세요";
    showState(
      "⚙️",
      "설정이 필요해요",
      "나이스 Open API 키와 학교를 설정하면 오늘의 급식을 확인할 수 있어요.",
      "설정하기",
      openSettings
    );
    return;
  }

  schoolNameEl.textContent = settings.school.name;
  showLoading();

  try {
    const meals = await fetchTodayMeals(
      settings.school.officeCode,
      settings.school.schoolCode
    );
    renderMeals(meals);
  } catch (err) {
    showState(
      "😢",
      "급식 정보를 불러오지 못했어요",
      err.message,
      "다시 시도",
      () => init()
    );
  }
}

$("#settingsBtn").addEventListener("click", openSettings);
$("#searchBtn").addEventListener("click", handleSchoolSearch);
schoolSearchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    handleSchoolSearch();
  }
});

$("#cancelBtn").addEventListener("click", () => settingsModal.close());

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();

  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    alert("API 키를 입력해 주세요.");
    return;
  }
  if (!pendingSchool) {
    alert("학교를 검색해서 선택해 주세요.");
    return;
  }

  saveSettings({ apiKey, school: pendingSchool });
  settingsModal.close();
  init();
});

init();
