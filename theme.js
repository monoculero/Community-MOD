// Community-MOD - the playfield picture full screen, an arc of wheels across the top and a panel
// about the selected table.
//
// This file does four things, in this order: read the options, draw the wheel, draw the
// selection, and hand every message to core. Input, audio, preloading, layout, the loading
// indicator, attract mode, turning the page for a sideways screen and the backglass and
// score view pages are core's.

const vpin = new VPinFECore();
window.vpin = vpin;                  // core and its overlays look for this name
window.receiveEvent = receiveEvent;  // core delivers every message through this one

const NAV_LETTERS_MS = 1200;
const LORE_DELAY_MS = 0000;
const WHEEL_SOUND_COOLDOWN_MS = 100;

let navLettersTimer = null;
let navLettersActive = false;
let lastCabinetLetter = null;
let loreTimer = null;

let wheelSoundReady = false;
let lastWheelSoundAt = 0;
let lastSelectedTableKey = "";

start();

async function start() {
  vpin.scrubAware = true;            // hear every step of a long hold and draw the wheel and letter
  vpin.init();
  await vpin.ready;                  // the tables, the options and the layout are in

  // Input. Core moves the wheel, pages it and opens the menu and the collection picker.
  // Select is the one action it leaves to a theme.
  vpin.registerInputHandler((action) => {
    if (action === "select") vpin.launchTable(vpin.getCurrentTableIndex());
  });

  const ratingLabelEl = document.getElementById("my-rating-label");
  if (ratingLabelEl) {
    ratingLabelEl.textContent = vpin.t("frontend.theme.my_rating", "My Rating");
  }

  const countersEl = document.getElementById("counters");
  if (countersEl) {
    countersEl.setAttribute("aria-label", vpin.t("theme.counters", "Runtime and Start Count"));
  }

  if (option("startCollectionSelection", false)) await vpin.openCollectionPicker();

  draw();

  // Inicializa la clave de selección actual sin disparar clic en el arranque
  const initialList = typeof vpin.activeList === "function" ? vpin.activeList() : null;
  if (initialList && initialList.current) {
    lastSelectedTableKey = `${initialList.kind}:${getEntryKey(initialList.current)}`;
  }

  document.body.dataset.ready = "true";
  setTimeout(() => {
    wheelSoundReady = true;
  }, 200);
}

function playWheelClick(entryKey, kind = "tables") {
  if (!wheelSoundReady) return;

  const scopedKey = entryKey ? `${kind}:${entryKey}` : "";
  if (scopedKey && scopedKey === lastSelectedTableKey) return;
  if (scopedKey) lastSelectedTableKey = scopedKey;

  const sound = document.getElementById("wheel-sound");
  if (!sound) return;

  const now = performance.now();
  if (now - lastWheelSoundAt < WHEEL_SOUND_COOLDOWN_MS) return;
  lastWheelSoundAt = now;

  sound.volume = 0.6;
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

function triggerNavLetters() {
  navLettersActive = true;
  if (navLettersTimer) clearTimeout(navLettersTimer);
  navLettersTimer = setTimeout(() => {
    navLettersActive = false;
    updateNavLettersVisibility();
  }, NAV_LETTERS_MS);
  updateNavLettersVisibility();
}

function hideNavLetters() {
  navLettersActive = false;
  if (navLettersTimer) {
    clearTimeout(navLettersTimer);
    navLettersTimer = null;
  }
  updateNavLettersVisibility();
}

// --- 1. Options ---------------------------------------------------------------------
// options.json declares them and carries their defaults; core merges in what the person
// chose.

function option(key, fallback) {
  const value = vpin.themeConfig ? vpin.themeConfig[key] : undefined;
  return value === undefined ? fallback : value;
}

// --- 2. The wheel -------------------------------------------------------------------
// Up to seven pictures on an arc with the selection in the middle one. A list shorter than
// that shows fewer and keeps the selection in the middle. A picture that is still on
// screen after the wheel moves keeps its element, so it glides to its new place; one that
// leaves slides out past the end of the arc.

const SIDE = 3;
const FADE_MS = 320;

const stage = document.querySelector(".stage");
const wheelsEl = document.getElementById("wheels");
const cards = new Map();

// Where a card sits: x across the stage in cqw, y down it in cqmin.
function place(card, offset) {
  const n = offset / SIDE;
  const set = (name, value) => card.style.setProperty(name, String(value));
  set("--x", n * 43);
  set("--y", 16.5 - (1 - Math.cos(n * Math.PI / 2)) * 5);
  set("--tilt", -n * 14);
  set("--scale", offset === 0 ? 1.18 : 1.02 - Math.abs(offset) * 0.08);
  set("--fade", Math.abs(offset) > SIDE ? 0 : Math.max(0.18, 1 - Math.abs(offset) * 0.14));
  card.dataset.offset = String(offset);
  card.classList.toggle("selected", offset === 0);
}

function drawWheels(list) {
  const picking = list.kind === "collection";
  if (wheelsEl.dataset.kind !== list.kind) {
    wheelsEl.replaceChildren();
    cards.clear();
    wheelsEl.dataset.kind = list.kind;
  }

  const shown = Math.min(2 * SIDE + 1, list.length);
  const before = Math.min(SIDE, Math.floor((shown - 1) / 2));
  const wanted = new Map();
  for (let offset = -before; offset <= shown - 1 - before; offset += 1) {
    const index = list.indexAfter(offset);
    const item = list.items[index];
    wanted.set(picking ? item.label : item.table.id, { index, item, offset });
  }

  for (const [key, card] of cards) {
    if (wanted.has(key)) continue;
    // Leaving: past the end of the arc on the side it was on.
    place(card, Math.sign(Number(card.dataset.offset) || 1) * (SIDE + 1));
    cards.delete(key);
    setTimeout(() => card.remove(), FADE_MS);
  }

  for (const [key, { index, item, offset }] of wanted) {
    let card = cards.get(key);
    if (!card) {
      card = makeCard(list, index, item);
      cards.set(key, card);
      // Entering: it starts past the end of the arc on the side it comes from.
      place(card, Math.sign(offset || 1) * (SIDE + 1));
      wheelsEl.appendChild(card);
      card.offsetWidth;              // so the move to its place is animated
    } else if (Math.abs(offset - Number(card.dataset.offset)) > 2) {
      // A short list wraps: the picture that left one end is wanted at the other. It jumps
      // there unanimated, so it does not slide across the others.
      card.style.transition = "none";
      place(card, Math.sign(offset || 1) * (SIDE + 1));
      card.offsetWidth;
      card.style.transition = "";
    }
    place(card, offset);
  }
}

function makeCard(list, index, item) {
  const picking = list.kind === "collection";
  const card = document.createElement("li");
  const url = picking
    ? item.image_url || (item.game_wheel_urls || [])[0]
    : item.media.includes("wheel") && vpin.getImageURL(index, "wheel");

  if (url) card.appendChild(image(url));
  else {
    const label = document.createElement("span");
    label.className = "wheel-label";
    label.textContent = picking ? item.label : item.game.name;
    card.appendChild(label);
  }
  return card;
}

function image(url) {
  const node = document.createElement("img");
  node.alt = "";
  node.src = url;
  return node;
}

// --- 3. The selection ---------------------------------------------------------------
// Everything about the selected table is on its entry. A collection in the picker is a
// row with a name, a count and pictures.

const titleEl = document.getElementById("title");
const authorsEl = document.getElementById("authors");
const factsEl = document.getElementById("facts");
const ratingBlockEl = document.getElementById("table-rating-block");
const ratingStarsEl = document.getElementById("table-rating-stars");
const filenameBlockEl = document.getElementById("table-filename-block");
const filenameTextEl = document.getElementById("table-filename-text");
const featuresBlockEl = document.getElementById("table-features-block");
const featuresEl = document.getElementById("table-features");
const descriptionBlockEl = document.getElementById("table-description-block");
const descriptionTextEl = document.getElementById("table-description-text");
const loreBoxEl = document.getElementById("table-lore-box");
const loreTitleEl = document.getElementById("table-lore-title");
const loreTextEl = document.getElementById("table-lore-text");
const loreMetaEl = document.getElementById("table-lore-meta");
const myRatingEl = document.getElementById("my-rating");
const communityRatingEl = document.getElementById("community-rating");
const runtimeEl = document.getElementById("runtime");
const startsEl = document.getElementById("starts");
const cabinetBoxEl = document.getElementById("table-cabinet");
const cabinetImgEl = document.getElementById("table-cabinet-img");
const navLetterEl = document.getElementById("nav-letter");
const makerImgEl = document.getElementById("maker-logo-img");
const makerBoxEl = makerImgEl ? makerImgEl.closest(".manufacturer-logo") : null;
const panelEl = document.getElementById("panel");
const artEl = document.getElementById("art");
const emptyEl = document.getElementById("empty");

function updateNavLettersVisibility() {
  if (!navLetterEl) return;
  const hasSrc = Boolean(navLetterEl.getAttribute("src"));
  navLetterEl.hidden = !hasSrc;
  navLetterEl.classList.toggle("is-visible", navLettersActive && hasSrc);
}

function getFirstLetterSlug(text) {
  const cleaned = String(text || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const match = cleaned.match(/[a-z0-9]/);
  return match ? match[0] : "";
}

function drawCabinetLetters(entry) {
  if (!navLetterEl) return;

  const tableName =
    (entry && entry.game && entry.game.name) ||
    (entry && entry.table && entry.table.name) ||
    "";
  const letter = getFirstLetterSlug(tableName);

  if (!entry || !letter) {
    lastCabinetLetter = null;
    hideNavLetters();
    navLetterEl.removeAttribute("src");
    navLetterEl.hidden = true;
    return;
  }

  // Solo disparamos la letra cuando hay una letra previa y cambia a otra distinta
  if (lastCabinetLetter !== null && letter !== lastCabinetLetter) {
    triggerNavLetters();
  }
  lastCabinetLetter = letter;

  const url = `img/letters/${encodeURIComponent(letter)}.png`;

  navLetterEl.onerror = () => {
    navLetterEl.removeAttribute("src");
    navLetterEl.hidden = true;
    navLetterEl.classList.remove("is-visible");
  };
  navLetterEl.onload = () => {
    updateNavLettersVisibility();
  };

  navLetterEl.src = url;
  updateNavLettersVisibility();
}

// --- Nombre del fichero arriba a la derecha ----------------------------------
function hideTableFilename() {
  if (filenameTextEl) filenameTextEl.textContent = "";
  if (filenameBlockEl) filenameBlockEl.hidden = true;
}

function getTableFilename(entry) {
  if (!entry || typeof entry !== "object") return "";
  const table = entry.table || {};
  const raw =
    table.filename ||
    table.file ||
    table.path ||
    table.vpx ||
    table.name ||
    "";

  return String(raw).trim().split(/[\\/]/).pop();
}

function drawTableFilename(entry) {
  if (!filenameBlockEl || !filenameTextEl) return;

  const filename = getTableFilename(entry);
  if (!filename) {
    hideTableFilename();
    return;
  }

  filenameTextEl.textContent = filename;
  filenameBlockEl.hidden = false;
}

// --- Estrellas de rating encima de Features ----------------------------------
function hideTableRating() {
  if (ratingStarsEl) ratingStarsEl.textContent = "";
  if (ratingBlockEl) ratingBlockEl.hidden = true;
}

function drawTableRating(entry) {
  if (!ratingBlockEl || !ratingStarsEl) return;

  const user = (entry && entry.game && entry.game.user) || {};
  const personal = Number(user.rating) || 0;
  const community = communityRating(entry);
  const value = personal > 0 ? personal : community;

  ratingStarsEl.textContent = stars(value);
  ratingBlockEl.hidden = false;
}

function hideTableFeatures() {
  if (featuresEl) featuresEl.replaceChildren();
  if (featuresBlockEl) featuresBlockEl.hidden = true;
  else if (featuresEl) featuresEl.hidden = true;
}

function drawTableFeatures(entry) {
  if (!featuresEl) return;

  const detects = entry && entry.table && entry.table.detects;
  featuresEl.replaceChildren();

  if (!detects || typeof detects !== "object") {
    hideTableFeatures();
    return;
  }

  const featureDefs = [
    ["nFozzy", detects.nfozzy],
    ["Fleep", detects.fleep],
    ["SSF", detects.ssf],
    ["FastFlips", detects.fastflips],
    ["LUT", detects.lut],
    ["Scorbit", detects.scorbit],
    ["FlexDMD", detects.flex],
  ];

  const activeLabels = featureDefs
    .filter(([, enabled]) => Boolean(enabled))
    .map(([label]) => label);

  if (activeLabels.length === 0) {
    hideTableFeatures();
    return;
  }

  for (const label of activeLabels) {
    const li = document.createElement("li");
    li.className = "table-feature-badge";
    li.textContent = label;
    featuresEl.appendChild(li);
  }

  featuresEl.hidden = false;
  if (featuresBlockEl) featuresBlockEl.hidden = false;
}

// --- Apartado propio de Description debajo de Features -----------------------
function getHighScoresSummary(entry, maxLines = 5) {
  const hs =
    entry &&
    entry.game &&
    entry.game.user &&
    entry.game.user.high_scores;

  if (!hs || !Array.isArray(hs.sections) || hs.sections.length === 0) {
    return "";
  }

  const lines = [];

  for (const section of hs.sections) {
    if (!section || !Array.isArray(section.entries)) continue;

    const sectionName = String(section.name || "").trim().toUpperCase();
    const isGrandChampion = sectionName.includes("GRAND CHAMPION");
    const isHighScores = sectionName.includes("HIGH SCORES");

    for (const row of section.entries) {
      if (!row) continue;

      const initials = String(row.initials || "").trim();
      const scoreText =
        String(row.text || "").trim() ||
        (typeof row.score === "number" ? row.score.toLocaleString() : "");

      if (!scoreText) continue;

      let labelPrefix = "";
      if (isGrandChampion) {
        labelPrefix = "GC";
      } else if (row.rank) {
        labelPrefix = `#${row.rank}`;
      } else if (!isHighScores && section.name) {
        labelPrefix = String(section.name).trim();
      }

      const parts = [labelPrefix, initials, scoreText].filter(Boolean);
      lines.push(parts.join(" · "));

      if (lines.length >= maxLines) {
        return lines.join("\n");
      }
    }
  }

  return lines.join("\n");
}

function getTableDescription(entry) {
  if (!entry || typeof entry !== "object") return "";
  return getHighScoresSummary(entry, 5);
}

function hideTableDescription() {
  if (descriptionTextEl) descriptionTextEl.textContent = "";
  if (descriptionBlockEl) descriptionBlockEl.hidden = true;
}

function drawTableDescription(entry) {
  if (!descriptionBlockEl || !descriptionTextEl) return;

  const description = getTableDescription(entry);
  if (!description) {
    hideTableDescription();
    return;
  }

  descriptionTextEl.textContent = description;
  descriptionBlockEl.hidden = false;
}

// --- Recuadro inferior con nombre arriba, año + autor y ROM debajo ---------------

function hideTableLore() {
  if (loreTimer) {
    clearTimeout(loreTimer);
    loreTimer = null;
  }
  if (!loreBoxEl) return;
  loreBoxEl.classList.remove("is-visible");
  loreBoxEl.hidden = true;
  if (loreTextEl) {
    loreTextEl.textContent = "";
    loreTextEl.hidden = true;
  }
  if (loreMetaEl) {
    loreMetaEl.replaceChildren();
    loreMetaEl.hidden = true;
  }
}

function getEntryKey(entry) {
  if (!entry) return "";
  return String(
    (entry.table && entry.table.id) ||
    (entry.game && entry.game.name) ||
    ""
  );
}

function buildYearAuthorLine(entry) {
  const game = (entry && entry.game) || {};
  const table = (entry && entry.table) || {};
  const parts = [];

  if (game.year) {
    parts.push(String(game.year).trim());
  }
  if (Array.isArray(table.authors) && table.authors.length) {
    parts.push(table.authors.join(", "));
  }
  return parts.join(" · ");
}

function renderTechMetaLine(container, entry) {
  if (!container) return false;
  container.replaceChildren();

  if (!entry || typeof entry !== "object") return false;
  const table = entry.table || {};
  const game = entry.game || {};
  const hs = game.user && game.user.high_scores;

  const romValue =
    (table.rom && String(table.rom).trim()) ||
    (hs && hs.rom && String(hs.rom).trim()) ||
    "";

  if (!romValue) return false;

  const span = document.createElement("span");
  span.className = "table-lore-rom";
  span.textContent = `ROM - ${romValue}`;
  container.appendChild(span);

  return true;
}

function scheduleTableLore(entry) {
  hideTableLore();
  if (!entry || !loreBoxEl || !loreTextEl) return;

  const expectedKey = getEntryKey(entry);
  if (!expectedKey) return;

  loreTimer = setTimeout(() => {
    const currentList = typeof vpin.activeList === "function" ? vpin.activeList() : null;
    const currentEntry = currentList && currentList.current;
    if (!currentEntry || getEntryKey(currentEntry) !== expectedKey) return;

    const gameName =
      (currentEntry.game && currentEntry.game.name) ||
      vpin.t("frontend.theme.unknown_table", "Unknown Table");
    const subLine = buildYearAuthorLine(currentEntry);
    const hasMeta = renderTechMetaLine(loreMetaEl, currentEntry);

    if (loreTitleEl) loreTitleEl.textContent = gameName;
    loreTextEl.textContent = subLine;
    loreTextEl.hidden = !subLine;

    if (loreMetaEl) {
      loreMetaEl.hidden = !hasMeta;
    }

    loreBoxEl.hidden = false;
    loreBoxEl.offsetWidth;
    loreBoxEl.classList.add("is-visible");
  }, LORE_DELAY_MS);
}

function drawSelection(list) {
  const empty = list.length === 0;
  emptyEl.hidden = !empty;
  emptyEl.textContent = vpin.t("frontend.theme.no_tables_found", "No tables found");
  panelEl.hidden = empty;
  if (empty) {
    stage.dataset.view = "tables";
    hideNavLetters();
    hideTableFilename();
    hideTableRating();
    hideTableFeatures();
    hideTableDescription();
    hideTableLore();
    drawManufacturer("");
    drawCabinet(null, -1);
    drawCabinetLetters(null);
    artFader.clear();
    return;
  }

  const picking = list.kind === "collection";
  stage.dataset.view = picking ? "collections" : "tables";
  if (picking) {
    hideNavLetters();
    hideTableFilename();
    hideTableRating();
    hideTableFeatures();
    hideTableDescription();
    hideTableLore();
    drawCollection(list.current);
  } else {
    drawTable(list.current, list.cursor);
  }

  panelEl.classList.remove("entering");
  panelEl.offsetWidth;
  panelEl.classList.add("entering");
}

panelEl.addEventListener("animationend", () => panelEl.classList.remove("entering"));

document.addEventListener("DOMContentLoaded", () => {
  const sound = document.getElementById("wheel-sound");
  if (sound) sound.volume = 0.6;
});

function drawTable(entry, index) {
  const { game, table } = entry;
  const user = game.user || {};

  titleEl.textContent = game.name || vpin.t("frontend.theme.unknown_table", "Unknown Table");
  authorsEl.textContent = table.authors.length
    ? table.authors.join(", ")
    : vpin.t("frontend.theme.unknown_author", "Unknown Author");
  drawFacts([game.manufacturer, game.year, game.type]);
  drawTableFilename(entry);
  drawTableRating(entry);
  drawTableFeatures(entry);
  drawTableDescription(entry);
  drawManufacturer(game.manufacturer);
  drawCabinet(entry, index);
  drawCabinetLetters(entry);
  scheduleTableLore(entry);

  if (myRatingEl) myRatingEl.textContent = stars(user.rating);
  if (communityRatingEl) communityRatingEl.textContent = stars(communityRating(entry));
  if (runtimeEl) runtimeEl.textContent = runtime(user.play_time_seconds);
  if (startsEl) startsEl.textContent = String(Math.max(0, Math.floor(Number(user.play_count) || 0)));

  drawArt(entry, index);
}

function drawCollection(row) {
  titleEl.textContent = row.label;
  const count = row.table_count;
  authorsEl.textContent = Number.isFinite(count)
    ? vpin.t("theme.tables", { one: "{count} Table", other: "{count} Tables" }, { count })
    : "";
  drawFacts([row.is_filter ? vpin.t("theme.filter", "Filter") : vpin.t("theme.collection", "Collection")]);
  hideTableFilename();
  hideTableRating();
  hideTableFeatures();
  hideTableDescription();
  hideTableLore();
  drawManufacturer("");
  drawCabinet(null, -1);
  drawCabinetLetters(null);

  artFader.show("backdrop", () => {
    const node = image("img/collection_background.png");
    node.className = "backdrop";
    return node;
  }, "load");
}

function drawCabinet(entry, index) {
  if (!cabinetBoxEl || !cabinetImgEl) return;

  if (!entry || index < 0) {
    cabinetBoxEl.hidden = true;
    cabinetImgEl.removeAttribute("src");
    return;
  }

  const mediaList = Array.isArray(entry.media) ? entry.media : [];
  const candidateKinds = [
    "cabinet",
    "cab",
    "cabinet_image",
    "cabinet_art",
    "thumbnail",
    "thumb"
  ];

  const foundKind = candidateKinds.find((kind) => mediaList.includes(kind));
  let url = "";

  if (foundKind) {
    const mediaObj = typeof vpin.getMedia === "function" ? vpin.getMedia(index, foundKind) : null;
    url =
      (mediaObj && mediaObj.url) ||
      (typeof vpin.getImageURL === "function" ? vpin.getImageURL(index, foundKind) : "");
  }

  if (!url) {
    const baseName =
      (entry.table && entry.table.name) ||
      (entry.game && entry.game.name) ||
      "";
    const tableDir =
      (entry.table && (entry.table.folder || entry.table.dir)) ||
      (entry.game && (entry.game.folder || entry.game.dir)) ||
      "";

    if (baseName) {
      const cleanName = String(baseName).replace(/\.(vpx|fpt|vbs)$/i, "");
      const fileName = encodeURIComponent(`(Cabinet) ${cleanName}.png`);
      url = tableDir
        ? `${String(tableDir).replace(/\\/g, "/").replace(/\/+$/, "")}/${fileName}`
        : fileName;
    }
  }

  if (!url) {
    cabinetBoxEl.hidden = true;
    cabinetImgEl.removeAttribute("src");
    return;
  }

  cabinetImgEl.onerror = () => {
    cabinetBoxEl.hidden = true;
    cabinetImgEl.removeAttribute("src");
  };
  cabinetImgEl.onload = () => {
    cabinetBoxEl.hidden = false;
  };
  cabinetImgEl.src = url;
}

function drawManufacturer(manufacturer) {
  if (!makerImgEl || !makerBoxEl) return;

  let slug = String(manufacturer || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  // Alias de fabricantes
  const aliases = {
    "chicago-gaming-company": "cgc",
    "chicago-gaming": "cgc",
    "spooky-pinball": "spooky",
    "spooky-pinball-llc": "spooky",
  };
  if (aliases[slug]) {
    slug = aliases[slug];
  }

  if (!slug) {
    makerBoxEl.hidden = true;
    makerImgEl.removeAttribute("src");
    return;
  }

  makerImgEl.onerror = () => {
    makerBoxEl.hidden = true;
    makerImgEl.removeAttribute("src");
  };
  makerImgEl.onload = () => {
    makerBoxEl.hidden = false;
  };
  makerImgEl.src = `img/makers/${slug}.png`;
}

// The manufacturer, year and type, with a dot between the ones the table has.
function drawFacts(parts) {
  factsEl.replaceChildren();
  for (const part of parts.filter(Boolean)) {
    if (factsEl.children.length) factsEl.appendChild(document.createElement("i"));
    const span = document.createElement("span");
    span.textContent = part;
    factsEl.appendChild(span);
  }
}

function stars(rating) {
  const num = Number(rating) || 0;
  // Si viene en escala 0-10 (como game.user.rating = 8 para 4 estrellas), lo pasamos a 0-5
  const scaled = num > 5 ? num / 2 : num;
  const whole = Math.max(0, Math.min(5, Math.round(scaled)));
  return "★".repeat(whole) + "☆".repeat(5 - whole);
}

// VPinPlay's community rating, which core keeps on the entry: out of five, with the number
// of ratings behind it.
function communityRating(entry) {
  const found = entry.ext && entry.ext.vpinplay;
  if (!found || !(Number(found.ratingCount) > 0)) return 0;
  return Number(found.cumulativeRating) || 0;
}

// Whole minutes under an hour, then hours.
function runtime(seconds) {
  const minutes = Math.floor((Number(seconds) || 0) / 60);
  if (minutes < 60) return vpin.t("theme.minutes_short", "{count}m", { count: Math.max(0, minutes) });
  const hours = minutes / 60;
  return vpin.t("theme.hours_short", "{count}h", {
    count: Number.isInteger(hours) ? hours : hours.toFixed(1),
  });
}

// The art. A fader holds the picture on screen. A new one loads at the back and fades in
// over the one already there; a later one supersedes it, so a slow load for a table no
// longer selected never shows. Asking for the picture already showing changes nothing, so
// a video is not restarted by a message that leaves the selection where it was.

function makeFader(container) {
  let token = 0;
  let shownKey = null;

  function clear() {
    token += 1;
    shownKey = null;
    for (const layer of container.querySelectorAll(".layer")) retire(layer);
  }

  // `make` builds the node; it waits, invisible, until `event` says it has something to show.
  function show(key, make, event) {
    if (key === shownKey) return;
    shownKey = key;
    token += 1;
    const mine = token;
    for (const layer of container.querySelectorAll(".entering")) discard(layer);

    const node = make();
    const layer = document.createElement("div");
    layer.className = "layer entering";
    layer.appendChild(node);
    container.appendChild(layer);

    const reveal = () => {
      if (mine !== token || !layer.isConnected) return;
      for (const old of container.querySelectorAll(".layer:not(.entering):not(.exiting)")) {
        if (old !== layer) retire(old);
      }
      layer.offsetWidth;             // so the fade starts from the hidden look
      layer.classList.remove("entering");
    };
    // A picture that cannot be loaded leaves the screen black, so the one before it does
    // not stay up under another table's name.
    const failed = () => {
      if (mine !== token || !layer.isConnected) return;
      clear();
    };
    node.addEventListener(event, reveal, { once: true });
    node.addEventListener("error", failed, { once: true });
  }

  return { show, clear };
}

function retire(layer) {
  layer.classList.add("exiting");
  setTimeout(() => discard(layer), FADE_MS);
}

// A removed video keeps its connection open until it is told to let go.
function discard(layer) {
  for (const video of layer.querySelectorAll("video")) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  layer.remove();
}

const artFader = makeFader(artEl);

// The playfield video or picture, as the person's Playfield Media Priority says; core falls
// back to the other when a table has only one, and to its own FSS picture for the playfield.
function drawArt(entry, index) {
  const art = vpin.getMedia(index, "playfield");
  if (art.kind === "missing") {
    artFader.clear();
    return;
  }

  const video = art.kind === "video";
  const url = art.url;
  artFader.show(url, () => {
    let node;
    if (video) {
      node = document.createElement("video");
      Object.assign(node, { src: url, autoplay: true, loop: true, muted: true, playsInline: true });
    } else {
      node = image(url);
    }
    // Core measures the art against the screen and sets how far to turn it; style.css fits
    // the turned picture to the stage.
    vpin.applyPlayfieldMediaRotation(node);
    return node;
  }, video ? "loadeddata" : "load");
}

// --- 4. Messages --------------------------------------------------------------------
// Core needs to see every message first: it keeps the selection, the audio and the
// loading indicator in step with them. After that the theme draws.

async function receiveEvent(message) {
  await vpin.handleEvent(message);

  if (message.type === "TableIndexUpdate" && message.scrubbing) {
    const list = vpin.activeList();
    if (list.length > 0) {
      drawWheels(list);
      if (list.kind !== "collection") {
        drawCabinetLetters(list.current);
        triggerNavLetters();           // keep the letter up for as long as the hold travels
      }
      if (list.current) {
        playWheelClick(getEntryKey(list.current), list.kind);
      }
    }
    return;
  }

  if (message.type === "TableIndexUpdate") {
    draw();
    const list = vpin.activeList();
    if (list && list.length > 0 && list.current) {
      playWheelClick(getEntryKey(list.current), list.kind);
    }
    return;
  }

  if (message.type === "TableDataChange") {
    draw();
  }
}

function draw() {
  const list = vpin.activeList();
  drawSelection(list);
  if (list.length > 0) drawWheels(list);
  else {
    wheelsEl.replaceChildren();
    cards.clear();
  }
}

//COPIAR PORTAPAPELES
function copyEntryJsonToClipboard(entry) {
  if (!entry) return;
  const text = JSON.stringify(entry, null, 2);

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch (e) {}
  document.body.removeChild(ta);
}

window.addEventListener("keydown", (ev) => {
  if (ev.key === "F8") {
    const list = typeof vpin.activeList === "function" ? vpin.activeList() : null;
    if (list && list.current) {
      copyEntryJsonToClipboard(list.current);
    }
  }
});